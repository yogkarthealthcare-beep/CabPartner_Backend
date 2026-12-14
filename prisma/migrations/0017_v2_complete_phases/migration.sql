-- Additive non-destructive schema extensions for Phases 1-6

ALTER TABLE "negotiations"
  ADD COLUMN IF NOT EXISTS "vehicleId" TEXT,
  ADD COLUMN IF NOT EXISTS "proposedTerms" JSONB;

ALTER TABLE "agreements"
  ADD COLUMN IF NOT EXISTS "vehicleId" TEXT,
  ADD COLUMN IF NOT EXISTS "agreementVersion" INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS "tripTerms" JSONB,
  ADD COLUMN IF NOT EXISTS "paymentTerms" JSONB,
  ADD COLUMN IF NOT EXISTS "cancellationConditions" TEXT,
  ADD COLUMN IF NOT EXISTS "creatorAcceptedAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "driverAcceptedAt" TIMESTAMP(3);

ALTER TABLE "chats"
  ADD COLUMN IF NOT EXISTS "status" TEXT NOT NULL DEFAULT 'OPEN',
  ADD COLUMN IF NOT EXISTS "blockedById" TEXT,
  ADD COLUMN IF NOT EXISTS "reportedById" TEXT,
  ADD COLUMN IF NOT EXISTS "reportReason" TEXT;

ALTER TABLE "booking_chat_messages"
  ADD COLUMN IF NOT EXISTS "deliveryStatus" TEXT NOT NULL DEFAULT 'SENT';

CREATE TABLE IF NOT EXISTS "disputes" (
  "id" TEXT NOT NULL,
  "bookingId" TEXT NOT NULL,
  "raisedById" TEXT NOT NULL,
  "raisedByRole" TEXT NOT NULL,
  "againstUserId" TEXT,
  "reason" TEXT NOT NULL,
  "description" TEXT,
  "evidenceUrls" JSONB,
  "status" TEXT NOT NULL DEFAULT 'OPEN',
  "resolution" TEXT,
  "refundAmount" DECIMAL(12, 2),
  "resolvedById" TEXT,
  "resolvedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "disputes_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "disputes_bookingId_idx" ON "disputes"("bookingId");
CREATE INDEX IF NOT EXISTS "disputes_raisedById_idx" ON "disputes"("raisedById");
CREATE INDEX IF NOT EXISTS "disputes_status_idx" ON "disputes"("status");
