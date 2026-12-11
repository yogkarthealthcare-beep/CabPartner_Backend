const { z } = require('zod');

function normalizeIndianMobile(raw) {
  let digits = String(raw ?? '').replace(/\D/g, '');
  if (digits.length > 10 && digits.startsWith('91')) {
    digits = digits.slice(2);
  }
  if (digits.length > 10 && digits.startsWith('0')) {
    digits = digits.slice(1);
  }
  return digits;
}

const indianMobileSchema = z
  .string({ required_error: 'mobile_no is required' })
  .trim()
  .transform(normalizeIndianMobile)
  .refine((val) => /^[6-9]\d{9}$/.test(val), {
    message: 'mobile_no must be a valid 10-digit Indian mobile number starting with 6-9',
  });

const purposeSchema = z
  .string()
  .trim()
  .max(64, 'purpose must be at most 64 characters')
  .optional()
  .transform((val) => (val && val.length > 0 ? val : 'Login'));

const sendOtpRelaySchema = z.object({
  mobile_no: indianMobileSchema,
  purpose: purposeSchema,
});

const verifyOtpRelaySchema = z.preprocess(
  (val) => {
    if (!val || typeof val !== 'object') return val;
    return {
      ...val,
      otp_code: val.otp_code !== undefined ? val.otp_code : val.otp,
    };
  },
  z.object({
    mobile_no: indianMobileSchema,
    otp_code: z
      .string({ required_error: 'otp_code is required' })
      .trim()
      .regex(/^\d{6}$/, 'otp_code must be a 6-digit numeric code'),
    purpose: purposeSchema,
  })
);

module.exports = {
  normalizeIndianMobile,
  sendOtpRelaySchema,
  verifyOtpRelaySchema,
};
