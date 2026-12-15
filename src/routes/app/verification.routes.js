const express = require('express');
const verificationController = require('../../controllers/verification.controller');
const validate = require('../../middlewares/validate');
const { authenticate, authorizeRoles } = require('../../middlewares/auth');
const { createSafeUploader } = require('../../config/uploads');
const kycDocUpload = createSafeUploader({ subdir: 'documents', allowPdf: true, maxFiles: 1 });
const {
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
} = require('../../validators/verification.validator');

const router = express.Router();

// Public browser callback URL for DigiLocker / Sandbox DigiLocker redirect flow
router.get('/digilocker/callback', verificationController.digiLockerCallback);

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

router.post(
  '/insurance',
  validate({ body: verifyVehicleComplianceDocSchema }),
  verificationController.verifyInsurance
);

router.post(
  '/fitness',
  validate({ body: verifyVehicleComplianceDocSchema }),
  verificationController.verifyFitness
);

router.post(
  '/permit',
  validate({ body: verifyVehicleComplianceDocSchema }),
  verificationController.verifyPermit
);

router.post(
  '/resubmit',
  validate({ body: resubmitDocumentSchema }),
  verificationController.resubmitDocument
);

// /summary, /history, /documents & /documents/file MUST come before /:id so none is treated as a UUID param
router.get('/summary', verificationController.getKycSummary);
router.get('/documents', verificationController.listDocuments);
router.post('/documents/upload', kycDocUpload.single('file'), verificationController.uploadDocument);
router.put('/documents/:documentId', kycDocUpload.single('file'), verificationController.replaceDocument);
router.get('/documents/file', verificationController.getPrivateDocumentFile);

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
