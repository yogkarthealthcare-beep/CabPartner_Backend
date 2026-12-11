-- Additive non-destructive migration for token-free OTP verification purpose support
ALTER TABLE "otps" ADD COLUMN IF NOT EXISTS "purpose" TEXT NOT NULL DEFAULT 'Login';
CREATE INDEX IF NOT EXISTS "otps_phone_purpose_isUsed_idx" ON "otps"("phone", "purpose", "isUsed");
