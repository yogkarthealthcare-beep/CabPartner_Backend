const crypto = require('crypto');
const prisma = require('../config/database');
const env = require('../config/env');
const AppError = require('../utils/AppError');
const { sha256 } = require('../utils/crypto');
const { paginatePrismaQuery } = require('../utils/pagination');
const { evaluateDriverMarketplaceAccess } = require('../utils/driverAccess');
const { verifyGatewaySignature, buildMockCheckoutPayload } = require('../utils/paymentCrypto');
const { broadcastToUsers } = require('../utils/wsServer');
const httpClient = require('../utils/httpClient');
const notificationService = require('./notification.service');

async function resolveBooking(bookingIdOrCode) {
  const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
    bookingIdOrCode
  );
  const booking = await prisma.booking.findFirst({
    where: isUuid
      ? { id: bookingIdOrCode }
      : { bookingCode: { equals: bookingIdOrCode, mode: 'insensitive' } }
  });
  if (!booking) {
    throw new AppError(`Booking not found for identifier: ${bookingIdOrCode}`, 404, null, 'BOOKING_NOT_FOUND');
  }
  return booking;
}

function assertBookingParticipant(booking, reqUser) {
  if (reqUser.role === 'admin') return;
  if (booking.creatorId === reqUser.id) return;
  if (booking.assignedDriverId === reqUser.id) return;
  throw new AppError('Only booking creator, assigned driver, or admin can perform this action', 403, null, 'FORBIDDEN');
}

function resolveTargetDriverId(booking, reqUser, explicitDriverId) {
  if (reqUser.role === 'driver') {
    return reqUser.id;
  }
  const resolved = explicitDriverId || booking.assignedDriverId;
  if (!resolved) {
    throw new AppError('driver_id is required when no driver is assigned yet', 400, null, 'DRIVER_ID_REQUIRED');
  }
  return resolved;
}

// Negotiations
function formatNegotiation(r) {
  return {
    id: r.id,
    booking_id: r.bookingId,
    driver_id: r.driverId,
    driver_name: r.driver?.name || null,
    vehicle_id: r.vehicleId || null,
    offered_by_id: r.offeredById || r.driverId,
    offered_by_role: r.offeredByRole || 'driver',
    offer_type: r.offerType || 'OFFER',
    status: r.status || 'PENDING',
    revised_amount: Number(r.revisedAmount),
    revised_commission: Number(r.revisedCommission),
    proposed_terms: r.proposedTerms || null,
    notes: r.notes || null,
    created_at: r.createdAt,
    updated_at: r.updatedAt
  };
}

async function listNegotiations({ reqUser, bookingId }) {
  const booking = await resolveBooking(bookingId);
  const where = { bookingId: booking.id };
  if (reqUser.role === 'driver') {
    where.driverId = reqUser.id;
  } else if (reqUser.role !== 'admin' && booking.creatorId !== reqUser.id) {
    throw new AppError('Not authorized to view negotiations for this booking', 403, null, 'FORBIDDEN');
  }

  const rows = await prisma.negotiation.findMany({
    where,
    include: {
      driver: { select: { id: true, name: true, phone: true, averageRating: true } }
    },
    orderBy: { createdAt: 'desc' }
  });

  return {
    booking_id: booking.id,
    booking_code: booking.bookingCode,
    items: rows.map(formatNegotiation)
  };
}

async function createNegotiation({ reqUser, bookingId, body }) {
  const booking = await resolveBooking(bookingId);
  if (['CANCELLED', 'cancelled', 'COMPLETED', 'completed'].includes(booking.status)) {
    throw new AppError(`Cannot negotiate a ${booking.status} booking`, 400, null, 'INVALID_BOOKING_STATUS');
  }
  if (reqUser.role === 'travelAgent' && booking.creatorId !== reqUser.id) {
    throw new AppError('Only the booking creator can send counter-offers', 403, null, 'FORBIDDEN');
  }
  if (reqUser.role === 'driver') {
    const access = await evaluateDriverMarketplaceAccess(reqUser);
    if (!access.can_view_private_details) {
      throw new AppError(access.reason_message, 403, { requires_subscription: !access.has_active_subscription }, access.reason_code);
    }
  }

  const driverId = resolveTargetDriverId(booking, reqUser, body.driver_id);

  const created = await prisma.$transaction(async (tx) => {
    const priorCount = await tx.negotiation.count({
      where: { bookingId: booking.id, driverId }
    });
    const offerType = body.offer_type || (priorCount > 0 || reqUser.role === 'travelAgent' ? 'COUNTER_OFFER' : 'OFFER');

    await tx.negotiation.updateMany({
      where: {
        bookingId: booking.id,
        driverId,
        status: 'PENDING'
      },
      data: { status: 'COUNTERED' }
    });

    const row = await tx.negotiation.create({
      data: {
        bookingId: booking.id,
        driverId,
        vehicleId: body.vehicle_id || null,
        offeredById: reqUser.id,
        offeredByRole: reqUser.role,
        offerType,
        status: 'PENDING',
        revisedAmount: body.revised_amount,
        revisedCommission: body.revised_commission,
        proposedTerms: body.proposed_terms || undefined,
        notes: body.notes || null
      },
      include: {
        driver: { select: { id: true, name: true, phone: true, averageRating: true } }
      }
    });

    if (['PUBLISHED', 'open', 'chatStarted'].includes(booking.status)) {
      await tx.booking.update({
        where: { id: booking.id },
        data: { status: 'negotiating' }
      });
    }

    const recipientId = reqUser.id === driverId ? booking.creatorId : driverId;
    if (recipientId) {
      await notificationService.createAndDispatchNotification({
        userId: recipientId,
        type: offerType === 'COUNTER_OFFER' ? 'NEGOTIATION_COUNTER_OFFER' : 'NEGOTIATION_OFFER',
        title: `${offerType === 'COUNTER_OFFER' ? 'Counter Offer' : 'New Offer'} (${booking.bookingCode || booking.id})`,
        body: `Revised fare INR ${body.revised_amount}, commission INR ${body.revised_commission}.`,
        referenceId: booking.id,
        data: { booking_id: booking.id, negotiation_id: row.id, offer_type: offerType },
        tx
      });
    }

    return row;
  });

  return formatNegotiation(created);
}

async function respondToNegotiation({ reqUser, bookingId = null, negotiationId, body }) {
  const neg = await prisma.negotiation.findFirst({
    where: bookingId ? { id: negotiationId, bookingId } : { id: negotiationId },
    include: {
      driver: { select: { id: true, name: true, phone: true, averageRating: true } },
      booking: true
    }
  });
  if (!neg) {
    throw new AppError('Negotiation offer not found', 404, null, 'NEGOTIATION_NOT_FOUND');
  }
  const booking = neg.booking || (await resolveBooking(neg.bookingId));
  if (reqUser.role !== 'admin' && reqUser.id !== neg.driverId && reqUser.id !== booking.creatorId) {
    throw new AppError('Not authorized to respond to this negotiation', 403, null, 'FORBIDDEN');
  }
  if (neg.offeredById && neg.offeredById === reqUser.id && reqUser.role !== 'admin') {
    throw new AppError('You cannot accept or reject your own offer', 400, null, 'CANNOT_RESPOND_SELF_OFFER');
  }
  if (neg.status !== 'PENDING') {
    throw new AppError(`Negotiation offer is already ${neg.status}`, 409, null, 'NEGOTIATION_NOT_PENDING');
  }

  const nextStatus = body.action === 'ACCEPT' ? 'ACCEPTED' : 'REJECTED';

  const result = await prisma.$transaction(async (tx) => {
    const updatedNeg = await tx.negotiation.update({
      where: { id: neg.id },
      data: {
        status: nextStatus,
        ...(body.notes ? { notes: body.notes } : {})
      },
      include: { driver: { select: { id: true, name: true, phone: true, averageRating: true } } }
    });

    let agreement = null;
    if (nextStatus === 'ACCEPTED') {
      const existingAgr = await tx.agreement.findFirst({
        where: { bookingId: booking.id, driverId: neg.driverId },
        orderBy: { createdAt: 'desc' }
      });
      const now = new Date();
      const offererIsDriver = (neg.offeredByRole || 'driver') === 'driver';
      const responderIsCreator = reqUser.id === booking.creatorId || reqUser.role === 'admin';
      // Accepting a negotiation creates an AGREEMENT_PENDING draft without confirming or assigning the booking
      const creatorAccepted = responderIsCreator ? true : !offererIsDriver;
      const driverAccepted = !responderIsCreator ? true : offererIsDriver;
      const mutuallyAgreed = false; // Both parties must explicitly accept the Agreement version

      agreement = existingAgr
        ? await tx.agreement.update({
            where: { id: existingAgr.id },
            data: {
              vehicleId: neg.vehicleId || existingAgr.vehicleId || null,
              amount: neg.revisedAmount,
              commission: neg.revisedCommission,
              agreementVersion: (existingAgr.agreementVersion || 1) + 1,
              tripTerms: neg.proposedTerms || existingAgr.tripTerms || undefined,
              creatorAccepted: false,
              creatorAcceptedAt: null,
              driverAccepted: false,
              driverAcceptedAt: null,
              mutuallyAgreed: false
            }
          })
        : await tx.agreement.create({
            data: {
              bookingId: booking.id,
              driverId: neg.driverId,
              vehicleId: neg.vehicleId || null,
              amount: neg.revisedAmount,
              commission: neg.revisedCommission,
              agreementVersion: 1,
              tripTerms: neg.proposedTerms || undefined,
              creatorAccepted: false,
              driverAccepted: false,
              mutuallyAgreed
            }
          });
      void creatorAccepted;
      void driverAccepted;
      void now;

      if (['PUBLISHED', 'open', 'chatStarted', 'negotiating'].includes(booking.status)) {
        await tx.booking.update({
          where: { id: booking.id },
          data: { status: 'AGREEMENT_PENDING' }
        });
      }
    }

    const recipientId = reqUser.id === neg.driverId ? booking.creatorId : neg.driverId;
    if (recipientId) {
      await notificationService.createAndDispatchNotification({
        userId: recipientId,
        type: nextStatus === 'ACCEPTED' ? 'NEGOTIATION_ACCEPTED' : 'NEGOTIATION_REJECTED',
        title: `Offer ${nextStatus === 'ACCEPTED' ? 'Accepted' : 'Rejected'} (${booking.bookingCode || booking.id})`,
        body: `Offer of INR ${Number(neg.revisedAmount)} (commission INR ${Number(neg.revisedCommission)}) was ${nextStatus.toLowerCase()}.`,
        referenceId: booking.id,
        data: { booking_id: booking.id, negotiation_id: neg.id, status: nextStatus },
        tx
      });
    }

    return { updatedNeg, agreement };
  });

  broadcastToUsers([booking.creatorId, neg.driverId], 'NEGOTIATION_UPDATED', {
    booking_id: booking.id,
    negotiation: formatNegotiation(result.updatedNeg)
  });

  return {
    negotiation: formatNegotiation(result.updatedNeg),
    booking_confirmed: false,
    ...(result.agreement
      ? {
          agreement: {
            id: result.agreement.id,
            booking_id: result.agreement.bookingId,
            driver_id: result.agreement.driverId,
            agreement_version: result.agreement.agreementVersion,
            amount: Number(result.agreement.amount),
            commission: Number(result.agreement.commission),
            creator_accepted: result.agreement.creatorAccepted,
            driver_accepted: result.agreement.driverAccepted,
            mutually_agreed: result.agreement.mutuallyAgreed
          }
        }
      : {})
  };
}

// Mutual Agreements
function formatAgreement(row, booking = null) {
  return {
    id: row.id,
    booking_id: row.bookingId,
    driver_id: row.driverId,
    vehicle_id: row.vehicleId || null,
    agreement_version: row.agreementVersion || 1,
    amount: Number(row.amount),
    commission: Number(row.commission),
    trip_terms: row.tripTerms || null,
    payment_terms: row.paymentTerms || null,
    cancellation_conditions: row.cancellationConditions || null,
    creator_accepted: row.creatorAccepted,
    creator_accepted_at: row.creatorAcceptedAt || null,
    driver_accepted: row.driverAccepted,
    driver_accepted_at: row.driverAcceptedAt || null,
    mutually_agreed: row.mutuallyAgreed,
    ...(booking ? { requires_payment_verification: row.mutuallyAgreed && booking.paymentStatus !== 'PAID' } : {}),
    created_at: row.createdAt,
    updated_at: row.updatedAt
  };
}

async function getAgreement({ reqUser, bookingId, driverId }) {
  const booking = await resolveBooking(bookingId);
  assertBookingParticipant(booking, reqUser);
  const resolvedDriverId = resolveTargetDriverId(booking, reqUser, driverId);

  const row = await prisma.agreement.findFirst({
    where: { bookingId: booking.id, driverId: resolvedDriverId },
    orderBy: { createdAt: 'desc' }
  });

  return {
    booking_id: booking.id,
    driver_id: resolvedDriverId,
    agreement: row ? formatAgreement(row, booking) : null
  };
}

async function upsertOrAcceptAgreement({ reqUser, bookingId = null, agreementId = null, body = {} }) {
  let targetAgreement = null;
  if (agreementId) {
    targetAgreement = await prisma.agreement.findUnique({ where: { id: agreementId } });
    if (!targetAgreement) {
      throw new AppError('Agreement not found', 404, null, 'AGREEMENT_NOT_FOUND');
    }
    bookingId = targetAgreement.bookingId;
  }

  const booking = await resolveBooking(bookingId);
  if (reqUser.role === 'driver') {
    const access = await evaluateDriverMarketplaceAccess(reqUser);
    if (!access.can_view_private_details) {
      throw new AppError(access.reason_message, 403, { requires_subscription: !access.has_active_subscription }, access.reason_code);
    }
  } else {
    assertBookingParticipant(booking, reqUser);
  }
  const driverId = targetAgreement?.driverId || resolveTargetDriverId(booking, reqUser, body.driver_id);

  const isDriverCaller = reqUser.id === driverId;
  const isCreatorOrAdmin = reqUser.role === 'admin' || booking.creatorId === reqUser.id;
  if (!isDriverCaller && !isCreatorOrAdmin) {
    throw new AppError('Not authorized for this booking agreement', 403, null, 'FORBIDDEN');
  }

  const now = new Date();
  const result = await prisma.$transaction(async (tx) => {
    const existing = targetAgreement || (await tx.agreement.findFirst({
      where: { bookingId: booking.id, driverId },
      orderBy: { createdAt: 'desc' }
    }));

    if (existing && body.agreement_version !== undefined && Number(body.agreement_version) !== Number(existing.agreementVersion)) {
      throw new AppError(
        `Agreement version mismatch (expected v${existing.agreementVersion}). Refresh and review updated terms.`,
        409,
        { current_version: existing.agreementVersion },
        'AGREEMENT_VERSION_MISMATCH'
      );
    }

    const latestOffer = await tx.negotiation.findFirst({
      where: { bookingId: booking.id, driverId },
      orderBy: { createdAt: 'desc' }
    });

    const resolvedAmount =
      body.amount ??
      (existing ? Number(existing.amount) : undefined) ??
      (latestOffer ? Number(latestOffer.revisedAmount) : undefined) ??
      Number(booking.bookingAmount || 0);

    const resolvedCommission =
      body.commission ??
      (existing ? Number(existing.commission) : undefined) ??
      (latestOffer ? Number(latestOffer.revisedCommission) : undefined) ??
      Number(booking.pickupCommission || 0);

    if (resolvedAmount <= 0) {
      throw new AppError('Agreement amount must be greater than 0', 400, null, 'INVALID_AMOUNT');
    }

    const termsChanged = Boolean(
      existing &&
        (Number(existing.amount) !== Number(resolvedAmount) ||
          Number(existing.commission) !== Number(resolvedCommission) ||
          (body.vehicle_id !== undefined && body.vehicle_id !== existing.vehicleId) ||
          (body.cancellation_conditions !== undefined && body.cancellation_conditions !== existing.cancellationConditions) ||
          (body.trip_terms !== undefined && JSON.stringify(body.trip_terms) !== JSON.stringify(existing.tripTerms)) ||
          (body.payment_terms !== undefined && JSON.stringify(body.payment_terms) !== JSON.stringify(existing.paymentTerms)))
    );

    const nextVersion = existing ? (termsChanged ? (existing.agreementVersion || 1) + 1 : (existing.agreementVersion || 1)) : 1;
    const prevCreatorAccepted = termsChanged ? false : (existing?.creatorAccepted ?? false);
    const prevDriverAccepted = termsChanged ? false : (existing?.driverAccepted ?? false);

    const creatorAccepted = prevCreatorAccepted || (isCreatorOrAdmin && body.accept !== false);
    const driverAccepted = prevDriverAccepted || (isDriverCaller && body.accept !== false);
    const creatorAcceptedAt = creatorAccepted ? (prevCreatorAccepted ? existing?.creatorAcceptedAt : now) : null;
    const driverAcceptedAt = driverAccepted ? (prevDriverAccepted ? existing?.driverAcceptedAt : now) : null;
    const mutuallyAgreed = Boolean(creatorAccepted && driverAccepted);

    const saved = existing
      ? await tx.agreement.update({
          where: { id: existing.id },
          data: {
            vehicleId: body.vehicle_id !== undefined ? body.vehicle_id : existing.vehicleId,
            amount: resolvedAmount,
            commission: resolvedCommission,
            agreementVersion: nextVersion,
            ...(body.trip_terms !== undefined ? { tripTerms: body.trip_terms } : {}),
            ...(body.payment_terms !== undefined ? { paymentTerms: body.payment_terms } : {}),
            ...(body.cancellation_conditions !== undefined ? { cancellationConditions: body.cancellation_conditions } : {}),
            creatorAccepted,
            creatorAcceptedAt,
            driverAccepted,
            driverAcceptedAt,
            mutuallyAgreed
          }
        })
      : await tx.agreement.create({
          data: {
            bookingId: booking.id,
            driverId,
            vehicleId: body.vehicle_id || null,
            amount: resolvedAmount,
            commission: resolvedCommission,
            agreementVersion: 1,
            ...(body.trip_terms !== undefined ? { tripTerms: body.trip_terms } : {}),
            ...(body.payment_terms !== undefined ? { paymentTerms: body.payment_terms } : {}),
            ...(body.cancellation_conditions !== undefined ? { cancellationConditions: body.cancellation_conditions } : {}),
            creatorAccepted,
            creatorAcceptedAt,
            driverAccepted,
            driverAcceptedAt,
            mutuallyAgreed
          }
        });

    const nextBookingStatus = mutuallyAgreed
      ? (['PUBLISHED', 'open', 'chatStarted', 'negotiating', 'AGREEMENT_PENDING'].includes(booking.status) ? 'AGREED' : booking.status)
      : (['PUBLISHED', 'open', 'chatStarted', 'negotiating'].includes(booking.status) ? 'AGREEMENT_PENDING' : booking.status);

    await tx.booking.update({
      where: { id: booking.id },
      data: {
        ...(mutuallyAgreed
          ? {
              bookingAmount: resolvedAmount,
              pickupCommission: resolvedCommission,
              chatEnabled: true
            }
          : {}),
        status: nextBookingStatus
      }
    });

    const recipientId = isDriverCaller ? booking.creatorId : driverId;
    if (recipientId) {
      await notificationService.createAndDispatchNotification({
        userId: recipientId,
        type: mutuallyAgreed ? 'AGREEMENT_CONFIRMED' : 'AGREEMENT_PROPOSED',
        title: mutuallyAgreed
          ? `Mutual Agreement Confirmed (${booking.bookingCode || booking.id})`
          : `Agreement Updated v${saved.agreementVersion} (${booking.bookingCode || booking.id})`,
        body: `Agreed fare INR ${resolvedAmount}, commission INR ${resolvedCommission}.`,
        referenceId: booking.id,
        data: { booking_id: booking.id, agreement_id: saved.id, agreement_version: saved.agreementVersion, mutually_agreed: mutuallyAgreed },
        tx
      });
    }

    return saved;
  });

  broadcastToUsers([booking.creatorId, driverId], 'AGREEMENT_UPDATED', formatAgreement(result, booking));

  return formatAgreement(result, booking);
}

async function rejectAgreement({ reqUser, bookingId, body }) {
  const booking = await resolveBooking(bookingId);
  assertBookingParticipant(booking, reqUser);
  const driverId = resolveTargetDriverId(booking, reqUser, body.driver_id);

  const existing = await prisma.agreement.findFirst({
    where: { bookingId: booking.id, driverId },
    orderBy: { createdAt: 'desc' }
  });
  if (!existing) {
    throw new AppError('No agreement found to reject', 404, null, 'AGREEMENT_NOT_FOUND');
  }

  const updated = await prisma.agreement.update({
    where: { id: existing.id },
    data: {
      creatorAccepted: false,
      driverAccepted: false,
      mutuallyAgreed: false
    }
  });

  const recipientId = reqUser.id === driverId ? booking.creatorId : driverId;
  if (recipientId) {
    await notificationService.createAndDispatchNotification({
      userId: recipientId,
      type: 'AGREEMENT_REJECTED',
      title: `Agreement Rejected (${booking.bookingCode || booking.id})`,
      body: body.reason || 'Partner rejected the proposed agreement terms.',
      referenceId: booking.id,
      data: { booking_id: booking.id, agreement_id: updated.id }
    });
  }

  return {
    id: updated.id,
    booking_id: updated.bookingId,
    driver_id: updated.driverId,
    creator_accepted: false,
    driver_accepted: false,
    mutually_agreed: false
  };
}

// Saved / Bookmarked Bookings
async function listSavedBookings({ reqUser, query }) {
  const [paginated, driverAccess] = await Promise.all([
    paginatePrismaQuery({
      model: prisma.savedBooking,
      where: { driverId: reqUser.id },
      include: {
        booking: {
          include: {
            creator: { select: { id: true, name: true, phone: true, agencyName: true, role: true } },
            vehicleCategory: { select: { id: true, name: true, seatingCapacity: true, iconKey: true } }
          }
        }
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      page: query.page,
      limit: query.limit,
      cursor: query.cursor
    }),
    reqUser.role === 'driver' ? evaluateDriverMarketplaceAccess(reqUser) : Promise.resolve(null)
  ]);

  const { formatBooking } = require('./booking.service');
  return {
    items: paginated.items
      .filter((s) => s.booking)
      .map((s) => {
        const isParticipant = s.booking.creatorId === reqUser.id || s.booking.assignedDriverId === reqUser.id;
        const shouldRedact = Boolean(driverAccess && !driverAccess.can_view_private_details && !isParticipant);
        return formatBooking(s.booking, {
          redactPrivateDetails: shouldRedact,
          lockReason: shouldRedact ? driverAccess.reason_message : null
        });
      }),
    pagination: paginated.pagination
  };
}

async function saveBooking({ reqUser, bookingId }) {
  const booking = await resolveBooking(bookingId);
  await prisma.savedBooking.upsert({
    where: { driverId_bookingId: { driverId: reqUser.id, bookingId: booking.id } },
    update: {},
    create: { driverId: reqUser.id, bookingId: booking.id }
  });
  return { saved: true, booking_id: booking.id };
}

async function unsaveBooking({ reqUser, bookingId }) {
  const booking = await resolveBooking(bookingId);
  await prisma.savedBooking.deleteMany({
    where: { driverId: reqUser.id, bookingId: booking.id }
  });
  return { saved: false, booking_id: booking.id };
}

// Ratings
async function rateBooking({ reqUser, bookingId, body }) {
  const booking = await resolveBooking(bookingId);
  assertBookingParticipant(booking, reqUser);

  if (!['COMPLETED', 'completed'].includes(booking.status)) {
    throw new AppError('Ratings can only be submitted after trip completion', 400, null, 'BOOKING_NOT_COMPLETED');
  }

  let toUserId = body.to_user_id;
  let toRole;
  if (reqUser.id === booking.assignedDriverId) {
    toUserId = toUserId || booking.creatorId;
    toRole = 'travelAgent';
  } else {
    toUserId = toUserId || booking.assignedDriverId;
    toRole = 'driver';
  }

  if (!toUserId) {
    throw new AppError('Target partner user could not be resolved for rating', 400, null, 'TARGET_USER_REQUIRED');
  }
  if (toUserId === reqUser.id) {
    throw new AppError('You cannot rate yourself', 400, null, 'SELF_RATING_NOT_ALLOWED');
  }

  const rating = await prisma.$transaction(async (tx) => {
    const existing = await tx.rating.findUnique({
      where: { bookingId_fromUserId: { bookingId: booking.id, fromUserId: reqUser.id } }
    });
    if (existing) {
      throw new AppError('You have already rated this booking', 409, null, 'ALREADY_RATED');
    }

    const row = await tx.rating.create({
      data: {
        bookingId: booking.id,
        fromUserId: reqUser.id,
        toUserId,
        fromRole: reqUser.role,
        toRole,
        score: body.score,
        comment: body.comment || null
      }
    });

    const stats = await tx.rating.aggregate({
      where: { toUserId },
      _avg: { score: true },
      _count: { _all: true }
    });

    await tx.user.update({
      where: { id: toUserId },
      data: {
        averageRating: Number((stats._avg?.score || body.score).toFixed(2)),
        ratingCount: stats._count._all
      }
    });

    return row;
  });

  return {
    id: rating.id,
    booking_id: rating.bookingId,
    from_user_id: rating.fromUserId,
    to_user_id: rating.toUserId,
    score: rating.score,
    comment: rating.comment || null,
    created_at: rating.createdAt
  };
}

async function listUserRatings({ userId, query }) {
  const [user, paginated] = await Promise.all([
    prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, name: true, averageRating: true, ratingCount: true }
    }),
    paginatePrismaQuery({
      model: prisma.rating,
      where: { toUserId: userId },
      include: {
        fromUser: { select: { id: true, name: true, role: true } },
        booking: { select: { id: true, bookingCode: true, pickupCity: true, dropCity: true } }
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      page: query.page,
      limit: query.limit,
      cursor: query.cursor
    })
  ]);

  if (!user) {
    throw new AppError('User not found', 404, null, 'USER_NOT_FOUND');
  }

  return {
    user_id: user.id,
    name: user.name,
    average_rating: Number(user.averageRating || 0),
    rating_count: user.ratingCount || 0,
    items: paginated.items.map((r) => ({
      id: r.id,
      booking_id: r.bookingId,
      booking_code: r.booking?.bookingCode || null,
      route: r.booking ? `${r.booking.pickupCity || ''} -> ${r.booking.dropCity || ''}` : null,
      from_user_id: r.fromUserId,
      from_user_name: r.fromUser?.name || null,
      from_role: r.fromRole,
      score: r.score,
      comment: r.comment || null,
      created_at: r.createdAt
    })),
    pagination: paginated.pagination
  };
}

async function createBookingPaymentLink({ reqUser, bookingId, body }) {
  const booking = await resolveBooking(bookingId);
  if (reqUser.role !== 'admin' && booking.creatorId !== reqUser.id) {
    throw new AppError('Only the booking creator or admin can generate a payment link', 403, null, 'FORBIDDEN');
  }
  const driverId = body.driver_id || booking.assignedDriverId;
  if (!driverId) {
    throw new AppError('driver_id is required when no driver is assigned yet', 400, null, 'DRIVER_ID_REQUIRED');
  }

  // Require an explicit mutual agreement before generating a secure booking link
  const agreement = await prisma.agreement.findFirst({
    where: {
      ...(body.agreement_id ? { id: body.agreement_id } : {}),
      bookingId: booking.id,
      driverId,
      mutuallyAgreed: true
    },
    orderBy: { updatedAt: 'desc' }
  });
  if (!agreement && reqUser.role !== 'admin') {
    throw new AppError(
      'Mutual agreement accepted by both parties is required before generating a booking payment link',
      400,
      null,
      'MUTUAL_AGREEMENT_REQUIRED'
    );
  }

  // Server-side agreement determines payable commission amount (never trust arbitrary client amount)
  const serverAmount = agreement
    ? (Number(agreement.commission) > 0 ? Number(agreement.commission) : Number(agreement.amount))
    : Number(booking.pickupCommission ?? booking.bookingAmount ?? 0);
  const amount = reqUser.role === 'admin' && body.amount ? Number(body.amount) : serverAmount;
  if (!Number.isFinite(amount) || amount <= 0) {
    throw new AppError('Payment link amount must be greater than 0', 400, null, 'INVALID_AMOUNT');
  }

  const expiresInMinutes = Number(body.expires_in_minutes || 30);
  const now = new Date();
  const expiresAt = new Date(now.getTime() + expiresInMinutes * 60 * 1000);
  const linkId = `LNK-${Date.now()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
  const rawToken = crypto.randomBytes(24).toString('hex');
  const linkTokenHash = sha256(rawToken);

  const payment = await prisma.$transaction(async (tx) => {
    await tx.payment.updateMany({
      where: {
        bookingId: booking.id,
        userId: driverId,
        purpose: 'BOOKING_PAYMENT',
        linkStatus: 'ACTIVE',
        status: 'pending'
      },
      data: {
        linkStatus: 'EXPIRED',
        expiredAt: now,
        status: 'cancelled',
        failureReason: 'Superseded by a new payment link'
      }
    });

    if (['AGREED', 'mutuallyAgreed', 'AGREEMENT_PENDING'].includes(booking.status)) {
      await tx.booking.update({
        where: { id: booking.id },
        data: { status: 'LINK_SENT' }
      });
    }

    return tx.payment.create({
      data: {
        bookingId: booking.id,
        userId: driverId,
        purpose: 'BOOKING_PAYMENT',
        provider: env.payment.mode === 'razorpay' ? 'RAZORPAY' : 'MOCK',
        currency: 'INR',
        amount,
        paymentLink: linkId,
        linkTokenHash,
        linkStatus: 'ACTIVE',
        singleUse: true,
        expiresAt,
        gatewayOrderId: `order_lnk_${Date.now()}_${crypto.randomBytes(2).toString('hex')}`,
        metadata: {
          created_by: reqUser.id,
          target_driver_id: driverId,
          agreement_id: agreement?.id || null,
          agreement_version: agreement?.agreementVersion || null,
          booking_code: booking.bookingCode,
          ...(body.notes ? { notes: body.notes } : {})
        },
        status: 'pending'
      }
    });
  });

  await notificationService.createAndDispatchNotification({
    userId: driverId,
    type: 'PAYMENT_LINK_RECEIVED',
    title: `Payment Link (${booking.bookingCode || booking.id})`,
    body: `Pay INR ${amount.toFixed(0)} within ${expiresInMinutes} min to confirm ${booking.pickupCity || ''} -> ${booking.dropCity || ''}.`,
    referenceId: booking.id,
    data: { booking_id: booking.id, link_id: linkId, payment_id: payment.id, expires_at: expiresAt.toISOString() }
  });

  broadcastToUsers([driverId], 'BOOKING_LINK_RECEIVED', {
    booking_id: booking.id,
    link_id: linkId,
    amount,
    expires_at: payment.expiresAt
  });

  return {
    link_id: linkId,
    share_token: rawToken,
    payment_id: payment.id,
    booking_id: booking.id,
    booking_code: booking.bookingCode,
    agreement_id: agreement?.id || null,
    target_driver_id: driverId,
    amount: Number(payment.amount),
    single_use: true,
    link_status: payment.linkStatus,
    expires_at: payment.expiresAt,
    expires_in_minutes: expiresInMinutes,
    verification_token: rawToken,
    verify_url: `/api/payments/links/${linkId}/verify?token=${rawToken}`,
    share_url: `/api/bookings/shared/${rawToken}`,
    status: payment.status,
    created_at: payment.createdAt
  };
}

function evaluateLinkValidity(payment, providedToken = null) {
  if (providedToken && payment.linkTokenHash) {
    if (sha256(String(providedToken).trim()) !== payment.linkTokenHash) {
      throw new AppError('Invalid secure booking link token', 403, null, 'INVALID_LINK_TOKEN');
    }
  }
  if (payment.usedAt || payment.linkStatus === 'USED' || payment.status === 'paid') {
    throw new AppError('This single-use booking link has already been used', 409, { link_status: 'USED' }, 'PAYMENT_LINK_ALREADY_USED');
  }
  if (
    payment.linkStatus === 'EXPIRED' ||
    payment.expiredAt ||
    payment.status === 'cancelled' ||
    (payment.expiresAt && new Date(payment.expiresAt) <= new Date())
  ) {
    return { expired: true };
  }
  return { expired: false };
}

async function resolveAndCheckPaymentLink({ reqUser, linkId, providedToken = null }) {
  const payment = await prisma.payment.findFirst({
    where: { OR: [{ paymentLink: linkId }, { id: linkId }] },
    include: {
      booking: {
        select: {
          id: true,
          bookingCode: true,
          pickupCity: true,
          dropCity: true,
          bookingAmount: true,
          pickupCommission: true,
          status: true,
          paymentStatus: true,
          creatorId: true,
          assignedDriverId: true
        }
      }
    }
  });
  if (!payment) {
    throw new AppError('Payment link not found', 404, null, 'PAYMENT_LINK_NOT_FOUND');
  }
  if (
    reqUser.role !== 'admin' &&
    payment.userId !== reqUser.id &&
    payment.booking?.creatorId !== reqUser.id
  ) {
    throw new AppError('Not authorized to access this payment link', 403, null, 'FORBIDDEN');
  }

  if (providedToken && payment.linkTokenHash && sha256(String(providedToken).trim()) !== payment.linkTokenHash) {
    throw new AppError('Invalid secure booking link token', 403, null, 'INVALID_LINK_TOKEN');
  }

  let effectiveLinkStatus = payment.linkStatus || (payment.status === 'paid' ? 'USED' : 'ACTIVE');
  if (
    effectiveLinkStatus === 'ACTIVE' &&
    payment.expiresAt &&
    new Date(payment.expiresAt) <= new Date()
  ) {
    await prisma.payment.update({
      where: { id: payment.id },
      data: {
        linkStatus: 'EXPIRED',
        expiredAt: new Date(),
        status: payment.status === 'pending' ? 'cancelled' : payment.status,
        failureReason: payment.failureReason || 'Booking payment link expired'
      }
    });
    effectiveLinkStatus = 'EXPIRED';
  }

  return { payment, effectiveLinkStatus };
}

async function getBookingPaymentLink({ reqUser, linkId, token }) {
  const { payment, effectiveLinkStatus } = await resolveAndCheckPaymentLink({
    reqUser,
    linkId,
    providedToken: token
  });

  const remainingSeconds = payment.expiresAt
    ? Math.max(0, Math.floor((new Date(payment.expiresAt).getTime() - Date.now()) / 1000))
    : null;

  return {
    link_id: payment.paymentLink || payment.id,
    payment_id: payment.id,
    booking_id: payment.bookingId,
    booking_code: payment.booking?.bookingCode || null,
    route: payment.booking ? `${payment.booking.pickupCity || ''} -> ${payment.booking.dropCity || ''}` : null,
    total_booking_amount: payment.booking?.bookingAmount ? Number(payment.booking.bookingAmount) : null,
    payable_amount: Number(payment.amount),
    single_use: payment.singleUse !== false,
    link_status: effectiveLinkStatus,
    expires_at: payment.expiresAt || null,
    remaining_seconds: remainingSeconds,
    used_at: payment.usedAt || null,
    expired_at: payment.expiredAt || null,
    status: payment.status,
    paid_at: payment.paidAt || null,
    created_at: payment.createdAt
  };
}

async function verifyBookingPaymentLink({ reqUser, linkId, token }) {
  const { payment, effectiveLinkStatus } = await resolveAndCheckPaymentLink({
    reqUser,
    linkId,
    providedToken: token
  });

  if (payment.usedAt || effectiveLinkStatus === 'USED' || payment.status === 'paid') {
    throw new AppError(
      'This single-use booking link has already been used',
      409,
      { valid: false, link_status: 'USED' },
      'PAYMENT_LINK_ALREADY_USED'
    );
  }
  if (effectiveLinkStatus === 'EXPIRED') {
    throw new AppError(
      'This booking link has expired',
      410,
      { valid: false, link_status: 'EXPIRED' },
      'PAYMENT_LINK_EXPIRED'
    );
  }

  const remainingSeconds = payment.expiresAt
    ? Math.max(0, Math.floor((new Date(payment.expiresAt).getTime() - Date.now()) / 1000))
    : null;

  return {
    valid: true,
    link_id: payment.paymentLink || payment.id,
    payment_id: payment.id,
    booking_id: payment.bookingId,
    booking_code: payment.booking?.bookingCode || null,
    route: payment.booking ? `${payment.booking.pickupCity || ''} -> ${payment.booking.dropCity || ''}` : null,
    payable_amount: Number(payment.amount),
    single_use: payment.singleUse !== false,
    link_status: 'ACTIVE',
    expires_at: payment.expiresAt || null,
    remaining_seconds: remainingSeconds
  };
}

async function expireBookingPaymentLink({ reqUser, linkId, reason }) {
  const { payment, effectiveLinkStatus } = await resolveAndCheckPaymentLink({ reqUser, linkId });
  if (reqUser.role !== 'admin' && payment.booking?.creatorId !== reqUser.id) {
    throw new AppError('Only booking creator or admin can expire this link', 403, null, 'FORBIDDEN');
  }
  if (payment.usedAt || effectiveLinkStatus === 'USED' || payment.status === 'paid') {
    throw new AppError('Cannot expire a booking link that has already been paid/used', 409, null, 'PAYMENT_LINK_ALREADY_USED');
  }

  const now = new Date();
  const updated = await prisma.payment.update({
    where: { id: payment.id },
    data: {
      linkStatus: 'EXPIRED',
      expiredAt: payment.expiredAt || now,
      status: 'cancelled',
      failureReason: reason || 'Manually expired'
    }
  });

  return {
    link_id: updated.paymentLink || updated.id,
    payment_id: updated.id,
    booking_id: updated.bookingId,
    link_status: 'EXPIRED',
    expired_at: updated.expiredAt
  };
}

async function createOrderForBookingPaymentLink({ reqUser, linkId }) {
  const { payment, effectiveLinkStatus } = await resolveAndCheckPaymentLink({ reqUser, linkId });
  if (reqUser.role !== 'admin' && payment.userId && payment.userId !== reqUser.id) {
    throw new AppError('Not authorized to create checkout order for this link', 403, null, 'FORBIDDEN');
  }
  if (payment.usedAt || effectiveLinkStatus === 'USED' || payment.status === 'paid') {
    throw new AppError('This single-use booking link has already been used', 409, null, 'PAYMENT_LINK_ALREADY_USED');
  }
  if (effectiveLinkStatus === 'EXPIRED') {
    throw new AppError('This booking link has expired', 410, null, 'PAYMENT_LINK_EXPIRED');
  }

  let gatewayOrderId = `order_lnk_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
  let provider = 'MOCK';
  const amount = Number(payment.amount);

  if (env.payment.mode === 'razorpay' && env.payment.razorpayKeyId && env.payment.razorpayKeySecret) {
    const basicAuth = Buffer.from(
      `${env.payment.razorpayKeyId}:${env.payment.razorpayKeySecret}`
    ).toString('base64');
    const rzpRes = await httpClient.post(
      `${env.payment.razorpayBaseUrl}/orders`,
      {
        amount: Math.round(amount * 100),
        currency: 'INR',
        receipt: payment.paymentLink || payment.id,
        notes: {
          booking_id: payment.bookingId,
          link_id: payment.paymentLink || payment.id,
          user_id: reqUser.id
        }
      },
      { headers: { Authorization: `Basic ${basicAuth}` } }
    );
    gatewayOrderId = rzpRes.data.id;
    provider = 'RAZORPAY';
  }

  const updated = await prisma.payment.update({
    where: { id: payment.id },
    data: { gatewayOrderId, provider }
  });

  const mockCheckout = provider === 'MOCK' ? buildMockCheckoutPayload({ orderId: gatewayOrderId }) : null;

  return {
    link_id: updated.paymentLink || updated.id,
    payment_id: updated.id,
    booking_id: updated.bookingId,
    order_id: gatewayOrderId,
    provider,
    amount,
    currency: 'INR',
    expires_at: updated.expiresAt || null,
    public_checkout_config: {
      gateway: provider,
      key_id: provider === 'RAZORPAY' ? env.payment.razorpayKeyId : 'mock_razorpay_key',
      order_id: gatewayOrderId,
      amount_paise: Math.round(amount * 100),
      currency: 'INR',
      ...(mockCheckout || {})
    }
  };
}

async function payBookingPaymentLink({ reqUser, linkId, body }) {
  const payment = await prisma.payment.findFirst({
    where: { OR: [{ paymentLink: linkId }, { id: linkId }] },
    include: { booking: true }
  });
  if (!payment) {
    throw new AppError('Payment link not found', 404, null, 'PAYMENT_LINK_NOT_FOUND');
  }
  if (reqUser.role !== 'admin' && payment.userId && payment.userId !== reqUser.id) {
    throw new AppError('Not authorized to pay this booking link', 403, null, 'FORBIDDEN');
  }

  const validity = evaluateLinkValidity(payment, body.verification_token);
  if (validity.expired) {
    await prisma.payment.update({
      where: { id: payment.id },
      data: {
        linkStatus: 'EXPIRED',
        expiredAt: payment.expiredAt || new Date(),
        status: payment.status === 'pending' ? 'cancelled' : payment.status
      }
    });
    throw new AppError('This booking link has expired', 410, { link_status: 'EXPIRED' }, 'PAYMENT_LINK_EXPIRED');
  }

  if (body.payment_method !== 'WALLET') {
    const orderId = body.gateway_order_id || payment.gatewayOrderId;
    const sigCheck = verifyGatewaySignature({
      orderId,
      paymentId: body.gateway_payment_id,
      signature: body.gateway_signature,
      provider: payment.provider
    });
    if (!sigCheck.valid) {
      throw new AppError(
        sigCheck.reason,
        400,
        { requires_payment_verification: true },
        body.gateway_signature ? 'INVALID_PAYMENT_SIGNATURE' : 'SIGNATURE_REQUIRED'
      );
    }
  }

  const amount = Number(payment.amount);
  const now = new Date();
  const gatewayPaymentId =
    body.payment_method === 'WALLET'
      ? `wallet_lnk_${Date.now()}_${crypto.randomBytes(2).toString('hex')}`
      : body.gateway_payment_id;

  const result = await prisma.$transaction(async (tx) => {
    // Step 1: Lock payment link row
    const lockedRows = await tx.$queryRawUnsafe(
      `SELECT id, status, "linkStatus", "usedAt", "expiresAt", "expiredAt", "bookingId", "userId" FROM payments WHERE id = $1 FOR UPDATE`,
      payment.id
    );
    const locked = lockedRows[0];
    if (locked.usedAt || locked.linkStatus === 'USED' || locked.status === 'paid') {
      throw new AppError('This single-use booking link has already been used', 409, null, 'PAYMENT_LINK_ALREADY_USED');
    }
    if (locked.linkStatus === 'EXPIRED' || locked.expiredAt || (locked.expiresAt && new Date(locked.expiresAt) <= now)) {
      throw new AppError('This booking link has expired', 410, null, 'PAYMENT_LINK_EXPIRED');
    }

    // Step 2: Check driver eligibility
    if (reqUser.role === 'driver') {
      const access = await evaluateDriverMarketplaceAccess(reqUser, tx);
      if (!access.can_view_private_details) {
        throw new AppError(access.reason_message, 403, null, access.reason_code);
      }
    }

    // Step 3: Debit wallet if WALLET method
    if (body.payment_method === 'WALLET') {
      let wallet = await tx.wallet.findUnique({ where: { userId: reqUser.id } });
      if (!wallet) {
        wallet = await tx.wallet.create({
          data: { userId: reqUser.id, balance: 0, currency: 'INR', status: 'ACTIVE' }
        });
      }
      const wRows = await tx.$queryRawUnsafe(
        `SELECT id, balance FROM wallets WHERE id = $1 FOR UPDATE`,
        wallet.id
      );
      const balanceBefore = Number(wRows[0].balance || 0);
      if (balanceBefore < amount) {
        throw new AppError(`Insufficient wallet balance (INR ${balanceBefore.toFixed(2)})`, 400, null, 'INSUFFICIENT_BALANCE');
      }
      const balanceAfter = Number((balanceBefore - amount).toFixed(2));
      await tx.wallet.update({ where: { id: wallet.id }, data: { balance: balanceAfter } });
      await tx.walletTransaction.create({
        data: {
          transactionId: `TXN-${Date.now()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`,
          walletId: wallet.id,
          userId: reqUser.id,
          bookingId: payment.bookingId,
          type: 'DEBIT',
          category: 'BOOKING_PAYMENT',
          amount,
          balanceBefore,
          balanceAfter,
          counterpartyName: payment.booking?.bookingCode || 'Booking Payment',
          paymentMethod: 'WALLET',
          idempotencyKey: `lnk_pay_${payment.id}`,
          status: 'SUCCESS',
          description: `Paid booking link ${payment.paymentLink || payment.id}`
        }
      });
    }

    // Step 4: Lock booking row FOR UPDATE and verify availability (prevent double confirmation)
    const targetDriverId = payment.userId || reqUser.id;
    let bookingUnavailableReason = null;
    if (payment.bookingId) {
      const bRows = await tx.$queryRawUnsafe(
        `SELECT id, status, "assignedDriverId", "bookingCode" FROM bookings WHERE id = $1 FOR UPDATE`,
        payment.bookingId
      );
      const bRow = bRows[0];
      if (!bRow) {
        bookingUnavailableReason = 'Booking not found';
      } else if (['CANCELLED', 'cancelled', 'COMPLETED', 'completed', 'EXPIRED'].includes(bRow.status)) {
        bookingUnavailableReason = `Booking is already ${bRow.status}`;
      } else if (
        ['CONFIRMED', 'confirmed', 'ARRIVED', 'STARTED', 'TRIP_STARTED', 'started'].includes(bRow.status) &&
        bRow.assignedDriverId &&
        bRow.assignedDriverId !== targetDriverId
      ) {
        bookingUnavailableReason = 'Booking was already confirmed by another driver';
      }
    }

    // Step 5: Handle concurrent payment conflict with automatic wallet refund/reconciliation
    if (bookingUnavailableReason) {
      await tx.payment.update({
        where: { id: payment.id },
        data: {
          status: 'refunded',
          linkStatus: 'EXPIRED',
          expiredAt: now,
          gatewayPaymentId,
          signatureVerified: true,
          failureReason: bookingUnavailableReason
        }
      });
      if (targetDriverId) {
        let wallet = await tx.wallet.findUnique({ where: { userId: targetDriverId } });
        if (!wallet) {
          wallet = await tx.wallet.create({
            data: { userId: targetDriverId, balance: 0, currency: 'INR', status: 'ACTIVE' }
          });
        }
        const wRows = await tx.$queryRawUnsafe(`SELECT id, balance FROM wallets WHERE id = $1 FOR UPDATE`, wallet.id);
        const balanceBefore = Number(wRows[0].balance || 0);
        const balanceAfter = Number((balanceBefore + amount).toFixed(2));
        await tx.wallet.update({ where: { id: wallet.id }, data: { balance: balanceAfter } });
        await tx.walletTransaction.create({
          data: {
            transactionId: `TXN-${Date.now()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`,
            walletId: wallet.id,
            userId: targetDriverId,
            bookingId: payment.bookingId,
            type: 'CREDIT',
            category: 'BOOKING_REFUND',
            amount,
            balanceBefore,
            balanceAfter,
            counterpartyName: 'Concurrent Booking Auto-Refund',
            paymentMethod: 'WALLET',
            idempotencyKey: `conc_ref_${payment.id}`,
            status: 'SUCCESS',
            description: `Auto-refund: ${bookingUnavailableReason}`
          }
        });
        await tx.financialAuditLog.create({
          data: {
            userId: targetDriverId,
            bookingId: payment.bookingId,
            paymentId: payment.id,
            action: 'CONCURRENT_BOOKING_AUTO_REFUND',
            amount,
            currency: 'INR',
            balanceBefore,
            balanceAfter,
            referenceId: gatewayPaymentId,
            idempotencyKey: `audit_conc_ref_${payment.id}`
          }
        });
      }
      throw new AppError(
        `${bookingUnavailableReason}. Payment has been refunded to your wallet.`,
        409,
        { refunded: true, refund_amount: amount },
        'BOOKING_ALREADY_CONFIRMED_REFUND_INITIATED'
      );
    }

    // Step 6: Mark payment paid & single-use link USED
    const updatedPayment = await tx.payment.update({
      where: { id: payment.id },
      data: {
        status: 'paid',
        linkStatus: 'USED',
        usedAt: now,
        gatewayPaymentId,
        signatureVerified: true,
        paidAt: now
      }
    });

    // Step 7: Atomically assign & confirm booking, and invalidate competing links
    if (payment.bookingId && payment.booking) {
      const agreed = await tx.agreement.findFirst({
        where: { bookingId: payment.bookingId, driverId: targetDriverId, mutuallyAgreed: true },
        orderBy: { updatedAt: 'desc' }
      });

      await tx.booking.update({
        where: { id: payment.bookingId },
        data: {
          paymentStatus: 'PAID',
          paymentMode: body.payment_method,
          assignedDriverId: targetDriverId,
          ...(agreed?.vehicleId ? { assignedVehicleId: agreed.vehicleId } : {}),
          driverApprovalStatus: 'APPROVED',
          chatEnabled: true,
          status: 'CONFIRMED'
        }
      });

      await tx.payment.updateMany({
        where: {
          bookingId: payment.bookingId,
          id: { not: payment.id },
          linkStatus: 'ACTIVE',
          status: 'pending'
        },
        data: {
          linkStatus: 'EXPIRED',
          expiredAt: now,
          status: 'cancelled',
          failureReason: 'Competing link invalidated upon booking confirmation'
        }
      });

      await tx.bookingStatusHistory.create({
        data: {
          bookingId: payment.bookingId,
          fromStatus: payment.booking.status,
          toStatus: 'CONFIRMED',
          changedBy: reqUser.id,
          role: reqUser.role,
          reason: 'PAYMENT_VERIFIED',
          remarks: `Confirmed atomically after verified ${body.payment_method} payment (${gatewayPaymentId})`
        }
      });

      await tx.financialAuditLog.create({
        data: {
          userId: reqUser.id,
          bookingId: payment.bookingId,
          paymentId: payment.id,
          action: 'BOOKING_LINK_PAYMENT_VERIFIED',
          amount,
          currency: 'INR',
          referenceId: gatewayPaymentId,
          idempotencyKey: `audit_lnk_${payment.id}`
        }
      });
    }

    // Step 8: Notify both parties
    if (payment.booking?.creatorId) {
      await notificationService.createAndDispatchNotification({
        userId: payment.booking.creatorId,
        type: 'BOOKING_CONFIRMED',
        title: `Booking Confirmed (${payment.booking.bookingCode || payment.bookingId})`,
        body: `INR ${amount.toFixed(0)} verified via ${body.payment_method}. Booking is now confirmed.`,
        referenceId: payment.bookingId,
        data: { booking_id: payment.bookingId, payment_id: payment.id },
        tx
      });
    }
    if (targetDriverId) {
      await notificationService.createAndDispatchNotification({
        userId: targetDriverId,
        type: 'PAYMENT_SUCCESSFUL',
        title: `Booking Confirmed (${payment.booking?.bookingCode || payment.bookingId})`,
        body: `Your payment of INR ${amount.toFixed(0)} is verified and the trip is confirmed.`,
        referenceId: payment.bookingId,
        data: { booking_id: payment.bookingId, payment_id: payment.id },
        tx
      });
    }

    return updatedPayment;
  });

  if (payment.booking) {
    broadcastToUsers([payment.booking.creatorId, result.userId], 'BOOKING_CONFIRMED', {
      booking_id: payment.bookingId,
      payment_id: result.id,
      status: 'CONFIRMED'
    });
  }

  return {
    link_id: result.paymentLink || result.id,
    payment_id: result.id,
    booking_id: result.bookingId,
    booking_status: 'CONFIRMED',
    link_status: result.linkStatus,
    signature_verified: result.signatureVerified,
    status: result.status,
    used_at: result.usedAt,
    paid_at: result.paidAt
  };
}

async function getSharedBookingByToken({ reqUser, token }) {
  const tokenHash = sha256(String(token || '').trim());
  const payment = await prisma.payment.findFirst({
    where: {
      OR: [{ linkTokenHash: tokenHash }, { paymentLink: token }]
    },
    include: {
      booking: {
        include: {
          creator: { select: { id: true, name: true, phone: true, agencyName: true, role: true } },
          vehicleCategory: { select: { id: true, name: true, seatingCapacity: true } }
        }
      }
    }
  });
  if (!payment) {
    throw new AppError('Shared booking link not found', 404, null, 'PAYMENT_LINK_NOT_FOUND');
  }
  if (reqUser.role !== 'admin' && payment.userId !== reqUser.id && payment.booking?.creatorId !== reqUser.id) {
    throw new AppError('Only the selected authorized driver or creator may access this shared link', 403, null, 'FORBIDDEN');
  }

  const verified = await verifyBookingPaymentLink({ reqUser, linkId: payment.paymentLink || payment.id, token });
  return {
    ...verified,
    booking: payment.booking
      ? {
          id: payment.booking.id,
          booking_code: payment.booking.bookingCode,
          pickup_city: payment.booking.pickupCity,
          drop_city: payment.booking.dropCity,
          pickup_address: payment.booking.pickupAddress,
          drop_address: payment.booking.dropAddress,
          booking_date: payment.booking.pickupDate,
          booking_time: payment.booking.bookingTime,
          total_booking_amount: Number(payment.booking.bookingAmount || 0),
          pickup_commission: Number(payment.booking.pickupCommission || 0),
          status: payment.booking.status
        }
      : null
  };
}

async function deleteBookingShareLink({ reqUser, bookingId }) {
  const booking = await resolveBooking(bookingId);
  if (reqUser.role !== 'admin' && booking.creatorId !== reqUser.id) {
    throw new AppError('Only booking creator or admin can delete/invalidate share link', 403, null, 'FORBIDDEN');
  }
  const now = new Date();
  const res = await prisma.payment.updateMany({
    where: {
      bookingId: booking.id,
      purpose: 'BOOKING_PAYMENT',
      linkStatus: 'ACTIVE',
      status: 'pending'
    },
    data: {
      linkStatus: 'EXPIRED',
      expiredAt: now,
      status: 'cancelled',
      failureReason: 'Booking share link deleted by creator'
    }
  });
  return {
    booking_id: booking.id,
    invalidated_count: res.count,
    expired_at: now
  };
}

async function listDriverReceivedBookingLinks({ reqUser, query = {} }) {
  const page = Math.max(1, parseInt(query.page, 10) || 1);
  const limit = Math.min(100, Math.max(1, parseInt(query.limit, 10) || 20));
  const paginated = await paginatePrismaQuery({
    model: prisma.payment,
    where: {
      userId: reqUser.id,
      purpose: 'BOOKING_PAYMENT',
      paymentLink: { not: null }
    },
    include: {
      booking: {
        select: {
          id: true,
          bookingCode: true,
          pickupCity: true,
          dropCity: true,
          pickupDate: true,
          bookingAmount: true,
          pickupCommission: true,
          status: true
        }
      }
    },
    orderBy: [{ createdAt: 'desc' }],
    page,
    limit,
    cursor: query.cursor
  });

  const now = new Date();
  return {
    items: paginated.items.map((p) => {
      const isExpired = p.linkStatus === 'EXPIRED' || (p.linkStatus === 'ACTIVE' && p.expiresAt && new Date(p.expiresAt) <= now);
      return {
        link_id: p.paymentLink,
        payment_id: p.id,
        booking_id: p.bookingId,
        booking_code: p.booking?.bookingCode || null,
        route: p.booking ? `${p.booking.pickupCity || ''} -> ${p.booking.dropCity || ''}` : null,
        payable_amount: Number(p.amount),
        link_status: isExpired ? 'EXPIRED' : p.linkStatus,
        payment_status: p.status,
        expires_at: p.expiresAt || null,
        used_at: p.usedAt || null,
        created_at: p.createdAt
      };
    }),
    pagination: paginated.pagination
  };
}

module.exports = {
  listNegotiations,
  createNegotiation,
  respondToNegotiation,
  getAgreement,
  upsertOrAcceptAgreement,
  rejectAgreement,
  listSavedBookings,
  saveBooking,
  unsaveBooking,
  rateBooking,
  listUserRatings,
  createBookingPaymentLink,
  getBookingPaymentLink,
  verifyBookingPaymentLink,
  expireBookingPaymentLink,
  createOrderForBookingPaymentLink,
  payBookingPaymentLink,
  getSharedBookingByToken,
  deleteBookingShareLink,
  listDriverReceivedBookingLinks
};
