const dayjs = require('dayjs');
const utc = require('dayjs/plugin/utc');
const timezone = require('dayjs/plugin/timezone');
const prisma = require('../config/database');
const AppError = require('../utils/AppError');
const { paginatePrismaQuery } = require('../utils/pagination');
const settingsService = require('./settings.service');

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
    data: { readAt: new Date() }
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

  const created = await prisma.bookingChatMessage.create({
    data: {
      bookingId: booking.id,
      senderId: reqUser.id,
      senderRole,
      recipientId,
      messageText: finalText,
      isQuickMessage,
      quickMessageKey,
      suggestedReplies
    }
  });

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

module.exports = {
  CHAT_GATE_ERROR_MESSAGE,
  DEFAULT_QUICK_MESSAGES,
  evaluateChatEligibility,
  getChatOptions,
  getBookingChatMessages,
  sendBookingChatMessage,
  approveBookingDriver,
  formatChatMessage
};
