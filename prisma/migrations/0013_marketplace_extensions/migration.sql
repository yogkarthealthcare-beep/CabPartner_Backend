-- Additive non-destructive schema extensions for Phases 1, 2 & 3
ALTER TABLE "users"
  ADD COLUMN IF NOT EXISTS "agencyName" TEXT,
  ADD COLUMN IF NOT EXISTS "businessType" TEXT,
  ADD COLUMN IF NOT EXISTS "gstNumber" TEXT,
  ADD COLUMN IF NOT EXISTS "driverType" TEXT,
  ADD COLUMN IF NOT EXISTS "isInactive" BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE "vehicles"
  ADD COLUMN IF NOT EXISTS "ownershipType" TEXT,
  ADD COLUMN IF NOT EXISTS "isAvailable" BOOLEAN NOT NULL DEFAULT true;

ALTER TABLE "bookings"
  ADD COLUMN IF NOT EXISTS "assignedVehicleId" TEXT,
  ADD COLUMN IF NOT EXISTS "requireDriverConfirmation" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "tripStartOtpEncrypted" TEXT,
  ADD COLUMN IF NOT EXISTS "arrivedLat" DECIMAL(10, 7),
  ADD COLUMN IF NOT EXISTS "arrivedLng" DECIMAL(10, 7),
  ADD COLUMN IF NOT EXISTS "startLat" DECIMAL(10, 7),
  ADD COLUMN IF NOT EXISTS "startLng" DECIMAL(10, 7),
  ADD COLUMN IF NOT EXISTS "endLat" DECIMAL(10, 7),
  ADD COLUMN IF NOT EXISTS "endLng" DECIMAL(10, 7),
  ADD COLUMN IF NOT EXISTS "extraCharges" DECIMAL(12, 2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "finalFare" DECIMAL(12, 2),
  ADD COLUMN IF NOT EXISTS "platformCommission" DECIMAL(12, 2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "driverEarnings" DECIMAL(12, 2),
  ADD COLUMN IF NOT EXISTS "paymentStatus" TEXT NOT NULL DEFAULT 'PENDING',
  ADD COLUMN IF NOT EXISTS "cancelledBy" TEXT,
  ADD COLUMN IF NOT EXISTS "cancelledAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "cancellationCharges" DECIMAL(12, 2) NOT NULL DEFAULT 0;

ALTER TABLE "booking_driver_selections"
  ADD COLUMN IF NOT EXISTS "vehicleId" TEXT,
  ADD COLUMN IF NOT EXISTS "offeredPrice" DECIMAL(12, 2),
  ADD COLUMN IF NOT EXISTS "offeredCommission" DECIMAL(12, 2),
  ADD COLUMN IF NOT EXISTS "notes" TEXT,
  ADD COLUMN IF NOT EXISTS "driverConfirmedAt" TIMESTAMP(3);

ALTER TABLE "booking_status_history"
  ADD COLUMN IF NOT EXISTS "remarks" TEXT,
  ADD COLUMN IF NOT EXISTS "latitude" DECIMAL(10, 7),
  ADD COLUMN IF NOT EXISTS "longitude" DECIMAL(10, 7);

ALTER TABLE "payments"
  ALTER COLUMN "bookingId" DROP NOT NULL,
  ADD COLUMN IF NOT EXISTS "userId" TEXT,
  ADD COLUMN IF NOT EXISTS "purpose" TEXT NOT NULL DEFAULT 'BOOKING_PAYMENT',
  ADD COLUMN IF NOT EXISTS "provider" TEXT NOT NULL DEFAULT 'RAZORPAY',
  ADD COLUMN IF NOT EXISTS "currency" TEXT NOT NULL DEFAULT 'INR',
  ADD COLUMN IF NOT EXISTS "idempotencyKey" TEXT,
  ADD COLUMN IF NOT EXISTS "receipt" TEXT,
  ADD COLUMN IF NOT EXISTS "signatureVerified" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "metadata" JSONB,
  ADD COLUMN IF NOT EXISTS "failureReason" TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS "payments_gatewayPaymentId_key" ON "payments"("gatewayPaymentId");
CREATE UNIQUE INDEX IF NOT EXISTS "payments_idempotencyKey_key" ON "payments"("idempotencyKey");
CREATE INDEX IF NOT EXISTS "payments_userId_idx" ON "payments"("userId");

ALTER TABLE "payouts"
  ADD COLUMN IF NOT EXISTS "bankAccountId" TEXT,
  ADD COLUMN IF NOT EXISTS "transactionRef" TEXT,
  ADD COLUMN IF NOT EXISTS "failureReason" TEXT;

ALTER TABLE "subscription_plans"
  ADD COLUMN IF NOT EXISTS "code" TEXT,
  ADD COLUMN IF NOT EXISTS "bookingLimit" INTEGER,
  ADD COLUMN IF NOT EXISTS "commissionRate" DECIMAL(5, 2),
  ADD COLUMN IF NOT EXISTS "applicableRole" TEXT NOT NULL DEFAULT 'ALL',
  ADD COLUMN IF NOT EXISTS "sortOrder" INTEGER NOT NULL DEFAULT 0;

CREATE UNIQUE INDEX IF NOT EXISTS "subscription_plans_code_key" ON "subscription_plans"("code");

ALTER TABLE "subscriptions"
  ADD COLUMN IF NOT EXISTS "paymentId" TEXT,
  ADD COLUMN IF NOT EXISTS "amountPaid" DECIMAL(12, 2);

ALTER TABLE "notifications"
  ADD COLUMN IF NOT EXISTS "type" TEXT,
  ADD COLUMN IF NOT EXISTS "referenceId" TEXT,
  ADD COLUMN IF NOT EXISTS "data" JSONB,
  ADD COLUMN IF NOT EXISTS "readAt" TIMESTAMP(3);

CREATE INDEX IF NOT EXISTS "notifications_createdAt_idx" ON "notifications"("createdAt");

CREATE TABLE IF NOT EXISTS "financial_audit_logs" (
  "id" TEXT NOT NULL,
  "userId" TEXT,
  "bookingId" TEXT,
  "paymentId" TEXT,
  "payoutId" TEXT,
  "action" TEXT NOT NULL,
  "amount" DECIMAL(12, 2) NOT NULL,
  "currency" TEXT NOT NULL DEFAULT 'INR',
  "balanceBefore" DECIMAL(12, 2),
  "balanceAfter" DECIMAL(12, 2),
  "referenceId" TEXT,
  "idempotencyKey" TEXT,
  "metadata" JSONB,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "financial_audit_logs_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "financial_audit_logs_idempotencyKey_key" ON "financial_audit_logs"("idempotencyKey");
CREATE INDEX IF NOT EXISTS "financial_audit_logs_userId_idx" ON "financial_audit_logs"("userId");
CREATE INDEX IF NOT EXISTS "financial_audit_logs_bookingId_idx" ON "financial_audit_logs"("bookingId");
CREATE INDEX IF NOT EXISTS "financial_audit_logs_paymentId_idx" ON "financial_audit_logs"("paymentId");
CREATE INDEX IF NOT EXISTS "financial_audit_logs_payoutId_idx" ON "financial_audit_logs"("payoutId");
CREATE INDEX IF NOT EXISTS "financial_audit_logs_createdAt_idx" ON "financial_audit_logs"("createdAt");
