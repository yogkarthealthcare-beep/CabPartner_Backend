const dayjs = require('dayjs');
const customParseFormat = require('dayjs/plugin/customParseFormat');
const utc = require('dayjs/plugin/utc');
const timezone = require('dayjs/plugin/timezone');
const AppError = require('./AppError');

dayjs.extend(customParseFormat);
dayjs.extend(utc);
dayjs.extend(timezone);

const DEFAULT_FORMATS = {
  date: 'DD-MM-YYYY',
  time: 'HH:mm',
  datetime: 'DD-MM-YYYY HH:mm'
};

const SETTING_KEYS = {
  date: 'date_format',
  time: 'time_format',
  datetime: 'datetime_format'
};

function getSettingsService() {
  // Lazy require avoids circular dependency during startup
  return require('../services/settings.service');
}

function getFormatForType(type = 'datetime') {
  const settings = getSettingsService();
  const key = SETTING_KEYS[type] || SETTING_KEYS.datetime;
  const fallback = DEFAULT_FORMATS[type] || DEFAULT_FORMATS.datetime;
  return settings.getCachedSetting(key, fallback);
}

function getConfiguredTimezone() {
  const settings = getSettingsService();
  return settings.getCachedSetting('timezone', 'Asia/Kolkata');
}

/**
 * Parse a user-supplied date/time string strictly against the configured format
 * and interpret it in the configured timezone, returning a JS Date (stored in PG as timestamp).
 */
function parseUserDate(str, type = 'datetime') {
  if (typeof str !== 'string' || !str.trim()) {
    const expected = getFormatForType(type);
    throw new AppError(`Invalid ${type} input. Expected format: ${expected}`, 400);
  }

  const trimmed = str.trim();
  const format = getFormatForType(type);
  const tz = getConfiguredTimezone();

  const strictParsed = dayjs(trimmed, format, true);
  if (!strictParsed.isValid()) {
    throw new AppError(`Invalid ${type} format. Expected format: ${format}`, 400);
  }

  let zoned;
  if (type === 'time') {
    const todayInTz = dayjs().tz(tz).format('YYYY-MM-DD');
    zoned = dayjs.tz(`${todayInTz} ${strictParsed.format('HH:mm:ss')}`, 'YYYY-MM-DD HH:mm:ss', tz);
  } else if (type === 'date') {
    zoned = dayjs.tz(`${strictParsed.format('YYYY-MM-DD')} 00:00:00`, 'YYYY-MM-DD HH:mm:ss', tz);
  } else {
    zoned = dayjs.tz(strictParsed.format('YYYY-MM-DD HH:mm:ss'), 'YYYY-MM-DD HH:mm:ss', tz);
  }

  if (!zoned.isValid()) {
    throw new AppError(`Invalid ${type} value. Expected format: ${format}`, 400);
  }

  return zoned.toDate();
}

/**
 * Format a JS Date (from PostgreSQL or runtime) into the configured timezone & format.
 */
function formatUserDate(date, type = 'datetime') {
  if (date === null || date === undefined) return null;
  const parsed = date instanceof Date ? date : new Date(date);
  if (Number.isNaN(parsed.getTime())) return null;

  const format = getFormatForType(type);
  const tz = getConfiguredTimezone();
  return dayjs(parsed).tz(tz).format(format);
}

module.exports = {
  parseUserDate,
  formatUserDate,
  getFormatForType,
  getConfiguredTimezone
};
