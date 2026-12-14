const path = require('path');
const crypto = require('crypto');
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const env = require('./src/config/env');
const { ensureUploadDirs, PRIVATE_UPLOAD_SUBDIRS } = require('./src/config/uploads');
const AppError = require('./src/utils/AppError');
const prisma = require('./src/config/database');
const { apiLimiter } = require('./src/middlewares/rateLimiter');
const { notFoundHandler, errorHandler } = require('./src/middlewares/errorHandler');
const { sendSuccess } = require('./src/utils/response');
const apiV1Routes = require('./src/routes');
const bookingRoutes = require('./src/routes/app/booking.routes');
const walletRoutes = require('./src/routes/app/wallet.routes');
const chatRoutes = require('./src/routes/app/chat.routes');
const driverRoutes = require('./src/routes/app/driver.routes');
const verificationRoutes = require('./src/routes/app/verification.routes');
const otpRelayRoutes = require('./src/routes/app/otpRelay.routes');
const agentRoutes = require('./src/routes/app/agent.routes');
const notificationRoutes = require('./src/routes/app/notification.routes');
const masterRoutes = require('./src/routes/app/master.routes');
const paymentRoutes = require('./src/routes/app/payment.routes');
const subscriptionRoutes = require('./src/routes/app/subscription.routes');
const ratingRoutes = require('./src/routes/app/rating.routes');
const disputeRoutes = require('./src/routes/app/dispute.routes');
const adminRoutes = require('./src/routes/admin/admin.routes');
const bookingController = require('./src/controllers/booking.controller');
const marketplaceExtrasController = require('./src/controllers/marketplaceExtras.controller');
const validate = require('./src/middlewares/validate');
const { authenticate, authorizeRoles } = require('./src/middlewares/auth');
const { myPostedBookingsQuerySchema } = require('./src/validators/booking.validator');
const { respondNegotiationSchema, upsertAgreementSchema } = require('./src/validators/marketplaceExtras.validator');

// Ensure upload directories exist on app initialization
ensureUploadDirs();

const app = express();

app.set('trust proxy', 1);

app.use(
  helmet({
    crossOriginResourcePolicy: { policy: 'cross-origin' }
  })
);

app.use(
  cors({
    origin: env.corsOrigin === '*' ? true : env.corsOrigin.split(',').map((s) => s.trim()),
    credentials: true
  })
);

app.use(
  express.json({
    limit: '5mb',
    verify: (req, _res, buf) => {
      req.rawBody = buf ? buf.toString('utf8') : '';
    }
  })
);
app.use(express.urlencoded({ extended: true, limit: '5mb' }));

// Request ID tracing header for every request
app.use((req, res, next) => {
  const reqId = req.headers['x-request-id'] || crypto.randomUUID();
  req.id = String(reqId);
  res.setHeader('X-Request-Id', req.id);
  next();
});

// Block public static access to sensitive KYC / vehicle compliance / temp directories
for (const privateDir of PRIVATE_UPLOAD_SUBDIRS) {
  app.use(`/${env.uploadRelativeDir}/${privateDir}`, (_req, _res, next) => {
    next(
      new AppError(
        'Private KYC and compliance documents cannot be accessed publicly. Use the authenticated document endpoint.',
        403,
        null,
        'PRIVATE_DOCUMENT_ACCESS_DENIED'
      )
    );
  });
}

// Public static serving only for icons, profile photos, and vehicle photos
app.use(`/${env.uploadRelativeDir}`, express.static(env.uploadBaseDir));
app.use('/admin-panel', express.static(path.join(process.cwd(), 'public', 'admin-panel')));

// Health & readiness checks (returns 503 during graceful shutdown)
app.get('/health', async (_req, res, next) => {
  if (app.locals.isShuttingDown) {
    return res.status(503).json({
      success: false,
      message: 'Service is shutting down',
      error_code: 'SERVICE_UNAVAILABLE',
      errors: [],
      data: null
    });
  }
  try {
    await prisma.$queryRaw`SELECT 1`;
    return sendSuccess(res, {
      message: 'Service is healthy',
      data: {
        status: 'ok',
        uptimeSeconds: Math.floor(process.uptime()),
        timestamp: new Date()
      }
    });
  } catch (err) {
    return next(err);
  }
});

app.get('/health/ready', async (_req, res, next) => {
  if (app.locals.isShuttingDown) {
    return res.status(503).json({
      success: false,
      message: 'Service is shutting down',
      error_code: 'SERVICE_UNAVAILABLE',
      errors: [],
      data: null
    });
  }
  try {
    await prisma.$queryRaw`SELECT 1`;
    return sendSuccess(res, {
      message: 'Service is ready',
      data: { status: 'ready', db: 'connected', timestamp: new Date() }
    });
  } catch (err) {
    return next(err);
  }
});

// Versioned API routes (/api/v1) and direct /api/bookings, /api/my-posted-bookings & /api/wallet aliases
app.use('/api/bookings', apiLimiter, bookingRoutes);
app.get(
  '/api/my-posted-bookings',
  apiLimiter,
  authenticate(),
  authorizeRoles('travelAgent', 'driver', 'admin'),
  validate({ query: myPostedBookingsQuerySchema }),
  bookingController.getMyPostedBookings
);
app.use('/api/wallet', apiLimiter, walletRoutes);
app.use('/api/chat', apiLimiter, chatRoutes);
app.use('/api/driver', apiLimiter, driverRoutes);
app.use('/api/verification', apiLimiter, verificationRoutes);
app.use('/api/otp', apiLimiter, otpRelayRoutes);
app.use('/api/agent', apiLimiter, agentRoutes);
app.use('/api/notifications', apiLimiter, notificationRoutes);
app.use('/api/master', apiLimiter, masterRoutes);
app.use('/api/payments', apiLimiter, paymentRoutes);
app.use('/api/subscriptions', apiLimiter, subscriptionRoutes);
app.use('/api/ratings', apiLimiter, ratingRoutes);
app.use('/api/disputes', apiLimiter, disputeRoutes);
app.post(
  '/api/negotiations/:negotiationId/respond',
  apiLimiter,
  authenticate(),
  authorizeRoles('travelAgent', 'driver', 'admin'),
  validate({ body: respondNegotiationSchema }),
  marketplaceExtrasController.respondNegotiation
);
app.post(
  '/api/agreements/:agreementId/accept',
  apiLimiter,
  authenticate(),
  authorizeRoles('travelAgent', 'driver', 'admin'),
  validate({ body: upsertAgreementSchema }),
  marketplaceExtrasController.upsertAgreement
);
app.use('/api/admin', apiLimiter, adminRoutes);
app.use('/api/v1', apiLimiter, apiV1Routes);

// 404 & Global Error Handler
app.use(notFoundHandler);
app.use(errorHandler);

module.exports = app;
