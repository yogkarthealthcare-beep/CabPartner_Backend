const asyncHandler = require('../middlewares/asyncHandler');
const authService = require('../services/auth.service');
const { sendSuccess } = require('../utils/response');

const sendOtp = asyncHandler(async (req, res) => {
  const result = await authService.sendOtp(req.body);
  return sendSuccess(res, {
    message: 'OTP sent successfully',
    data: result
  });
});

const verifyOtp = asyncHandler(async (req, res) => {
  const result = await authService.verifyOtp(req.body);
  return sendSuccess(res, {
    message: result.isNewUser ? 'OTP verified. Complete registration.' : 'Login successful',
    data: result
  });
});

const register = asyncHandler(async (req, res) => {
  const result = await authService.registerUser({
    countryCode: req.user.countryCode,
    phone: req.user.phone,
    ...req.body
  });

  return sendSuccess(res, {
    statusCode: 201,
    message: 'Registration completed successfully',
    data: result
  });
});

const refresh = asyncHandler(async (req, res) => {
  const result = await authService.refreshToken(req.user);
  return sendSuccess(res, {
    message: 'Token refreshed successfully',
    data: result
  });
});

const getMe = asyncHandler(async (req, res) => {
  const profile = await authService.getMe(req.user);
  return sendSuccess(res, {
    message: 'Profile fetched successfully',
    data: profile
  });
});

const logout = asyncHandler(async (req, res) => {
  await authService.logout({
    token: req.authToken,
    payload: req.authPayload
  });

  return sendSuccess(res, {
    message: 'Logged out successfully',
    data: null
  });
});

const adminLogin = asyncHandler(async (req, res) => {
  const result = await authService.adminLogin(req.body);
  return sendSuccess(res, {
    message: 'Admin login successful',
    data: result
  });
});

module.exports = {
  sendOtp,
  verifyOtp,
  register,
  getMe,
  logout,
  adminLogin,
  refresh
};
