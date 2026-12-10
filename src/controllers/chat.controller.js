const asyncHandler = require('../middlewares/asyncHandler');
const chatService = require('../services/chat.service');
const { sendSuccess } = require('../utils/response');

const getGlobalQuickOptions = asyncHandler(async (req, res) => {
  const result = await chatService.getChatOptions({
    bookingId: req.query.booking_id,
    reqUser: req.user
  });
  return sendSuccess(res, {
    message: 'Quick message options fetched successfully',
    data: result
  });
});

const getBookingChatOptions = asyncHandler(async (req, res) => {
  const result = await chatService.getChatOptions({
    bookingId: req.params.bookingId,
    reqUser: req.user
  });
  return sendSuccess(res, {
    message: 'Booking chat options fetched successfully',
    data: result
  });
});

const getBookingChatMessages = asyncHandler(async (req, res) => {
  const result = await chatService.getBookingChatMessages({
    bookingId: req.params.bookingId,
    reqUser: req.user,
    query: req.query
  });
  return sendSuccess(res, {
    message: 'Chat messages fetched successfully',
    data: result
  });
});

const sendBookingChatMessage = asyncHandler(async (req, res) => {
  const result = await chatService.sendBookingChatMessage({
    bookingId: req.params.bookingId,
    reqUser: req.user,
    body: req.body
  });
  return sendSuccess(res, {
    statusCode: 201,
    message: 'Message sent successfully',
    data: result
  });
});

const approveBookingDriver = asyncHandler(async (req, res) => {
  const result = await chatService.approveBookingDriver({
    bookingId: req.params.bookingId,
    body: req.body,
    reqUser: req.user
  });
  return sendSuccess(res, {
    message:
      result.driver_approval_status === 'APPROVED'
        ? 'Driver approved for booking and chat enabled'
        : 'Driver approval rejected and chat disabled',
    data: result
  });
});

module.exports = {
  getGlobalQuickOptions,
  getBookingChatOptions,
  getBookingChatMessages,
  sendBookingChatMessage,
  approveBookingDriver
};
