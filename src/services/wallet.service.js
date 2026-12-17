const crypto = require('crypto');
const dayjs = require('dayjs');
const utc = require('dayjs/plugin/utc');
const timezone = require('dayjs/plugin/timezone');
const prisma = require('../config/database');
const AppError = require('../utils/AppError');
const { paginatePrismaQuery } = require('../utils/pagination');
const settingsService = require('./settings.service');
const { parseBookingDateInput } = require('../validators/booking.validator');
const { normalizeTxTypeFilter } = require('../validators/wallet.validator');

dayjs.extend(utc);
dayjs.extend(timezone);

function getDisplayTimezone() {
  return settingsService.getCachedSetting('timezone', 'Asia/Kolkata');
}

function generateTransactionId() {
  const tz = getDisplayTimezone();
  const datePart = dayjs().tz(tz).format('YYYYMMDD');
  const randomPart = crypto.randomBytes(3).toString('hex').toUpperCase();
  return `TXN-${datePart}-${randomPart}`;
}

function resolveOwnerFromReqUser(reqUser) {
  if (!reqUser || !reqUser.id) {
    throw new AppError('Authenticated user is required', 401);
  }
  if (reqUser.tokenType === 'admin') {
    return { adminUserId: reqUser.id };
  }
  return { userId: reqUser.id };
}

function formatTransaction(tx) {
  if (!tx) return null;
  const tz = getDisplayTimezone();
  const zoned = dayjs(tx.createdAt).tz(tz);

  return {
    id: tx.id,
    transaction_id: tx.transactionId || tx.id,
    wallet_id: tx.walletId,
    user_id: tx.userId || tx.adminUserId || null,
    booking_id: tx.bookingId || null,
    booking_code: tx.booking?.bookingCode || null,
    type: String(tx.type).toUpperCase(),
    category: tx.category,
    amount: Number(tx.amount),
    balance_before: Number(tx.balanceBefore ?? 0),
    balance_after: Number(tx.balanceAfter ?? 0),
    counterparty_name: tx.counterpartyName,
    counterparty_id: tx.counterpartyId || null,
    payment_method: tx.paymentMethod || null,
    gateway_reference_id: tx.gatewayReferenceId || null,
    status: tx.status,
    description: tx.description || null,
    date: zoned.format('YYYY-MM-DD'),
    time: zoned.format('HH:mm:ss'),
    created_at: tx.createdAt.toISOString(),
    ...(tx.booking
      ? {
          booking: {
            id: tx.booking.id,
            booking_code: tx.booking.bookingCode,
            trip_type: tx.booking.tripType,
            pickup_city: tx.booking.pickupCity,
            drop_city: tx.booking.dropCity,
            status: tx.booking.status,
            total_booking_amount:
              tx.booking.bookingAmount !== null ? Number(tx.booking.bookingAmount) : null,
            refunded_amount: Number(tx.booking.refundedAmount || 0),
            refund_status: tx.booking.refundStatus || null
          }
        }
      : {})
  };
}

async function getOrCreateWallet(owner, db = prisma) {
  const where = owner.adminUserId
    ? { adminUserId: owner.adminUserId }
    : { userId: owner.userId };

  const existing = await db.wallet.findUnique({ where });
  if (existing) return existing;

  try {
    return await db.wallet.create({
      data: {
        ...where,
        balance: 0,
        currency: 'INR',
        status: 'ACTIVE'
      }
    });
  } catch (err) {
    if (err.code === 'P2002') {
      const retry = await db.wallet.findUnique({ where });
      if (retry) return retry;
    }
    throw err;
  }
}

async function lockWalletForUpdate(tx, walletId) {
  const rows = await tx.$queryRaw`
    SELECT id, balance, currency, status
    FROM wallets
    WHERE id = ${walletId}
    FOR UPDATE
  `;
  const locked = rows[0];
  if (!locked) {
    throw new AppError('Wallet not found', 404);
  }
  if (locked.status === 'FROZEN') {
    throw new AppError('Wallet is currently frozen. Please contact support.', 403);
  }
  return locked;
}

async function resolveBookingOptional(db, bookingIdOrCode) {
  if (!bookingIdOrCode) return null;
  const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
    bookingIdOrCode
  );
  const booking = await db.booking.findFirst({
    where: isUuid
      ? { id: bookingIdOrCode }
      : { bookingCode: { equals: bookingIdOrCode, mode: 'insensitive' } }
  });
  if (!booking) {
    throw new AppError(`Booking not found for identifier: ${bookingIdOrCode}`, 404);
  }
  return booking;
}

async function getWalletSummary(owner) {
  if (owner.userId) {
    const userExists = await prisma.user.findUnique({
      where: { id: owner.userId },
      select: { id: true }
    });
    if (!userExists) {
      throw new AppError('User not found', 404);
    }
  }

  const wallet = await getOrCreateWallet(owner);
  const userRow = owner.userId
    ? await prisma.user.findUnique({
        where: { id: owner.userId },
        select: { pendingPenaltyAmount: true, monthlyCancelCount: true, accountStatus: true }
      })
    : null;

  const [creditAgg, debitAgg, refundAgg] = await Promise.all([
    prisma.walletTransaction.aggregate({
      where: {
        walletId: wallet.id,
        status: 'SUCCESS',
        type: { in: ['CREDIT', 'credit'] }
      },
      _sum: { amount: true }
    }),
    prisma.walletTransaction.aggregate({
      where: {
        walletId: wallet.id,
        status: 'SUCCESS',
        type: { in: ['DEBIT', 'debit'] }
      },
      _sum: { amount: true }
    }),
    prisma.walletTransaction.aggregate({
      where: {
        walletId: wallet.id,
        status: 'SUCCESS',
        category: 'BOOKING_REFUND'
      },
      _sum: { amount: true }
    })
  ]);

  return {
    wallet_id: wallet.id,
    user_id: wallet.userId || wallet.adminUserId,
    balance: Number(wallet.balance),
    currency: wallet.currency,
    status: wallet.status,
    total_credited: Number(creditAgg._sum.amount || 0),
    total_debited: Number(debitAgg._sum.amount || 0),
    total_refunded: Number(refundAgg._sum.amount || 0),
    pending_penalty_amount: Number(userRow?.pendingPenaltyAmount || 0),
    monthly_cancel_count: Number(userRow?.monthlyCancelCount || 0),
    account_status: userRow?.accountStatus || null,
    created_at: wallet.createdAt.toISOString(),
    updated_at: wallet.updatedAt.toISOString()
  };
}

async function payPendingPenalty({ owner }) {
  if (!owner?.userId) {
    throw new AppError('User account required to settle pending penalty', 400);
  }
  return prisma.$transaction(async (tx) => {
    const uRows = await tx.$queryRaw`
      SELECT id, "pendingPenaltyAmount"
      FROM users
      WHERE id = ${owner.userId}
      FOR UPDATE
    `;
    const user = uRows[0];
    if (!user) throw new AppError('User not found', 404);
    const pending = Number(user.pendingPenaltyAmount || 0);
    if (pending <= 0) {
      return { settled: false, paid_amount: 0, remaining_pending_penalty: 0 };
    }

    const wallet = await getOrCreateWallet(owner, tx);
    const locked = await lockWalletForUpdate(tx, wallet.id);
    const balBefore = Number(locked.balance || 0);
    if (balBefore < pending) {
      throw new AppError(
        `Insufficient wallet balance to clear penalty (Required: INR ${pending.toFixed(2)}, Available: INR ${balBefore.toFixed(2)})`,
        400,
        { pending_penalty_amount: pending, wallet_balance: balBefore },
        'INSUFFICIENT_BALANCE'
      );
    }
    const balAfter = Number((balBefore - pending).toFixed(2));
    await tx.wallet.update({ where: { id: wallet.id }, data: { balance: balAfter } });
    await tx.user.update({ where: { id: owner.userId }, data: { pendingPenaltyAmount: 0 } });

    await tx.walletTransaction.create({
      data: {
        transactionId: `TXN-${Date.now()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`,
        walletId: wallet.id,
        userId: owner.userId,
        type: 'DEBIT',
        category: 'ADJUSTMENT',
        amount: pending,
        balanceBefore: balBefore,
        balanceAfter: balAfter,
        counterpartyName: 'Cancellation Penalty Settlement',
        paymentMethod: 'WALLET',
        idempotencyKey: `clear_penalty_${owner.userId}_${Date.now()}`,
        status: 'SUCCESS',
        description: 'Pending cancellation penalty settled via wallet'
      }
    });

    await tx.financialAuditLog.create({
      data: {
        userId: owner.userId,
        action: 'PENDING_PENALTY_SETTLED',
        amount: pending,
        currency: 'INR',
        balanceBefore: balBefore,
        balanceAfter: balAfter,
        idempotencyKey: `audit_clear_penalty_${owner.userId}_${Date.now()}`
      }
    });

    return {
      settled: true,
      paid_amount: pending,
      remaining_pending_penalty: 0,
      wallet_balance: balAfter
    };
  });
}

async function addMoney({ owner, body }) {
  return prisma.$transaction(async (tx) => {
    if (body.gateway_reference_id) {
      const existingByRef = await tx.walletTransaction.findUnique({
        where: { gatewayReferenceId: body.gateway_reference_id }
      });
      if (existingByRef) {
        throw new AppError(
          `Duplicate transaction: gateway_reference_id ${body.gateway_reference_id} already processed`,
          409,
          { existing_transaction: formatTransaction(existingByRef) }
        );
      }
    }

    const wallet = await getOrCreateWallet(owner, tx);
    const locked = await lockWalletForUpdate(tx, wallet.id);

    const amount = Number(body.amount);
    const balanceBefore = Number(locked.balance);
    const balanceAfter = Number((balanceBefore + amount).toFixed(2));

    await tx.wallet.update({
      where: { id: wallet.id },
      data: { balance: balanceAfter }
    });

    const counterpartyName =
      body.counterparty_name || body.sender_name || `${body.payment_method} Top-up`;

    const createdTx = await tx.walletTransaction.create({
      data: {
        transactionId: generateTransactionId(),
        walletId: wallet.id,
        userId: owner.userId || null,
        adminUserId: owner.adminUserId || null,
        type: 'CREDIT',
        category: 'ADD_MONEY',
        amount,
        balanceBefore,
        balanceAfter,
        counterpartyName,
        paymentMethod: body.payment_method,
        gatewayReferenceId: body.gateway_reference_id || null,
        status: 'SUCCESS',
        description: body.description || `Added money via ${body.payment_method}`
      }
    });

    return {
      wallet: {
        wallet_id: wallet.id,
        balance: balanceAfter,
        currency: wallet.currency,
        status: wallet.status
      },
      transaction: formatTransaction(createdTx)
    };
  });
}

async function debitWallet({ owner, body }) {
  return prisma.$transaction(async (tx) => {
    if (body.gateway_reference_id) {
      const existingByRef = await tx.walletTransaction.findUnique({
        where: { gatewayReferenceId: body.gateway_reference_id }
      });
      if (existingByRef) {
        throw new AppError(
          `Duplicate transaction: gateway_reference_id ${body.gateway_reference_id} already processed`,
          409,
          { existing_transaction: formatTransaction(existingByRef) }
        );
      }
    }

    const booking = await resolveBookingOptional(tx, body.booking_id);
    const wallet = await getOrCreateWallet(owner, tx);
    const locked = await lockWalletForUpdate(tx, wallet.id);

    const amount = Number(body.amount);
    const balanceBefore = Number(locked.balance);
    if (balanceBefore < amount) {
      throw new AppError('Insufficient wallet balance', 400, {
        available_balance: balanceBefore,
        requested_amount: amount
      });
    }

    const balanceAfter = Number((balanceBefore - amount).toFixed(2));

    await tx.wallet.update({
      where: { id: wallet.id },
      data: { balance: balanceAfter }
    });

    const createdTx = await tx.walletTransaction.create({
      data: {
        transactionId: generateTransactionId(),
        walletId: wallet.id,
        userId: owner.userId || null,
        adminUserId: owner.adminUserId || null,
        bookingId: booking ? booking.id : null,
        type: 'DEBIT',
        category: body.category || 'BOOKING_PAYMENT',
        amount,
        balanceBefore,
        balanceAfter,
        counterpartyName: body.counterparty_name,
        counterpartyId: body.counterparty_id || null,
        paymentMethod: body.payment_method || 'WALLET',
        gatewayReferenceId: body.gateway_reference_id || null,
        status: 'SUCCESS',
        description: body.description || null
      },
      include: {
        booking: {
          select: {
            id: true,
            bookingCode: true,
            tripType: true,
            pickupCity: true,
            dropCity: true,
            status: true,
            bookingAmount: true,
            refundedAmount: true,
            refundStatus: true
          }
        }
      }
    });

    return {
      wallet: {
        wallet_id: wallet.id,
        balance: balanceAfter,
        currency: wallet.currency,
        status: wallet.status
      },
      transaction: formatTransaction(createdTx)
    };
  });
}

async function refundBookingToWallet({ owner, body }) {
  return prisma.$transaction(async (tx) => {
    if (body.gateway_reference_id) {
      const existingByRef = await tx.walletTransaction.findUnique({
        where: { gatewayReferenceId: body.gateway_reference_id }
      });
      if (existingByRef) {
        throw new AppError(
          `Duplicate refund: gateway_reference_id ${body.gateway_reference_id} already processed`,
          409,
          { existing_transaction: formatTransaction(existingByRef) }
        );
      }
    }

    if (body.idempotency_key) {
      const existingByKey = await tx.walletTransaction.findUnique({
        where: { idempotencyKey: body.idempotency_key }
      });
      if (existingByKey) {
        throw new AppError(
          `Duplicate refund: idempotency_key ${body.idempotency_key} already processed`,
          409,
          { existing_transaction: formatTransaction(existingByKey) }
        );
      }
    }

    const booking = await resolveBookingOptional(tx, body.booking_id);

    // Lock booking row to prevent concurrent duplicate refunds
    const lockedBookings = await tx.$queryRaw`
      SELECT id, "bookingAmount", "refundedAmount", status, "cabPartnerName", "customerName"
      FROM bookings
      WHERE id = ${booking.id}
      FOR UPDATE
    `;
    const lockedBooking = lockedBookings[0];

    if (lockedBooking.bookingAmount === null || lockedBooking.bookingAmount === undefined) {
      throw new AppError('Booking has no payable booking amount to refund', 400);
    }

    const refundAgg = await tx.walletTransaction.aggregate({
      where: {
        bookingId: booking.id,
        category: 'BOOKING_REFUND',
        status: 'SUCCESS'
      },
      _sum: { amount: true }
    });

    const maxRefundable = Number(lockedBooking.bookingAmount);
    const alreadyRefunded = Math.max(
      Number(lockedBooking.refundedAmount || 0),
      Number(refundAgg._sum.amount || 0)
    );
    const refundAmount = Number(body.amount);

    if (alreadyRefunded >= maxRefundable) {
      throw new AppError('Booking has already been fully refunded', 409, {
        booking_id: booking.id,
        total_booking_amount: maxRefundable,
        refunded_amount: alreadyRefunded
      });
    }

    const nextRefundedTotal = Number((alreadyRefunded + refundAmount).toFixed(2));
    if (nextRefundedTotal > maxRefundable) {
      throw new AppError(
        'Refund amount exceeds remaining refundable booking amount',
        400,
        {
          total_booking_amount: maxRefundable,
          already_refunded: alreadyRefunded,
          remaining_refundable: Number((maxRefundable - alreadyRefunded).toFixed(2)),
          requested_amount: refundAmount
        }
      );
    }

    const wallet = await getOrCreateWallet(owner, tx);
    const lockedWallet = await lockWalletForUpdate(tx, wallet.id);

    const balanceBefore = Number(lockedWallet.balance);
    const balanceAfter = Number((balanceBefore + refundAmount).toFixed(2));

    await tx.wallet.update({
      where: { id: wallet.id },
      data: { balance: balanceAfter }
    });

    const newRefundStatus = nextRefundedTotal >= maxRefundable ? 'FULL' : 'PARTIAL';
    const shouldCancelBooking =
      newRefundStatus === 'FULL' &&
      body.cancel_booking !== false &&
      !['CANCELLED', 'cancelled', 'COMPLETED', 'completed'].includes(lockedBooking.status);

    const updatedBooking = await tx.booking.update({
      where: { id: booking.id },
      data: {
        refundedAmount: nextRefundedTotal,
        refundStatus: newRefundStatus,
        ...(shouldCancelBooking
          ? {
              status: 'CANCELLED',
              cancellationReason: body.reason || body.description || 'Full refund processed'
            }
          : {})
      }
    });

    const counterpartyName =
      body.counterparty_name ||
      lockedBooking.cabPartnerName ||
      lockedBooking.customerName ||
      'Booking Refund';

    const createdTx = await tx.walletTransaction.create({
      data: {
        transactionId: generateTransactionId(),
        walletId: wallet.id,
        userId: owner.userId || null,
        adminUserId: owner.adminUserId || null,
        bookingId: booking.id,
        type: 'CREDIT',
        category: 'BOOKING_REFUND',
        amount: refundAmount,
        balanceBefore,
        balanceAfter,
        counterpartyName,
        paymentMethod: 'SYSTEM_REFUND',
        gatewayReferenceId: body.gateway_reference_id || null,
        idempotencyKey: body.idempotency_key || null,
        status: 'SUCCESS',
        description: body.reason || body.description || `Refund for booking ${booking.bookingCode || booking.id}`
      },
      include: {
        booking: {
          select: {
            id: true,
            bookingCode: true,
            tripType: true,
            pickupCity: true,
            dropCity: true,
            status: true,
            bookingAmount: true,
            refundedAmount: true,
            refundStatus: true
          }
        }
      }
    });

    return {
      wallet: {
        wallet_id: wallet.id,
        balance: balanceAfter,
        currency: wallet.currency,
        status: wallet.status
      },
      booking: {
        id: updatedBooking.id,
        booking_code: updatedBooking.bookingCode,
        status: updatedBooking.status,
        total_booking_amount: Number(updatedBooking.bookingAmount),
        refunded_amount: Number(updatedBooking.refundedAmount),
        refund_status: updatedBooking.refundStatus
      },
      transaction: formatTransaction(createdTx)
    };
  });
}

async function listTransactions({ owner, reqRole, query }) {
  const { page, limit, cursor, type, category, booking_id, from_date, to_date, search } = query;
  const where = {};

  if (reqRole !== 'admin') {
    const wallet = await getOrCreateWallet(owner);
    where.walletId = wallet.id;
  }

  if (type) {
    where.type = { in: normalizeTxTypeFilter(type) };
  }

  if (category) {
    where.category = category;
  }

  if (booking_id) {
    const resolvedBooking = await resolveBookingOptional(prisma, booking_id);
    where.bookingId = resolvedBooking.id;
  }

  if (from_date || to_date) {
    const tz = getDisplayTimezone();
    where.createdAt = {};
    if (from_date) {
      const parsedFrom = parseBookingDateInput(from_date, 'from_date');
      where.createdAt.gte = dayjs(parsedFrom).tz(tz).startOf('day').toDate();
    }
    if (to_date) {
      const parsedTo = parseBookingDateInput(to_date, 'to_date');
      where.createdAt.lte = dayjs(parsedTo).tz(tz).endOf('day').toDate();
    }
  }

  if (search) {
    where.OR = [
      { transactionId: { contains: search, mode: 'insensitive' } },
      { counterpartyName: { contains: search, mode: 'insensitive' } },
      { description: { contains: search, mode: 'insensitive' } },
      { gatewayReferenceId: { contains: search, mode: 'insensitive' } }
    ];
  }

  const result = await paginatePrismaQuery({
    model: prisma.walletTransaction,
    where,
    include: {
      booking: {
        select: {
          id: true,
          bookingCode: true,
          tripType: true,
          pickupCity: true,
          dropCity: true,
          status: true,
          bookingAmount: true,
          refundedAmount: true,
          refundStatus: true
        }
      }
    },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    page,
    limit,
    cursor
  });

  return {
    items: result.items.map(formatTransaction),
    pagination: result.pagination
  };
}

async function getTransactionById({ owner, reqRole, transactionId }) {
  const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
    transactionId
  );

  const tx = await prisma.walletTransaction.findFirst({
    where: isUuid
      ? { id: transactionId }
      : { transactionId: { equals: transactionId, mode: 'insensitive' } },
    include: {
      booking: {
        select: {
          id: true,
          bookingCode: true,
          tripType: true,
          pickupState: true,
          pickupCity: true,
          dropState: true,
          dropCity: true,
          status: true,
          bookingAmount: true,
          refundedAmount: true,
          refundStatus: true
        }
      }
    }
  });

  if (!tx) {
    throw new AppError(`Transaction not found for identifier: ${transactionId}`, 404);
  }

  if (reqRole !== 'admin') {
    const wallet = await getOrCreateWallet(owner);
    if (tx.walletId !== wallet.id) {
      throw new AppError('Access denied to this transaction', 403);
    }
  }

  return formatTransaction(tx);
}

module.exports = {
  resolveOwnerFromReqUser,
  formatTransaction,
  getOrCreateWallet,
  getWalletSummary,
  addMoney,
  debitWallet,
  refundBookingToWallet,
  payPendingPenalty,
  listTransactions,
  getTransactionById
};
