const express = require('express');
const commercialController = require('../../controllers/commercial.controller');
const validate = require('../../middlewares/validate');
const { authenticate, authorizeRoles } = require('../../middlewares/auth');
const {
  purchaseSubscriptionSchema,
  listPaginationSchema,
} = require('../../validators/commercial.validator');

const router = express.Router();

router.use(authenticate(), authorizeRoles('travelAgent', 'driver', 'admin'));

router.get('/plans', commercialController.listPlans);
router.get('/current', commercialController.getCurrentSubscription);
router.post(
  '/purchase',
  validate({ body: purchaseSubscriptionSchema }),
  commercialController.purchaseSubscription
);
router.get(
  '/history',
  validate({ query: listPaginationSchema }),
  commercialController.listSubscriptionHistory
);

module.exports = router;
