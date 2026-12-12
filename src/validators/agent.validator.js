const { z } = require('zod');
const { normalizeIndianMobile } = require('./otpRelay.validator');

const updateAgentProfileSchema = z.object({
  name: z.string().trim().min(2).max(100).optional(),
  full_name: z.string().trim().min(2).max(100).optional(),
  email: z.string().trim().email('Invalid email format').optional().or(z.literal('')),
  agency_name: z.string().trim().min(2).max(150).optional(),
  business_type: z.string().trim().min(2).max(80).optional(),
  gst_number: z
    .string()
    .trim()
    .transform((val) => (val ? val.toUpperCase() : val))
    .refine((val) => !val || /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/.test(val), {
      message: 'Invalid 15-character GSTIN format',
    })
    .optional()
    .or(z.literal('')),
  address: z.string().trim().min(3).max(500).optional(),
  city: z.string().trim().min(2).max(100).optional(),
  state: z.string().trim().min(2).max(100).optional(),
  pincode: z
    .string()
    .trim()
    .regex(/^[1-9][0-9]{5}$/, 'pincode must be a valid 6-digit Indian PIN code')
    .optional(),
});

const changeMobileSchema = z
  .object({
    country_code: z.string().trim().regex(/^\+?[0-9]{1,4}$/).optional().default('+91'),
    new_mobile_no: z
      .string({ required_error: 'new_mobile_no is required' })
      .trim()
      .transform(normalizeIndianMobile)
      .refine((v) => /^[6-9]\d{9}$/.test(v), {
        message: 'new_mobile_no must be a valid 10-digit Indian mobile number',
      }),
    otp_code: z.string().trim().regex(/^\d{6}$/, 'otp_code must be a 6-digit code').optional(),
    otp: z.string().trim().regex(/^\d{6}$/, 'otp must be a 6-digit code').optional(),
  })
  .refine((d) => Boolean(d.otp_code || d.otp), {
    message: 'otp_code (or otp) verified for the new mobile number is required',
    path: ['otp_code'],
  });

const agentDeviceTokenSchema = z.object({
  fcm_token: z.string({ required_error: 'fcm_token is required' }).trim().min(10).max(500),
  platform: z.enum(['ANDROID', 'IOS', 'WEB']).optional().default('ANDROID'),
});

module.exports = {
  updateAgentProfileSchema,
  changeMobileSchema,
  agentDeviceTokenSchema,
};
