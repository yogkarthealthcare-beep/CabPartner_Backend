const asyncHandler = require('../middlewares/asyncHandler');
const { sendSuccess } = require('../utils/response');
const disputeService = require('../services/dispute.service');

const raiseDispute = asyncHandler(async (req, res) => {
  const data = await disputeService.raiseDispute({
    reqUser: req.user,
    bookingId: req.params.bookingId,
    body: req.body,
  });
  return sendSuccess(res, {
    statusCode: 201,
    message: 'Dispute submitted successfully',
    data,
  });
});

const listBookingDisputes = asyncHandler(async (req, res) => {
  const data = await disputeService.listBookingDisputes({
    reqUser: req.user,
    bookingId: req.params.bookingId,
  });
  return sendSuccess(res, {
    message: 'Booking disputes fetched successfully',
    data,
  });
});

const listMyDisputes = asyncHandler(async (req, res) => {
  const data = await disputeService.listMyDisputes({
    reqUser: req.user,
    query: req.query,
  });
  return sendSuccess(res, {
    message: 'My disputes fetched successfully',
    data,
  });
});

module.exports = {
  raiseDispute,
  listBookingDisputes,
  listMyDisputes,
};
