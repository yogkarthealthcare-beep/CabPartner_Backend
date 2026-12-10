const { Prisma } = require('@prisma/client');
const { formatUserDate } = require('./dateFormat');

const DATE_ONLY_KEYS = new Set([
  'dob',
  'issuedDate',
  'issued_date',
  'issueDate',
  'issue_date',
  'expiryDate',
  'expiry_date',
  'registrationDate',
  'registration_date',
  'dlDob',
  'dl_dob',
  'dlIssueDate',
  'dl_issue_date',
  'dlValidUptoNt',
  'dl_valid_upto_nt',
  'dlValidUptoTr',
  'dl_valid_upto_tr',
  'aadhaarDob',
  'aadhaar_dob'
]);

function isDecimal(value) {
  return (
    value !== null &&
    typeof value === 'object' &&
    (Prisma.Decimal.isDecimal(value) || value.constructor?.name === 'Decimal')
  );
}

function serializeData(value, keyName = '') {
  if (value === null || value === undefined) {
    return value;
  }

  if (value instanceof Date) {
    const type = DATE_ONLY_KEYS.has(keyName) ? 'date' : 'datetime';
    return formatUserDate(value, type);
  }

  if (isDecimal(value)) {
    return Number(value.toString());
  }

  if (typeof value === 'bigint') {
    return value.toString();
  }

  if (Array.isArray(value)) {
    return value.map((item) => serializeData(item, keyName));
  }

  if (typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      if (v !== undefined) {
        out[k] = serializeData(v, k);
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

function sendError(
  res,
  { statusCode = 500, message = 'Internal server error', data = null, errors = null, errorCode = null } = {}
) {
  const normalizedErrors = Array.isArray(errors)
    ? errors
    : Array.isArray(data)
      ? data
      : data && typeof data === 'object'
        ? [data]
        : [];

  return res.status(statusCode).json({
    success: false,
    message,
    ...(errorCode ? { error_code: errorCode } : {}),
    errors: serializeData(normalizedErrors),
    data: serializeData(data)
  });
}

module.exports = {
  serializeData,
  sendSuccess,
  sendError
};
