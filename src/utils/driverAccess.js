const prisma = require('../config/database');
const { getAccountPermissions } = require('./accountPermissions');

async function getDriverSubscriptionSummary(userId, client = prisma) {
  if (!userId) {
    return { has_active_subscription: false, subscription: null };
  }
  const active = await client.subscription.findFirst({
    where: {
      userId,
      status: 'active',
      endDate: { gt: new Date() },
    },
    include: { plan: true },
    orderBy: { createdAt: 'desc' },
  });

  if (!active) {
    return { has_active_subscription: false, subscription: null };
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
      plan_name: active.plan?.name || null,
      price: active.plan ? Number(active.plan.price) : null,
      commission_rate:
        active.plan?.commissionRate !== null && active.plan?.commissionRate !== undefined
          ? Number(active.plan.commissionRate)
          : null,
      start_date: active.startDate,
      end_date: active.endDate,
      remaining_days: remainingDays,
      status: active.status,
    },
  };
}

async function evaluateDriverMarketplaceAccess(user, client = prisma) {
  if (!user) {
    return {
      is_active_driver: false,
      can_view_private_details: false,
      has_active_subscription: false,
      subscription: null,
      reason_code: 'AUTH_REQUIRED',
      reason_message: 'Authentication is required.',
    };
  }

  if (user.role !== 'driver') {
    return {
      is_active_driver: true,
      can_view_private_details: true,
      has_active_subscription: true,
      subscription: null,
      reason_code: null,
      reason_message: null,
    };
  }

  const subSummary = await getDriverSubscriptionSummary(user.id, client);
  const permissions = getAccountPermissions(user);

  if (user.isDeleted || user.isInactive || user.accountStatus !== 'APPROVED') {
    return {
      is_active_driver: false,
      can_view_private_details: false,
      has_active_subscription: subSummary.has_active_subscription,
      subscription: subSummary.subscription,
      reason_code: 'DRIVER_INACTIVE',
      reason_message:
        `Driver account is ${permissions.effective_account_status}. Approved active account is required to view private booking details.`,
    };
  }

  if (!subSummary.has_active_subscription) {
    return {
      is_active_driver: false,
      can_view_private_details: false,
      has_active_subscription: false,
      subscription: null,
      reason_code: 'SUBSCRIPTION_REQUIRED',
      reason_message:
        'An active subscription plan is required to view private booking details and accept bookings.',
    };
  }

  return {
    is_active_driver: true,
    can_view_private_details: true,
    has_active_subscription: true,
    subscription: subSummary.subscription,
    reason_code: null,
    reason_message: null,
  };
}

module.exports = {
  getDriverSubscriptionSummary,
  evaluateDriverMarketplaceAccess,
};
