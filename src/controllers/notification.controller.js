const asyncHandler = require('../middlewares/asyncHandler');
const AppError = require('../utils/AppError');
const { sendSuccess } = require('../utils/response');
const notificationService = require('../services/notification.service');

const listNotifications = asyncHandler(async (req, res) => {
  const page = Math.max(1, parseInt(req.query.page, 10) || 1);
  const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 20));
  const isRead =
    req.query.is_read === 'true'
      ? true
      : req.query.is_read === 'false'
        ? false
        : undefined;

  const data = await notificationService.listNotifications(req.user.id, {
    page,
    limit,
    cursor: req.query.cursor,
    is_read: isRead,
  });

  return sendSuccess(res, {
    message: 'Notifications fetched successfully',
    data,
  });
});

const markAsRead = asyncHandler(async (req, res) => {
  const updated = await notificationService.markAsRead(req.user.id, req.params.notificationId);
  if (!updated) {
    throw new AppError('Notification not found', 404, null, 'NOTIFICATION_NOT_FOUND');
  }
  return sendSuccess(res, {
    message: 'Notification marked as read',
    data: updated,
  });
});

const markAllAsRead = asyncHandler(async (req, res) => {
  const data = await notificationService.markAllAsRead(req.user.id);
  return sendSuccess(res, {
    message: 'All notifications marked as read',
    data,
  });
});

const getUnreadCount = asyncHandler(async (req, res) => {
  const data = await notificationService.getUnreadCount(req.user.id);
  return sendSuccess(res, {
    message: 'Unread notification count fetched successfully',
    data,
  });
});

module.exports = {
  listNotifications,
  markAsRead,
  markAllAsRead,
  getUnreadCount,
};
