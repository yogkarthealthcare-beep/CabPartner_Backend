const { z } = require('zod');

const normalizeMobilePayload = (val) => {
  if (!val || typeof val !== 'object') return val;
  return {
    country_code: val.country_code || val.countryCode || '+91',
    mobile_no: val.mobile_no || val.phone || val.mobileNo,
    ...(val.otp !== undefined ? { otp: val.otp } : {})
  };
};

const driverSendOtpSchema = z.preprocess(
  normalizeMobilePayload,
  z.object({
    country_code: z
      .string()
      .trim()
      .regex(/^\+?[0-9]{1,4}$/, 'Invalid country_code format (e.g. +91)')
      .default('+91'),
    mobile_no: z
      .string({ required_error: 'mobile_no is required' })
      .trim()
      .regex(/^[0-9]{7,15}$/, 'mobile_no must be 7 to 15 digits')
  })
);

const driverVerifyOtpSchema = z.preprocess(
  normalizeMobilePayload,
  z.object({
    country_code: z
      .string()
      .trim()
      .regex(/^\+?[0-9]{1,4}$/, 'Invalid country_code format (e.g. +91)')
      .default('+91'),
    mobile_no: z
      .string({ required_error: 'mobile_no is required' })
      .trim()
      .regex(/^[0-9]{7,15}$/, 'mobile_no must be 7 to 15 digits'),
    otp: z
      .string({ required_error: 'otp is required' })
      .trim()
      .regex(/^[0-9]{6}$/, 'OTP must be a 6-digit code')
  })
);

const normalizeDriverRegisterPayload = (val) => {
  if (!val || typeof val !== 'object') return val;
  return {
    ...val,
    full_name: val.full_name ?? val.name,
    pincode: val.pincode ?? val.pin_code,
    driver_type: val.driver_type ?? val.driver_owner_type,
    experience_years: val.experience_years ?? val.driving_experience,
    vehicle_registration_number:
      val.vehicle_registration_number ?? val.vehicle_number,
    ifsc_code: val.ifsc_code ?? val.ifsc,
  };
};

const driverRegisterSchema = z.preprocess(
  normalizeDriverRegisterPayload,
  z.object({
    full_name: z
      .string({ required_error: 'full_name is required' })
      .trim()
      .min(2, 'full_name must be at least 2 characters')
      .max(100),
    dob: z.string({ required_error: 'dob is required' }).trim().min(1, 'dob is required'),
    email: z.string().trim().email('Invalid email format').optional().or(z.literal('')),
    gender: z
      .string()
      .trim()
      .optional()
      .transform((v) => (v ? v.toUpperCase() : undefined))
      .refine((v) => !v || ['MALE', 'FEMALE', 'OTHER'].includes(v), {
        message: 'gender must be MALE, FEMALE, or OTHER'
      }),
    city: z.string({ required_error: 'city is required' }).trim().min(2).max(100),
    state: z.string({ required_error: 'state is required' }).trim().min(2).max(100),
    address: z.string({ required_error: 'address is required' }).trim().min(5).max(500),
    pincode: z
      .string({ required_error: 'pincode is required' })
      .trim()
      .regex(/^[1-9][0-9]{5}$/, 'pincode must be a valid 6-digit Indian PIN code'),
    cab_partner_name: z.string().trim().min(2).max(120).optional().default('SELF_OPERATED'),
    driver_type: z.string().trim().min(2).max(50).optional().default('SELF_DRIVEN'),
    experience_years: z.preprocess(
      (v) => (v === undefined || v === null || v === '' ? undefined : Number(v)),
      z.number().int().min(0).max(60).optional()
    ),
    languages: z.array(z.string().trim().min(1)).optional().default(['Hindi', 'English']),
    service_cities: z.array(z.string().trim().min(1)).optional().default([]),
    emergency_contact_name: z.string().trim().min(2).max(100).optional(),
    emergency_contact_phone: z
      .string()
      .trim()
      .regex(/^[0-9]{7,15}$/, 'emergency_contact_phone must be 7 to 15 digits')
      .optional(),
    referral_code: z.string().trim().max(40).optional(),
    fcm_token: z.string().trim().min(10).max(500).optional(),
    // Optional initial vehicle fields
    vehicle_category: z.string().trim().min(2).max(80).optional(),
    vehicle_category_id: z.string().uuid().optional(),
    vehicle_name: z.string().trim().min(1).max(80).optional(),
    vehicle_registration_number: z
      .string()
      .trim()
      .transform((v) => v.toUpperCase().replace(/[\s-]+/g, ''))
      .refine((v) => /^[A-Z0-9]{6,15}$/.test(v), {
        message: 'vehicle_registration_number must be 6-15 alphanumeric characters'
      })
      .optional(),
    // Optional initial bank account fields
    bank_account_holder_name: z.string().trim().min(2).max(120).optional(),
    bank_account_number: z
      .string()
      .trim()
      .regex(/^\d{9,18}$/, 'bank_account_number must be 9 to 18 digits')
      .optional(),
    ifsc_code: z
      .string()
      .trim()
      .transform((v) => v.toUpperCase())
      .refine((v) => /^[A-Z]{4}0[A-Z0-9]{6}$/.test(v), {
        message: 'ifsc_code must be a valid 11-character IFSC code'
      })
      .optional(),
    upi_id: z.string().trim().min(3).max(100).optional(),
    terms_accepted: z.literal(true, {
      errorMap: () => ({ message: 'terms_accepted must be true' })
    }),
    privacy_accepted: z.literal(true, {
      errorMap: () => ({ message: 'privacy_accepted must be true' })
    })
  })
);

const driverProfileUpdateSchema = z
  .object({
    full_name: z.string().trim().min(2).max(100).optional(),
    dob: z.string().trim().min(1).optional(),
    email: z.string().trim().email('Invalid email format').optional().nullable(),
    gender: z
      .string()
      .trim()
      .optional()
      .transform((v) => (v ? v.toUpperCase() : undefined))
      .refine((v) => !v || ['MALE', 'FEMALE', 'OTHER'].includes(v), {
        message: 'gender must be MALE, FEMALE, or OTHER'
      }),
    city: z.string().trim().min(2).max(100).optional(),
    state: z.string().trim().min(2).max(100).optional(),
    address: z.string().trim().min(5).max(500).optional(),
    pincode: z
      .string()
      .trim()
      .regex(/^[1-9][0-9]{5}$/, 'pincode must be a valid 6-digit Indian PIN code')
      .optional(),
    cab_partner_name: z.string().trim().min(2).max(120).optional(),
    experience_years: z.preprocess(
      (v) => (v === undefined || v === null || v === '' ? undefined : Number(v)),
      z.number().int().min(0).max(60).optional()
    ),
    languages: z.array(z.string().trim().min(1)).optional(),
    service_cities: z.array(z.string().trim().min(1)).optional(),
    emergency_contact_name: z.string().trim().min(2).max(100).optional(),
    emergency_contact_phone: z
      .string()
      .trim()
      .regex(/^[0-9]{7,15}$/, 'emergency_contact_phone must be 7 to 15 digits')
      .optional()
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one profile field must be provided to update'
  });

const driverAvailabilitySchema = z.object({
  is_available: z.boolean({ required_error: 'is_available boolean is required' }),
  latitude: z.preprocess(
    (v) => (v === undefined || v === null || v === '' ? undefined : Number(v)),
    z.number().min(-90).max(90).optional()
  ),
  longitude: z.preprocess(
    (v) => (v === undefined || v === null || v === '' ? undefined : Number(v)),
    z.number().min(-180).max(180).optional()
  )
});

const driverLocationSchema = z.object({
  latitude: z.preprocess(
    (v) => Number(v),
    z.number({ required_error: 'latitude is required' }).min(-90).max(90)
  ),
  longitude: z.preprocess(
    (v) => Number(v),
    z.number({ required_error: 'longitude is required' }).min(-180).max(180)
  ),
  heading: z.preprocess(
    (v) => (v === undefined || v === null || v === '' ? undefined : Number(v)),
    z.number().min(0).max(360).optional()
  ),
  speed: z.preprocess(
    (v) => (v === undefined || v === null || v === '' ? undefined : Number(v)),
    z.number().min(0).max(300).optional()
  )
});

const deviceTokenSchema = z.object({
  fcm_token: z
    .string({ required_error: 'fcm_token is required' })
    .trim()
    .min(10, 'fcm_token is too short')
    .max(500),
  platform: z
    .string()
    .trim()
    .optional()
    .transform((v) => (v ? v.toUpperCase() : 'ANDROID'))
    .refine((v) => ['ANDROID', 'IOS', 'WEB'].includes(v), {
      message: 'platform must be ANDROID, IOS, or WEB'
    })
});

module.exports = {
  driverSendOtpSchema,
  driverVerifyOtpSchema,
  driverRegisterSchema,
  driverProfileUpdateSchema,
  driverAvailabilitySchema,
  driverLocationSchema,
  deviceTokenSchema
};
