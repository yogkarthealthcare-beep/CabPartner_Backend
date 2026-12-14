const express = require('express');
const driverController = require('../../controllers/driver.controller');
const bookingLifecycleController = require('../../controllers/bookingLifecycle.controller');
const marketplaceExtrasController = require('../../controllers/marketplaceExtras.controller');
const vehicleController = require('../../controllers/vehicle.controller');
const dashboardController = require('../../controllers/dashboard.controller');
const commercialController = require('../../controllers/commercial.controller');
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
const { changeMobileSchema } = require('../../validators/agent.validator');
const { listDriverTripsQuerySchema } = require('../../validators/bookingLifecycle.validator');
const {
  vehicleIdParamSchema,
  listVehiclesQuerySchema,
  createVehicleSchema,
  updateVehicleSchema,
  vehicleAvailabilitySchema,
  vehicleDocumentUploadSchema,
  dashboardQuerySchema
} = require('../../validators/vehicle.validator');
const {
  bankAccountCreateSchema,
  listPaginationSchema
} = require('../../validators/commercial.validator');

const router = express.Router();
const profilePhotoUpload = createSafeUploader({ subdir: 'profiles', allowPdf: false, maxFiles: 1 });
const vehicleDocUpload = createSafeUploader({ subdir: 'vehicle-docs', allowPdf: true, maxFiles: 1 });
const vehiclePhotoUpload = createSafeUploader({ subdir: 'vehicles', allowPdf: false, maxFiles: 1 });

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

router.get(
  '/trips',
  ...driverAuth,
  validate({ query: listDriverTripsQuerySchema }),
  bookingLifecycleController.listDriverTrips
);

router.get(
  '/booking-links',
  ...driverAuth,
  marketplaceExtrasController.listDriverBookingLinks
);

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

router.delete('/device-token', ...driverAuth, driverController.removeDeviceToken);

router.post(
  '/change-mobile',
  ...driverAuth,
  validate({ body: changeMobileSchema }),
  driverController.changeMobile
);

router.delete('/account', ...driverAuth, driverController.deleteAccount);

// Phase 2 Driver Dashboard & Vehicle Management
router.get(
  '/dashboard',
  ...driverAuth,
  validate({ query: dashboardQuerySchema }),
  dashboardController.getDriverDashboard
);

router.get(
  '/vehicles',
  ...driverAuth,
  validate({ query: listVehiclesQuerySchema }),
  vehicleController.listVehicles
);

router.post(
  '/vehicles',
  ...driverAuth,
  validate({ body: createVehicleSchema }),
  vehicleController.createVehicle
);

router.get(
  '/vehicles/:vehicleId',
  ...driverAuth,
  validate({ params: vehicleIdParamSchema }),
  vehicleController.getVehicleById
);

router.put(
  '/vehicles/:vehicleId',
  ...driverAuth,
  validate({ params: vehicleIdParamSchema, body: updateVehicleSchema }),
  vehicleController.updateVehicle
);

router.delete(
  '/vehicles/:vehicleId',
  ...driverAuth,
  validate({ params: vehicleIdParamSchema }),
  vehicleController.deleteVehicle
);

router.post(
  '/vehicles/:vehicleId/documents',
  ...driverAuth,
  vehicleDocUpload.single('file'),
  validate({ params: vehicleIdParamSchema, body: vehicleDocumentUploadSchema }),
  vehicleController.uploadVehicleDocument
);

router.post(
  '/vehicles/:vehicleId/photos',
  ...driverAuth,
  vehiclePhotoUpload.single('file'),
  validate({ params: vehicleIdParamSchema, body: vehicleDocumentUploadSchema }),
  vehicleController.uploadVehicleDocument
);

router.patch(
  '/vehicles/:vehicleId/availability',
  ...driverAuth,
  validate({ params: vehicleIdParamSchema, body: vehicleAvailabilitySchema }),
  vehicleController.updateVehicleAvailability
);

router.put(
  '/vehicles/:vehicleId/availability',
  ...driverAuth,
  validate({ params: vehicleIdParamSchema, body: vehicleAvailabilitySchema }),
  vehicleController.updateVehicleAvailability
);

// Phase 3 Driver Earnings & Bank Account Verification
router.get(
  '/earnings',
  ...driverAuth,
  validate({ query: listPaginationSchema }),
  commercialController.listDriverEarnings
);

router.get('/bank-accounts', ...driverAuth, commercialController.listBankAccounts);

router.post(
  '/bank-accounts',
  ...driverAuth,
  validate({ body: bankAccountCreateSchema }),
  commercialController.addBankAccount
);

module.exports = router;
