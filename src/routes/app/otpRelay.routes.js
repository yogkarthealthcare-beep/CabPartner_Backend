const express = require('express');
const otpRelayController = require('../../controllers/otpRelay.controller');
const validate = require('../../middlewares/validate');
const { otpSendLimiter, otpVerifyLimiter } = require('../../middlewares/rateLimiter');
const { sendOtpRelaySchema, verifyOtpRelaySchema } = require('../../validators/otpRelay.validator');

const router = express.Router();

// Token-free public OTP endpoints
router.post('/send', otpSendLimiter, validate({ body: sendOtpRelaySchema }), otpRelayController.sendOtp);
router.post('/verify', otpVerifyLimiter, validate({ body: verifyOtpRelaySchema }), otpRelayController.verifyOtp);

module.exports = router;
