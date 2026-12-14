const express = require('express');
const commercialController = require('../../controllers/commercial.controller');
const marketplaceExtrasController = require('../../controllers/marketplaceExtras.controller');
const validate = require('../../middlewares/validate');
const { authenticate, authorizeRoles } = require('../../middlewares/auth');
const {
  createPaymentOrderSchema,
  verifyPaymentSchema,
  paymentIdParamSchema,
  refundPaymentSchema,
} = require('../../validators/commercial.validator');
const {
  payBookingLinkSchema,
  verifyBookingLinkSchema,
  expireBookingLinkSchema
} = require('../../validators/marketplaceExtras.validator');

const router = express.Router();

// Public verified payment gateway webhook (uses x-razorpay-signature HMAC verification)
router.post('/webhook', commercialController.paymentWebhook);

router.use(authenticate(), authorizeRoles('travelAgent', 'driver', 'admin'));

router.post('/create-order', validate({ body: createPaymentOrderSchema }), commercialController.createOrder);
router.post('/verify', validate({ body: verifyPaymentSchema }), commercialController.verifyPayment);
router.get('/links/:linkId', marketplaceExtrasController.getBookingPaymentLink);
router.get('/links/:linkId/verify', marketplaceExtrasController.verifyBookingPaymentLink);
router.post('/links/:linkId/verify', validate({ body: verifyBookingLinkSchema }), marketplaceExtrasController.verifyBookingPaymentLink);
router.post('/links/:linkId/expire', validate({ body: expireBookingLinkSchema }), marketplaceExtrasController.expireBookingPaymentLink);
router.post('/links/:linkId/create-order', marketplaceExtrasController.createOrderForBookingPaymentLink);
router.post('/links/:linkId/pay', validate({ body: payBookingLinkSchema }), marketplaceExtrasController.payBookingPaymentLink);
router.post('/:paymentId/refund', validate({ params: paymentIdParamSchema, body: refundPaymentSchema }), commercialController.refundPayment);
router.get('/:paymentId', validate({ params: paymentIdParamSchema }), commercialController.getPaymentStatus);

module.exports = router;
