const { ZodError } = require('zod');
const multer = require('multer');
const { Prisma } = require('@prisma/client');
const AppError = require('../utils/AppError');
const logger = require('../utils/logger');
const { sendError } = require('../utils/response');

const DEFAULT_ERROR_CODES = {
  400: 'BAD_REQUEST',
  401: 'UNAUTHORIZED',
  403: 'FORBIDDEN',
  404: 'NOT_FOUND',
  409: 'CONFLICT',
  422: 'UNPROCESSABLE_ENTITY',
  429: 'RATE_LIMITED',
  500: 'INTERNAL_ERROR'
};

function notFoundHandler(req, res, next) {
  next(new AppError(`Route not found: ${req.method} ${req.originalUrl}`, 404, null, 'ROUTE_NOT_FOUND'));
}

function errorHandler(err, req, res, _next) {
  let statusCode = err.statusCode || 500;
  let message = err.message || 'Internal server error';
  let data = err.details || null;
  let errors = null;
  let errorCode = err.errorCode || DEFAULT_ERROR_CODES[statusCode] || 'INTERNAL_ERROR';

  if (err instanceof SyntaxError && err.status === 400 && 'body' in err) {
    statusCode = 400;
    errorCode = 'MALFORMED_JSON';
    message = 'Malformed JSON payload in request body';
    errors = [{ field: 'body', message }];
  } else if (err instanceof ZodError) {
    statusCode = 400;
    errorCode = 'VALIDATION_ERROR';
    message = 'Validation failed';
    errors = err.errors.map((issue) => ({
      field: issue.path.join('.'),
      message: issue.message
    }));
    data = errors;
  } else if (err instanceof multer.MulterError) {
    statusCode = 400;
    errorCode = err.code === 'LIMIT_FILE_SIZE' ? 'FILE_TOO_LARGE' : 'FILE_UPLOAD_ERROR';
    message =
      err.code === 'LIMIT_FILE_SIZE'
        ? 'Uploaded file exceeds maximum allowed size of 5 MB'
        : `File upload error: ${err.message}`;
    errors = [{ field: err.field || 'file', message }];
  } else if (err instanceof Prisma.PrismaClientKnownRequestError) {
    if (err.code === 'P2002') {
      statusCode = 409;
      errorCode = 'DUPLICATE_RECORD';
      const target = Array.isArray(err.meta?.target) ? err.meta.target.join(', ') : 'record';
      message = `Duplicate value for ${target}`;
      errors = [{ field: target, message }];
    } else if (err.code === 'P2025') {
      statusCode = 404;
      errorCode = 'RECORD_NOT_FOUND';
      message = 'Requested record not found';
      errors = [{ message }];
    } else if (err.code === 'P2003') {
      statusCode = 400;
      errorCode = 'INVALID_REFERENCE';
      message = 'Invalid reference ID provided';
      errors = [{ message }];
    } else if (err.code === 'P2034') {
      statusCode = 409;
      errorCode = 'TRANSACTION_CONFLICT';
      message = 'Concurrent update conflict detected. Please retry the request.';
      errors = [{ message }];
    } else {
      statusCode = 400;
      errorCode = 'DATABASE_ERROR';
      message = 'Database request error';
    }
  } else if (err.name === 'JsonWebTokenError' || err.name === 'TokenExpiredError') {
    statusCode = 401;
    errorCode = err.name === 'TokenExpiredError' ? 'TOKEN_EXPIRED' : 'INVALID_TOKEN';
    message = err.name === 'TokenExpiredError' ? 'Token expired' : 'Invalid authentication token';
  }

  if (statusCode >= 500) {
    logger.error(
      {
        err: { message: err.message, stack: err.stack, name: err.name },
        path: req.originalUrl,
        method: req.method
      },
      'Unhandled server error'
    );
  } else {
    logger.warn(
      { statusCode, errorCode, message, path: req.originalUrl, method: req.method },
      'Client request error'
    );
  }

  return sendError(res, { statusCode, message, data, errors, errorCode });
}

module.exports = {
  notFoundHandler,
  errorHandler
};
