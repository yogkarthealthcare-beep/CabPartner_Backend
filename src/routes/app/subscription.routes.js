const express = require('express');
const commercialController = require('../../controllers/commercial.controller');
const validate = require('../../middlewares/validate');
const { authenticate, authorizeRoles } = require('../../middlewares/auth');
const {
  purchaseSubscriptionSchema,
  verifySubscriptionSchema,
  renewSubscriptionSchema,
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
router.post(
  '/verify',
  validate({ body: verifySubscriptionSchema }),
  commercialController.verifySubscription
);
router.post(
  '/renew',
  validate({ body: renewSubscriptionSchema }),
  commercialController.renewSubscription
);
router.get(
  '/history',
  validate({ query: listPaginationSchema }),
  commercialController.listSubscriptionHistory
);

module.exports = router;
