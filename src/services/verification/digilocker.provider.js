const crypto = require('crypto');
const env = require('../../config/env');
const httpClient = require('../../utils/httpClient');
const AppError = require('../../utils/AppError');

function isPlaceholder(val) {
  const s = String(val || '').trim().toLowerCase();
  return (
    !s ||
    s.length < 6 ||
    s.startsWith('your-') ||
    s.includes('placeholder') ||
    s.includes('changeme') ||
    s === 'test' ||
    s === 'none'
  );
}

function isConfigured() {
  return (
    !isPlaceholder(env.kyc.digilockerClientId) &&
    !isPlaceholder(env.kyc.digilockerClientSecret)
  );
}

function getAuthorizeBaseUrl() {
  const configured = env.kyc.digilockerBaseUrl || 'https://api.digitallocker.gov.in';
  // Standard DigiLocker API host serves OAuth under /public/oauth2/1/*
  return configured.replace(/\/+$/, '');
}

function generatePkcePair() {
  const verifier = crypto.randomBytes(32).toString('base64url');
  const challenge = crypto.createHash('sha256').update(verifier).digest('base64url');
  return { verifier, challenge };
}

function createAuthSession({ state, redirectUrl, docTypes }) {
  if (!isConfigured()) {
    throw new AppError(
      'DigiLocker OAuth credentials (DIGILOCKER_CLIENT_ID and DIGILOCKER_CLIENT_SECRET) are not configured.',
      503,
      null,
      'DIGILOCKER_CREDENTIALS_MISSING'
    );
  }

  const baseUrl = getAuthorizeBaseUrl();
  const callbackUrl = redirectUrl || `${env.publicBaseUrl}/api/verification/digilocker/callback`;
  const { verifier, challenge } = generatePkcePair();

  const params = new URLSearchParams({
    response_type: 'code',
    client_id: env.kyc.digilockerClientId,
    redirect_uri: callbackUrl,
    state,
    code_challenge: challenge,
    code_challenge_method: 'S256'
  });

  return {
    providerName: 'DIGILOCKER',
    flow: 'DIGILOCKER',
    docTypes: Array.isArray(docTypes) && docTypes.length > 0 ? docTypes : ['aadhaar'],
    sessionId: state,
    referenceId: state,
    authorizationUrl: `${baseUrl}/public/oauth2/1/authorize?${params.toString()}`,
    codeVerifier: verifier,
    redirectUri: callbackUrl,
    expiresIn: 600,
    rawResponse: {
      provider: 'DIGILOCKER',
      state,
      redirect_uri: callbackUrl,
      status: 'initiated'
    }
  };
}

function extractXmlTag(xml, tag) {
  const match = new RegExp(`<[^>]*${tag}[^>]*>([^<]+)</`, 'i').exec(xml || '') ||
    new RegExp(`${tag}="([^"]+)"`, 'i').exec(xml || '');
  return match ? match[1].trim() : null;
}

async function exchangeCodeAndFetchProfile({ code, redirectUri, codeVerifier }) {
  if (!isConfigured()) {
    throw new AppError(
      'DigiLocker OAuth credentials are not configured.',
      503,
      null,
      'DIGILOCKER_CREDENTIALS_MISSING'
    );
  }

  const baseUrl = getAuthorizeBaseUrl();
  const tokenParams = new URLSearchParams({
    grant_type: 'authorization_code',
    code: String(code).trim(),
    client_id: env.kyc.digilockerClientId,
    client_secret: env.kyc.digilockerClientSecret,
    redirect_uri: redirectUri || `${env.publicBaseUrl}/api/verification/digilocker/callback`,
    ...(codeVerifier ? { code_verifier: codeVerifier } : {})
  });

  let tokenData;
  try {
    const tokenRes = await httpClient.post(
      `${baseUrl}/public/oauth2/1/token`,
      tokenParams.toString(),
      {
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' }
      }
    );
    tokenData = tokenRes.data || {};
  } catch (err) {
    const providerMsg = err.response?.data?.error_description || err.response?.data?.message || err.message;
    throw new AppError(
      `DigiLocker token exchange failed: ${providerMsg}`,
      err.response?.status === 400 ? 400 : 502,
      { provider_status: err.response?.status || null },
      'DIGILOCKER_AUTH_FAILED'
    );
  }

  const accessToken = tokenData.access_token;
  if (!accessToken) {
    throw new AppError(
      'DigiLocker did not return an access_token.',
      502,
      null,
      'DIGILOCKER_AUTH_INVALID_RESPONSE'
    );
  }

  const authHeaders = { Authorization: `Bearer ${accessToken}` };
  let userProfile = {};
  try {
    const userRes = await httpClient.get(`${baseUrl}/public/oauth2/2/user`, { headers: authHeaders });
    userProfile = userRes.data || {};
  } catch (_err) {
    userProfile = {};
  }

  let eaadhaarData = {};
  try {
    const xmlRes = await httpClient.get(`${baseUrl}/public/oauth2/3/xml/eaadhaar`, { headers: authHeaders });
    const xmlStr = typeof xmlRes.data === 'string' ? xmlRes.data : JSON.stringify(xmlRes.data || '');
    const uid = extractXmlTag(xmlStr, 'uid');
    eaadhaarData = {
      uidLast4: uid ? uid.slice(-4) : null,
      name: extractXmlTag(xmlStr, 'name'),
      dob: extractXmlTag(xmlStr, 'dob'),
      gender: extractXmlTag(xmlStr, 'gender'),
      state: extractXmlTag(xmlStr, 'state'),
      pincode: extractXmlTag(xmlStr, 'pc')
    };
  } catch (_err) {
    eaadhaarData = {};
  }

  const last4 = eaadhaarData.uidLast4 ||
    (userProfile.eaadhaar_uid ? String(userProfile.eaadhaar_uid).slice(-4) : 'DIGI');

  return {
    providerName: 'DIGILOCKER',
    status: 'VERIFIED',
    isValid: true,
    expiresAt: null,
    failureReason: null,
    summary: {
      flow: 'DIGILOCKER',
      aadhaar_last4: last4,
      name: eaadhaarData.name || userProfile.name || null,
      dob: eaadhaarData.dob || userProfile.dob || null,
      gender: eaadhaarData.gender || userProfile.gender || null,
      state: eaadhaarData.state || null,
      pincode: eaadhaarData.pincode || null
    },
    rawResponse: {
      flow: 'DIGILOCKER',
      verified: true,
      aadhaar_last4: last4,
      has_profile: Boolean(userProfile.name || eaadhaarData.name)
    }
  };
}

module.exports = {
  isConfigured,
  createAuthSession,
  exchangeCodeAndFetchProfile
};
