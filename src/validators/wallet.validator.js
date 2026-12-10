const { z } = require('zod');
const AppError = require('../utils/AppError');

const DEBIT_CATEGORIES = ['BOOKING_PAYMENT', 'COMMISSION_DEBIT', 'ADJUSTMENT'];
const ALL_CATEGORIES = [
  'ADD_MONEY',
  'BOOKING_PAYMENT',
  'BOOKING_REFUND',
  'COMMISSION_DEBIT',
  'COMMISSION_CREDIT',
  'ADJUSTMENT'
];

const positiveAmount = z.preprocess(
  (v) => (v === '' || v === null || v === undefined ? undefined : Number(v)),
  z
    .number({ required_error: 'amount is required', invalid_type_error: 'amount must be a number' })
    .finite()
    .positive('amount must be greater than 0')
);

const addMoneySchema = z.object({
  amount: positiveAmount,
  payment_method: z
    .string({ required_error: 'payment_method is required' })
    .trim()
    .min(2)
    .max(50)
    .transform((v) => v.toUpperCase()),
  gateway_reference_id: z.string().trim().min(1).max(120).optional(),
  counterparty_name: z.string().trim().min(1).max(150).optional(),
  sender_name: z.string().trim().min(1).max(150).optional(),
  description: z.string().trim().max(500).optional()
});

const debitWalletSchema = z.object({
  amount: positiveAmount,
  counterparty_name: z
    .string({ required_error: 'counterparty_name is required' })
    .trim()
    .min(1, 'counterparty_name is required')
    .max(150),
  counterparty_id: z.string().trim().min(1).max(100).optional(),
  booking_id: z.string().trim().min(1).max(100).optional(),
  category: z
    .string()
    .trim()
    .optional()
    .transform((v) => (v ? v.toUpperCase() : 'BOOKING_PAYMENT'))
    .refine((v) => DEBIT_CATEGORIES.includes(v), {
      message: `category must be one of: ${DEBIT_CATEGORIES.join(', ')}`
    }),
  payment_method: z
    .string()
    .trim()
    .min(1)
    .max(50)
    .optional()
    .transform((v) => (v ? v.toUpperCase() : 'WALLET')),
  gateway_reference_id: z.string().trim().min(1).max(120).optional(),
  description: z.string().trim().max(500).optional()
});

const refundBookingSchema = z.object({
  booking_id: z
    .string({ required_error: 'booking_id is required' })
    .trim()
    .min(1, 'booking_id is required')
    .max(100),
  amount: positiveAmount,
  counterparty_name: z.string().trim().min(1).max(150).optional(),
  reason: z.string().trim().max(500).optional(),
  description: z.string().trim().max(500).optional(),
  gateway_reference_id: z.string().trim().min(1).max(120).optional(),
  idempotency_key: z.string().trim().min(1).max(120).optional(),
  cancel_booking: z.boolean().optional().default(true)
});

function normalizeTxTypeFilter(val) {
  if (!val) return undefined;
  const upper = String(val).trim().toUpperCase();
  if (upper === 'CREDIT') return ['CREDIT', 'credit'];
  if (upper === 'DEBIT') return ['DEBIT', 'debit'];
  throw new AppError('Invalid type filter. Supported values: CREDIT, DEBIT', 400);
}

const listTransactionsQuerySchema = z.object({
  page: z.preprocess((v) => (v ? Number(v) : 1), z.number().int().min(1).default(1)),
  limit: z.preprocess((v) => (v ? Number(v) : 20), z.number().int().min(1).max(100).default(20)),
  cursor: z.string().uuid('cursor must be a valid UUID').optional(),
  type: z.string().trim().optional(),
  category: z
    .string()
    .trim()
    .optional()
    .transform((v) => (v ? v.toUpperCase() : undefined))
    .refine((v) => !v || ALL_CATEGORIES.includes(v), {
      message: `Invalid category. Supported values: ${ALL_CATEGORIES.join(', ')}`
    }),
  booking_id: z.string().trim().optional(),
  from_date: z.string().trim().optional(),
  to_date: z.string().trim().optional(),
  search: z.string().trim().optional()
});

const transactionIdParamSchema = z.object({
  transactionId: z.string().trim().min(1, 'transactionId is required')
});

const userIdParamSchema = z.object({
  userId: z.string().uuid('Valid userId UUID is required')
});

module.exports = {
  ALL_CATEGORIES,
  DEBIT_CATEGORIES,
  addMoneySchema,
  debitWalletSchema,
  refundBookingSchema,
  listTransactionsQuerySchema,
  transactionIdParamSchema,
  userIdParamSchema,
  normalizeTxTypeFilter
};
