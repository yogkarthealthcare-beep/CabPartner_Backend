const path = require('path');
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
const bookingController = require('./src/controllers/booking.controller');
const validate = require('./src/middlewares/validate');
const { authenticate, authorizeRoles } = require('./src/middlewares/auth');
const { myPostedBookingsQuerySchema } = require('./src/validators/booking.validator');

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

app.use(express.json({ limit: '5mb' }));
app.use(express.urlencoded({ extended: true, limit: '5mb' }));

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

// Health check
app.get('/health', async (_req, res, next) => {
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
app.use('/api/v1', apiLimiter, apiV1Routes);

// 404 & Global Error Handler
app.use(notFoundHandler);
app.use(errorHandler);

module.exports = app;
