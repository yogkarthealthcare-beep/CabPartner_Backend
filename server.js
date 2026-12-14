const env = require('./src/config/env');
const prisma = require('./src/config/database');
const { ensureUploadDirs } = require('./src/config/uploads');
const settingsService = require('./src/services/settings.service');
const logger = require('./src/utils/logger');
const { attachWebSocketServer } = require('./src/utils/wsServer');
const app = require('./app');

let server;

async function bootstrap() {
  ensureUploadDirs();
  await prisma.$connect();
  await settingsService.loadCache();

  server = app.listen(env.port, () => {
    logger.info(
      {
        port: env.port,
        env: env.nodeEnv,
        publicBaseUrl: env.publicBaseUrl
      },
      'Cab Partner API server started'
    );
  });
  attachWebSocketServer(server);
}

async function shutdown(signal) {
  app.locals.isShuttingDown = true;
  logger.info({ signal }, 'Shutdown signal received, closing gracefully');
  const forceExitTimer = setTimeout(() => {
    logger.error('Graceful shutdown timed out, forcing exit');
    process.exit(1);
  }, 10000);
  forceExitTimer.unref();

  try {
    if (server) {
      await new Promise((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
      });
    }
    await prisma.$disconnect();
    logger.info('Server and database disconnected cleanly');
    process.exit(0);
  } catch (err) {
    logger.error({ err }, 'Error during graceful shutdown');
    process.exit(1);
  }
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

process.on('unhandledRejection', (reason) => {
  logger.error({ err: reason }, 'Unhandled Promise Rejection');
});

process.on('uncaughtException', (err) => {
  logger.error({ err }, 'Uncaught Exception');
  shutdown('uncaughtException');
});

bootstrap().catch((err) => {
  logger.error({ err }, 'Failed to start server');
  process.exit(1);
});
