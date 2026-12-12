const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
const env = require('../config/env');
const prisma = require('../config/database');
const AppError = require('../utils/AppError');
const { toPublicUrl } = require('../config/uploads');
const { parseUserDate } = require('../utils/dateFormat');
const settingsService = require('./settings.service');
const smsService = require('./sms.service');
const {
  ALL_ACCOUNT_STATUSES,
  getAccountPermissions,
  parseJwtExpirySeconds
} = require('../utils/accountPermissions');

function normalizePhone(countryCode, mobileNo) {
  const cc = String(countryCode || '+91').trim().startsWith('+')
    ? String(countryCode || '+91').trim()
    : `+${String(countryCode || '91').trim()}`;
  const phone = String(mobileNo).trim().replace(/\s+/g, '');
  return { countryCode: cc, phone };
}

function signDriverToken(user) {
  return jwt.sign(
    {
      sub: user.id,
      role: 'driver',
      tokenType: 'user'
    },
    env.jwt.secret,
    { expiresIn: env.jwt.expiresIn }
  );
}

function signRegistrationToken({ countryCode, phone }) {
  return jwt.sign(
    {
      countryCode,
      phone,
      role: 'driver',
      tokenType: 'registration'
    },
    env.jwt.secret,
    { expiresIn: env.jwt.regExpiresIn }
  );
}

function formatDriverProfile(user, extra = {}) {
  if (!user) return null;
  return {
    id: user.id,
    country_code: user.countryCode,
    mobile_no: user.phone,
    full_name: user.name,
    role: user.role,
    dob: user.dob,
    email: user.email || null,
    gender: user.gender || null,
    city: user.city || null,
    state: user.state || null,
    address: user.address || null,
    pincode: user.pincode || null,
    profile_photo: user.profilePhoto || null,
    profile_photo_url: user.profilePhoto ? toPublicUrl(user.profilePhoto) : null,
    cab_partner_name: user.cabPartnerName || 'SELF_OPERATED',
    driver_type: user.driverType || 'SELF_DRIVEN',
    experience_years: user.experienceYears ?? null,
    languages: Array.isArray(user.languages) ? user.languages : [],
    service_cities: Array.isArray(user.serviceCities) ? user.serviceCities : [],
    emergency_contact_name: user.emergencyContactName || null,
    emergency_contact_phone: user.emergencyContactPhone || null,
    referral_code: user.referralCode || null,
    verification_status: user.verificationStatus,
    account_status: user.accountStatus,
    rejection_reason: user.rejectionReason || null,
    suspended_reason: user.suspendedReason || null,
    reviewed_by: user.reviewedBy || null,
    reviewed_at: user.reviewedAt || null,
    is_available: Boolean(user.isAvailable),
    is_online: Boolean(user.isOnline),
    is_demo: Boolean(user.isDemo),
    average_rating: Number(user.averageRating || 0),
    rating_count: user.ratingCount || 0,
    last_login_at: user.lastLoginAt || null,
    terms_accepted_at: user.termsAcceptedAt || null,
    privacy_accepted_at: user.privacyAcceptedAt || null,
    created_at: user.createdAt,
    updated_at: user.updatedAt,
    ...extra
  };
}

function validateDriverAge(dobDate) {
  const now = new Date();
  const ageDiff = now.getFullYear() - dobDate.getFullYear();
  const monthDiff = now.getMonth() - dobDate.getMonth();
  const dayDiff = now.getDate() - dobDate.getDate();
  const actualAge = monthDiff < 0 || (monthDiff === 0 && dayDiff < 0) ? ageDiff - 1 : ageDiff;
  if (actualAge < 18) {
    throw new AppError('Driver must be at least 18 years old', 400, null, 'UNDERAGE_DRIVER');
  }
}

async function sendDriverOtp({ country_code, mobile_no }) {
  const normalized = normalizePhone(country_code, mobile_no);

  const isDemoAccount =
    env.demo.demoOtpEnabled && normalized.phone === String(env.demo.driverMobile).trim();

  const { generateNumericOtp } = require('../utils/crypto');
  const otp = isDemoAccount ? env.demo.driverOtp : generateNumericOtp(6);
  const otpHash = await bcrypt.hash(otp, 10);
  const expiresAt = new Date(Date.now() + env.otp.expiryMinutes * 60 * 1000);

  const createdOtp = await prisma.$transaction(async (tx) => {
    await tx.otp.updateMany({
      where: {
        countryCode: normalized.countryCode,
        phone: normalized.phone,
        purpose: 'DriverLogin',
        isUsed: false
      },
      data: { isUsed: true }
    });

    return tx.otp.create({
      data: {
        countryCode: normalized.countryCode,
        phone: normalized.phone,
        purpose: 'DriverLogin',
        otpHash,
        expiresAt,
        attempts: 0,
        isUsed: false
      }
    });
  });

  if (!isDemoAccount) {
    const roleLabelDriver = await settingsService.getRoleLabel('driver');
    const smsText = await settingsService.renderTemplate(
      'otp_sms_template',
      { otp, role_label: roleLabelDriver },
      {
        isKey: true,
        fallbackTemplate: 'Your {{app_name}} OTP is {{otp}}. Valid for 5 minutes.'
      }
    );

    try {
      await smsService.sendOtpSms({
        countryCode: normalized.countryCode,
        phone: normalized.phone,
        message: smsText,
        otp
      });
    } catch (err) {
      await prisma.otp.update({
        where: { id: createdOtp.id },
        data: { isUsed: true }
      });
      throw err;
    }
  }

  const result = {
    country_code: normalized.countryCode,
    mobile_no: normalized.phone,
    expires_in_seconds: env.otp.expiryMinutes * 60
  };

  if ((env.otp.mode === 'mock' && !env.isProd && !env.otp.enableMmrSmsRelay) || isDemoAccount) {
    result.mock_otp = otp;
  }

  return result;
}

async function verifyDriverOtp({ country_code, mobile_no, otp }) {
  const normalized = normalizePhone(country_code, mobile_no);

  const otpRecord = await prisma.otp.findFirst({
    where: {
      countryCode: normalized.countryCode,
      phone: normalized.phone,
      purpose: 'DriverLogin',
      isUsed: false
    },
    orderBy: { createdAt: 'desc' }
  });

  if (!otpRecord) {
    throw new AppError(
      'No active OTP found. Please request a new OTP.',
      400,
      null,
      'OTP_NOT_FOUND'
    );
  }

  if (otpRecord.expiresAt < new Date()) {
    await prisma.otp.update({
      where: { id: otpRecord.id },
      data: { isUsed: true }
    });
    throw new AppError('OTP has expired. Please request a new OTP.', 400, null, 'OTP_EXPIRED');
  }

  if (otpRecord.attempts >= env.otp.maxAttempts) {
    await prisma.otp.update({
      where: { id: otpRecord.id },
      data: { isUsed: true }
    });
    throw new AppError(
      'Maximum OTP attempts exceeded. Please request a new OTP.',
      400,
      null,
      'OTP_ATTEMPTS_EXCEEDED'
    );
  }

  const isMatch = await bcrypt.compare(String(otp), otpRecord.otpHash);
  if (!isMatch) {
    const nextAttempts = otpRecord.attempts + 1;
    await prisma.otp.update({
      where: { id: otpRecord.id },
      data: {
        attempts: nextAttempts,
        isUsed: nextAttempts >= env.otp.maxAttempts
      }
    });
    const remaining = Math.max(0, env.otp.maxAttempts - nextAttempts);
    throw new AppError(
      remaining > 0
        ? `Invalid OTP. ${remaining} attempt(s) remaining.`
        : 'Invalid OTP. Maximum attempts exceeded.',
      400,
      null,
      'INVALID_OTP'
    );
  }

  await prisma.otp.update({
    where: { id: otpRecord.id },
    data: { isUsed: true }
  });

  const user = await prisma.user.findUnique({
    where: {
      countryCode_phone: {
        countryCode: normalized.countryCode,
        phone: normalized.phone
      }
    }
  });

  if (!user) {
    return {
      is_new_user: true,
      token: signRegistrationToken(normalized),
      registration_token_expires_in_seconds: parseJwtExpirySeconds(env.jwt.regExpiresIn, 1800),
      supported_roles: ['driver'],
      mobile_verified: true,
      driver: null
    };
  }

  if (user.isDeleted) {
    throw new AppError('This driver account has been deleted.', 401, null, 'ACCOUNT_DELETED');
  }

  if (user.role !== 'driver') {
    throw new AppError(
      'This phone number is already registered with a non-driver role.',
      403,
      null,
      'ROLE_MISMATCH'
    );
  }

  const updated = await prisma.user.update({
    where: { id: user.id },
    data: { lastLoginAt: new Date() }
  });

  const roleLabel = await settingsService.getRoleLabel('driver');

  return {
    is_new_user: false,
    token: signDriverToken(updated),
    token_expires_in_seconds: parseJwtExpirySeconds(env.jwt.expiresIn, 2592000),
    mobile_verified: true,
    supported_account_statuses: ALL_ACCOUNT_STATUSES,
    driver: {
      ...formatDriverProfile(updated, { role_label: roleLabel }),
      permissions: getAccountPermissions(updated)
    }
  };
}

async function registerDriver({ countryCode, phone, body }) {
  const existing = await prisma.user.findUnique({
    where: { countryCode_phone: { countryCode, phone } }
  });

  if (existing) {
    throw new AppError(
      'Driver is already registered with this mobile number.',
      409,
      null,
      'DRIVER_ALREADY_EXISTS'
    );
  }

  const dobDate = parseUserDate(body.dob, 'date');
  validateDriverAge(dobDate);

  const roleLabel = await settingsService.getRoleLabel('driver');
  const welcomeTitle = await settingsService.renderTemplate(
    'welcome_notification_title',
    { role_label: roleLabel },
    { isKey: true, fallbackTemplate: 'Welcome to {{app_name}}' }
  );
  const welcomeBody = await settingsService.renderTemplate(
    'welcome_notification_body',
    { role_label: roleLabel },
    {
      isKey: true,
      fallbackTemplate: 'Your {{role_label}} account is registered on {{app_name}} and pending verification.'
    }
  );

  const now = new Date();

  const created = await prisma.$transaction(async (tx) => {
    const user = await tx.user.create({
      data: {
        countryCode,
        phone,
        name: body.full_name,
        role: 'driver',
        dob: dobDate,
        email: body.email || null,
        gender: body.gender || null,
        city: body.city,
        state: body.state,
        address: body.address,
        pincode: body.pincode,
        cabPartnerName: body.cab_partner_name || 'SELF_OPERATED',
        driverType: body.driver_type || 'SELF_DRIVEN',
        experienceYears: body.experience_years ?? null,
        languages: body.languages || [],
        serviceCities: body.service_cities || [],
        emergencyContactName: body.emergency_contact_name || null,
        emergencyContactPhone: body.emergency_contact_phone || null,
        referralCode: body.referral_code || null,
        fcmToken: body.fcm_token || null,
        lastLoginAt: now,
        termsAcceptedAt: now,
        privacyAcceptedAt: now,
        verificationStatus: 'pending',
        accountStatus: 'PENDING_REVIEW',
        isAvailable: false
      }
    });

    await tx.wallet.create({
      data: {
        userId: user.id,
        balance: 0,
        currency: 'INR',
        status: 'ACTIVE'
      }
    });

    await tx.driverKycDetails.create({
      data: {
        driverId: user.id
      }
    });

    if (body.fcm_token) {
      await tx.deviceToken.upsert({
        where: { fcmToken: body.fcm_token },
        update: { userId: user.id, isActive: true },
        create: {
          userId: user.id,
          fcmToken: body.fcm_token,
          platform: 'ANDROID',
          isActive: true
        }
      });
    }

    await tx.notification.create({
      data: {
        userId: user.id,
        title: welcomeTitle,
        body: welcomeBody
      }
    });

    return user;
  });

  return {
    token: signDriverToken(created),
    token_expires_in_seconds: parseJwtExpirySeconds(env.jwt.expiresIn, 2592000),
    supported_account_statuses: ALL_ACCOUNT_STATUSES,
    driver: {
      ...formatDriverProfile(created, { role_label: roleLabel }),
      permissions: getAccountPermissions(created)
    }
  };
}

module.exports = {
  formatDriverProfile,
  validateDriverAge,
  sendDriverOtp,
  verifyDriverOtp,
  registerDriver
};
