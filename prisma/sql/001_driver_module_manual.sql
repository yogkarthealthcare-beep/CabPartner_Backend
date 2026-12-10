-- Manual PostgreSQL Migration Script for CabPartner Driver Module
-- Safe & idempotent: uses IF NOT EXISTS and duplicate_object guards.
-- Can be executed directly in DBeaver on an existing production database.

ALTER TYPE "DocType" ADD VALUE IF NOT EXISTS 'bank';

DO $$ BEGIN CREATE TYPE "DriverAccountStatus" AS ENUM ('PENDING_REVIEW', 'APPROVED', 'REJECTED', 'SUSPENDED'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE "KycItemStatus" AS ENUM ('NOT_STARTED', 'OTP_SENT', 'PENDING', 'PENDING_PROVIDER', 'PENDING_ADMIN_REVIEW', 'VERIFIED', 'REJECTED', 'NAME_MISMATCH', 'EXPIRED', 'LOCKED'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE "VehicleDocType" AS ENUM ('RC', 'PUC', 'INSURANCE', 'PERMIT', 'FITNESS', 'OWNER_DECLARATION'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE "VehiclePhotoType" AS ENUM ('FRONT', 'BACK', 'LEFT', 'RIGHT', 'INTERIOR', 'NUMBER_PLATE'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE "SelectionStatus" AS ENUM ('PENDING_APPROVAL', 'APPROVED', 'REJECTED', 'WITHDRAWN'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE "DevicePlatform" AS ENUM ('ANDROID', 'IOS', 'WEB'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE "SosAlertStatus" AS ENUM ('OPEN', 'ACKNOWLEDGED', 'RESOLVED'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE "SupportTicketStatus" AS ENUM ('OPEN', 'IN_PROGRESS', 'RESOLVED', 'CLOSED'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE "SupportTicketPriority" AS ENUM ('LOW', 'MEDIUM', 'HIGH'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE "SettlementStatus" AS ENUM ('PENDING', 'SETTLED'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- Additive columns on existing tables
ALTER TABLE "users"
  ADD COLUMN IF NOT EXISTS "dob" DATE,
  ADD COLUMN IF NOT EXISTS "email" TEXT,
  ADD COLUMN IF NOT EXISTS "gender" TEXT,
  ADD COLUMN IF NOT EXISTS "city" TEXT,
  ADD COLUMN IF NOT EXISTS "state" TEXT,
  ADD COLUMN IF NOT EXISTS "address" TEXT,
  ADD COLUMN IF NOT EXISTS "pincode" TEXT,
  ADD COLUMN IF NOT EXISTS "profilePhoto" TEXT,
  ADD COLUMN IF NOT EXISTS "cabPartnerName" TEXT,
  ADD COLUMN IF NOT EXISTS "experienceYears" INTEGER,
  ADD COLUMN IF NOT EXISTS "languages" JSONB,
  ADD COLUMN IF NOT EXISTS "serviceCities" JSONB,
  ADD COLUMN IF NOT EXISTS "emergencyContactName" TEXT,
  ADD COLUMN IF NOT EXISTS "emergencyContactPhone" TEXT,
  ADD COLUMN IF NOT EXISTS "referralCode" TEXT,
  ADD COLUMN IF NOT EXISTS "fcmToken" TEXT,
  ADD COLUMN IF NOT EXISTS "lastLoginAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "termsAcceptedAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "privacyAcceptedAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "accountStatus" "DriverAccountStatus" NOT NULL DEFAULT 'PENDING_REVIEW',
  ADD COLUMN IF NOT EXISTS "suspendedReason" TEXT,
  ADD COLUMN IF NOT EXISTS "reviewedBy" TEXT,
  ADD COLUMN IF NOT EXISTS "reviewedAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "isAvailable" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "isDemo" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "isDeleted" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "deletedAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "cancellationCount" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "averageRating" DECIMAL(3,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "ratingCount" INTEGER NOT NULL DEFAULT 0;

CREATE INDEX IF NOT EXISTS "users_accountStatus_idx" ON "users"("accountStatus");
CREATE INDEX IF NOT EXISTS "users_city_idx" ON "users"("city");
CREATE INDEX IF NOT EXISTS "users_isDemo_idx" ON "users"("isDemo");

ALTER TABLE "vehicle_categories"
  ADD COLUMN IF NOT EXISTS "requiredDocs" JSONB;

ALTER TABLE "vehicles"
  ADD COLUMN IF NOT EXISTS "make" TEXT,
  ADD COLUMN IF NOT EXISTS "model" TEXT,
  ADD COLUMN IF NOT EXISTS "manufacturingYear" INTEGER,
  ADD COLUMN IF NOT EXISTS "color" TEXT,
  ADD COLUMN IF NOT EXISTS "seatingCapacity" INTEGER,
  ADD COLUMN IF NOT EXISTS "fuelType" TEXT,
  ADD COLUMN IF NOT EXISTS "acAvailable" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS "ownerName" TEXT,
  ADD COLUMN IF NOT EXISTS "vehicleClass" TEXT,
  ADD COLUMN IF NOT EXISTS "registrationDate" DATE,
  ADD COLUMN IF NOT EXISTS "rcFrontUrl" TEXT,
  ADD COLUMN IF NOT EXISTS "rcBackUrl" TEXT,
  ADD COLUMN IF NOT EXISTS "rcStatus" "KycItemStatus" NOT NULL DEFAULT 'NOT_STARTED',
  ADD COLUMN IF NOT EXISTS "isVerified" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "isActive" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "blacklistFlag" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "nocFlag" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "rejectionReason" TEXT,
  ADD COLUMN IF NOT EXISTS "verifiedAt" TIMESTAMP(3);

CREATE INDEX IF NOT EXISTS "vehicles_isVerified_idx" ON "vehicles"("isVerified");
CREATE INDEX IF NOT EXISTS "vehicles_isActive_idx" ON "vehicles"("isActive");

ALTER TABLE "user_documents"
  ADD COLUMN IF NOT EXISTS "fileBackUrl" TEXT,
  ADD COLUMN IF NOT EXISTS "kycStatus" "KycItemStatus" NOT NULL DEFAULT 'PENDING',
  ADD COLUMN IF NOT EXISTS "issuedDate" DATE,
  ADD COLUMN IF NOT EXISTS "expiryDate" DATE,
  ADD COLUMN IF NOT EXISTS "nameOnDoc" TEXT,
  ADD COLUMN IF NOT EXISTS "nameMatchScore" INTEGER,
  ADD COLUMN IF NOT EXISTS "attemptCount" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "lastAttemptAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "lockedUntil" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "extractedData" JSONB,
  ADD COLUMN IF NOT EXISTS "panAadhaarLinked" BOOLEAN,
  ADD COLUMN IF NOT EXISTS "reviewedBy" TEXT,
  ADD COLUMN IF NOT EXISTS "reviewedAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "overrideReason" TEXT;

CREATE INDEX IF NOT EXISTS "user_documents_kycStatus_idx" ON "user_documents"("kycStatus");

ALTER TABLE "verification_logs"
  ADD COLUMN IF NOT EXISTS "driverId" TEXT,
  ADD COLUMN IF NOT EXISTS "vehicleId" TEXT,
  ADD COLUMN IF NOT EXISTS "vehicleDocumentId" TEXT,
  ADD COLUMN IF NOT EXISTS "docType" TEXT,
  ADD COLUMN IF NOT EXISTS "endpoint" TEXT,
  ADD COLUMN IF NOT EXISTS "maskedRequest" JSONB,
  ADD COLUMN IF NOT EXISTS "encryptedResponse" TEXT,
  ADD COLUMN IF NOT EXISTS "httpStatus" INTEGER,
  ADD COLUMN IF NOT EXISTS "latencyMs" INTEGER,
  ADD COLUMN IF NOT EXISTS "result" TEXT;

ALTER TABLE "verification_logs" ALTER COLUMN "documentId" DROP NOT NULL;

CREATE INDEX IF NOT EXISTS "verification_logs_driverId_idx" ON "verification_logs"("driverId");
CREATE INDEX IF NOT EXISTS "verification_logs_docType_idx" ON "verification_logs"("docType");
CREATE INDEX IF NOT EXISTS "verification_logs_createdAt_idx" ON "verification_logs"("createdAt");

ALTER TABLE "bookings"
  ADD COLUMN IF NOT EXISTS "chatEnabled" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "tripStartOtpHash" TEXT,
  ADD COLUMN IF NOT EXISTS "tripStartOtpExpiresAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "arrivedAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "finalDistanceKm" DECIMAL(10,2),
  ADD COLUMN IF NOT EXISTS "tollCharges" DECIMAL(12,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "parkingCharges" DECIMAL(12,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "waitingCharges" DECIMAL(12,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "paymentMode" TEXT,
  ADD COLUMN IF NOT EXISTS "cashCollected" DECIMAL(12,2) NOT NULL DEFAULT 0;

-- New tables
CREATE TABLE IF NOT EXISTS "driver_kyc_details" (
  "id" TEXT PRIMARY KEY,
  "driverId" TEXT NOT NULL UNIQUE REFERENCES "users"("id") ON DELETE CASCADE,
  "aadhaarLast4" TEXT,
  "aadhaarName" TEXT,
  "aadhaarDob" DATE,
  "aadhaarGender" TEXT,
  "aadhaarState" TEXT,
  "aadhaarPincode" TEXT,
  "aadhaarRequestId" TEXT,
  "aadhaarOtpHash" TEXT,
  "aadhaarOtpExpiresAt" TIMESTAMP(3),
  "aadhaarResendCount" INTEGER NOT NULL DEFAULT 0,
  "aadhaarStatus" "KycItemStatus" NOT NULL DEFAULT 'NOT_STARTED',
  "aadhaarNameMatchScore" INTEGER,
  "aadhaarVerifiedAt" TIMESTAMP(3),
  "aadhaarAttemptCount" INTEGER NOT NULL DEFAULT 0,
  "aadhaarLastAttemptAt" TIMESTAMP(3),
  "aadhaarLockedUntil" TIMESTAMP(3),
  "aadhaarRejectionReason" TEXT,
  "panMasked" TEXT,
  "panEncrypted" TEXT,
  "panName" TEXT,
  "panStatus" "KycItemStatus" NOT NULL DEFAULT 'NOT_STARTED',
  "panNameMatchScore" INTEGER,
  "panAadhaarLinked" BOOLEAN,
  "panVerifiedAt" TIMESTAMP(3),
  "panAttemptCount" INTEGER NOT NULL DEFAULT 0,
  "panLastAttemptAt" TIMESTAMP(3),
  "panLockedUntil" TIMESTAMP(3),
  "panRejectionReason" TEXT,
  "dlMasked" TEXT,
  "dlEncrypted" TEXT,
  "dlName" TEXT,
  "dlDob" DATE,
  "dlIssueDate" DATE,
  "dlValidUptoNt" DATE,
  "dlValidUptoTr" DATE,
  "dlVehicleClasses" JSONB,
  "dlFrontUrl" TEXT,
  "dlBackUrl" TEXT,
  "dlStatus" "KycItemStatus" NOT NULL DEFAULT 'NOT_STARTED',
  "dlNameMatchScore" INTEGER,
  "dlVerifiedAt" TIMESTAMP(3),
  "dlAttemptCount" INTEGER NOT NULL DEFAULT 0,
  "dlLastAttemptAt" TIMESTAMP(3),
  "dlLockedUntil" TIMESTAMP(3),
  "dlRejectionReason" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS "driver_kyc_details_aadhaarLast4_aadhaarDob_idx" ON "driver_kyc_details"("aadhaarLast4", "aadhaarDob");
CREATE INDEX IF NOT EXISTS "driver_kyc_details_panMasked_idx" ON "driver_kyc_details"("panMasked");
CREATE INDEX IF NOT EXISTS "driver_kyc_details_dlMasked_idx" ON "driver_kyc_details"("dlMasked");

CREATE TABLE IF NOT EXISTS "driver_bank_accounts" (
  "id" TEXT PRIMARY KEY,
  "driverId" TEXT NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "accountHolderName" TEXT NOT NULL,
  "accountLast4" TEXT NOT NULL,
  "accountNumberEncrypted" TEXT NOT NULL,
  "ifsc" TEXT NOT NULL,
  "upiId" TEXT,
  "bankName" TEXT,
  "branch" TEXT,
  "nameAtBank" TEXT,
  "nameMatchScore" INTEGER,
  "status" "KycItemStatus" NOT NULL DEFAULT 'PENDING',
  "rejectionReason" TEXT,
  "providerRefId" TEXT,
  "attemptCount" INTEGER NOT NULL DEFAULT 0,
  "lastAttemptAt" TIMESTAMP(3),
  "lockedUntil" TIMESTAMP(3),
  "isPrimary" BOOLEAN NOT NULL DEFAULT true,
  "verifiedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS "driver_bank_accounts_driverId_idx" ON "driver_bank_accounts"("driverId");
CREATE INDEX IF NOT EXISTS "driver_bank_accounts_accountLast4_ifsc_idx" ON "driver_bank_accounts"("accountLast4", "ifsc");
CREATE INDEX IF NOT EXISTS "driver_bank_accounts_status_idx" ON "driver_bank_accounts"("status");

CREATE TABLE IF NOT EXISTS "vehicle_documents" (
  "id" TEXT PRIMARY KEY,
  "vehicleId" TEXT NOT NULL REFERENCES "vehicles"("id") ON DELETE CASCADE,
  "driverId" TEXT NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "docType" "VehicleDocType" NOT NULL,
  "documentNumberMasked" TEXT,
  "documentNumberEncrypted" TEXT,
  "issueDate" DATE,
  "expiryDate" DATE,
  "fileUrl" TEXT NOT NULL,
  "fileBackUrl" TEXT,
  "status" "KycItemStatus" NOT NULL DEFAULT 'PENDING',
  "providerName" TEXT,
  "providerRefId" TEXT,
  "extractedData" JSONB,
  "nameMatchScore" INTEGER,
  "attemptCount" INTEGER NOT NULL DEFAULT 0,
  "lastAttemptAt" TIMESTAMP(3),
  "lockedUntil" TIMESTAMP(3),
  "rejectionReason" TEXT,
  "expiryNotified30dAt" TIMESTAMP(3),
  "expiryNotified7dAt" TIMESTAMP(3),
  "verifiedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE("vehicleId", "docType")
);

CREATE INDEX IF NOT EXISTS "vehicle_documents_driverId_idx" ON "vehicle_documents"("driverId");
CREATE INDEX IF NOT EXISTS "vehicle_documents_status_idx" ON "vehicle_documents"("status");
CREATE INDEX IF NOT EXISTS "vehicle_documents_expiryDate_idx" ON "vehicle_documents"("expiryDate");

CREATE TABLE IF NOT EXISTS "vehicle_photos" (
  "id" TEXT PRIMARY KEY,
  "vehicleId" TEXT NOT NULL REFERENCES "vehicles"("id") ON DELETE CASCADE,
  "driverId" TEXT NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "photoType" "VehiclePhotoType" NOT NULL,
  "fileUrl" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE("vehicleId", "photoType")
);

CREATE INDEX IF NOT EXISTS "vehicle_photos_driverId_idx" ON "vehicle_photos"("driverId");

CREATE TABLE IF NOT EXISTS "kyc_consents" (
  "id" TEXT PRIMARY KEY,
  "driverId" TEXT NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "purpose" TEXT NOT NULL,
  "consentTextVersion" TEXT NOT NULL,
  "ip" TEXT,
  "userAgent" TEXT,
  "givenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS "kyc_consents_driverId_purpose_idx" ON "kyc_consents"("driverId", "purpose");

CREATE TABLE IF NOT EXISTS "booking_driver_selections" (
  "id" TEXT PRIMARY KEY,
  "bookingId" TEXT NOT NULL REFERENCES "bookings"("id") ON DELETE CASCADE,
  "driverId" TEXT NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "status" "SelectionStatus" NOT NULL DEFAULT 'PENDING_APPROVAL',
  "selectedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "approvedBy" TEXT,
  "approvedAt" TIMESTAMP(3),
  "rejectionReason" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE("bookingId", "driverId")
);

CREATE INDEX IF NOT EXISTS "booking_driver_selections_status_idx" ON "booking_driver_selections"("status");
CREATE INDEX IF NOT EXISTS "booking_driver_selections_driverId_idx" ON "booking_driver_selections"("driverId");

CREATE TABLE IF NOT EXISTS "booking_status_history" (
  "id" TEXT PRIMARY KEY,
  "bookingId" TEXT NOT NULL REFERENCES "bookings"("id") ON DELETE CASCADE,
  "fromStatus" TEXT,
  "toStatus" TEXT NOT NULL,
  "changedBy" TEXT,
  "role" TEXT,
  "reason" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS "booking_status_history_bookingId_createdAt_idx" ON "booking_status_history"("bookingId", "createdAt");

CREATE TABLE IF NOT EXISTS "driver_locations" (
  "id" TEXT PRIMARY KEY,
  "driverId" TEXT NOT NULL UNIQUE REFERENCES "users"("id") ON DELETE CASCADE,
  "latitude" DECIMAL(10,7) NOT NULL,
  "longitude" DECIMAL(10,7) NOT NULL,
  "heading" DECIMAL(6,2),
  "speed" DECIMAL(6,2),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS "device_tokens" (
  "id" TEXT PRIMARY KEY,
  "userId" TEXT NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "fcmToken" TEXT NOT NULL UNIQUE,
  "platform" "DevicePlatform" NOT NULL DEFAULT 'ANDROID',
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS "device_tokens_userId_idx" ON "device_tokens"("userId");

CREATE TABLE IF NOT EXISTS "ratings" (
  "id" TEXT PRIMARY KEY,
  "bookingId" TEXT NOT NULL REFERENCES "bookings"("id") ON DELETE CASCADE,
  "fromUserId" TEXT NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "toUserId" TEXT NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "fromRole" TEXT NOT NULL,
  "toRole" TEXT NOT NULL,
  "score" INTEGER NOT NULL,
  "comment" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE("bookingId", "fromUserId")
);

CREATE INDEX IF NOT EXISTS "ratings_toUserId_idx" ON "ratings"("toUserId");

CREATE TABLE IF NOT EXISTS "sos_alerts" (
  "id" TEXT PRIMARY KEY,
  "driverId" TEXT NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "bookingId" TEXT REFERENCES "bookings"("id") ON DELETE SET NULL,
  "latitude" DECIMAL(10,7) NOT NULL,
  "longitude" DECIMAL(10,7) NOT NULL,
  "note" TEXT,
  "status" "SosAlertStatus" NOT NULL DEFAULT 'OPEN',
  "resolvedBy" TEXT,
  "resolvedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS "sos_alerts_driverId_idx" ON "sos_alerts"("driverId");
CREATE INDEX IF NOT EXISTS "sos_alerts_status_idx" ON "sos_alerts"("status");

CREATE TABLE IF NOT EXISTS "support_tickets" (
  "id" TEXT PRIMARY KEY,
  "ticketNumber" TEXT NOT NULL UNIQUE,
  "driverId" TEXT NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "bookingId" TEXT,
  "subject" TEXT NOT NULL,
  "category" TEXT NOT NULL DEFAULT 'GENERAL',
  "status" "SupportTicketStatus" NOT NULL DEFAULT 'OPEN',
  "priority" "SupportTicketPriority" NOT NULL DEFAULT 'MEDIUM',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS "support_tickets_driverId_idx" ON "support_tickets"("driverId");
CREATE INDEX IF NOT EXISTS "support_tickets_status_idx" ON "support_tickets"("status");

CREATE TABLE IF NOT EXISTS "support_ticket_messages" (
  "id" TEXT PRIMARY KEY,
  "ticketId" TEXT NOT NULL REFERENCES "support_tickets"("id") ON DELETE CASCADE,
  "senderId" TEXT NOT NULL,
  "senderRole" TEXT NOT NULL,
  "message" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS "support_ticket_messages_ticketId_createdAt_idx" ON "support_ticket_messages"("ticketId", "createdAt");

CREATE TABLE IF NOT EXISTS "driver_earnings" (
  "id" TEXT PRIMARY KEY,
  "driverId" TEXT NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "bookingId" TEXT NOT NULL UNIQUE REFERENCES "bookings"("id") ON DELETE CASCADE,
  "baseFare" DECIMAL(12,2) NOT NULL,
  "tollCharges" DECIMAL(12,2) NOT NULL DEFAULT 0,
  "parkingCharges" DECIMAL(12,2) NOT NULL DEFAULT 0,
  "waitingCharges" DECIMAL(12,2) NOT NULL DEFAULT 0,
  "grossAmount" DECIMAL(12,2) NOT NULL,
  "commissionDeducted" DECIMAL(12,2) NOT NULL DEFAULT 0,
  "penaltyDeducted" DECIMAL(12,2) NOT NULL DEFAULT 0,
  "netEarning" DECIMAL(12,2) NOT NULL,
  "paymentMode" TEXT NOT NULL DEFAULT 'ONLINE',
  "cashCollected" DECIMAL(12,2) NOT NULL DEFAULT 0,
  "settlementStatus" "SettlementStatus" NOT NULL DEFAULT 'SETTLED',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS "driver_earnings_driverId_createdAt_idx" ON "driver_earnings"("driverId", "createdAt");

CREATE TABLE IF NOT EXISTS "audit_logs" (
  "id" TEXT PRIMARY KEY,
  "adminId" TEXT NOT NULL,
  "action" TEXT NOT NULL,
  "entity" TEXT NOT NULL,
  "entityId" TEXT NOT NULL,
  "before" JSONB,
  "after" JSONB,
  "ip" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS "audit_logs_adminId_idx" ON "audit_logs"("adminId");
CREATE INDEX IF NOT EXISTS "audit_logs_entity_entityId_idx" ON "audit_logs"("entity", "entityId");
CREATE INDEX IF NOT EXISTS "audit_logs_createdAt_idx" ON "audit_logs"("createdAt");
