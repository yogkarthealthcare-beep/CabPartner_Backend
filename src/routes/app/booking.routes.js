const express = require('express');
const bookingController = require('../../controllers/booking.controller');
const chatController = require('../../controllers/chat.controller');
const validate = require('../../middlewares/validate');
const { authenticate, authorizeRoles } = require('../../middlewares/auth');
const {
  bookingBodySchema,
  estimatePricingSchema,
  listBookingsQuerySchema,
  myPostedBookingsQuerySchema,
  bookingIdParamSchema
} = require('../../validators/booking.validator');
const {
  bookingIdParamSchema: chatBookingIdParamSchema,
  listChatMessagesQuerySchema,
  sendChatMessageSchema,
  approveDriverSchema
} = require('../../validators/chat.validator');

const router = express.Router();

const bookingRoles = authorizeRoles('travelAgent', 'driver', 'admin');

router.use(authenticate(), bookingRoles);

// Helper, draft, and static list routes first (before :id param routes)
router.post(
  '/estimate-pricing',
  validate({ body: estimatePricingSchema }),
  bookingController.estimatePricing
);

router.post(
  '/draft',
  validate({ body: bookingBodySchema }),
  bookingController.createDraft
);

router.get(
  '/my-posted',
  validate({ query: myPostedBookingsQuerySchema }),
  bookingController.getMyPostedBookings
);

router.post(
  '/',
  validate({ body: bookingBodySchema }),
  bookingController.createBooking
);

router.get(
  '/',
  validate({ query: listBookingsQuerySchema }),
  bookingController.listBookings
);

router.get(
  '/:id',
  validate({ params: bookingIdParamSchema }),
  bookingController.getBookingById
);

router.put(
  '/:id',
  validate({ params: bookingIdParamSchema, body: bookingBodySchema }),
  bookingController.updateBookingStage
);

router.patch(
  '/:id/stage',
  validate({ params: bookingIdParamSchema, body: bookingBodySchema }),
  bookingController.updateBookingStage
);

router.post(
  '/:id/publish',
  validate({ params: bookingIdParamSchema, body: bookingBodySchema }),
  bookingController.publishBooking
);

// Driver approval helper (company/admin only)
router.patch(
  '/:bookingId/approve-driver',
  authorizeRoles('admin'),
  validate({ params: chatBookingIdParamSchema, body: approveDriverSchema }),
  chatController.approveBookingDriver
);

// Booking-linked cab driver chat & quick replies
router.get(
  '/:bookingId/chat/options',
  validate({ params: chatBookingIdParamSchema }),
  chatController.getBookingChatOptions
);

router.get(
  '/:bookingId/chat/messages',
  validate({ params: chatBookingIdParamSchema, query: listChatMessagesQuerySchema }),
  chatController.getBookingChatMessages
);

router.post(
  '/:bookingId/chat/messages',
  validate({ params: chatBookingIdParamSchema, body: sendChatMessageSchema }),
  chatController.sendBookingChatMessage
);

module.exports = router;
