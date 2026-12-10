const path = require('path');
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const env = require('./src/config/env');
const { ensureUploadDirs } = require('./src/config/uploads');
const prisma = require('./src/config/database');
const { apiLimiter } = require('./src/middlewares/rateLimiter');
const { notFoundHandler, errorHandler } = require('./src/middlewares/errorHandler');
const { sendSuccess } = require('./src/utils/response');
const apiV1Routes = require('./src/routes');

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

// Static file serving for uploads and future admin panel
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

// Versioned API routes
app.use('/api/v1', apiLimiter, apiV1Routes);

// 404 & Global Error Handler
app.use(notFoundHandler);
app.use(errorHandler);

module.exports = app;
