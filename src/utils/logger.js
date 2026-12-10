const pino = require('pino');
const env = require('../config/env');

const logger = pino({
  level: env.logLevel,
  redact: {
    paths: [
      'req.headers.authorization',
      'req.headers["x-api-key"]',
      'headers.authorization',
      'headers["x-api-key"]',
      '*.password',
      '*.passwordHash',
      '*.otp',
      '*.token',
      '*.fcmToken',
      '*.fcm_token',
      '*.apiKey',
      '*.secret',
      '*.docNumber',
      '*.docNumberEncrypted',
      '*.aadhaar_number',
      '*.pan_number',
      '*.dl_number',
      '*.rc_number',
      '*.account_number',
      '*.accountNumberEncrypted',
      '*.panEncrypted',
      '*.dlEncrypted'
    ],
    censor: '[REDACTED]'
  },
  timestamp: pino.stdTimeFunctions.isoTime
});

module.exports = logger;
