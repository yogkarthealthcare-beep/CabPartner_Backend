const path = require('path');
require('dotenv').config();
const { ensureDatabaseUrl } = require('./dbUrl');

const databaseUrl = ensureDatabaseUrl(process.env);

const toInt = (val, fallback) => {
  const parsed = parseInt(val, 10);
  return Number.isNaN(parsed) ? fallback : parsed;
};

const env = {
  nodeEnv: process.env.NODE_ENV || 'development',
  isProd: process.env.NODE_ENV === 'production',
  port: toInt(process.env.PORT, 5000),
  publicBaseUrl: (process.env.PUBLIC_BASE_URL || `http://localhost:${toInt(process.env.PORT, 5000)}`).replace(/\/+$/, ''),
  uploadBaseDir: path.resolve(process.cwd(), process.env.UPLOAD_BASE_DIR || 'uploads'),
  uploadRelativeDir: (process.env.UPLOAD_BASE_DIR || 'uploads').replace(/^\/+|\/+$/g, ''),
  logLevel: process.env.LOG_LEVEL || 'info',
  corsOrigin: process.env.CORS_ORIGIN || '*',

  databaseUrl,

  jwt: {
    secret: process.env.JWT_SECRET || 'dev-insecure-fallback-secret-change-me',
    expiresIn: process.env.JWT_EXPIRES_IN || '30d',
    regExpiresIn: process.env.JWT_REG_EXPIRES_IN || '30m',
    adminExpiresIn: process.env.JWT_ADMIN_EXPIRES_IN || '12h'
  },

  encryptionKey: process.env.ENCRYPTION_KEY || 'dev-encryption-key-change-in-production',

  otp: {
    mode: (process.env.OTP_MODE || 'mock').toLowerCase(),
    expiryMinutes: toInt(process.env.OTP_EXPIRY_MINUTES, 5),
    maxAttempts: toInt(process.env.OTP_MAX_ATTEMPTS, 3),
    smsBaseUrl: process.env.SMS_PROVIDER_BASE_URL || '',
    smsApiKey: process.env.SMS_PROVIDER_API_KEY || '',
    smsSenderId: process.env.SMS_SENDER_ID || 'CABPRT',
    mmrSendOtpUrl: process.env.MMR_SEND_OTP_URL || 'https://api.mmrconstructions.in/api/auth/send-custom-otp',
    mmrSmsRelaySecret: process.env.MMR_SMS_RELAY_SECRET || '',
    enableMmrSmsRelay: String(process.env.ENABLE_MMR_SMS_RELAY || 'true').toLowerCase() === 'true',
    relayExpiryMinutes: toInt(process.env.OTP_RELAY_EXPIRY_MINUTES, 10)
  },

  kyc: {
    mode: (process.env.KYC_PROVIDER_MODE || process.env.KYC_MODE || (process.env.SANDBOX_API_KEY && process.env.SANDBOX_API_SECRET ? 'SANDBOX' : 'MOCK')).toUpperCase(),
    providerMode: (
      process.env.KYC_PROVIDER_MODE ||
      (process.env.SANDBOX_API_KEY && process.env.SANDBOX_API_SECRET ? 'SANDBOX' : process.env.KYC_MODE || 'MOCK')
    ).toUpperCase(),
    vehicleRcProvider: (
      process.env.VEHICLE_RC_PROVIDER ||
      process.env.KYC_PROVIDER_MODE ||
      (process.env.SANDBOX_API_KEY && process.env.SANDBOX_API_SECRET ? 'SANDBOX' : 'MOCK')
    ).toUpperCase(),
    provider: (process.env.KYC_PROVIDER || 'sandbox').toLowerCase(),
    sandbox: {
      baseUrl: (
        process.env.SANDBOX_BASE_URL ||
        ((process.env.SANDBOX_API_KEY || '').startsWith('key_test_')
          ? 'https://test-api.sandbox.co.in'
          : 'https://api.sandbox.co.in')
      ).replace(/\/+$/, ''),
      apiKey: process.env.SANDBOX_API_KEY || '',
      apiSecret: process.env.SANDBOX_API_SECRET || '',
      apiVersion: process.env.SANDBOX_API_VERSION || '1.0.0',
      dlPath: process.env.SANDBOX_DL_PATH || '/kyc/dl/verify',
      rcPath: process.env.SANDBOX_RC_PATH || '/kyc/vehicle/rc/verify',
      pucPath: process.env.SANDBOX_PUC_PATH || '/kyc/vehicle/puc/verify'
    },
    surepassBaseUrl: process.env.SUREPASS_BASE_URL || '',
    surepassApiToken: process.env.SUREPASS_API_TOKEN || '',
    webhookSecret: process.env.KYC_WEBHOOK_SECRET || '',
    digilockerBaseUrl: (process.env.DIGILOCKER_BASE_URL || 'https://api.digitallocker.gov.in').replace(/\/+$/, ''),
    digilockerClientId: process.env.DIGILOCKER_CLIENT_ID || '',
    digilockerClientSecret: process.env.DIGILOCKER_CLIENT_SECRET || ''
  },

  apiKey: {
    required: String(process.env.REQUIRE_API_KEY || 'false').toLowerCase() === 'true',
    value: process.env.X_API_KEY || ''
  },

  fcm: {
    mode: (process.env.FCM_MODE || 'mock').toLowerCase(),
    baseUrl: process.env.FCM_BASE_URL || 'https://fcm.googleapis.com/fcm/send',
    serverKey: process.env.FCM_SERVER_KEY || ''
  },

  demo: {
    enableEndpoints: String(process.env.ENABLE_DEMO_ENDPOINTS || 'false').toLowerCase() === 'true',
    demoOtpEnabled: String(process.env.DEMO_OTP_ENABLED || 'false').toLowerCase() === 'true',
    driverMobile: process.env.DEMO_DRIVER_MOBILE || '9999900001',
    driverOtp: process.env.DEMO_DRIVER_OTP || '123456'
  },

  payment: {
    mode: (process.env.PAYMENT_MODE || 'mock').toLowerCase(),
    razorpayBaseUrl: process.env.RAZORPAY_BASE_URL || 'https://api.razorpay.com/v1',
    razorpayKeyId: process.env.RAZORPAY_KEY_ID || '',
    razorpayKeySecret: process.env.RAZORPAY_KEY_SECRET || '',
    razorpayWebhookSecret: process.env.RAZORPAY_WEBHOOK_SECRET || ''
  },

  httpClient: {
    timeoutMs: toInt(process.env.HTTP_CLIENT_TIMEOUT_MS, 15000),
    maxRetries: toInt(process.env.HTTP_CLIENT_MAX_RETRIES, 2)
  }
};

module.exports = env;
