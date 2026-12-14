const { z } = require('zod');

const createNegotiationSchema = z.object({
  driver_id: z.string().uuid('driver_id must be a valid UUID').optional(),
  vehicle_id: z.string().uuid('vehicle_id must be a valid UUID').optional(),
  revised_amount: z.coerce
    .number({ required_error: 'revised_amount is required' })
    .positive('revised_amount must be > 0')
    .max(1000000),
  revised_commission: z.coerce
    .number({ required_error: 'revised_commission is required' })
    .min(0, 'revised_commission cannot be negative')
    .max(1000000),
  offer_type: z.enum(['OFFER', 'COUNTER_OFFER']).optional(),
  proposed_terms: z.record(z.any()).optional(),
  notes: z.string().trim().max(500).optional()
});

const respondNegotiationSchema = z.object({
  action: z.enum(['ACCEPT', 'REJECT']),
  notes: z.string().trim().max(500).optional()
});

const upsertAgreementSchema = z.object({
  driver_id: z.string().uuid('driver_id must be a valid UUID').optional(),
  vehicle_id: z.string().uuid('vehicle_id must be a valid UUID').optional(),
  amount: z.coerce.number().positive('amount must be > 0').max(1000000).optional(),
  commission: z.coerce.number().min(0, 'commission cannot be negative').max(1000000).optional(),
  agreement_version: z.coerce.number().int().positive().optional(),
  trip_terms: z.record(z.any()).optional(),
  payment_terms: z.union([z.string(), z.record(z.any())]).optional(),
  cancellation_conditions: z.string().trim().max(500).optional(),
  accept: z.boolean().optional().default(true)
});

const rejectAgreementSchema = z.object({
  driver_id: z.string().uuid('driver_id must be a valid UUID').optional(),
  reason: z.string().trim().max(300).optional()
});

const rateBookingSchema = z.object({
  score: z.coerce
    .number({ required_error: 'score is required' })
    .int('score must be an integer between 1 and 5')
    .min(1, 'score must be between 1 and 5')
    .max(5, 'score must be between 1 and 5'),
  comment: z.string().trim().max(500).optional(),
  to_user_id: z.string().uuid('to_user_id must be a valid UUID').optional()
});

const paginationQuerySchema = z.object({
  page: z.coerce.number().int().min(1).optional().default(1),
  limit: z.coerce.number().int().min(1).max(100).optional().default(20),
  cursor: z.string().uuid().optional()
});

const createBookingPaymentLinkSchema = z.object({
  driver_id: z.string().uuid('driver_id must be a valid UUID').optional(),
  agreement_id: z.string().uuid('agreement_id must be a valid UUID').optional(),
  amount: z.coerce.number().positive('amount must be > 0').max(1000000).optional(),
  expires_in_minutes: z.coerce.number().int().min(5).max(10080).optional().default(30),
  notes: z.string().trim().max(300).optional()
});

const verifyBookingLinkSchema = z.object({
  verification_token: z.string().trim().min(8).max(200).optional()
});

const expireBookingLinkSchema = z.object({
  reason: z.string().trim().max(300).optional()
});

const payBookingLinkSchema = z.object({
  payment_method: z.enum(['WALLET', 'GATEWAY', 'UPI', 'CARD']).optional().default('GATEWAY'),
  gateway_order_id: z.string().trim().max(150).optional(),
  gateway_payment_id: z.string().trim().max(150).optional(),
  gateway_signature: z.string().trim().max(256).optional(),
  verification_token: z.string().trim().max(200).optional(),
  notes: z.string().trim().max(300).optional()
});

module.exports = {
  createNegotiationSchema,
  respondNegotiationSchema,
  upsertAgreementSchema,
  rejectAgreementSchema,
  rateBookingSchema,
  paginationQuerySchema,
  createBookingPaymentLinkSchema,
  verifyBookingLinkSchema,
  expireBookingLinkSchema,
  payBookingLinkSchema
};
