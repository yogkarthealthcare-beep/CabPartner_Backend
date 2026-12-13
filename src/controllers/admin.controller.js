const crypto = require('crypto');
const prisma = require('../config/database');
const AppError = require('../utils/AppError');
const asyncHandler = require('../middlewares/asyncHandler');
const { sendSuccess } = require('../utils/response');
const { paginatePrismaQuery } = require('../utils/pagination');
const notificationService = require('../services/notification.service');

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

module.exports = {
  listDrivers,
  updateDriverStatus,
  listWithdrawals,
  reviewWithdrawal
};
