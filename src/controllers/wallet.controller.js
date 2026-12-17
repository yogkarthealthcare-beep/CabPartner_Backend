const asyncHandler = require('../middlewares/asyncHandler');
const walletService = require('../services/wallet.service');
const { sendSuccess } = require('../utils/response');

const getMyWallet = asyncHandler(async (req, res) => {
  const owner = walletService.resolveOwnerFromReqUser(req.user);
  const summary = await walletService.getWalletSummary(owner);
  return sendSuccess(res, {
    message: 'Wallet summary fetched successfully',
    data: summary
  });
});

const getWalletByUserId = asyncHandler(async (req, res) => {
  const summary = await walletService.getWalletSummary({ userId: req.params.userId });
  return sendSuccess(res, {
    message: 'User wallet summary fetched successfully',
    data: summary
  });
});

const addMoney = asyncHandler(async (req, res) => {
  const owner = walletService.resolveOwnerFromReqUser(req.user);
  const result = await walletService.addMoney({ owner, body: req.body });
  return sendSuccess(res, {
    statusCode: 201,
    message: 'Money added to wallet successfully',
    data: result
  });
});

const debitWallet = asyncHandler(async (req, res) => {
  const owner = walletService.resolveOwnerFromReqUser(req.user);
  const result = await walletService.debitWallet({ owner, body: req.body });
  return sendSuccess(res, {
    statusCode: 201,
    message: 'Wallet debited successfully',
    data: result
  });
});

const refundBooking = asyncHandler(async (req, res) => {
  const owner = walletService.resolveOwnerFromReqUser(req.user);
  const result = await walletService.refundBookingToWallet({ owner, body: req.body });
  return sendSuccess(res, {
    statusCode: 201,
    message: 'Booking refund credited to wallet successfully',
    data: result
  });
});

const payPendingPenalty = asyncHandler(async (req, res) => {
  const owner = walletService.resolveOwnerFromReqUser(req.user);
  const result = await walletService.payPendingPenalty({ owner });
  return sendSuccess(res, {
    statusCode: 200,
    message: result.settled
      ? 'Pending cancellation penalty settled via wallet'
      : 'No pending cancellation penalty due',
    data: result
  });
});

const listTransactions = asyncHandler(async (req, res) => {
  const owner = walletService.resolveOwnerFromReqUser(req.user);
  const result = await walletService.listTransactions({
    owner,
    reqRole: req.user.role,
    query: req.query
  });
  return sendSuccess(res, {
    message: 'Wallet transactions fetched successfully',
    data: result
  });
});

const getTransactionById = asyncHandler(async (req, res) => {
  const owner = walletService.resolveOwnerFromReqUser(req.user);
  const transaction = await walletService.getTransactionById({
    owner,
    reqRole: req.user.role,
    transactionId: req.params.transactionId
  });
  return sendSuccess(res, {
    message: 'Wallet transaction fetched successfully',
    data: { transaction }
  });
});

module.exports = {
  getMyWallet,
  getWalletByUserId,
  addMoney,
  debitWallet,
  refundBooking,
  payPendingPenalty,
  listTransactions,
  getTransactionById
};
