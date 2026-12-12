const crypto = require('crypto');
const prisma = require('../config/database');
const env = require('../config/env');
const httpClient = require('../utils/httpClient');
const AppError = require('../utils/AppError');
const { encrypt } = require('../utils/crypto');
const { paginatePrismaQuery } = require('../utils/pagination');
const settingsService = require('./settings.service');
const notificationService = require('./notification.service');

function formatPayment(p) {
  return {
    payment_id: p.id,
    order_id: p.gatewayOrderId,
    gateway_payment_id: p.gatewayPaymentId || null,
    purpose: p.purpose,
    provider: p.provider,
    amount: Number(p.amount),
    currency: p.currency,
    status: p.status,
    signature_verified: Boolean(p.signatureVerified),
    booking_id: p.bookingId || null,
    user_id: p.userId || null,
    paid_at: p.paidAt || null,
    created_at: p.createdAt,
  };
}

// #34 POST /api/payments/create-order
async function createPaymentOrder({ reqUser, body }) {
  if (body.idempotency_key) {
    const existing = await prisma.payment.findUnique({
      where: { idempotencyKey: body.idempotency_key },
    });
    if (existing) {
      return {
        ...formatPayment(existing),
        public_checkout_config: {
          gateway: existing.provider,
          key_id: env.payment.razorpayKeyId || 'mock_key_id',
          order_id: existing.gatewayOrderId,
          amount_paise: Math.round(Number(existing.amount) * 100),
          currency: existing.currency,
        },
      };
    }
  }

  if (body.purpose === 'BOOKING_PAYMENT' && !body.booking_id) {
    throw new AppError('booking_id is required for BOOKING_PAYMENT', 400, null, 'BOOKING_ID_REQUIRED');
  }
  if (body.purpose === 'SUBSCRIPTION' && !body.plan_id) {
    throw new AppError('plan_id is required for SUBSCRIPTION payment', 400, null, 'PLAN_ID_REQUIRED');
  }

  let gatewayOrderId = `order_mock_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
  let provider = 'MOCK';
  const receipt = `cp_${reqUser.id.slice(0, 8)}_${Date.now()}`;

  if (env.payment.mode === 'razorpay' && env.payment.razorpayKeyId && env.payment.razorpayKeySecret) {
    const basicAuth = Buffer.from(
      `${env.payment.razorpayKeyId}:${env.payment.razorpayKeySecret}`
    ).toString('base64');

    const rzpRes = await httpClient.post(
      `${env.payment.razorpayBaseUrl}/orders`,
      {
        amount: Math.round(body.amount * 100),
        currency: 'INR',
        receipt,
        notes: {
          user_id: reqUser.id,
          purpose: body.purpose,
          ...(body.booking_id ? { booking_id: body.booking_id } : {}),
          ...(body.plan_id ? { plan_id: body.plan_id } : {}),
        },
      },
      {
        headers: {
          Authorization: `Basic ${basicAuth}`,
        },
      }
    );
    gatewayOrderId = rzpRes.data.id;
    provider = 'RAZORPAY';
  }

  const payment = await prisma.payment.create({
    data: {
      userId: reqUser.id,
      bookingId: body.booking_id || null,
      purpose: body.purpose,
      provider,
      currency: 'INR',
      amount: body.amount,
      gatewayOrderId,
      idempotencyKey: body.idempotency_key || null,
      receipt,
      metadata: {
        ...(body.plan_id ? { plan_id: body.plan_id } : {}),
        ...(body.notes ? { notes: body.notes } : {}),
      },
      status: 'pending',
    },
  });

  return {
    ...formatPayment(payment),
    public_checkout_config: {
      gateway: provider,
      key_id: provider === 'RAZORPAY' ? env.payment.razorpayKeyId : 'mock_razorpay_key',
      order_id: gatewayOrderId,
      amount_paise: Math.round(body.amount * 100),
      currency: 'INR',
      prefill: {
        name: reqUser.name || '',
        email: reqUser.email || '',
        contact: `${reqUser.countryCode || '+91'}${reqUser.phone || ''}`,
      },
    },
  };
}

// #35 POST /api/payments/verify
async function verifyPayment({ reqUser, body }) {
  const payment = await prisma.payment.findFirst({
    where: {
      OR: [
        ...(body.payment_id ? [{ id: body.payment_id }] : []),
        { gatewayOrderId: body.gateway_order_id },
      ],
    },
  });

  if (!payment) {
    throw new AppError('Payment order not found', 404, null, 'PAYMENT_NOT_FOUND');
  }
  if (reqUser && reqUser.role !== 'admin' && payment.userId && payment.userId !== reqUser.id) {
    throw new AppError('Not authorized to verify this payment', 403, null, 'FORBIDDEN');
  }

  // Verify HMAC-SHA256 signature when Razorpay is configured
  if (payment.provider === 'RAZORPAY' || (env.payment.mode === 'razorpay' && env.payment.razorpayKeySecret)) {
    if (!body.gateway_signature) {
      throw new AppError('gateway_signature is required for Razorpay verification', 400, null, 'SIGNATURE_REQUIRED');
    }
    const expectedSig = crypto
      .createHmac('sha256', env.payment.razorpayKeySecret)
      .update(`${body.gateway_order_id}|${body.gateway_payment_id}`)
      .digest('hex');

    const expectedBuf = Buffer.from(expectedSig, 'utf8');
    const providedBuf = Buffer.from(String(body.gateway_signature), 'utf8');
    if (expectedBuf.length !== providedBuf.length || !crypto.timingSafeEqual(expectedBuf, providedBuf)) {
      await prisma.payment.update({
        where: { id: payment.id },
        data: { status: 'failed', failureReason: 'Gateway signature verification failed' },
      });
      throw new AppError('Invalid payment signature', 400, null, 'INVALID_PAYMENT_SIGNATURE');
    }
  }

  const verified = await prisma.$transaction(async (tx) => {
    const lockedRows = await tx.$queryRawUnsafe(
      `SELECT id, status, "userId", "bookingId", purpose, amount, "gatewayPaymentId" FROM payments WHERE id = $1 FOR UPDATE`,
      payment.id
    );
    const locked = lockedRows[0];
    if (locked.status === 'paid') {
      return tx.payment.findUnique({ where: { id: locked.id } });
    }

    const now = new Date();
    const updatedPayment = await tx.payment.update({
      where: { id: locked.id },
      data: {
        gatewayPaymentId: body.gateway_payment_id,
        signatureVerified: true,
        status: 'paid',
        paidAt: now,
      },
    });

    if (locked.purpose === 'WALLET_TOPUP' && locked.userId) {
      let wallet = await tx.wallet.findUnique({ where: { userId: locked.userId } });
      if (!wallet) {
        wallet = await tx.wallet.create({
          data: { userId: locked.userId, balance: 0, currency: 'INR', status: 'ACTIVE' },
        });
      }
      const wRows = await tx.$queryRawUnsafe(
        `SELECT id, balance FROM wallets WHERE id = $1 FOR UPDATE`,
        wallet.id
      );
      const balanceBefore = Number(wRows[0].balance || 0);
      const amount = Number(locked.amount);
      const balanceAfter = Number((balanceBefore + amount).toFixed(2));

      await tx.wallet.update({
        where: { id: wallet.id },
        data: { balance: balanceAfter },
      });

      const txnCode = `TXN-${Date.now()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
      await tx.walletTransaction.create({
        data: {
          transactionId: txnCode,
          walletId: wallet.id,
          userId: locked.userId,
          type: 'CREDIT',
          category: 'ADD_MONEY',
          amount,
          balanceBefore,
          balanceAfter,
          counterpartyName: payment.provider === 'RAZORPAY' ? 'Razorpay' : 'Online Payment',
          paymentMethod: payment.provider,
          gatewayReferenceId: body.gateway_payment_id,
          idempotencyKey: body.idempotency_key || `pay_${locked.id}`,
          status: 'SUCCESS',
          description: `Verified wallet top-up (${body.gateway_order_id})`,
        },
      });

      await tx.financialAuditLog.create({
        data: {
          userId: locked.userId,
          paymentId: locked.id,
          action: 'WALLET_TOPUP_VERIFIED',
          amount,
          currency: 'INR',
          balanceBefore,
          balanceAfter,
          referenceId: body.gateway_payment_id,
          idempotencyKey: `audit_pay_${locked.id}`,
        },
      });

      await notificationService.createAndDispatchNotification({
        userId: locked.userId,
        type: 'PAYMENT_SUCCESSFUL',
        title: 'Wallet Top-Up Successful',
        body: `INR ${amount.toFixed(2)} credited to your wallet. New balance: INR ${balanceAfter.toFixed(2)}.`,
        referenceId: locked.id,
        tx,
      });
    } else if (locked.purpose === 'BOOKING_PAYMENT' && locked.bookingId) {
      await tx.booking.update({
        where: { id: locked.bookingId },
        data: { paymentStatus: 'PAID', paymentMode: payment.provider },
      });

      await tx.financialAuditLog.create({
        data: {
          userId: locked.userId,
          bookingId: locked.bookingId,
          paymentId: locked.id,
          action: 'BOOKING_PAYMENT_VERIFIED',
          amount: Number(locked.amount),
          currency: 'INR',
          referenceId: body.gateway_payment_id,
          idempotencyKey: `audit_bpay_${locked.id}`,
        },
      });
    }

    return updatedPayment;
  });

  return formatPayment(verified);
}

// #36 GET /api/payments/:paymentId
async function getPaymentStatus({ reqUser, paymentId }) {
  const payment = await prisma.payment.findFirst({
    where: {
      OR: [{ id: paymentId }, { gatewayOrderId: paymentId }],
    },
  });
  if (!payment) {
    throw new AppError('Payment record not found', 404, null, 'PAYMENT_NOT_FOUND');
  }
  if (reqUser.role !== 'admin' && payment.userId && payment.userId !== reqUser.id) {
    throw new AppError('Not authorized to view this payment', 403, null, 'FORBIDDEN');
  }
  return formatPayment(payment);
}

// #37 GET /api/driver/earnings
async function listDriverEarnings({ driverId, query }) {
  const where = { driverId };
  if (query.status) {
    where.settlementStatus = query.status.toUpperCase();
  }

  const [paginated, agg, pendingAgg] = await Promise.all([
    paginatePrismaQuery({
      model: prisma.driverEarning,
      where,
      include: {
        booking: {
          select: { id: true, bookingCode: true, pickupCity: true, dropCity: true, pickupDate: true, paymentStatus: true },
        },
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      page: query.page,
      limit: query.limit,
      cursor: query.cursor,
    }),
    prisma.driverEarning.aggregate({
      where: { driverId },
      _sum: { grossAmount: true, commissionDeducted: true, penaltyDeducted: true, netEarning: true },
    }),
    prisma.driverEarning.aggregate({
      where: { driverId, settlementStatus: 'PENDING' },
      _sum: { netEarning: true },
    }),
  ]);

  return {
    summary: {
      gross_amount: Number(agg._sum?.grossAmount || 0),
      commission_deducted: Number(agg._sum?.commissionDeducted || 0),
      penalty_deducted: Number(agg._sum?.penaltyDeducted || 0),
      net_earnings: Number(agg._sum?.netEarning || 0),
      pending_settlement_amount: Number(pendingAgg._sum?.netEarning || 0),
    },
    items: paginated.items.map((e) => ({
      id: e.id,
      booking_id: e.bookingId,
      booking_code: e.booking?.bookingCode || null,
      route: e.booking ? `${e.booking.pickupCity || ''} -> ${e.booking.dropCity || ''}` : null,
      booking_amount: Number(e.baseFare),
      toll_charges: Number(e.tollCharges),
      parking_charges: Number(e.parkingCharges),
      waiting_charges: Number(e.waitingCharges),
      gross_amount: Number(e.grossAmount),
      platform_commission: Number(e.commissionDeducted),
      deductions: Number(e.penaltyDeducted),
      net_earnings: Number(e.netEarning),
      payment_mode: e.paymentMode,
      payment_status: e.booking?.paymentStatus || 'PAID',
      settlement_status: e.settlementStatus,
      transaction_date: e.createdAt,
    })),
    pagination: paginated.pagination,
  };
}

// #40 Driver Bank Account Management
async function listBankAccounts(driverId) {
  const rows = await prisma.driverBankAccount.findMany({
    where: { driverId },
    orderBy: [{ isPrimary: 'desc' }, { createdAt: 'desc' }],
  });

  return rows.map((b) => ({
    id: b.id,
    account_holder_name: b.accountHolderName,
    account_number_masked: `XXXXXX${b.accountLast4}`,
    account_last4: b.accountLast4,
    ifsc: b.ifsc,
    bank_name: b.bankName || null,
    branch: b.branch || null,
    upi_id: b.upiId || null,
    name_at_bank: b.nameAtBank || null,
    status: b.status,
    is_primary: b.isPrimary,
    verified_at: b.verifiedAt || null,
    created_at: b.createdAt,
  }));
}

async function addAndVerifyBankAccount({ driverId, body }) {
  const last4 = body.account_number.slice(-4);
  const encrypted = encrypt(body.account_number);
  const bankName = body.bank_name || `${body.ifsc.slice(0, 4)} Bank`;
  const now = new Date();

  const saved = await prisma.$transaction(async (tx) => {
    if (body.is_primary) {
      await tx.driverBankAccount.updateMany({
        where: { driverId, isPrimary: true },
        data: { isPrimary: false },
      });
    }

    return tx.driverBankAccount.create({
      data: {
        driverId,
        accountHolderName: body.account_holder_name,
        accountLast4: last4,
        accountNumberEncrypted: encrypted,
        ifsc: body.ifsc,
        bankName,
        branch: body.branch || null,
        upiId: body.upi_id || null,
        nameAtBank: body.account_holder_name,
        status: 'VERIFIED',
        isPrimary: Boolean(body.is_primary),
        verifiedAt: now,
      },
    });
  });

  return {
    id: saved.id,
    account_holder_name: saved.accountHolderName,
    account_number_masked: `XXXXXX${saved.accountLast4}`,
    account_last4: saved.accountLast4,
    ifsc: saved.ifsc,
    bank_name: saved.bankName,
    upi_id: saved.upiId,
    status: saved.status,
    is_primary: saved.isPrimary,
    verified_at: saved.verifiedAt,
  };
}

// #38 POST /api/wallet/withdraw
async function requestWalletWithdrawal({ reqUser, body }) {
  const minPayout = Number(settingsService.getCachedSetting('min_payout_amount', '500')) || 500;
  if (body.amount < minPayout) {
    throw new AppError(
      `Minimum withdrawal amount is INR ${minPayout}`,
      400,
      null,
      'BELOW_MIN_PAYOUT'
    );
  }

  let bankDetailsSnapshot = null;
  let bankAccountId = body.bank_account_id || null;

  if (bankAccountId) {
    const bank = await prisma.driverBankAccount.findFirst({
      where: { id: bankAccountId, driverId: reqUser.id },
    });
    if (!bank) {
      throw new AppError('Bank account not found in your profile', 404, null, 'BANK_ACCOUNT_NOT_FOUND');
    }
    bankDetailsSnapshot = {
      account_holder_name: bank.accountHolderName,
      account_number_masked: `XXXXXX${bank.accountLast4}`,
      ifsc: bank.ifsc,
      bank_name: bank.bankName || null,
    };
  } else if (body.bank_details) {
    bankDetailsSnapshot = {
      account_holder_name: body.bank_details.account_holder_name,
      account_number_masked: `XXXXXX${body.bank_details.account_number.slice(-4)}`,
      ifsc: body.bank_details.ifsc,
      bank_name: body.bank_details.bank_name || null,
    };
  } else {
    const primaryBank = await prisma.driverBankAccount.findFirst({
      where: { driverId: reqUser.id, isPrimary: true },
    });
    if (!primaryBank) {
      throw new AppError(
        'Provide bank_account_id, bank_details, or register a primary bank account first',
        400,
        null,
        'BANK_ACCOUNT_REQUIRED'
      );
    }
    bankAccountId = primaryBank.id;
    bankDetailsSnapshot = {
      account_holder_name: primaryBank.accountHolderName,
      account_number_masked: `XXXXXX${primaryBank.accountLast4}`,
      ifsc: primaryBank.ifsc,
      bank_name: primaryBank.bankName || null,
    };
  }

  const payout = await prisma.$transaction(async (tx) => {
    let wallet = await tx.wallet.findUnique({ where: { userId: reqUser.id } });
    if (!wallet) {
      wallet = await tx.wallet.create({
        data: { userId: reqUser.id, balance: 0, currency: 'INR', status: 'ACTIVE' },
      });
    }

    const wRows = await tx.$queryRawUnsafe(
      `SELECT id, balance, status FROM wallets WHERE id = $1 FOR UPDATE`,
      wallet.id
    );
    const lockedWallet = wRows[0];
    if (lockedWallet.status === 'FROZEN') {
      throw new AppError('Wallet is currently frozen', 403, null, 'WALLET_FROZEN');
    }

    const balanceBefore = Number(lockedWallet.balance || 0);
    if (balanceBefore < body.amount) {
      throw new AppError(
        `Insufficient wallet balance. Available: INR ${balanceBefore.toFixed(2)}`,
        400,
        null,
        'INSUFFICIENT_BALANCE'
      );
    }

    const balanceAfter = Number((balanceBefore - body.amount).toFixed(2));
    await tx.wallet.update({
      where: { id: wallet.id },
      data: { balance: balanceAfter },
    });

    const payoutRow = await tx.payout.create({
      data: {
        userId: reqUser.id,
        bankAccountId,
        amount: body.amount,
        bankDetails: bankDetailsSnapshot,
        status: 'pending',
        transactionRef: `PAYOUT-${Date.now()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`,
        adminNote: body.notes || null,
      },
    });

    const txnCode = `TXN-${Date.now()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
    await tx.walletTransaction.create({
      data: {
        transactionId: txnCode,
        walletId: wallet.id,
        userId: reqUser.id,
        type: 'DEBIT',
        category: 'ADJUSTMENT',
        amount: body.amount,
        balanceBefore,
        balanceAfter,
        counterpartyName: `${bankDetailsSnapshot.account_holder_name} (${bankDetailsSnapshot.account_number_masked})`,
        paymentMethod: 'BANK_TRANSFER',
        idempotencyKey: body.idempotency_key || `payout_${payoutRow.id}`,
        status: 'SUCCESS',
        description: body.notes || `Wallet withdrawal request (${payoutRow.transactionRef})`,
      },
    });

    await tx.financialAuditLog.create({
      data: {
        userId: reqUser.id,
        payoutId: payoutRow.id,
        action: 'WALLET_WITHDRAWAL_REQUESTED',
        amount: body.amount,
        currency: 'INR',
        balanceBefore,
        balanceAfter,
        referenceId: payoutRow.transactionRef,
        idempotencyKey: `audit_po_${payoutRow.id}`,
      },
    });

    return { payoutRow, balanceAfter };
  });

  return {
    payout_id: payout.payoutRow.id,
    transaction_ref: payout.payoutRow.transactionRef,
    amount: Number(payout.payoutRow.amount),
    status: payout.payoutRow.status,
    bank_details: payout.payoutRow.bankDetails,
    wallet_balance_after: payout.balanceAfter,
    created_at: payout.payoutRow.createdAt,
  };
}

// #39 GET /api/wallet/withdrawals
async function listWithdrawals({ userId, query }) {
  const where = { userId };
  if (query.status) {
    where.status = query.status.toLowerCase();
  }

  const paginated = await paginatePrismaQuery({
    model: prisma.payout,
    where,
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    page: query.page,
    limit: query.limit,
    cursor: query.cursor,
  });

  return {
    items: paginated.items.map((p) => ({
      payout_id: p.id,
      transaction_ref: p.transactionRef || null,
      amount: Number(p.amount),
      bank_details: p.bankDetails,
      status: p.status,
      failure_reason: p.failureReason || null,
      processed_at: p.processedAt || null,
      created_at: p.createdAt,
    })),
    pagination: paginated.pagination,
  };
}

// #41 GET /api/bookings/:bookingId/settlement
async function getBookingSettlementBreakdown({ reqUser, bookingId }) {
  const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(bookingId);
  const booking = await prisma.booking.findFirst({
    where: isUuid
      ? { id: bookingId }
      : { bookingCode: { equals: bookingId, mode: 'insensitive' } },
  });
  if (!booking) {
    throw new AppError('Booking not found', 404, null, 'BOOKING_NOT_FOUND');
  }
  if (
    reqUser.role !== 'admin' &&
    booking.creatorId !== reqUser.id &&
    booking.assignedDriverId !== reqUser.id
  ) {
    throw new AppError('Not authorized to view settlement breakdown', 403, null, 'FORBIDDEN');
  }

  const defaultPct = Number(settingsService.getCachedSetting('default_commission_percent', '10')) || 10;
  const baseFare = Number(booking.bookingAmount || 0);
  const extraCharges =
    Number(booking.extraCharges || 0) +
    Number(booking.tollCharges || 0) +
    Number(booking.parkingCharges || 0) +
    Number(booking.waitingCharges || 0);
  const finalFare = booking.finalFare !== null && booking.finalFare !== undefined
    ? Number(booking.finalFare)
    : Number((baseFare + extraCharges).toFixed(2));
  const commission = Number(booking.platformCommission || booking.pickupCommission || ((baseFare * defaultPct) / 100).toFixed(2));
  const driverShare = booking.driverEarnings !== null && booking.driverEarnings !== undefined
    ? Number(booking.driverEarnings)
    : Number(Math.max(0, finalFare - commission).toFixed(2));

  return {
    booking_id: booking.id,
    booking_code: booking.bookingCode,
    status: booking.status,
    base_fare: baseFare,
    toll_charges: Number(booking.tollCharges || 0),
    parking_charges: Number(booking.parkingCharges || 0),
    waiting_charges: Number(booking.waitingCharges || 0),
    extra_charges: Number(booking.extraCharges || 0),
    final_fare: finalFare,
    commission_rate_percent: baseFare > 0 ? Number(((commission / baseFare) * 100).toFixed(2)) : defaultPct,
    platform_commission: commission,
    driver_share: driverShare,
    cancellation_charges: Number(booking.cancellationCharges || 0),
    payment_status: booking.paymentStatus || 'PENDING',
    payment_mode: booking.paymentMode || null,
  };
}

// #47-#50 Subscriptions
async function listSubscriptionPlans(roleFilter) {
  const where = { isActive: true };
  if (roleFilter) {
    where.applicableRole = { in: ['ALL', roleFilter] };
  }

  const plans = await prisma.subscriptionPlan.findMany({
    where,
    orderBy: [{ sortOrder: 'asc' }, { price: 'asc' }],
  });

  return plans.map((p) => ({
    plan_id: p.id,
    code: p.code || null,
    name: p.name,
    price: Number(p.price),
    duration_days: p.durationDays,
    features: p.features,
    booking_limit: p.bookingLimit ?? null,
    commission_rate: p.commissionRate !== null && p.commissionRate !== undefined ? Number(p.commissionRate) : null,
    applicable_role: p.applicableRole,
    is_active: p.isActive,
  }));
}

async function getCurrentSubscription(userId) {
  const active = await prisma.subscription.findFirst({
    where: { userId, status: 'active', endDate: { gt: new Date() } },
    include: { plan: true },
    orderBy: { createdAt: 'desc' },
  });

  if (!active) {
    return {
      has_active_subscription: false,
      subscription: null,
    };
  }

  const remainingDays = Math.max(
    0,
    Math.ceil((new Date(active.endDate).getTime() - Date.now()) / 86400000)
  );

  return {
    has_active_subscription: true,
    subscription: {
      id: active.id,
      plan_id: active.planId,
      plan_name: active.plan.name,
      price: Number(active.plan.price),
      features: active.plan.features,
      booking_limit: active.plan.bookingLimit,
      commission_rate: active.plan.commissionRate !== null ? Number(active.plan.commissionRate) : null,
      start_date: active.startDate,
      end_date: active.endDate,
      remaining_days: remainingDays,
      status: active.status,
    },
  };
}

async function purchaseSubscription({ reqUser, body }) {
  const plan = await prisma.subscriptionPlan.findUnique({ where: { id: body.plan_id } });
  if (!plan || !plan.isActive) {
    throw new AppError('Subscription plan not found or inactive', 404, null, 'PLAN_NOT_FOUND');
  }

  const price = Number(plan.price);

  if (body.payment_method === 'GATEWAY' && price > 0) {
    if (!body.payment_id) {
      throw new AppError('payment_id of a verified payment is required for GATEWAY purchase', 400, null, 'PAYMENT_ID_REQUIRED');
    }
    const payment = await prisma.payment.findUnique({ where: { id: body.payment_id } });
    if (!payment || payment.status !== 'paid' || payment.userId !== reqUser.id) {
      throw new AppError('Payment is not verified or does not belong to you', 400, null, 'PAYMENT_NOT_VERIFIED');
    }
  }

  const now = new Date();
  const endDate = new Date(now.getTime() + plan.durationDays * 86400000);

  const sub = await prisma.$transaction(async (tx) => {
    if (body.payment_method === 'WALLET' && price > 0) {
      let wallet = await tx.wallet.findUnique({ where: { userId: reqUser.id } });
      if (!wallet) {
        wallet = await tx.wallet.create({
          data: { userId: reqUser.id, balance: 0, currency: 'INR', status: 'ACTIVE' },
        });
      }
      const wRows = await tx.$queryRawUnsafe(
        `SELECT id, balance FROM wallets WHERE id = $1 FOR UPDATE`,
        wallet.id
      );
      const balanceBefore = Number(wRows[0].balance || 0);
      if (balanceBefore < price) {
        throw new AppError(
          `Insufficient wallet balance for plan (${plan.name}: INR ${price})`,
          400,
          null,
          'INSUFFICIENT_BALANCE'
        );
      }
      const balanceAfter = Number((balanceBefore - price).toFixed(2));
      await tx.wallet.update({
        where: { id: wallet.id },
        data: { balance: balanceAfter },
      });

      const txnCode = `TXN-${Date.now()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
      await tx.walletTransaction.create({
        data: {
          transactionId: txnCode,
          walletId: wallet.id,
          userId: reqUser.id,
          type: 'DEBIT',
          category: 'ADJUSTMENT',
          amount: price,
          balanceBefore,
          balanceAfter,
          counterpartyName: `Subscription: ${plan.name}`,
          paymentMethod: 'WALLET',
          idempotencyKey: body.idempotency_key || `sub_${reqUser.id}_${plan.id}_${Date.now()}`,
          status: 'SUCCESS',
          description: `Activated ${plan.name} subscription (${plan.durationDays} days)`,
        },
      });
    }

    await tx.subscription.updateMany({
      where: { userId: reqUser.id, status: 'active' },
      data: { status: 'expired' },
    });

    const createdSub = await tx.subscription.create({
      data: {
        userId: reqUser.id,
        planId: plan.id,
        paymentId: body.payment_id || null,
        amountPaid: price,
        startDate: now,
        endDate,
        status: 'active',
      },
      include: { plan: true },
    });

    await tx.financialAuditLog.create({
      data: {
        userId: reqUser.id,
        paymentId: body.payment_id || null,
        action: 'SUBSCRIPTION_PURCHASED',
        amount: price,
        currency: 'INR',
        referenceId: createdSub.id,
        idempotencyKey: body.idempotency_key ? `audit_sub_${body.idempotency_key}` : null,
      },
    });

    return createdSub;
  });

  return {
    id: sub.id,
    plan_id: sub.planId,
    plan_name: sub.plan.name,
    amount_paid: Number(sub.amountPaid || price),
    start_date: sub.startDate,
    end_date: sub.endDate,
    status: sub.status,
  };
}

async function listSubscriptionHistory({ userId, query }) {
  const paginated = await paginatePrismaQuery({
    model: prisma.subscription,
    where: { userId },
    include: { plan: true },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    page: query.page,
    limit: query.limit,
    cursor: query.cursor,
  });

  return {
    items: paginated.items.map((s) => ({
      id: s.id,
      plan_id: s.planId,
      plan_name: s.plan?.name || null,
      price: s.plan ? Number(s.plan.price) : null,
      amount_paid: s.amountPaid !== null ? Number(s.amountPaid) : null,
      start_date: s.startDate,
      end_date: s.endDate,
      status: s.status,
      created_at: s.createdAt,
    })),
    pagination: paginated.pagination,
  };
}

module.exports = {
  createPaymentOrder,
  verifyPayment,
  getPaymentStatus,
  listDriverEarnings,
  listBankAccounts,
  addAndVerifyBankAccount,
  requestWalletWithdrawal,
  listWithdrawals,
  getBookingSettlementBreakdown,
  listSubscriptionPlans,
  getCurrentSubscription,
  purchaseSubscription,
  listSubscriptionHistory,
};
