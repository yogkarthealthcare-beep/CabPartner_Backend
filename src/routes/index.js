const express = require('express');
const appConfigRoutes = require('./app/appConfig.routes');
const authRoutes = require('./app/auth.routes');
const bookingRoutes = require('./app/booking.routes');
const walletRoutes = require('./app/wallet.routes');
const chatRoutes = require('./app/chat.routes');
const driverRoutes = require('./app/driver.routes');
const verificationRoutes = require('./app/verification.routes');
const otpRelayRoutes = require('./app/otpRelay.routes');
const agentRoutes = require('./app/agent.routes');
const notificationRoutes = require('./app/notification.routes');
const masterRoutes = require('./app/master.routes');
const paymentRoutes = require('./app/payment.routes');
const subscriptionRoutes = require('./app/subscription.routes');
const ratingRoutes = require('./app/rating.routes');
const disputeRoutes = require('./app/dispute.routes');
const adminAuthRoutes = require('./admin/adminAuth.routes');
const adminRoutes = require('./admin/admin.routes');
const bookingController = require('../controllers/booking.controller');
const marketplaceExtrasController = require('../controllers/marketplaceExtras.controller');
const validate = require('../middlewares/validate');
const { authenticate, authorizeRoles } = require('../middlewares/auth');
const { myPostedBookingsQuerySchema } = require('../validators/booking.validator');
const { respondNegotiationSchema, upsertAgreementSchema } = require('../validators/marketplaceExtras.validator');

const router = express.Router();

// Public app config
router.use('/app', appConfigRoutes);

// App auth
router.use('/auth', authRoutes);

// 6-stage bookings + My Posted Bookings alias
router.use('/bookings', bookingRoutes);
router.get(
  '/my-posted-bookings',
  authenticate(),
  authorizeRoles('travelAgent', 'driver', 'admin'),
  validate({ query: myPostedBookingsQuerySchema }),
  bookingController.getMyPostedBookings
);

// Wallet & transaction ledger
router.use('/wallet', walletRoutes);

// Quick chat options
router.use('/chat', chatRoutes);

// Driver module APIs
router.use('/driver', driverRoutes);

// KYC, Driver & Vehicle Verification APIs
router.use('/verification', verificationRoutes);

// Token-free public OTP APIs
router.use('/otp', otpRelayRoutes);

// Agent profile, dashboard, device token & account deletion
router.use('/agent', agentRoutes);

// Notifications
router.use('/notifications', notificationRoutes);

// Master Data (public)
router.use('/master', masterRoutes);

// Payments, Subscriptions & Ratings
router.use('/payments', paymentRoutes);
router.use('/subscriptions', subscriptionRoutes);
router.use('/ratings', ratingRoutes);
router.use('/disputes', disputeRoutes);

// Top-level Negotiation & Agreement action aliases
router.post(
  '/negotiations/:negotiationId/respond',
  authenticate(),
  authorizeRoles('travelAgent', 'driver', 'admin'),
  validate({ body: respondNegotiationSchema }),
  marketplaceExtrasController.respondNegotiation
);
router.post(
  '/agreements/:agreementId/accept',
  authenticate(),
  authorizeRoles('travelAgent', 'driver', 'admin'),
  validate({ body: upsertAgreementSchema }),
  marketplaceExtrasController.upsertAgreement
);

// Admin auth & management
router.use('/admin/auth', adminAuthRoutes);
router.use('/admin', adminRoutes);

module.exports = router;
