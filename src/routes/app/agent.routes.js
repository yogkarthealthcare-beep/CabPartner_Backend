const express = require('express');
const agentController = require('../../controllers/agent.controller');
const dashboardController = require('../../controllers/dashboard.controller');
const validate = require('../../middlewares/validate');
const { authenticate, authorizeRoles } = require('../../middlewares/auth');
const { createSafeUploader } = require('../../config/uploads');
const {
  updateAgentProfileSchema,
  changeMobileSchema,
  agentDeviceTokenSchema,
} = require('../../validators/agent.validator');
const { dashboardQuerySchema } = require('../../validators/vehicle.validator');

const router = express.Router();
const profilePhotoUpload = createSafeUploader({ subdir: 'profiles', allowPdf: false, maxFiles: 1 });

router.use(authenticate(), authorizeRoles('travelAgent', 'admin'));

router.get('/dashboard', validate({ query: dashboardQuerySchema }), dashboardController.getAgentDashboard);
router.get('/profile', agentController.getProfile);
router.put('/profile', validate({ body: updateAgentProfileSchema }), agentController.updateProfile);
router.put('/profile/photo', profilePhotoUpload.single('photo'), agentController.updateProfilePhoto);
router.post('/change-mobile', validate({ body: changeMobileSchema }), agentController.changeMobile);
router.put('/device-token', validate({ body: agentDeviceTokenSchema }), agentController.registerDeviceToken);
router.delete('/device-token', agentController.removeDeviceToken);
router.get('/commission-ledger', agentController.getCommissionLedger);
router.delete('/account', agentController.deleteAccount);

module.exports = router;
