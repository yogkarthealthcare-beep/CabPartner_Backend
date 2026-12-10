const { z } = require('zod');

const bookingIdParamSchema = z.object({
  bookingId: z.string().trim().min(1, 'bookingId is required')
});

const quickOptionsQuerySchema = z.object({
  booking_id: z.string().trim().optional()
});

const listChatMessagesQuerySchema = z.object({
  page: z.preprocess((v) => (v ? Number(v) : 1), z.number().int().min(1).default(1)),
  limit: z.preprocess((v) => (v ? Number(v) : 20), z.number().int().min(1).max(100).default(20)),
  cursor: z.string().uuid('cursor must be a valid UUID').optional()
});

const sendChatMessageSchema = z
  .object({
    message_text: z.string().trim().min(1).max(1000).optional(),
    quick_message_key: z.string().trim().min(1).max(100).optional(),
    quick_message_id: z.string().trim().min(1).max(100).optional(),
    quick_message_text: z.string().trim().min(1).max(1000).optional(),
    selected_reply_text: z.string().trim().min(1).max(500).optional()
  })
  .refine(
    (data) =>
      Boolean(
        data.message_text ||
          data.quick_message_key ||
          data.quick_message_id ||
          data.quick_message_text ||
          data.selected_reply_text
      ),
    {
      message:
        'Provide message_text, quick_message_key, quick_message_id, quick_message_text, or selected_reply_text'
    }
  );

const approveDriverSchema = z.object({
  driver_id: z.string().uuid('Valid driver_id UUID is required'),
  approval_status: z
    .string()
    .trim()
    .optional()
    .transform((v) => (v ? v.toUpperCase() : 'APPROVED'))
    .refine((v) => ['APPROVED', 'REJECTED'].includes(v), {
      message: 'approval_status must be APPROVED or REJECTED'
    }),
  confirm_booking: z.boolean().optional().default(false)
});

module.exports = {
  bookingIdParamSchema,
  quickOptionsQuerySchema,
  listChatMessagesQuerySchema,
  sendChatMessageSchema,
  approveDriverSchema
};
