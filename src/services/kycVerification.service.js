const env = require('../config/env');
const prisma = require('../config/database');
const AppError = require('../utils/AppError');
const { encrypt, maskAadhaar, maskDocumentNumber } = require('../utils/crypto');
const { paginatePrismaQuery } = require('../utils/pagination');
const { parseBookingDateInput } = require('../validators/booking.validator');
const mockProvider = require('./verification/mock.provider');
const sandboxProvider = require('./verification/sandbox.provider');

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
  return {
    id: rec.id,
    verification_type: rec.verificationType,
    reference_number_masked: rec.referenceNumberMasked,
    status: rec.status,
    is_valid: rec.isValid,
    expires_at: rec.expiresAt,
    provider_name: rec.providerName,
    provider_ref_id: rec.providerRefId || null,
    driver_id: rec.driverId || null,
    vehicle_id: rec.vehicleId || null,
    vehicle_number: rec.vehicleNumber || null,
    cab_partner_name: rec.cabPartnerName || null,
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
  const result = await provider.verifyPan({
    panNumber,
    fullName: body.full_name || driver?.name,
    dob: body.dob
  });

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
      rawSummary: result.summary,
      failureReason: result.failureReason,
      verifiedAt: result.isValid ? now : null
    }
  });

  if (driver) {
    await prisma.driverKycDetails.upsert({
      where: { driverId: driver.id },
      update: {
        panMasked,
        panEncrypted: encrypt(panNumber),
        panName: result.summary?.name_on_pan || null,
        panStatus: result.isValid ? 'VERIFIED' : 'REJECTED',
        panAadhaarLinked: result.summary?.pan_aadhaar_linked ?? null,
        panVerifiedAt: result.isValid ? now : null,
        panRejectionReason: result.failureReason || null
      },
      create: {
        driverId: driver.id,
        panMasked,
        panEncrypted: encrypt(panNumber),
        panName: result.summary?.name_on_pan || null,
        panStatus: result.isValid ? 'VERIFIED' : 'REJECTED',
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
  const initRes = await provider.aadhaarInit({
    mode,
    aadhaarNumber: body.aadhaar_number,
    redirectUrl: body.redirect_url,
    docTypes: body.doc_types
  });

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
        aadhaarStatus: 'OTP_SENT'
      },
      create: {
        driverId: driver.id,
        ...(body.aadhaar_number ? { aadhaarLast4 } : {}),
        aadhaarRequestId: initRes.referenceId || initRes.sessionId,
        aadhaarStatus: 'OTP_SENT'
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
    reference_id: initRes.referenceId || initRes.sessionId,
    ...(initRes.authorizationUrl ? { authorization_url: initRes.authorizationUrl } : {}),
    ...(initRes.otpSentToMaskedMobile
      ? { otp_sent_to_masked_mobile: initRes.otpSentToMaskedMobile }
      : {}),
    expires_in: initRes.expiresIn,
    ...(initRes.mockOtp && !env.isProd ? { mock_otp: initRes.mockOtp } : {})
  };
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

  const mode = body.session_id || pendingRec?.rawSummary?.flow === 'DIGILOCKER' ? 'DIGILOCKER' : 'OTP';
  const aadhaarLast4 = pendingRec?.rawSummary?.aadhaar_last4 || 'XXXX';

  const provider = getKycProvider('KYC');
  const result = await provider.aadhaarVerify({
    mode,
    referenceId: body.reference_id || pendingRec?.providerRefId,
    sessionId: body.session_id || pendingRec?.providerRefId,
    otp: body.otp,
    aadhaarLast4,
    docTypes: pendingRec?.rawSummary?.doc_types
  });

  const now = new Date();
  const maskedFinal = `XXXX-XXXX-${result.summary?.aadhaar_last4 || aadhaarLast4}`;

  const saved = pendingRec
    ? await prisma.verificationRecord.update({
        where: { id: pendingRec.id },
        data: {
          referenceNumberMasked: maskedFinal,
          status: result.status,
          isValid: result.isValid,
          rawSummary: result.summary,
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
          driverId: body.driver_id || (reqUser.role === 'driver' ? reqUser.id : null),
          requestedById: reqUser.id,
          rawSummary: result.summary,
          failureReason: result.failureReason,
          verifiedAt: result.isValid ? now : null
        }
      });

  if (saved.driverId) {
    await prisma.driverKycDetails.upsert({
      where: { driverId: saved.driverId },
      update: {
        aadhaarLast4: result.summary?.aadhaar_last4 || aadhaarLast4,
        aadhaarName: result.summary?.name || null,
        aadhaarGender: result.summary?.gender || null,
        aadhaarState: result.summary?.state || null,
        aadhaarPincode: result.summary?.pincode || null,
        aadhaarStatus: result.isValid ? 'VERIFIED' : result.status === 'PENDING' ? 'PENDING' : 'REJECTED',
        aadhaarVerifiedAt: result.isValid ? now : null,
        aadhaarRejectionReason: result.failureReason || null
      },
      create: {
        driverId: saved.driverId,
        aadhaarLast4: result.summary?.aadhaar_last4 || aadhaarLast4,
        aadhaarName: result.summary?.name || null,
        aadhaarGender: result.summary?.gender || null,
        aadhaarState: result.summary?.state || null,
        aadhaarPincode: result.summary?.pincode || null,
        aadhaarStatus: result.isValid ? 'VERIFIED' : result.status === 'PENDING' ? 'PENDING' : 'REJECTED',
        aadhaarVerifiedAt: result.isValid ? now : null,
        aadhaarRejectionReason: result.failureReason || null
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

async function verifyDl({ reqUser, body }) {
  const start = Date.now();
  const cleanDl = String(body.dl_number).trim().toUpperCase().replace(/[\s-]+/g, '');
  const dlMasked = maskDocumentNumber('dl', cleanDl);
  const targetDriverId = body.driver_id || body.user_id || (reqUser.role === 'driver' ? reqUser.id : null);
  const driver = await resolveOptionalDriver(targetDriverId);

  const dobDate = body.dob ? parseBookingDateInput(body.dob, 'dob') : null;
  const provider = getKycProvider('KYC');
  const result = await provider.verifyDl({
    dlNumber: cleanDl,
    dob: body.dob
  });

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
      rawSummary: result.summary,
      failureReason: result.failureReason,
      verifiedAt: result.isValid ? now : null
    }
  });

  if (driver) {
    await prisma.driverKycDetails.upsert({
      where: { driverId: driver.id },
      update: {
        dlMasked,
        dlEncrypted: encrypt(cleanDl),
        dlName: result.summary?.holder_name || null,
        ...(dobDate ? { dlDob: dobDate } : {}),
        dlValidUptoTr: result.expiresAt || null,
        dlVehicleClasses: result.summary?.vehicle_classes || null,
        dlStatus:
          result.status === 'EXPIRED'
            ? 'EXPIRED'
            : result.isValid
              ? 'VERIFIED'
              : 'REJECTED',
        dlVerifiedAt: result.isValid ? now : null,
        dlRejectionReason: result.failureReason || null
      },
      create: {
        driverId: driver.id,
        dlMasked,
        dlEncrypted: encrypt(cleanDl),
        dlName: result.summary?.holder_name || null,
        ...(dobDate ? { dlDob: dobDate } : {}),
        dlValidUptoTr: result.expiresAt || null,
        dlVehicleClasses: result.summary?.vehicle_classes || null,
        dlStatus:
          result.status === 'EXPIRED'
            ? 'EXPIRED'
            : result.isValid
              ? 'VERIFIED'
              : 'REJECTED',
        dlVerifiedAt: result.isValid ? now : null,
        dlRejectionReason: result.failureReason || null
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
  const result = await provider.verifyVehicleRc({ vehicleNumber: cleanReg });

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
    await prisma.vehicle.update({
      where: { id: vehicle.id },
      data: {
        rcVerified: result.isValid,
        rcStatus:
          result.status === 'EXPIRED'
            ? 'EXPIRED'
            : result.isValid
              ? 'VERIFIED'
              : 'REJECTED',
        make: result.summary?.make || vehicle.make,
        model: result.summary?.model || vehicle.model,
        fuelType: result.summary?.fuel_type || vehicle.fuelType,
        ownerName: result.summary?.owner_name || vehicle.ownerName,
        vehicleClass: result.summary?.vehicle_class || vehicle.vehicleClass,
        blacklistFlag: Boolean(result.summary?.blacklist_flag),
        verifiedAt: result.isValid ? now : null,
        rejectionReason: result.failureReason || null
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
  const result = await provider.verifyPollutionPuc({
    vehicleNumber: cleanReg,
    pucNumber: body.puc_number
  });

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

module.exports = {
  verifyPan,
  initAadhaar,
  verifyAadhaar,
  verifyDl,
  verifyVehicleRc,
  verifyPollutionPuc,
  listVerificationHistory,
  getVerificationById,
  formatVerificationRecord
};
