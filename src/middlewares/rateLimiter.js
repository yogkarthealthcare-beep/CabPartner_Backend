const rateLimit = require('express-rate-limit');

const apiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 300,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    message: 'Too many requests, please try again later.',
    data: null
  }
});

const otpSendLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  max: 5,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => {
    const cc = req.body?.countryCode || '';
    const phone = req.body?.phone || req.body?.mobile_no || '';
    return phone ? `otp:${cc}:${phone}` : req.ip;
  },
  message: {
    success: false,
    message: 'Too many OTP requests. Please wait before trying again.',
    data: null
  }
});

const otpVerifyLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  max: 15,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    message: 'Too many OTP verification attempts. Please try again later.',
    data: null
  }
});

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    message: 'Too many authentication requests. Please try again later.',
    data: null
  }
});

module.exports = {
  apiLimiter,
  otpSendLimiter,
  otpVerifyLimiter,
  authLimiter
};
