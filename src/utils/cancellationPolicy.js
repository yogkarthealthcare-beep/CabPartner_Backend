const dayjs = require('dayjs');
const utc = require('dayjs/plugin/utc');
const timezone = require('dayjs/plugin/timezone');
const settingsService = require('../services/settings.service');

dayjs.extend(utc);
dayjs.extend(timezone);

function getTimezone() {
  return settingsService.getCachedSetting('timezone', 'Asia/Kolkata');
}

function getMonthKey(date = new Date()) {
  return dayjs(date).tz(getTimezone()).format('YYYY-MM');
}

function combinePickupTimestamp(pickupDate, bookingTime) {
  if (!pickupDate) return null;
  const tz = getTimezone();
  const dateYmd = dayjs(pickupDate).tz(tz).format('YYYY-MM-DD');
  const timeMatch = /^\s*(\d{1,2}):(\d{2})/.exec(String(bookingTime || ''));
  if (!timeMatch) {
    return dayjs.tz(`${dateYmd} 09:00:00`, 'YYYY-MM-DD HH:mm:ss', tz).toDate();
  }
  const hh = String(Math.min(23, Math.max(0, Number(timeMatch[1])))).padStart(2, '0');
  const mm = String(Math.min(59, Math.max(0, Number(timeMatch[2])))).padStart(2, '0');
  return dayjs.tz(`${dateYmd} ${hh}:${mm}:00`, 'YYYY-MM-DD HH:mm:ss', tz).toDate();
}

function getPolicyConfig() {
  const gt24hPct = Number(settingsService.getCachedSetting('agent_penalty_gt24h_percent', '10'));
  const between6And24hPct = Number(
    settingsService.getCachedSetting('agent_penalty_6_to_24h_percent', '25')
  );
  const lt6hPct = Number(settingsService.getCachedSetting('agent_penalty_lt6h_percent', '50'));
  const monthlyCancelLimit = Number(
    settingsService.getCachedSetting('monthly_cancel_block_threshold', '3')
  );
  return {
    gt24hPct: Number.isFinite(gt24hPct) ? gt24hPct : 10,
    between6And24hPct: Number.isFinite(between6And24hPct) ? between6And24hPct : 25,
    lt6hPct: Number.isFinite(lt6hPct) ? lt6hPct : 50,
    monthlyCancelLimit: Number.isFinite(monthlyCancelLimit) ? monthlyCancelLimit : 3
  };
}

/**
 * Compute tiered agent cancellation penalty as a % of pickup commission
 * based on remaining time until scheduled pickup.
 */
function computeAgentPenalty({ booking, now = new Date() }) {
  if (!booking?.assignedDriverId) {
    return {
      penaltyAmount: 0,
      penaltyPercent: 0,
      hoursUntilPickup: null,
      tierLabel: 'UNASSIGNED_NO_PENALTY'
    };
  }

  const commissionBase = Number(
    booking.pickupCommission ?? booking.platformCommission ?? booking.bookingAmount ?? 0
  );
  if (!Number.isFinite(commissionBase) || commissionBase <= 0) {
    return {
      penaltyAmount: 0,
      penaltyPercent: 0,
      hoursUntilPickup: null,
      tierLabel: 'ZERO_COMMISSION'
    };
  }

  const cfg = getPolicyConfig();
  const pickupAt = combinePickupTimestamp(booking.pickupDate, booking.bookingTime);
  const hoursUntilPickup = pickupAt
    ? Number(((pickupAt.getTime() - now.getTime()) / 3600000).toFixed(2))
    : 48;

  let penaltyPercent = cfg.gt24hPct;
  let tierLabel = 'GT_24H';
  if (hoursUntilPickup < 6) {
    penaltyPercent = cfg.lt6hPct;
    tierLabel = 'LT_6H';
  } else if (hoursUntilPickup <= 24) {
    penaltyPercent = cfg.between6And24hPct;
    tierLabel = '6H_TO_24H';
  }

  const penaltyAmount = Number(((commissionBase * penaltyPercent) / 100).toFixed(2));
  return {
    penaltyAmount,
    penaltyPercent,
    hoursUntilPickup,
    tierLabel
  };
}

module.exports = {
  getMonthKey,
  getPolicyConfig,
  combinePickupTimestamp,
  computeAgentPenalty
};
