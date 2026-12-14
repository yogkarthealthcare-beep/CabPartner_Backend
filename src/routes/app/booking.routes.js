const express = require('express');
const bookingController = require('../../controllers/booking.controller');
const bookingLifecycleController = require('../../controllers/bookingLifecycle.controller');
const commercialController = require('../../controllers/commercial.controller');
const chatController = require('../../controllers/chat.controller');
const marketplaceExtrasController = require('../../controllers/marketplaceExtras.controller');
const disputeController = require('../../controllers/dispute.controller');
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
  bookingIdParamSchema: lifecycleBookingIdParamSchema,
  acceptBookingSchema,
  listApplicationsQuerySchema,
  assignDriverSchema,
  confirmAssignmentSchema,
  arrivedAtPickupSchema,
  startTripSchema,
  completeTripSchema,
  cancelBookingSchema
} = require('../../validators/bookingLifecycle.validator');
const {
  bookingIdParamSchema: chatBookingIdParamSchema,
  listChatMessagesQuerySchema,
  sendChatMessageSchema,
  approveDriverSchema
} = require('../../validators/chat.validator');
const {
  createNegotiationSchema,
  respondNegotiationSchema,
  upsertAgreementSchema,
  rejectAgreementSchema,
  rateBookingSchema,
  paginationQuerySchema,
  createBookingPaymentLinkSchema
} = require('../../validators/marketplaceExtras.validator');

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

router.get(
  '/my-accepted',
  validate({ query: myPostedBookingsQuerySchema }),
  bookingController.getMyAcceptedBookings
);

router.get(
  '/saved',
  authorizeRoles('driver', 'admin'),
  validate({ query: paginationQuerySchema }),
  marketplaceExtrasController.listSavedBookings
);

router.get(
  '/shared/:token',
  marketplaceExtrasController.getSharedBookingByToken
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
router.post(
  '/:bookingId/chat/request',
  validate({ params: chatBookingIdParamSchema }),
  chatController.requestBookingChat
);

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

// Phase 1 Booking Lifecycle (Apply, Assign, Confirm, Arrived, Start, Complete, Cancel, Timeline, Tracking)
router.post(
  '/:bookingId/accept',
  authorizeRoles('driver'),
  validate({ params: lifecycleBookingIdParamSchema, body: acceptBookingSchema }),
  bookingLifecycleController.acceptBooking
);

router.get(
  '/:bookingId/applications',
  authorizeRoles('travelAgent', 'admin'),
  validate({ params: lifecycleBookingIdParamSchema, query: listApplicationsQuerySchema }),
  bookingLifecycleController.listApplications
);

router.post(
  '/:bookingId/assign-driver',
  authorizeRoles('travelAgent', 'admin'),
  validate({ params: lifecycleBookingIdParamSchema, body: assignDriverSchema }),
  bookingLifecycleController.assignDriver
);

router.post(
  '/:bookingId/confirm-assignment',
  authorizeRoles('driver', 'admin'),
  validate({ params: lifecycleBookingIdParamSchema, body: confirmAssignmentSchema }),
  bookingLifecycleController.confirmAssignment
);

router.post(
  '/:bookingId/arrived',
  authorizeRoles('driver', 'admin'),
  validate({ params: lifecycleBookingIdParamSchema, body: arrivedAtPickupSchema }),
  bookingLifecycleController.markArrived
);

router.post(
  '/:bookingId/start',
  authorizeRoles('driver', 'admin'),
  validate({ params: lifecycleBookingIdParamSchema, body: startTripSchema }),
  bookingLifecycleController.startTrip
);

router.post(
  '/:bookingId/complete',
  authorizeRoles('driver', 'admin'),
  validate({ params: lifecycleBookingIdParamSchema, body: completeTripSchema }),
  bookingLifecycleController.completeTrip
);

router.post(
  '/:bookingId/cancel',
  validate({ params: lifecycleBookingIdParamSchema, body: cancelBookingSchema }),
  bookingLifecycleController.cancelBooking
);

router.get(
  '/:bookingId/timeline',
  validate({ params: lifecycleBookingIdParamSchema }),
  bookingLifecycleController.getTimeline
);

router.get(
  '/:bookingId/tracking',
  validate({ params: lifecycleBookingIdParamSchema }),
  bookingLifecycleController.getTracking
);

router.get(
  '/:bookingId/settlement',
  validate({ params: lifecycleBookingIdParamSchema }),
  commercialController.getBookingSettlement
);

// Saved / Bookmarked bookings
router.post(
  '/:bookingId/save',
  authorizeRoles('driver', 'admin'),
  validate({ params: lifecycleBookingIdParamSchema }),
  marketplaceExtrasController.saveBooking
);

router.delete(
  '/:bookingId/save',
  authorizeRoles('driver', 'admin'),
  validate({ params: lifecycleBookingIdParamSchema }),
  marketplaceExtrasController.unsaveBooking
);

// Negotiations & Mutual Agreements
router.get(
  '/:bookingId/negotiations',
  validate({ params: lifecycleBookingIdParamSchema }),
  marketplaceExtrasController.listNegotiations
);

router.post(
  '/:bookingId/negotiations',
  validate({ params: lifecycleBookingIdParamSchema, body: createNegotiationSchema }),
  marketplaceExtrasController.createNegotiation
);

router.post(
  '/:bookingId/negotiations/:negotiationId/respond',
  validate({ params: lifecycleBookingIdParamSchema, body: respondNegotiationSchema }),
  marketplaceExtrasController.respondNegotiation
);

router.get(
  '/:bookingId/agreement',
  validate({ params: lifecycleBookingIdParamSchema }),
  marketplaceExtrasController.getAgreement
);

router.post(
  '/:bookingId/agreement',
  validate({ params: lifecycleBookingIdParamSchema, body: upsertAgreementSchema }),
  marketplaceExtrasController.upsertAgreement
);

router.post(
  '/:bookingId/agreement/accept',
  validate({ params: lifecycleBookingIdParamSchema, body: upsertAgreementSchema }),
  marketplaceExtrasController.upsertAgreement
);

router.post(
  '/:bookingId/agreement/reject',
  validate({ params: lifecycleBookingIdParamSchema, body: rejectAgreementSchema }),
  marketplaceExtrasController.rejectAgreement
);

// Post-trip Rating
router.post(
  '/:bookingId/rate',
  validate({ params: lifecycleBookingIdParamSchema, body: rateBookingSchema }),
  marketplaceExtrasController.rateBooking
);

// Booking Payment Link (also aliased at /:bookingId/links)
router.post(
  '/:bookingId/payment-link',
  authorizeRoles('travelAgent', 'admin'),
  validate({ params: lifecycleBookingIdParamSchema, body: createBookingPaymentLinkSchema }),
  marketplaceExtrasController.createBookingPaymentLink
);

router.post(
  '/:bookingId/links',
  authorizeRoles('travelAgent', 'admin'),
  validate({ params: lifecycleBookingIdParamSchema, body: createBookingPaymentLinkSchema }),
  marketplaceExtrasController.createBookingPaymentLink
);

router.post(
  '/:bookingId/share-link',
  authorizeRoles('travelAgent', 'admin'),
  validate({ params: lifecycleBookingIdParamSchema, body: createBookingPaymentLinkSchema }),
  marketplaceExtrasController.createBookingPaymentLink
);

router.delete(
  '/:bookingId/share-link',
  authorizeRoles('travelAgent', 'admin'),
  validate({ params: lifecycleBookingIdParamSchema }),
  marketplaceExtrasController.deleteBookingShareLink
);

// Disputes
router.post(
  '/:bookingId/dispute',
  validate({ params: lifecycleBookingIdParamSchema }),
  disputeController.raiseDispute
);
router.get(
  '/:bookingId/dispute',
  validate({ params: lifecycleBookingIdParamSchema }),
  disputeController.listBookingDisputes
);

module.exports = router;
