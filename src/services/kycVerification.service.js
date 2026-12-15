const crypto = require('crypto');
const env = require('../config/env');
const prisma = require('../config/database');
const AppError = require('../utils/AppError');
const { encrypt, maskAadhaar, maskDocumentNumber } = require('../utils/crypto');
const { paginatePrismaQuery } = require('../utils/pagination');
const { parseBookingDateInput } = require('../validators/booking.validator');
const mockProvider = require('./verification/mock.provider');
const sandboxProvider = require('./verification/sandbox.provider');
const digilockerProvider = require('./verification/digilocker.provider');
const { computeNameMatchScore, doDatesMatch, extractNormalizedDate } = require('../utils/kycMatch');

function getKycProvider(kind = 'KYC') {
  const mode = kind === 'VEHICLE' ? env.kyc.vehicleRcProvider : env.kyc.providerMode;
  return mode === 'SANDBOX' ? sandboxProvider : mockProvider;
}

function maskVehicleNumber(reg) {
  const clean = String(reg || '').trim().toUpperCase().replace(/[\s-]+/g, '');
  if (clean.length <= 4) return clean;
  return `${clean.slice(0, 2)}XXXX${clean.slice(-4)}`;
}

async function resolveOptionalDriver(driverId) {
  if (!driverId) return null;
  const user = await prisma.user.findUnique({ where: { id: driverId } });
  if (!user) {
    throw new AppError(`Driver not found for driver_id: ${driverId}`, 404, null, 'DRIVER_NOT_FOUND');
  }
  return user;
}

async function resolveOptionalVehicle(vehicleId, vehicleNumber) {
  if (vehicleId) {
    const v = await prisma.vehicle.findUnique({ where: { id: vehicleId } });
    if (!v) {
      throw new AppError(`Vehicle not found for vehicle_id: ${vehicleId}`, 404, null, 'VEHICLE_NOT_FOUND');
    }
    return v;
  }
  if (vehicleNumber) {
    return prisma.vehicle.findUnique({ where: { vehicleNumber } });
  }
  return null;
}

function formatVerificationRecord(rec) {
  if (!rec) return null;
  const maskedKey =
    rec.verificationType === 'PAN'
      ? 'masked_pan_number'
      : rec.verificationType === 'DL'
        ? 'masked_dl_number'
        : rec.verificationType === 'AADHAAR'
          ? 'masked_aadhaar_number'
          : 'masked_document_number';
  const isTestMode =
    rec.providerName === 'MOCK' ||
    (rec.providerName === 'SANDBOX' && env.kyc.sandbox.baseUrl.includes('test-api'));
  return {
    id: rec.id,
    verification_id: rec.id,
    verification_type: rec.verificationType,
    reference_number_masked: rec.referenceNumberMasked,
    [maskedKey]: rec.referenceNumberMasked,
    status: rec.status,
    verification_status: rec.status,
    is_valid: rec.isValid,
    expires_at: rec.expiresAt,
    expiry_date: rec.expiresAt,
    provider_name: rec.providerName,
    provider_mode: isTestMode ? (rec.providerName === 'MOCK' ? 'MOCK' : 'SANDBOX') : 'LIVE',
    provider_ref_id: rec.providerRefId || null,
    driver_id: rec.driverId || null,
    vehicle_id: rec.vehicleId || null,
    vehicle_number: rec.vehicleNumber || null,
    cab_partner_name: rec.cabPartnerName || null,
    details: rec.rawSummary || null,
    raw_summary: rec.rawSummary || null,
    failure_reason: rec.failureReason || null,
    verified_at: rec.verifiedAt,
    created_at: rec.createdAt,
    updated_at: rec.updatedAt
  };
}

async function writeVerificationAuditLog({
  driverId,
  vehicleId,
  docType,
  providerName,
  endpoint,
  maskedRequest,
  rawResponse,
  httpStatus,
  latencyMs,
  result
}) {
  await prisma.verificationLog.create({
    data: {
      driverId: driverId || null,
      vehicleId: vehicleId || null,
      docType,
      provider: providerName,
      endpoint,
      maskedRequest,
      rawResponse: rawResponse || {},
      encryptedResponse: rawResponse ? encrypt(JSON.stringify(rawResponse)) : null,
      httpStatus: httpStatus || 200,
      latencyMs: latencyMs || 0,
      result
    }
  });
}

async function verifyPan({ reqUser, body }) {
  const start = Date.now();
  const panNumber = String(body.pan_number).trim().toUpperCase();
  const panMasked = maskDocumentNumber('pan', panNumber);
  const targetDriverId = body.driver_id || body.user_id || (reqUser.role === 'driver' ? reqUser.id : null);
  const driver = await resolveOptionalDriver(targetDriverId);

  const provider = getKycProvider('KYC');
  const rawResult = await provider.verifyPan({
    panNumber,
    fullName: body.full_name || driver?.name,
    dob: body.dob || driver?.dob
  });

  const submittedName = body.full_name || driver?.name || null;
  const panNameMatch = computeNameMatchScore(submittedName, rawResult.summary?.name_on_pan);
  const providerNameMismatch = rawResult.summary?.name_match === false;
  const providerDobMismatch = rawResult.summary?.date_of_birth_match === false;
  const detailMismatch =
    rawResult.isValid &&
    (providerNameMismatch || providerDobMismatch || (panNameMatch.compared && !panNameMatch.matched));

  const result = detailMismatch
    ? {
        ...rawResult,
        status: 'FAILED',
        isValid: false,
        failureReason: 'PAN details did not match the submitted holder name or date of birth.'
      }
    : rawResult;

  const now = new Date();
  const record = await prisma.verificationRecord.create({
    data: {
      verificationType: 'PAN',
      referenceNumberMasked: panMasked,
      referenceNumberEncrypted: encrypt(panNumber),
      status: result.status,
      isValid: result.isValid,
      providerName: result.providerName,
      providerRefId: result.providerRefId,
      driverId: driver?.id || null,
      cabPartnerName: body.cab_partner_name || driver?.cabPartnerName || reqUser.name || null,
      requestedById: reqUser.id,
      rawSummary: {
        ...(result.summary || {}),
        name_match_score: panNameMatch.score
      },
      failureReason: result.failureReason,
      verifiedAt: result.isValid ? now : null
    }
  });

  if (driver) {
    const panStatus = detailMismatch ? 'NAME_MISMATCH' : result.isValid ? 'VERIFIED' : 'REJECTED';
    await prisma.driverKycDetails.upsert({
      where: { driverId: driver.id },
      update: {
        panMasked,
        panEncrypted: encrypt(panNumber),
        panName: result.summary?.name_on_pan || null,
        panStatus,
        ...(panNameMatch.score !== null ? { panNameMatchScore: panNameMatch.score } : {}),
        panAadhaarLinked: result.summary?.pan_aadhaar_linked ?? null,
        panVerifiedAt: result.isValid ? now : null,
        panRejectionReason: result.failureReason || null
      },
      create: {
        driverId: driver.id,
        panMasked,
        panEncrypted: encrypt(panNumber),
        panName: result.summary?.name_on_pan || null,
        panStatus,
        ...(panNameMatch.score !== null ? { panNameMatchScore: panNameMatch.score } : {}),
        panAadhaarLinked: result.summary?.pan_aadhaar_linked ?? null,
        panVerifiedAt: result.isValid ? now : null,
        panRejectionReason: result.failureReason || null
      }
    });
  }

  await writeVerificationAuditLog({
    driverId: driver?.id,
    docType: 'PAN',
    providerName: result.providerName,
    endpoint: '/api/verification/pan',
    maskedRequest: { pan_masked: panMasked },
    rawResponse: result.rawResponse,
    latencyMs: Date.now() - start,
    result: result.status
  });

  return formatVerificationRecord(record);
}

async function initAadhaar({ reqUser, body }) {
  const start = Date.now();
  const mode = body.mode || (body.aadhaar_number ? 'OTP' : 'DIGILOCKER');
  const targetDriverId = body.driver_id || body.user_id || (reqUser.role === 'driver' ? reqUser.id : null);
  const driver = await resolveOptionalDriver(targetDriverId);

  const aadhaarLast4 = body.aadhaar_number ? String(body.aadhaar_number).trim().slice(-4) : 'DIGI';
  const maskedRef = body.aadhaar_number ? maskAadhaar(body.aadhaar_number) : 'DIGILOCKER-SESSION';

  const provider = getKycProvider('KYC');
  const preferDirectDigiLocker =
    String(process.env.DIGILOCKER_DIRECT_OAUTH || 'false').toLowerCase() === 'true' ||
    (env.kyc.providerMode !== 'SANDBOX' && !env.kyc.sandbox.apiKey);
  let initRes;
  if (mode === 'DIGILOCKER' && preferDirectDigiLocker && digilockerProvider.isConfigured()) {
    const state = `DLK-${crypto.randomUUID()}`;
    initRes = digilockerProvider.createAuthSession({
      state,
      redirectUrl: body.redirect_url,
      docTypes: body.doc_types
    });
  } else {
    initRes = await provider.aadhaarInit({
      mode,
      aadhaarNumber: body.aadhaar_number,
      redirectUrl: body.redirect_url,
      docTypes: body.doc_types
    });
  }

  const record = await prisma.verificationRecord.create({
    data: {
      verificationType: 'AADHAAR',
      referenceNumberMasked: maskedRef,
      referenceNumberEncrypted: null, // NEVER store full Aadhaar encrypted or plain
      status: 'PENDING',
      isValid: false,
      providerName: initRes.providerName,
      providerRefId: initRes.referenceId || initRes.sessionId,
      driverId: driver?.id || null,
      cabPartnerName: body.cab_partner_name || driver?.cabPartnerName || reqUser.name || null,
      requestedById: reqUser.id,
      rawSummary: {
        flow: initRes.flow,
        doc_types: initRes.docTypes || ['aadhaar'],
        aadhaar_last4: aadhaarLast4,
        reference_id: initRes.referenceId || initRes.sessionId,
        ...(initRes.codeVerifier ? { code_verifier: initRes.codeVerifier } : {}),
        ...(initRes.redirectUri ? { redirect_uri: initRes.redirectUri } : {}),
        ...(initRes.authorizationUrl ? { authorization_url: initRes.authorizationUrl } : {}),
        ...(initRes.otpSentToMaskedMobile
          ? { otp_sent_to_masked_mobile: initRes.otpSentToMaskedMobile }
          : {})
      }
    }
  });

  if (driver) {
    await prisma.kycConsent.create({
      data: {
        driverId: driver.id,
        purpose: 'AADHAAR_VERIFICATION',
        consentTextVersion: body.consent_text_version || 'v1.0'
      }
    });

    await prisma.driverKycDetails.upsert({
      where: { driverId: driver.id },
      update: {
        ...(body.aadhaar_number ? { aadhaarLast4 } : {}),
        aadhaarRequestId: initRes.referenceId || initRes.sessionId,
        aadhaarStatus: mode === 'DIGILOCKER' ? 'PENDING' : 'OTP_SENT'
      },
      create: {
        driverId: driver.id,
        ...(body.aadhaar_number ? { aadhaarLast4 } : {}),
        aadhaarRequestId: initRes.referenceId || initRes.sessionId,
        aadhaarStatus: mode === 'DIGILOCKER' ? 'PENDING' : 'OTP_SENT'
      }
    });
  }

  await writeVerificationAuditLog({
    driverId: driver?.id,
    docType: 'AADHAAR_INIT',
    providerName: initRes.providerName,
    endpoint: '/api/verification/aadhaar/init',
    maskedRequest: { flow: initRes.flow, aadhaar_last4: aadhaarLast4 },
    rawResponse: initRes.rawResponse,
    latencyMs: Date.now() - start,
    result: 'PENDING'
  });

  return {
    verification_id: record.id,
    flow: initRes.flow,
    session_id: initRes.sessionId || initRes.referenceId,
    reference_id: initRes.referenceId || initRes.sessionId,
    ...(initRes.authorizationUrl ? { authorization_url: initRes.authorizationUrl } : {}),
    ...(initRes.otpSentToMaskedMobile
      ? {
          otp_sent_to_masked_mobile: initRes.otpSentToMaskedMobile,
          masked_mobile: initRes.otpSentToMaskedMobile,
          masked_mobile_number: initRes.otpSentToMaskedMobile
        }
      : {}),
    expires_in: initRes.expiresIn,
    expires_in_seconds: initRes.expiresIn,
    ...(initRes.mockOtp && !env.isProd ? { mock_otp: initRes.mockOtp } : {})
  };
}

async function applyAadhaarVerifyResult({ pendingRec, result: rawResult, mode, aadhaarLast4, reqUser, body, start }) {
  const now = new Date();
  const maskedFinal = `XXXX-XXXX-${rawResult.summary?.aadhaar_last4 || aadhaarLast4}`;
  const targetDriverId =
    pendingRec?.driverId ||
    body.driver_id ||
    (reqUser?.role === 'driver' ? reqUser.id : null);
  const driver = targetDriverId ? await resolveOptionalDriver(targetDriverId) : null;

  const nameCheck = computeNameMatchScore(driver?.name, rawResult.summary?.name);
  const dobCheck = doDatesMatch(driver?.dob, rawResult.summary?.dob);
  const detailMismatch =
    rawResult.isValid &&
    driver &&
    ((nameCheck.compared && !nameCheck.matched) || (dobCheck.compared && !dobCheck.matched));

  const result = detailMismatch
    ? {
        ...rawResult,
        status: 'FAILED',
        isValid: false,
        failureReason: `Aadhaar details (${rawResult.summary?.name || 'name/DOB'}) do not match your registered profile (${driver.name}).`
      }
    : rawResult;

  const summaryWithMatch = {
    ...(result.summary || {}),
    ...(nameCheck.compared ? { name_match: nameCheck.matched, name_match_score: nameCheck.score } : {}),
    ...(dobCheck.compared ? { date_of_birth_match: dobCheck.matched } : {})
  };

  const saved = pendingRec
    ? await prisma.verificationRecord.update({
        where: { id: pendingRec.id },
        data: {
          referenceNumberMasked: maskedFinal,
          status: result.status,
          isValid: result.isValid,
          rawSummary: summaryWithMatch,
          failureReason: result.failureReason,
          verifiedAt: result.isValid ? now : null
        }
      })
    : await prisma.verificationRecord.create({
        data: {
          verificationType: 'AADHAAR',
          referenceNumberMasked: maskedFinal,
          referenceNumberEncrypted: null,
          status: result.status,
          isValid: result.isValid,
          providerName: result.providerName,
          providerRefId: result.providerRefId,
          driverId: targetDriverId,
          requestedById: reqUser?.id || body.driver_id,
          rawSummary: summaryWithMatch,
          failureReason: result.failureReason,
          verifiedAt: result.isValid ? now : null
        }
      });

  if (saved.driverId) {
    const normalizedDob = extractNormalizedDate(result.summary?.dob);
    const parsedAadhaarDob = normalizedDob?.full ? new Date(`${normalizedDob.full}T00:00:00.000Z`) : null;
    const aadhaarStatus = detailMismatch
      ? 'NAME_MISMATCH'
      : result.isValid
        ? 'VERIFIED'
        : result.status === 'PENDING'
          ? 'PENDING'
          : 'REJECTED';

    // Also update DL if DigiLocker returned verified driving_license details matching the driver
    const dlFromDigi = result.summary?.driving_license;
    let dlAutoFields = {};
    if (dlFromDigi && result.isValid) {
      const dlNameMatch = computeNameMatchScore(driver?.name, dlFromDigi.holder_name);
      const dlMatched = !dlNameMatch.compared || dlNameMatch.matched;
      dlAutoFields = {
        dlName: dlFromDigi.holder_name || null,
        dlVehicleClasses: dlFromDigi.vehicle_classes || null,
        dlStatus: dlMatched ? 'VERIFIED' : 'NAME_MISMATCH',
        ...(dlNameMatch.score !== null ? { dlNameMatchScore: dlNameMatch.score } : {}),
        ...(dlMatched ? { dlVerifiedAt: now, dlRejectionReason: null } : { dlRejectionReason: 'DL name mismatch with profile' })
      };
    }

    await prisma.driverKycDetails.upsert({
      where: { driverId: saved.driverId },
      update: {
        aadhaarLast4: result.summary?.aadhaar_last4 || aadhaarLast4,
        aadhaarName: result.summary?.name || null,
        ...(parsedAadhaarDob ? { aadhaarDob: parsedAadhaarDob } : {}),
        aadhaarGender: result.summary?.gender || null,
        aadhaarState: result.summary?.state || null,
        aadhaarPincode: result.summary?.pincode || null,
        ...(nameCheck.score !== null ? { aadhaarNameMatchScore: nameCheck.score } : {}),
        aadhaarStatus,
        aadhaarVerifiedAt: result.isValid ? now : null,
        aadhaarRejectionReason: result.failureReason || null,
        ...dlAutoFields
      },
      create: {
        driverId: saved.driverId,
        aadhaarLast4: result.summary?.aadhaar_last4 || aadhaarLast4,
        aadhaarName: result.summary?.name || null,
        ...(parsedAadhaarDob ? { aadhaarDob: parsedAadhaarDob } : {}),
        aadhaarGender: result.summary?.gender || null,
        aadhaarState: result.summary?.state || null,
        aadhaarPincode: result.summary?.pincode || null,
        ...(nameCheck.score !== null ? { aadhaarNameMatchScore: nameCheck.score } : {}),
        aadhaarStatus,
        aadhaarVerifiedAt: result.isValid ? now : null,
        aadhaarRejectionReason: result.failureReason || null,
        ...dlAutoFields
      }
    });
  }

  await writeVerificationAuditLog({
    driverId: saved.driverId,
    docType: 'AADHAAR_VERIFY',
    providerName: result.providerName,
    endpoint: '/api/verification/aadhaar/verify',
    maskedRequest: { flow: mode, aadhaar_last4: aadhaarLast4 },
    rawResponse: result.rawResponse,
    latencyMs: Date.now() - start,
    result: result.status
  });

  return formatVerificationRecord(saved);
}

async function verifyAadhaar({ reqUser, body }) {
  const start = Date.now();
  const refLookup = body.reference_id || body.session_id;

  const pendingRec = await prisma.verificationRecord.findFirst({
    where: {
      verificationType: 'AADHAAR',
      OR: [
        ...(body.verification_id ? [{ id: body.verification_id }] : []),
        ...(refLookup ? [{ providerRefId: refLookup }] : [])
      ]
    },
    orderBy: { createdAt: 'desc' }
  });

  if (pendingRec && pendingRec.rawSummary?.flow === 'DIGILOCKER' && pendingRec.status === 'VERIFIED') {
    return formatVerificationRecord(pendingRec);
  }

  const mode = body.session_id || pendingRec?.rawSummary?.flow === 'DIGILOCKER' ? 'DIGILOCKER' : 'OTP';
  const aadhaarLast4 = pendingRec?.rawSummary?.aadhaar_last4 || 'XXXX';

  if (mode === 'DIGILOCKER' && pendingRec?.providerName === 'DIGILOCKER') {
    if (!body.code) {
      return formatVerificationRecord(pendingRec);
    }
    const result = await digilockerProvider.exchangeCodeAndFetchProfile({
      code: body.code,
      redirectUri: pendingRec.rawSummary?.redirect_uri,
      codeVerifier: pendingRec.rawSummary?.code_verifier
    });
    return applyAadhaarVerifyResult({ pendingRec, result, mode, aadhaarLast4, reqUser, body, start });
  }

  const provider = getKycProvider('KYC');
  const result = await provider.aadhaarVerify({
    mode,
    referenceId: body.reference_id || pendingRec?.providerRefId,
    sessionId: body.session_id || pendingRec?.providerRefId,
    otp: body.otp,
    aadhaarLast4,
    docTypes: pendingRec?.rawSummary?.doc_types
  });

  return applyAadhaarVerifyResult({ pendingRec, result, mode, aadhaarLast4, reqUser, body, start });
}

async function handleDigiLockerCallback({ code, state, sessionId }) {
  const start = Date.now();
  const lookupRef = state || sessionId;
  if (!lookupRef) {
    throw new AppError('Missing DigiLocker state or session_id in callback.', 400, null, 'DIGILOCKER_CALLBACK_INVALID');
  }

  const pendingRec = await prisma.verificationRecord.findFirst({
    where: {
      verificationType: 'AADHAAR',
      OR: [{ providerRefId: lookupRef }, { id: lookupRef }]
    },
    orderBy: { createdAt: 'desc' }
  });

  if (!pendingRec) {
    throw new AppError('DigiLocker verification session was not found.', 404, null, 'VERIFICATION_NOT_FOUND');
  }

  const aadhaarLast4 = pendingRec.rawSummary?.aadhaar_last4 || 'DIGI';
  let result;
  if (code && digilockerProvider.isConfigured()) {
    result = await digilockerProvider.exchangeCodeAndFetchProfile({
      code,
      redirectUri: pendingRec.rawSummary?.redirect_uri,
      codeVerifier: pendingRec.rawSummary?.code_verifier
    });
  } else {
    const provider = getKycProvider('KYC');
    result = await provider.aadhaarVerify({
      mode: 'DIGILOCKER',
      sessionId: pendingRec.providerRefId || sessionId,
      referenceId: pendingRec.providerRefId || sessionId,
      aadhaarLast4,
      docTypes: pendingRec.rawSummary?.doc_types
    });
  }

  return applyAadhaarVerifyResult({
    pendingRec,
    result,
    mode: 'DIGILOCKER',
    aadhaarLast4,
    reqUser: { id: pendingRec.requestedById, role: 'driver' },
    body: { driver_id: pendingRec.driverId },
    start
  });
}

async function verifyDl({ reqUser, body }) {
  const start = Date.now();
  const cleanDl = String(body.dl_number).trim().toUpperCase().replace(/[\s-]+/g, '');
  const dlMasked = maskDocumentNumber('dl', cleanDl);
  const targetDriverId = body.driver_id || body.user_id || (reqUser.role === 'driver' ? reqUser.id : null);
  const driver = await resolveOptionalDriver(targetDriverId);

  const dobDate = body.dob ? parseBookingDateInput(body.dob, 'dob') : null;
  const provider = getKycProvider('KYC');
  let rawResult;
  try {
    rawResult = await provider.verifyDl({
      dlNumber: cleanDl,
      dob: body.dob
    });
  } catch (err) {
    if (err.errorCode !== 'SANDBOX_ENDPOINT_UNAVAILABLE') throw err;
    rawResult = {
      providerName: 'DOCUMENT_SUBMISSION',
      providerRefId: null,
      status: 'PENDING',
      isValid: false,
      expiresAt: null,
      failureReason:
        'Instant DL lookup is not enabled on this Sandbox plan; submitted as PENDING for DigiLocker / document review.',
      summary: { dl_masked: dlMasked, holder_name: driver?.name || null },
      rawResponse: { fallback: 'PENDING_REVIEW', reason: err.message }
    };
  }

  const dlNameCheck = computeNameMatchScore(driver?.name, rawResult.summary?.holder_name);
  const dlMismatch = rawResult.isValid && dlNameCheck.compared && !dlNameCheck.matched;
  const result = dlMismatch
    ? {
        ...rawResult,
        status: 'FAILED',
        isValid: false,
        failureReason: `Driving Licence holder (${rawResult.summary?.holder_name}) does not match your profile name (${driver.name}).`
      }
    : rawResult;

  const now = new Date();
  const record = await prisma.verificationRecord.create({
    data: {
      verificationType: 'DL',
      referenceNumberMasked: dlMasked,
      referenceNumberEncrypted: encrypt(cleanDl),
      status: result.status,
      isValid: result.isValid,
      expiresAt: result.expiresAt,
      providerName: result.providerName,
      providerRefId: result.providerRefId,
      driverId: driver?.id || null,
      cabPartnerName: body.cab_partner_name || driver?.cabPartnerName || reqUser.name || null,
      requestedById: reqUser.id,
      rawSummary: {
        ...(result.summary || {}),
        ...(dlNameCheck.compared ? { name_match_score: dlNameCheck.score } : {})
      },
      failureReason: result.failureReason,
      verifiedAt: result.isValid ? now : null
    }
  });

  if (driver) {
    const dlStatus = dlMismatch
      ? 'NAME_MISMATCH'
      : result.status === 'EXPIRED'
        ? 'EXPIRED'
        : result.isValid
          ? 'VERIFIED'
          : result.status === 'PENDING'
            ? 'PENDING'
            : 'REJECTED';
    await prisma.driverKycDetails.upsert({
      where: { driverId: driver.id },
      update: {
        dlMasked,
        dlEncrypted: encrypt(cleanDl),
        dlName: result.summary?.holder_name || null,
        ...(dobDate ? { dlDob: dobDate } : {}),
        dlValidUptoTr: result.expiresAt || null,
        dlVehicleClasses: result.summary?.vehicle_classes || null,
        dlStatus,
        dlVerifiedAt: result.isValid ? now : null,
        dlRejectionReason: result.status === 'PENDING' ? null : result.failureReason || null
      },
      create: {
        driverId: driver.id,
        dlMasked,
        dlEncrypted: encrypt(cleanDl),
        dlName: result.summary?.holder_name || null,
        ...(dobDate ? { dlDob: dobDate } : {}),
        dlValidUptoTr: result.expiresAt || null,
        dlVehicleClasses: result.summary?.vehicle_classes || null,
        dlStatus,
        dlVerifiedAt: result.isValid ? now : null,
        dlRejectionReason: result.status === 'PENDING' ? null : result.failureReason || null
      }
    });
  }

  await writeVerificationAuditLog({
    driverId: driver?.id,
    docType: 'DL',
    providerName: result.providerName,
    endpoint: '/api/verification/dl',
    maskedRequest: { dl_masked: dlMasked },
    rawResponse: result.rawResponse,
    latencyMs: Date.now() - start,
    result: result.status
  });

  return formatVerificationRecord(record);
}

async function verifyVehicleRc({ reqUser, body }) {
  const start = Date.now();
  const cleanReg = String(body.vehicle_number).trim().toUpperCase().replace(/[\s-]+/g, '');
  const targetDriverId = body.driver_id || (reqUser.role === 'driver' ? reqUser.id : null);
  const driver = await resolveOptionalDriver(targetDriverId);
  const vehicle = await resolveOptionalVehicle(body.vehicle_id, cleanReg);

  const provider = getKycProvider('VEHICLE');
  let result;
  try {
    result = await provider.verifyVehicleRc({ vehicleNumber: cleanReg });
  } catch (err) {
    if (err.errorCode !== 'SANDBOX_ENDPOINT_UNAVAILABLE') throw err;
    result = {
      providerName: 'DOCUMENT_SUBMISSION',
      providerRefId: null,
      status: 'PENDING',
      isValid: false,
      isExpired: false,
      expiresAt: null,
      failureReason:
        'Instant RC lookup is not enabled on this Sandbox plan; submitted as PENDING. Please upload RC photo/PDF in My Vehicles.',
      summary: { vehicle_number: cleanReg, rc_status: 'PENDING' },
      rawResponse: { fallback: 'PENDING_REVIEW', reason: err.message }
    };
  }

  const now = new Date();
  const record = await prisma.verificationRecord.create({
    data: {
      verificationType: 'VEHICLE_RC',
      referenceNumberMasked: maskVehicleNumber(cleanReg),
      referenceNumberEncrypted: encrypt(cleanReg),
      status: result.status,
      isValid: result.isValid,
      expiresAt: result.expiresAt,
      providerName: result.providerName,
      providerRefId: result.providerRefId,
      driverId: driver?.id || vehicle?.driverId || null,
      vehicleId: vehicle?.id || null,
      vehicleNumber: cleanReg,
      cabPartnerName: body.cab_partner_name || driver?.cabPartnerName || reqUser.name || null,
      requestedById: reqUser.id,
      rawSummary: result.summary,
      failureReason: result.failureReason,
      verifiedAt: result.isValid ? now : null
    }
  });

  if (vehicle) {
    const nextRcStatus =
      result.status === 'EXPIRED'
        ? 'EXPIRED'
        : result.isValid
          ? 'VERIFIED'
          : result.status === 'PENDING'
            ? 'PENDING'
            : 'REJECTED';
    await prisma.vehicle.update({
      where: { id: vehicle.id },
      data: {
        rcVerified: result.isValid,
        rcStatus: nextRcStatus,
        make: result.summary?.make || vehicle.make,
        model: result.summary?.model || vehicle.model,
        fuelType: result.summary?.fuel_type || vehicle.fuelType,
        ownerName: result.summary?.owner_name || vehicle.ownerName,
        vehicleClass: result.summary?.vehicle_class || vehicle.vehicleClass,
        blacklistFlag: Boolean(result.summary?.blacklist_flag),
        verifiedAt: result.isValid ? now : null,
        rejectionReason: result.status === 'PENDING' ? null : result.failureReason || null
      }
    });
  }

  await writeVerificationAuditLog({
    driverId: driver?.id || vehicle?.driverId || null,
    vehicleId: vehicle?.id || null,
    docType: 'VEHICLE_RC',
    providerName: result.providerName,
    endpoint: '/api/verification/vehicle-rc',
    maskedRequest: { vehicle_number: cleanReg },
    rawResponse: result.rawResponse,
    latencyMs: Date.now() - start,
    result: result.status
  });

  return {
    ...formatVerificationRecord(record),
    is_expired: Boolean(result.isExpired)
  };
}

async function verifyPollutionPuc({ reqUser, body }) {
  const start = Date.now();
  const cleanReg = String(body.vehicle_number).trim().toUpperCase().replace(/[\s-]+/g, '');
  const targetDriverId = body.driver_id || (reqUser.role === 'driver' ? reqUser.id : null);
  const driver = await resolveOptionalDriver(targetDriverId);
  const vehicle = await resolveOptionalVehicle(body.vehicle_id, cleanReg);

  const provider = getKycProvider('VEHICLE');
  let result;
  try {
    result = await provider.verifyPollutionPuc({
      vehicleNumber: cleanReg,
      pucNumber: body.puc_number
    });
  } catch (err) {
    if (err.errorCode !== 'SANDBOX_ENDPOINT_UNAVAILABLE') throw err;
    result = {
      providerName: 'DOCUMENT_SUBMISSION',
      providerRefId: null,
      status: 'PENDING',
      isValid: false,
      isPucExpired: false,
      expiresAt: null,
      failureReason:
        'Instant PUC lookup is not enabled on this Sandbox plan; submitted as PENDING. Please upload PUC certificate in My Vehicles.',
      summary: {
        vehicle_number: cleanReg,
        puc_number: body.puc_number || null,
        puc_status: 'PENDING'
      },
      rawResponse: { fallback: 'PENDING_REVIEW', reason: err.message }
    };
  }

  const now = new Date();
  const record = await prisma.verificationRecord.create({
    data: {
      verificationType: 'POLLUTION_PUC',
      referenceNumberMasked: body.puc_number
        ? maskDocumentNumber('rc', body.puc_number)
        : maskVehicleNumber(cleanReg),
      referenceNumberEncrypted: body.puc_number ? encrypt(body.puc_number) : encrypt(cleanReg),
      status: result.status,
      isValid: result.isValid,
      expiresAt: result.expiresAt,
      providerName: result.providerName,
      providerRefId: result.providerRefId,
      driverId: driver?.id || vehicle?.driverId || null,
      vehicleId: vehicle?.id || null,
      vehicleNumber: cleanReg,
      cabPartnerName: body.cab_partner_name || driver?.cabPartnerName || reqUser.name || null,
      requestedById: reqUser.id,
      rawSummary: result.summary,
      failureReason: result.failureReason,
      verifiedAt: result.isValid ? now : null
    }
  });

  await writeVerificationAuditLog({
    driverId: driver?.id || vehicle?.driverId || null,
    vehicleId: vehicle?.id || null,
    docType: 'POLLUTION_PUC',
    providerName: result.providerName,
    endpoint: '/api/verification/pollution',
    maskedRequest: { vehicle_number: cleanReg },
    rawResponse: result.rawResponse,
    latencyMs: Date.now() - start,
    result: result.status
  });

  return {
    ...formatVerificationRecord(record),
    is_puc_expired: Boolean(result.isPucExpired)
  };
}

async function listVerificationHistory({ reqUser, query }) {
  const where = {};

  if (reqUser.role !== 'admin') {
    where.OR = [{ requestedById: reqUser.id }, { driverId: reqUser.id }];
  } else if (query.driver_id) {
    where.driverId = query.driver_id;
  }

  if (query.verification_type) {
    where.verificationType = query.verification_type;
  }

  if (query.status) {
    where.status = query.status;
  }

  if (query.vehicle_number) {
    where.vehicleNumber = query.vehicle_number.trim().toUpperCase().replace(/[\s-]+/g, '');
  }

  const result = await paginatePrismaQuery({
    model: prisma.verificationRecord,
    where,
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    page: query.page,
    limit: query.limit,
    cursor: query.cursor
  });

  return {
    items: result.items.map(formatVerificationRecord),
    pagination: result.pagination
  };
}

async function getVerificationById({ reqUser, id }) {
  const record = await prisma.verificationRecord.findUnique({ where: { id } });
  if (!record) {
    throw new AppError(`Verification record not found for id: ${id}`, 404, null, 'VERIFICATION_NOT_FOUND');
  }

  if (reqUser.role !== 'admin' && record.requestedById !== reqUser.id && record.driverId !== reqUser.id) {
    throw new AppError('You are not authorized to view this verification record', 403, null, 'FORBIDDEN');
  }

  return formatVerificationRecord(record);
}

// #58 GET /api/verification/summary
async function getKycSummary({ reqUser, driverId }) {
  const targetDriverId =
    reqUser.role === 'admin' && driverId ? driverId : reqUser.id;

  const [driver, kyc, bankAccounts, vehicles] = await Promise.all([
    prisma.user.findUnique({
      where: { id: targetDriverId },
      select: {
        id: true,
        name: true,
        role: true,
        verificationStatus: true,
        accountStatus: true,
        rejectionReason: true,
      },
    }),
    prisma.driverKycDetails.findUnique({ where: { driverId: targetDriverId } }),
    prisma.driverBankAccount.findMany({ where: { driverId: targetDriverId } }),
    prisma.vehicle.findMany({
      where: { driverId: targetDriverId, isActive: true },
      include: { documents: true, photos: true },
    }),
  ]);

  if (!driver) {
    throw new AppError('User not found', 404, null, 'USER_NOT_FOUND');
  }

  const primaryBank = bankAccounts.find((b) => b.isPrimary) || bankAccounts[0] || null;
  const latestVehicle = vehicles[0] || null;
  const docMap = new Map(
    (latestVehicle?.documents || []).map((d) => [d.docType, d])
  );

  const items = [
    {
      doc_type: 'AADHAAR',
      status: kyc?.aadhaarStatus || 'NOT_STARTED',
      masked_value: kyc?.aadhaarLast4 ? `XXXX-XXXX-${kyc.aadhaarLast4}` : null,
      rejection_reason: kyc?.aadhaarRejectionReason || null,
      verified_at: kyc?.aadhaarVerifiedAt || null,
    },
    {
      doc_type: 'PAN',
      status: kyc?.panStatus || 'NOT_STARTED',
      masked_value: kyc?.panMasked || null,
      rejection_reason: kyc?.panRejectionReason || null,
      verified_at: kyc?.panVerifiedAt || null,
    },
    {
      doc_type: 'DL',
      status: kyc?.dlStatus || 'NOT_STARTED',
      masked_value: kyc?.dlMasked || null,
      expiry_date: kyc?.dlValidUptoTr || kyc?.dlValidUptoNt || null,
      rejection_reason: kyc?.dlRejectionReason || null,
      verified_at: kyc?.dlVerifiedAt || null,
    },
    {
      doc_type: 'BANK',
      status: primaryBank?.status || 'NOT_STARTED',
      masked_value: primaryBank ? `XXXXXX${primaryBank.accountLast4}` : null,
      rejection_reason: primaryBank?.rejectionReason || null,
      verified_at: primaryBank?.verifiedAt || null,
    },
    ...['RC', 'INSURANCE', 'PUC', 'FITNESS', 'PERMIT'].map((vType) => {
      const d = docMap.get(vType);
      return {
        doc_type: vType,
        vehicle_id: latestVehicle?.id || null,
        vehicle_number: latestVehicle?.vehicleNumber || null,
        status:
          d?.status ||
          (vType === 'RC' ? latestVehicle?.rcStatus : null) ||
          'NOT_STARTED',
        masked_value: d?.documentNumberMasked || null,
        expiry_date: d?.expiryDate || null,
        rejection_reason: d?.rejectionReason || null,
        verified_at: d?.verifiedAt || null,
      };
    }),
  ];

  const verifiedCount = items.filter((i) => i.status === 'VERIFIED').length;
  const overallPercent = Math.round((verifiedCount / items.length) * 100);

  return {
    user_id: driver.id,
    account_status: driver.accountStatus,
    verification_status: driver.verificationStatus,
    rejection_reason: driver.rejectionReason || null,
    overall_percent: overallPercent,
    verified_count: verifiedCount,
    total_items: items.length,
    documents: items,
  };
}

// #59 POST /api/verification/resubmit
async function resubmitRejectedDocument({ reqUser, body }) {
  const targetDriverId = reqUser.id;
  const expiryDate = body.expiry_date ? parseBookingDateInput(body.expiry_date, 'expiry_date') : null;
  const maskedNumber = body.document_number
    ? maskDocumentNumber(body.doc_type.toLowerCase(), body.document_number)
    : undefined;
  const encryptedNumber = body.document_number ? encrypt(body.document_number) : undefined;

  if (['RC', 'INSURANCE', 'PUC', 'FITNESS', 'PERMIT', 'OWNER_DECLARATION'].includes(body.doc_type)) {
    const vehicle = body.vehicle_id
      ? await prisma.vehicle.findFirst({ where: { id: body.vehicle_id, driverId: targetDriverId } })
      : await prisma.vehicle.findFirst({ where: { driverId: targetDriverId, isActive: true } });

    if (!vehicle) {
      throw new AppError('Active vehicle not found for document resubmission', 404, null, 'VEHICLE_NOT_FOUND');
    }

    const updatedDoc = await prisma.vehicleDocument.upsert({
      where: {
        vehicleId_docType: { vehicleId: vehicle.id, docType: body.doc_type },
      },
      update: {
        status: 'PENDING',
        rejectionReason: null,
        ...(body.file_url ? { fileUrl: body.file_url } : {}),
        ...(maskedNumber ? { documentNumberMasked: maskedNumber } : {}),
        ...(encryptedNumber ? { documentNumberEncrypted: encryptedNumber } : {}),
        ...(expiryDate ? { expiryDate } : {}),
      },
      create: {
        vehicleId: vehicle.id,
        driverId: targetDriverId,
        docType: body.doc_type,
        fileUrl: body.file_url || '',
        documentNumberMasked: maskedNumber || null,
        documentNumberEncrypted: encryptedNumber || null,
        expiryDate,
        status: 'PENDING',
      },
    });

    return {
      resubmitted: true,
      doc_type: updatedDoc.docType,
      vehicle_id: updatedDoc.vehicleId,
      status: updatedDoc.status,
      document_number_masked: updatedDoc.documentNumberMasked,
      expiry_date: updatedDoc.expiryDate,
      allowed_correction_fields: ['document_number', 'file_url', 'expiry_date', 'correction_notes'],
      correction_notes: body.correction_notes || null,
    };
  }

  if (body.doc_type === 'BANK') {
    const bank = await prisma.driverBankAccount.findFirst({
      where: { driverId: targetDriverId },
      orderBy: [{ isPrimary: 'desc' }, { createdAt: 'desc' }],
    });
    if (!bank) {
      throw new AppError('No bank account record found to resubmit', 404, null, 'BANK_ACCOUNT_NOT_FOUND');
    }
    const updatedBank = await prisma.driverBankAccount.update({
      where: { id: bank.id },
      data: {
        status: 'PENDING',
        rejectionReason: null,
        ...(body.document_number
          ? {
              accountLast4: body.document_number.slice(-4),
              accountNumberEncrypted: encrypt(body.document_number),
            }
          : {}),
      },
    });
    return {
      resubmitted: true,
      doc_type: 'BANK',
      status: updatedBank.status,
      document_number_masked: `XXXXXX${updatedBank.accountLast4}`,
      allowed_correction_fields: ['account_number', 'ifsc', 'account_holder_name'],
    };
  }

  // Personal KYC: AADHAAR / PAN / DL
  const kycUpdate =
    body.doc_type === 'PAN'
      ? {
          panStatus: 'PENDING',
          panRejectionReason: null,
          ...(maskedNumber ? { panMasked: maskedNumber } : {}),
          ...(encryptedNumber ? { panEncrypted: encryptedNumber } : {}),
          ...(body.file_url ? { panFrontUrl: body.file_url } : {}),
        }
      : body.doc_type === 'DL'
        ? {
            dlStatus: 'PENDING',
            dlRejectionReason: null,
            ...(maskedNumber ? { dlMasked: maskedNumber } : {}),
            ...(encryptedNumber ? { dlEncrypted: encryptedNumber } : {}),
            ...(body.file_url ? { dlFrontUrl: body.file_url } : {}),
            ...(expiryDate ? { dlValidUptoTr: expiryDate } : {}),
          }
        : {
            aadhaarStatus: 'PENDING',
            aadhaarRejectionReason: null,
          };

  await prisma.driverKycDetails.upsert({
    where: { driverId: targetDriverId },
    update: kycUpdate,
    create: { driverId: targetDriverId, ...kycUpdate },
  });

  await writeVerificationAuditLog({
    driverId: targetDriverId,
    docType: `${body.doc_type}_RESUBMIT`,
    providerName: 'SELF_RESUBMIT',
    endpoint: '/api/verification/resubmit',
    maskedRequest: { doc_type: body.doc_type, has_file_url: Boolean(body.file_url) },
    rawResponse: { status: 'PENDING', correction_notes: body.correction_notes || null },
    latencyMs: 0,
    result: 'PENDING',
  });

  return {
    resubmitted: true,
    doc_type: body.doc_type,
    status: 'PENDING',
    document_number_masked: maskedNumber || null,
    expiry_date: expiryDate,
    allowed_correction_fields: ['document_number', 'file_url', 'expiry_date', 'correction_notes'],
    correction_notes: body.correction_notes || null,
  };
}

// #60 #61 #62 Insurance / Fitness / Permit Compliance Verification
async function verifyVehicleComplianceDoc({ reqUser, docType, body }) {
  const start = Date.now();
  const cleanReg = String(body.vehicle_number).trim().toUpperCase().replace(/[\s-]+/g, '');
  const certNumber = body.certificate_number || body.policy_number || body.permit_number || null;
  const vehicle = await resolveOptionalVehicle(body.vehicle_id, cleanReg);
  const mode = env.kyc.vehicleRcProvider;

  const requestedExpiry = body.expiry_date ? parseBookingDateInput(body.expiry_date, 'expiry_date') : null;
  const defaultFuture = new Date();
  defaultFuture.setMonth(defaultFuture.getMonth() + 12);
  const expiryDate = requestedExpiry || (cleanReg.endsWith('0000') ? new Date(Date.now() - 86400000 * 15) : defaultFuture);
  const isExpired = expiryDate < new Date();
  const isSandboxMode = mode === 'SANDBOX';
  const status = isExpired ? 'EXPIRED' : isSandboxMode ? 'PENDING' : 'VERIFIED';
  const providerName = isSandboxMode ? 'DOCUMENT_SUBMISSION' : 'MOCK';
  const isValid = !isExpired && !isSandboxMode;
  const maskedCert = certNumber ? maskDocumentNumber(docType.toLowerCase(), certNumber) : maskVehicleNumber(cleanReg);

  if (vehicle) {
    await prisma.vehicleDocument.upsert({
      where: { vehicleId_docType: { vehicleId: vehicle.id, docType } },
      update: {
        status,
        documentNumberMasked: maskedCert,
        ...(certNumber ? { documentNumberEncrypted: encrypt(certNumber) } : {}),
        expiryDate,
        verifiedAt: isValid ? new Date() : null,
        rejectionReason: isExpired ? `${docType} certificate expired` : null,
      },
      create: {
        vehicleId: vehicle.id,
        driverId: body.driver_id || vehicle.driverId,
        docType,
        fileUrl: `/uploads/vehicle-docs/${cleanReg}-${docType.toLowerCase()}.pdf`,
        documentNumberMasked: maskedCert,
        ...(certNumber ? { documentNumberEncrypted: encrypt(certNumber) } : {}),
        expiryDate,
        status,
        verifiedAt: isValid ? new Date() : null,
        rejectionReason: isExpired ? `${docType} certificate expired` : null,
      },
    });
  }

  await writeVerificationAuditLog({
    driverId: body.driver_id || vehicle?.driverId || reqUser.id,
    vehicleId: vehicle?.id || null,
    docType,
    providerName,
    endpoint: `/api/verification/${docType.toLowerCase()}`,
    maskedRequest: { vehicle_number: cleanReg },
    rawResponse: { status, is_expired: isExpired, doc_type: docType },
    latencyMs: Date.now() - start,
    result: status,
  });

  return {
    doc_type: docType,
    vehicle_id: vehicle?.id || null,
    vehicle_number: cleanReg,
    reference_number_masked: maskedCert,
    status,
    is_valid: isValid,
    is_expired: isExpired,
    expires_at: expiryDate,
    provider_name: providerName,
    ...(isSandboxMode && !isExpired
      ? { failure_reason: `${docType} details submitted for admin/document review.` }
      : {}),
  };
}

module.exports = {
  verifyPan,
  initAadhaar,
  verifyAadhaar,
  handleDigiLockerCallback,
  verifyDl,
  verifyVehicleRc,
  verifyPollutionPuc,
  listVerificationHistory,
  getVerificationById,
  getKycSummary,
  resubmitRejectedDocument,
  verifyVehicleComplianceDoc,
  formatVerificationRecord
};
