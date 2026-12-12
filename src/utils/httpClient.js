const axios = require('axios');
const env = require('../config/env');
const logger = require('./logger');

const SENSITIVE_KEYS = new Set([
  'authorization',
  'x-api-key',
  'x-api-secret',
  'x-relay-secret',
  'apikey',
  'api_key',
  'apisecret',
  'api_secret',
  'authkey',
  'token',
  'access_token',
  'refresh_token',
  'otp',
  'otp_code',
  'password',
  'secret',
  'key_secret',
  'client_secret',
  'signature',
  'razorpay_signature',
  'aadhaar',
  'aadhaar_number',
  'pan',
  'pan_number',
  'id_number',
  'license_number',
  'dl_number',
  'rc_number',
  'docnumber',
  'mobile',
  'mobile_no',
  'phone'
]);

const FULL_REDACT_KEYS = new Set([
  'authorization',
  'x-api-secret',
  'x-relay-secret',
  'apisecret',
  'api_secret',
  'authkey',
  'token',
  'access_token',
  'refresh_token',
  'otp',
  'otp_code',
  'password',
  'secret',
  'key_secret',
  'client_secret',
  'signature',
  'razorpay_signature'
]);

function maskValue(val, key = '') {
  if (FULL_REDACT_KEYS.has(key)) return '[REDACTED]';
  const str = String(val);
  if (str.length <= 4) return '****';
  return `${'*'.repeat(Math.max(4, str.length - 4))}${str.slice(-4)}`;
}

function maskSensitiveData(input, depth = 0) {
  if (depth > 6 || input === null || input === undefined) return input;
  if (typeof input === 'string') {
    const trimmed = input.trim();
    if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
      try {
        return maskSensitiveData(JSON.parse(trimmed), depth + 1);
      } catch (_err) {
        return '[STRING_REDACTED]';
      }
    }
    return input;
  }
  if (typeof input !== 'object') return input;
  if (Array.isArray(input)) {
    return input.map((item) => maskSensitiveData(item, depth + 1));
  }
  const masked = {};
  for (const [key, value] of Object.entries(input)) {
    const lowerKey = key.toLowerCase();
    if (SENSITIVE_KEYS.has(lowerKey) || FULL_REDACT_KEYS.has(lowerKey)) {
      masked[key] = value ? maskValue(value, lowerKey) : value;
    } else if (typeof value === 'object' && value !== null) {
      masked[key] = maskSensitiveData(value, depth + 1);
    } else {
      masked[key] = value;
    }
  }
  return masked;
}

const httpClient = axios.create({
  timeout: env.httpClient.timeoutMs,
  headers: {
    'Content-Type': 'application/json'
  }
});

httpClient.interceptors.request.use(
  (config) => {
    config.metadata = { startTime: Date.now() };
    logger.info(
      {
        httpOutgoing: {
          method: (config.method || 'GET').toUpperCase(),
          url: `${config.baseURL || ''}${config.url || ''}`,
          headers: maskSensitiveData(config.headers || {}),
          params: maskSensitiveData(config.params || {}),
          data: maskSensitiveData(config.data)
        }
      },
      'Outgoing HTTP request'
    );
    return config;
  },
  (error) => {
    logger.error({ err: error.message }, 'Outgoing HTTP request setup error');
    return Promise.reject(error);
  }
);

function isRetryableError(error) {
  if (!error.response) {
    return true;
  }
  const status = error.response.status;
  return status >= 500 && status < 600;
}

httpClient.interceptors.response.use(
  (response) => {
    const durationMs = response.config?.metadata?.startTime
      ? Date.now() - response.config.metadata.startTime
      : null;

    logger.info(
      {
        httpOutgoingResponse: {
          method: (response.config?.method || 'GET').toUpperCase(),
          url: `${response.config?.baseURL || ''}${response.config?.url || ''}`,
          status: response.status,
          durationMs,
          data: maskSensitiveData(response.data)
        }
      },
      'Outgoing HTTP response'
    );
    return response;
  },
  async (error) => {
    const config = error.config || {};
    const durationMs = config.metadata?.startTime
      ? Date.now() - config.metadata.startTime
      : null;

    config.__retryCount = config.__retryCount || 0;
    const maxRetries = config.maxRetries !== undefined ? config.maxRetries : env.httpClient.maxRetries;

    if (isRetryableError(error) && config.__retryCount < maxRetries) {
      config.__retryCount += 1;
      const delayMs = 300 * Math.pow(2, config.__retryCount - 1);
      logger.warn(
        {
          url: `${config.baseURL || ''}${config.url || ''}`,
          attempt: config.__retryCount,
          delayMs,
          code: error.code,
          status: error.response?.status
        },
        'Retrying outgoing HTTP request'
      );
      await new Promise((resolve) => setTimeout(resolve, delayMs));
      return httpClient(config);
    }

    logger.error(
      {
        httpOutgoingError: {
          method: (config.method || 'GET').toUpperCase(),
          url: `${config.baseURL || ''}${config.url || ''}`,
          status: error.response?.status || null,
          code: error.code || null,
          durationMs,
          message: error.message,
          data: maskSensitiveData(error.response?.data)
        }
      },
      'Outgoing HTTP request failed'
    );

    return Promise.reject(error);
  }
);

module.exports = httpClient;
