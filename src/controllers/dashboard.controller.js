const asyncHandler = require('../middlewares/asyncHandler');
const { sendSuccess } = require('../utils/response');
const dashboardService = require('../services/dashboard.service');

const getAgentDashboard = asyncHandler(async (req, res) => {
  const data = await dashboardService.getAgentDashboard(req.user.id, req.query);
  return sendSuccess(res, {
    message: 'Agent dashboard fetched successfully',
    data,
  });
});

const getDriverDashboard = asyncHandler(async (req, res) => {
  const data = await dashboardService.getDriverDashboard(req.user.id, req.query);
  return sendSuccess(res, {
    message: 'Driver dashboard fetched successfully',
    data,
  });
});

module.exports = {
  getAgentDashboard,
  getDriverDashboard,
};
