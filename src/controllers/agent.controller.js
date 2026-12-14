const asyncHandler = require('../middlewares/asyncHandler');
const { sendSuccess } = require('../utils/response');
const agentProfileService = require('../services/agentProfile.service');

const getProfile = asyncHandler(async (req, res) => {
  const data = await agentProfileService.getAgentProfile(req.user.id);
  return sendSuccess(res, {
    message: 'Agent profile fetched successfully',
    data: { agent: data },
  });
});

const updateProfile = asyncHandler(async (req, res) => {
  const data = await agentProfileService.updateAgentProfile(req.user.id, req.body);
  return sendSuccess(res, {
    message: 'Agent profile updated successfully',
    data: { agent: data },
  });
});

const updateProfilePhoto = asyncHandler(async (req, res) => {
  const data = await agentProfileService.updateAgentProfilePhoto(req.user.id, req.file);
  return sendSuccess(res, {
    message: 'Agent profile photo updated successfully',
    data,
  });
});

const changeMobile = asyncHandler(async (req, res) => {
  const data = await agentProfileService.changeMobileNumber({
    userId: req.user.id,
    body: req.body,
  });
  return sendSuccess(res, {
    message: 'Mobile number updated successfully',
    data: { agent: data },
  });
});

const deleteAccount = asyncHandler(async (req, res) => {
  const data = await agentProfileService.deleteAgentAccount({
    userId: req.user.id,
    authToken: req.authToken,
    authPayload: req.authPayload,
  });
  return sendSuccess(res, {
    message: 'Account deleted and personal data anonymised',
    data,
  });
});

const registerDeviceToken = asyncHandler(async (req, res) => {
  const data = await agentProfileService.registerAgentDeviceToken({
    userId: req.user.id,
    body: req.body,
  });
  return sendSuccess(res, {
    message: 'Device token registered successfully',
    data,
  });
});

const removeDeviceToken = asyncHandler(async (req, res) => {
  const data = await agentProfileService.removeAgentDeviceToken({
    userId: req.user.id,
    fcmToken: req.body?.fcm_token || req.query?.fcm_token || null,
  });
  return sendSuccess(res, {
    message: 'Device token removed successfully',
    data,
  });
});

const getCommissionLedger = asyncHandler(async (req, res) => {
  const data = await agentProfileService.getCreatorCommissionLedger({
    userId: req.user.id,
    query: req.query,
  });
  return sendSuccess(res, {
    message: 'Creator commission ledger fetched successfully',
    data,
  });
});

module.exports = {
  getProfile,
  updateProfile,
  updateProfilePhoto,
  changeMobile,
  deleteAccount,
  registerDeviceToken,
  removeDeviceToken,
  getCommissionLedger,
};
