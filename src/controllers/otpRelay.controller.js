const asyncHandler = require('../middlewares/asyncHandler');
const { sendSuccess } = require('../utils/response');
const otpRelayService = require('../services/otpRelay.service');

const sendOtp = asyncHandler(async (req, res) => {
  const data = await otpRelayService.sendOtp(req.body);
  return sendSuccess(res, {
    statusCode: 200,
    message: 'OTP sent successfully via SMS text message.',
    data,
  });
});

const verifyOtp = asyncHandler(async (req, res) => {
  const data = await otpRelayService.verifyOtp(req.body);
  return sendSuccess(res, {
    statusCode: 200,
    message: 'OTP verified successfully.',
    data,
  });
});

module.exports = {
  sendOtp,
  verifyOtp,
};
