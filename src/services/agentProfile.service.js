const fs = require('fs');
const path = require('path');
const bcrypt = require('bcrypt');
const prisma = require('../config/database');
const env = require('../config/env');
const AppError = require('../utils/AppError');
const { sha256 } = require('../utils/crypto');
const { toPublicUrl, verifyUploadedFileMagicBytes } = require('../config/uploads');
const { ALL_ACCOUNT_STATUSES, getAccountPermissions } = require('../utils/accountPermissions');
const { formatBooking } = require('./booking.service');
const settingsService = require('./settings.service');

async function formatAgentProfile(user) {
  if (!user) return null;
  const roleLabel = await settingsService.getRoleLabel(user.role);
  return {
    id: user.id,
    country_code: user.countryCode,
    mobile_no: user.phone,
    full_name: user.name,
    name: user.name,
    role: user.role,
    role_label: roleLabel,
    email: user.email || null,
    agency_name: user.agencyName || null,
    business_type: user.businessType || null,
    gst_number: user.gstNumber || null,
    address: user.address || null,
    city: user.city || null,
    state: user.state || null,
    pincode: user.pincode || null,
    profile_photo: user.profilePhoto || null,
    profile_photo_url: user.profilePhoto ? toPublicUrl(user.profilePhoto) : null,
    verification_status: user.verificationStatus,
    account_status: user.isDeleted ? 'DELETED' : user.isInactive ? 'INACTIVE' : user.accountStatus,
    supported_account_statuses: ALL_ACCOUNT_STATUSES,
    permissions: getAccountPermissions(user),
    terms_accepted_at: user.termsAcceptedAt || null,
    privacy_accepted_at: user.privacyAcceptedAt || null,
    last_login_at: user.lastLoginAt || null,
    created_at: user.createdAt,
    updated_at: user.updatedAt,
  };
}

async function getAgentProfile(userId) {
  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user || user.isDeleted) {
    throw new AppError('Agent profile not found', 404, null, 'USER_NOT_FOUND');
  }
  return formatAgentProfile(user);
}

async function updateAgentProfile(userId, body) {
  const updated = await prisma.user.update({
    where: { id: userId },
    data: {
      ...(body.full_name !== undefined || body.name !== undefined
        ? { name: (body.full_name || body.name).trim() }
        : {}),
      ...(body.email !== undefined ? { email: body.email || null } : {}),
      ...(body.agency_name !== undefined ? { agencyName: body.agency_name || null } : {}),
      ...(body.business_type !== undefined ? { businessType: body.business_type || null } : {}),
      ...(body.gst_number !== undefined ? { gstNumber: body.gst_number || null } : {}),
      ...(body.address !== undefined ? { address: body.address || null } : {}),
      ...(body.city !== undefined ? { city: body.city || null } : {}),
      ...(body.state !== undefined ? { state: body.state || null } : {}),
      ...(body.pincode !== undefined ? { pincode: body.pincode || null } : {}),
    },
  });

  return formatAgentProfile(updated);
}

async function updateAgentProfilePhoto(userId, file) {
  if (!file) {
    throw new AppError('Profile photo file is required (field: photo)', 400, null, 'FILE_REQUIRED');
  }

  verifyUploadedFileMagicBytes(file.path, { allowPdf: false });

  const relativeUrl = `/${env.uploadRelativeDir}/profiles/${file.filename}`;
  const existing = await prisma.user.findUnique({
    where: { id: userId },
    select: { profilePhoto: true },
  });

  const updated = await prisma.user.update({
    where: { id: userId },
    data: { profilePhoto: relativeUrl },
  });

  if (existing?.profilePhoto && existing.profilePhoto.startsWith(`/${env.uploadRelativeDir}/profiles/`)) {
    const oldPath = path.join(env.uploadBaseDir, 'profiles', path.basename(existing.profilePhoto));
    if (oldPath !== file.path && fs.existsSync(oldPath)) {
      try {
        fs.unlinkSync(oldPath);
      } catch {
        // non-fatal
      }
    }
  }

  return {
    profile_photo: updated.profilePhoto,
    profile_photo_url: toPublicUrl(updated.profilePhoto),
  };
}

async function changeMobileNumber({ userId, body }) {
  const cc = body.country_code.startsWith('+') ? body.country_code : `+${body.country_code}`;
  const newPhone = body.new_mobile_no;
  const submittedOtp = body.otp_code || body.otp;

  const existingOwner = await prisma.user.findUnique({
    where: { countryCode_phone: { countryCode: cc, phone: newPhone } },
  });
  if (existingOwner && existingOwner.id !== userId) {
    throw new AppError(
      'This mobile number is already registered to another account',
      409,
      null,
      'MOBILE_ALREADY_IN_USE'
    );
  }

  const otpRecord = await prisma.otp.findFirst({
    where: {
      countryCode: cc,
      phone: newPhone,
      purpose: 'ChangeMobile',
      isUsed: false,
    },
    orderBy: { createdAt: 'desc' },
  });

  if (!otpRecord || otpRecord.expiresAt <= new Date()) {
    throw new AppError(
      'Invalid or expired OTP for new mobile number. Request OTP with purpose="ChangeMobile" first.',
      401,
      null,
      'INVALID_OR_EXPIRED_OTP'
    );
  }

  const isMatch = await bcrypt.compare(String(submittedOtp), otpRecord.otpHash);
  if (!isMatch) {
    await prisma.otp.update({
      where: { id: otpRecord.id },
      data: {
        attempts: { increment: 1 },
      },
    });
    throw new AppError('Invalid or expired OTP', 401, null, 'INVALID_OR_EXPIRED_OTP');
  }

  const updated = await prisma.$transaction(async (tx) => {
    await tx.otp.update({
      where: { id: otpRecord.id },
      data: { isUsed: true },
    });

    return tx.user.update({
      where: { id: userId },
      data: {
        countryCode: cc,
        phone: newPhone,
      },
    });
  });

  return formatAgentProfile(updated);
}

async function deleteAgentAccount({ userId, authToken, authPayload }) {
  const activeBooking = await prisma.booking.findFirst({
    where: {
      creatorId: userId,
      status: { in: ['DRIVER_APPROVED', 'CONFIRMED', 'ARRIVED', 'STARTED', 'confirmed', 'started'] },
    },
    select: { id: true, bookingCode: true, status: true },
  });

  if (activeBooking) {
    throw new AppError(
      `Cannot delete account while booking ${activeBooking.bookingCode || activeBooking.id} is ${activeBooking.status}. Complete or cancel active bookings first.`,
      409,
      null,
      'ACTIVE_BOOKINGS_EXIST'
    );
  }

  const now = new Date();
  await prisma.$transaction(async (tx) => {
    await tx.user.update({
      where: { id: userId },
      data: {
        isDeleted: true,
        isInactive: true,
        deletedAt: now,
        accountStatus: 'DELETED',
        name: `Deleted User ${userId.slice(0, 6)}`,
        email: null,
        address: null,
        agencyName: null,
        gstNumber: null,
        fcmToken: null,
      },
    });

    await tx.deviceToken.updateMany({
      where: { userId },
      data: { isActive: false },
    });

    if (authToken) {
      const expiresAt = authPayload?.exp
        ? new Date(authPayload.exp * 1000)
        : new Date(Date.now() + 24 * 60 * 60 * 1000);
      await tx.revokedToken.upsert({
        where: { tokenHash: sha256(authToken) },
        update: { expiresAt },
        create: { tokenHash: sha256(authToken), expiresAt },
      });
    }
  });

  return {
    deleted: true,
    deleted_at: now,
    account_status: 'DELETED',
  };
}

async function registerAgentDeviceToken({ userId, body }) {
  const row = await prisma.$transaction(async (tx) => {
    await tx.user.update({
      where: { id: userId },
      data: { fcmToken: body.fcm_token },
    });

    return tx.deviceToken.upsert({
      where: { fcmToken: body.fcm_token },
      update: { userId, platform: body.platform, isActive: true },
      create: {
        userId,
        fcmToken: body.fcm_token,
        platform: body.platform,
        isActive: true,
      },
    });
  });

  return {
    id: row.id,
    fcm_token: row.fcmToken,
    platform: row.platform,
    is_active: row.isActive,
  };
}

async function removeAgentDeviceToken({ userId, fcmToken = null }) {
  await prisma.$transaction(async (tx) => {
    await tx.deviceToken.updateMany({
      where: { userId, ...(fcmToken ? { fcmToken } : {}) },
      data: { isActive: false },
    });
    if (!fcmToken) {
      await tx.user.update({ where: { id: userId }, data: { fcmToken: null } });
    }
  });
  return { user_id: userId, removed: true };
}

async function getCreatorCommissionLedger({ userId, query = {} }) {
  const page = Math.max(1, parseInt(query.page, 10) || 1);
  const limit = Math.min(100, Math.max(1, parseInt(query.limit, 10) || 20));
  const skip = (page - 1) * limit;

  const where = {
    booking: { creatorId: userId },
    ...(query.settlement_status ? { settlementStatus: String(query.settlement_status).toUpperCase() } : {}),
  };

  const [rows, total, agg] = await Promise.all([
    prisma.driverEarning.findMany({
      where,
      include: {
        driver: { select: { id: true, name: true, phone: true } },
        booking: {
          select: {
            id: true,
            bookingCode: true,
            pickupCity: true,
            dropCity: true,
            status: true,
            paymentStatus: true,
            completedAt: true,
          },
        },
      },
      orderBy: [{ createdAt: 'desc' }],
      skip,
      take: limit,
    }),
    prisma.driverEarning.count({ where }),
    prisma.driverEarning.aggregate({
      where: { booking: { creatorId: userId } },
      _sum: { grossAmount: true, commissionDeducted: true, netEarning: true },
    }),
  ]);

  const platformSharePct = Number(settingsService.getCachedSetting('platform_share_percent', '100')) || 100;
  const creatorSharePct = Math.max(0, 100 - platformSharePct);

  return {
    summary: {
      total_gross: Number(agg._sum.grossAmount || 0),
      total_commission: Number(agg._sum.commissionDeducted || 0),
      platform_share_percent: platformSharePct,
      creator_share_percent: creatorSharePct,
      estimated_creator_share: Number(((Number(agg._sum.commissionDeducted || 0) * creatorSharePct) / 100).toFixed(2)),
    },
    items: rows.map((r) => {
      const totalComm = Number(r.commissionDeducted || 0);
      const platformFee = Number(((totalComm * platformSharePct) / 100).toFixed(2));
      const creatorEarning = Number((totalComm - platformFee).toFixed(2));
      return {
        earning_id: r.id,
        booking_id: r.bookingId,
        booking_code: r.booking?.bookingCode || null,
        route: r.booking ? `${r.booking.pickupCity || ''} -> ${r.booking.dropCity || ''}` : null,
        driver: r.driver || null,
        gross_amount: Number(r.grossAmount),
        total_commission: totalComm,
        platform_fee: platformFee,
        creator_earning: creatorEarning,
        settlement_status: r.settlementStatus,
        commission_settled_at: r.commissionSettledAt || null,
        settlement_ref: r.settlementRef || null,
        created_at: r.createdAt,
      };
    }),
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit) || 1,
    },
  };
}

module.exports = {
  formatAgentProfile,
  getAgentProfile,
  updateAgentProfile,
  updateAgentProfilePhoto,
  changeMobileNumber,
  deleteAgentAccount,
  registerAgentDeviceToken,
  removeAgentDeviceToken,
  getCreatorCommissionLedger,
};
