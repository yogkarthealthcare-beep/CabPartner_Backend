const jwt = require('jsonwebtoken');
const env = require('../config/env');
const prisma = require('../config/database');
const AppError = require('../utils/AppError');
const { sha256 } = require('../utils/crypto');

function extractBearerToken(req) {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    return null;
  }
  return header.slice(7).trim();
}

function authenticate({ allowRegistrationToken = false } = {}) {
  return async (req, _res, next) => {
    try {
      if (env.apiKey.required) {
        const providedKey = req.headers['x-api-key'];
        if (!providedKey || providedKey !== env.apiKey.value) {
          return next(new AppError('Invalid or missing X-API-Key header', 401, null, 'INVALID_API_KEY'));
        }
      }

      const token = extractBearerToken(req);
      if (!token) {
        return next(new AppError('Authentication token is required', 401, null, 'AUTH_TOKEN_REQUIRED'));
      }

      const tokenHash = sha256(token);
      const revoked = await prisma.revokedToken.findUnique({ where: { tokenHash } });
      if (revoked) {
        return next(new AppError('Token has been revoked. Please log in again.', 401));
      }

      const payload = jwt.verify(token, env.jwt.secret);
      req.authToken = token;
      req.authPayload = payload;

      if (payload.tokenType === 'registration') {
        if (!allowRegistrationToken) {
          return next(new AppError('Please complete registration before accessing this resource', 403));
        }
        req.user = {
          id: null,
          countryCode: payload.countryCode,
          phone: payload.phone,
          role: null,
          tokenType: 'registration'
        };
        return next();
      }

      if (payload.tokenType === 'admin') {
        const admin = await prisma.adminUser.findUnique({
          where: { id: payload.sub },
          select: {
            id: true,
            name: true,
            email: true,
            isActive: true,
            createdAt: true,
            updatedAt: true
          }
        });
        if (!admin || !admin.isActive) {
          return next(new AppError('Admin account is inactive or not found', 401));
        }
        req.user = { ...admin, role: 'admin', tokenType: 'admin' };
        return next();
      }

      if (payload.tokenType === 'user') {
        const user = await prisma.user.findUnique({
          where: { id: payload.sub }
        });
        if (!user || user.isDeleted) {
          return next(
            new AppError(
              user?.isDeleted ? 'Driver account has been deleted' : 'User account not found',
              401,
              null,
              user?.isDeleted ? 'ACCOUNT_DELETED' : 'USER_NOT_FOUND'
            )
          );
        }
        req.user = { ...user, tokenType: 'user' };
        return next();
      }

      return next(new AppError('Invalid token type', 401));
    } catch (err) {
      return next(err);
    }
  };
}

function authorizeRoles(...allowedRoles) {
  return (req, _res, next) => {
    if (!req.user || !req.user.role) {
      return next(new AppError('Access denied: insufficient permissions', 403));
    }
    if (!allowedRoles.includes(req.user.role)) {
      return next(new AppError('Access denied: role not permitted', 403));
    }
    return next();
  };
}

module.exports = {
  extractBearerToken,
  authenticate,
  authorizeRoles
};
