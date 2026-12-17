const express = require('express');
const walletController = require('../../controllers/wallet.controller');
const commercialController = require('../../controllers/commercial.controller');
const validate = require('../../middlewares/validate');
const { authenticate, authorizeRoles } = require('../../middlewares/auth');
const {
  addMoneySchema,
  debitWalletSchema,
  refundBookingSchema,
  listTransactionsQuerySchema,
  transactionIdParamSchema,
  userIdParamSchema
} = require('../../validators/wallet.validator');
const {
  withdrawWalletSchema,
  listPaginationSchema
} = require('../../validators/commercial.validator');

const router = express.Router();

const walletRoles = authorizeRoles('travelAgent', 'driver', 'admin');

router.use(authenticate(), walletRoles);

// Wallet summary & mutations
router.get('/', walletController.getMyWallet);

router.post('/add-money', validate({ body: addMoneySchema }), walletController.addMoney);

router.post('/debit', validate({ body: debitWalletSchema }), walletController.debitWallet);

router.post('/refund', validate({ body: refundBookingSchema }), walletController.refundBooking);
router.post('/pay-pending-penalty', walletController.payPendingPenalty);

router.post('/withdraw', validate({ body: withdrawWalletSchema }), commercialController.requestWithdrawal);
router.get('/withdrawals', validate({ query: listPaginationSchema }), commercialController.listWithdrawals);

// Transaction history routes MUST come before /:userId
router.get(
  '/transactions',
  validate({ query: listTransactionsQuerySchema }),
  walletController.listTransactions
);

router.get(
  '/transactions/:transactionId',
  validate({ params: transactionIdParamSchema }),
  walletController.getTransactionById
);

// Admin lookup by userId
router.get(
  '/:userId',
  authorizeRoles('admin'),
  validate({ params: userIdParamSchema }),
  walletController.getWalletByUserId
);

module.exports = router;
