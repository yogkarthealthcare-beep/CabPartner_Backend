const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
const env = require('../config/env');
const prisma = require('../config/database');
const AppError = require('../utils/AppError');
const {
  encrypt,
  sha256,
  generateNumericOtp,
  maskAadhaar,
  maskDocumentNumber
} = require('../utils/crypto');
const settingsService = require('./settings.service');
const smsService = require('./sms.service');
const {
  ALL_ACCOUNT_STATUSES,
  getAccountPermissions,
  parseJwtExpirySeconds
} = require('../utils/accountPermissions');
const { getDriverSubscriptionSummary } = require('../utils/driverAccess');
const { toPublicUrl } = require('../config/uploads');

function signUserToken(user) {
  return jwt.sign(
    {
      sub: user.id,
      role: user.role,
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
      tokenType: 'registration'
    },
    env.jwt.secret,
    { expiresIn: env.jwt.regExpiresIn }
  );
}

function signAdminToken(admin) {
  return jwt.sign(
    {
      sub: admin.id,
      role: 'admin',
      tokenType: 'admin'
    },
    env.jwt.secret,
    { expiresIn: env.jwt.adminExpiresIn }
  );
}

function normalizePhoneInput(countryCode, phone) {
  const cc = String(countryCode).trim().startsWith('+')
    ? String(countryCode).trim()
    : `+${String(countryCode).trim()}`;
  const cleanedPhone = String(phone).trim().replace(/\s+/g, '');
  return { countryCode: cc, phone: cleanedPhone };
}

async function sendOtp({ countryCode, phone }) {
  const normalized = normalizePhoneInput(countryCode, phone);
  const otp = generateNumericOtp(6);
  const otpHash = await bcrypt.hash(otp, 10);
  const expiresAt = new Date(Date.now() + env.otp.expiryMinutes * 60 * 1000);

  const createdOtp = await prisma.$transaction(async (tx) => {
    await tx.otp.updateMany({
      where: {
        countryCode: normalized.countryCode,
        phone: normalized.phone,
        purpose: 'Login',
        isUsed: false
      },
      data: { isUsed: true }
    });

    return tx.otp.create({
      data: {
        countryCode: normalized.countryCode,
        phone: normalized.phone,
        purpose: 'Login',
        otpHash,
        expiresAt,
        attempts: 0,
        isUsed: false
      }
    });
  });

  const smsText = await settingsService.renderTemplate(
    'otp_sms_template',
    { otp },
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

  const result = {
    countryCode: normalized.countryCode,
    phone: normalized.phone,
    expiresInSeconds: env.otp.expiryMinutes * 60
  };

  if (env.otp.mode === 'mock' && !env.isProd && !env.otp.enableMmrSmsRelay) {
    result.mockOtp = otp;
  }

  return result;
}

async function verifyOtp({ countryCode, phone, otp }) {
  const normalized = normalizePhoneInput(countryCode, phone);

  const otpRecord = await prisma.otp.findFirst({
    where: {
      countryCode: normalized.countryCode,
      phone: normalized.phone,
      purpose: 'Login',
      isUsed: false
    },
    orderBy: { createdAt: 'desc' }
  });

  if (!otpRecord) {
    throw new AppError('No active OTP found. Please request a new OTP.', 400);
  }

  if (otpRecord.expiresAt < new Date()) {
    await prisma.otp.update({
      where: { id: otpRecord.id },
      data: { isUsed: true }
    });
    throw new AppError('OTP has expired. Please request a new OTP.', 400);
  }

  if (otpRecord.attempts >= env.otp.maxAttempts) {
    await prisma.otp.update({
      where: { id: otpRecord.id },
      data: { isUsed: true }
    });
    throw new AppError('Maximum OTP attempts exceeded. Please request a new OTP.', 400);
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
      400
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
    const registrationToken = signRegistrationToken(normalized);
    return {
      isNewUser: true,
      token: registrationToken,
      registrationTokenExpiresInSeconds: parseJwtExpirySeconds(env.jwt.regExpiresIn, 1800),
      supportedRoles: ['travelAgent', 'driver'],
      mobileVerified: true,
      user: null
    };
  }

  const token = signUserToken(user);
  const [roleLabel, subSummary] = await Promise.all([
    settingsService.getRoleLabel(user.role),
    user.role === 'driver' ? getDriverSubscriptionSummary(user.id) : Promise.resolve(null)
  ]);
  const permissions = getAccountPermissions(user);

  return {
    isNewUser: false,
    token,
    tokenExpiresInSeconds: parseJwtExpirySeconds(env.jwt.expiresIn, 2592000),
    mobileVerified: true,
    supportedAccountStatuses: ALL_ACCOUNT_STATUSES,
    user: {
      ...user,
      ...(user.role === 'driver' ? { driver_id: user.id } : {}),
      full_name: user.name,
      mobile_no: user.phone,
      country_code: user.countryCode,
      account_status: user.accountStatus,
      verification_status: user.verificationStatus,
      profile_photo_url: user.profilePhoto ? toPublicUrl(user.profilePhoto) : null,
      ...(subSummary ? {
        has_active_subscription: subSummary.has_active_subscription,
        active_subscription: subSummary.subscription
      } : {}),
      roleLabel,
      permissions
    }
  };
}

async function registerUser({
  countryCode,
  phone,
  role = 'travelAgent',
  name,
  full_name,
  email,
  agency_name,
  business_type,
  gst_number,
  state,
  city,
  address,
  pincode,
  terms_accepted,
  privacy_accepted,
  fcm_token,
  documents = []
}) {
  const existing = await prisma.user.findUnique({
    where: {
      countryCode_phone: { countryCode, phone }
    }
  });

  if (existing) {
    throw new AppError('User is already registered with this phone number.', 409, null, 'USER_ALREADY_EXISTS');
  }

  const resolvedName = String(full_name || name || '').trim();
  const roleLabel = await settingsService.getRoleLabel(role);
  const now = new Date();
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

  const createdUser = await prisma.$transaction(async (tx) => {
    const user = await tx.user.create({
      data: {
        countryCode,
        phone,
        name: resolvedName,
        role,
        email: email || null,
        agencyName: agency_name || null,
        businessType: business_type || null,
        gstNumber: gst_number || null,
        state: state || null,
        city: city || null,
        address: address || null,
        pincode: pincode || null,
        fcmToken: fcm_token || null,
        termsAcceptedAt: terms_accepted ? now : null,
        privacyAcceptedAt: privacy_accepted ? now : null,
        lastLoginAt: now,
        verificationStatus: 'pending',
        accountStatus: role === 'travelAgent' ? 'APPROVED' : 'PENDING_REVIEW'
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

    if (fcm_token) {
      await tx.deviceToken.upsert({
        where: { fcmToken: fcm_token },
        update: { userId: user.id, isActive: true },
        create: {
          userId: user.id,
          fcmToken: fcm_token,
          platform: 'ANDROID',
          isActive: true
        }
      });
    }

    if (Array.isArray(documents) && documents.length > 0) {
      for (const doc of documents) {
        const isAadhaar = doc.docType === 'aadhaar';
        await tx.userDocument.create({
          data: {
            userId: user.id,
            docType: doc.docType,
            docNumberMasked: isAadhaar
              ? maskAadhaar(doc.docNumber)
              : maskDocumentNumber(doc.docType, doc.docNumber),
            docNumberEncrypted: isAadhaar ? null : encrypt(doc.docNumber),
            fileUrl: doc.fileUrl,
            status: 'pending',
            consentGivenAt: doc.consentGiven ? now : now
          }
        });
      }
    }

    await tx.notification.create({
      data: {
        userId: user.id,
        type: 'WELCOME',
        title: welcomeTitle,
        body: welcomeBody
      }
    });

    return user;
  });

  const token = signUserToken(createdUser);
  const permissions = getAccountPermissions(createdUser);
  return {
    token,
    tokenExpiresInSeconds: parseJwtExpirySeconds(env.jwt.expiresIn, 2592000),
    supportedAccountStatuses: ALL_ACCOUNT_STATUSES,
    user: {
      ...createdUser,
      roleLabel,
      permissions
    }
  };
}

async function adminLogin({ email, password }) {
  const normalizedEmail = email.trim().toLowerCase();
  const admin = await prisma.adminUser.findUnique({
    where: { email: normalizedEmail }
  });

  if (!admin || !admin.isActive) {
    throw new AppError('Invalid email or password', 401);
  }

  const validPassword = await bcrypt.compare(password, admin.passwordHash);
  if (!validPassword) {
    throw new AppError('Invalid email or password', 401);
  }

  const token = signAdminToken(admin);
  return {
    token,
    admin: {
      id: admin.id,
      name: admin.name,
      email: admin.email,
      role: 'admin',
      isActive: admin.isActive,
      createdAt: admin.createdAt,
      updatedAt: admin.updatedAt
    }
  };
}

async function logout({ token, payload }) {
  const tokenHash = sha256(token);
  const expiresAt = payload?.exp
    ? new Date(payload.exp * 1000)
    : new Date(Date.now() + 24 * 60 * 60 * 1000);

  await prisma.revokedToken.upsert({
    where: { tokenHash },
    update: { expiresAt },
    create: { tokenHash, expiresAt }
  });
}

async function getMe(reqUser) {
  const [roleLabel, subSummary] = await Promise.all([
    settingsService.getRoleLabel(reqUser.role),
    reqUser.role === 'driver' ? getDriverSubscriptionSummary(reqUser.id) : Promise.resolve(null)
  ]);
  const permissions = reqUser.role === 'admin' ? null : getAccountPermissions(reqUser);
  const onboardingCompleted = reqUser.role === 'driver'
    ? Boolean(
        reqUser.name && reqUser.dob && reqUser.city && reqUser.state && reqUser.address && reqUser.pincode
      )
    : undefined;
  return {
    ...reqUser,
    ...(reqUser.role === 'driver'
      ? {
          driver_id: reqUser.id,
          onboarding_completed: onboardingCompleted,
          has_active_subscription: subSummary?.has_active_subscription ?? false,
          active_subscription: subSummary?.subscription ?? null
        }
      : {}),
    ...(reqUser.role !== 'admin'
      ? {
          full_name: reqUser.name,
          mobile_no: reqUser.phone,
          country_code: reqUser.countryCode,
          account_status: reqUser.accountStatus,
          verification_status: reqUser.verificationStatus,
          profile_photo_url: reqUser.profilePhoto ? toPublicUrl(reqUser.profilePhoto) : null
        }
      : {}),
    roleLabel,
    ...(permissions ? { permissions, supportedAccountStatuses: ALL_ACCOUNT_STATUSES } : {})
  };
}

async function refreshToken(reqUser) {
  if (!reqUser || !reqUser.id || reqUser.role === 'admin') {
    throw new AppError('Token refresh is supported for authenticated users and drivers.', 400);
  }
  const token = signUserToken(reqUser);
  return {
    token,
    tokenExpiresInSeconds: parseJwtExpirySeconds(env.jwt.expiresIn, 2592000)
  };
}

module.exports = {
  sendOtp,
  verifyOtp,
  registerUser,
  adminLogin,
  logout,
  getMe,
  refreshToken
};
