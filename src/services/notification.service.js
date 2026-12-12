const prisma = require('../config/database');
const env = require('../config/env');
const httpClient = require('../utils/httpClient');
const logger = require('../utils/logger');
const { paginatePrismaQuery } = require('../utils/pagination');

async function createAndDispatchNotification({
  userId,
  type = 'GENERAL',
  title,
  body,
  referenceId = null,
  data = null,
  tx = null,
}) {
  if (!userId || !title || !body) return null;

  const client = tx || prisma;
  const notification = await client.notification.create({
    data: {
      userId,
      type,
      title,
      body,
      referenceId,
      data: data || undefined,
      isRead: false,
    },
  });

  // Fire-and-forget FCM push when running in live FCM mode and not inside an uncommitted tx
  if (!tx && env.fcm.mode === 'live' && env.fcm.serverKey) {
    dispatchFcmPush({ userId, title, body, type, referenceId, data }).catch((err) => {
      logger.warn({ userId, err: err.message }, 'Non-blocking FCM push failed');
    });
  }

  return notification;
}

async function dispatchFcmPush({ userId, title, body, type, referenceId, data }) {
  const tokens = await prisma.deviceToken.findMany({
    where: { userId, isActive: true },
    select: { fcmToken: true },
  });

  if (!tokens.length) return { sent: 0 };

  let sent = 0;
  for (const row of tokens) {
    try {
      await httpClient.post(
        env.fcm.baseUrl,
        {
          to: row.fcmToken,
          notification: { title, body },
          data: {
            type: type || 'GENERAL',
            reference_id: referenceId || '',
            ...(data || {}),
          },
        },
        {
          headers: {
            Authorization: `key=${env.fcm.serverKey}`,
            'Content-Type': 'application/json',
          },
        }
      );
      sent += 1;
    } catch (err) {
      logger.warn({ userId, status: err.response?.status || null }, 'FCM send failed for device token');
    }
  }
  return { sent };
}

function formatNotification(n) {
  return {
    id: n.id,
    user_id: n.userId,
    type: n.type || 'GENERAL',
    title: n.title,
    body: n.body,
    reference_id: n.referenceId || null,
    data: n.data || null,
    is_read: n.isRead,
    read_at: n.readAt || null,
    created_at: n.createdAt,
  };
}

async function listNotifications(userId, { page = 1, limit = 20, cursor, is_read } = {}) {
  const where = { userId };
  if (typeof is_read === 'boolean') {
    where.isRead = is_read;
  }

  const [paginated, unreadCount] = await Promise.all([
    paginatePrismaQuery({
      model: prisma.notification,
      where,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      page,
      limit,
      cursor,
    }),
    prisma.notification.count({
      where: { userId, isRead: false },
    }),
  ]);

  return {
    items: paginated.items.map(formatNotification),
    unread_count: unreadCount,
    pagination: paginated.pagination,
  };
}

async function markAsRead(userId, notificationId) {
  const existing = await prisma.notification.findFirst({
    where: { id: notificationId, userId },
  });
  if (!existing) {
    return null;
  }

  const updated = existing.isRead
    ? existing
    : await prisma.notification.update({
        where: { id: existing.id },
        data: { isRead: true, readAt: new Date() },
      });

  return formatNotification(updated);
}

async function markAllAsRead(userId) {
  const result = await prisma.notification.updateMany({
    where: { userId, isRead: false },
    data: { isRead: true, readAt: new Date() },
  });

  return { marked_count: result.count };
}

async function getUnreadCount(userId) {
  const unreadCount = await prisma.notification.count({
    where: { userId, isRead: false },
  });
  return { unread_count: unreadCount };
}

module.exports = {
  createAndDispatchNotification,
  dispatchFcmPush,
  formatNotification,
  listNotifications,
  markAsRead,
  markAllAsRead,
  getUnreadCount,
};
