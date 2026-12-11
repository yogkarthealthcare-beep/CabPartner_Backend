const express = require('express');
const appConfigRoutes = require('./app/appConfig.routes');
const authRoutes = require('./app/auth.routes');
const bookingRoutes = require('./app/booking.routes');
const walletRoutes = require('./app/wallet.routes');
const chatRoutes = require('./app/chat.routes');
const driverRoutes = require('./app/driver.routes');
const verificationRoutes = require('./app/verification.routes');
const otpRelayRoutes = require('./app/otpRelay.routes');
const adminAuthRoutes = require('./admin/adminAuth.routes');
const bookingController = require('../controllers/booking.controller');
const validate = require('../middlewares/validate');
const { authenticate, authorizeRoles } = require('../middlewares/auth');
const { myPostedBookingsQuerySchema } = require('../validators/booking.validator');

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

// Admin auth
router.use('/admin/auth', adminAuthRoutes);

module.exports = router;
