const { z } = require('zod');
const dayjs = require('dayjs');
const customParseFormat = require('dayjs/plugin/customParseFormat');
const utc = require('dayjs/plugin/utc');
const timezone = require('dayjs/plugin/timezone');
const AppError = require('../utils/AppError');
const settingsService = require('../services/settings.service');

dayjs.extend(customParseFormat);
dayjs.extend(utc);
dayjs.extend(timezone);

const TRIP_TYPES = ['ONE_WAY', 'ROUND_TRIP', 'LOCAL', 'AIRPORT_TRANSFER', 'MULTI_DAY'];
const WORKFLOW_STATUSES = ['DRAFT', 'PUBLISHED', 'SUBMITTED', 'CANCELLED', 'COMPLETED'];

function normalizeTripTypeValue(val) {
  if (val === undefined || val === null || val === '') return undefined;
  let normalized = String(val).trim().toUpperCase().replace(/[\s-]+/g, '_');
  if (normalized === 'ONEWAY') normalized = 'ONE_WAY';
  if (normalized === 'ROUNDTRIP') normalized = 'ROUND_TRIP';
  if (!TRIP_TYPES.includes(normalized)) {
    throw new AppError(`Invalid trip_type. Supported values: ${TRIP_TYPES.join(', ')}`, 400);
  }
  return normalized;
}

function normalizeAcRequiredValue(val) {
  if (val === undefined || val === null || val === '') return undefined;
  if (typeof val === 'boolean') return val;
  const normalized = String(val).trim().toUpperCase().replace(/[\s-]+/g, '_');
  if (['AC', 'TRUE', '1', 'YES'].includes(normalized)) return true;
  if (['NON_AC', 'FALSE', '0', 'NO'].includes(normalized)) return false;
  throw new AppError('Invalid ac_required value. Use true/false or "AC"/"NON_AC"', 400);
}

function normalizeLuggageCountValue(val) {
  if (val === undefined || val === null || val === '') return undefined;
  if (typeof val === 'string' && val.trim() === '6+') return 6;
  const num = Number(val);
  if (!Number.isInteger(num) || num < 0 || num > 50) {
    throw new AppError('Invalid luggage_count. Must be an integer from 0 upwards (e.g. 0..6)', 400);
  }
  return num;
}

function normalizeStatusValue(val) {
  if (val === undefined || val === null || val === '') return undefined;
  const upper = String(val).trim().toUpperCase();
  if (!WORKFLOW_STATUSES.includes(upper)) {
    throw new AppError(
      'Invalid status. Supported values: DRAFT, PUBLISHED, SUBMITTED, CANCELLED, COMPLETED',
      400
    );
  }
  return upper === 'SUBMITTED' ? 'PUBLISHED' : upper;
}

function parseBookingDateInput(input, fieldName = 'booking_date') {
  if (input === undefined || input === null || input === '') return undefined;
  if (typeof input !== 'string') {
    throw new AppError(`Invalid ${fieldName}. Provide a date string such as YYYY-MM-DD`, 400);
  }

  const trimmed = input.trim();
  const tz = settingsService.getCachedSetting('timezone', 'Asia/Kolkata');
  const configuredDateFormat = settingsService.getCachedSetting('date_format', 'DD-MM-YYYY');
  const configuredDateTimeFormat = settingsService.getCachedSetting(
    'datetime_format',
    'DD-MM-YYYY HH:mm'
  );

  const formats = [
    'YYYY-MM-DD',
    'YYYY-MM-DD HH:mm',
    'YYYY-MM-DD HH:mm:ss',
    configuredDateFormat,
    configuredDateTimeFormat
  ];

  for (const fmt of formats) {
    const parsed = dayjs(trimmed, fmt, true);
    if (parsed.isValid()) {
      const hasTime = fmt.includes('HH:mm');
      const localStr = hasTime
        ? parsed.format('YYYY-MM-DD HH:mm:ss')
        : `${parsed.format('YYYY-MM-DD')} 00:00:00`;
      const zoned = dayjs.tz(localStr, 'YYYY-MM-DD HH:mm:ss', tz);
      if (zoned.isValid()) {
        return zoned.toDate();
      }
    }
  }

  // Fallback for full ISO timestamps (e.g., 2026-12-15T09:30:00Z)
  if (/^\d{4}-\d{2}-\d{2}T/.test(trimmed)) {
    const isoDate = new Date(trimmed);
    if (!Number.isNaN(isoDate.getTime())) {
      return isoDate;
    }
  }

  throw new AppError(
    `Invalid ${fieldName} format. Expected YYYY-MM-DD (or ${configuredDateFormat})`,
    400
  );
}

const optionalNonEmptyStr = z.string().trim().min(1).max(255).optional();
const optionalTextStr = z.string().trim().max(1000).optional();
const optionalNum = z.preprocess(
  (v) => (v === '' || v === null || v === undefined ? undefined : Number(v)),
  z.number().finite().nonnegative().optional()
);
const optionalInt = z.preprocess(
  (v) => (v === '' || v === null || v === undefined ? undefined : Number(v)),
  z.number().int().positive().optional()
);

const bookingBodySchema = z
  .object({
    // Stage 1
    trip_type: z.any().optional(),
    days_count: optionalInt,
    drop_date: z.string().trim().optional(),

    // Stage 2
    pickup_state: optionalNonEmptyStr,
    pickup_city: optionalNonEmptyStr,
    pickup_address: optionalTextStr,
    drop_state: optionalNonEmptyStr,
    drop_city: optionalNonEmptyStr,
    drop_address: optionalTextStr,
    booking_date: z.string().trim().optional(),
    booking_time: z
      .string()
      .trim()
      .regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'booking_time must be HH:mm (24-hour)')
      .optional(),
    return_date: z.string().trim().optional(),

    // Stage 3
    vehicle_type: z.string().trim().min(1).max(100).optional(),
    vehicle_types: z.union([z.string(), z.array(z.string().trim().min(1))]).optional(),
    selected_vehicles: z.array(z.string().trim().min(1)).optional(),
    vehicle_category_id: z.string().uuid().optional(),

    // Stage 4
    passengers: optionalInt,
    luggage_count: z.any().optional(),
    luggage_notes: optionalTextStr,
    notes: optionalTextStr,
    special_requirements: optionalTextStr,
    ac_required: z.any().optional(),

    // Stage 5
    total_booking_amount: optionalNum,
    total_booking: optionalNum,
    pickup_commission: optionalNum,
    payment_terms: z.union([z.string().trim().min(1), z.record(z.any())]).optional(),

    // Stage 6 / Metadata
    cab_partner_name: optionalNonEmptyStr,
    customer_name: optionalNonEmptyStr,
    customer_phone: z.string().trim().min(7).max(20).optional(),
    stage: z.preprocess(
      (v) => (v === undefined || v === null || v === '' ? undefined : Number(v)),
      z.number().int().min(1).max(6).optional()
    ),
    current_stage: z.preprocess(
      (v) => (v === undefined || v === null || v === '' ? undefined : Number(v)),
      z.number().int().min(1).max(6).optional()
    ),
    status: z.string().trim().optional(),
    publish: z.boolean().optional(),
    cancellation_reason: optionalTextStr,
    cancellation_policy_accepted: z.boolean().optional(),
    auto_deduct_penalty: z.boolean().optional()
  })
  .strict();

const estimatePricingSchema = z.object({
  trip_type: z.any().optional(),
  days_count: optionalInt,
  pickup_state: optionalNonEmptyStr,
  drop_state: optionalNonEmptyStr,
  pickup_city: optionalNonEmptyStr,
  drop_city: optionalNonEmptyStr,
  vehicle_type: z.string().trim().min(1).max(100).optional(),
  vehicle_types: z.union([z.string(), z.array(z.string().trim().min(1))]).optional(),
  selected_vehicles: z.array(z.string().trim().min(1)).optional(),
  luggage_count: z.any().optional(),
  ac_required: z.any().optional()
});

const MY_POSTED_TABS = ['ALL', 'OPEN', 'CONFIRMED', 'COMPLETED', 'CANCELLED'];

function normalizeMyPostedTab(val) {
  if (val === undefined || val === null || val === '') return 'ALL';
  const upper = String(val).trim().toUpperCase();
  if (!MY_POSTED_TABS.includes(upper)) {
    throw new AppError(
      `Invalid status filter. Supported tabs: ${MY_POSTED_TABS.join(', ')}`,
      400
    );
  }
  return upper;
}

const listBookingsQuerySchema = z.object({
  page: z.preprocess((v) => (v ? Number(v) : 1), z.number().int().min(1).default(1)),
  limit: z.preprocess((v) => (v ? Number(v) : 20), z.number().int().min(1).max(100).default(20)),
  cursor: z.string().uuid('cursor must be a valid UUID').optional(),
  status: z.string().trim().optional(),
  trip_type: z.string().trim().optional(),
  vehicle_type: z.string().trim().optional(),
  ac_required: z.string().trim().optional(),
  pickup_city: z.string().trim().optional(),
  drop_city: z.string().trim().optional(),
  pickup_state: z.string().trim().optional(),
  drop_state: z.string().trim().optional(),
  booking_date: z.string().trim().optional(),
  search: z.string().trim().optional(),
  sort_by: z.enum(['createdAt', 'pickupDate', 'bookingAmount', 'pickupCommission']).optional().default('createdAt'),
  sort_order: z.enum(['asc', 'desc']).optional().default('desc')
});

const myPostedBookingsQuerySchema = z.object({
  page: z.preprocess((v) => (v ? Number(v) : 1), z.number().int().min(1).default(1)),
  limit: z.preprocess((v) => (v ? Number(v) : 20), z.number().int().min(1).max(100).default(20)),
  cursor: z.string().uuid('cursor must be a valid UUID').optional(),
  status: z.string().trim().optional(),
  filter: z.string().trim().optional(),
  trip_type: z.string().trim().optional(),
  vehicle_type: z.string().trim().optional(),
  booking_date: z.string().trim().optional(),
  search: z.string().trim().optional()
});

const bookingIdParamSchema = z.object({
  id: z.string().trim().min(1, 'Booking ID or code is required')
});

module.exports = {
  TRIP_TYPES,
  WORKFLOW_STATUSES,
  MY_POSTED_TABS,
  normalizeTripTypeValue,
  normalizeAcRequiredValue,
  normalizeLuggageCountValue,
  normalizeStatusValue,
  normalizeMyPostedTab,
  parseBookingDateInput,
  bookingBodySchema,
  estimatePricingSchema,
  listBookingsQuerySchema,
  myPostedBookingsQuerySchema,
  bookingIdParamSchema
};
