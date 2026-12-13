const express = require('express');
const commercialController = require('../../controllers/commercial.controller');
const marketplaceExtrasController = require('../../controllers/marketplaceExtras.controller');
const validate = require('../../middlewares/validate');
const { authenticate, authorizeRoles } = require('../../middlewares/auth');
const {
  createPaymentOrderSchema,
  verifyPaymentSchema,
  paymentIdParamSchema,
} = require('../../validators/commercial.validator');
const { payBookingLinkSchema } = require('../../validators/marketplaceExtras.validator');

const router = express.Router();

router.use(authenticate(), authorizeRoles('travelAgent', 'driver', 'admin'));

router.post('/create-order', validate({ body: createPaymentOrderSchema }), commercialController.createOrder);
router.post('/verify', validate({ body: verifyPaymentSchema }), commercialController.verifyPayment);
router.get('/links/:linkId', marketplaceExtrasController.getBookingPaymentLink);
router.post('/links/:linkId/pay', validate({ body: payBookingLinkSchema }), marketplaceExtrasController.payBookingPaymentLink);
router.get('/:paymentId', validate({ params: paymentIdParamSchema }), commercialController.getPaymentStatus);

module.exports = router;
