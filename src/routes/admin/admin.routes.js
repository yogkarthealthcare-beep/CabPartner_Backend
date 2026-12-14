const express = require('express');
const adminController = require('../../controllers/admin.controller');
const { authenticate, authorizeRoles } = require('../../middlewares/auth');

const router = express.Router();

router.use(authenticate(), authorizeRoles('admin'));

// Drivers & Agents
router.get('/drivers', adminController.listDrivers);
router.patch('/drivers/:driverId/status', adminController.updateDriverStatus);
router.get('/agents', adminController.listAgents);
router.patch('/agents/:agentId/status', adminController.updateAgentStatus);

// Vehicles & KYC Documents
router.get('/vehicles', adminController.listAdminVehicles);
router.patch('/vehicles/:vehicleId/verify', adminController.verifyAdminVehicle);
router.get('/kyc', adminController.listAdminKycDocuments);
router.patch('/kyc/:documentId', adminController.reviewAdminKycDocument);

// Withdrawals
router.get('/withdrawals', adminController.listWithdrawals);
router.patch('/withdrawals/:payoutId', adminController.reviewWithdrawal);

// Subscription Plans & Pricing Controls
router.get('/subscription-plans', adminController.listSubscriptionPlans);
router.post('/subscription-plans', adminController.createSubscriptionPlan);
router.patch('/subscription-plans/:planId', adminController.updateSubscriptionPlan);

// Commission Settings & Settlements
router.get('/commission-settings', adminController.getCommissionSettings);
router.patch('/commission-settings', adminController.updateCommissionSettings);
router.get('/settlements', adminController.listSettlements);
router.patch('/settlements/:earningId', adminController.settleCommission);
router.post('/settlements/:earningId/settle', adminController.settleCommission);

// Bookings, Payments, Disputes, Notifications, Reports & Audit Logs
router.get('/bookings', adminController.listAdminBookings);
router.get('/payments', adminController.listAdminPayments);
router.get('/disputes', adminController.listAdminDisputes);
router.patch('/disputes/:disputeId', adminController.resolveAdminDispute);
router.post('/notifications/broadcast', adminController.broadcastAdminNotification);
router.get('/reports', adminController.getAdminReports);
router.get('/audit-logs', adminController.listAuditLogs);

module.exports = router;
