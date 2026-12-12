const express = require('express');
const notificationController = require('../../controllers/notification.controller');
const { authenticate, authorizeRoles } = require('../../middlewares/auth');

const router = express.Router();

router.use(authenticate(), authorizeRoles('travelAgent', 'driver', 'admin'));

router.get('/unread-count', notificationController.getUnreadCount);
router.patch('/read-all', notificationController.markAllAsRead);
router.get('/', notificationController.listNotifications);
router.patch('/:notificationId/read', notificationController.markAsRead);

module.exports = router;
