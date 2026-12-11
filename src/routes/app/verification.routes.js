const express = require('express');
const verificationController = require('../../controllers/verification.controller');
const validate = require('../../middlewares/validate');
const { authenticate, authorizeRoles } = require('../../middlewares/auth');
const {
  verifyPanSchema,
  aadhaarInitSchema,
  aadhaarVerifySchema,
  verifyDlSchema,
  verifyVehicleRcSchema,
  verifyPollutionSchema,
  listVerificationHistorySchema,
  verificationIdParamSchema,
} = require('../../validators/verification.validator');

const router = express.Router();

const verificationRoles = authorizeRoles('travelAgent', 'driver', 'admin');

router.use(authenticate(), verificationRoles);

router.post(
  '/pan',
  validate({ body: verifyPanSchema }),
  verificationController.verifyPan
);

router.post(
  '/aadhaar/init',
  validate({ body: aadhaarInitSchema }),
  verificationController.initAadhaar
);

router.post(
  '/aadhaar/verify',
  validate({ body: aadhaarVerifySchema }),
  verificationController.verifyAadhaar
);

router.post(
  '/dl',
  validate({ body: verifyDlSchema }),
  verificationController.verifyDl
);

router.post(
  '/vehicle-rc',
  validate({ body: verifyVehicleRcSchema }),
  verificationController.verifyVehicleRc
);

router.post(
  '/pollution',
  validate({ body: verifyPollutionSchema }),
  verificationController.verifyPollutionPuc
);

// /history MUST come before /:id so "history" is not treated as a UUID param
router.get(
  '/history',
  validate({ query: listVerificationHistorySchema }),
  verificationController.listVerificationHistory
);

router.get(
  '/:id',
  validate({ params: verificationIdParamSchema }),
  verificationController.getVerificationById
);

module.exports = router;
