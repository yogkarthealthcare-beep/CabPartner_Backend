const asyncHandler = require('../middlewares/asyncHandler');
const authService = require('../services/auth.service');
const driverAuthService = require('../services/driverAuth.service');
const driverProfileService = require('../services/driverProfile.service');
const agentProfileService = require('../services/agentProfile.service');
const { sendSuccess } = require('../utils/response');

const sendOtp = asyncHandler(async (req, res) => {
  const result = await driverAuthService.sendDriverOtp(req.body);
  return sendSuccess(res, {
    message: 'Driver OTP sent successfully',
    data: result
  });
});

const verifyOtp = asyncHandler(async (req, res) => {
  const result = await driverAuthService.verifyDriverOtp(req.body);
  return sendSuccess(res, {
    message: result.is_new_user
      ? 'OTP verified. Complete driver registration.'
      : 'Driver login successful',
    data: result
  });
});

const logout = asyncHandler(async (req, res) => {
  await authService.logout({
    token: req.authToken,
    payload: req.authPayload
  });
  return sendSuccess(res, {
    message: 'Driver logged out successfully',
    data: null
  });
});

const register = asyncHandler(async (req, res) => {
  const result = await driverAuthService.registerDriver({
    countryCode: req.user.countryCode,
    phone: req.user.phone,
    body: req.body
  });
  return sendSuccess(res, {
    statusCode: 201,
    message: 'Driver registration completed successfully',
    data: result
  });
});

const getProfile = asyncHandler(async (req, res) => {
  const profile = await driverProfileService.getProfile(req.user.id);
  return sendSuccess(res, {
    message: 'Driver profile fetched successfully',
    data: { driver: profile }
  });
});

const updateProfile = asyncHandler(async (req, res) => {
  const profile = await driverProfileService.updateProfile(req.user.id, req.body);
  return sendSuccess(res, {
    message: 'Driver profile updated successfully',
    data: { driver: profile }
  });
});

const updateProfilePhoto = asyncHandler(async (req, res) => {
  const result = await driverProfileService.updateProfilePhoto(req.user.id, req.file);
  return sendSuccess(res, {
    message: 'Driver profile photo updated successfully',
    data: result
  });
});

const getOnboardingStatus = asyncHandler(async (req, res) => {
  const status = await driverProfileService.getOnboardingStatus(req.user.id);
  return sendSuccess(res, {
    message: 'Driver onboarding status fetched successfully',
    data: status
  });
});

const updateAvailability = asyncHandler(async (req, res) => {
  const result = await driverProfileService.updateAvailability(req.user.id, req.body);
  return sendSuccess(res, {
    message: result.is_available ? 'Driver is now available' : 'Driver is now offline',
    data: result
  });
});

const updateLocation = asyncHandler(async (req, res) => {
  const result = await driverProfileService.updateLocation(req.user.id, req.body);
  return sendSuccess(res, {
    message: 'Driver location updated successfully',
    data: result
  });
});

const updateDeviceToken = asyncHandler(async (req, res) => {
  const result = await driverProfileService.updateDeviceToken(req.user.id, req.body);
  return sendSuccess(res, {
    message: 'Device token registered successfully',
    data: result
  });
});

const removeDeviceToken = asyncHandler(async (req, res) => {
  const result = await driverProfileService.removeDeviceToken(
    req.user.id,
    req.body?.fcm_token || req.query?.fcm_token || null
  );
  return sendSuccess(res, {
    message: 'Device token removed successfully',
    data: result
  });
});

const deleteAccount = asyncHandler(async (req, res) => {
  const result = await driverProfileService.deleteDriverAccount({
    driverId: req.user.id,
    authToken: req.authToken,
    authPayload: req.authPayload
  });
  return sendSuccess(res, {
    message: 'Driver account deleted and personal data anonymised',
    data: result
  });
});

const changeMobile = asyncHandler(async (req, res) => {
  const result = await agentProfileService.changeMobileNumber({
    userId: req.user.id,
    body: req.body
  });
  return sendSuccess(res, {
    message: 'Driver mobile number updated successfully',
    data: { driver: result }
  });
});

module.exports = {
  sendOtp,
  verifyOtp,
  logout,
  register,
  getProfile,
  updateProfile,
  updateProfilePhoto,
  getOnboardingStatus,
  updateAvailability,
  updateLocation,
  updateDeviceToken,
  removeDeviceToken,
  deleteAccount,
  changeMobile
};
