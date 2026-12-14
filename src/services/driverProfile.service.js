const fs = require('fs');
const path = require('path');
const prisma = require('../config/database');
const env = require('../config/env');
const AppError = require('../utils/AppError');
const { sha256 } = require('../utils/crypto');
const { parseUserDate } = require('../utils/dateFormat');
const { toPublicUrl, verifyUploadedFileMagicBytes } = require('../config/uploads');
const settingsService = require('./settings.service');
const { formatDriverProfile, validateDriverAge } = require('./driverAuth.service');
const { ALL_ACCOUNT_STATUSES, getAccountPermissions } = require('../utils/accountPermissions');
const { getDriverSubscriptionSummary } = require('../utils/driverAccess');

const REQUIRED_VEHICLE_PHOTOS = ['FRONT', 'BACK', 'LEFT', 'RIGHT', 'INTERIOR', 'NUMBER_PLATE'];

async function getProfile(driverId) {
  const [user, subSummary, vehicles, bankAccounts, completedTrips, onboarding] = await Promise.all([
    prisma.user.findUnique({
      where: { id: driverId },
      include: {
        driverLocation: true,
        driverKycDetails: true
      }
    }),
    getDriverSubscriptionSummary(driverId),
    prisma.vehicle.findMany({
      where: { driverId, isActive: true },
      include: { category: true, documents: true, photos: true },
      orderBy: [{ createdAt: 'desc' }]
    }),
    prisma.driverBankAccount.findMany({
      where: { driverId },
      orderBy: [{ isPrimary: 'desc' }, { updatedAt: 'desc' }]
    }),
    prisma.booking.count({
      where: { assignedDriverId: driverId, status: { in: ['COMPLETED', 'completed'] } }
    }),
    getOnboardingStatus(driverId)
  ]);

  if (!user || user.isDeleted) {
    throw new AppError('Driver profile not found', 404, null, 'DRIVER_NOT_FOUND');
  }

  const roleLabel = await settingsService.getRoleLabel('driver');
  const permissions = getAccountPermissions(user);
  const kyc = user.driverKycDetails;
  const kycStatus =
    kyc?.aadhaarStatus === 'VERIFIED' && kyc?.panStatus === 'VERIFIED' && kyc?.dlStatus === 'VERIFIED'
      ? 'VERIFIED'
      : [kyc?.aadhaarStatus, kyc?.panStatus, kyc?.dlStatus].includes('REJECTED')
        ? 'REJECTED'
        : [kyc?.aadhaarStatus, kyc?.panStatus, kyc?.dlStatus].some((s) => s && s !== 'NOT_STARTED')
          ? 'PENDING'
          : 'NOT_STARTED';

  const subscriptionStatus = subSummary.has_active_subscription ? 'ACTIVE' : 'INACTIVE';

  return formatDriverProfile(user, {
    user_id: user.id,
    mobile_number: user.phone,
    role_label: roleLabel,
    kyc_status: kycStatus,
    subscription_status: subscriptionStatus,
    has_active_subscription: subSummary.has_active_subscription,
    active_subscription: subSummary.subscription,
    online_status: Boolean(user.isOnline),
    completed_trips: completedTrips,
    vehicle_count: vehicles.length,
    vehicles: vehicles.map((v) => ({
      id: v.id,
      vehicle_number: v.vehicleNumber,
      vehicle_category: v.category?.name || null,
      brand: v.make || null,
      model: v.model || null,
      rc_status: v.rcStatus,
      is_verified: Boolean(v.isVerified),
      is_available: Boolean(v.isAvailable),
      rejection_reason: v.rejectionReason || null
    })),
    bank_accounts: bankAccounts.map((b) => ({
      id: b.id,
      account_holder_name: b.accountHolderName,
      account_masked: `XXXX${b.accountLast4}`,
      account_last4: b.accountLast4,
      ifsc: b.ifsc,
      bank_name: b.bankName || null,
      upi_id: b.upiId || null,
      is_primary: Boolean(b.isPrimary),
      status: b.status
    })),
    onboarding_progress: {
      overall_percent: onboarding.overall_percent,
      completed_steps: onboarding.completed_steps,
      total_steps: onboarding.total_steps,
      next_required_action: onboarding.next_required_action
    },
    allowed_actions: onboarding.allowed_actions,
    supported_account_statuses: ALL_ACCOUNT_STATUSES,
    permissions,
    location: user.driverLocation
      ? {
          latitude: Number(user.driverLocation.latitude),
          longitude: Number(user.driverLocation.longitude),
          heading:
            user.driverLocation.heading !== null ? Number(user.driverLocation.heading) : null,
          speed: user.driverLocation.speed !== null ? Number(user.driverLocation.speed) : null,
          updated_at: user.driverLocation.updatedAt
        }
      : null
  });
}

async function updateProfile(driverId, body) {
  const updateData = {};

  if (body.full_name !== undefined) updateData.name = body.full_name;
  if (body.dob !== undefined) {
    const dobDate = parseUserDate(body.dob, 'date');
    validateDriverAge(dobDate);
    updateData.dob = dobDate;
  }
  if (body.email !== undefined) updateData.email = body.email || null;
  if (body.gender !== undefined) updateData.gender = body.gender;
  if (body.city !== undefined) updateData.city = body.city;
  if (body.state !== undefined) updateData.state = body.state;
  if (body.address !== undefined) updateData.address = body.address;
  if (body.pincode !== undefined) updateData.pincode = body.pincode;
  if (body.cab_partner_name !== undefined) updateData.cabPartnerName = body.cab_partner_name;
  if (body.experience_years !== undefined) updateData.experienceYears = body.experience_years;
  if (body.languages !== undefined) updateData.languages = body.languages;
  if (body.service_cities !== undefined) updateData.serviceCities = body.service_cities;
  if (body.emergency_contact_name !== undefined) {
    updateData.emergencyContactName = body.emergency_contact_name;
  }
  if (body.emergency_contact_phone !== undefined) {
    updateData.emergencyContactPhone = body.emergency_contact_phone;
  }

  const updated = await prisma.user.update({
    where: { id: driverId },
    data: updateData
  });

  return formatDriverProfile(updated);
}

async function updateProfilePhoto(driverId, file) {
  if (!file) {
    throw new AppError('Profile photo file is required', 400, null, 'FILE_REQUIRED');
  }

  verifyUploadedFileMagicBytes(file.path, { allowPdf: false });

  const relativeUrl = `/${env.uploadRelativeDir}/profiles/${file.filename}`;

  const existing = await prisma.user.findUnique({
    where: { id: driverId },
    select: { profilePhoto: true }
  });

  const updated = await prisma.user.update({
    where: { id: driverId },
    data: { profilePhoto: relativeUrl }
  });

  if (existing?.profilePhoto && existing.profilePhoto.startsWith(`/${env.uploadRelativeDir}/profiles/`)) {
    const oldFilename = path.basename(existing.profilePhoto);
    const oldPath = path.join(env.uploadBaseDir, 'profiles', oldFilename);
    if (oldPath !== file.path && fs.existsSync(oldPath)) {
      try {
        fs.unlinkSync(oldPath);
      } catch {
        // non-fatal cleanup
      }
    }
  }

  return {
    profile_photo: updated.profilePhoto,
    profile_photo_url: toPublicUrl(updated.profilePhoto)
  };
}

async function checkDriverHasExpiredDocs(driverId) {
  const now = new Date();
  const todayStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));

  const kyc = await prisma.driverKycDetails.findUnique({ where: { driverId } });
  const expiredReasons = [];

  if (kyc) {
    if (kyc.dlStatus === 'EXPIRED') {
      expiredReasons.push('Driving Licence is expired');
    } else if (kyc.dlValidUptoTr && kyc.dlValidUptoTr < todayStart) {
      expiredReasons.push('Commercial Driving Licence validity has expired');
    } else if (!kyc.dlValidUptoTr && kyc.dlValidUptoNt && kyc.dlValidUptoNt < todayStart) {
      expiredReasons.push('Driving Licence validity has expired');
    }
  }

  const activeVehicle = await prisma.vehicle.findFirst({
    where: { driverId, isActive: true },
    include: { documents: true }
  });

  if (activeVehicle) {
    for (const doc of activeVehicle.documents) {
      if (doc.status === 'EXPIRED' || (doc.expiryDate && doc.expiryDate < todayStart)) {
        expiredReasons.push(`Vehicle ${doc.docType} document has expired`);
      }
    }
  }

  return expiredReasons;
}

async function getOnboardingStatus(driverId) {
  const [user, kyc, bankAccount, vehicles, defaultRequiredDocs, subSummary] = await Promise.all([
    prisma.user.findUnique({ where: { id: driverId } }),
    prisma.driverKycDetails.findUnique({ where: { driverId } }),
    prisma.driverBankAccount.findFirst({
      where: { driverId, isPrimary: true },
      orderBy: { updatedAt: 'desc' }
    }),
    prisma.vehicle.findMany({
      where: { driverId, isActive: true },
      orderBy: [{ isActive: 'desc' }, { updatedAt: 'desc' }],
      include: {
        category: true,
        documents: true,
        photos: true
      }
    }),
    settingsService.getSetting('vehicle_required_docs', ['RC', 'PUC', 'INSURANCE', 'PERMIT', 'FITNESS']),
    getDriverSubscriptionSummary(driverId)
  ]);

  if (!user || user.isDeleted) {
    throw new AppError('Driver not found', 404, null, 'DRIVER_NOT_FOUND');
  }

  const primaryVehicle = vehicles[0] || null;
  const profileCompleted = Boolean(
    user.name && user.dob && user.city && user.state && user.address && user.pincode
  );

  const aadhaarStatus = kyc?.aadhaarStatus || 'NOT_STARTED';
  const panStatus = kyc?.panStatus || 'NOT_STARTED';
  const bankStatus = bankAccount?.status || 'NOT_STARTED';
  const dlStatus = kyc?.dlStatus || 'NOT_STARTED';
  const rcStatus = primaryVehicle?.rcStatus || 'NOT_STARTED';

  const uploadedPhotoTypes = new Set((primaryVehicle?.photos || []).map((p) => p.photoType));
  const missingPhotos = REQUIRED_VEHICLE_PHOTOS.filter((t) => !uploadedPhotoTypes.has(t));
  const photosCompleted = Boolean(primaryVehicle && missingPhotos.length === 0);
  const photosStatus = !primaryVehicle
    ? 'NOT_STARTED'
    : photosCompleted
      ? 'VERIFIED'
      : uploadedPhotoTypes.size > 0
        ? 'PENDING'
        : 'NOT_STARTED';

  const categoryReqDocs =
    Array.isArray(primaryVehicle?.category?.requiredDocs) &&
    primaryVehicle.category.requiredDocs.length > 0
      ? primaryVehicle.category.requiredDocs
      : Array.isArray(defaultRequiredDocs)
        ? defaultRequiredDocs
        : ['RC', 'PUC', 'INSURANCE', 'PERMIT', 'FITNESS'];

  const nonRcRequiredDocs = categoryReqDocs.filter((d) => d !== 'RC');
  const docMap = new Map((primaryVehicle?.documents || []).map((d) => [d.docType, d]));
  const docStatuses = nonRcRequiredDocs.map((docType) => ({
    doc_type: docType,
    status: docMap.get(docType)?.status || 'NOT_STARTED'
  }));
  const allVehicleDocsVerified =
    Boolean(primaryVehicle) &&
    docStatuses.length > 0 &&
    docStatuses.every((d) => d.status === 'VERIFIED');
  const anyVehicleDocUploaded = docStatuses.some((d) => d.status !== 'NOT_STARTED');
  const vehicleDocsStatus = !primaryVehicle
    ? 'NOT_STARTED'
    : allVehicleDocsVerified
      ? 'VERIFIED'
      : anyVehicleDocUploaded
        ? 'PENDING'
        : 'NOT_STARTED';

  const checklist = {
    profile: {
      status: profileCompleted ? 'VERIFIED' : 'PENDING',
      completed: profileCompleted
    },
    aadhaar: {
      status: aadhaarStatus,
      completed: aadhaarStatus === 'VERIFIED',
      aadhaar_last4: kyc?.aadhaarLast4 || null
    },
    pan: {
      status: panStatus,
      completed: panStatus === 'VERIFIED',
      pan_masked: kyc?.panMasked || null
    },
    bank: {
      status: bankStatus,
      completed: bankStatus === 'VERIFIED',
      account_last4: bankAccount?.accountLast4 || null
    },
    dl: {
      status: dlStatus,
      completed: dlStatus === 'VERIFIED',
      dl_masked: kyc?.dlMasked || null
    },
    rc: {
      status: rcStatus,
      completed: rcStatus === 'VERIFIED',
      vehicle_id: primaryVehicle?.id || null,
      vehicle_number: primaryVehicle?.vehicleNumber || null
    },
    vehicle_photos: {
      status: photosStatus,
      completed: photosCompleted,
      uploaded_count: uploadedPhotoTypes.size,
      required_count: REQUIRED_VEHICLE_PHOTOS.length,
      missing_photo_types: missingPhotos
    },
    vehicle_documents: {
      status: vehicleDocsStatus,
      completed: allVehicleDocsVerified,
      items: docStatuses
    }
  };

  const stepEntries = Object.entries(checklist);
  const completedStepKeys = stepEntries.filter(([, v]) => v.completed).map(([k]) => k);
  const completedCount = completedStepKeys.length;
  const overallPercent = Math.round((completedCount / stepEntries.length) * 100);
  const missingSteps = stepEntries.filter(([, v]) => !v.completed).map(([k]) => k);

  const expiredReasons = await checkDriverHasExpiredDocs(driverId);
  const canGoOnline =
    user.accountStatus === 'APPROVED' &&
    !user.isDeleted &&
    expiredReasons.length === 0;

  const rejectionReasons = [
    ...(user.rejectionReason ? [user.rejectionReason] : []),
    ...(primaryVehicle?.rejectionReason ? [primaryVehicle.rejectionReason] : []),
    ...(primaryVehicle?.documents || [])
      .filter((d) => d.status === 'REJECTED' && d.rejectionReason)
      .map((d) => `${d.docType}: ${d.rejectionReason}`)
  ];
  const correctionReasons = user.verificationStatus === 'correctionRequired' && user.rejectionReason
    ? [user.rejectionReason]
    : [];

  let nextRequiredAction = 'READY';
  if (!profileCompleted) nextRequiredAction = 'COMPLETE_PROFILE';
  else if (aadhaarStatus !== 'VERIFIED') nextRequiredAction = 'VERIFY_AADHAAR';
  else if (panStatus !== 'VERIFIED') nextRequiredAction = 'VERIFY_PAN';
  else if (dlStatus !== 'VERIFIED') nextRequiredAction = 'VERIFY_DL';
  else if (!primaryVehicle) nextRequiredAction = 'ADD_VEHICLE';
  else if (rcStatus !== 'VERIFIED') nextRequiredAction = 'VERIFY_VEHICLE_RC';
  else if (!photosCompleted) nextRequiredAction = 'UPLOAD_VEHICLE_PHOTOS';
  else if (!allVehicleDocsVerified) nextRequiredAction = 'UPLOAD_VEHICLE_DOCUMENTS';
  else if (bankStatus !== 'VERIFIED') nextRequiredAction = 'ADD_BANK_ACCOUNT';
  else if (user.accountStatus !== 'APPROVED') nextRequiredAction = 'WAIT_ADMIN_APPROVAL';
  else if (!subSummary.has_active_subscription) nextRequiredAction = 'ACTIVATE_SUBSCRIPTION';

  const permissions = getAccountPermissions(user);
  const allowedActions = [];
  if (permissions.can_submit_kyc) allowedActions.push('SUBMIT_KYC', 'MANAGE_VEHICLES', 'MANAGE_BANK_ACCOUNT');
  if (permissions.can_view_marketplace) allowedActions.push('VIEW_MARKETPLACE_PREVIEW');
  if (permissions.can_go_online) allowedActions.push('GO_ONLINE');
  if (user.accountStatus === 'APPROVED' && subSummary.has_active_subscription) {
    allowedActions.push('VIEW_PRIVATE_BOOKINGS', 'ACCEPT_BOOKINGS', 'NEGOTIATE', 'CHAT');
  } else if (user.accountStatus === 'APPROVED') {
    allowedActions.push('PURCHASE_SUBSCRIPTION');
  }

  return {
    account_status: user.accountStatus,
    admin_approval_status: user.accountStatus,
    verification_status: user.verificationStatus,
    subscription_status: subSummary.has_active_subscription ? 'ACTIVE' : 'INACTIVE',
    has_active_subscription: subSummary.has_active_subscription,
    vehicle_status: !primaryVehicle
      ? 'NOT_STARTED'
      : primaryVehicle.isVerified
        ? 'VERIFIED'
        : primaryVehicle.rejectionReason
          ? 'REJECTED'
          : primaryVehicle.rcStatus,
    payout_details_status: bankStatus,
    required_documents: ['AADHAAR', 'PAN', 'DL', ...categoryReqDocs],
    is_available: Boolean(user.isAvailable),
    can_go_online: canGoOnline,
    next_required_action: nextRequiredAction,
    rejection_reasons: rejectionReasons,
    correction_reasons: correctionReasons,
    allowed_actions: allowedActions,
    blocking_reasons: [
      ...(user.accountStatus !== 'APPROVED'
        ? [`Account status is ${user.accountStatus} (requires APPROVED)`]
        : []),
      ...expiredReasons
    ],
    overall_percent: overallPercent,
    completed_steps: completedCount,
    completed_step_keys: completedStepKeys,
    pending_steps: missingSteps,
    total_steps: stepEntries.length,
    missing_steps: missingSteps,
    checklist
  };
}

async function updateAvailability(driverId, { is_available, latitude, longitude }) {
  const user = await prisma.user.findUnique({ where: { id: driverId } });
  if (!user || user.isDeleted) {
    throw new AppError('Driver account not found', 404, null, 'DRIVER_NOT_FOUND');
  }

  if (is_available) {
    if (user.accountStatus !== 'APPROVED') {
      throw new AppError(
        `Cannot go available while account_status is ${user.accountStatus}. Account must be APPROVED by admin.`,
        403,
        {
          account_status: user.accountStatus,
          rejection_reason: user.rejectionReason || null,
          suspended_reason: user.suspendedReason || null
        },
        'DRIVER_NOT_APPROVED'
      );
    }

    const expiredReasons = await checkDriverHasExpiredDocs(driverId);
    if (expiredReasons.length > 0) {
      throw new AppError(
        `Cannot go available: ${expiredReasons.join('; ')}`,
        403,
        { expired_documents: expiredReasons },
        'DOCUMENT_EXPIRED'
      );
    }
  }

  const updated = await prisma.$transaction(async (tx) => {
    const u = await tx.user.update({
      where: { id: driverId },
      data: {
        isAvailable: is_available,
        isOnline: is_available
      }
    });

    if (latitude !== undefined && longitude !== undefined) {
      await tx.driverLocation.upsert({
        where: { driverId },
        update: { latitude, longitude },
        create: { driverId, latitude, longitude }
      });
    }

    return u;
  });

  return {
    driver_id: updated.id,
    account_status: updated.accountStatus,
    is_available: updated.isAvailable,
    is_online: updated.isOnline,
    ...(latitude !== undefined && longitude !== undefined ? { latitude, longitude } : {})
  };
}

async function updateLocation(driverId, { latitude, longitude, heading, speed }) {
  const loc = await prisma.driverLocation.upsert({
    where: { driverId },
    update: {
      latitude,
      longitude,
      ...(heading !== undefined ? { heading } : {}),
      ...(speed !== undefined ? { speed } : {})
    },
    create: {
      driverId,
      latitude,
      longitude,
      heading: heading ?? null,
      speed: speed ?? null
    }
  });

  return {
    driver_id: loc.driverId,
    latitude: Number(loc.latitude),
    longitude: Number(loc.longitude),
    heading: loc.heading !== null ? Number(loc.heading) : null,
    speed: loc.speed !== null ? Number(loc.speed) : null,
    updated_at: loc.updatedAt
  };
}

async function updateDeviceToken(driverId, { fcm_token, platform }) {
  await prisma.$transaction(async (tx) => {
    await tx.deviceToken.upsert({
      where: { fcmToken: fcm_token },
      update: { userId: driverId, platform, isActive: true },
      create: { userId: driverId, fcmToken: fcm_token, platform, isActive: true }
    });

    await tx.user.update({
      where: { id: driverId },
      data: { fcmToken: fcm_token }
    });
  });

  return {
    driver_id: driverId,
    platform,
    registered: true
  };
}

async function deleteDriverAccount({ driverId, authToken, authPayload }) {
  const now = new Date();
  const tokenHash = authToken ? sha256(authToken) : null;
  const tokenExp = authPayload?.exp
    ? new Date(authPayload.exp * 1000)
    : new Date(Date.now() + 86400000);

  await prisma.$transaction(async (tx) => {
    await tx.user.update({
      where: { id: driverId },
      data: {
        name: 'Deleted Driver',
        email: null,
        dob: null,
        gender: null,
        address: null,
        pincode: null,
        profilePhoto: null,
        emergencyContactName: null,
        emergencyContactPhone: null,
        fcmToken: null,
        isAvailable: false,
        isOnline: false,
        accountStatus: 'SUSPENDED',
        suspendedReason: 'Account deleted by driver',
        isDeleted: true,
        deletedAt: now
      }
    });

    await tx.deviceToken.updateMany({
      where: { userId: driverId },
      data: { isActive: false }
    });

    if (tokenHash) {
      await tx.revokedToken.upsert({
        where: { tokenHash },
        update: { expiresAt: tokenExp },
        create: { tokenHash, expiresAt: tokenExp }
      });
    }
  });

  return {
    driver_id: driverId,
    deleted: true,
    deleted_at: now
  };
}

async function removeDeviceToken(driverId, fcmToken = null) {
  await prisma.$transaction(async (tx) => {
    await tx.deviceToken.updateMany({
      where: {
        userId: driverId,
        ...(fcmToken ? { fcmToken } : {})
      },
      data: { isActive: false }
    });
    if (!fcmToken) {
      await tx.user.update({
        where: { id: driverId },
        data: { fcmToken: null }
      });
    }
  });
  return { driver_id: driverId, removed: true };
}

module.exports = {
  getProfile,
  updateProfile,
  updateProfilePhoto,
  getOnboardingStatus,
  updateAvailability,
  updateLocation,
  updateDeviceToken,
  removeDeviceToken,
  deleteDriverAccount,
  checkDriverHasExpiredDocs
};
