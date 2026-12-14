const crypto = require('crypto');
const prisma = require('../config/database');
const AppError = require('../utils/AppError');
const asyncHandler = require('../middlewares/asyncHandler');
const { sendSuccess } = require('../utils/response');
const { paginatePrismaQuery } = require('../utils/pagination');
const notificationService = require('../services/notification.service');
const settingsService = require('../services/settings.service');
const { toPublicUrl } = require('../config/uploads');

const listDrivers = asyncHandler(async (req, res) => {
  const page = Math.max(1, parseInt(req.query.page, 10) || 1);
  const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 20));
  const where = { role: 'driver', isDeleted: false };
  if (req.query.account_status) where.accountStatus = String(req.query.account_status).toUpperCase();
  if (req.query.verification_status) where.verificationStatus = String(req.query.verification_status);
  if (req.query.search) {
    const s = String(req.query.search).trim();
    where.OR = [
      { name: { contains: s, mode: 'insensitive' } },
      { phone: { contains: s, mode: 'insensitive' } },
      { city: { contains: s, mode: 'insensitive' } }
    ];
  }

  const paginated = await paginatePrismaQuery({
    model: prisma.user,
    where,
    include: {
      driverKycDetails: true,
      vehicles: { select: { id: true, vehicleNumber: true, isVerified: true, rcStatus: true } }
    },
    orderBy: [{ createdAt: 'desc' }],
    page,
    limit,
    cursor: req.query.cursor
  });

  return sendSuccess(res, {
    message: 'Drivers fetched successfully',
    data: {
      items: paginated.items.map((u) => ({
        id: u.id,
        name: u.name,
        country_code: u.countryCode,
        phone: u.phone,
        city: u.city,
        state: u.state,
        account_status: u.accountStatus,
        verification_status: u.verificationStatus,
        is_available: u.isAvailable,
        vehicles: u.vehicles,
        created_at: u.createdAt
      })),
      pagination: paginated.pagination
    }
  });
});

const updateDriverStatus = asyncHandler(async (req, res) => {
  const { driverId } = req.params;
  const accountStatus = String(req.body.account_status || '').trim().toUpperCase();
  const reason = req.body.reason ? String(req.body.reason).trim() : null;

  if (!['APPROVED', 'REJECTED', 'SUSPENDED', 'PENDING_REVIEW', 'INACTIVE'].includes(accountStatus)) {
    throw new AppError(
      'account_status must be APPROVED, REJECTED, SUSPENDED, PENDING_REVIEW, or INACTIVE',
      400,
      null,
      'INVALID_STATUS'
    );
  }

  const driver = await prisma.user.findUnique({ where: { id: driverId } });
  if (!driver || driver.role !== 'driver' || driver.isDeleted) {
    throw new AppError('Driver not found', 404, null, 'DRIVER_NOT_FOUND');
  }

  const verificationStatus =
    accountStatus === 'APPROVED'
      ? 'approved'
      : accountStatus === 'REJECTED'
        ? 'rejected'
        : driver.verificationStatus;

  const updated = await prisma.user.update({
    where: { id: driverId },
    data: {
      accountStatus,
      verificationStatus,
      rejectionReason: accountStatus === 'REJECTED' ? reason : null,
      suspendedReason: accountStatus === 'SUSPENDED' ? reason : null,
      reviewedBy: req.user.id,
      reviewedAt: new Date()
    }
  });

  await notificationService.createAndDispatchNotification({
    userId: updated.id,
    type: accountStatus === 'APPROVED' ? 'DRIVER_APPROVED' : 'DRIVER_STATUS_UPDATED',
    title:
      accountStatus === 'APPROVED'
        ? 'Driver Account Approved'
        : `Account Status: ${accountStatus}`,
    body:
      accountStatus === 'APPROVED'
        ? 'Your Cab Partner driver account is approved. You can now go online and accept bookings.'
        : reason || `Your account status was updated to ${accountStatus}.`,
    referenceId: updated.id
  });

  return sendSuccess(res, {
    message: 'Driver status updated successfully',
    data: {
      driver_id: updated.id,
      account_status: updated.accountStatus,
      verification_status: updated.verificationStatus,
      reviewed_at: updated.reviewedAt
    }
  });
});

const listWithdrawals = asyncHandler(async (req, res) => {
  const page = Math.max(1, parseInt(req.query.page, 10) || 1);
  const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 20));
  const where = {};
  if (req.query.status) where.status = String(req.query.status).toLowerCase();

  const paginated = await paginatePrismaQuery({
    model: prisma.payout,
    where,
    include: { user: { select: { id: true, name: true, phone: true, role: true } } },
    orderBy: [{ createdAt: 'desc' }],
    page,
    limit,
    cursor: req.query.cursor
  });

  return sendSuccess(res, {
    message: 'Withdrawals fetched successfully',
    data: {
      items: paginated.items.map((p) => ({
        payout_id: p.id,
        user: p.user,
        amount: Number(p.amount),
        bank_details: p.bankDetails,
        status: p.status,
        transaction_ref: p.transactionRef,
        admin_note: p.adminNote,
        processed_at: p.processedAt,
        created_at: p.createdAt
      })),
      pagination: paginated.pagination
    }
  });
});

const reviewWithdrawal = asyncHandler(async (req, res) => {
  const { payoutId } = req.params;
  const nextStatus = String(req.body.status || '').trim().toLowerCase();
  const note = req.body.note ? String(req.body.note).trim() : null;

  if (!['approved', 'rejected', 'processed'].includes(nextStatus)) {
    throw new AppError('status must be approved, rejected, or processed', 400, null, 'INVALID_STATUS');
  }

  const updated = await prisma.$transaction(async (tx) => {
    const payout = await tx.payout.findUnique({ where: { id: payoutId } });
    if (!payout) {
      throw new AppError('Withdrawal request not found', 404, null, 'PAYOUT_NOT_FOUND');
    }
    if (['rejected', 'processed'].includes(payout.status)) {
      throw new AppError(`Withdrawal is already ${payout.status}`, 409, null, 'INVALID_PAYOUT_STATE');
    }

    const row = await tx.payout.update({
      where: { id: payout.id },
      data: {
        status: nextStatus,
        adminNote: note || payout.adminNote,
        failureReason: nextStatus === 'rejected' ? note || 'Rejected by admin' : null,
        processedAt: ['rejected', 'processed'].includes(nextStatus) ? new Date() : null
      }
    });

    if (nextStatus === 'rejected') {
      const wallet = await tx.wallet.findUnique({ where: { userId: payout.userId } });
      if (wallet) {
        const wRows = await tx.$queryRawUnsafe(
          `SELECT id, balance FROM wallets WHERE id = $1 FOR UPDATE`,
          wallet.id
        );
        const balanceBefore = Number(wRows[0].balance || 0);
        const amount = Number(payout.amount);
        const balanceAfter = Number((balanceBefore + amount).toFixed(2));
        await tx.wallet.update({ where: { id: wallet.id }, data: { balance: balanceAfter } });

        await tx.walletTransaction.create({
          data: {
            transactionId: `TXN-${Date.now()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`,
            walletId: wallet.id,
            userId: payout.userId,
            adminUserId: req.user.id,
            type: 'CREDIT',
            category: 'ADJUSTMENT',
            amount,
            balanceBefore,
            balanceAfter,
            counterpartyName: 'Withdrawal Reversal',
            paymentMethod: 'WALLET',
            idempotencyKey: `payout_rev_${payout.id}`,
            status: 'SUCCESS',
            description: `Withdrawal rejected refund (${payout.transactionRef || payout.id})`
          }
        });
      }
    }

    return row;
  });

  await notificationService.createAndDispatchNotification({
    userId: updated.userId,
    type: 'PAYOUT_UPDATED',
    title: `Withdrawal ${updated.status.toUpperCase()}`,
    body: `Your withdrawal of INR ${Number(updated.amount).toFixed(2)} is ${updated.status}.`,
    referenceId: updated.id
  });

  return sendSuccess(res, {
    message: `Withdrawal ${updated.status} successfully`,
    data: {
      payout_id: updated.id,
      status: updated.status,
      processed_at: updated.processedAt
    }
  });
});

// Subscription Plans & Pricing Management
const listSubscriptionPlans = asyncHandler(async (_req, res) => {
  const plans = await prisma.subscriptionPlan.findMany({
    include: {
      _count: {
        select: { subscriptions: true }
      }
    },
    orderBy: [{ sortOrder: 'asc' }, { price: 'asc' }]
  });

  return sendSuccess(res, {
    message: 'Subscription plans fetched successfully',
    data: {
      items: plans.map((p) => ({
        plan_id: p.id,
        code: p.code || null,
        name: p.name,
        price: Number(p.price),
        duration_days: p.durationDays,
        features: p.features,
        booking_limit: p.bookingLimit ?? null,
        commission_rate: p.commissionRate !== null && p.commissionRate !== undefined ? Number(p.commissionRate) : null,
        applicable_role: p.applicableRole,
        sort_order: p.sortOrder,
        is_active: p.isActive,
        subscriptions_count: p._count?.subscriptions ?? 0,
        created_at: p.createdAt,
        updated_at: p.updatedAt
      }))
    }
  });
});

const createSubscriptionPlan = asyncHandler(async (req, res) => {
  const name = String(req.body.name || '').trim();
  const price = Number(req.body.price);
  const durationDays = parseInt(req.body.duration_days, 10);
  if (!name || !Number.isFinite(price) || price < 0 || !Number.isInteger(durationDays) || durationDays <= 0) {
    throw new AppError('Valid name, non-negative price, and positive duration_days are required', 400, null, 'VALIDATION_ERROR');
  }

  const created = await prisma.subscriptionPlan.create({
    data: {
      code: req.body.code ? String(req.body.code).trim().toUpperCase() : null,
      name,
      price,
      durationDays,
      features: Array.isArray(req.body.features) ? req.body.features : [],
      bookingLimit: req.body.booking_limit !== undefined && req.body.booking_limit !== null && req.body.booking_limit !== ''
        ? parseInt(req.body.booking_limit, 10)
        : null,
      commissionRate: req.body.commission_rate !== undefined && req.body.commission_rate !== null && req.body.commission_rate !== ''
        ? Number(req.body.commission_rate)
        : null,
      applicableRole: String(req.body.applicable_role || 'driver'),
      sortOrder: parseInt(req.body.sort_order, 10) || 0,
      isActive: req.body.is_active !== false
    }
  });

  await prisma.auditLog.create({
    data: {
      adminId: req.user.id,
      action: 'CREATE_SUBSCRIPTION_PLAN',
      entity: 'subscription_plans',
      entityId: created.id,
      metadata: { name: created.name, price: Number(created.price), duration_days: created.durationDays }
    }
  });

  return sendSuccess(res, {
    statusCode: 201,
    message: 'Subscription plan created successfully',
    data: {
      plan_id: created.id,
      code: created.code,
      name: created.name,
      price: Number(created.price),
      duration_days: created.durationDays,
      commission_rate: created.commissionRate !== null ? Number(created.commissionRate) : null,
      booking_limit: created.bookingLimit,
      applicable_role: created.applicableRole,
      is_active: created.isActive
    }
  });
});

const updateSubscriptionPlan = asyncHandler(async (req, res) => {
  const { planId } = req.params;
  const existing = await prisma.subscriptionPlan.findUnique({ where: { id: planId } });
  if (!existing) {
    throw new AppError('Subscription plan not found', 404, null, 'PLAN_NOT_FOUND');
  }

  const updateData = {};
  if (req.body.name !== undefined) updateData.name = String(req.body.name).trim();
  if (req.body.code !== undefined) updateData.code = req.body.code ? String(req.body.code).trim().toUpperCase() : null;
  if (req.body.price !== undefined) {
    const price = Number(req.body.price);
    if (!Number.isFinite(price) || price < 0) {
      throw new AppError('price must be a non-negative number', 400, null, 'INVALID_PRICE');
    }
    updateData.price = price;
  }
  if (req.body.duration_days !== undefined) {
    const d = parseInt(req.body.duration_days, 10);
    if (!Number.isInteger(d) || d <= 0) {
      throw new AppError('duration_days must be a positive integer', 400, null, 'INVALID_DURATION');
    }
    updateData.durationDays = d;
  }
  if (req.body.commission_rate !== undefined) {
    updateData.commissionRate = req.body.commission_rate === null || req.body.commission_rate === ''
      ? null
      : Number(req.body.commission_rate);
  }
  if (req.body.booking_limit !== undefined) {
    updateData.bookingLimit = req.body.booking_limit === null || req.body.booking_limit === ''
      ? null
      : parseInt(req.body.booking_limit, 10);
  }
  if (req.body.applicable_role !== undefined) updateData.applicableRole = String(req.body.applicable_role);
  if (req.body.features !== undefined) updateData.features = req.body.features;
  if (req.body.sort_order !== undefined) updateData.sortOrder = parseInt(req.body.sort_order, 10) || 0;
  if (req.body.is_active !== undefined) updateData.isActive = Boolean(req.body.is_active);

  const updated = await prisma.subscriptionPlan.update({
    where: { id: planId },
    data: updateData
  });

  await prisma.auditLog.create({
    data: {
      adminId: req.user.id,
      action: 'UPDATE_SUBSCRIPTION_PLAN',
      entity: 'subscription_plans',
      entityId: updated.id,
      metadata: {
        previous_price: Number(existing.price),
        new_price: Number(updated.price),
        is_active: updated.isActive
      }
    }
  });

  return sendSuccess(res, {
    message: 'Subscription plan updated successfully',
    data: {
      plan_id: updated.id,
      code: updated.code,
      name: updated.name,
      price: Number(updated.price),
      duration_days: updated.durationDays,
      features: updated.features,
      booking_limit: updated.bookingLimit,
      commission_rate: updated.commissionRate !== null ? Number(updated.commissionRate) : null,
      applicable_role: updated.applicableRole,
      sort_order: updated.sortOrder,
      is_active: updated.isActive,
      updated_at: updated.updatedAt
    }
  });
});

// Commission Settlement Controls
const listSettlements = asyncHandler(async (req, res) => {
  const page = Math.max(1, parseInt(req.query.page, 10) || 1);
  const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 20));
  const where = {};
  if (req.query.settlement_status) {
    where.settlementStatus = String(req.query.settlement_status).trim().toUpperCase();
  }
  if (req.query.driver_id) {
    where.driverId = String(req.query.driver_id).trim();
  }
  if (req.query.search) {
    const s = String(req.query.search).trim();
    where.OR = [
      { driver: { name: { contains: s, mode: 'insensitive' } } },
      { driver: { phone: { contains: s, mode: 'insensitive' } } },
      { booking: { bookingCode: { contains: s, mode: 'insensitive' } } },
      { settlementRef: { contains: s, mode: 'insensitive' } }
    ];
  }

  const [paginated, allAgg, pendingCount, settledCount] = await Promise.all([
    paginatePrismaQuery({
      model: prisma.driverEarning,
      where,
      include: {
        driver: { select: { id: true, name: true, phone: true, city: true } },
        booking: {
          select: {
            id: true,
            bookingCode: true,
            pickupCity: true,
            dropCity: true,
            status: true,
            paymentStatus: true,
            paymentMode: true,
            completedAt: true
          }
        }
      },
      orderBy: [{ createdAt: 'desc' }],
      page,
      limit,
      cursor: req.query.cursor
    }),
    prisma.driverEarning.aggregate({
      _sum: { grossAmount: true, commissionDeducted: true, penaltyDeducted: true, netEarning: true }
    }),
    prisma.driverEarning.count({ where: { settlementStatus: 'PENDING' } }),
    prisma.driverEarning.count({ where: { settlementStatus: 'SETTLED' } })
  ]);

  return sendSuccess(res, {
    message: 'Commission settlements fetched successfully',
    data: {
      summary: {
        total_gross: Number(allAgg._sum.grossAmount || 0),
        total_commission: Number(allAgg._sum.commissionDeducted || 0),
        total_penalty: Number(allAgg._sum.penaltyDeducted || 0),
        total_net_earning: Number(allAgg._sum.netEarning || 0),
        pending_count: pendingCount,
        settled_count: settledCount
      },
      items: paginated.items.map((e) => ({
        earning_id: e.id,
        driver_id: e.driverId,
        driver: e.driver || null,
        booking_id: e.bookingId,
        booking: e.booking || null,
        base_fare: Number(e.baseFare),
        toll_charges: Number(e.tollCharges),
        parking_charges: Number(e.parkingCharges),
        waiting_charges: Number(e.waitingCharges),
        gross_amount: Number(e.grossAmount),
        commission_deducted: Number(e.commissionDeducted),
        penalty_deducted: Number(e.penaltyDeducted),
        net_earning: Number(e.netEarning),
        payment_mode: e.paymentMode,
        cash_collected: Number(e.cashCollected),
        settlement_status: e.settlementStatus,
        commission_settled_at: e.commissionSettledAt || null,
        settlement_ref: e.settlementRef || null,
        settlement_note: e.settlementNote || null,
        settled_by_admin_id: e.settledByAdminId || null,
        created_at: e.createdAt
      })),
      pagination: paginated.pagination
    }
  });
});

const settleCommission = asyncHandler(async (req, res) => {
  const { earningId } = req.params;
  const settlementStatus = String(req.body.settlement_status || 'SETTLED').trim().toUpperCase();
  if (!['PENDING', 'SETTLED', 'DISPUTED'].includes(settlementStatus)) {
    throw new AppError('settlement_status must be PENDING, SETTLED, or DISPUTED', 400, null, 'INVALID_STATUS');
  }

  const now = new Date();
  const updated = await prisma.$transaction(async (tx) => {
    const earning = await tx.driverEarning.findUnique({
      where: { id: earningId },
      include: { booking: true }
    });
    if (!earning) {
      throw new AppError('Earning / settlement record not found', 404, null, 'SETTLEMENT_NOT_FOUND');
    }

    const commissionDeducted = req.body.commission_deducted !== undefined
      ? Number(req.body.commission_deducted)
      : Number(earning.commissionDeducted);
    const penaltyDeducted = req.body.penalty_deducted !== undefined
      ? Number(req.body.penalty_deducted)
      : Number(earning.penaltyDeducted);
    if (!Number.isFinite(commissionDeducted) || commissionDeducted < 0 || !Number.isFinite(penaltyDeducted) || penaltyDeducted < 0) {
      throw new AppError('Commission and penalty must be non-negative numbers', 400, null, 'INVALID_AMOUNT');
    }

    const netEarning = Number(
      Math.max(0, Number(earning.grossAmount) - commissionDeducted - penaltyDeducted).toFixed(2)
    );
    const settlementRef = req.body.settlement_ref
      ? String(req.body.settlement_ref).trim()
      : earning.settlementRef || `STL-${Date.now()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;

    const row = await tx.driverEarning.update({
      where: { id: earning.id },
      data: {
        commissionDeducted,
        penaltyDeducted,
        netEarning,
        settlementStatus,
        commissionSettledAt: settlementStatus === 'SETTLED' ? (earning.commissionSettledAt || now) : null,
        settlementRef,
        settlementNote: req.body.settlement_note !== undefined ? String(req.body.settlement_note || '').trim() || null : earning.settlementNote,
        settledByAdminId: req.user.id
      }
    });

    await tx.booking.update({
      where: { id: earning.bookingId },
      data: {
        platformCommission: commissionDeducted,
        driverEarnings: netEarning
      }
    });

    if (req.body.credit_driver_wallet === true && settlementStatus === 'SETTLED' && earning.settlementStatus !== 'SETTLED' && netEarning > 0) {
      let wallet = await tx.wallet.findUnique({ where: { userId: earning.driverId } });
      if (!wallet) {
        wallet = await tx.wallet.create({
          data: { userId: earning.driverId, balance: 0, currency: 'INR', status: 'ACTIVE' }
        });
      }
      const wRows = await tx.$queryRawUnsafe(`SELECT id, balance FROM wallets WHERE id = $1 FOR UPDATE`, wallet.id);
      const balanceBefore = Number(wRows[0].balance || 0);
      const balanceAfter = Number((balanceBefore + netEarning).toFixed(2));
      await tx.wallet.update({ where: { id: wallet.id }, data: { balance: balanceAfter } });

      await tx.walletTransaction.create({
        data: {
          transactionId: `TXN-${Date.now()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`,
          walletId: wallet.id,
          userId: earning.driverId,
          adminUserId: req.user.id,
          bookingId: earning.bookingId,
          type: 'CREDIT',
          category: 'DRIVER_PAYOUT',
          amount: netEarning,
          balanceBefore,
          balanceAfter,
          counterpartyName: earning.booking?.bookingCode || 'Commission Settlement',
          paymentMethod: 'WALLET',
          idempotencyKey: `settle_${earning.id}`,
          status: 'SUCCESS',
          description: `Commission settled (${settlementRef})`
        }
      });
    }

    await tx.financialAuditLog.create({
      data: {
        userId: earning.driverId,
        bookingId: earning.bookingId,
        action: `ADMIN_COMMISSION_${settlementStatus}`,
        amount: netEarning,
        currency: 'INR',
        referenceId: settlementRef,
        metadata: {
          admin_id: req.user.id,
          commission_deducted: commissionDeducted,
          penalty_deducted: penaltyDeducted,
          note: req.body.settlement_note || null
        }
      }
    });

    await tx.auditLog.create({
      data: {
        adminId: req.user.id,
        action: `SETTLE_COMMISSION_${settlementStatus}`,
        entity: 'driver_earnings',
        entityId: earning.id,
        metadata: {
          booking_id: earning.bookingId,
          commission_deducted: commissionDeducted,
          net_earning: netEarning,
          settlement_ref: settlementRef
        }
      }
    });

    return row;
  });

  await notificationService.createAndDispatchNotification({
    userId: updated.driverId,
    type: 'COMMISSION_SETTLEMENT_UPDATED',
    title: `Trip Settlement ${updated.settlementStatus}`,
    body: `Net earning INR ${Number(updated.netEarning).toFixed(2)} (commission INR ${Number(updated.commissionDeducted).toFixed(2)}) marked ${updated.settlementStatus}.`,
    referenceId: updated.bookingId
  });

  return sendSuccess(res, {
    message: `Commission settlement updated to ${updated.settlementStatus}`,
    data: {
      earning_id: updated.id,
      booking_id: updated.bookingId,
      gross_amount: Number(updated.grossAmount),
      commission_deducted: Number(updated.commissionDeducted),
      penalty_deducted: Number(updated.penaltyDeducted),
      net_earning: Number(updated.netEarning),
      settlement_status: updated.settlementStatus,
      settlement_ref: updated.settlementRef,
      commission_settled_at: updated.commissionSettledAt
    }
  });
});

const listAdminBookings = asyncHandler(async (req, res) => {
  const page = Math.max(1, parseInt(req.query.page, 10) || 1);
  const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 20));
  const where = {};
  if (req.query.status) where.status = String(req.query.status);
  if (req.query.payment_status) where.paymentStatus = String(req.query.payment_status).toUpperCase();

  const paginated = await paginatePrismaQuery({
    model: prisma.booking,
    where,
    include: {
      creator: { select: { id: true, name: true, phone: true } },
      assignedDriver: { select: { id: true, name: true, phone: true } }
    },
    orderBy: [{ createdAt: 'desc' }],
    page,
    limit,
    cursor: req.query.cursor
  });

  return sendSuccess(res, {
    message: 'Admin bookings fetched successfully',
    data: {
      items: paginated.items.map((b) => ({
        id: b.id,
        booking_code: b.bookingCode,
        pickup_city: b.pickupCity,
        drop_city: b.dropCity,
        status: b.status,
        payment_status: b.paymentStatus,
        booking_amount: b.bookingAmount !== null ? Number(b.bookingAmount) : null,
        pickup_commission: b.pickupCommission !== null ? Number(b.pickupCommission) : null,
        platform_commission: Number(b.platformCommission || 0),
        creator: b.creator || null,
        assigned_driver: b.assignedDriver || null,
        created_at: b.createdAt
      })),
      pagination: paginated.pagination
    }
  });
});

const listAgents = asyncHandler(async (req, res) => {
  const page = Math.max(1, parseInt(req.query.page, 10) || 1);
  const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 20));
  const where = { role: 'travelAgent', isDeleted: false };
  if (req.query.account_status) where.accountStatus = String(req.query.account_status).toUpperCase();
  if (req.query.verification_status) where.verificationStatus = String(req.query.verification_status);
  if (req.query.search) {
    const s = String(req.query.search).trim();
    where.OR = [
      { name: { contains: s, mode: 'insensitive' } },
      { agencyName: { contains: s, mode: 'insensitive' } },
      { phone: { contains: s, mode: 'insensitive' } }
    ];
  }

  const paginated = await paginatePrismaQuery({
    model: prisma.user,
    where,
    orderBy: [{ createdAt: 'desc' }],
    page,
    limit,
    cursor: req.query.cursor
  });

  return sendSuccess(res, {
    message: 'Agents fetched successfully',
    data: {
      items: paginated.items.map((u) => ({
        id: u.id,
        name: u.name,
        agency_name: u.agencyName || null,
        gst_number: u.gstNumber || null,
        country_code: u.countryCode,
        phone: u.phone,
        city: u.city,
        state: u.state,
        account_status: u.accountStatus,
        verification_status: u.verificationStatus,
        created_at: u.createdAt
      })),
      pagination: paginated.pagination
    }
  });
});

const updateAgentStatus = asyncHandler(async (req, res) => {
  const { agentId } = req.params;
  const accountStatus = String(req.body.account_status || '').trim().toUpperCase();
  const reason = req.body.reason ? String(req.body.reason).trim() : null;
  if (!['APPROVED', 'REJECTED', 'SUSPENDED', 'PENDING_REVIEW', 'INACTIVE'].includes(accountStatus)) {
    throw new AppError('Invalid account_status', 400, null, 'INVALID_STATUS');
  }

  const agent = await prisma.user.findUnique({ where: { id: agentId } });
  if (!agent || agent.role !== 'travelAgent' || agent.isDeleted) {
    throw new AppError('Agent not found', 404, null, 'AGENT_NOT_FOUND');
  }

  const verificationStatus = accountStatus === 'APPROVED' ? 'approved' : accountStatus === 'REJECTED' ? 'rejected' : agent.verificationStatus;
  const updated = await prisma.user.update({
    where: { id: agentId },
    data: {
      accountStatus,
      verificationStatus,
      rejectionReason: accountStatus === 'REJECTED' ? reason : null,
      suspendedReason: accountStatus === 'SUSPENDED' ? reason : null,
      reviewedBy: req.user.id,
      reviewedAt: new Date()
    }
  });

  await prisma.auditLog.create({
    data: {
      adminId: req.user.id,
      action: `UPDATE_AGENT_STATUS_${accountStatus}`,
      entity: 'users',
      entityId: updated.id,
      metadata: { reason }
    }
  });

  return sendSuccess(res, {
    message: 'Agent status updated successfully',
    data: {
      agent_id: updated.id,
      account_status: updated.accountStatus,
      verification_status: updated.verificationStatus
    }
  });
});

const listAdminVehicles = asyncHandler(async (req, res) => {
  const page = Math.max(1, parseInt(req.query.page, 10) || 1);
  const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 20));
  const where = {};
  if (req.query.is_verified === 'true') where.isVerified = true;
  if (req.query.is_verified === 'false') where.isVerified = false;
  if (req.query.rc_status) where.rcStatus = String(req.query.rc_status).toUpperCase();

  const paginated = await paginatePrismaQuery({
    model: prisma.vehicle,
    where,
    include: {
      driver: { select: { id: true, name: true, phone: true } },
      category: { select: { id: true, name: true } },
      documents: true
    },
    orderBy: [{ createdAt: 'desc' }],
    page,
    limit,
    cursor: req.query.cursor
  });

  return sendSuccess(res, {
    message: 'Vehicles fetched successfully',
    data: {
      items: paginated.items.map((v) => ({
        id: v.id,
        vehicle_number: v.vehicleNumber,
        category: v.category?.name || null,
        brand: v.make,
        model: v.model,
        driver: v.driver || null,
        rc_status: v.rcStatus,
        is_verified: v.isVerified,
        is_active: v.isActive,
        rejection_reason: v.rejectionReason || null,
        documents_count: v.documents?.length || 0,
        created_at: v.createdAt
      })),
      pagination: paginated.pagination
    }
  });
});

const verifyAdminVehicle = asyncHandler(async (req, res) => {
  const { vehicleId } = req.params;
  const action = String(req.body.action || '').trim().toUpperCase();
  const reason = req.body.reason ? String(req.body.reason).trim() : null;
  if (!['APPROVE', 'REJECT'].includes(action)) {
    throw new AppError('action must be APPROVE or REJECT', 400, null, 'INVALID_ACTION');
  }

  const existing = await prisma.vehicle.findUnique({ where: { id: vehicleId } });
  if (!existing) {
    throw new AppError('Vehicle not found', 404, null, 'VEHICLE_NOT_FOUND');
  }

  const isApprove = action === 'APPROVE';
  const updated = await prisma.vehicle.update({
    where: { id: vehicleId },
    data: {
      isVerified: isApprove,
      rcVerified: isApprove,
      rcStatus: isApprove ? 'VERIFIED' : 'REJECTED',
      verifiedAt: isApprove ? new Date() : null,
      rejectionReason: isApprove ? null : (reason || 'Rejected by admin')
    }
  });

  await prisma.auditLog.create({
    data: {
      adminId: req.user.id,
      action: `VEHICLE_${action}`,
      entity: 'vehicles',
      entityId: updated.id,
      metadata: { reason }
    }
  });

  await notificationService.createAndDispatchNotification({
    userId: updated.driverId,
    type: isApprove ? 'VEHICLE_VERIFIED' : 'VEHICLE_REJECTED',
    title: isApprove ? `Vehicle Verified (${updated.vehicleNumber})` : `Vehicle Rejected (${updated.vehicleNumber})`,
    body: isApprove ? 'Your vehicle has been verified by admin.' : (reason || 'Please check and re-upload vehicle documents.'),
    referenceId: updated.id
  });

  return sendSuccess(res, {
    message: `Vehicle ${isApprove ? 'verified' : 'rejected'} successfully`,
    data: {
      vehicle_id: updated.id,
      is_verified: updated.isVerified,
      rc_status: updated.rcStatus,
      rejection_reason: updated.rejectionReason
    }
  });
});

const listAdminKycDocuments = asyncHandler(async (req, res) => {
  const [userDocs, vehicleDocs] = await Promise.all([
    prisma.userDocument.findMany({
      where: req.query.status ? { status: String(req.query.status).toLowerCase() } : {},
      include: { user: { select: { id: true, name: true, phone: true, role: true } } },
      orderBy: { createdAt: 'desc' },
      take: 100
    }),
    prisma.vehicleDocument.findMany({
      where: req.query.status ? { status: String(req.query.status).toUpperCase() } : {},
      include: {
        driver: { select: { id: true, name: true, phone: true } },
        vehicle: { select: { id: true, vehicleNumber: true } }
      },
      orderBy: { updatedAt: 'desc' },
      take: 100
    })
  ]);

  return sendSuccess(res, {
    message: 'KYC documents fetched successfully',
    data: {
      user_documents: userDocs.map((d) => ({
        id: d.id,
        source: 'USER_DOCUMENT',
        user: d.user,
        doc_type: d.docType,
        doc_number_masked: d.docNumberMasked,
        file_url: toPublicUrl(d.fileUrl),
        status: d.status,
        rejection_reason: d.rejectionReason || null,
        created_at: d.createdAt
      })),
      vehicle_documents: vehicleDocs.map((d) => ({
        id: d.id,
        source: 'VEHICLE_DOCUMENT',
        driver: d.driver,
        vehicle: d.vehicle,
        doc_type: d.docType,
        document_number_masked: d.documentNumberMasked,
        file_url: toPublicUrl(d.fileUrl),
        expiry_date: d.expiryDate,
        status: d.status,
        rejection_reason: d.rejectionReason || null,
        updated_at: d.updatedAt
      }))
    }
  });
});

const reviewAdminKycDocument = asyncHandler(async (req, res) => {
  const { documentId } = req.params;
  const action = String(req.body.action || '').trim().toUpperCase();
  const reason = req.body.reason ? String(req.body.reason).trim() : null;
  if (!['APPROVE', 'REJECT', 'CORRECTION_REQUIRED'].includes(action)) {
    throw new AppError('action must be APPROVE, REJECT, or CORRECTION_REQUIRED', 400, null, 'INVALID_ACTION');
  }

  const userDoc = await prisma.userDocument.findUnique({ where: { id: documentId } });
  if (userDoc) {
    const nextStatus = action === 'APPROVE' ? 'verified' : 'rejected';
    const updated = await prisma.userDocument.update({
      where: { id: documentId },
      data: {
        status: nextStatus,
        rejectionReason: action === 'APPROVE' ? null : (reason || action),
        verifiedAt: action === 'APPROVE' ? new Date() : null,
        verifiedBy: req.user.id
      }
    });
    if (action === 'CORRECTION_REQUIRED') {
      await prisma.user.update({
        where: { id: userDoc.userId },
        data: { verificationStatus: 'correctionRequired', rejectionReason: reason || 'Document correction required' }
      });
    }
    await notificationService.createAndDispatchNotification({
      userId: userDoc.userId,
      type: action === 'APPROVE' ? 'KYC_APPROVED' : 'KYC_REJECTED',
      title: `KYC Document ${action}`,
      body: action === 'APPROVE' ? `Your ${userDoc.docType.toUpperCase()} document was approved.` : (reason || 'Please re-upload corrected document.'),
      referenceId: updated.id
    });
    return sendSuccess(res, { message: 'User document reviewed', data: updated });
  }

  const vehDoc = await prisma.vehicleDocument.findUnique({ where: { id: documentId } });
  if (!vehDoc) {
    throw new AppError('Document not found', 404, null, 'DOCUMENT_NOT_FOUND');
  }
  const nextVehStatus = action === 'APPROVE' ? 'VERIFIED' : 'REJECTED';
  const updatedVeh = await prisma.vehicleDocument.update({
    where: { id: documentId },
    data: {
      status: nextVehStatus,
      rejectionReason: action === 'APPROVE' ? null : (reason || action),
      verifiedAt: action === 'APPROVE' ? new Date() : null
    }
  });
  await notificationService.createAndDispatchNotification({
    userId: vehDoc.driverId,
    type: action === 'APPROVE' ? 'KYC_APPROVED' : 'KYC_REJECTED',
    title: `Vehicle ${vehDoc.docType} ${action}`,
    body: action === 'APPROVE' ? `Your vehicle ${vehDoc.docType} document was verified.` : (reason || 'Please re-upload corrected document.'),
    referenceId: updatedVeh.id
  });
  return sendSuccess(res, { message: 'Vehicle document reviewed', data: updatedVeh });
});

const getCommissionSettings = asyncHandler(async (_req, res) => {
  await settingsService.ensureLoaded();
  return sendSuccess(res, {
    message: 'Commission settings fetched successfully',
    data: {
      default_commission_type: settingsService.getCachedSetting('default_commission_type', 'PERCENT'),
      default_commission_percent: Number(settingsService.getCachedSetting('default_commission_percent', '10')),
      fixed_commission_amount: Number(settingsService.getCachedSetting('fixed_commission_amount', '0')),
      min_commission: Number(settingsService.getCachedSetting('min_commission', '0')),
      max_commission: Number(settingsService.getCachedSetting('max_commission', '100000')),
      platform_share_percent: Number(settingsService.getCachedSetting('platform_share_percent', '100')),
      creator_share_percent: Number(settingsService.getCachedSetting('creator_share_percent', '0')),
      settlement_trigger: settingsService.getCachedSetting('settlement_trigger', 'TRIP_COMPLETION'),
      free_cancellation_hours: Number(settingsService.getCachedSetting('free_cancellation_hours', '2')),
      cancellation_fee_percent: Number(settingsService.getCachedSetting('cancellation_fee_percent', '10')),
      min_payout_amount: Number(settingsService.getCachedSetting('min_payout_amount', '500')),
      max_daily_payout_amount: Number(settingsService.getCachedSetting('max_daily_payout_amount', '50000'))
    }
  });
});

const updateCommissionSettings = asyncHandler(async (req, res) => {
  const allowedKeys = [
    ['default_commission_type', 'string'],
    ['default_commission_percent', 'number'],
    ['fixed_commission_amount', 'number'],
    ['min_commission', 'number'],
    ['max_commission', 'number'],
    ['platform_share_percent', 'number'],
    ['creator_share_percent', 'number'],
    ['settlement_trigger', 'string'],
    ['free_cancellation_hours', 'number'],
    ['cancellation_fee_percent', 'number'],
    ['min_payout_amount', 'number'],
    ['max_daily_payout_amount', 'number']
  ];

  const updated = {};
  for (const [key, type] of allowedKeys) {
    if (req.body[key] !== undefined) {
      await settingsService.updateSetting(key, {
        value: String(req.body[key]),
        type,
        group: 'commission'
      });
      updated[key] = req.body[key];
    }
  }

  await prisma.auditLog.create({
    data: {
      adminId: req.user.id,
      action: 'UPDATE_COMMISSION_SETTINGS',
      entity: 'app_settings',
      entityId: 'commission',
      metadata: updated
    }
  });

  return sendSuccess(res, {
    message: 'Commission & commercial settings updated successfully',
    data: updated
  });
});

const listAdminPayments = asyncHandler(async (req, res) => {
  const page = Math.max(1, parseInt(req.query.page, 10) || 1);
  const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 20));
  const where = {};
  if (req.query.status) where.status = String(req.query.status).toLowerCase();
  if (req.query.purpose) where.purpose = String(req.query.purpose).toUpperCase();

  const paginated = await paginatePrismaQuery({
    model: prisma.payment,
    where,
    include: { booking: { select: { id: true, bookingCode: true, status: true } } },
    orderBy: [{ createdAt: 'desc' }],
    page,
    limit,
    cursor: req.query.cursor
  });

  return sendSuccess(res, {
    message: 'Payments fetched successfully',
    data: {
      items: paginated.items.map((p) => ({
        payment_id: p.id,
        booking_id: p.bookingId,
        booking_code: p.booking?.bookingCode || null,
        user_id: p.userId,
        purpose: p.purpose,
        provider: p.provider,
        amount: Number(p.amount),
        status: p.status,
        link_status: p.linkStatus,
        signature_verified: p.signatureVerified,
        paid_at: p.paidAt,
        created_at: p.createdAt
      })),
      pagination: paginated.pagination
    }
  });
});

const listAdminDisputes = asyncHandler(async (req, res) => {
  const page = Math.max(1, parseInt(req.query.page, 10) || 1);
  const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 20));
  const where = req.query.status ? { status: String(req.query.status).toUpperCase() } : {};

  const paginated = await paginatePrismaQuery({
    model: prisma.dispute,
    where,
    orderBy: [{ createdAt: 'desc' }],
    page,
    limit,
    cursor: req.query.cursor
  });

  return sendSuccess(res, {
    message: 'Disputes fetched successfully',
    data: {
      items: paginated.items,
      pagination: paginated.pagination
    }
  });
});

const resolveAdminDispute = asyncHandler(async (req, res) => {
  const { disputeId } = req.params;
  const status = String(req.body.status || 'RESOLVED').trim().toUpperCase();
  if (!['OPEN', 'UNDER_REVIEW', 'RESOLVED', 'REJECTED'].includes(status)) {
    throw new AppError('Invalid dispute status', 400, null, 'INVALID_STATUS');
  }

  const existing = await prisma.dispute.findUnique({ where: { id: disputeId } });
  if (!existing) {
    throw new AppError('Dispute not found', 404, null, 'DISPUTE_NOT_FOUND');
  }

  const refundAmount = req.body.refund_amount !== undefined && req.body.refund_amount !== '' ? Number(req.body.refund_amount) : null;
  const updated = await prisma.dispute.update({
    where: { id: disputeId },
    data: {
      status,
      resolution: req.body.resolution ? String(req.body.resolution).trim() : existing.resolution,
      refundAmount,
      resolvedById: req.user.id,
      resolvedAt: ['RESOLVED', 'REJECTED'].includes(status) ? new Date() : null
    }
  });

  await prisma.auditLog.create({
    data: {
      adminId: req.user.id,
      action: `RESOLVE_DISPUTE_${status}`,
      entity: 'disputes',
      entityId: updated.id,
      metadata: { refund_amount: refundAmount, resolution: updated.resolution }
    }
  });

  await notificationService.createAndDispatchNotification({
    userId: updated.raisedById,
    type: 'DISPUTE_UPDATED',
    title: `Dispute ${status}`,
    body: updated.resolution || `Your dispute status was updated to ${status}.`,
    referenceId: updated.bookingId
  });

  return sendSuccess(res, {
    message: 'Dispute updated successfully',
    data: updated
  });
});

const broadcastAdminNotification = asyncHandler(async (req, res) => {
  const title = String(req.body.title || '').trim();
  const body = String(req.body.body || '').trim();
  const targetUserId = req.body.user_id ? String(req.body.user_id).trim() : null;
  const targetRole = req.body.role ? String(req.body.role).trim() : null;
  if (!title || !body) {
    throw new AppError('title and body are required', 400, null, 'VALIDATION_ERROR');
  }

  const users = targetUserId
    ? [{ id: targetUserId }]
    : await prisma.user.findMany({
        where: { isDeleted: false, ...(targetRole ? { role: targetRole } : {}) },
        select: { id: true },
        take: 500
      });

  let sent = 0;
  for (const u of users) {
    await notificationService.createAndDispatchNotification({
      userId: u.id,
      type: 'ADMIN_ANNOUNCEMENT',
      title,
      body
    });
    sent += 1;
  }

  return sendSuccess(res, {
    statusCode: 201,
    message: `Notification dispatched to ${sent} user(s)`,
    data: { sent_count: sent }
  });
});

const getAdminReports = asyncHandler(async (_req, res) => {
  const [
    totalDrivers,
    approvedDrivers,
    totalAgents,
    totalBookings,
    confirmedBookings,
    completedBookings,
    openDisputes,
    activeSubscriptions,
    earningAgg,
    paymentAgg
  ] = await Promise.all([
    prisma.user.count({ where: { role: 'driver', isDeleted: false } }),
    prisma.user.count({ where: { role: 'driver', accountStatus: 'APPROVED', isDeleted: false } }),
    prisma.user.count({ where: { role: 'travelAgent', isDeleted: false } }),
    prisma.booking.count(),
    prisma.booking.count({ where: { status: { in: ['CONFIRMED', 'confirmed'] } } }),
    prisma.booking.count({ where: { status: { in: ['COMPLETED', 'completed'] } } }),
    prisma.dispute.count({ where: { status: 'OPEN' } }),
    prisma.subscription.count({ where: { status: 'active', endDate: { gt: new Date() } } }),
    prisma.driverEarning.aggregate({
      _sum: { grossAmount: true, commissionDeducted: true, netEarning: true }
    }),
    prisma.payment.aggregate({
      where: { status: 'paid' },
      _sum: { amount: true },
      _count: { _all: true }
    })
  ]);

  return sendSuccess(res, {
    message: 'Admin platform report fetched successfully',
    data: {
      users: { total_drivers: totalDrivers, approved_drivers: approvedDrivers, total_agents: totalAgents },
      bookings: { total: totalBookings, confirmed: confirmedBookings, completed: completedBookings },
      subscriptions: { active_subscriptions: activeSubscriptions },
      disputes: { open_disputes: openDisputes },
      financials: {
        total_paid_payments: Number(paymentAgg._sum.amount || 0),
        paid_payment_count: paymentAgg._count._all || 0,
        total_trip_gross: Number(earningAgg._sum.grossAmount || 0),
        total_commission: Number(earningAgg._sum.commissionDeducted || 0),
        total_driver_net: Number(earningAgg._sum.netEarning || 0)
      }
    }
  });
});

const listAuditLogs = asyncHandler(async (req, res) => {
  const page = Math.max(1, parseInt(req.query.page, 10) || 1);
  const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 30));
  const paginated = await paginatePrismaQuery({
    model: prisma.auditLog,
    where: req.query.entity ? { entity: String(req.query.entity) } : {},
    include: { admin: { select: { id: true, name: true, email: true } } },
    orderBy: [{ createdAt: 'desc' }],
    page,
    limit,
    cursor: req.query.cursor
  });

  return sendSuccess(res, {
    message: 'Audit logs fetched successfully',
    data: paginated
  });
});

module.exports = {
  listDrivers,
  updateDriverStatus,
  listAgents,
  updateAgentStatus,
  listAdminVehicles,
  verifyAdminVehicle,
  listAdminKycDocuments,
  reviewAdminKycDocument,
  listWithdrawals,
  reviewWithdrawal,
  listSubscriptionPlans,
  createSubscriptionPlan,
  updateSubscriptionPlan,
  getCommissionSettings,
  updateCommissionSettings,
  listSettlements,
  settleCommission,
  listAdminBookings,
  listAdminPayments,
  listAdminDisputes,
  resolveAdminDispute,
  broadcastAdminNotification,
  getAdminReports,
  listAuditLogs
};
