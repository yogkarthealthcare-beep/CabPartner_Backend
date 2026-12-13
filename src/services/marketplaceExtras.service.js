const prisma = require('../config/database');
const AppError = require('../utils/AppError');
const { paginatePrismaQuery } = require('../utils/pagination');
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
    items: rows.map((r) => ({
      id: r.id,
      booking_id: r.bookingId,
      driver_id: r.driverId,
      driver_name: r.driver?.name || null,
      revised_amount: Number(r.revisedAmount),
      revised_commission: Number(r.revisedCommission),
      notes: r.notes || null,
      created_at: r.createdAt
    }))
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

  const driverId = resolveTargetDriverId(booking, reqUser, body.driver_id);

  const created = await prisma.$transaction(async (tx) => {
    const row = await tx.negotiation.create({
      data: {
        bookingId: booking.id,
        driverId,
        revisedAmount: body.revised_amount,
        revisedCommission: body.revised_commission,
        notes: body.notes || null
      }
    });

    const recipientId = reqUser.id === driverId ? booking.creatorId : driverId;
    if (recipientId) {
      await notificationService.createAndDispatchNotification({
        userId: recipientId,
        type: 'NEGOTIATION_OFFER',
        title: `New Offer (${booking.bookingCode || booking.id})`,
        body: `Revised fare INR ${body.revised_amount}, commission INR ${body.revised_commission}.`,
        referenceId: booking.id,
        data: { booking_id: booking.id, negotiation_id: row.id },
        tx
      });
    }

    return row;
  });

  return {
    id: created.id,
    booking_id: created.bookingId,
    driver_id: created.driverId,
    revised_amount: Number(created.revisedAmount),
    revised_commission: Number(created.revisedCommission),
    notes: created.notes || null,
    created_at: created.createdAt
  };
}

// Mutual Agreements
async function getAgreement({ reqUser, bookingId, driverId }) {
  const booking = await resolveBooking(bookingId);
  assertBookingParticipant(booking, reqUser);
  const resolvedDriverId = resolveTargetDriverId(booking, reqUser, driverId);

  const row = await prisma.agreement.findFirst({
    where: { bookingId: booking.id, driverId: resolvedDriverId },
    orderBy: { createdAt: 'desc' }
  });

  if (!row) {
    return {
      booking_id: booking.id,
      driver_id: resolvedDriverId,
      agreement: null
    };
  }

  return {
    booking_id: booking.id,
    driver_id: resolvedDriverId,
    agreement: {
      id: row.id,
      booking_id: row.bookingId,
      driver_id: row.driverId,
      amount: Number(row.amount),
      commission: Number(row.commission),
      creator_accepted: row.creatorAccepted,
      driver_accepted: row.driverAccepted,
      mutually_agreed: row.mutuallyAgreed,
      created_at: row.createdAt,
      updated_at: row.updatedAt
    }
  };
}

async function upsertOrAcceptAgreement({ reqUser, bookingId, body }) {
  const booking = await resolveBooking(bookingId);
  assertBookingParticipant(booking, reqUser);
  const driverId = resolveTargetDriverId(booking, reqUser, body.driver_id);

  const isDriverCaller = reqUser.id === driverId;
  const isCreatorOrAdmin = reqUser.role === 'admin' || booking.creatorId === reqUser.id;

  const result = await prisma.$transaction(async (tx) => {
    const existing = await tx.agreement.findFirst({
      where: { bookingId: booking.id, driverId },
      orderBy: { createdAt: 'desc' }
    });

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

    const creatorAccepted = (existing?.creatorAccepted ?? false) || (isCreatorOrAdmin && body.accept !== false);
    const driverAccepted = (existing?.driverAccepted ?? false) || (isDriverCaller && body.accept !== false);
    const mutuallyAgreed = Boolean(creatorAccepted && driverAccepted);

    const saved = existing
      ? await tx.agreement.update({
          where: { id: existing.id },
          data: {
            amount: resolvedAmount,
            commission: resolvedCommission,
            creatorAccepted,
            driverAccepted,
            mutuallyAgreed
          }
        })
      : await tx.agreement.create({
          data: {
            bookingId: booking.id,
            driverId,
            amount: resolvedAmount,
            commission: resolvedCommission,
            creatorAccepted,
            driverAccepted,
            mutuallyAgreed
          }
        });

    if (mutuallyAgreed) {
      await tx.booking.update({
        where: { id: booking.id },
        data: {
          bookingAmount: resolvedAmount,
          pickupCommission: resolvedCommission,
          assignedDriverId: booking.assignedDriverId || driverId
        }
      });
    }

    const recipientId = isDriverCaller ? booking.creatorId : driverId;
    if (recipientId) {
      await notificationService.createAndDispatchNotification({
        userId: recipientId,
        type: mutuallyAgreed ? 'AGREEMENT_CONFIRMED' : 'AGREEMENT_PROPOSED',
        title: mutuallyAgreed
          ? `Mutual Agreement Confirmed (${booking.bookingCode || booking.id})`
          : `Agreement Updated (${booking.bookingCode || booking.id})`,
        body: `Agreed fare INR ${resolvedAmount}, commission INR ${resolvedCommission}.`,
        referenceId: booking.id,
        data: { booking_id: booking.id, agreement_id: saved.id, mutually_agreed: mutuallyAgreed },
        tx
      });
    }

    return saved;
  });

  return {
    id: result.id,
    booking_id: result.bookingId,
    driver_id: result.driverId,
    amount: Number(result.amount),
    commission: Number(result.commission),
    creator_accepted: result.creatorAccepted,
    driver_accepted: result.driverAccepted,
    mutually_agreed: result.mutuallyAgreed,
    created_at: result.createdAt,
    updated_at: result.updatedAt
  };
}

// Saved / Bookmarked Bookings
async function listSavedBookings({ reqUser, query }) {
  const paginated = await paginatePrismaQuery({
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
  });

  const { formatBooking } = require('./booking.service');
  return {
    items: paginated.items.filter((s) => s.booking).map((s) => formatBooking(s.booking)),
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

module.exports = {
  listNegotiations,
  createNegotiation,
  getAgreement,
  upsertOrAcceptAgreement,
  listSavedBookings,
  saveBooking,
  unsaveBooking,
  rateBooking,
  listUserRatings
};
