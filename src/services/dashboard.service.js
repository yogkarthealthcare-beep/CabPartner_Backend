const dayjs = require('dayjs');
const utc = require('dayjs/plugin/utc');
const timezone = require('dayjs/plugin/timezone');
const prisma = require('../config/database');
const settingsService = require('./settings.service');
const { formatBooking } = require('./booking.service');
const { getDriverSubscriptionSummary } = require('../utils/driverAccess');
const { parseBookingDateInput } = require('../validators/booking.validator');

dayjs.extend(utc);
dayjs.extend(timezone);

function resolveRangeBounds(range, fromDateStr, toDateStr) {
  const tz = settingsService.getCachedSetting('timezone', 'Asia/Kolkata');
  const nowTz = dayjs().tz(tz);

  if (range === 'TODAY') {
    return {
      gte: nowTz.startOf('day').toDate(),
      lte: nowTz.endOf('day').toDate(),
    };
  }
  if (range === 'THIS_WEEK') {
    return {
      gte: nowTz.startOf('week').toDate(),
      lte: nowTz.endOf('day').toDate(),
    };
  }
  if (range === 'THIS_MONTH') {
    return {
      gte: nowTz.startOf('month').toDate(),
      lte: nowTz.endOf('day').toDate(),
    };
  }
  if (range === 'CUSTOM' && (fromDateStr || toDateStr)) {
    const bounds = {};
    if (fromDateStr) bounds.gte = parseBookingDateInput(fromDateStr, 'from_date');
    if (toDateStr) {
      const end = parseBookingDateInput(toDateStr, 'to_date');
      end.setHours(23, 59, 59, 999);
      bounds.lte = end;
    }
    return Object.keys(bounds).length > 0 ? bounds : null;
  }

  return null;
}

// #24 GET /api/agent/dashboard
async function getAgentDashboard(agentId, query) {
  const tz = settingsService.getCachedSetting('timezone', 'Asia/Kolkata');
  const todayStart = dayjs().tz(tz).startOf('day').toDate();
  const todayEnd = dayjs().tz(tz).endOf('day').toDate();
  const rangeBounds = resolveRangeBounds(query.range, query.from_date, query.to_date);

  const baseWhere = {
    creatorId: agentId,
    ...(rangeBounds ? { createdAt: rangeBounds } : {}),
  };

  const [
    groupedCounts,
    todayBookings,
    pendingApplications,
    pendingAgreements,
    aggAmounts,
    wallet,
    agentUser,
    recentBookings,
  ] = await Promise.all([
    prisma.booking.groupBy({
      by: ['status'],
      where: baseWhere,
      _count: { _all: true },
    }),
    prisma.booking.count({
      where: {
        creatorId: agentId,
        createdAt: { gte: todayStart, lte: todayEnd },
      },
    }),
    prisma.bookingDriverSelection.count({
      where: {
        status: 'PENDING_APPROVAL',
        booking: { creatorId: agentId },
      },
    }),
    prisma.agreement.count({
      where: {
        mutuallyAgreed: false,
        booking: { creatorId: agentId },
      },
    }),
    prisma.booking.aggregate({
      where: {
        ...baseWhere,
        status: { notIn: ['CANCELLED', 'cancelled', 'DRAFT'] },
      },
      _sum: {
        bookingAmount: true,
        pickupCommission: true,
        platformCommission: true,
      },
    }),
    prisma.wallet.findUnique({ where: { userId: agentId }, select: { balance: true } }),
    prisma.user.findUnique({
      where: { id: agentId },
      select: { verificationStatus: true, accountStatus: true },
    }),
    prisma.booking.findMany({
      where: baseWhere,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: 5,
    }),
  ]);

  let totalBookings = 0;
  let openBookings = 0;
  let confirmedBookings = 0;
  let activeTrips = 0;
  let completedBookings = 0;
  let cancelledBookings = 0;

  for (const row of groupedCounts) {
    const count = row._count._all;
    totalBookings += count;
    if (['DRAFT', 'PUBLISHED', 'open', 'chatStarted', 'negotiating', 'mutuallyAgreed'].includes(row.status)) {
      openBookings += count;
    } else if (['DRIVER_APPROVED', 'CONFIRMED', 'confirmed'].includes(row.status)) {
      confirmedBookings += count;
    } else if (['ARRIVED', 'STARTED', 'started'].includes(row.status)) {
      activeTrips += count;
    } else if (['COMPLETED', 'completed'].includes(row.status)) {
      completedBookings += count;
    } else if (['CANCELLED', 'cancelled'].includes(row.status)) {
      cancelledBookings += count;
    }
  }

  return {
    range: query.range || 'ALL',
    total_bookings: totalBookings,
    today_bookings: todayBookings,
    open_bookings: openBookings,
    confirmed_bookings: confirmedBookings,
    active_trips: activeTrips,
    completed_bookings: completedBookings,
    cancelled_bookings: cancelledBookings,
    pending_driver_applications: pendingApplications,
    pending_agreements_count: pendingAgreements,
    verification_status: agentUser?.verificationStatus || 'pending',
    account_status: agentUser?.accountStatus || 'APPROVED',
    total_booking_amount: Number(aggAmounts._sum?.bookingAmount || 0),
    total_commission: Number(
      Number(aggAmounts._sum?.pickupCommission || 0) +
        Number(aggAmounts._sum?.platformCommission || 0)
    ),
    wallet_balance: Number(wallet?.balance || 0),
    recent_bookings: recentBookings.map(formatBooking),
  };
}

// #25 GET /api/driver/dashboard
async function getDriverDashboard(driverId, query) {
  const tz = settingsService.getCachedSetting('timezone', 'Asia/Kolkata');
  const todayStart = dayjs().tz(tz).startOf('day').toDate();
  const monthStart = dayjs().tz(tz).startOf('month').toDate();
  const rangeBounds = resolveRangeBounds(query.range, query.from_date, query.to_date);

  const tripWhere = {
    assignedDriverId: driverId,
    ...(rangeBounds ? { createdAt: rangeBounds } : {}),
  };

  const [
    driver,
    subSummary,
    availableBookings,
    tripCounts,
    todayEarningAgg,
    monthEarningAgg,
    totalEarningAgg,
    pendingPaymentAgg,
    pendingAgreementsCount,
    receivedLinksCount,
    wallet,
    vehicleCount,
    recentTrips,
  ] = await Promise.all([
    prisma.user.findUnique({
      where: { id: driverId },
      select: {
        id: true,
        isOnline: true,
        isAvailable: true,
        verificationStatus: true,
        accountStatus: true,
      },
    }),
    getDriverSubscriptionSummary(driverId),
    prisma.booking.count({
      where: {
        assignedDriverId: null,
        status: { in: ['PUBLISHED', 'open'] },
      },
    }),
    prisma.booking.groupBy({
      by: ['status'],
      where: tripWhere,
      _count: { _all: true },
    }),
    prisma.driverEarning.aggregate({
      where: { driverId, createdAt: { gte: todayStart } },
      _sum: { netEarning: true },
    }),
    prisma.driverEarning.aggregate({
      where: { driverId, createdAt: { gte: monthStart } },
      _sum: { netEarning: true },
    }),
    prisma.driverEarning.aggregate({
      where: { driverId },
      _sum: { netEarning: true },
    }),
    prisma.driverEarning.aggregate({
      where: { driverId, settlementStatus: 'PENDING' },
      _sum: { netEarning: true },
    }),
    prisma.agreement.count({
      where: { driverId, mutuallyAgreed: false },
    }),
    prisma.payment.count({
      where: {
        userId: driverId,
        purpose: 'BOOKING_PAYMENT',
        linkStatus: 'ACTIVE',
        status: 'pending',
        expiresAt: { gt: new Date() },
      },
    }),
    prisma.wallet.findUnique({ where: { userId: driverId }, select: { balance: true } }),
    prisma.vehicle.count({ where: { driverId, isActive: true } }),
    prisma.booking.findMany({
      where: tripWhere,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: 5,
    }),
  ]);

  let assignedTrips = 0;
  let upcomingTrips = 0;
  let activeTrips = 0;
  let completedTrips = 0;
  let cancelledTrips = 0;

  for (const row of tripCounts) {
    const count = row._count._all;
    assignedTrips += count;
    if (['DRIVER_APPROVED', 'CONFIRMED', 'confirmed'].includes(row.status)) {
      upcomingTrips += count;
    } else if (['ARRIVED', 'STARTED', 'started'].includes(row.status)) {
      activeTrips += count;
    } else if (['COMPLETED', 'completed'].includes(row.status)) {
      completedTrips += count;
    } else if (['CANCELLED', 'cancelled'].includes(row.status)) {
      cancelledTrips += count;
    }
  }

  return {
    range: query.range || 'ALL',
    available_bookings: availableBookings,
    assigned_trips: assignedTrips,
    upcoming_trips: upcomingTrips,
    active_trips: activeTrips,
    completed_trips: completedTrips,
    cancelled_trips: cancelledTrips,
    today_earnings: Number(todayEarningAgg._sum?.netEarning || 0),
    monthly_earnings: Number(monthEarningAgg._sum?.netEarning || 0),
    total_earnings: Number(totalEarningAgg._sum?.netEarning || 0),
    wallet_balance: Number(wallet?.balance || 0),
    pending_payments: Number(pendingPaymentAgg._sum?.netEarning || 0),
    is_online: Boolean(driver?.isOnline),
    is_available: Boolean(driver?.isAvailable),
    kyc_status: driver?.verificationStatus || 'pending',
    verification_status: driver?.verificationStatus || 'pending',
    account_status: driver?.accountStatus || 'PENDING_REVIEW',
    subscription_status: subSummary.has_active_subscription ? 'ACTIVE' : 'INACTIVE',
    has_active_subscription: subSummary.has_active_subscription,
    pending_agreements_count: pendingAgreementsCount,
    received_booking_links_count: receivedLinksCount,
    vehicle_count: vehicleCount,
    recent_trips: recentTrips.map(formatBooking),
  };
}

module.exports = {
  getAgentDashboard,
  getDriverDashboard,
};
