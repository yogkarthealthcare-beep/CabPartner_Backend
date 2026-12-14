const express = require('express');
const disputeController = require('../../controllers/dispute.controller');
const { authenticate, authorizeRoles } = require('../../middlewares/auth');

const router = express.Router();

router.use(authenticate(), authorizeRoles('travelAgent', 'driver', 'admin'));
router.get('/my', disputeController.listMyDisputes);

module.exports = router;
