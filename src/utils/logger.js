const pino = require('pino');
const env = require('../config/env');

const logger = pino({
  level: env.logLevel,
  redact: {
    paths: [
      'req.headers.authorization',
      'headers.authorization',
      '*.password',
      '*.passwordHash',
      '*.otp',
      '*.token',
      '*.apiKey',
      '*.secret',
      '*.docNumber',
      '*.docNumberEncrypted'
    ],
    censor: '[REDACTED]'
  },
  timestamp: pino.stdTimeFunctions.isoTime
});

module.exports = logger;
