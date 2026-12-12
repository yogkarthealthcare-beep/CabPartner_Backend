const express = require('express');
const chatController = require('../../controllers/chat.controller');
const validate = require('../../middlewares/validate');
const { authenticate, authorizeRoles } = require('../../middlewares/auth');
const { quickOptionsQuerySchema } = require('../../validators/chat.validator');

const router = express.Router();

router.use(authenticate(), authorizeRoles('travelAgent', 'driver', 'admin'));

router.get(
  '/quick-options',
  validate({ query: quickOptionsQuerySchema }),
  chatController.getGlobalQuickOptions
);

router.get('/conversations', chatController.listConversations);

router.patch('/conversations/:conversationId/read', chatController.markConversationRead);

module.exports = router;
