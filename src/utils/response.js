const { Prisma } = require('@prisma/client');
const { formatUserDate } = require('./dateFormat');

function isDecimal(value) {
  return (
    value !== null &&
    typeof value === 'object' &&
    (Prisma.Decimal.isDecimal(value) || value.constructor?.name === 'Decimal')
  );
}

function serializeData(value) {
  if (value === null || value === undefined) {
    return value;
  }

  if (value instanceof Date) {
    return formatUserDate(value, 'datetime');
  }

  if (isDecimal(value)) {
    return Number(value.toString());
  }

  if (typeof value === 'bigint') {
    return value.toString();
  }

  if (Array.isArray(value)) {
    return value.map((item) => serializeData(item));
  }

  if (typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      if (v !== undefined) {
        out[k] = serializeData(v);
      }
    }
    return out;
  }

  return value;
}

function sendSuccess(res, { statusCode = 200, message = 'Success', data = null } = {}) {
  return res.status(statusCode).json({
    success: true,
    message,
    data: serializeData(data)
  });
}

function sendError(res, { statusCode = 500, message = 'Internal server error', data = null } = {}) {
  return res.status(statusCode).json({
    success: false,
    message,
    data: serializeData(data)
  });
}

module.exports = {
  serializeData,
  sendSuccess,
  sendError
};
