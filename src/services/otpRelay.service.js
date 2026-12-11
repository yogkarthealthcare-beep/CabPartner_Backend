const crypto = require('crypto');
const bcrypt = require('bcrypt');
const prisma = require('../config/database');
const env = require('../config/env');
const httpClient = require('../utils/httpClient');
const logger = require('../utils/logger');
const AppError = require('../utils/AppError');

const DEFAULT_COUNTRY_CODE = '+91';

function generateSixDigitOtp() {
  return crypto.randomInt(100000, 1000000).toString();
}

function maskMobile(mobileNo) {
  const s = String(mobileNo || '');
  if (s.length <= 4) return '****';
  return `${'*'.repeat(s.length - 4)}${s.slice(-4)}`;
}

async function sendOtp({ mobile_no, purpose = 'Login' }) {
  const otpCode = generateSixDigitOtp();
  const otpHash = await bcrypt.hash(otpCode, 10);
  const expiryMinutes = env.otp.relayExpiryMinutes || 10;
  const expiresInSeconds = expiryMinutes * 60;
  const expiresAt = new Date(Date.now() + expiresInSeconds * 1000);

  const created = await prisma.$transaction(async (tx) => {
    await tx.otp.updateMany({
      where: {
        countryCode: DEFAULT_COUNTRY_CODE,
        phone: mobile_no,
        purpose,
        isUsed: false,
      },
      data: { isUsed: true },
    });

    return tx.otp.create({
      data: {
        countryCode: DEFAULT_COUNTRY_CODE,
        phone: mobile_no,
        purpose,
        otpHash,
        expiresAt,
        isUsed: false,
      },
    });
  });

  if (env.otp.enableMmrSmsRelay) {
    try {
      const headers = env.otp.mmrSmsRelaySecret
        ? { 'x-relay-secret': env.otp.mmrSmsRelaySecret }
        : {};

      await httpClient.post(
        env.otp.mmrSendOtpUrl,
        {
          mobile_no,
          otp: otpCode,
        },
        { headers }
      );
    } catch (err) {
      await prisma.otp.update({
        where: { id: created.id },
        data: { isUsed: true },
      });

      logger.error(
        {
          purpose,
          mobile: maskMobile(mobile_no),
          status: err.response?.status || null,
          err: err.message,
        },
        'MMR SMS relay failed while sending OTP'
      );

      throw new AppError(
        'Failed to deliver OTP via SMS provider. Please try again.',
        502,
        null,
        'SMS_RELAY_FAILED'
      );
    }
  } else {
    logger.info(
      { purpose, mobile: maskMobile(mobile_no), relayEnabled: false },
      'Token-free OTP generated (MMR SMS relay disabled in current environment)'
    );
  }

  const data = {
    mobile_no,
    purpose,
    expires_in_seconds: expiresInSeconds,
  };

  if (!env.isProd && !env.otp.enableMmrSmsRelay && env.otp.mode === 'mock') {
    data.mock_otp = otpCode;
  }

  return data;
}

async function verifyOtp({ mobile_no, otp_code, purpose = 'Login' }) {
  const otpRecord = await prisma.otp.findFirst({
    where: {
      countryCode: DEFAULT_COUNTRY_CODE,
      phone: mobile_no,
      purpose,
      isUsed: false,
    },
    orderBy: { createdAt: 'desc' },
  });

  if (!otpRecord) {
    throw new AppError('Invalid or expired OTP', 401, null, 'INVALID_OR_EXPIRED_OTP');
  }

  if (otpRecord.expiresAt <= new Date()) {
    await prisma.otp.update({
      where: { id: otpRecord.id },
      data: { isUsed: true },
    });
    throw new AppError('Invalid or expired OTP', 401, null, 'INVALID_OR_EXPIRED_OTP');
  }

  if (otpRecord.attempts >= env.otp.maxAttempts) {
    await prisma.otp.update({
      where: { id: otpRecord.id },
      data: { isUsed: true },
    });
    throw new AppError('Invalid or expired OTP', 401, null, 'INVALID_OR_EXPIRED_OTP');
  }

  const isMatch = await bcrypt.compare(String(otp_code), otpRecord.otpHash);
  if (!isMatch) {
    const nextAttempts = otpRecord.attempts + 1;
    await prisma.otp.update({
      where: { id: otpRecord.id },
      data: {
        attempts: nextAttempts,
        isUsed: nextAttempts >= env.otp.maxAttempts,
      },
    });
    throw new AppError('Invalid or expired OTP', 401, null, 'INVALID_OR_EXPIRED_OTP');
  }

  const claimed = await prisma.otp.updateMany({
    where: {
      id: otpRecord.id,
      isUsed: false,
    },
    data: { isUsed: true },
  });

  if (claimed.count === 0) {
    throw new AppError('Invalid or expired OTP', 401, null, 'INVALID_OR_EXPIRED_OTP');
  }

  return {
    verified: true,
    mobile_no,
    purpose,
  };
}

module.exports = {
  sendOtp,
  verifyOtp,
};
