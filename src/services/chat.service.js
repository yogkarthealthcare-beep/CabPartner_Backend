const dayjs = require('dayjs');
const utc = require('dayjs/plugin/utc');
const timezone = require('dayjs/plugin/timezone');
const prisma = require('../config/database');
const AppError = require('../utils/AppError');
const { paginatePrismaQuery } = require('../utils/pagination');
const { toPublicUrl } = require('../config/uploads');
const settingsService = require('./settings.service');
const notificationService = require('./notification.service');
const { evaluateDriverMarketplaceAccess } = require('../utils/driverAccess');
const { broadcastToUser } = require('../utils/wsServer');

dayjs.extend(utc);
dayjs.extend(timezone);

const CHAT_GATE_ERROR_MESSAGE =
  'Chat will be enabled once the driver is approved for this booking by the company.';

const DEFAULT_QUICK_MESSAGES = [
  {
    key: 'REACHING_SHORTLY',
    message_text: 'Reaching your pickup location shortly.',
    suggested_replies: [
      'Okay, waiting at pickup point.',
      'Please call on arrival.',
      'Take your time, no rush.'
    ],
    sort_order: 1
  },
  {
    key: 'HEAVY_TRAFFIC',
    message_text: 'Heavy traffic on the way, it will take a little extra time.',
    suggested_replies: [
      'Okay, thanks for the update.',
      'How many minutes will it take?',
      "No problem, I'm waiting."
    ],
    sort_order: 2
  },
  {
    key: 'WAIT_AT_PICKUP',
    message_text: 'Please wait at your pickup location, I am on my way.',
    suggested_replies: [
      'Sure, staying right here.',
      'Sharing my live spot now.',
      'Okay, see you soon.'
    ],
    sort_order: 3
  },
  {
    key: 'ARRIVED_AT_PICKUP',
    message_text: 'I have arrived at the pickup point.',
    suggested_replies: [
      'Coming down now.',
      'On my way to the cab.',
      'Please wait 2 minutes.'
    ],
    sort_order: 4
  }
];

const DEFAULT_FOLLOWUP_REPLIES = [
  'Okay, got it.',
  'Please call me.',
  'Thanks for the update.'
];

function getDisplayTimezone() {
  return settingsService.getCachedSetting('timezone', 'Asia/Kolkata');
}

function evaluateChatEligibility(booking) {
  const hasDriver = Boolean(booking.assignedDriverId);
  const isCancelled = ['CANCELLED', 'cancelled'].includes(booking.status);
  const isRejected = booking.driverApprovalStatus === 'REJECTED';
  const isApproved =
    booking.driverApprovalStatus === 'APPROVED' ||
    ['DRIVER_APPROVED', 'CONFIRMED', 'confirmed', 'started'].includes(booking.status);

  const chatEnabled = Boolean(hasDriver && isApproved && !isRejected && !isCancelled);

  return {
    chat_enabled: chatEnabled,
    approval_status: booking.driverApprovalStatus || 'PENDING',
    booking_status: booking.status,
    assigned_driver_id: booking.assignedDriverId || null
  };
}

async function resolveBookingOrThrow(idOrCode) {
  const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
    idOrCode
  );
  const booking = await prisma.booking.findFirst({
    where: isUuid
      ? { id: idOrCode }
      : { bookingCode: { equals: idOrCode, mode: 'insensitive' } },
    include: {
      assignedDriver: {
        select: { id: true, name: true, phone: true, countryCode: true, role: true }
      }
    }
  });

  if (!booking) {
    throw new AppError(`Booking not found for identifier: ${idOrCode}`, 404);
  }
  return booking;
}

function assertAuthorizedForBookingChat(booking, reqUser) {
  if (!reqUser) {
    throw new AppError('Authentication required', 401);
  }
  if (reqUser.role === 'admin') return;
  if (booking.creatorId && booking.creatorId === reqUser.id) return;
  if (booking.assignedDriverId && booking.assignedDriverId === reqUser.id) return;

  throw new AppError('You are not authorized to access chat for this booking', 403);
}

function assertChatEnabledOrThrow(booking) {
  const eligibility = evaluateChatEligibility(booking);
  if (!eligibility.chat_enabled) {
    throw new AppError(CHAT_GATE_ERROR_MESSAGE, 403, eligibility);
  }
  return eligibility;
}

async function loadQuickMessageTemplates() {
  const rows = await prisma.quickMessageTemplate.findMany({
    where: { isActive: true },
    orderBy: { sortOrder: 'asc' }
  });

  if (rows.length === 0) {
    return DEFAULT_QUICK_MESSAGES;
  }

  return rows.map((row) => ({
    id: row.id,
    key: row.key,
    message_text: row.messageText,
    suggested_replies: Array.isArray(row.suggestedReplies) ? row.suggestedReplies : [],
    sort_order: row.sortOrder
  }));
}

function formatChatMessage(msg) {
  if (!msg) return null;
  const tz = getDisplayTimezone();
  const zoned = dayjs(msg.createdAt).tz(tz);

  return {
    id: msg.id,
    booking_id: msg.bookingId,
    sender_id: msg.senderId,
    sender_role: msg.senderRole,
    recipient_id: msg.recipientId || null,
    message_text: msg.messageText,
    is_quick_message: msg.isQuickMessage,
    quick_message_key: msg.quickMessageKey || null,
    suggested_replies: Array.isArray(msg.suggestedReplies) ? msg.suggestedReplies : [],
    delivery_status: msg.readAt ? 'READ' : (msg.deliveryStatus || 'SENT'),
    read_at: msg.readAt ? msg.readAt.toISOString() : null,
    date: zoned.format('YYYY-MM-DD'),
    time: zoned.format('HH:mm:ss'),
    created_at: msg.createdAt.toISOString()
  };
}

async function getChatOptions({ bookingId, reqUser }) {
  const quickMessages = await loadQuickMessageTemplates();

  if (!bookingId) {
    return {
      chat_enabled: null,
      approval_status: null,
      quick_messages: quickMessages
    };
  }

  const booking = await resolveBookingOrThrow(bookingId);
  assertAuthorizedForBookingChat(booking, reqUser);
  const eligibility = evaluateChatEligibility(booking);

  return {
    booking_id: booking.id,
    booking_code: booking.bookingCode,
    ...eligibility,
    assigned_driver: booking.assignedDriver || null,
    quick_messages: quickMessages
  };
}

async function getBookingChatMessages({ bookingId, reqUser, query }) {
  const booking = await resolveBookingOrThrow(bookingId);
  assertAuthorizedForBookingChat(booking, reqUser);
  const eligibility = assertChatEnabledOrThrow(booking);

  const result = await paginatePrismaQuery({
    model: prisma.bookingChatMessage,
    where: { bookingId: booking.id },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    page: query.page,
    limit: query.limit,
    cursor: query.cursor
  });

  // Mark messages sent by other party as read
  await prisma.bookingChatMessage.updateMany({
    where: {
      bookingId: booking.id,
      senderId: { not: reqUser.id },
      readAt: null
    },
    data: { readAt: new Date(), deliveryStatus: 'READ' }
  });

  // Present each chunk chronologically (oldest -> newest) for chat UI
  const chronologicalItems = result.items.slice().reverse().map(formatChatMessage);

  const latestMsg = await prisma.bookingChatMessage.findFirst({
    where: { bookingId: booking.id },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }]
  });

  const latestSuggestedReplies = Array.isArray(latestMsg?.suggestedReplies)
    ? latestMsg.suggestedReplies
    : [];

  return {
    booking_id: booking.id,
    booking_code: booking.bookingCode,
    ...eligibility,
    assigned_driver: booking.assignedDriver || null,
    latest_suggested_replies: latestSuggestedReplies,
    items: chronologicalItems,
    pagination: result.pagination
  };
}

async function sendBookingChatMessage({ bookingId, reqUser, body }) {
  const booking = await resolveBookingOrThrow(bookingId);
  assertAuthorizedForBookingChat(booking, reqUser);
  const eligibility = assertChatEnabledOrThrow(booking);

  const templates = await loadQuickMessageTemplates();

  let matchedTemplate = null;
  if (body.quick_message_key) {
    matchedTemplate = templates.find(
      (t) => t.key.toUpperCase() === body.quick_message_key.trim().toUpperCase()
    );
    if (!matchedTemplate) {
      throw new AppError(`Quick message template not found for key: ${body.quick_message_key}`, 400);
    }
  } else if (body.quick_message_id) {
    matchedTemplate = templates.find(
      (t) =>
        t.id === body.quick_message_id ||
        t.key.toUpperCase() === body.quick_message_id.trim().toUpperCase()
    );
    if (!matchedTemplate) {
      throw new AppError(`Quick message template not found for id: ${body.quick_message_id}`, 400);
    }
  } else if (body.quick_message_text) {
    const target = body.quick_message_text.trim().toLowerCase();
    matchedTemplate = templates.find((t) => t.message_text.toLowerCase() === target) || null;
  } else if (body.message_text) {
    const target = body.message_text.trim().toLowerCase();
    matchedTemplate = templates.find((t) => t.message_text.toLowerCase() === target) || null;
  }

  let finalText = body.message_text || body.selected_reply_text || body.quick_message_text;
  let isQuickMessage = false;
  let quickMessageKey = null;
  let suggestedReplies = DEFAULT_FOLLOWUP_REPLIES;

  if (matchedTemplate) {
    finalText = body.message_text || matchedTemplate.message_text;
    isQuickMessage = true;
    quickMessageKey = matchedTemplate.key;
    suggestedReplies = matchedTemplate.suggested_replies;
  } else if (body.quick_message_text) {
    isQuickMessage = true;
  }

  let senderRole = 'USER';
  if (reqUser.role === 'admin') {
    senderRole = 'ADMIN';
  } else if (booking.assignedDriverId && reqUser.id === booking.assignedDriverId) {
    senderRole = 'DRIVER';
  }

  const recipientId =
    senderRole === 'DRIVER'
      ? booking.creatorId || booking.adminCreatorId || null
      : booking.assignedDriverId || null;

  const blockedChat = await prisma.chat.findFirst({
    where: { bookingId: booking.id, status: 'BLOCKED' }
  });
  if (blockedChat) {
    throw new AppError('This conversation has been blocked and cannot receive new messages', 403, null, 'CHAT_BLOCKED');
  }

  const created = await prisma.bookingChatMessage.create({
    data: {
      bookingId: booking.id,
      senderId: reqUser.id,
      senderRole,
      recipientId,
      messageText: finalText,
      isQuickMessage,
      quickMessageKey,
      suggestedReplies,
      deliveryStatus: 'SENT'
    }
  });

  if (recipientId) {
    const wsDelivered = broadcastToUser(recipientId, 'NEW_MESSAGE', {
      booking_id: booking.id,
      message: formatChatMessage(created)
    });
    if (wsDelivered > 0) {
      await prisma.bookingChatMessage.update({
        where: { id: created.id },
        data: { deliveryStatus: 'DELIVERED' }
      });
      created.deliveryStatus = 'DELIVERED';
    }
    notificationService
      .createAndDispatchNotification({
        userId: recipientId,
        type: 'NEW_CHAT_MESSAGE',
        title: `New message (${booking.bookingCode || booking.id})`,
        body: finalText.slice(0, 120),
        referenceId: booking.id,
        data: { booking_id: booking.id, message_id: created.id }
      })
      .catch(() => {});
  }

  const formatted = formatChatMessage(created);

  return {
    ...eligibility,
    message: formatted,
    suggested_replies: formatted.suggested_replies
  };
}

async function approveBookingDriver({ bookingId, body, reqUser }) {
  const booking = await resolveBookingOrThrow(bookingId);

  const driver = await prisma.user.findUnique({
    where: { id: body.driver_id },
    select: { id: true, name: true, phone: true, countryCode: true, role: true }
  });

  if (!driver) {
    throw new AppError(`Driver user not found for id: ${body.driver_id}`, 404);
  }
  if (driver.role !== 'driver') {
    throw new AppError('Assigned user must have the driver role', 400);
  }

  const isApproved = body.approval_status === 'APPROVED';

  let nextBookingStatus = booking.status;
  if (isApproved) {
    if (body.confirm_booking) {
      nextBookingStatus = 'CONFIRMED';
    } else if (['DRAFT', 'PUBLISHED', 'open', 'DRIVER_APPROVED'].includes(booking.status)) {
      nextBookingStatus = 'DRIVER_APPROVED';
    }
  } else if (booking.status === 'DRIVER_APPROVED') {
    nextBookingStatus = 'PUBLISHED';
  }

  const updated = await prisma.booking.update({
    where: { id: booking.id },
    data: {
      assignedDriverId: driver.id,
      driverApprovalStatus: body.approval_status,
      driverApprovedAt: isApproved ? new Date() : null,
      driverApprovedBy: reqUser.id,
      status: nextBookingStatus
    },
    include: {
      assignedDriver: {
        select: { id: true, name: true, phone: true, countryCode: true, role: true }
      }
    }
  });

  const eligibility = evaluateChatEligibility(updated);

  return {
    booking_id: updated.id,
    booking_code: updated.bookingCode,
    status: updated.status,
    driver_approval_status: updated.driverApprovalStatus,
    driver_approved_at: updated.driverApprovedAt ? updated.driverApprovedAt.toISOString() : null,
    assigned_driver: updated.assignedDriver,
    chat_enabled: eligibility.chat_enabled
  };
}

async function listConversations({ reqUser, query }) {
  const page = Math.max(1, parseInt(query.page, 10) || 1);
  const limit = Math.min(100, Math.max(1, parseInt(query.limit, 10) || 20));

  const where = {
    assignedDriverId: { not: null },
    ...(reqUser.role === 'admin'
      ? {}
      : {
          OR: [{ creatorId: reqUser.id }, { assignedDriverId: reqUser.id }]
        })
  };

  const paginated = await paginatePrismaQuery({
    model: prisma.booking,
    where,
    include: {
      creator: {
        select: { id: true, name: true, profilePhoto: true, role: true }
      },
      assignedDriver: {
        select: { id: true, name: true, profilePhoto: true, role: true }
      },
      bookingChatMessages: {
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: 1
      }
    },
    orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
    page,
    limit,
    cursor: query.cursor
  });

  const bookingIds = paginated.items.map((b) => b.id);
  const unreadCounts = bookingIds.length
    ? await prisma.bookingChatMessage.groupBy({
        by: ['bookingId'],
        where: {
          bookingId: { in: bookingIds },
          senderId: { not: reqUser.id },
          readAt: null
        },
        _count: { _all: true }
      })
    : [];

  const unreadMap = new Map(unreadCounts.map((u) => [u.bookingId, u._count._all]));

  const items = paginated.items.map((b) => {
    const isDriverCaller = b.assignedDriverId === reqUser.id;
    const participant = isDriverCaller ? b.creator : b.assignedDriver;
    const lastMsg = b.bookingChatMessages?.[0] || null;
    const eligibility = evaluateChatEligibility(b);

    return {
      conversation_id: b.id,
      booking_id: b.id,
      booking_code: b.bookingCode,
      booking_status: b.status,
      participant_id: participant?.id || null,
      participant_name: participant?.name || null,
      participant_role: participant?.role || null,
      profile_photo_url: participant?.profilePhoto ? toPublicUrl(participant.profilePhoto) : null,
      last_message: lastMsg?.messageText || null,
      last_message_time: lastMsg?.createdAt || null,
      unread_count: unreadMap.get(b.id) || 0,
      chat_enabled: eligibility.chat_enabled
    };
  });

  return {
    items,
    pagination: paginated.pagination
  };
}

async function markConversationRead({ conversationId, reqUser }) {
  const booking = await resolveBookingOrThrow(conversationId);
  assertAuthorizedForBookingChat(booking, reqUser);

  const now = new Date();
  const result = await prisma.bookingChatMessage.updateMany({
    where: {
      bookingId: booking.id,
      senderId: { not: reqUser.id },
      readAt: null
    },
    data: { readAt: now, deliveryStatus: 'READ' }
  });

  const peerId = booking.assignedDriverId === reqUser.id ? booking.creatorId : booking.assignedDriverId;
  if (peerId) {
    broadcastToUser(peerId, 'MESSAGES_READ', {
      conversation_id: booking.id,
      booking_id: booking.id,
      read_at: now.toISOString()
    });
  }

  return {
    conversation_id: booking.id,
    booking_id: booking.id,
    marked_count: result.count,
    read_at: now
  };
}

async function requestBookingChat({ bookingId, reqUser, body = {} }) {
  const booking = await resolveBookingOrThrow(bookingId);
  if (reqUser.role === 'driver') {
    const access = await evaluateDriverMarketplaceAccess(reqUser);
    if (!access.can_view_private_details) {
      throw new AppError(
        access.reason_message,
        403,
        { requires_subscription: !access.has_active_subscription },
        access.reason_code
      );
    }
  }

  const agentId = booking.creatorId || booking.adminCreatorId;
  const driverId = reqUser.role === 'driver' ? reqUser.id : (body.driver_id || booking.assignedDriverId);
  if (!agentId || !driverId) {
    throw new AppError('Both booking creator and driver_id are required to initiate chat', 400, null, 'PARTICIPANTS_REQUIRED');
  }
  if (reqUser.role === 'travelAgent' && booking.creatorId !== reqUser.id) {
    throw new AppError('Only booking creator can request chat with a driver', 403, null, 'FORBIDDEN');
  }

  const chat = await prisma.chat.upsert({
    where: {
      bookingId_agentId_driverId: { bookingId: booking.id, agentId, driverId }
    },
    update: { status: 'OPEN' },
    create: {
      bookingId: booking.id,
      agentId,
      driverId,
      status: 'OPEN'
    }
  });

  if (['PUBLISHED', 'open'].includes(booking.status)) {
    await prisma.booking.update({
      where: { id: booking.id },
      data: {
        status: 'chatStarted',
        chatEnabled: true,
        ...(booking.assignedDriverId ? {} : { assignedDriverId: driverId, driverApprovalStatus: 'APPROVED' })
      }
    });
  }

  const recipientId = reqUser.id === driverId ? agentId : driverId;
  if (recipientId) {
    broadcastToUser(recipientId, 'CHAT_REQUESTED', {
      booking_id: booking.id,
      chat_id: chat.id,
      requested_by: reqUser.id
    });
    await notificationService.createAndDispatchNotification({
      userId: recipientId,
      type: 'CHAT_REQUEST',
      title: `Chat Request (${booking.bookingCode || booking.id})`,
      body: `${reqUser.name || 'Partner'} started a booking chat with you.`,
      referenceId: booking.id,
      data: { booking_id: booking.id, chat_id: chat.id }
    });
  }

  return {
    chat_id: chat.id,
    booking_id: booking.id,
    booking_code: booking.bookingCode,
    agent_id: agentId,
    driver_id: driverId,
    status: chat.status,
    chat_enabled: true
  };
}

async function getUnreadChatCount(reqUser) {
  const bookings = await prisma.booking.findMany({
    where: {
      assignedDriverId: { not: null },
      OR: [{ creatorId: reqUser.id }, { assignedDriverId: reqUser.id }]
    },
    select: { id: true }
  });
  const ids = bookings.map((b) => b.id);
  const unreadCount = ids.length
    ? await prisma.bookingChatMessage.count({
        where: {
          bookingId: { in: ids },
          senderId: { not: reqUser.id },
          readAt: null
        }
      })
    : 0;

  return { unread_count: unreadCount };
}

async function reportOrBlockConversation({ conversationId, reqUser, action, reason }) {
  const booking = await resolveBookingOrThrow(conversationId);
  assertAuthorizedForBookingChat(booking, reqUser);

  const agentId = booking.creatorId || booking.adminCreatorId;
  const driverId = booking.assignedDriverId;
  if (!agentId || !driverId) {
    throw new AppError('Conversation participants not found', 404, null, 'CONVERSATION_NOT_FOUND');
  }

  const isBlock = action === 'BLOCK';
  const chat = await prisma.chat.upsert({
    where: { bookingId_agentId_driverId: { bookingId: booking.id, agentId, driverId } },
    update: {
      status: isBlock ? 'BLOCKED' : 'REPORTED',
      ...(isBlock ? { blockedById: reqUser.id } : { reportedById: reqUser.id }),
      reportReason: reason || null
    },
    create: {
      bookingId: booking.id,
      agentId,
      driverId,
      status: isBlock ? 'BLOCKED' : 'REPORTED',
      ...(isBlock ? { blockedById: reqUser.id } : { reportedById: reqUser.id }),
      reportReason: reason || null
    }
  });

  if (isBlock) {
    await prisma.booking.update({
      where: { id: booking.id },
      data: { chatEnabled: false }
    });
  }

  return {
    chat_id: chat.id,
    conversation_id: booking.id,
    status: chat.status,
    reason: chat.reportReason || null
  };
}

module.exports = {
  CHAT_GATE_ERROR_MESSAGE,
  DEFAULT_QUICK_MESSAGES,
  evaluateChatEligibility,
  getChatOptions,
  getBookingChatMessages,
  sendBookingChatMessage,
  approveBookingDriver,
  listConversations,
  markConversationRead,
  requestBookingChat,
  getUnreadChatCount,
  reportOrBlockConversation,
  formatChatMessage
};
