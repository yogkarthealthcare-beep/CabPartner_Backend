const { ZodError } = require('zod');
const multer = require('multer');
const { Prisma } = require('@prisma/client');
const AppError = require('../utils/AppError');
const logger = require('../utils/logger');
const { sendError } = require('../utils/response');

function notFoundHandler(req, res, next) {
  next(new AppError(`Route not found: ${req.method} ${req.originalUrl}`, 404));
}

function errorHandler(err, req, res, _next) {
  let statusCode = err.statusCode || 500;
  let message = err.message || 'Internal server error';
  let data = err.details || null;

  if (err instanceof ZodError) {
    statusCode = 400;
    message = 'Validation failed';
    data = err.errors.map((issue) => ({
      field: issue.path.join('.'),
      message: issue.message
    }));
  } else if (err instanceof multer.MulterError) {
    statusCode = 400;
    message = `File upload error: ${err.message}`;
  } else if (err instanceof Prisma.PrismaClientKnownRequestError) {
    if (err.code === 'P2002') {
      statusCode = 409;
      const target = Array.isArray(err.meta?.target) ? err.meta.target.join(', ') : 'record';
      message = `Duplicate value for ${target}`;
    } else if (err.code === 'P2025') {
      statusCode = 404;
      message = 'Requested record not found';
    } else if (err.code === 'P2003') {
      statusCode = 400;
      message = 'Invalid reference ID provided';
    } else {
      statusCode = 400;
      message = 'Database request error';
    }
  } else if (err.name === 'JsonWebTokenError' || err.name === 'TokenExpiredError') {
    statusCode = 401;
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
      { statusCode, message, path: req.originalUrl, method: req.method },
      'Client request error'
    );
  }

  return sendError(res, { statusCode, message, data });
}

module.exports = {
  notFoundHandler,
  errorHandler
};
