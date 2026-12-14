const crypto = require('crypto');
const env = require('../config/env');
const AppError = require('./AppError');

function getVerificationSecret(provider) {
  if (provider === 'RAZORPAY' || env.payment.mode === 'razorpay') {
    if (!env.payment.razorpayKeySecret) {
      throw new AppError(
        'Razorpay key secret is not configured on the server',
        500,
        null,
        'PAYMENT_GATEWAY_NOT_CONFIGURED'
      );
    }
    return env.payment.razorpayKeySecret;
  }
  return env.payment.razorpayKeySecret || env.jwt.secret;
}

function computeGatewaySignature({ orderId, paymentId, provider = 'RAZORPAY' }) {
  const secret = getVerificationSecret(provider);
  return crypto
    .createHmac('sha256', secret)
    .update(`${orderId}|${paymentId}`)
    .digest('hex');
}

function verifyGatewaySignature({ orderId, paymentId, signature, provider = 'RAZORPAY' }) {
  if (!orderId || !paymentId) {
    return { valid: false, reason: 'gateway_order_id and gateway_payment_id are required' };
  }
  if (!signature) {
    return { valid: false, reason: 'gateway_signature is required for payment verification' };
  }
  const expectedSig = computeGatewaySignature({ orderId, paymentId, provider });
  const expectedBuf = Buffer.from(expectedSig, 'utf8');
  const providedBuf = Buffer.from(String(signature).trim(), 'utf8');
  if (expectedBuf.length !== providedBuf.length) {
    return { valid: false, reason: 'Gateway signature verification failed' };
  }
  const valid = crypto.timingSafeEqual(expectedBuf, providedBuf);
  return { valid, reason: valid ? null : 'Gateway signature verification failed' };
}

function buildMockCheckoutPayload({ orderId }) {
  if (env.payment.mode !== 'mock') return null;
  const mockPaymentId = `pay_mock_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
  const mockSignature = computeGatewaySignature({
    orderId,
    paymentId: mockPaymentId,
    provider: 'MOCK',
  });
  return {
    mock_payment_id: mockPaymentId,
    mock_signature: mockSignature,
  };
}

module.exports = {
  computeGatewaySignature,
  verifyGatewaySignature,
  buildMockCheckoutPayload,
};
