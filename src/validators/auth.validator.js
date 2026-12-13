const { z } = require('zod');

const sendOtpSchema = z.object({
  countryCode: z
    .string({ required_error: 'countryCode is required' })
    .trim()
    .regex(/^\+?[0-9]{1,4}$/, 'Invalid countryCode format (e.g. +91)'),
  phone: z
    .string({ required_error: 'phone is required' })
    .trim()
    .regex(/^[0-9]{7,15}$/, 'Phone number must be 7 to 15 digits')
});

const verifyOtpSchema = z.object({
  countryCode: z
    .string({ required_error: 'countryCode is required' })
    .trim()
    .regex(/^\+?[0-9]{1,4}$/, 'Invalid countryCode format (e.g. +91)'),
  phone: z
    .string({ required_error: 'phone is required' })
    .trim()
    .regex(/^[0-9]{7,15}$/, 'Phone number must be 7 to 15 digits'),
  otp: z
    .string({ required_error: 'otp is required' })
    .trim()
    .regex(/^[0-9]{6}$/, 'OTP must be a 6-digit code')
});

const registerDocumentItemSchema = z.object({
  docType: z.enum(['aadhaar', 'pan', 'dl', 'rc']),
  docNumber: z.string().trim().min(4).max(32),
  fileUrl: z.string().trim().min(1),
  consentGiven: z.boolean().optional().default(true)
});

const normalizeRegisterPayload = (val) => {
  if (!val || typeof val !== 'object') return val;
  return {
    ...val,
    agency_name: val.agency_name ?? val.agencyName,
    business_type: val.business_type ?? val.businessType,
    gst_number: val.gst_number ?? val.gstNumber,
    terms_accepted: val.terms_accepted ?? val.termsAccepted,
    privacy_accepted: val.privacy_accepted ?? val.privacyAccepted,
    fcm_token: val.fcm_token ?? val.fcmToken
  };
};

const registerSchema = z.preprocess(
  normalizeRegisterPayload,
  z
    .object({
      role: z
        .enum(['travelAgent', 'driver'], {
          errorMap: () => ({ message: 'Role must be travelAgent or driver' })
        })
        .optional()
        .default('travelAgent'),
      name: z.string().trim().min(2, 'Name must be at least 2 characters').max(100).optional(),
      full_name: z.string().trim().min(2, 'full_name must be at least 2 characters').max(100).optional(),
      mobile_no: z.string().trim().min(7).max(20).optional(),
      email: z.string().trim().email('Valid email is required').optional().or(z.literal('')),
      agency_name: z.string().trim().min(2).max(150).optional(),
      business_type: z.string().trim().min(2).max(80).optional(),
      gst_number: z
        .string()
        .trim()
        .transform((val) => (val ? val.toUpperCase() : val))
        .refine((val) => !val || /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/.test(val), {
          message: 'Invalid 15-character GSTIN format'
        })
        .optional()
        .or(z.literal('')),
      state: z.string().trim().min(2).max(100).optional(),
      city: z.string().trim().min(2).max(100).optional(),
      address: z.string().trim().min(3).max(500).optional(),
      pincode: z
        .string()
        .trim()
        .regex(/^[1-9][0-9]{5}$/, 'pincode must be a valid 6-digit Indian PIN code')
        .optional(),
      terms_accepted: z.boolean().optional(),
      privacy_accepted: z.boolean().optional(),
      fcm_token: z.string().trim().min(10).max(500).optional(),
      documents: z.array(registerDocumentItemSchema).optional().default([])
    })
    .refine((d) => Boolean(d.name || d.full_name), {
      message: 'name or full_name is required',
      path: ['name']
    })
);

const adminLoginSchema = z.object({
  email: z.string().trim().email('Valid email is required'),
  password: z.string().min(6, 'Password must be at least 6 characters')
});

module.exports = {
  sendOtpSchema,
  verifyOtpSchema,
  registerSchema,
  adminLoginSchema
};
