const express = require('express');
const authController = require('../../controllers/auth.controller');
const validate = require('../../middlewares/validate');
const { authenticate } = require('../../middlewares/auth');
const { otpSendLimiter, otpVerifyLimiter, authLimiter } = require('../../middlewares/rateLimiter');
const {
  sendOtpSchema,
  verifyOtpSchema,
  registerSchema
} = require('../../validators/auth.validator');

const router = express.Router();

router.post('/send-otp', otpSendLimiter, validate({ body: sendOtpSchema }), authController.sendOtp);
router.post('/verify-otp', otpVerifyLimiter, validate({ body: verifyOtpSchema }), authController.verifyOtp);
router.post(
  '/register',
  authLimiter,
  authenticate({ allowRegistrationToken: true }),
  validate({ body: registerSchema }),
  authController.register
);
router.get('/me', authenticate(), authController.getMe);
router.post('/refresh', authenticate(), authController.refresh);
router.post('/logout', authenticate(), authController.logout);

module.exports = router;
