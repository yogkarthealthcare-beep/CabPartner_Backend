const prisma = require('../config/database');
const AppError = require('../utils/AppError');
const { paginatePrismaQuery } = require('../utils/pagination');
const notificationService = require('./notification.service');

async function resolveBooking(bookingIdOrCode) {
  const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(bookingIdOrCode);
  const booking = await prisma.booking.findFirst({
    where: isUuid ? { id: bookingIdOrCode } : { bookingCode: { equals: bookingIdOrCode, mode: 'insensitive' } },
  });
  if (!booking) {
    throw new AppError(`Booking not found for identifier: ${bookingIdOrCode}`, 404, null, 'BOOKING_NOT_FOUND');
  }
  return booking;
}

function formatDispute(d) {
  return {
    id: d.id,
    booking_id: d.bookingId,
    raised_by_id: d.raisedById,
    raised_by_role: d.raisedByRole,
    against_user_id: d.againstUserId || null,
    reason: d.reason,
    description: d.description || null,
    evidence_urls: Array.isArray(d.evidenceUrls) ? d.evidenceUrls : [],
    status: d.status,
    resolution: d.resolution || null,
    refund_amount: d.refundAmount !== null && d.refundAmount !== undefined ? Number(d.refundAmount) : null,
    resolved_by_id: d.resolvedById || null,
    resolved_at: d.resolvedAt || null,
    created_at: d.createdAt,
    updated_at: d.updatedAt,
  };
}

async function raiseDispute({ reqUser, bookingId, body }) {
  const booking = await resolveBooking(bookingId);
  const isCreator = booking.creatorId === reqUser.id;
  const isDriver = booking.assignedDriverId === reqUser.id;
  if (reqUser.role !== 'admin' && !isCreator && !isDriver) {
    throw new AppError('Only booking creator, assigned driver, or admin can raise a dispute', 403, null, 'FORBIDDEN');
  }
  if (!body.reason || String(body.reason).trim().length < 3) {
    throw new AppError('Dispute reason (min 3 characters) is required', 400, null, 'VALIDATION_ERROR');
  }

  const againstUserId = isCreator ? booking.assignedDriverId : booking.creatorId;

  const dispute = await prisma.$transaction(async (tx) => {
    const row = await tx.dispute.create({
      data: {
        bookingId: booking.id,
        raisedById: reqUser.id,
        raisedByRole: reqUser.role,
        againstUserId: againstUserId || null,
        reason: String(body.reason).trim(),
        description: body.description ? String(body.description).trim() : null,
        evidenceUrls: Array.isArray(body.evidence_urls) ? body.evidence_urls : [],
        status: 'OPEN',
      },
    });

    await tx.booking.update({
      where: { id: booking.id },
      data: { status: 'DISPUTED' },
    });

    await tx.bookingStatusHistory.create({
      data: {
        bookingId: booking.id,
        fromStatus: booking.status,
        toStatus: 'DISPUTED',
        changedBy: reqUser.id,
        role: reqUser.role,
        reason: 'DISPUTE_RAISED',
        remarks: String(body.reason).trim(),
      },
    });

    if (againstUserId) {
      await notificationService.createAndDispatchNotification({
        userId: againstUserId,
        type: 'DISPUTE_RAISED',
        title: `Dispute Raised (${booking.bookingCode || booking.id})`,
        body: String(body.reason).trim(),
        referenceId: booking.id,
        data: { booking_id: booking.id, dispute_id: row.id },
        tx,
      });
    }

    return row;
  });

  return formatDispute(dispute);
}

async function listBookingDisputes({ reqUser, bookingId }) {
  const booking = await resolveBooking(bookingId);
  if (reqUser.role !== 'admin' && booking.creatorId !== reqUser.id && booking.assignedDriverId !== reqUser.id) {
    throw new AppError('Not authorized to view disputes for this booking', 403, null, 'FORBIDDEN');
  }

  const rows = await prisma.dispute.findMany({
    where: { bookingId: booking.id },
    orderBy: { createdAt: 'desc' },
  });

  return {
    booking_id: booking.id,
    booking_code: booking.bookingCode,
    items: rows.map(formatDispute),
  };
}

async function listMyDisputes({ reqUser, query }) {
  const page = Math.max(1, parseInt(query.page, 10) || 1);
  const limit = Math.min(100, Math.max(1, parseInt(query.limit, 10) || 20));
  const where = {
    OR: [{ raisedById: reqUser.id }, { againstUserId: reqUser.id }],
    ...(query.status ? { status: String(query.status).toUpperCase() } : {}),
  };

  const paginated = await paginatePrismaQuery({
    model: prisma.dispute,
    where,
    orderBy: [{ createdAt: 'desc' }],
    page,
    limit,
    cursor: query.cursor,
  });

  return {
    items: paginated.items.map(formatDispute),
    pagination: paginated.pagination,
  };
}

module.exports = {
  formatDispute,
  raiseDispute,
  listBookingDisputes,
  listMyDisputes,
};
