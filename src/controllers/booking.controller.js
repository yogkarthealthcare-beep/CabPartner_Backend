const asyncHandler = require('../middlewares/asyncHandler');
const bookingService = require('../services/booking.service');
const { sendSuccess } = require('../utils/response');

const estimatePricing = asyncHandler(async (req, res) => {
  const estimate = await bookingService.estimatePricing(req.body);
  return sendSuccess(res, {
    message: 'Pricing estimate calculated successfully',
    data: estimate
  });
});

const createBooking = asyncHandler(async (req, res) => {
  const result = await bookingService.createBooking({
    body: req.body,
    reqUser: req.user,
    forceDraft: false
  });
  return sendSuccess(res, {
    statusCode: 201,
    message:
      result.booking.status === 'PUBLISHED'
        ? 'Booking published successfully'
        : 'Booking draft saved successfully',
    data: result
  });
});

const createDraft = asyncHandler(async (req, res) => {
  const result = await bookingService.createBooking({
    body: req.body,
    reqUser: req.user,
    forceDraft: true
  });
  return sendSuccess(res, {
    statusCode: 201,
    message: 'Booking draft saved successfully',
    data: result
  });
});

const updateBookingStage = asyncHandler(async (req, res) => {
  const result = await bookingService.updateBookingStage({
    idOrCode: req.params.id,
    body: req.body,
    reqUser: req.user
  });
  return sendSuccess(res, {
    message:
      result.booking.status === 'PUBLISHED'
        ? 'Booking updated and published successfully'
        : `Booking saved at stage ${result.booking.current_stage}`,
    data: result
  });
});

const publishBooking = asyncHandler(async (req, res) => {
  const booking = await bookingService.publishBooking({
    idOrCode: req.params.id,
    body: req.body || {},
    reqUser: req.user
  });
  return sendSuccess(res, {
    message: 'Booking published successfully',
    data: { booking }
  });
});

const listBookings = asyncHandler(async (req, res) => {
  const result = await bookingService.listBookings(req.query, req.user);
  return sendSuccess(res, {
    message: 'Bookings fetched successfully',
    data: result
  });
});

const getMyPostedBookings = asyncHandler(async (req, res) => {
  const result = await bookingService.listMyPostedBookings({
    reqUser: req.user,
    query: req.query
  });
  return sendSuccess(res, {
    message: 'My posted bookings fetched successfully',
    data: result
  });
});

const getMyAcceptedBookings = asyncHandler(async (req, res) => {
  const result = await bookingService.listMyAcceptedBookings({
    reqUser: req.user,
    query: req.query
  });
  return sendSuccess(res, {
    message: 'My accepted bookings fetched successfully',
    data: result
  });
});

const getBookingById = asyncHandler(async (req, res) => {
  const booking = await bookingService.getBookingById(req.params.id, req.user);
  return sendSuccess(res, {
    message: 'Booking fetched successfully',
    data: { booking }
  });
});

module.exports = {
  estimatePricing,
  createBooking,
  createDraft,
  updateBookingStage,
  publishBooking,
  listBookings,
  getMyPostedBookings,
  getMyAcceptedBookings,
  getBookingById
};
