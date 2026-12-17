const { z } = require('zod');

const bookingIdParamSchema = z.object({
  bookingId: z.string().trim().min(1, 'bookingId is required'),
});

const acceptBookingSchema = z.object({
  vehicle_id: z.string().uuid('vehicle_id must be a valid UUID').optional(),
  offered_price: z.coerce.number().positive('offered_price must be > 0').optional(),
  offered_commission: z.coerce.number().min(0, 'offered_commission cannot be negative').optional(),
  notes: z.string().trim().max(500).optional(),
});

const listApplicationsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).optional().default(1),
  limit: z.coerce.number().int().min(1).max(100).optional().default(20),
  cursor: z.string().uuid().optional(),
  status: z.enum(['PENDING_APPROVAL', 'APPROVED', 'REJECTED', 'WITHDRAWN']).optional(),
});

const assignDriverSchema = z.object({
  driver_id: z.string({ required_error: 'driver_id is required' }).uuid('driver_id must be a valid UUID'),
  vehicle_id: z.string().uuid('vehicle_id must be a valid UUID').optional(),
  require_driver_confirmation: z.boolean().optional().default(false),
  remarks: z.string().trim().max(500).optional(),
});

const confirmAssignmentSchema = z.object({
  remarks: z.string().trim().max(500).optional(),
});

const listDriverTripsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).optional().default(1),
  limit: z.coerce.number().int().min(1).max(100).optional().default(20),
  cursor: z.string().uuid().optional(),
  status: z
    .string()
    .trim()
    .optional()
    .default('ALL')
    .transform((v) => v.toUpperCase())
    .refine(
      (v) => ['ALL', 'UPCOMING', 'CONFIRMED', 'ACTIVE', 'COMPLETED', 'CANCELLED'].includes(v),
      { message: 'status must be ALL, UPCOMING, CONFIRMED, ACTIVE, COMPLETED, or CANCELLED' }
    ),
  from_date: z.string().trim().optional(),
  to_date: z.string().trim().optional(),
  search: z.string().trim().max(120).optional(),
});

const arrivedAtPickupSchema = z.object({
  latitude: z.coerce.number().min(-90).max(90),
  longitude: z.coerce.number().min(-180).max(180),
  remarks: z.string().trim().max(500).optional(),
});

const startTripSchema = z.object({
  latitude: z.coerce.number().min(-90).max(90),
  longitude: z.coerce.number().min(-180).max(180),
  otp: z
    .string()
    .trim()
    .regex(/^\d{4,6}$/, 'otp must be 4-6 digits')
    .optional(),
  remarks: z.string().trim().max(500).optional(),
});

const completeTripSchema = z.object({
  actual_distance_km: z.coerce.number().min(0).max(100000).optional(),
  extra_charges: z.coerce.number().min(0).optional().default(0),
  toll_charges: z.coerce.number().min(0).optional().default(0),
  parking_charges: z.coerce.number().min(0).optional().default(0),
  waiting_charges: z.coerce.number().min(0).optional().default(0),
  payment_mode: z.enum(['ONLINE', 'CASH', 'WALLET', 'UPI', 'SPLIT']).optional().default('ONLINE'),
  cash_collected: z.coerce.number().min(0).optional().default(0),
  latitude: z.coerce.number().min(-90).max(90).optional(),
  longitude: z.coerce.number().min(-180).max(180).optional(),
  remarks: z.string().trim().max(500).optional(),
});

const cancelBookingSchema = z.object({
  reason: z.string({ required_error: 'reason is required' }).trim().min(2).max(500),
  remarks: z.string().trim().max(500).optional(),
  auto_deduct_wallet: z.boolean().optional().default(true),
});

module.exports = {
  bookingIdParamSchema,
  acceptBookingSchema,
  listApplicationsQuerySchema,
  assignDriverSchema,
  confirmAssignmentSchema,
  listDriverTripsQuerySchema,
  arrivedAtPickupSchema,
  startTripSchema,
  completeTripSchema,
  cancelBookingSchema,
};
