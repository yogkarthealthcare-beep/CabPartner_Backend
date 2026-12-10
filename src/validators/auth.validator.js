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

const registerSchema = z.object({
  role: z.enum(['travelAgent', 'driver'], {
    errorMap: () => ({ message: 'Role must be travelAgent or driver' })
  }),
  name: z.string().trim().min(2, 'Name must be at least 2 characters').max(100),
  documents: z.array(registerDocumentItemSchema).optional().default([])
});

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
