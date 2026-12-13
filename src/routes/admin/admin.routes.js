const express = require('express');
const adminController = require('../../controllers/admin.controller');
const { authenticate, authorizeRoles } = require('../../middlewares/auth');

const router = express.Router();

router.use(authenticate(), authorizeRoles('admin'));

router.get('/drivers', adminController.listDrivers);
router.patch('/drivers/:driverId/status', adminController.updateDriverStatus);

router.get('/withdrawals', adminController.listWithdrawals);
router.patch('/withdrawals/:payoutId', adminController.reviewWithdrawal);

module.exports = router;
