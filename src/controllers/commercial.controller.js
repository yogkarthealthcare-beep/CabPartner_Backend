const asyncHandler = require('../middlewares/asyncHandler');
const { sendSuccess } = require('../utils/response');
const commercialService = require('../services/commercial.service');

const createOrder = asyncHandler(async (req, res) => {
  const data = await commercialService.createPaymentOrder({ reqUser: req.user, body: req.body });
  return sendSuccess(res, {
    statusCode: 201,
    message: 'Payment order created successfully',
    data,
  });
});

const verifyPayment = asyncHandler(async (req, res) => {
  const data = await commercialService.verifyPayment({ reqUser: req.user, body: req.body });
  return sendSuccess(res, {
    message: 'Payment verified successfully',
    data,
  });
});

const getPaymentStatus = asyncHandler(async (req, res) => {
  const data = await commercialService.getPaymentStatus({
    reqUser: req.user,
    paymentId: req.params.paymentId,
  });
  return sendSuccess(res, {
    message: 'Payment status fetched successfully',
    data,
  });
});

const listDriverEarnings = asyncHandler(async (req, res) => {
  const data = await commercialService.listDriverEarnings({
    driverId: req.user.id,
    query: req.query,
  });
  return sendSuccess(res, {
    message: 'Driver earnings fetched successfully',
    data,
  });
});

const listBankAccounts = asyncHandler(async (req, res) => {
  const items = await commercialService.listBankAccounts(req.user.id);
  return sendSuccess(res, {
    message: 'Bank accounts fetched successfully',
    data: { items },
  });
});

const addBankAccount = asyncHandler(async (req, res) => {
  const data = await commercialService.addAndVerifyBankAccount({
    driverId: req.user.id,
    body: req.body,
  });
  return sendSuccess(res, {
    statusCode: 201,
    message: 'Bank account registered and verified successfully',
    data,
  });
});

const requestWithdrawal = asyncHandler(async (req, res) => {
  const data = await commercialService.requestWalletWithdrawal({
    reqUser: req.user,
    body: req.body,
  });
  return sendSuccess(res, {
    statusCode: 201,
    message: 'Withdrawal request submitted successfully',
    data,
  });
});

const listWithdrawals = asyncHandler(async (req, res) => {
  const data = await commercialService.listWithdrawals({
    userId: req.user.id,
    query: req.query,
  });
  return sendSuccess(res, {
    message: 'Withdrawal history fetched successfully',
    data,
  });
});

const getBookingSettlement = asyncHandler(async (req, res) => {
  const data = await commercialService.getBookingSettlementBreakdown({
    reqUser: req.user,
    bookingId: req.params.bookingId,
  });
  return sendSuccess(res, {
    message: 'Booking settlement breakdown fetched successfully',
    data,
  });
});

const listPlans = asyncHandler(async (req, res) => {
  const items = await commercialService.listSubscriptionPlans(req.query.role);
  return sendSuccess(res, {
    message: 'Subscription plans fetched successfully',
    data: { items },
  });
});

const getCurrentSubscription = asyncHandler(async (req, res) => {
  const data = await commercialService.getCurrentSubscription(req.user.id);
  return sendSuccess(res, {
    message: 'Current subscription fetched successfully',
    data,
  });
});

const purchaseSubscription = asyncHandler(async (req, res) => {
  const data = await commercialService.purchaseSubscription({
    reqUser: req.user,
    body: req.body,
  });
  return sendSuccess(res, {
    statusCode: 201,
    message: 'Subscription activated successfully',
    data,
  });
});

const verifySubscription = asyncHandler(async (req, res) => {
  const data = await commercialService.verifyAndActivateSubscription({
    reqUser: req.user,
    body: req.body,
  });
  return sendSuccess(res, {
    statusCode: 200,
    message: 'Subscription payment verified and activated',
    data,
  });
});

const renewSubscription = asyncHandler(async (req, res) => {
  const data = await commercialService.renewSubscription({
    reqUser: req.user,
    body: req.body,
  });
  return sendSuccess(res, {
    statusCode: 200,
    message: 'Subscription renewed successfully',
    data,
  });
});

const paymentWebhook = asyncHandler(async (req, res) => {
  const data = await commercialService.handlePaymentWebhook({
    rawBody: req.rawBody,
    signature: req.headers['x-razorpay-signature'],
    payload: req.body,
  });
  return sendSuccess(res, {
    message: 'Webhook processed',
    data,
  });
});

const refundPayment = asyncHandler(async (req, res) => {
  const data = await commercialService.refundPayment({
    reqUser: req.user,
    paymentId: req.params.paymentId,
    body: req.body,
  });
  return sendSuccess(res, {
    message: 'Payment refunded successfully',
    data,
  });
});

const listSubscriptionHistory = asyncHandler(async (req, res) => {
  const data = await commercialService.listSubscriptionHistory({
    userId: req.user.id,
    query: req.query,
  });
  return sendSuccess(res, {
    message: 'Subscription history fetched successfully',
    data,
  });
});

module.exports = {
  createOrder,
  verifyPayment,
  getPaymentStatus,
  paymentWebhook,
  refundPayment,
  listDriverEarnings,
  listBankAccounts,
  addBankAccount,
  requestWithdrawal,
  listWithdrawals,
  getBookingSettlement,
  listPlans,
  getCurrentSubscription,
  purchaseSubscription,
  verifySubscription,
  renewSubscription,
  listSubscriptionHistory,
};
