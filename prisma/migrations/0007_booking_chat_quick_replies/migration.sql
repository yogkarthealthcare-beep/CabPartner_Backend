-- AlterTable bookings for driver approval tracking
ALTER TABLE "bookings"
ADD COLUMN "driverApprovalStatus" "DriverApprovalStatus" NOT NULL DEFAULT 'PENDING',
ADD COLUMN "driverApprovedAt" TIMESTAMP(3),
ADD COLUMN "driverApprovedBy" TEXT;

-- CreateTable quick_message_templates
CREATE TABLE "quick_message_templates" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "messageText" TEXT NOT NULL,
    "suggestedReplies" JSONB NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 1,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "quick_message_templates_pkey" PRIMARY KEY ("id")
);

-- CreateTable booking_chat_messages
CREATE TABLE "booking_chat_messages" (
    "id" TEXT NOT NULL,
    "bookingId" TEXT NOT NULL,
    "senderId" TEXT NOT NULL,
    "senderRole" "ChatSenderRole" NOT NULL,
    "recipientId" TEXT,
    "messageText" TEXT NOT NULL,
    "isQuickMessage" BOOLEAN NOT NULL DEFAULT false,
    "quickMessageKey" TEXT,
    "suggestedReplies" JSONB,
    "readAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "booking_chat_messages_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "quick_message_templates_key_key" ON "quick_message_templates"("key");

-- CreateIndex
CREATE INDEX "quick_message_templates_isActive_sortOrder_idx" ON "quick_message_templates"("isActive", "sortOrder");

-- CreateIndex
CREATE INDEX "booking_chat_messages_bookingId_createdAt_idx" ON "booking_chat_messages"("bookingId", "createdAt");

-- CreateIndex
CREATE INDEX "booking_chat_messages_senderId_idx" ON "booking_chat_messages"("senderId");

-- AddForeignKey
ALTER TABLE "booking_chat_messages" ADD CONSTRAINT "booking_chat_messages_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "bookings"("id") ON DELETE CASCADE ON UPDATE CASCADE;
