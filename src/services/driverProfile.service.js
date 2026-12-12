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

const REQUIRED_VEHICLE_PHOTOS = ['FRONT', 'BACK', 'LEFT', 'RIGHT', 'INTERIOR', 'NUMBER_PLATE'];

async function getProfile(driverId) {
  const user = await prisma.user.findUnique({
    where: { id: driverId },
    include: {
      driverLocation: true
    }
  });

  if (!user || user.isDeleted) {
    throw new AppError('Driver profile not found', 404, null, 'DRIVER_NOT_FOUND');
  }

  const roleLabel = await settingsService.getRoleLabel('driver');

  return formatDriverProfile(user, {
    role_label: roleLabel,
    supported_account_statuses: ALL_ACCOUNT_STATUSES,
    permissions: getAccountPermissions(user),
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
  const [user, kyc, bankAccount, vehicles, defaultRequiredDocs] = await Promise.all([
    prisma.user.findUnique({ where: { id: driverId } }),
    prisma.driverKycDetails.findUnique({ where: { driverId } }),
    prisma.driverBankAccount.findFirst({
      where: { driverId, isPrimary: true },
      orderBy: { updatedAt: 'desc' }
    }),
    prisma.vehicle.findMany({
      where: { driverId },
      orderBy: [{ isActive: 'desc' }, { updatedAt: 'desc' }],
      include: {
        category: true,
        documents: true,
        photos: true
      }
    }),
    settingsService.getSetting('vehicle_required_docs', ['RC', 'PUC', 'INSURANCE', 'PERMIT', 'FITNESS'])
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
  const completedCount = stepEntries.filter(([, v]) => v.completed).length;
  const overallPercent = Math.round((completedCount / stepEntries.length) * 100);
  const missingSteps = stepEntries.filter(([, v]) => !v.completed).map(([k]) => k);

  const expiredReasons = await checkDriverHasExpiredDocs(driverId);
  const canGoOnline =
    user.accountStatus === 'APPROVED' &&
    !user.isDeleted &&
    expiredReasons.length === 0;

  return {
    account_status: user.accountStatus,
    verification_status: user.verificationStatus,
    is_available: Boolean(user.isAvailable),
    can_go_online: canGoOnline,
    blocking_reasons: [
      ...(user.accountStatus !== 'APPROVED'
        ? [`Account status is ${user.accountStatus} (requires APPROVED)`]
        : []),
      ...expiredReasons
    ],
    overall_percent: overallPercent,
    completed_steps: completedCount,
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

module.exports = {
  getProfile,
  updateProfile,
  updateProfilePhoto,
  getOnboardingStatus,
  updateAvailability,
  updateLocation,
  updateDeviceToken,
  deleteDriverAccount,
  checkDriverHasExpiredDocs
};
