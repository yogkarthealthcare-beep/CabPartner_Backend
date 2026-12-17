const crypto = require('crypto');
const dayjs = require('dayjs');
const utc = require('dayjs/plugin/utc');
const timezone = require('dayjs/plugin/timezone');
const prisma = require('../config/database');
const AppError = require('../utils/AppError');
const { paginatePrismaQuery } = require('../utils/pagination');
const settingsService = require('./settings.service');
const { calculateSuggestedPricing } = require('./bookingPricing.service');
const { formatTransaction } = require('./wallet.service');
const { evaluateChatEligibility } = require('./chat.service');
const { evaluateDriverMarketplaceAccess } = require('../utils/driverAccess');
const {
  normalizeTripTypeValue,
  normalizeAcRequiredValue,
  normalizeLuggageCountValue,
  normalizeStatusValue,
  normalizeMyPostedTab,
  parseBookingDateInput
} = require('../validators/booking.validator');

dayjs.extend(utc);
dayjs.extend(timezone);

const BOOKING_INCLUDE = {
  creator: { select: { id: true, name: true, phone: true, agencyName: true, role: true } },
  adminCreator: { select: { id: true, name: true, email: true } },
  assignedDriver: {
    select: { id: true, name: true, phone: true, countryCode: true, profilePhoto: true, averageRating: true }
  },
  vehicleCategory: { select: { id: true, name: true, seatingCapacity: true, iconKey: true } },
  statusHistory: {
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }]
  },
  walletTransactions: {
    orderBy: { createdAt: 'desc' }
  }
};

const MY_POSTED_STATUS_MAP = {
  OPEN: ['DRAFT', 'PUBLISHED', 'open', 'chatStarted', 'negotiating', 'mutuallyAgreed'],
  CONFIRMED: ['DRIVER_APPROVED', 'CONFIRMED', 'confirmed', 'started'],
  COMPLETED: ['COMPLETED', 'completed'],
  CANCELLED: ['CANCELLED', 'cancelled']
};

function generateBookingCode() {
  const datePart = dayjs().format('YYYYMMDD');
  const randomPart = crypto.randomBytes(2).toString('hex').toUpperCase();
  return `CP-${datePart}-${randomPart}`;
}

function normalizeVehicleSelection(body) {
  const collected = [];
  if (body.vehicle_type) {
    collected.push(String(body.vehicle_type).trim().toUpperCase());
  }
  if (Array.isArray(body.vehicle_types)) {
    for (const v of body.vehicle_types) {
      if (v) collected.push(String(v).trim().toUpperCase());
    }
  } else if (typeof body.vehicle_types === 'string' && body.vehicle_types.trim()) {
    for (const v of body.vehicle_types.split(',')) {
      if (v.trim()) collected.push(v.trim().toUpperCase());
    }
  }
  if (Array.isArray(body.selected_vehicles)) {
    for (const v of body.selected_vehicles) {
      if (v) collected.push(String(v).trim().toUpperCase());
    }
  }

  const unique = Array.from(new Set(collected));
  return {
    hasVehicleUpdate:
      body.vehicle_type !== undefined ||
      body.vehicle_types !== undefined ||
      body.selected_vehicles !== undefined,
    primaryVehicleType: unique[0] || undefined,
    selectedVehicles: unique.length > 0 ? unique : undefined
  };
}

async function resolveVehicleCategoryId(explicitCategoryId, primaryVehicleType) {
  if (explicitCategoryId) {
    const exists = await prisma.vehicleCategory.findUnique({ where: { id: explicitCategoryId } });
    if (!exists) {
      throw new AppError('Invalid vehicle_category_id: category not found', 400);
    }
    return exists.id;
  }

  if (!primaryVehicleType) return undefined;

  const categories = await prisma.vehicleCategory.findMany({ where: { isActive: true } });
  const target = primaryVehicleType.toLowerCase().replace(/[_-]+/g, ' ');
  const aliasMap = {
    ertiga: 'suv',
    'innova crysta': 'suv',
    'innova hycross': 'suv',
    'tempo 12': 'tempo traveller',
    '12 seater tempo': 'tempo traveller',
    'tempo 16': 'tempo traveller',
    '16 seater tempo': 'tempo traveller',
    'urbania 16': 'tempo traveller',
    '16 seater urbania': 'tempo traveller'
  };
  const resolvedTarget = aliasMap[target] || target;
  const matched = categories.find(
    (c) => c.name.toLowerCase() === resolvedTarget || resolvedTarget.includes(c.name.toLowerCase())
  );
  return matched ? matched.id : undefined;
}

function inferStageFromData(record) {
  let stage = 1;
  if (
    record.pickupState &&
    record.pickupCity &&
    record.pickupAddress &&
    record.dropState &&
    record.dropCity &&
    record.dropAddress &&
    record.pickupDate
  ) {
    stage = 2;
  }
  if (
    stage >= 2 &&
    (record.vehicleType ||
      (Array.isArray(record.selectedVehicles) && record.selectedVehicles.length > 0))
  ) {
    stage = 3;
  }
  if (stage >= 3 && record.luggageCount !== null && record.luggageCount !== undefined) {
    stage = 4;
  }
  if (
    stage >= 4 &&
    record.bookingAmount !== null &&
    record.bookingAmount !== undefined &&
    record.pickupCommission !== null &&
    record.pickupCommission !== undefined &&
    record.paymentTerms !== null &&
    record.paymentTerms !== undefined
  ) {
    stage = 5;
  }
  if (record.status === 'PUBLISHED') {
    stage = 6;
  }
  return stage;
}

function validateReadyForPublish(record) {
  const missing = [];

  if (!record.tripType) missing.push('trip_type (Stage 1)');
  if (!record.pickupState) missing.push('pickup_state (Stage 2)');
  if (!record.pickupCity) missing.push('pickup_city (Stage 2)');
  if (!record.pickupAddress) missing.push('pickup_address (Stage 2)');
  if (!record.dropState) missing.push('drop_state (Stage 2)');
  if (!record.dropCity) missing.push('drop_city (Stage 2)');
  if (!record.dropAddress) missing.push('drop_address (Stage 2)');
  if (!record.pickupDate) missing.push('booking_date (Stage 2)');

  const hasVehicle =
    Boolean(record.vehicleType) ||
    (Array.isArray(record.selectedVehicles) && record.selectedVehicles.length > 0);
  if (!hasVehicle) missing.push('vehicle_type or selected_vehicles (Stage 3)');

  if (record.luggageCount === null || record.luggageCount === undefined) {
    missing.push('luggage_count (Stage 4)');
  }
  if (record.acRequired === null || record.acRequired === undefined) {
    missing.push('ac_required (Stage 4)');
  }
  if (record.bookingAmount === null || record.bookingAmount === undefined) {
    missing.push('total_booking_amount (Stage 5)');
  }
  if (record.pickupCommission === null || record.pickupCommission === undefined) {
    missing.push('pickup_commission (Stage 5)');
  }
  if (
    record.paymentTerms === null ||
    record.paymentTerms === undefined ||
    record.paymentTerms === ''
  ) {
    missing.push('payment_terms (Stage 5)');
  }

  if (missing.length > 0) {
    throw new AppError(
      'Cannot publish booking. Missing required fields from Stages 1-5.',
      400,
      missing.map((field) => ({ field, message: `${field} is required before publishing` }))
    );
  }
}

function formatDateYMD(dateValue) {
  if (!dateValue) return null;
  const tz = settingsService.getCachedSetting('timezone', 'Asia/Kolkata');
  return dayjs(dateValue).tz(tz).format('YYYY-MM-DD');
}

function formatBooking(booking, options = {}) {
  if (!booking) return null;

  const { redactPrivateDetails = false, lockReason = null } = options;

  const selectedVehicles = Array.isArray(booking.selectedVehicles)
    ? booking.selectedVehicles
    : booking.vehicleType
      ? [booking.vehicleType]
      : [];

  const linkedTransactions = !redactPrivateDetails && Array.isArray(booking.walletTransactions)
    ? booking.walletTransactions.map((tx) => formatTransaction(tx))
    : [];

  let totalPaidViaWallet = 0;
  let totalRefundedViaWallet = 0;
  for (const tx of linkedTransactions) {
    if (tx.status !== 'SUCCESS') continue;
    if (tx.type === 'DEBIT' && tx.category === 'BOOKING_PAYMENT') {
      totalPaidViaWallet += tx.amount;
    } else if (tx.type === 'CREDIT' && tx.category === 'BOOKING_REFUND') {
      totalRefundedViaWallet += tx.amount;
    }
  }

  return {
    id: booking.id,
    booking_code: booking.bookingCode,
    cab_partner_name: redactPrivateDetails ? null : booking.cabPartnerName,
    creator_id: booking.creatorId || booking.adminCreatorId || null,
    creator_type: booking.adminCreatorId ? 'admin' : 'user',
    creator_role: booking.adminCreatorId ? 'admin' : (booking.creator?.role || 'travelAgent'),
    current_stage: booking.currentStage,
    status: booking.status,

    // Stage 1
    trip_type: booking.tripType,
    days_count: booking.daysCount,
    drop_date: formatDateYMD(booking.dropDate),

    // Stage 2
    pickup_state: booking.pickupState,
    pickup_city: booking.pickupCity,
    pickup_address: redactPrivateDetails ? null : booking.pickupAddress,
    drop_state: booking.dropState,
    drop_city: booking.dropCity,
    drop_address: redactPrivateDetails ? null : booking.dropAddress,
    booking_date: formatDateYMD(booking.pickupDate),
    booking_time: booking.bookingTime,
    return_date: formatDateYMD(booking.returnDate),
    pickup_date_display: booking.pickupDate,

    // Stage 3
    vehicle_type: booking.vehicleType,
    selected_vehicles: selectedVehicles,
    vehicle_category_id: booking.vehicleCategoryId,

    // Stage 4
    passengers: booking.passengers,
    luggage_count: booking.luggageCount,
    luggage_notes: redactPrivateDetails ? null : booking.luggageDetails,
    special_requirements: redactPrivateDetails ? null : booking.luggageDetails,
    ac_required: booking.acRequired,
    ac_preference: booking.acRequired ? 'AC' : 'NON_AC',

    // Stage 5
    total_booking_amount: booking.bookingAmount !== null ? Number(booking.bookingAmount) : null,
    pickup_commission: booking.pickupCommission !== null ? Number(booking.pickupCommission) : null,
    suggested_fare: booking.suggestedFare !== null ? Number(booking.suggestedFare) : null,
    payment_terms: redactPrivateDetails ? null : booking.paymentTerms,

    // Customer, driver approval, refund & wallet ledger metadata
    customer_name: redactPrivateDetails ? null : booking.customerName,
    customer_phone: redactPrivateDetails ? null : booking.customerPhone,
    private_details_locked: Boolean(redactPrivateDetails),
    lock_reason: redactPrivateDetails ? lockReason : null,
    assigned_driver_id: booking.assignedDriverId || null,
    assigned_vehicle_id: booking.assignedVehicleId || null,
    driver_approval_status: booking.driverApprovalStatus || 'PENDING',
    chat_enabled: redactPrivateDetails ? false : evaluateChatEligibility(booking).chat_enabled,
    arrived_at: booking.arrivedAt || null,
    started_at: booking.startedAt || null,
    completed_at: booking.completedAt || null,
    final_distance_km: booking.finalDistanceKm !== null && booking.finalDistanceKm !== undefined ? Number(booking.finalDistanceKm) : null,
    extra_charges: Number(booking.extraCharges || 0),
    toll_charges: Number(booking.tollCharges || 0),
    parking_charges: Number(booking.parkingCharges || 0),
    waiting_charges: Number(booking.waitingCharges || 0),
    final_fare: booking.finalFare !== null && booking.finalFare !== undefined ? Number(booking.finalFare) : null,
    platform_commission: Number(booking.platformCommission || 0),
    driver_earnings: booking.driverEarnings !== null && booking.driverEarnings !== undefined ? Number(booking.driverEarnings) : null,
    payment_mode: booking.paymentMode || null,
    payment_status: booking.paymentStatus || 'PENDING',
    cancellation_charges: Number(booking.cancellationCharges || 0),
    penalty_amount: Number(booking.penaltyAmount || booking.cancellationCharges || 0),
    penalty_status: booking.penaltyStatus || 'NONE',
    cancellation_reason: booking.cancellationReason || null,
    cancelled_by: booking.cancelledBy || null,
    cancelled_at: booking.cancelledAt || null,
    refunded_amount: Number(booking.refundedAmount || 0),
    refund_status: booking.refundStatus || null,
    refund_notes: booking.refundNotes || null,
    cancellation_policy_accepted_at: booking.cancellationPolicyAcceptedAt || null,
    wallet_summary: redactPrivateDetails
      ? null
      : {
          total_paid: Number(totalPaidViaWallet.toFixed(2)),
          total_refunded: Number(totalRefundedViaWallet.toFixed(2)),
          net_paid: Number(Math.max(0, totalPaidViaWallet - totalRefundedViaWallet).toFixed(2))
        },
    wallet_transactions: linkedTransactions,
    cancellation_reason: booking.cancellationReason,
    published_at: booking.publishedAt,
    created_at: booking.createdAt,
    updated_at: booking.updatedAt,
    ...(!redactPrivateDetails && booking.assignedDriver ? { assigned_driver: booking.assignedDriver } : {}),
    ...(Array.isArray(booking.statusHistory)
      ? {
          timeline: booking.statusHistory.map((h) => ({
            id: h.id,
            from_status: h.fromStatus || null,
            status: h.toStatus,
            date_time: h.createdAt,
            action_performed_by: h.changedBy || null,
            role: h.role || null,
            remarks: h.remarks || h.reason || null
          }))
        }
      : {}),
    ...(!redactPrivateDetails && booking.creator ? { creator: booking.creator } : {}),
    ...(!redactPrivateDetails && booking.adminCreator ? { admin_creator: booking.adminCreator } : {}),
    ...(booking.vehicleCategory ? { vehicle_category: booking.vehicleCategory } : {})
  };
}

async function buildMutationData(body, existing = null) {
  const data = {};

  if (body.trip_type !== undefined) {
    data.tripType = normalizeTripTypeValue(body.trip_type);
  }
  if (body.days_count !== undefined) {
    data.daysCount = body.days_count;
  }
  if (body.drop_date !== undefined) {
    data.dropDate = parseBookingDateInput(body.drop_date, 'drop_date');
  }

  if (body.pickup_state !== undefined) data.pickupState = body.pickup_state;
  if (body.pickup_city !== undefined) data.pickupCity = body.pickup_city;
  if (body.pickup_address !== undefined) data.pickupAddress = body.pickup_address;
  if (body.drop_state !== undefined) data.dropState = body.drop_state;
  if (body.drop_city !== undefined) data.dropCity = body.drop_city;
  if (body.drop_address !== undefined) data.dropAddress = body.drop_address;

  if (body.booking_date !== undefined) {
    data.pickupDate = parseBookingDateInput(body.booking_date, 'booking_date');
  }
  if (body.booking_time !== undefined) data.bookingTime = body.booking_time;
  if (body.return_date !== undefined) {
    data.returnDate = parseBookingDateInput(body.return_date, 'return_date');
  }

  const vehicleSel = normalizeVehicleSelection(body);
  if (vehicleSel.hasVehicleUpdate) {
    data.vehicleType = vehicleSel.primaryVehicleType || null;
    data.selectedVehicles = vehicleSel.selectedVehicles || [];
  }
  if (body.vehicle_category_id !== undefined || vehicleSel.primaryVehicleType) {
    const resolvedCatId = await resolveVehicleCategoryId(
      body.vehicle_category_id,
      vehicleSel.primaryVehicleType
    );
    if (resolvedCatId) {
      data.vehicleCategoryId = resolvedCatId;
    }
  }

  if (body.passengers !== undefined) data.passengers = body.passengers;
  if (body.luggage_count !== undefined) {
    data.luggageCount = normalizeLuggageCountValue(body.luggage_count);
  }
  const extraNote = body.special_requirements ?? body.notes;
  if (body.luggage_notes !== undefined || extraNote !== undefined) {
    const parts = [body.luggage_notes, extraNote]
      .map((s) => (typeof s === 'string' ? s.trim() : ''))
      .filter(Boolean);
    data.luggageDetails = parts.join(' | ') || undefined;
  }
  if (body.ac_required !== undefined) {
    data.acRequired = normalizeAcRequiredValue(body.ac_required);
  }

  const explicitAmount = body.total_booking_amount ?? body.total_booking;
  if (explicitAmount !== undefined) {
    data.bookingAmount = explicitAmount;
  }
  if (body.pickup_commission !== undefined) {
    data.pickupCommission = body.pickup_commission;
  }
  if (body.payment_terms !== undefined) {
    data.paymentTerms = body.payment_terms;
  }

  if (body.cab_partner_name !== undefined) data.cabPartnerName = body.cab_partner_name;
  if (body.customer_name !== undefined) data.customerName = body.customer_name;
  if (body.customer_phone !== undefined) data.customerPhone = body.customer_phone;
  if (body.cancellation_reason !== undefined) data.cancellationReason = body.cancellation_reason;
  if (body.cancellation_policy_accepted === false) {
    throw new AppError(
      'You must read and accept the Cancellation, Refund & Penalty Policy before posting a booking.',
      400,
      [{ field: 'cancellation_policy_accepted', message: 'Cancellation policy acceptance is required' }],
      'POLICY_NOT_ACCEPTED'
    );
  }
  if (body.cancellation_policy_accepted === true) {
    data.cancellationPolicyAcceptedAt = new Date();
  }

  const mergedForPricing = {
    trip_type: data.tripType ?? existing?.tripType,
    days_count: data.daysCount ?? existing?.daysCount,
    pickup_state: data.pickupState ?? existing?.pickupState,
    drop_state: data.dropState ?? existing?.dropState,
    pickup_city: data.pickupCity ?? existing?.pickupCity,
    drop_city: data.dropCity ?? existing?.dropCity,
    vehicle_type: data.vehicleType ?? existing?.vehicleType,
    selected_vehicles: data.selectedVehicles ?? existing?.selectedVehicles,
    luggage_count: data.luggageCount ?? existing?.luggageCount,
    ac_required: data.acRequired ?? existing?.acRequired
  };
  const pricingEstimate = calculateSuggestedPricing(mergedForPricing);
  data.suggestedFare = pricingEstimate.suggested_fare;

  return { data, pricingEstimate };
}

async function estimatePricing(body) {
  const tripType = normalizeTripTypeValue(body.trip_type) || 'ONE_WAY';
  const acRequired =
    body.ac_required !== undefined ? normalizeAcRequiredValue(body.ac_required) : true;
  const luggageCount =
    body.luggage_count !== undefined ? normalizeLuggageCountValue(body.luggage_count) : 0;
  const vehicleSel = normalizeVehicleSelection(body);

  return calculateSuggestedPricing({
    trip_type: tripType,
    days_count: body.days_count,
    pickup_state: body.pickup_state,
    drop_state: body.drop_state,
    pickup_city: body.pickup_city,
    drop_city: body.drop_city,
    vehicle_type: vehicleSel.primaryVehicleType,
    selected_vehicles: vehicleSel.selectedVehicles,
    luggage_count: luggageCount,
    ac_required: acRequired
  });
}

async function assertCreatorEligibleToPostBooking(reqUser, body = {}) {
  if (!reqUser?.id || reqUser?.tokenType === 'admin' || reqUser?.role === 'admin') {
    return;
  }
  const user = await prisma.user.findUnique({
    where: { id: reqUser.id },
    select: {
      id: true,
      accountStatus: true,
      suspendedReason: true,
      pendingPenaltyAmount: true,
    },
  });
  if (!user) return;
  if (user.accountStatus === 'SUSPENDED') {
    throw new AppError(
      user.suspendedReason || 'Your account is temporarily blocked pending admin review.',
      403,
      null,
      'ACCOUNT_TEMPORARILY_BLOCKED'
    );
  }
  const pending = Number(user.pendingPenaltyAmount || 0);
  if (pending <= 0) return;

  if (body.auto_deduct_penalty === true) {
    await require('./wallet.service').payPendingPenalty({ owner: { userId: reqUser.id } });
    return;
  }

  throw new AppError(
    `Clear your pending cancellation penalty of INR ${pending.toFixed(2)} before posting a new booking.`,
    403,
    { pending_penalty_amount: pending },
    'PENDING_PENALTY_DUE'
  );
}

async function createBooking({ body, reqUser, forceDraft = false }) {
  const requestedStatus = forceDraft ? 'DRAFT' : normalizeStatusValue(body.status);
  const shouldPublish =
    !forceDraft &&
    (body.publish === true ||
      requestedStatus === 'PUBLISHED' ||
      (body.publish !== false && requestedStatus !== 'DRAFT'));

  if (shouldPublish) {
    await assertCreatorEligibleToPostBooking(reqUser, body);
  }

  const { data, pricingEstimate } = await buildMutationData(body);

  const targetStatus = shouldPublish ? 'PUBLISHED' : requestedStatus || 'DRAFT';
  data.status = targetStatus;

  if (!data.cabPartnerName && reqUser?.name) {
    data.cabPartnerName = reqUser.name;
  }

  if (reqUser?.tokenType === 'admin') {
    data.adminCreatorId = reqUser.id;
  } else if (reqUser?.id) {
    data.creatorId = reqUser.id;
    // Duplicate submission guard within 30s for identical pickup/drop/date/time
    if (data.pickupCity && data.dropCity && data.pickupDate) {
      const recentCutoff = new Date(Date.now() - 30 * 1000);
      const dup = await prisma.booking.findFirst({
        where: {
          creatorId: reqUser.id,
          pickupCity: data.pickupCity,
          dropCity: data.dropCity,
          pickupDate: data.pickupDate,
          ...(data.bookingTime ? { bookingTime: data.bookingTime } : {}),
          status: { notIn: ['CANCELLED', 'cancelled'] },
          createdAt: { gte: recentCutoff }
        },
        include: BOOKING_INCLUDE
      });
      if (dup) {
        return {
          booking: formatBooking(dup),
          auto_pricing: pricingEstimate,
          duplicate_prevented: true
        };
      }
    }
  }

  data.bookingCode = generateBookingCode();

  if (shouldPublish) {
    validateReadyForPublish({
      ...data,
      acRequired: data.acRequired !== undefined ? data.acRequired : true
    });
    data.currentStage = 6;
    data.publishedAt = new Date();
  } else {
    const explicitStage = body.stage || body.current_stage;
    data.currentStage = explicitStage || inferStageFromData(data);
  }

  const created = await prisma.booking.create({
    data,
    include: BOOKING_INCLUDE
  });

  return {
    booking: formatBooking(created),
    auto_pricing: pricingEstimate
  };
}

async function findBookingOrThrow(idOrCode) {
  const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
    idOrCode
  );

  const booking = await prisma.booking.findFirst({
    where: isUuid
      ? { id: idOrCode }
      : { bookingCode: { equals: idOrCode, mode: 'insensitive' } },
    include: BOOKING_INCLUDE
  });

  if (!booking) {
    throw new AppError(`Booking not found for identifier: ${idOrCode}`, 404);
  }

  return booking;
}

function assertCanModifyBooking(booking, reqUser) {
  if (reqUser.role === 'admin') return;
  if (booking.creatorId && booking.creatorId === reqUser.id) return;
  throw new AppError('You are not authorized to modify this booking', 403);
}

async function updateBookingStage({ idOrCode, body, reqUser }) {
  const existing = await findBookingOrThrow(idOrCode);
  assertCanModifyBooking(existing, reqUser);

  const { data, pricingEstimate } = await buildMutationData(body, existing);
  const requestedStatus = normalizeStatusValue(body.status);
  const shouldPublish = body.publish === true || requestedStatus === 'PUBLISHED';

  const merged = { ...existing, ...data };

  if (shouldPublish) {
    await assertCreatorEligibleToPostBooking(reqUser, body);
    validateReadyForPublish(merged);
    data.status = 'PUBLISHED';
    data.currentStage = 6;
    data.publishedAt = existing.publishedAt || new Date();
  } else {
    if (requestedStatus) {
      data.status = requestedStatus;
    }
    const explicitStage = body.stage || body.current_stage;
    data.currentStage =
      explicitStage || Math.max(existing.currentStage || 1, inferStageFromData(merged));
  }

  const updated = await prisma.booking.update({
    where: { id: existing.id },
    data,
    include: BOOKING_INCLUDE
  });

  return {
    booking: formatBooking(updated),
    auto_pricing: pricingEstimate
  };
}

async function publishBooking({ idOrCode, body = {}, reqUser }) {
  const existing = await findBookingOrThrow(idOrCode);
  assertCanModifyBooking(existing, reqUser);

  if (existing.status === 'CANCELLED' || existing.status === 'cancelled') {
    throw new AppError('Cancelled bookings cannot be published', 400);
  }
  if (existing.status === 'PUBLISHED' || existing.status === 'CONFIRMED') {
    return formatBooking(existing);
  }

  const { data } = await buildMutationData(body, existing);
  const merged = { ...existing, ...data };
  await assertCreatorEligibleToPostBooking(reqUser, body);
  validateReadyForPublish(merged);

  data.status = 'PUBLISHED';
  data.currentStage = 6;
  data.publishedAt = existing.publishedAt || new Date();

  const updated = await prisma.booking.update({
    where: { id: existing.id },
    data,
    include: BOOKING_INCLUDE
  });

  return formatBooking(updated);
}

function buildBookingFilters(query) {
  const andConditions = [];

  if (query.trip_type) {
    andConditions.push({ tripType: normalizeTripTypeValue(query.trip_type) });
  }

  if (query.ac_required !== undefined && query.ac_required !== '') {
    andConditions.push({ acRequired: normalizeAcRequiredValue(query.ac_required) });
  }

  if (query.pickup_city) {
    andConditions.push({ pickupCity: { contains: query.pickup_city, mode: 'insensitive' } });
  }

  if (query.drop_city) {
    andConditions.push({ dropCity: { contains: query.drop_city, mode: 'insensitive' } });
  }

  if (query.pickup_state) {
    andConditions.push({ pickupState: { contains: query.pickup_state, mode: 'insensitive' } });
  }

  if (query.drop_state) {
    andConditions.push({ dropState: { contains: query.drop_state, mode: 'insensitive' } });
  }

  if (query.booking_date) {
    const startOfDay = parseBookingDateInput(query.booking_date, 'booking_date');
    const tz = settingsService.getCachedSetting('timezone', 'Asia/Kolkata');
    const dayStart = dayjs(startOfDay).tz(tz).startOf('day').toDate();
    const dayEnd = dayjs(startOfDay).tz(tz).endOf('day').toDate();
    andConditions.push({ pickupDate: { gte: dayStart, lte: dayEnd } });
  }

  if (query.vehicle_type) {
    const normalizedVehicle = query.vehicle_type.trim().toUpperCase();
    andConditions.push({
      OR: [
        { vehicleType: { contains: normalizedVehicle, mode: 'insensitive' } },
        { selectedVehicles: { array_contains: [normalizedVehicle] } }
      ]
    });
  }

  if (query.search) {
    andConditions.push({
      OR: [
        { bookingCode: { contains: query.search, mode: 'insensitive' } },
        { id: { contains: query.search, mode: 'insensitive' } },
        { cabPartnerName: { contains: query.search, mode: 'insensitive' } },
        { pickupCity: { contains: query.search, mode: 'insensitive' } },
        { pickupState: { contains: query.search, mode: 'insensitive' } },
        { pickupAddress: { contains: query.search, mode: 'insensitive' } },
        { dropCity: { contains: query.search, mode: 'insensitive' } },
        { dropState: { contains: query.search, mode: 'insensitive' } },
        { dropAddress: { contains: query.search, mode: 'insensitive' } },
        { vehicleType: { contains: query.search, mode: 'insensitive' } }
      ]
    });
  }

  return andConditions;
}

async function listBookings(query, reqUser = null) {
  const { page, limit, cursor, status, sort_by, sort_order } = query;
  const andConditions = buildBookingFilters(query);

  if (status) {
    andConditions.push({ status: normalizeStatusValue(status) });
  }

  const where = andConditions.length > 0 ? { AND: andConditions } : {};

  const [result, driverAccess] = await Promise.all([
    paginatePrismaQuery({
      model: prisma.booking,
      where,
      include: BOOKING_INCLUDE,
      orderBy: [{ [sort_by]: sort_order }, { id: sort_order }],
      page,
      limit,
      cursor
    }),
    reqUser?.role === 'driver' ? evaluateDriverMarketplaceAccess(reqUser) : Promise.resolve(null)
  ]);

  const items = result.items.map((b) => {
    const isParticipant = reqUser && (b.creatorId === reqUser.id || b.assignedDriverId === reqUser.id);
    const shouldRedact = Boolean(driverAccess && !driverAccess.can_view_private_details && !isParticipant);
    return formatBooking(b, {
      redactPrivateDetails: shouldRedact,
      lockReason: shouldRedact ? driverAccess.reason_message : null
    });
  });

  return {
    items,
    ...(driverAccess ? { driver_access: driverAccess } : {}),
    pagination: result.pagination
  };
}

async function listMyPostedBookings({ reqUser, query }) {
  const { page, limit, cursor, status, filter } = query;
  const activeTab = normalizeMyPostedTab(status || filter);

  const andConditions = buildBookingFilters(query);

  if (reqUser.tokenType === 'admin') {
    andConditions.push({ adminCreatorId: reqUser.id });
  } else {
    andConditions.push({ creatorId: reqUser.id });
  }

  if (activeTab !== 'ALL') {
    andConditions.push({ status: { in: MY_POSTED_STATUS_MAP[activeTab] } });
  }

  const where = { AND: andConditions };

  const result = await paginatePrismaQuery({
    model: prisma.booking,
    where,
    include: BOOKING_INCLUDE,
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    page,
    limit,
    cursor
  });

  return {
    active_filter: activeTab,
    items: result.items.map(formatBooking),
    pagination: result.pagination
  };
}

async function listMyAcceptedBookings({ reqUser, query }) {
  const { page, limit, cursor, status, filter } = query;
  const activeTab = normalizeMyPostedTab(status || filter);

  const andConditions = buildBookingFilters(query);
  andConditions.push({ assignedDriverId: reqUser.id });

  if (activeTab !== 'ALL') {
    andConditions.push({ status: { in: MY_POSTED_STATUS_MAP[activeTab] } });
  }

  const where = { AND: andConditions };
  const result = await paginatePrismaQuery({
    model: prisma.booking,
    where,
    include: BOOKING_INCLUDE,
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    page,
    limit,
    cursor
  });

  return {
    active_filter: activeTab,
    items: result.items.map((b) => formatBooking(b)),
    pagination: result.pagination
  };
}

async function getBookingById(idOrCode, reqUser = null) {
  const booking = await findBookingOrThrow(idOrCode);
  if (reqUser?.role === 'driver') {
    const isParticipant = booking.creatorId === reqUser.id || booking.assignedDriverId === reqUser.id;
    if (!isParticipant) {
      const driverAccess = await evaluateDriverMarketplaceAccess(reqUser);
      if (!driverAccess.can_view_private_details) {
        return formatBooking(booking, {
          redactPrivateDetails: true,
          lockReason: driverAccess.reason_message
        });
      }
    }
  }
  return formatBooking(booking);
}

module.exports = {
  estimatePricing,
  createBooking,
  updateBookingStage,
  publishBooking,
  listBookings,
  listMyPostedBookings,
  listMyAcceptedBookings,
  getBookingById,
  formatBooking
};
