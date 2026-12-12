const asyncHandler = require('../middlewares/asyncHandler');
const { sendSuccess } = require('../utils/response');
const bookingLifecycleService = require('../services/bookingLifecycle.service');

const acceptBooking = asyncHandler(async (req, res) => {
  const data = await bookingLifecycleService.acceptOrApplyBooking({
    reqUser: req.user,
    bookingId: req.params.bookingId,
    body: req.body,
  });
  return sendSuccess(res, {
    statusCode: 201,
    message: 'Booking application submitted successfully',
    data,
  });
});

const listApplications = asyncHandler(async (req, res) => {
  const data = await bookingLifecycleService.listBookingApplications({
    reqUser: req.user,
    bookingId: req.params.bookingId,
    query: req.query,
  });
  return sendSuccess(res, {
    message: 'Booking applicants fetched successfully',
    data,
  });
});

const assignDriver = asyncHandler(async (req, res) => {
  const data = await bookingLifecycleService.assignDriverToBooking({
    reqUser: req.user,
    bookingId: req.params.bookingId,
    body: req.body,
  });
  return sendSuccess(res, {
    message: 'Driver assigned to booking successfully',
    data,
  });
});

const confirmAssignment = asyncHandler(async (req, res) => {
  const data = await bookingLifecycleService.confirmDriverAssignment({
    reqUser: req.user,
    bookingId: req.params.bookingId,
    body: req.body,
  });
  return sendSuccess(res, {
    message: 'Driver assignment confirmed successfully',
    data,
  });
});

const listDriverTrips = asyncHandler(async (req, res) => {
  const data = await bookingLifecycleService.listDriverTrips({
    reqUser: req.user,
    query: req.query,
  });
  return sendSuccess(res, {
    message: 'Driver trips fetched successfully',
    data,
  });
});

const markArrived = asyncHandler(async (req, res) => {
  const data = await bookingLifecycleService.markDriverArrived({
    reqUser: req.user,
    bookingId: req.params.bookingId,
    body: req.body,
  });
  return sendSuccess(res, {
    message: 'Driver arrival recorded successfully',
    data,
  });
});

const startTrip = asyncHandler(async (req, res) => {
  const data = await bookingLifecycleService.startTrip({
    reqUser: req.user,
    bookingId: req.params.bookingId,
    body: req.body,
  });
  return sendSuccess(res, {
    message: 'Trip started successfully',
    data,
  });
});

const completeTrip = asyncHandler(async (req, res) => {
  const data = await bookingLifecycleService.completeTrip({
    reqUser: req.user,
    bookingId: req.params.bookingId,
    body: req.body,
  });
  return sendSuccess(res, {
    message: 'Trip completed successfully',
    data,
  });
});

const cancelBooking = asyncHandler(async (req, res) => {
  const data = await bookingLifecycleService.cancelBooking({
    reqUser: req.user,
    bookingId: req.params.bookingId,
    body: req.body,
  });
  return sendSuccess(res, {
    message: 'Booking cancelled successfully',
    data,
  });
});

const getTimeline = asyncHandler(async (req, res) => {
  const data = await bookingLifecycleService.getBookingTimeline({
    reqUser: req.user,
    bookingId: req.params.bookingId,
  });
  return sendSuccess(res, {
    message: 'Booking timeline fetched successfully',
    data,
  });
});

const getTracking = asyncHandler(async (req, res) => {
  const data = await bookingLifecycleService.getBookingTracking({
    reqUser: req.user,
    bookingId: req.params.bookingId,
  });
  return sendSuccess(res, {
    message: 'Booking tracking location fetched successfully',
    data,
  });
});

module.exports = {
  acceptBooking,
  listApplications,
  assignDriver,
  confirmAssignment,
  listDriverTrips,
  markArrived,
  startTrip,
  completeTrip,
  cancelBooking,
  getTimeline,
  getTracking,
};
