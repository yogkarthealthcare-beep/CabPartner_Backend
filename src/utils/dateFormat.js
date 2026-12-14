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
 * Parse a user-supplied date/time string against the configured format as well
 * as standard ISO/common formats (so mobile/web clients sending YYYY-MM-DD or
 * DD-MM-YYYY both succeed) and interpret it in the configured timezone.
 */
function parseUserDate(str, type = 'datetime') {
  if (typeof str !== 'string' || !str.trim()) {
    const expected = getFormatForType(type);
    throw new AppError(`Invalid ${type} input. Expected format: ${expected}`, 400);
  }

  const trimmed = str.trim();
  const format = getFormatForType(type);
  const tz = getConfiguredTimezone();

  const candidateFormats = Array.from(
    new Set(
      type === 'time'
        ? [format, 'HH:mm', 'HH:mm:ss', 'hh:mm A', 'h:mm A']
        : type === 'date'
          ? [format, 'DD-MM-YYYY', 'YYYY-MM-DD', 'DD/MM/YYYY', 'YYYY/MM/DD']
          : [
              format,
              'DD-MM-YYYY HH:mm',
              'DD-MM-YYYY HH:mm:ss',
              'YYYY-MM-DD HH:mm',
              'YYYY-MM-DD HH:mm:ss',
              'YYYY-MM-DDTHH:mm:ss',
              'YYYY-MM-DDTHH:mm',
              'YYYY-MM-DD',
              'DD-MM-YYYY'
            ]
    )
  );

  let strictParsed = null;
  for (const fmt of candidateFormats) {
    const candidate = dayjs(trimmed, fmt, true);
    if (candidate.isValid()) {
      strictParsed = candidate;
      break;
    }
  }

  if (!strictParsed && type !== 'time' && /^\d{4}-\d{2}-\d{2}T/.test(trimmed)) {
    const isoDate = new Date(trimmed);
    if (!Number.isNaN(isoDate.getTime())) {
      if (type === 'datetime') return isoDate;
      strictParsed = dayjs(isoDate).tz(tz);
    }
  }

  if (!strictParsed || !strictParsed.isValid()) {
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
