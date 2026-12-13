const { z } = require('zod');

const createNegotiationSchema = z.object({
  driver_id: z.string().uuid('driver_id must be a valid UUID').optional(),
  revised_amount: z.coerce
    .number({ required_error: 'revised_amount is required' })
    .positive('revised_amount must be > 0')
    .max(1000000),
  revised_commission: z.coerce
    .number({ required_error: 'revised_commission is required' })
    .min(0, 'revised_commission cannot be negative')
    .max(1000000),
  notes: z.string().trim().max(500).optional()
});

const upsertAgreementSchema = z.object({
  driver_id: z.string().uuid('driver_id must be a valid UUID').optional(),
  amount: z.coerce.number().positive('amount must be > 0').max(1000000).optional(),
  commission: z.coerce.number().min(0, 'commission cannot be negative').max(1000000).optional(),
  accept: z.boolean().optional().default(true)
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
  amount: z.coerce.number().positive('amount must be > 0').max(1000000).optional(),
  notes: z.string().trim().max(300).optional()
});

const payBookingLinkSchema = z.object({
  payment_method: z.enum(['WALLET', 'GATEWAY', 'UPI', 'CARD']).optional().default('GATEWAY'),
  gateway_payment_id: z.string().trim().max(150).optional(),
  notes: z.string().trim().max(300).optional()
});

module.exports = {
  createNegotiationSchema,
  upsertAgreementSchema,
  rateBookingSchema,
  paginationQuerySchema,
  createBookingPaymentLinkSchema,
  payBookingLinkSchema
};
