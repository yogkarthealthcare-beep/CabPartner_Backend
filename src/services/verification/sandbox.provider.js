const axios = require('axios');
const env = require('../../config/env');
const httpClient = require('../../utils/httpClient');
const AppError = require('../../utils/AppError');

let cachedToken = null;
let cachedTokenExpiresAt = 0;
let cachedApiVersion = null;

function resolveEffectiveBaseUrl() {
  const { baseUrl, apiKey } = env.kyc.sandbox;
  if (apiKey && apiKey.startsWith('key_test_') && baseUrl === 'https://api.sandbox.co.in') {
    return 'https://test-api.sandbox.co.in';
  }
  return baseUrl;
}

function assertSandboxCredentials() {
  const { apiKey, apiSecret } = env.kyc.sandbox;
  if (!apiKey || !apiSecret) {
    throw new AppError(
      'Sandbox API credentials (SANDBOX_API_KEY and SANDBOX_API_SECRET) are not configured in environment.',
      503,
      null,
      'SANDBOX_CREDENTIALS_MISSING'
    );
  }
}

async function getAccessToken(forceRefresh = false) {
  assertSandboxCredentials();

  if (!forceRefresh && cachedToken && Date.now() < cachedTokenExpiresAt - 60000) {
    return cachedToken;
  }

  const baseUrl = resolveEffectiveBaseUrl();
  const { apiKey, apiSecret, apiVersion } = env.kyc.sandbox;
  const candidateVersions = Array.from(new Set([cachedApiVersion, apiVersion, '1.0', '1.0.0'].filter(Boolean)));

  let lastErr;
  for (const version of candidateVersions) {
    try {
      const response = await httpClient.post(
        `${baseUrl}/authenticate`,
        {},
        {
          headers: {
            'x-api-key': apiKey,
            'x-api-secret': apiSecret,
            'x-api-version': version,
            'Content-Type': 'application/json'
          }
        }
      );

      const token =
        response.data?.access_token ||
        response.data?.data?.access_token ||
        response.data?.token;

      if (!token) {
        throw new AppError(
          'Sandbox authentication succeeded but did not return an access_token',
          502,
          null,
          'SANDBOX_AUTH_INVALID_RESPONSE'
        );
      }

      cachedToken = token;
      cachedApiVersion = version;
      cachedTokenExpiresAt = Date.now() + 23 * 60 * 60 * 1000;
      return cachedToken;
    } catch (err) {
      if (err instanceof AppError) throw err;
      lastErr = err;
      const status = err.response?.status;
      if (status !== 400 && status !== 404) {
        break;
      }
    }
  }

  const status = lastErr?.response?.status;
  const providerMsg = lastErr?.response?.data?.message || lastErr?.message || 'Unknown error';
  throw new AppError(
    `Sandbox authentication failed: ${providerMsg}`,
    status === 401 || status === 403 ? 502 : 503,
    { provider_status: status || null },
    'SANDBOX_AUTH_FAILED'
  );
}

async function sandboxRequest(method, path, payload = undefined) {
  const baseUrl = resolveEffectiveBaseUrl();
  const { apiKey, apiVersion } = env.kyc.sandbox;
  let token = await getAccessToken(false);

  const execute = async (bearerToken) =>
    httpClient.request({
      method,
      url: `${baseUrl}${path.startsWith('/') ? path : `/${path}`}`,
      ...(payload !== undefined ? { data: payload } : {}),
      headers: {
        Authorization: bearerToken,
        'x-api-key': apiKey,
        'x-api-version': cachedApiVersion || apiVersion,
        'Content-Type': 'application/json'
      }
    });

  let res;
  try {
    res = await execute(token);
  } catch (err) {
    if (err.response?.status === 401) {
      token = await getAccessToken(true);
      try {
        res = await execute(token);
      } catch (retryErr) {
        return handleSandboxAxiosError(retryErr, path);
      }
    } else {
      return handleSandboxAxiosError(err, path);
    }
  }

  // Some Sandbox endpoints return HTTP 200 with `{ code: 4xx/5xx, message: ... }` inside body
  const bodyCode = Number(res?.data?.code);
  if (Number.isInteger(bodyCode) && bodyCode >= 400) {
    return handleSandboxAxiosError(
      {
        message: res.data?.message || `Sandbox returned code ${bodyCode}`,
        response: { status: bodyCode, data: res.data }
      },
      path
    );
  }
  return res;
}

function handleSandboxAxiosError(err, path) {
  const status = err.response?.status;
  const providerData = err.response?.data || {};
  const providerMessage = providerData.message || providerData.error || err.message;

  if (status === 400 || status === 422) {
    throw new AppError(
      `Verification provider rejected input: ${providerMessage}`,
      status,
      { provider_path: path, provider_message: providerMessage },
      'SANDBOX_VALIDATION_ERROR'
    );
  }

  if (status === 410) {
    throw new AppError(
      providerMessage ||
        'UIDAI discontinued Aadhaar OKYC OTP endpoint. Use mode="DIGILOCKER" with redirect_url instead.',
      410,
      { provider_status: 410, provider_path: path },
      'AADHAAR_OKYC_DISCONTINUED'
    );
  }

  if (status === 402 || /credit|balance|wallet|quota/i.test(String(providerMessage || ''))) {
    throw new AppError(
      `Sandbox verification credits exhausted (${providerMessage}). Please recharge your Sandbox.co.in credits or submit for admin review.`,
      402,
      { provider_status: status || 402, provider_path: path, provider_message: providerMessage },
      'SANDBOX_INSUFFICIENT_CREDITS'
    );
  }

  if (status === 403 || status === 404) {
    throw new AppError(
      `Sandbox plan or endpoint unavailable for ${path}: ${providerMessage}`,
      502,
      { provider_status: status, provider_path: path, provider_message: providerMessage },
      'SANDBOX_ENDPOINT_UNAVAILABLE'
    );
  }

  if (status === 429) {
    throw new AppError(
      'Sandbox rate limit reached. Please try again shortly.',
      429,
      { provider_status: 429 },
      'SANDBOX_RATE_LIMITED'
    );
  }

  throw new AppError(
    `Sandbox KYC provider error: ${providerMessage}`,
    502,
    { provider_status: status || null, provider_path: path },
    'SANDBOX_PROVIDER_ERROR'
  );
}

function parseMaybeDate(str) {
  if (!str) return null;
  const d = new Date(str);
  return Number.isNaN(d.getTime()) ? null : d;
}

function formatPanDob(dob) {
  if (!dob) return '01/01/1990';
  if (dob instanceof Date && !Number.isNaN(dob.getTime())) {
    const dd = String(dob.getUTCDate()).padStart(2, '0');
    const mm = String(dob.getUTCMonth() + 1).padStart(2, '0');
    const yyyy = dob.getUTCFullYear();
    return `${dd}/${mm}/${yyyy}`;
  }
  const s = String(dob).trim().split('T')[0];
  const ddmmyyyy = /^(\d{2})[-/](\d{2})[-/](\d{4})$/.exec(s);
  if (ddmmyyyy) {
    return `${ddmmyyyy[1]}/${ddmmyyyy[2]}/${ddmmyyyy[3]}`;
  }
  const yyyymmdd = /^(\d{4})[-/](\d{2})[-/](\d{2})$/.exec(s);
  if (yyyymmdd) {
    return `${yyyymmdd[3]}/${yyyymmdd[2]}/${yyyymmdd[1]}`;
  }
  return s;
}

async function verifyPan({ panNumber, fullName, dob }) {
  const cleanPan = String(panNumber).trim().toUpperCase();
  const masked = `${cleanPan.slice(0, 2)}XXXXXX${cleanPan.slice(-2)}`;

  const res = await sandboxRequest('POST', '/kyc/pan/verify', {
    '@entity': 'in.co.sandbox.kyc.pan_verification.request',
    pan: cleanPan,
    name_as_per_pan: fullName || 'Cab Partner User',
    date_of_birth: formatPanDob(dob),
    consent: 'Y',
    reason: 'Cab Partner KYC verification'
  });

  const data = res.data?.data || res.data || {};
  const statusStr = String(data.status || '').toLowerCase();
  const isValid = statusStr === 'valid' || data.valid === true;

  return {
    providerName: 'SANDBOX',
    providerRefId: res.data?.transaction_id || data.reference_id || null,
    status: isValid ? 'VERIFIED' : 'FAILED',
    isValid,
    expiresAt: null,
    failureReason: isValid
      ? null
      : data.status_description || data.remarks || data.message || 'PAN reported invalid by provider',
    summary: {
      pan_masked: masked,
      name_on_pan: data.name_as_per_pan || data.full_name || null,
      category: data.category || null,
      status_code: data.status_code || null,
      status_description: data.status_description || null,
      remarks: data.remarks || null,
      pan_aadhaar_linked:
        data.aadhaar_seeding_status !== undefined
          ? String(data.aadhaar_seeding_status).toUpperCase() === 'Y'
          : null,
      name_match: data.name_as_per_pan_match ?? null,
      date_of_birth_match: data.date_of_birth_match ?? null
    },
    rawResponse: {
      transaction_id: res.data?.transaction_id || null,
      status: data.status || null,
      status_code: data.status_code || null,
      category: data.category || null,
      aadhaar_seeding_status: data.aadhaar_seeding_status || null
    }
  };
}

async function aadhaarInit({ mode = 'OTP', aadhaarNumber, redirectUrl, docTypes }) {
  if (mode === 'DIGILOCKER') {
    let requestedDocs =
      Array.isArray(docTypes) && docTypes.length > 0 ? docTypes : ['aadhaar'];
    const callbackUrl =
      redirectUrl || `${env.publicBaseUrl.replace(/\/+$/, '')}/api/verification/digilocker/callback`;

    let res;
    try {
      res = await sandboxRequest('POST', '/kyc/digilocker/sessions/init', {
        '@entity': 'in.co.sandbox.kyc.digilocker.session.request',
        flow: 'signin',
        doc_types: requestedDocs,
        redirect_url: callbackUrl
      });
    } catch (err) {
      if ((err.statusCode === 400 || err.statusCode === 422) && requestedDocs.length > 1) {
        requestedDocs = ['aadhaar'];
        res = await sandboxRequest('POST', '/kyc/digilocker/sessions/init', {
          '@entity': 'in.co.sandbox.kyc.digilocker.session.request',
          flow: 'signin',
          doc_types: requestedDocs,
          redirect_url: callbackUrl
        });
      } else {
        throw err;
      }
    }

    const data = res.data?.data || res.data || {};
    return {
      providerName: 'SANDBOX',
      flow: 'DIGILOCKER',
      docTypes: requestedDocs,
      sessionId: data.session_id || data.id,
      referenceId: data.session_id || data.id,
      authorizationUrl: data.authorization_url || data.url || null,
      expiresIn: 600,
      rawResponse: {
        session_id: data.session_id || data.id,
        doc_types: requestedDocs,
        status: data.status || 'initiated'
      }
    };
  }

  const res = await sandboxRequest('POST', '/kyc/aadhaar/okyc/otp', {
    '@entity': 'in.co.sandbox.kyc.aadhaar.okyc.otp.request',
    aadhaar_number: String(aadhaarNumber).trim(),
    consent: 'Y',
    reason: 'Cab Partner Aadhaar verification'
  });

  const data = res.data?.data || res.data || {};
  if (!data.reference_id) {
    throw new AppError(
      data.message || 'Aadhaar OTP could not be sent (invalid Aadhaar or mobile not linked)',
      422,
      { provider_message: data.message || null },
      'AADHAAR_OTP_SEND_FAILED'
    );
  }

  return {
    providerName: 'SANDBOX',
    flow: 'OTP',
    referenceId: String(data.reference_id),
    aadhaarLast4: String(aadhaarNumber).trim().slice(-4),
    otpSentToMaskedMobile: data.message || 'Aadhaar-linked mobile',
    expiresIn: 600,
    rawResponse: {
      reference_id: data.reference_id,
      message: data.message || 'OTP sent'
    }
  };
}

function pickXmlField(xml, attrOrTag) {
  const s = String(xml || '');
  const attr = new RegExp(`\\b${attrOrTag}="([^"]*)"`, 'i').exec(s);
  if (attr && attr[1].trim()) return attr[1].trim();
  const tag = new RegExp(`<[^>]*\\b${attrOrTag}[^>]*>([^<]+)</`, 'i').exec(s);
  return tag && tag[1].trim() ? tag[1].trim() : null;
}

function parseDigiLockerDocumentPayload(raw) {
  if (!raw) return {};
  if (typeof raw === 'object' && !Buffer.isBuffer(raw)) {
    const poi = raw.UidData?.Poi || raw.Poi || raw.CertificateData?.KycRes?.UidData?.Poi || {};
    const poa = raw.UidData?.Poa || raw.Poa || raw.CertificateData?.KycRes?.UidData?.Poa || {};
    const uid = raw.uid || raw.UidData?.uid || raw.CertificateData?.KycRes?.UidData?.uid || null;
    return {
      ...raw,
      uid: uid || raw.uid || null,
      name: raw.name || raw.holder_name || poi.name || null,
      dob: raw.date_of_birth || raw.dob || poi.dob || poi.yob || null,
      gender: raw.gender || poi.gender || null,
      address: raw.address || {
        state: poa.state || raw.state || null,
        pc: poa.pc || raw.pincode || null
      }
    };
  }

  const text = String(raw).trim();
  if (text.startsWith('{') || text.startsWith('[')) {
    try {
      const parsed = JSON.parse(text);
      return parseDigiLockerDocumentPayload(parsed?.data || parsed);
    } catch (_e) {
      // Fallback to XML extraction
    }
  }

  return {
    uid: pickXmlField(text, 'uid'),
    name: pickXmlField(text, 'name'),
    dob: pickXmlField(text, 'dob') || pickXmlField(text, 'yob'),
    gender: pickXmlField(text, 'gender'),
    dl_number: pickXmlField(text, 'dl_number') || pickXmlField(text, 'dlNo') || pickXmlField(text, 'number'),
    valid_upto: pickXmlField(text, 'valid_upto') || pickXmlField(text, 'expiry_date'),
    address: {
      state: pickXmlField(text, 'state'),
      pc: pickXmlField(text, 'pc') || pickXmlField(text, 'pincode')
    }
  };
}

async function fetchDigiLockerDocumentData(sessionId, docType) {
  const docRes = await sandboxRequest('GET', `/kyc/digilocker/sessions/${sessionId}/documents/${docType}`);
  const docData = docRes.data?.data || docRes.data || {};
  const directParsed = parseDigiLockerDocumentPayload(docData);
  const files = Array.isArray(docData.files) ? docData.files : [];
  if (files.length === 0 || (directParsed.name && (directParsed.uid || directParsed.dl_number))) {
    return directParsed;
  }

  for (const fileEntry of files) {
    const fileUrl = fileEntry?.url || fileEntry?.download_url;
    if (!fileUrl) continue;
    try {
      const fileRes = await axios.get(fileUrl, {
        timeout: env.httpClient.timeoutMs,
        responseType: 'text',
        transformResponse: [(d) => d]
      });
      const fromFile = parseDigiLockerDocumentPayload(fileRes.data);
      if (fromFile.name || fromFile.uid || fromFile.dob || fromFile.dl_number) {
        return {
          ...directParsed,
          ...fromFile,
          address: {
            state: fromFile.address?.state || directParsed.address?.state || null,
            pc: fromFile.address?.pc || directParsed.address?.pc || null
          }
        };
      }
    } catch (_err) {
      // Ignore individual S3 file fetch failures and continue inspecting remaining files
    }
  }
  return directParsed;
}

async function aadhaarVerify({ mode = 'OTP', referenceId, otp, sessionId, aadhaarLast4 = 'XXXX', docTypes }) {
  if (mode === 'DIGILOCKER') {
    const statusRes = await sandboxRequest('GET', `/kyc/digilocker/sessions/${sessionId}/status`);
    const statusData = statusRes.data?.data || statusRes.data || {};
    const sessStatus = String(statusData.status || '').toLowerCase();
    const isSucceeded = ['succeeded', 'success', 'consented', 'completed', 'authenticated', 'verified'].includes(sessStatus);

    if (!isSucceeded) {
      return {
        providerName: 'SANDBOX',
        providerRefId: sessionId,
        status: sessStatus === 'failed' || sessStatus === 'expired' ? 'FAILED' : 'PENDING',
        isValid: false,
        expiresAt: null,
        failureReason: `DigiLocker session status: ${statusData.status || 'pending'}`,
        summary: { flow: 'DIGILOCKER', session_id: sessionId, session_status: statusData.status },
        rawResponse: { flow: 'DIGILOCKER', status: statusData.status }
      };
    }

    const docData = await fetchDigiLockerDocumentData(sessionId, 'aadhaar');
    const maskedUid = docData.uid ? String(docData.uid).slice(-4) : aadhaarLast4;

    let dlSummary = null;
    const consented = Array.isArray(statusData.documents_consented) ? statusData.documents_consented : [];
    const requestedDocs = Array.isArray(docTypes) ? docTypes : [];
    if (consented.includes('driving_license') || requestedDocs.includes('driving_license')) {
      try {
        const dlData = await fetchDigiLockerDocumentData(sessionId, 'driving_license');
        if (dlData.name || dlData.dl_number) {
          dlSummary = {
            holder_name: dlData.name || dlData.holder_name || null,
            dl_number: dlData.dl_number || null,
            dl_number_last4: dlData.dl_number ? String(dlData.dl_number).slice(-4) : null,
            valid_upto: dlData.valid_upto || dlData.expiry_date || null,
            vehicle_classes: dlData.cov || dlData.vehicle_classes || null
          };
        }
      } catch (_dlErr) {
        dlSummary = null;
      }
    }

    return {
      providerName: 'SANDBOX',
      providerRefId: sessionId,
      status: 'VERIFIED',
      isValid: true,
      expiresAt: null,
      failureReason: null,
      summary: {
        flow: 'DIGILOCKER',
        aadhaar_last4: maskedUid,
        name: docData.name || null,
        dob: docData.date_of_birth || docData.dob || null,
        gender: docData.gender || null,
        state: docData.address?.state || null,
        pincode: docData.address?.pc || docData.pincode || null,
        ...(dlSummary ? { driving_license: dlSummary } : {})
      },
      rawResponse: { flow: 'DIGILOCKER', verified: true, aadhaar_last4: maskedUid }
    };
  }

  const res = await sandboxRequest('POST', '/kyc/aadhaar/okyc/otp/verify', {
    '@entity': 'in.co.sandbox.kyc.aadhaar.okyc.request',
    reference_id: String(referenceId),
    otp: String(otp).trim()
  });

  const data = res.data?.data || res.data || {};
  const statusStr = String(data.status || '').toUpperCase();
  const isValid = statusStr === 'VALID' || Boolean(data.name);

  return {
    providerName: 'SANDBOX',
    providerRefId: String(referenceId),
    status: isValid ? 'VERIFIED' : 'FAILED',
    isValid,
    expiresAt: null,
    failureReason: isValid ? null : data.message || 'Aadhaar OTP verification failed',
    summary: {
      flow: 'OTP',
      aadhaar_last4: aadhaarLast4,
      name: data.name || null,
      dob: data.date_of_birth || data.dob || null,
      gender: data.gender || null,
      state: data.address?.state || null,
      pincode: data.address?.pincode || data.address?.pc || null
    },
    rawResponse: {
      status: data.status || null,
      aadhaar_last4: aadhaarLast4,
      name_present: Boolean(data.name)
    }
  };
}

async function verifyDl({ dlNumber, dob }) {
  const cleanDl = String(dlNumber).trim().toUpperCase().replace(/[\s-]+/g, '');
  const masked = cleanDl.length > 4 ? `${'X'.repeat(cleanDl.length - 4)}${cleanDl.slice(-4)}` : 'XXXX';

  const res = await sandboxRequest('POST', env.kyc.sandbox.dlPath, {
    dl_number: cleanDl,
    ...(dob ? { dob } : {}),
    consent: 'Y',
    reason: 'Cab Partner Driving Licence verification'
  });

  const data = res.data?.data || res.data || {};
  const validUpto = parseMaybeDate(data.valid_upto_tr || data.valid_upto || data.expiry_date);
  const isExpired = validUpto ? validUpto < new Date() : false;
  const dlStatusUpper = String(data.status || '').toUpperCase();
  const hasHolder = Boolean(data.name || data.holder_name);
  const isValid =
    !isExpired &&
    (['VALID', 'ACTIVE', 'VERIFIED'].includes(dlStatusUpper) ||
      (!dlStatusUpper && hasHolder));

  return {
    providerName: 'SANDBOX',
    providerRefId: res.data?.transaction_id || data.reference_id || null,
    status: isExpired ? 'EXPIRED' : isValid ? 'VERIFIED' : 'FAILED',
    isValid,
    expiresAt: validUpto,
    failureReason: isExpired
      ? 'Driving licence validity expired'
      : !isValid
        ? data.message || 'Driving licence could not be verified by provider'
        : null,
    summary: {
      dl_masked: masked,
      holder_name: data.name || data.holder_name || null,
      vehicle_classes: data.cov || data.vehicle_classes || [],
      is_expired: isExpired
    },
    rawResponse: { status: data.status || null, dl_masked: masked }
  };
}

async function verifyVehicleRc({ vehicleNumber }) {
  const cleanReg = String(vehicleNumber).trim().toUpperCase().replace(/[\s-]+/g, '');

  const res = await sandboxRequest('POST', env.kyc.sandbox.rcPath, {
    vehicle_number: cleanReg,
    rc_number: cleanReg,
    consent: 'Y',
    reason: 'Cab Partner Vehicle RC verification'
  });

  const data = res.data?.data || res.data || {};
  const rcExpiry = parseMaybeDate(data.fit_upto || data.rc_expiry_date || data.valid_upto);
  const isExpired = rcExpiry ? rcExpiry < new Date() : false;
  const rcStatusUpper = String(data.rc_status || data.status || '').toUpperCase();
  const hasOwner = Boolean(data.owner_name);
  const isValid =
    !isExpired &&
    (['ACTIVE', 'VALID', 'VERIFIED'].includes(rcStatusUpper) ||
      (!rcStatusUpper && hasOwner));

  return {
    providerName: 'SANDBOX',
    providerRefId: res.data?.transaction_id || data.reference_id || null,
    status: isExpired ? 'EXPIRED' : isValid ? 'VERIFIED' : 'FAILED',
    isValid,
    isExpired,
    expiresAt: rcExpiry,
    failureReason: isExpired
      ? 'Vehicle RC or fitness validity expired'
      : !isValid
        ? data.message || 'Vehicle RC could not be verified by provider'
        : null,
    summary: {
      vehicle_number: cleanReg,
      owner_name: data.owner_name || null,
      make: data.maker_description || data.make || null,
      model: data.maker_model || data.model || null,
      vehicle_class: data.vehicle_class || null,
      fuel_type: data.fuel_type || null,
      registration_date: data.registration_date || null,
      fitness_upto: data.fit_upto || null,
      insurance_upto: data.insurance_upto || null,
      puc_upto: data.pucc_upto || null,
      rc_status: data.rc_status || null,
      is_expired: isExpired
    },
    rawResponse: { rc_status: data.rc_status || null, vehicle_number: cleanReg }
  };
}

async function verifyPollutionPuc({ vehicleNumber, pucNumber }) {
  const cleanReg = String(vehicleNumber).trim().toUpperCase().replace(/[\s-]+/g, '');

  const res = await sandboxRequest('POST', env.kyc.sandbox.pucPath, {
    vehicle_number: cleanReg,
    ...(pucNumber ? { puc_number: pucNumber } : {}),
    consent: 'Y',
    reason: 'Cab Partner Vehicle PUC verification'
  });

  const data = res.data?.data || res.data || {};
  const pucExpiry = parseMaybeDate(data.pucc_upto || data.valid_upto || data.expiry_date);
  const isPucExpired = pucExpiry ? pucExpiry < new Date() : false;
  const isValid = !isPucExpired;

  return {
    providerName: 'SANDBOX',
    providerRefId: res.data?.transaction_id || data.reference_id || null,
    status: isPucExpired ? 'EXPIRED' : 'VERIFIED',
    isValid,
    isPucExpired,
    expiresAt: pucExpiry,
    failureReason: isPucExpired ? 'PUC certificate expired' : null,
    summary: {
      vehicle_number: cleanReg,
      puc_number: data.pucc_number || pucNumber || null,
      valid_upto: data.pucc_upto || data.valid_upto || null,
      is_puc_expired: isPucExpired
    },
    rawResponse: { status: isPucExpired ? 'EXPIRED' : 'VALID', vehicle_number: cleanReg }
  };
}

module.exports = {
  verifyPan,
  aadhaarInit,
  aadhaarVerify,
  verifyDl,
  verifyVehicleRc,
  verifyPollutionPuc,
  handleSandboxAxiosError,
  parseDigiLockerDocumentPayload
};
