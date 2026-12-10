const env = require('../config/env');
const httpClient = require('../utils/httpClient');
const logger = require('../utils/logger');

async function sendOtpSms({ countryCode, phone, message, otp }) {
  const fullPhone = `${countryCode}${phone}`.replace(/\s+/g, '');

  if (env.otp.mode === 'mock') {
    logger.info(
      {
        provider: 'mock-sms',
        phoneTail: phone.slice(-4),
        messageLength: message.length
      },
      'Mock OTP SMS dispatched'
    );
    return { provider: 'mock', delivered: true };
  }

  const response = await httpClient.post(
    `${env.otp.smsBaseUrl.replace(/\/+$/, '')}/otp`,
    {
      mobile: fullPhone,
      otp,
      sender: env.otp.smsSenderId,
      message
    },
    {
      headers: {
        authkey: env.otp.smsApiKey
      }
    }
  );

  return {
    provider: 'sms-gateway',
    delivered: true,
    providerResponse: response.data
  };
}

module.exports = {
  sendOtpSms
};
