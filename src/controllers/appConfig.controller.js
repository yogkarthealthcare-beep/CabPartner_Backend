const asyncHandler = require('../middlewares/asyncHandler');
const settingsService = require('../services/settings.service');
const { sendSuccess } = require('../utils/response');

const getAppConfig = asyncHandler(async (_req, res) => {
  const config = await settingsService.getAppConfig();
  return sendSuccess(res, {
    message: 'App configuration fetched successfully',
    data: config
  });
});

module.exports = {
  getAppConfig
};
