const express = require('express');
const driverController = require('../../controllers/driver.controller');
const validate = require('../../middlewares/validate');
const { authenticate, authorizeRoles } = require('../../middlewares/auth');
const { createSafeUploader } = require('../../config/uploads');
const { otpSendLimiter, otpVerifyLimiter, authLimiter } = require('../../middlewares/rateLimiter');
const {
  driverSendOtpSchema,
  driverVerifyOtpSchema,
  driverRegisterSchema,
  driverProfileUpdateSchema,
  driverAvailabilitySchema,
  driverLocationSchema,
  deviceTokenSchema
} = require('../../validators/driver.validator');

const router = express.Router();
const profilePhotoUpload = createSafeUploader({ subdir: 'profiles', allowPdf: false, maxFiles: 1 });

// Driver Auth
router.post(
  '/auth/send-otp',
  otpSendLimiter,
  validate({ body: driverSendOtpSchema }),
  driverController.sendOtp
);

router.post(
  '/auth/verify-otp',
  otpVerifyLimiter,
  validate({ body: driverVerifyOtpSchema }),
  driverController.verifyOtp
);

router.post(
  '/auth/logout',
  authenticate(),
  authorizeRoles('driver'),
  driverController.logout
);

// Driver Registration (requires registration JWT from /auth/verify-otp)
router.post(
  '/register',
  authLimiter,
  authenticate({ allowRegistrationToken: true }),
  validate({ body: driverRegisterSchema }),
  driverController.register
);

// Protected Driver Profile & Status endpoints
const driverAuth = [authenticate(), authorizeRoles('driver')];

router.get('/profile', ...driverAuth, driverController.getProfile);
router.put(
  '/profile',
  ...driverAuth,
  validate({ body: driverProfileUpdateSchema }),
  driverController.updateProfile
);
router.put(
  '/profile/photo',
  ...driverAuth,
  profilePhotoUpload.single('photo'),
  driverController.updateProfilePhoto
);

router.get('/onboarding-status', ...driverAuth, driverController.getOnboardingStatus);

router.put(
  '/availability',
  ...driverAuth,
  validate({ body: driverAvailabilitySchema }),
  driverController.updateAvailability
);

router.put(
  '/location',
  ...driverAuth,
  validate({ body: driverLocationSchema }),
  driverController.updateLocation
);

router.put(
  '/device-token',
  ...driverAuth,
  validate({ body: deviceTokenSchema }),
  driverController.updateDeviceToken
);

router.delete('/account', ...driverAuth, driverController.deleteAccount);

module.exports = router;
