const { z } = require('zod');

const createPaymentOrderSchema = z.object({
  amount: z.coerce.number({ required_error: 'amount is required' }).positive('amount must be > 0').max(1000000),
  purpose: z.enum(['WALLET_TOPUP', 'BOOKING_PAYMENT', 'SUBSCRIPTION']).optional().default('WALLET_TOPUP'),
  booking_id: z.string().uuid().optional(),
  plan_id: z.string().uuid().optional(),
  idempotency_key: z.string().trim().min(4).max(120).optional(),
  notes: z.string().trim().max(300).optional(),
});

const verifyPaymentSchema = z.object({
  payment_id: z.string().uuid().optional(),
  gateway_order_id: z.string({ required_error: 'gateway_order_id is required' }).trim().min(2).max(150),
  gateway_payment_id: z.string({ required_error: 'gateway_payment_id is required' }).trim().min(2).max(150),
  gateway_signature: z.string().trim().max(256).optional(),
  idempotency_key: z.string().trim().min(4).max(120).optional(),
});

const paymentIdParamSchema = z.object({
  paymentId: z.string().trim().min(2, 'paymentId is required'),
});

const bankAccountCreateSchema = z.object({
  account_holder_name: z.string({ required_error: 'account_holder_name is required' }).trim().min(2).max(120),
  account_number: z
    .string({ required_error: 'account_number is required' })
    .trim()
    .regex(/^\d{9,18}$/, 'account_number must be 9 to 18 digits'),
  ifsc: z
    .string({ required_error: 'ifsc is required' })
    .trim()
    .transform((v) => v.toUpperCase())
    .refine((v) => /^[A-Z]{4}0[A-Z0-9]{6}$/.test(v), {
      message: 'ifsc must be a valid 11-character IFSC code (e.g. HDFC0001234)',
    }),
  bank_name: z.string().trim().min(2).max(120).optional(),
  branch: z.string().trim().min(2).max(120).optional(),
  upi_id: z.string().trim().min(3).max(100).optional(),
  is_primary: z.boolean().optional().default(true),
});

const withdrawWalletSchema = z
  .object({
    amount: z.coerce.number({ required_error: 'amount is required' }).positive('amount must be > 0').max(500000),
    bank_account_id: z.string().uuid().optional(),
    bank_details: z
      .object({
        account_holder_name: z.string().trim().min(2).max(120),
        account_number: z.string().trim().regex(/^\d{9,18}$/),
        ifsc: z
          .string()
          .trim()
          .transform((v) => v.toUpperCase())
          .refine((v) => /^[A-Z]{4}0[A-Z0-9]{6}$/.test(v), { message: 'Invalid IFSC' }),
        bank_name: z.string().trim().max(120).optional(),
      })
      .optional(),
    idempotency_key: z.string().trim().min(4).max(120).optional(),
    notes: z.string().trim().max(300).optional(),
  });

const purchaseSubscriptionSchema = z.object({
  plan_id: z.string({ required_error: 'plan_id is required' }).uuid('plan_id must be a valid UUID'),
  payment_method: z.enum(['WALLET', 'GATEWAY']).optional().default('WALLET'),
  payment_id: z.string().uuid().optional(),
  idempotency_key: z.string().trim().min(4).max(120).optional(),
});

const verifySubscriptionSchema = z.object({
  plan_id: z.string({ required_error: 'plan_id is required' }).uuid('plan_id must be a valid UUID'),
  payment_id: z.string().uuid().optional(),
  gateway_order_id: z.string({ required_error: 'gateway_order_id is required' }).trim().min(2).max(150),
  gateway_payment_id: z.string({ required_error: 'gateway_payment_id is required' }).trim().min(2).max(150),
  gateway_signature: z.string({ required_error: 'gateway_signature is required' }).trim().min(2).max(256),
  idempotency_key: z.string().trim().min(4).max(120).optional(),
});

const renewSubscriptionSchema = z.object({
  plan_id: z.string().uuid('plan_id must be a valid UUID').optional(),
  payment_method: z.enum(['WALLET', 'GATEWAY']).optional().default('WALLET'),
  payment_id: z.string().uuid().optional(),
  idempotency_key: z.string().trim().min(4).max(120).optional(),
});

const refundPaymentSchema = z.object({
  amount: z.coerce.number().positive('amount must be > 0').max(1000000).optional(),
  reason: z.string().trim().min(3).max(300),
});

const listPaginationSchema = z.object({
  page: z.coerce.number().int().min(1).optional().default(1),
  limit: z.coerce.number().int().min(1).max(100).optional().default(20),
  cursor: z.string().uuid().optional(),
  status: z.string().trim().optional(),
});

module.exports = {
  createPaymentOrderSchema,
  verifyPaymentSchema,
  paymentIdParamSchema,
  bankAccountCreateSchema,
  withdrawWalletSchema,
  purchaseSubscriptionSchema,
  verifySubscriptionSchema,
  renewSubscriptionSchema,
  refundPaymentSchema,
  listPaginationSchema,
};
