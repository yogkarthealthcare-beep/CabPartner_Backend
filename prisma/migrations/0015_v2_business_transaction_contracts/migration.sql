-- Additive non-destructive schema extensions for V2.0 business transaction contracts

ALTER TABLE "negotiations"
  ADD COLUMN IF NOT EXISTS "offeredById" TEXT,
  ADD COLUMN IF NOT EXISTS "offeredByRole" TEXT NOT NULL DEFAULT 'driver',
  ADD COLUMN IF NOT EXISTS "offerType" TEXT NOT NULL DEFAULT 'OFFER',
  ADD COLUMN IF NOT EXISTS "status" TEXT NOT NULL DEFAULT 'PENDING';

ALTER TABLE "payments"
  ADD COLUMN IF NOT EXISTS "linkTokenHash" TEXT,
  ADD COLUMN IF NOT EXISTS "linkStatus" TEXT NOT NULL DEFAULT 'ACTIVE',
  ADD COLUMN IF NOT EXISTS "singleUse" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS "expiresAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "usedAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "expiredAt" TIMESTAMP(3);

CREATE UNIQUE INDEX IF NOT EXISTS "payments_paymentLink_key" ON "payments"("paymentLink");

ALTER TABLE "driver_earnings"
  ADD COLUMN IF NOT EXISTS "commissionSettledAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "settlementRef" TEXT,
  ADD COLUMN IF NOT EXISTS "settlementNote" TEXT,
  ADD COLUMN IF NOT EXISTS "settledByAdminId" TEXT;
