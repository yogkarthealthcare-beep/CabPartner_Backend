const crypto = require('crypto');
const bcrypt = require('bcrypt');
const prisma = require('../config/database');
const AppError = require('../utils/AppError');
const { encrypt, decrypt, generateNumericOtp } = require('../utils/crypto');
const { paginatePrismaQuery } = require('../utils/pagination');
const settingsService = require('./settings.service');
const notificationService = require('./notification.service');
const { parseBookingDateInput } = require('../validators/booking.validator');
const { evaluateDriverMarketplaceAccess } = require('../utils/driverAccess');
const {
  computeAgentPenalty,
  getMonthKey,
  getPolicyConfig,
} = require('../utils/cancellationPolicy');
const { initiateGatewayRefund } = require('../utils/paymentCrypto');

const OPEN_FOR_APPLICATION_STATUSES = [
  'PUBLISHED',
  'open',
  'chatStarted',
  'negotiating',
  'AGREEMENT_PENDING',
  'AGREED',
  'mutuallyAgreed',
  'LINK_SENT',
  'PAYMENT_PENDING',
];

const CONFIRMED_STATUSES = ['DRIVER_APPROVED', 'CONFIRMED', 'confirmed'];
const ACTIVE_TRIP_STATUSES = ['ARRIVED', 'STARTED', 'TRIP_STARTED', 'started'];
const COMPLETED_STATUSES = ['COMPLETED', 'completed'];
const CANCELLED_STATUSES = ['CANCELLED', 'cancelled', 'EXPIRED'];

async function resolveBookingOrThrow(bookingIdOrCode) {
  const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
    bookingIdOrCode
  );
  const booking = await prisma.booking.findFirst({
    where: isUuid
      ? { id: bookingIdOrCode }
      : { bookingCode: { equals: bookingIdOrCode, mode: 'insensitive' } },
  });
  if (!booking) {
    throw new AppError(`Booking not found for identifier: ${bookingIdOrCode}`, 404, null, 'BOOKING_NOT_FOUND');
  }
  return booking;
}

function assertCreatorOrAdmin(booking, reqUser) {
  if (reqUser.role === 'admin') return;
  if (booking.creatorId && booking.creatorId === reqUser.id) return;
  throw new AppError('Only the booking creator or admin can perform this action', 403, null, 'FORBIDDEN');
}

function assertAssignedDriverOrAdmin(booking, reqUser) {
  if (reqUser.role === 'admin') return;
  if (booking.assignedDriverId && booking.assignedDriverId === reqUser.id) return;
  throw new AppError('Only the assigned driver can perform this action', 403, null, 'FORBIDDEN');
}

function formatHistoryRow(h) {
  return {
    id: h.id,
    from_status: h.fromStatus || null,
    status: h.toStatus,
    date_time: h.createdAt,
    action_performed_by: h.changedBy || null,
    role: h.role || null,
    remarks: h.remarks || h.reason || null,
    location:
      h.latitude !== null && h.longitude !== null
        ? { latitude: Number(h.latitude), longitude: Number(h.longitude) }
        : null,
  };
}

async function getCommissionPercentForDriver(driverId) {
  const activeSub = await prisma.subscription.findFirst({
    where: {
      userId: driverId,
      status: 'active',
      endDate: { gt: new Date() },
    },
    include: { plan: true },
    orderBy: { createdAt: 'desc' },
  });

  if (activeSub?.plan?.commissionRate !== null && activeSub?.plan?.commissionRate !== undefined) {
    return Number(activeSub.plan.commissionRate);
  }

  const settingVal = settingsService.getCachedSetting('default_commission_percent', '10');
  const parsed = Number(settingVal);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : 10;
}

// #6 POST /api/bookings/:bookingId/accept
async function acceptOrApplyBooking({ reqUser, bookingId, body }) {
  if (reqUser.role !== 'driver') {
    throw new AppError('Only drivers can accept or apply for bookings', 403, null, 'FORBIDDEN');
  }

  const driver = await prisma.user.findUnique({ where: { id: reqUser.id } });
  if (!driver || driver.isDeleted) {
    throw new AppError('Driver account not found', 404, null, 'DRIVER_NOT_FOUND');
  }
  if (driver.accountStatus !== 'APPROVED') {
    throw new AppError(
      `Your account status is ${driver.accountStatus}. Admin approval is required before accepting bookings.`,
      403,
      null,
      'DRIVER_NOT_APPROVED'
    );
  }
  const driverAccess = await evaluateDriverMarketplaceAccess(driver);
  if (!driverAccess.has_active_subscription) {
    throw new AppError(
      driverAccess.reason_message,
      403,
      { requires_subscription: true },
      'SUBSCRIPTION_REQUIRED'
    );
  }

  if (!driver.isAvailable) {
    throw new AppError(
      'Driver must be online/available to accept bookings. Update availability first.',
      403,
      null,
      'DRIVER_UNAVAILABLE'
    );
  }

  if (body.vehicle_id) {
    const vehicle = await prisma.vehicle.findFirst({
      where: { id: body.vehicle_id, driverId: driver.id },
    });
    if (!vehicle) {
      throw new AppError('Selected vehicle not found in your account', 404, null, 'VEHICLE_NOT_FOUND');
    }
    if (!vehicle.isAvailable) {
      throw new AppError('Selected vehicle is marked unavailable', 400, null, 'VEHICLE_UNAVAILABLE');
    }
  }

  const bookingMeta = await resolveBookingOrThrow(bookingId);

  const selection = await prisma.$transaction(async (tx) => {
    const lockedRows = await tx.$queryRawUnsafe(
      `SELECT id, status, "assignedDriverId", "creatorId", "bookingCode" FROM bookings WHERE id = $1 FOR UPDATE`,
      bookingMeta.id
    );
    const locked = lockedRows[0];
    if (!locked) {
      throw new AppError('Booking not found', 404, null, 'BOOKING_NOT_FOUND');
    }

    if (!OPEN_FOR_APPLICATION_STATUSES.includes(locked.status)) {
      throw new AppError(
        `Booking is currently in ${locked.status} state and is no longer open for applications`,
        409,
        null,
        'BOOKING_NOT_OPEN'
      );
    }

    if (locked.assignedDriverId) {
      throw new AppError(
        'A driver is already assigned to this booking',
        409,
        null,
        'BOOKING_ALREADY_ASSIGNED'
      );
    }

    const existingApp = await tx.bookingDriverSelection.findUnique({
      where: {
        bookingId_driverId: { bookingId: locked.id, driverId: driver.id },
      },
    });
    if (existingApp && existingApp.status !== 'WITHDRAWN') {
      throw new AppError(
        'You have already applied for this booking',
        409,
        null,
        'DUPLICATE_APPLICATION'
      );
    }

    const appRecord = existingApp
      ? await tx.bookingDriverSelection.update({
          where: { id: existingApp.id },
          data: {
            vehicleId: body.vehicle_id || null,
            offeredPrice: body.offered_price ?? null,
            offeredCommission: body.offered_commission ?? null,
            notes: body.notes || null,
            status: 'PENDING_APPROVAL',
            selectedAt: new Date(),
            rejectionReason: null,
          },
        })
      : await tx.bookingDriverSelection.create({
          data: {
            bookingId: locked.id,
            driverId: driver.id,
            vehicleId: body.vehicle_id || null,
            offeredPrice: body.offered_price ?? null,
            offeredCommission: body.offered_commission ?? null,
            notes: body.notes || null,
            status: 'PENDING_APPROVAL',
          },
        });

    await tx.bookingStatusHistory.create({
      data: {
        bookingId: locked.id,
        fromStatus: locked.status,
        toStatus: locked.status,
        changedBy: driver.id,
        role: 'driver',
        reason: 'DRIVER_APPLIED',
        remarks: `Driver ${driver.name} applied for booking`,
      },
    });

    if (locked.creatorId) {
      await notificationService.createAndDispatchNotification({
        userId: locked.creatorId,
        type: 'DRIVER_APPLIED',
        title: 'New Driver Application',
        body: `${driver.name} applied for booking ${locked.bookingCode || locked.id}.`,
        referenceId: locked.id,
        data: { booking_id: locked.id, driver_id: driver.id, application_id: appRecord.id },
        tx,
      });
    }

    return appRecord;
  });

  return {
    application_id: selection.id,
    booking_id: selection.bookingId,
    driver_id: selection.driverId,
    vehicle_id: selection.vehicleId,
    offered_price: selection.offeredPrice !== null ? Number(selection.offeredPrice) : null,
    offered_commission: selection.offeredCommission !== null ? Number(selection.offeredCommission) : null,
    notes: selection.notes,
    application_status: selection.status,
    applied_at: selection.selectedAt,
  };
}

// #7 GET /api/bookings/:bookingId/applications
async function listBookingApplications({ reqUser, bookingId, query }) {
  const booking = await resolveBookingOrThrow(bookingId);
  assertCreatorOrAdmin(booking, reqUser);

  const where = { bookingId: booking.id };
  if (query.status) {
    where.status = query.status;
  }

  const paginated = await paginatePrismaQuery({
    model: prisma.bookingDriverSelection,
    where,
    include: {
      driver: {
        select: {
          id: true,
          name: true,
          profilePhoto: true,
          averageRating: true,
          ratingCount: true,
          verificationStatus: true,
          accountStatus: true,
          experienceYears: true,
          cabPartnerName: true,
          vehicles: {
            select: {
              id: true,
              vehicleNumber: true,
              make: true,
              model: true,
              fuelType: true,
              acAvailable: true,
              seatingCapacity: true,
              isVerified: true,
              isAvailable: true,
              category: { select: { id: true, name: true } },
            },
          },
        },
      },
    },
    orderBy: [{ selectedAt: 'desc' }, { id: 'desc' }],
    page: query.page,
    limit: query.limit,
    cursor: query.cursor,
  });

  const { toPublicUrl } = require('../config/uploads');

  const items = paginated.items.map((sel) => {
    const matchedVehicle = sel.vehicleId
      ? sel.driver?.vehicles?.find((v) => v.id === sel.vehicleId)
      : sel.driver?.vehicles?.[0] || null;

    return {
      application_id: sel.id,
      booking_id: sel.bookingId,
      driver_id: sel.driverId,
      driver_name: sel.driver?.name || null,
      profile_photo_url: sel.driver?.profilePhoto ? toPublicUrl(sel.driver.profilePhoto) : null,
      rating: Number(sel.driver?.averageRating || 0),
      rating_count: sel.driver?.ratingCount || 0,
      verification_status: sel.driver?.verificationStatus || 'pending',
      account_status: sel.driver?.accountStatus || 'PENDING_REVIEW',
      experience_years: sel.driver?.experienceYears ?? 0,
      cab_partner_name: sel.driver?.cabPartnerName || 'SELF_OPERATED',
      vehicle_details: matchedVehicle
        ? {
            id: matchedVehicle.id,
            vehicle_number: matchedVehicle.vehicleNumber,
            make: matchedVehicle.make,
            model: matchedVehicle.model,
            category: matchedVehicle.category?.name || null,
            fuel_type: matchedVehicle.fuelType,
            ac_available: matchedVehicle.acAvailable,
            seating_capacity: matchedVehicle.seatingCapacity,
            is_verified: matchedVehicle.isVerified,
          }
        : null,
      application_status: sel.status,
      offered_price: sel.offeredPrice !== null ? Number(sel.offeredPrice) : null,
      offered_commission: sel.offeredCommission !== null ? Number(sel.offeredCommission) : null,
      notes: sel.notes || null,
      applied_at: sel.selectedAt,
    };
  });

  return {
    items,
    pagination: paginated.pagination,
  };
}

// #8 POST /api/bookings/:bookingId/assign-driver
async function assignDriverToBooking({ reqUser, bookingId, body }) {
  const bookingMeta = await resolveBookingOrThrow(bookingId);
  assertCreatorOrAdmin(bookingMeta, reqUser);

  const driver = await prisma.user.findUnique({ where: { id: body.driver_id } });
  if (!driver || driver.role !== 'driver' || driver.isDeleted) {
    throw new AppError('Driver not found', 404, null, 'DRIVER_NOT_FOUND');
  }
  if (driver.accountStatus !== 'APPROVED') {
    throw new AppError(
      `Cannot assign driver with account_status ${driver.accountStatus}. Driver must be APPROVED.`,
      400,
      null,
      'DRIVER_NOT_APPROVED'
    );
  }

  let selectedVehicleId = body.vehicle_id || null;
  if (selectedVehicleId) {
    const vehicle = await prisma.vehicle.findFirst({
      where: { id: selectedVehicleId, driverId: driver.id },
    });
    if (!vehicle) {
      throw new AppError('Specified vehicle_id does not belong to this driver', 400, null, 'VEHICLE_NOT_FOUND');
    }
    if (!vehicle.isAvailable) {
      throw new AppError('Specified vehicle is currently marked unavailable', 400, null, 'VEHICLE_UNAVAILABLE');
    }
  }

  const tripStartOtp = generateNumericOtp(4);
  const tripStartOtpHash = await bcrypt.hash(tripStartOtp, 10);
  const tripStartOtpEncrypted = encrypt(tripStartOtp);
  const now = new Date();

  const updated = await prisma.$transaction(async (tx) => {
    const lockedRows = await tx.$queryRawUnsafe(
      `SELECT id, status, "assignedDriverId", "bookingCode", "paymentStatus" FROM bookings WHERE id = $1 FOR UPDATE`,
      bookingMeta.id
    );
    const locked = lockedRows[0];
    if (!locked) {
      throw new AppError('Booking not found', 404, null, 'BOOKING_NOT_FOUND');
    }
    if (CANCELLED_STATUSES.includes(locked.status) || COMPLETED_STATUSES.includes(locked.status)) {
      throw new AppError(`Cannot assign driver to a ${locked.status} booking`, 400, null, 'INVALID_BOOKING_STATUS');
    }
    if (locked.assignedDriverId && locked.assignedDriverId !== driver.id) {
      throw new AppError('Booking already has an assigned driver', 409, null, 'BOOKING_ALREADY_ASSIGNED');
    }

    const selection = await tx.bookingDriverSelection.findUnique({
      where: { bookingId_driverId: { bookingId: locked.id, driverId: driver.id } },
    });
    if (!selectedVehicleId && selection?.vehicleId) {
      selectedVehicleId = selection.vehicleId;
    }

    if (selection) {
      await tx.bookingDriverSelection.update({
        where: { id: selection.id },
        data: {
          status: 'APPROVED',
          approvedBy: reqUser.id,
          approvedAt: now,
          ...(selectedVehicleId ? { vehicleId: selectedVehicleId } : {}),
        },
      });
    } else {
      await tx.bookingDriverSelection.create({
        data: {
          bookingId: locked.id,
          driverId: driver.id,
          vehicleId: selectedVehicleId,
          status: 'APPROVED',
          approvedBy: reqUser.id,
          approvedAt: now,
        },
      });
    }

    // Reject all other competing pending applications
    const competing = await tx.bookingDriverSelection.findMany({
      where: {
        bookingId: locked.id,
        driverId: { not: driver.id },
        status: 'PENDING_APPROVAL',
      },
      select: { driverId: true },
    });

    await tx.bookingDriverSelection.updateMany({
      where: {
        bookingId: locked.id,
        driverId: { not: driver.id },
        status: 'PENDING_APPROVAL',
      },
      data: {
        status: 'REJECTED',
        rejectionReason: 'Another driver was assigned to this booking',
      },
    });

    // Booking cannot transition to CONFIRMED until payment is verified server-side
    const isPaymentVerified = locked.paymentStatus === 'PAID';
    const nextStatus = isPaymentVerified && !body.require_driver_confirmation ? 'CONFIRMED' : 'DRIVER_APPROVED';

    const savedBooking = await tx.booking.update({
      where: { id: locked.id },
      data: {
        assignedDriverId: driver.id,
        assignedVehicleId: selectedVehicleId,
        driverApprovalStatus: 'APPROVED',
        driverApprovedAt: now,
        driverApprovedBy: reqUser.id,
        chatEnabled: true,
        requireDriverConfirmation: Boolean(body.require_driver_confirmation || !isPaymentVerified),
        tripStartOtpHash,
        tripStartOtpEncrypted,
        tripStartOtpExpiresAt: new Date(now.getTime() + 72 * 60 * 60 * 1000),
        status: nextStatus,
      },
    });

    await tx.bookingStatusHistory.create({
      data: {
        bookingId: locked.id,
        fromStatus: locked.status,
        toStatus: nextStatus,
        changedBy: reqUser.id,
        role: reqUser.role,
        reason: 'DRIVER_ASSIGNED',
        remarks: body.remarks || `Assigned driver ${driver.name}`,
      },
    });

    await notificationService.createAndDispatchNotification({
      userId: driver.id,
      type: 'BOOKING_ASSIGNED',
      title: 'Booking Assigned to You',
      body: `You have been assigned to booking ${locked.bookingCode || locked.id}.`,
      referenceId: locked.id,
      data: { booking_id: locked.id, status: nextStatus },
      tx,
    });

    for (const other of competing) {
      await notificationService.createAndDispatchNotification({
        userId: other.driverId,
        type: 'APPLICATION_CLOSED',
        title: 'Booking Assigned to Another Driver',
        body: `Booking ${locked.bookingCode || locked.id} has been assigned.`,
        referenceId: locked.id,
        data: { booking_id: locked.id },
        tx,
      });
    }

    return savedBooking;
  });

  return {
    booking_id: updated.id,
    booking_code: updated.bookingCode,
    status: updated.status,
    payment_status: updated.paymentStatus,
    requires_payment_verification: updated.paymentStatus !== 'PAID',
    assigned_driver_id: updated.assignedDriverId,
    assigned_vehicle_id: updated.assignedVehicleId,
    driver_approval_status: updated.driverApprovalStatus,
    chat_enabled: updated.chatEnabled,
    require_driver_confirmation: updated.requireDriverConfirmation,
    trip_start_otp: tripStartOtp,
  };
}

// #9 POST /api/bookings/:bookingId/confirm-assignment
async function confirmDriverAssignment({ reqUser, bookingId, body }) {
  const bookingMeta = await resolveBookingOrThrow(bookingId);
  assertAssignedDriverOrAdmin(bookingMeta, reqUser);

  if (['CONFIRMED', 'confirmed'].includes(bookingMeta.status)) {
    return {
      booking_id: bookingMeta.id,
      status: bookingMeta.status,
      confirmed: true,
      message: 'Assignment already confirmed',
    };
  }

  if (bookingMeta.status !== 'DRIVER_APPROVED') {
    throw new AppError(
      `Cannot confirm assignment when booking status is ${bookingMeta.status}`,
      400,
      null,
      'INVALID_BOOKING_STATUS'
    );
  }
  if (bookingMeta.paymentStatus !== 'PAID') {
    throw new AppError(
      'Booking cannot be confirmed until payment is verified on the server.',
      402,
      { requires_payment_verification: true, payment_status: bookingMeta.paymentStatus || 'PENDING' },
      'PAYMENT_VERIFICATION_REQUIRED'
    );
  }

  const now = new Date();
  const updated = await prisma.$transaction(async (tx) => {
    const b = await tx.booking.update({
      where: { id: bookingMeta.id },
      data: { status: 'CONFIRMED' },
    });

    await tx.bookingDriverSelection.updateMany({
      where: { bookingId: bookingMeta.id, driverId: bookingMeta.assignedDriverId },
      data: { driverConfirmedAt: now },
    });

    await tx.bookingStatusHistory.create({
      data: {
        bookingId: bookingMeta.id,
        fromStatus: bookingMeta.status,
        toStatus: 'CONFIRMED',
        changedBy: reqUser.id,
        role: reqUser.role,
        reason: 'DRIVER_CONFIRMED_ASSIGNMENT',
        remarks: body.remarks || 'Driver confirmed assignment',
      },
    });

    if (bookingMeta.creatorId) {
      await notificationService.createAndDispatchNotification({
        userId: bookingMeta.creatorId,
        type: 'BOOKING_CONFIRMED',
        title: 'Driver Confirmed Assignment',
        body: `Driver confirmed booking ${bookingMeta.bookingCode || bookingMeta.id}.`,
        referenceId: bookingMeta.id,
        data: { booking_id: bookingMeta.id },
        tx,
      });
    }

    return b;
  });

  return {
    booking_id: updated.id,
    booking_code: updated.bookingCode,
    status: updated.status,
    confirmed: true,
    confirmed_at: now,
  };
}

// #10 GET /api/driver/trips
async function listDriverTrips({ reqUser, query }) {
  const baseWhere = { assignedDriverId: reqUser.id };
  const where = { ...baseWhere };

  const STATUS_GROUPS = {
    UPCOMING: ['DRIVER_APPROVED', 'CONFIRMED', 'confirmed'],
    CONFIRMED: ['DRIVER_APPROVED', 'CONFIRMED', 'confirmed'],
    ACTIVE: ['ARRIVED', 'STARTED', 'started'],
    COMPLETED: ['COMPLETED', 'completed'],
    CANCELLED: ['CANCELLED', 'cancelled'],
  };

  if (query.status && query.status !== 'ALL' && STATUS_GROUPS[query.status]) {
    where.status = { in: STATUS_GROUPS[query.status] };
  }

  if (query.from_date || query.to_date) {
    where.pickupDate = {};
    if (query.from_date) {
      where.pickupDate.gte = parseBookingDateInput(query.from_date, 'from_date');
    }
    if (query.to_date) {
      const end = parseBookingDateInput(query.to_date, 'to_date');
      end.setHours(23, 59, 59, 999);
      where.pickupDate.lte = end;
    }
  }

  if (query.search) {
    const s = query.search;
    where.OR = [
      { bookingCode: { contains: s, mode: 'insensitive' } },
      { pickupCity: { contains: s, mode: 'insensitive' } },
      { dropCity: { contains: s, mode: 'insensitive' } },
      { pickupAddress: { contains: s, mode: 'insensitive' } },
      { dropAddress: { contains: s, mode: 'insensitive' } },
    ];
  }

  const [paginated, allTrips] = await Promise.all([
    paginatePrismaQuery({
      model: prisma.booking,
      where,
      include: {
        creator: { select: { id: true, name: true, phone: true, agencyName: true, role: true } },
        vehicleCategory: { select: { id: true, name: true, seatingCapacity: true } },
      },
      orderBy: [{ pickupDate: 'desc' }, { createdAt: 'desc' }],
      page: query.page,
      limit: query.limit,
      cursor: query.cursor,
    }),
    prisma.booking.groupBy({
      by: ['status'],
      where: baseWhere,
      _count: { _all: true },
    }),
  ]);

  const counts = { total: 0, upcoming: 0, active: 0, completed: 0, cancelled: 0 };
  for (const row of allTrips) {
    const c = row._count._all;
    counts.total += c;
    if (STATUS_GROUPS.UPCOMING.includes(row.status)) counts.upcoming += c;
    if (STATUS_GROUPS.ACTIVE.includes(row.status)) counts.active += c;
    if (STATUS_GROUPS.COMPLETED.includes(row.status)) counts.completed += c;
    if (STATUS_GROUPS.CANCELLED.includes(row.status)) counts.cancelled += c;
  }

  const { formatBooking } = require('./booking.service');

  return {
    items: paginated.items.map(formatBooking),
    summary: counts,
    pagination: paginated.pagination,
  };
}

// #11 POST /api/bookings/:bookingId/arrived
async function markDriverArrived({ reqUser, bookingId, body }) {
  const bookingMeta = await resolveBookingOrThrow(bookingId);
  assertAssignedDriverOrAdmin(bookingMeta, reqUser);

  if (!CONFIRMED_STATUSES.includes(bookingMeta.status)) {
    throw new AppError(
      `Cannot mark arrived when booking status is ${bookingMeta.status}`,
      400,
      null,
      'INVALID_BOOKING_STATUS'
    );
  }

  const now = new Date();
  const updated = await prisma.$transaction(async (tx) => {
    const b = await tx.booking.update({
      where: { id: bookingMeta.id },
      data: {
        arrivedAt: now,
        arrivedLat: body.latitude,
        arrivedLng: body.longitude,
        status: 'ARRIVED',
      },
    });

    await tx.bookingStatusHistory.create({
      data: {
        bookingId: bookingMeta.id,
        fromStatus: bookingMeta.status,
        toStatus: 'ARRIVED',
        changedBy: reqUser.id,
        role: reqUser.role,
        reason: 'DRIVER_ARRIVED',
        remarks: body.remarks || 'Driver arrived at pickup location',
        latitude: body.latitude,
        longitude: body.longitude,
      },
    });

    if (bookingMeta.creatorId) {
      await notificationService.createAndDispatchNotification({
        userId: bookingMeta.creatorId,
        type: 'DRIVER_ARRIVED',
        title: 'Driver Arrived at Pickup',
        body: `Driver has reached pickup location for booking ${bookingMeta.bookingCode || bookingMeta.id}.`,
        referenceId: bookingMeta.id,
        data: { booking_id: bookingMeta.id },
        tx,
      });
    }

    return b;
  });

  return {
    booking_id: updated.id,
    booking_code: updated.bookingCode,
    arrival_status: 'ARRIVED',
    status: updated.status,
    arrival_time: updated.arrivedAt,
    latitude: Number(body.latitude),
    longitude: Number(body.longitude),
  };
}

// #12 POST /api/bookings/:bookingId/start
async function startTrip({ reqUser, bookingId, body }) {
  const bookingMeta = await resolveBookingOrThrow(bookingId);
  assertAssignedDriverOrAdmin(bookingMeta, reqUser);

  if (['STARTED', 'started'].includes(bookingMeta.status)) {
    throw new AppError('Trip has already started for this booking', 409, null, 'TRIP_ALREADY_STARTED');
  }
  if (![...CONFIRMED_STATUSES, 'ARRIVED'].includes(bookingMeta.status)) {
    throw new AppError(
      `Cannot start trip when booking status is ${bookingMeta.status}`,
      400,
      null,
      'INVALID_BOOKING_STATUS'
    );
  }

  if (body.otp && bookingMeta.tripStartOtpHash) {
    const otpValid = await bcrypt.compare(String(body.otp).trim(), bookingMeta.tripStartOtpHash);
    if (!otpValid) {
      throw new AppError('Invalid trip start OTP', 400, null, 'INVALID_TRIP_START_OTP');
    }
  }

  const now = new Date();
  const updated = await prisma.$transaction(async (tx) => {
    const lockedRows = await tx.$queryRawUnsafe(
      `SELECT id, status FROM bookings WHERE id = $1 FOR UPDATE`,
      bookingMeta.id
    );
    const locked = lockedRows[0];
    if (['STARTED', 'started'].includes(locked.status)) {
      throw new AppError('Trip already started', 409, null, 'TRIP_ALREADY_STARTED');
    }

    const b = await tx.booking.update({
      where: { id: bookingMeta.id },
      data: {
        startedAt: now,
        startLat: body.latitude,
        startLng: body.longitude,
        status: 'STARTED',
      },
    });

    await tx.bookingStatusHistory.create({
      data: {
        bookingId: bookingMeta.id,
        fromStatus: locked.status,
        toStatus: 'STARTED',
        changedBy: reqUser.id,
        role: reqUser.role,
        reason: 'TRIP_STARTED',
        remarks: body.remarks || 'Trip started',
        latitude: body.latitude,
        longitude: body.longitude,
      },
    });

    if (bookingMeta.creatorId) {
      await notificationService.createAndDispatchNotification({
        userId: bookingMeta.creatorId,
        type: 'TRIP_STARTED',
        title: 'Trip Started',
        body: `Trip has started for booking ${bookingMeta.bookingCode || bookingMeta.id}.`,
        referenceId: bookingMeta.id,
        data: { booking_id: bookingMeta.id },
        tx,
      });
    }

    return b;
  });

  return {
    booking_id: updated.id,
    booking_code: updated.bookingCode,
    status: updated.status,
    trip_start_time: updated.startedAt,
    latitude: Number(body.latitude),
    longitude: Number(body.longitude),
  };
}

// #13 POST /api/bookings/:bookingId/complete
async function completeTrip({ reqUser, bookingId, body }) {
  const bookingMeta = await resolveBookingOrThrow(bookingId);
  assertAssignedDriverOrAdmin(bookingMeta, reqUser);

  if (COMPLETED_STATUSES.includes(bookingMeta.status)) {
    throw new AppError('Trip is already completed', 409, null, 'TRIP_ALREADY_COMPLETED');
  }
  if (CANCELLED_STATUSES.includes(bookingMeta.status)) {
    throw new AppError('Cannot complete a cancelled booking', 400, null, 'INVALID_BOOKING_STATUS');
  }
  if (![...ACTIVE_TRIP_STATUSES, ...CONFIRMED_STATUSES].includes(bookingMeta.status)) {
    throw new AppError(
      `Cannot complete trip when status is ${bookingMeta.status}`,
      400,
      null,
      'INVALID_BOOKING_STATUS'
    );
  }

  const now = new Date();
  const driverId = bookingMeta.assignedDriverId || reqUser.id;
  const commissionPct = await getCommissionPercentForDriver(driverId);

  const result = await prisma.$transaction(async (tx) => {
    const lockedRows = await tx.$queryRawUnsafe(
      `SELECT id, status, "bookingAmount", "pickupCommission", "startedAt", "assignedDriverId", "creatorId", "bookingCode" FROM bookings WHERE id = $1 FOR UPDATE`,
      bookingMeta.id
    );
    const locked = lockedRows[0];
    if (COMPLETED_STATUSES.includes(locked.status)) {
      throw new AppError('Trip is already completed', 409, null, 'TRIP_ALREADY_COMPLETED');
    }

    const baseFare = Number(locked.bookingAmount || 0);
    const tollCharges = Number(body.toll_charges || 0);
    const parkingCharges = Number(body.parking_charges || 0);
    const waitingCharges = Number(body.waiting_charges || 0);
    const extraCharges = Number(body.extra_charges || 0);
    const finalFare = Number(
      (baseFare + tollCharges + parkingCharges + waitingCharges + extraCharges).toFixed(2)
    );

    const commissionType = String(settingsService.getCachedSetting('default_commission_type', 'PERCENT')).toUpperCase();
    const fixedCommissionAmt = Number(settingsService.getCachedSetting('fixed_commission_amount', '0')) || 0;
    const minCommission = Number(settingsService.getCachedSetting('min_commission', '0')) || 0;
    const maxCommission = Number(settingsService.getCachedSetting('max_commission', '1000000')) || 1000000;

    let computedCommission =
      commissionType === 'FIXED' && fixedCommissionAmt > 0
        ? fixedCommissionAmt
        : (baseFare * commissionPct) / 100;
    computedCommission = Math.min(maxCommission, Math.max(minCommission, computedCommission));

    const platformCommission =
      locked.pickupCommission !== null && locked.pickupCommission !== undefined
        ? Number(Number(locked.pickupCommission).toFixed(2))
        : Number(computedCommission.toFixed(2));

    const driverEarnings = Number(Math.max(0, finalFare - platformCommission).toFixed(2));
    const paymentStatus = body.payment_mode === 'CASH' || Number(body.cash_collected || 0) >= finalFare
      ? 'PAID'
      : 'PENDING';

    const updatedBooking = await tx.booking.update({
      where: { id: locked.id },
      data: {
        startedAt: locked.startedAt || now,
        completedAt: now,
        endLat: body.latitude ?? null,
        endLng: body.longitude ?? null,
        finalDistanceKm: body.actual_distance_km ?? null,
        tollCharges,
        parkingCharges,
        waitingCharges,
        extraCharges,
        finalFare,
        platformCommission,
        driverEarnings,
        paymentMode: body.payment_mode || 'ONLINE',
        cashCollected: Number(body.cash_collected || 0),
        paymentStatus,
        chatEnabled: false,
        status: 'COMPLETED',
      },
    });

    await tx.driverEarning.upsert({
      where: { bookingId: locked.id },
      update: {
        baseFare,
        tollCharges,
        parkingCharges,
        waitingCharges: Number((waitingCharges + extraCharges).toFixed(2)),
        grossAmount: finalFare,
        commissionDeducted: platformCommission,
        netEarning: driverEarnings,
        paymentMode: body.payment_mode || 'ONLINE',
        cashCollected: Number(body.cash_collected || 0),
        settlementStatus: 'PENDING',
      },
      create: {
        driverId,
        bookingId: locked.id,
        baseFare,
        tollCharges,
        parkingCharges,
        waitingCharges: Number((waitingCharges + extraCharges).toFixed(2)),
        grossAmount: finalFare,
        commissionDeducted: platformCommission,
        netEarning: driverEarnings,
        paymentMode: body.payment_mode || 'ONLINE',
        cashCollected: Number(body.cash_collected || 0),
        settlementStatus: 'PENDING',
      },
    });

    await tx.financialAuditLog.create({
      data: {
        userId: driverId,
        bookingId: locked.id,
        action: 'TRIP_COMPLETED_SETTLEMENT',
        amount: driverEarnings,
        currency: 'INR',
        referenceId: locked.bookingCode || locked.id,
        metadata: {
          base_fare: baseFare,
          final_fare: finalFare,
          platform_commission: platformCommission,
          commission_percent: commissionPct,
          payment_mode: body.payment_mode || 'ONLINE',
        },
      },
    });

    await tx.bookingStatusHistory.create({
      data: {
        bookingId: locked.id,
        fromStatus: locked.status,
        toStatus: 'COMPLETED',
        changedBy: reqUser.id,
        role: reqUser.role,
        reason: 'TRIP_COMPLETED',
        remarks: body.remarks || 'Trip completed',
        latitude: body.latitude ?? null,
        longitude: body.longitude ?? null,
      },
    });

    if (locked.creatorId) {
      await notificationService.createAndDispatchNotification({
        userId: locked.creatorId,
        type: 'TRIP_COMPLETED',
        title: 'Trip Completed',
        body: `Booking ${locked.bookingCode || locked.id} completed. Final fare: ${finalFare}.`,
        referenceId: locked.id,
        data: { booking_id: locked.id, final_fare: finalFare },
        tx,
      });
    }

    return updatedBooking;
  });

  return {
    booking_id: result.id,
    booking_code: result.bookingCode,
    status: result.status,
    trip_start_time: result.startedAt,
    trip_end_time: result.completedAt,
    actual_distance_km: result.finalDistanceKm !== null ? Number(result.finalDistanceKm) : null,
    base_fare: Number(result.bookingAmount || 0),
    extra_charges: Number(result.extraCharges || 0),
    toll_charges: Number(result.tollCharges || 0),
    parking_charges: Number(result.parkingCharges || 0),
    waiting_charges: Number(result.waitingCharges || 0),
    final_fare: Number(result.finalFare || 0),
    platform_commission: Number(result.platformCommission || 0),
    driver_earnings: Number(result.driverEarnings || 0),
    settlement_status: 'PENDING',
    payment_mode: result.paymentMode,
    payment_status: result.paymentStatus,
  };
}

// #14 POST /api/bookings/:bookingId/cancel
async function cancelBooking({ reqUser, bookingId, body }) {
  const bookingMeta = await resolveBookingOrThrow(bookingId);

  const isCreator = bookingMeta.creatorId && bookingMeta.creatorId === reqUser.id;
  const isAssignedDriver = bookingMeta.assignedDriverId && bookingMeta.assignedDriverId === reqUser.id;
  if (reqUser.role !== 'admin' && !isCreator && !isAssignedDriver) {
    throw new AppError('Only booking creator, assigned driver, or admin can cancel', 403, null, 'FORBIDDEN');
  }
  if (COMPLETED_STATUSES.includes(bookingMeta.status)) {
    throw new AppError('Cannot cancel a completed booking', 409, null, 'BOOKING_ALREADY_COMPLETED');
  }
  if (CANCELLED_STATUSES.includes(bookingMeta.status)) {
    throw new AppError('Booking is already cancelled', 409, null, 'BOOKING_ALREADY_CANCELLED');
  }
  if (ACTIVE_TRIP_STATUSES.includes(bookingMeta.status) && reqUser.role !== 'admin') {
    throw new AppError('Active trip cannot be cancelled directly; contact support', 400, null, 'ACTIVE_TRIP_CANCELLATION_BLOCKED');
  }

  const now = new Date();
  const isDriverCancelling = isAssignedDriver && !isCreator && reqUser.role !== 'admin';

  // Driver-initiated cancellation: re-open booking to marketplace, impact driver rating & priority, no automatic refund.
  if (isDriverCancelling) {
    const driverOutcome = await prisma.$transaction(async (tx) => {
      const driver = await tx.user.findUnique({ where: { id: reqUser.id } });
      const curRating = Number(driver?.averageRating || 0);
      const nextRating =
        curRating > 0 ? Number(Math.max(1.0, curRating - 0.15).toFixed(2)) : curRating;

      const updatedDriver = await tx.user.update({
        where: { id: reqUser.id },
        data: {
          cancellationCount: { increment: 1 },
          subscriptionPriorityPenalty: { increment: 1 },
          ...(curRating > 0 ? { averageRating: nextRating } : {}),
        },
      });

      const reopenedBooking = await tx.booking.update({
        where: { id: bookingMeta.id },
        data: {
          status: 'PUBLISHED',
          assignedDriverId: null,
          assignedVehicleId: null,
          driverApprovalStatus: 'PENDING',
          driverApprovedAt: null,
          driverApprovedBy: null,
          chatEnabled: false,
          cancellationReason: body.reason,
          refundStatus: 'NOT_ELIGIBLE',
          refundNotes:
            'Driver-initiated cancellation is not eligible for commission refund. Refund applies only when the agent cancels.',
        },
      });

      await tx.bookingDriverSelection.updateMany({
        where: {
          bookingId: bookingMeta.id,
          driverId: reqUser.id,
          status: { in: ['PENDING_APPROVAL', 'APPROVED'] },
        },
        data: { status: 'WITHDRAWN', rejectionReason: `Driver cancelled: ${body.reason}` },
      });

      await tx.bookingStatusHistory.create({
        data: {
          bookingId: bookingMeta.id,
          fromStatus: bookingMeta.status,
          toStatus: 'PUBLISHED',
          changedBy: reqUser.id,
          role: reqUser.role,
          reason: body.reason,
          remarks: 'Driver cancelled; booking reopened to marketplace',
        },
      });

      if (bookingMeta.creatorId) {
        await notificationService.createAndDispatchNotification({
          userId: bookingMeta.creatorId,
          type: 'BOOKING_CANCELLED',
          title: 'Driver Cancelled — Booking Reopened',
          body: `Driver cancelled booking ${bookingMeta.bookingCode || bookingMeta.id} (${body.reason}). It has been reopened to the marketplace.`,
          referenceId: bookingMeta.id,
          data: { booking_id: bookingMeta.id, reopened: true },
          tx,
        });
      }

      return { reopenedBooking, updatedDriver };
    });

    return {
      booking_id: driverOutcome.reopenedBooking.id,
      booking_code: driverOutcome.reopenedBooking.bookingCode,
      status: driverOutcome.reopenedBooking.status,
      reopened: true,
      refund_eligible: false,
      refund_status: 'NOT_ELIGIBLE',
      refund_notes:
        'Driver-initiated cancellation is not eligible for commission refund. Refund applies only when the agent cancels.',
      penalty_amount: 0,
      penalty_status: 'NONE',
      driver_cancellation_count: driverOutcome.updatedDriver.cancellationCount,
      rating_impacted: true,
      subscription_priority_impacted: true,
    };
  }

  // Agent / Creator or Admin cancellation: tiered penalty (% of commission) + full 100% commission refund to driver.
  const policyCfg = getPolicyConfig();
  const penaltyCalc =
    reqUser.role !== 'admin' || isCreator
      ? computeAgentPenalty({ booking: bookingMeta, now })
      : { penaltyAmount: 0, penaltyPercent: 0, hoursUntilPickup: null, tierLabel: 'ADMIN_WAIVED' };

  const paidPayments = await prisma.payment.findMany({
    where: { bookingId: bookingMeta.id, status: 'paid' },
    orderBy: { paidAt: 'desc' },
  });
  const paidViaWallet = await prisma.walletTransaction.aggregate({
    where: {
      bookingId: bookingMeta.id,
      type: 'DEBIT',
      category: 'BOOKING_PAYMENT',
      status: 'SUCCESS',
    },
    _sum: { amount: true },
  });

  const gatewayPaidAmount = paidPayments.reduce((sum, p) => sum + Number(p.amount || 0), 0);
  const totalWalletPaid = Number(paidViaWallet._sum?.amount || 0);
  const driverRefundAmount = Number(
    (gatewayPaidAmount > 0 ? gatewayPaidAmount : totalWalletPaid).toFixed(2)
  );

  // Trigger gateway refund (if Razorpay live payment exists) BEFORE committing state
  let gatewayRefundInfo = null;
  if (driverRefundAmount > 0 && paidPayments.length > 0 && bookingMeta.assignedDriverId) {
    const primaryPay = paidPayments[0];
    gatewayRefundInfo = await initiateGatewayRefund({
      gatewayPaymentId: primaryPay.gatewayPaymentId,
      amount: driverRefundAmount,
      reason: `Agent cancelled booking ${bookingMeta.bookingCode || bookingMeta.id}`,
      provider: primaryPay.provider || 'MOCK',
    });
  }

  const autoDeductWallet = body.auto_deduct_wallet !== false;
  const currentMonth = getMonthKey(now);

  const outcome = await prisma.$transaction(async (tx) => {
    let refundStatus = driverRefundAmount > 0 ? 'PROCESSED' : null;
    let refundNotes = null;
    if (driverRefundAmount > 0 && bookingMeta.assignedDriverId) {
      refundStatus = gatewayRefundInfo?.status || 'PROCESSED';
      refundNotes = `Full commission refund INR ${driverRefundAmount.toFixed(2)} (${gatewayRefundInfo?.etaText || '1-2 working days'})`;

      // Update paid Payment rows -> refunded
      if (paidPayments.length > 0) {
        await tx.payment.updateMany({
          where: { id: { in: paidPayments.map((p) => p.id) } },
          data: { status: 'refunded', failureReason: `Agent cancelled: ${body.reason}` },
        });
      }

      // Credit driver wallet when paid via wallet or mock gateway
      const isLiveGatewayRefund =
        paidPayments[0]?.provider === 'RAZORPAY' && refundStatus === 'INITIATED';
      if (!isLiveGatewayRefund) {
        let drvWallet = await tx.wallet.findUnique({ where: { userId: bookingMeta.assignedDriverId } });
        if (!drvWallet) {
          drvWallet = await tx.wallet.create({
            data: { userId: bookingMeta.assignedDriverId, balance: 0, currency: 'INR', status: 'ACTIVE' },
          });
        }
        const wRows = await tx.$queryRawUnsafe(
          `SELECT id, balance FROM wallets WHERE id = $1 FOR UPDATE`,
          drvWallet.id
        );
        const balanceBefore = Number(wRows[0].balance || 0);
        const balanceAfter = Number((balanceBefore + driverRefundAmount).toFixed(2));
        await tx.wallet.update({ where: { id: drvWallet.id }, data: { balance: balanceAfter } });

        await tx.walletTransaction.create({
          data: {
            transactionId: `TXN-${Date.now()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`,
            walletId: drvWallet.id,
            userId: bookingMeta.assignedDriverId,
            bookingId: bookingMeta.id,
            type: 'CREDIT',
            category: 'BOOKING_REFUND',
            amount: driverRefundAmount,
            balanceBefore,
            balanceAfter,
            counterpartyName: bookingMeta.bookingCode || 'Booking Refund',
            paymentMethod: 'WALLET',
            idempotencyKey: `cancel_refund_${bookingMeta.id}`,
            status: 'SUCCESS',
            description: `100% commission refund (${body.reason})`,
          },
        });
      }

      await tx.financialAuditLog.create({
        data: {
          userId: bookingMeta.assignedDriverId,
          bookingId: bookingMeta.id,
          action: 'BOOKING_CANCEL_COMMISSION_REFUND',
          amount: driverRefundAmount,
          currency: 'INR',
          referenceId: gatewayRefundInfo?.refundId || bookingMeta.id,
          idempotencyKey: `audit_cancel_refund_${bookingMeta.id}`,
        },
      });
    }

    // Track agent monthly cancellations (>3 -> temporary block) & penalty wallet auto-deduct
    let penaltyStatus = penaltyCalc.penaltyAmount > 0 ? 'PENDING' : 'NONE';
    let monthlyCancelCount = null;
    let accountTemporarilyBlocked = false;
    let remainingPendingPenalty = 0;

    if (bookingMeta.creatorId && isCreator) {
      const creatorRows = await tx.$queryRawUnsafe(
        `SELECT id, "monthlyCancelCount", "cancelCountMonth", "pendingPenaltyAmount", "accountStatus" FROM users WHERE id = $1 FOR UPDATE`,
        bookingMeta.creatorId
      );
      const creatorRow = creatorRows[0];
      const prevCount = creatorRow?.cancelCountMonth === currentMonth ? Number(creatorRow.monthlyCancelCount || 0) : 0;
      monthlyCancelCount = prevCount + 1;
      accountTemporarilyBlocked = monthlyCancelCount > policyCfg.monthlyCancelLimit;

      let walletDeducted = false;
      if (penaltyCalc.penaltyAmount > 0 && autoDeductWallet) {
        const agWallet = await tx.wallet.findUnique({ where: { userId: bookingMeta.creatorId } });
        if (agWallet) {
          const wRows = await tx.$queryRawUnsafe(
            `SELECT id, balance FROM wallets WHERE id = $1 FOR UPDATE`,
            agWallet.id
          );
          const balBefore = Number(wRows[0].balance || 0);
          if (balBefore >= penaltyCalc.penaltyAmount) {
            const balAfter = Number((balBefore - penaltyCalc.penaltyAmount).toFixed(2));
            await tx.wallet.update({ where: { id: agWallet.id }, data: { balance: balAfter } });
            await tx.walletTransaction.create({
              data: {
                transactionId: `TXN-${Date.now()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`,
                walletId: agWallet.id,
                userId: bookingMeta.creatorId,
                bookingId: bookingMeta.id,
                type: 'DEBIT',
                category: 'ADJUSTMENT',
                amount: penaltyCalc.penaltyAmount,
                balanceBefore: balBefore,
                balanceAfter: balAfter,
                counterpartyName: bookingMeta.bookingCode || 'Cancellation Penalty',
                paymentMethod: 'WALLET',
                idempotencyKey: `penalty_deduct_${bookingMeta.id}`,
                status: 'SUCCESS',
                description: `Agent cancellation penalty (${penaltyCalc.penaltyPercent}% of commission)`,
              },
            });
            await tx.financialAuditLog.create({
              data: {
                userId: bookingMeta.creatorId,
                bookingId: bookingMeta.id,
                action: 'AGENT_CANCELLATION_PENALTY_DEDUCTED',
                amount: penaltyCalc.penaltyAmount,
                currency: 'INR',
                balanceBefore: balBefore,
                balanceAfter: balAfter,
                idempotencyKey: `audit_penalty_${bookingMeta.id}`,
              },
            });
            walletDeducted = true;
            penaltyStatus = 'DEDUCTED';
          }
        }
      }

      const prevPending = Number(creatorRow?.pendingPenaltyAmount || 0);
      remainingPendingPenalty = walletDeducted
        ? prevPending
        : Number((prevPending + penaltyCalc.penaltyAmount).toFixed(2));

      await tx.user.update({
        where: { id: bookingMeta.creatorId },
        data: {
          cancellationCount: { increment: 1 },
          monthlyCancelCount,
          cancelCountMonth: currentMonth,
          pendingPenaltyAmount: remainingPendingPenalty,
          ...(accountTemporarilyBlocked
            ? {
                accountStatus: 'SUSPENDED',
                suspendedReason: `Temporarily blocked: ${monthlyCancelCount} cancellations in ${currentMonth} (limit ${policyCfg.monthlyCancelLimit}). Pending admin review.`,
              }
            : {}),
        },
      });
    }

    const b = await tx.booking.update({
      where: { id: bookingMeta.id },
      data: {
        status: 'CANCELLED',
        chatEnabled: false,
        cancelledBy: reqUser.id,
        cancelledAt: now,
        cancellationReason: body.reason,
        cancellationCharges: penaltyCalc.penaltyAmount,
        penaltyAmount: penaltyCalc.penaltyAmount,
        penaltyStatus,
        refundedAmount: driverRefundAmount,
        ...(refundStatus ? { refundStatus, paymentStatus: 'REFUNDED' } : {}),
        ...(refundNotes ? { refundNotes } : {}),
      },
    });

    await tx.bookingDriverSelection.updateMany({
      where: { bookingId: bookingMeta.id, status: { in: ['PENDING_APPROVAL', 'APPROVED'] } },
      data: { status: 'WITHDRAWN', rejectionReason: `Booking cancelled: ${body.reason}` },
    });

    await tx.bookingStatusHistory.create({
      data: {
        bookingId: bookingMeta.id,
        fromStatus: bookingMeta.status,
        toStatus: 'CANCELLED',
        changedBy: reqUser.id,
        role: reqUser.role,
        reason: body.reason,
        remarks:
          body.remarks ||
          `Cancelled by ${reqUser.role}. Penalty: INR ${penaltyCalc.penaltyAmount} (${penaltyStatus}).`,
      },
    });

    if (bookingMeta.assignedDriverId) {
      await notificationService.createAndDispatchNotification({
        userId: bookingMeta.assignedDriverId,
        type: driverRefundAmount > 0 ? 'REFUND_PROCESSED' : 'BOOKING_CANCELLED',
        title: driverRefundAmount > 0 ? 'Booking Cancelled & Refund Initiated' : 'Booking Cancelled',
        body:
          driverRefundAmount > 0
            ? `Booking ${bookingMeta.bookingCode || bookingMeta.id} was cancelled by agent. Your 100% commission refund (INR ${driverRefundAmount.toFixed(2)}) status: ${refundStatus} (1-2 working days).`
            : `Booking ${bookingMeta.bookingCode || bookingMeta.id} was cancelled. Reason: ${body.reason}`,
        referenceId: bookingMeta.id,
        data: { booking_id: bookingMeta.id, refund_status: refundStatus, refund_amount: driverRefundAmount },
        tx,
      });
    }

    return {
      b,
      penaltyStatus,
      refundStatus,
      refundNotes,
      monthlyCancelCount,
      accountTemporarilyBlocked,
      remainingPendingPenalty,
    };
  });

  return {
    booking_id: outcome.b.id,
    booking_code: outcome.b.bookingCode,
    status: outcome.b.status,
    cancelled_by: outcome.b.cancelledBy,
    cancellation_reason: outcome.b.cancellationReason,
    cancellation_time: outcome.b.cancelledAt,
    cancellation_charges: penaltyCalc.penaltyAmount,
    penalty_amount: penaltyCalc.penaltyAmount,
    penalty_percent: penaltyCalc.penaltyPercent,
    penalty_tier: penaltyCalc.tierLabel,
    penalty_status: outcome.penaltyStatus,
    pending_penalty_balance: outcome.remainingPendingPenalty,
    monthly_cancel_count: outcome.monthlyCancelCount,
    account_temporarily_blocked: outcome.accountTemporarilyBlocked,
    refund_eligible: driverRefundAmount > 0,
    refundable_amount: driverRefundAmount,
    refunded_amount: driverRefundAmount,
    refund_status: outcome.refundStatus || 'NONE',
    refund_notes: outcome.refundNotes,
  };
}

// #15 GET /api/bookings/:bookingId/timeline
async function getBookingTimeline({ reqUser, bookingId }) {
  const booking = await resolveBookingOrThrow(bookingId);
  if (
    reqUser.role !== 'admin' &&
    booking.creatorId !== reqUser.id &&
    booking.assignedDriverId !== reqUser.id
  ) {
    const applied = await prisma.bookingDriverSelection.findUnique({
      where: { bookingId_driverId: { bookingId: booking.id, driverId: reqUser.id } },
    });
    if (!applied) {
      throw new AppError('Not authorized to view this booking timeline', 403, null, 'FORBIDDEN');
    }
  }

  const history = await prisma.bookingStatusHistory.findMany({
    where: { bookingId: booking.id },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
  });

  return {
    booking_id: booking.id,
    booking_code: booking.bookingCode,
    current_status: booking.status,
    timeline: history.map(formatHistoryRow),
  };
}

// #16 GET /api/bookings/:bookingId/tracking
async function getBookingTracking({ reqUser, bookingId }) {
  const booking = await resolveBookingOrThrow(bookingId);
  if (
    reqUser.role !== 'admin' &&
    booking.creatorId !== reqUser.id &&
    booking.assignedDriverId !== reqUser.id
  ) {
    throw new AppError('Only booking participants can access live tracking', 403, null, 'FORBIDDEN');
  }

  if (COMPLETED_STATUSES.includes(booking.status) || CANCELLED_STATUSES.includes(booking.status)) {
    throw new AppError(
      `Live tracking is disabled once booking is ${booking.status}`,
      403,
      null,
      'TRACKING_UNAVAILABLE'
    );
  }

  if (!booking.assignedDriverId) {
    throw new AppError('No driver assigned to this booking yet', 400, null, 'DRIVER_NOT_ASSIGNED');
  }

  const location = await prisma.driverLocation.findUnique({
    where: { driverId: booking.assignedDriverId },
  });

  return {
    booking_id: booking.id,
    booking_code: booking.bookingCode,
    booking_status: booking.status,
    driver_id: booking.assignedDriverId,
    tracking_active: true,
    latitude: location ? Number(location.latitude) : null,
    longitude: location ? Number(location.longitude) : null,
    heading: location?.heading !== null && location?.heading !== undefined ? Number(location.heading) : null,
    speed: location?.speed !== null && location?.speed !== undefined ? Number(location.speed) : null,
    last_updated_at: location?.updatedAt || null,
  };
}

module.exports = {
  acceptOrApplyBooking,
  listBookingApplications,
  assignDriverToBooking,
  confirmDriverAssignment,
  listDriverTrips,
  markDriverArrived,
  startTrip,
  completeTrip,
  cancelBooking,
  getBookingTimeline,
  getBookingTracking,
  formatHistoryRow,
};
