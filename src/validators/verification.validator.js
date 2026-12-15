const { z } = require('zod');

const uuidOptional = z.string().uuid('Must be a valid UUID').optional();

const verifyPanSchema = z.object({
  pan_number: z
    .string({ required_error: 'pan_number is required' })
    .trim()
    .transform((val) => val.toUpperCase().replace(/\s+/g, ''))
    .refine((val) => /^[A-Z]{5}[0-9]{4}[A-Z]$/.test(val), {
      message: 'pan_number must be a valid 10-character PAN (e.g. ABCDE1234F)',
    }),
  driver_id: uuidOptional,
  user_id: uuidOptional,
  cab_partner_name: z.string().trim().min(2).max(120).optional(),
  full_name: z.string().trim().min(2).max(120).optional(),
  dob: z.string().trim().min(8).max(20).optional(),
});

const aadhaarInitSchema = z
  .object({
    aadhaar_number: z
      .string()
      .trim()
      .transform((val) => val.replace(/[\s-]/g, ''))
      .refine((val) => /^\d{12}$/.test(val), {
        message: 'aadhaar_number must be a 12-digit number',
      })
      .optional(),
    mode: z
      .enum(['OTP', 'DIGILOCKER'])
      .optional(),
    doc_types: z
      .array(z.enum(['aadhaar', 'driving_license', 'pan']))
      .min(1)
      .max(3)
      .optional(),
    redirect_url: z.string().trim().url('redirect_url must be a valid URL').optional(),
    consent: z
      .boolean()
      .optional()
      .default(true)
      .refine((val) => val === true, {
        message: 'Explicit user consent (consent: true) is required for Aadhaar verification',
      }),
    consent_text_version: z.string().trim().min(1).max(32).optional().default('v1.0'),
    driver_id: uuidOptional,
    user_id: uuidOptional,
    cab_partner_name: z.string().trim().min(2).max(120).optional(),
  })
  .refine(
    (data) => Boolean(data.aadhaar_number || data.redirect_url || data.mode === 'DIGILOCKER'),
    {
      message: 'Provide aadhaar_number for OTP flow or mode="DIGILOCKER" (with optional redirect_url)',
      path: ['aadhaar_number'],
    }
  );

const aadhaarVerifySchema = z
  .object({
    verification_id: uuidOptional,
    reference_id: z.string().trim().min(1).max(128).optional(),
    session_id: z.string().trim().min(1).max(128).optional(),
    otp: z
      .string()
      .trim()
      .regex(/^\d{6}$/, 'otp must be a 6-digit code')
      .optional(),
    code: z.string().trim().min(1).max(512).optional(),
    driver_id: uuidOptional,
  })
  .refine(
    (data) => Boolean((data.reference_id && data.otp) || data.session_id || data.verification_id),
    {
      message: 'Provide (reference_id + otp), session_id, or verification_id',
      path: ['reference_id'],
    }
  );

const verifyDlSchema = z.object({
  dl_number: z
    .string({ required_error: 'dl_number is required' })
    .trim()
    .transform((val) => val.toUpperCase().replace(/[\s-]/g, ''))
    .refine((val) => val.length >= 8 && val.length <= 24, {
      message: 'dl_number must be between 8 and 24 alphanumeric characters',
    }),
  dob: z.string().trim().min(8).max(20).optional(),
  driver_id: uuidOptional,
  user_id: uuidOptional,
  cab_partner_name: z.string().trim().min(2).max(120).optional(),
});

const normalizeVehicleNumber = (val) => val.toUpperCase().replace(/[\s-]+/g, '');

const verifyVehicleRcSchema = z.object({
  vehicle_number: z
    .string({ required_error: 'vehicle_number is required' })
    .trim()
    .transform(normalizeVehicleNumber)
    .refine((val) => /^[A-Z0-9]{6,15}$/.test(val), {
      message: 'vehicle_number must be 6-15 uppercase alphanumeric characters',
    }),
  vehicle_id: uuidOptional,
  driver_id: uuidOptional,
  cab_partner_name: z.string().trim().min(2).max(120).optional(),
});

const verifyPollutionSchema = z.object({
  vehicle_number: z
    .string({ required_error: 'vehicle_number is required' })
    .trim()
    .transform(normalizeVehicleNumber)
    .refine((val) => /^[A-Z0-9]{6,15}$/.test(val), {
      message: 'vehicle_number must be 6-15 uppercase alphanumeric characters',
    }),
  puc_number: z.string().trim().min(4).max(40).optional(),
  vehicle_id: uuidOptional,
  driver_id: uuidOptional,
  cab_partner_name: z.string().trim().min(2).max(120).optional(),
});

const listVerificationHistorySchema = z.object({
  page: z.coerce.number().int().min(1).optional().default(1),
  limit: z.coerce.number().int().min(1).max(100).optional().default(20),
  cursor: uuidOptional,
  verification_type: z
    .enum(['AADHAAR', 'PAN', 'DL', 'VEHICLE_RC', 'POLLUTION_PUC'])
    .optional(),
  status: z
    .enum(['PENDING', 'VERIFIED', 'FAILED', 'EXPIRED'])
    .optional(),
  driver_id: uuidOptional,
  vehicle_number: z
    .string()
    .trim()
    .transform(normalizeVehicleNumber)
    .optional(),
});

const verificationIdParamSchema = z.object({
  id: z.string().uuid('Verification ID must be a valid UUID'),
});

const verifyVehicleComplianceDocSchema = z.object({
  vehicle_number: z
    .string({ required_error: 'vehicle_number is required' })
    .trim()
    .transform(normalizeVehicleNumber)
    .refine((val) => /^[A-Z0-9]{6,15}$/.test(val), {
      message: 'vehicle_number must be 6-15 uppercase alphanumeric characters',
    }),
  certificate_number: z.string().trim().min(4).max(60).optional(),
  policy_number: z.string().trim().min(4).max(60).optional(),
  permit_number: z.string().trim().min(4).max(60).optional(),
  expiry_date: z.string().trim().optional(),
  vehicle_id: uuidOptional,
  driver_id: uuidOptional,
});

const resubmitDocumentSchema = z.object({
  doc_type: z.enum([
    'AADHAAR',
    'PAN',
    'DL',
    'RC',
    'INSURANCE',
    'PUC',
    'FITNESS',
    'PERMIT',
    'OWNER_DECLARATION',
    'BANK',
  ]),
  vehicle_id: uuidOptional,
  document_number: z.string().trim().min(4).max(60).optional(),
  file_url: z.string().trim().min(1).optional(),
  expiry_date: z.string().trim().optional(),
  correction_notes: z.string().trim().max(500).optional(),
});

module.exports = {
  verifyPanSchema,
  aadhaarInitSchema,
  aadhaarVerifySchema,
  verifyDlSchema,
  verifyVehicleRcSchema,
  verifyPollutionSchema,
  listVerificationHistorySchema,
  verificationIdParamSchema,
  verifyVehicleComplianceDocSchema,
  resubmitDocumentSchema,
};
