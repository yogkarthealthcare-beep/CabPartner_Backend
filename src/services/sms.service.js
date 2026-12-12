const env = require('../config/env');
const httpClient = require('../utils/httpClient');
const logger = require('../utils/logger');
const AppError = require('../utils/AppError');
const { normalizeIndianMobile } = require('../validators/otpRelay.validator');

function maskMobile(phone) {
  const s = String(phone || '');
  if (s.length <= 4) return '****';
  return `${'*'.repeat(s.length - 4)}${s.slice(-4)}`;
}

async function sendOtpSms({ countryCode, phone, message, otp }) {
  const fullPhone = `${countryCode}${phone}`.replace(/\s+/g, '');

  if (env.otp.enableMmrSmsRelay && env.otp.mmrSendOtpUrl) {
    const tenDigitMobile = normalizeIndianMobile(phone);
    if ((countryCode === '+91' || countryCode === '91') && /^[6-9]\d{9}$/.test(tenDigitMobile)) {
      const headers = env.otp.mmrSmsRelaySecret
        ? { 'x-relay-secret': env.otp.mmrSmsRelaySecret }
        : {};

      try {
        const relayResponse = await httpClient.post(
          env.otp.mmrSendOtpUrl,
          {
            mobile_no: tenDigitMobile,
            otp: String(otp),
          },
          { headers }
        );

        return {
          provider: 'mmr-sms-relay',
          delivered: true,
          providerResponse: relayResponse.data,
        };
      } catch (err) {
        logger.error(
          {
            provider: 'mmr-sms-relay',
            mobile: maskMobile(tenDigitMobile),
            status: err.response?.status || null,
            err: err.message,
          },
          'MMR custom OTP SMS delivery failed'
        );

        throw new AppError(
          'Failed to deliver OTP via SMS provider. Please try again.',
          502,
          null,
          'SMS_RELAY_FAILED'
        );
      }
    }
  }

  if (env.otp.mode === 'mock') {
    logger.info(
      {
        provider: 'mock-sms',
        phoneTail: String(phone || '').slice(-4),
        messageLength: String(message || '').length,
      },
      'Mock OTP SMS dispatched'
    );
    return { provider: 'mock', delivered: true };
  }

  if (!env.otp.smsBaseUrl || !env.otp.smsApiKey || env.otp.smsApiKey === 'your-sms-api-key') {
    throw new AppError(
      'SMS provider is not configured for live OTP delivery.',
      503,
      null,
      'SMS_PROVIDER_NOT_CONFIGURED'
    );
  }

  const response = await httpClient.post(
    `${env.otp.smsBaseUrl.replace(/\/+$/, '')}/otp`,
    {
      mobile: fullPhone,
      otp,
      sender: env.otp.smsSenderId,
      message,
    },
    {
      headers: {
        authkey: env.otp.smsApiKey,
      },
    }
  );

  return {
    provider: 'sms-gateway',
    delivered: true,
    providerResponse: response.data,
  };
}

module.exports = {
  sendOtpSms,
};
