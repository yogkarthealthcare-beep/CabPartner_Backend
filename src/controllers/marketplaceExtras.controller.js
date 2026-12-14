const asyncHandler = require('../middlewares/asyncHandler');
const { sendSuccess } = require('../utils/response');
const marketplaceExtrasService = require('../services/marketplaceExtras.service');

const listNegotiations = asyncHandler(async (req, res) => {
  const data = await marketplaceExtrasService.listNegotiations({
    reqUser: req.user,
    bookingId: req.params.bookingId
  });
  return sendSuccess(res, {
    message: 'Negotiation offers fetched successfully',
    data
  });
});

const createNegotiation = asyncHandler(async (req, res) => {
  const data = await marketplaceExtrasService.createNegotiation({
    reqUser: req.user,
    bookingId: req.params.bookingId,
    body: req.body
  });
  return sendSuccess(res, {
    statusCode: 201,
    message: 'Negotiation offer submitted successfully',
    data
  });
});

const respondNegotiation = asyncHandler(async (req, res) => {
  const data = await marketplaceExtrasService.respondToNegotiation({
    reqUser: req.user,
    bookingId: req.params.bookingId || null,
    negotiationId: req.params.negotiationId,
    body: req.body
  });
  return sendSuccess(res, {
    message: `Negotiation ${req.body.action === 'ACCEPT' ? 'accepted' : 'rejected'} successfully`,
    data
  });
});

const getAgreement = asyncHandler(async (req, res) => {
  const data = await marketplaceExtrasService.getAgreement({
    reqUser: req.user,
    bookingId: req.params.bookingId,
    driverId: req.query.driver_id
  });
  return sendSuccess(res, {
    message: 'Booking agreement fetched successfully',
    data
  });
});

const upsertAgreement = asyncHandler(async (req, res) => {
  const data = await marketplaceExtrasService.upsertOrAcceptAgreement({
    reqUser: req.user,
    bookingId: req.params.bookingId || null,
    agreementId: req.params.agreementId || null,
    body: req.body
  });
  return sendSuccess(res, {
    message: data.mutually_agreed
      ? 'Mutual booking agreement confirmed'
      : 'Booking agreement updated',
    data
  });
});

const rejectAgreement = asyncHandler(async (req, res) => {
  const data = await marketplaceExtrasService.rejectAgreement({
    reqUser: req.user,
    bookingId: req.params.bookingId,
    body: req.body
  });
  return sendSuccess(res, {
    message: 'Booking agreement rejected',
    data
  });
});

const listSavedBookings = asyncHandler(async (req, res) => {
  const data = await marketplaceExtrasService.listSavedBookings({
    reqUser: req.user,
    query: req.query
  });
  return sendSuccess(res, {
    message: 'Saved bookings fetched successfully',
    data
  });
});

const saveBooking = asyncHandler(async (req, res) => {
  const data = await marketplaceExtrasService.saveBooking({
    reqUser: req.user,
    bookingId: req.params.bookingId
  });
  return sendSuccess(res, {
    message: 'Booking saved to bookmarks',
    data
  });
});

const unsaveBooking = asyncHandler(async (req, res) => {
  const data = await marketplaceExtrasService.unsaveBooking({
    reqUser: req.user,
    bookingId: req.params.bookingId
  });
  return sendSuccess(res, {
    message: 'Booking removed from bookmarks',
    data
  });
});

const rateBooking = asyncHandler(async (req, res) => {
  const data = await marketplaceExtrasService.rateBooking({
    reqUser: req.user,
    bookingId: req.params.bookingId,
    body: req.body
  });
  return sendSuccess(res, {
    statusCode: 201,
    message: 'Rating submitted successfully',
    data
  });
});

const listUserRatings = asyncHandler(async (req, res) => {
  const data = await marketplaceExtrasService.listUserRatings({
    userId: req.params.userId,
    query: req.query
  });
  return sendSuccess(res, {
    message: 'User ratings fetched successfully',
    data
  });
});

const listMyRatings = asyncHandler(async (req, res) => {
  const data = await marketplaceExtrasService.listUserRatings({
    userId: req.user.id,
    query: req.query
  });
  return sendSuccess(res, {
    message: 'Your ratings fetched successfully',
    data
  });
});

const createBookingPaymentLink = asyncHandler(async (req, res) => {
  const data = await marketplaceExtrasService.createBookingPaymentLink({
    reqUser: req.user,
    bookingId: req.params.bookingId,
    body: req.body
  });
  return sendSuccess(res, {
    statusCode: 201,
    message: 'Booking payment link created successfully',
    data
  });
});

const getBookingPaymentLink = asyncHandler(async (req, res) => {
  const data = await marketplaceExtrasService.getBookingPaymentLink({
    reqUser: req.user,
    linkId: req.params.linkId,
    token: req.query.token
  });
  return sendSuccess(res, {
    message: 'Booking payment link fetched successfully',
    data
  });
});

const verifyBookingPaymentLink = asyncHandler(async (req, res) => {
  const data = await marketplaceExtrasService.verifyBookingPaymentLink({
    reqUser: req.user,
    linkId: req.params.linkId,
    token: req.body?.verification_token || req.query.token
  });
  return sendSuccess(res, {
    message: 'Booking payment link is valid',
    data
  });
});

const expireBookingPaymentLink = asyncHandler(async (req, res) => {
  const data = await marketplaceExtrasService.expireBookingPaymentLink({
    reqUser: req.user,
    linkId: req.params.linkId,
    reason: req.body?.reason
  });
  return sendSuccess(res, {
    message: 'Booking payment link expired successfully',
    data
  });
});

const createOrderForBookingPaymentLink = asyncHandler(async (req, res) => {
  const data = await marketplaceExtrasService.createOrderForBookingPaymentLink({
    reqUser: req.user,
    linkId: req.params.linkId
  });
  return sendSuccess(res, {
    statusCode: 201,
    message: 'Payment checkout order created for booking link',
    data
  });
});

const payBookingPaymentLink = asyncHandler(async (req, res) => {
  const data = await marketplaceExtrasService.payBookingPaymentLink({
    reqUser: req.user,
    linkId: req.params.linkId,
    body: req.body
  });
  return sendSuccess(res, {
    message: 'Booking payment link paid successfully',
    data
  });
});

const getSharedBookingByToken = asyncHandler(async (req, res) => {
  const data = await marketplaceExtrasService.getSharedBookingByToken({
    reqUser: req.user,
    token: req.params.token
  });
  return sendSuccess(res, {
    message: 'Shared booking link verified successfully',
    data
  });
});

const deleteBookingShareLink = asyncHandler(async (req, res) => {
  const data = await marketplaceExtrasService.deleteBookingShareLink({
    reqUser: req.user,
    bookingId: req.params.bookingId
  });
  return sendSuccess(res, {
    message: 'Booking share link invalidated successfully',
    data
  });
});

const listDriverBookingLinks = asyncHandler(async (req, res) => {
  const data = await marketplaceExtrasService.listDriverReceivedBookingLinks({
    reqUser: req.user,
    query: req.query
  });
  return sendSuccess(res, {
    message: 'Received booking links fetched successfully',
    data
  });
});

module.exports = {
  listNegotiations,
  createNegotiation,
  respondNegotiation,
  getAgreement,
  upsertAgreement,
  rejectAgreement,
  listSavedBookings,
  saveBooking,
  unsaveBooking,
  rateBooking,
  listUserRatings,
  listMyRatings,
  createBookingPaymentLink,
  getBookingPaymentLink,
  verifyBookingPaymentLink,
  expireBookingPaymentLink,
  createOrderForBookingPaymentLink,
  payBookingPaymentLink,
  getSharedBookingByToken,
  deleteBookingShareLink,
  listDriverBookingLinks
};
