-- Cancel, Refund & Penalty Rules (Agent tiered penalty, wallet auto-deduct, monthly cancel limit, driver impact, policy consent)
ALTER TABLE "users"
  ADD COLUMN IF NOT EXISTS "pendingPenaltyAmount" DECIMAL(12,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "monthlyCancelCount" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "cancelCountMonth" TEXT,
  ADD COLUMN IF NOT EXISTS "subscriptionPriorityPenalty" INTEGER NOT NULL DEFAULT 0;

ALTER TABLE "bookings"
  ADD COLUMN IF NOT EXISTS "refundNotes" TEXT,
  ADD COLUMN IF NOT EXISTS "penaltyAmount" DECIMAL(12,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "penaltyStatus" TEXT,
  ADD COLUMN IF NOT EXISTS "cancellationPolicyAcceptedAt" TIMESTAMP(3);
