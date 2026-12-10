-- Additive extensions to existing tables (non-destructive)
ALTER TABLE "users"
ADD COLUMN "dob" DATE,
ADD COLUMN "email" TEXT,
ADD COLUMN "gender" TEXT,
ADD COLUMN "city" TEXT,
ADD COLUMN "state" TEXT,
ADD COLUMN "address" TEXT,
ADD COLUMN "pincode" TEXT,
ADD COLUMN "profilePhoto" TEXT,
ADD COLUMN "cabPartnerName" TEXT,
ADD COLUMN "experienceYears" INTEGER,
ADD COLUMN "languages" JSONB,
ADD COLUMN "serviceCities" JSONB,
ADD COLUMN "emergencyContactName" TEXT,
ADD COLUMN "emergencyContactPhone" TEXT,
ADD COLUMN "referralCode" TEXT,
ADD COLUMN "fcmToken" TEXT,
ADD COLUMN "lastLoginAt" TIMESTAMP(3),
ADD COLUMN "termsAcceptedAt" TIMESTAMP(3),
ADD COLUMN "privacyAcceptedAt" TIMESTAMP(3),
ADD COLUMN "accountStatus" "DriverAccountStatus" NOT NULL DEFAULT 'PENDING_REVIEW',
ADD COLUMN "suspendedReason" TEXT,
ADD COLUMN "reviewedBy" TEXT,
ADD COLUMN "reviewedAt" TIMESTAMP(3),
ADD COLUMN "isAvailable" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "isDemo" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "isDeleted" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "deletedAt" TIMESTAMP(3),
ADD COLUMN "cancellationCount" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN "averageRating" DECIMAL(3,2) NOT NULL DEFAULT 0,
ADD COLUMN "ratingCount" INTEGER NOT NULL DEFAULT 0;

CREATE INDEX "users_accountStatus_idx" ON "users"("accountStatus");
CREATE INDEX "users_city_idx" ON "users"("city");
CREATE INDEX "users_isDemo_idx" ON "users"("isDemo");

ALTER TABLE "vehicle_categories"
ADD COLUMN "requiredDocs" JSONB;

ALTER TABLE "vehicles"
ADD COLUMN "make" TEXT,
ADD COLUMN "model" TEXT,
ADD COLUMN "manufacturingYear" INTEGER,
ADD COLUMN "color" TEXT,
ADD COLUMN "seatingCapacity" INTEGER,
ADD COLUMN "fuelType" TEXT,
ADD COLUMN "acAvailable" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN "ownerName" TEXT,
ADD COLUMN "vehicleClass" TEXT,
ADD COLUMN "registrationDate" DATE,
ADD COLUMN "rcFrontUrl" TEXT,
ADD COLUMN "rcBackUrl" TEXT,
ADD COLUMN "rcStatus" "KycItemStatus" NOT NULL DEFAULT 'NOT_STARTED',
ADD COLUMN "isVerified" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "isActive" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "blacklistFlag" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "nocFlag" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "rejectionReason" TEXT,
ADD COLUMN "verifiedAt" TIMESTAMP(3);

CREATE INDEX "vehicles_isVerified_idx" ON "vehicles"("isVerified");
CREATE INDEX "vehicles_isActive_idx" ON "vehicles"("isActive");

ALTER TABLE "user_documents"
ADD COLUMN "fileBackUrl" TEXT,
ADD COLUMN "kycStatus" "KycItemStatus" NOT NULL DEFAULT 'PENDING',
ADD COLUMN "issuedDate" DATE,
ADD COLUMN "expiryDate" DATE,
ADD COLUMN "nameOnDoc" TEXT,
ADD COLUMN "nameMatchScore" INTEGER,
ADD COLUMN "attemptCount" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN "lastAttemptAt" TIMESTAMP(3),
ADD COLUMN "lockedUntil" TIMESTAMP(3),
ADD COLUMN "extractedData" JSONB,
ADD COLUMN "panAadhaarLinked" BOOLEAN,
ADD COLUMN "reviewedBy" TEXT,
ADD COLUMN "reviewedAt" TIMESTAMP(3),
ADD COLUMN "overrideReason" TEXT;

CREATE INDEX "user_documents_kycStatus_idx" ON "user_documents"("kycStatus");

ALTER TABLE "verification_logs"
ADD COLUMN "driverId" TEXT,
ADD COLUMN "vehicleId" TEXT,
ADD COLUMN "vehicleDocumentId" TEXT,
ADD COLUMN "docType" TEXT,
ADD COLUMN "endpoint" TEXT,
ADD COLUMN "maskedRequest" JSONB,
ADD COLUMN "encryptedResponse" TEXT,
ADD COLUMN "httpStatus" INTEGER,
ADD COLUMN "latencyMs" INTEGER,
ADD COLUMN "result" TEXT,
ALTER COLUMN "documentId" DROP NOT NULL;

CREATE INDEX "verification_logs_driverId_idx" ON "verification_logs"("driverId");
CREATE INDEX "verification_logs_docType_idx" ON "verification_logs"("docType");
CREATE INDEX "verification_logs_createdAt_idx" ON "verification_logs"("createdAt");

ALTER TABLE "bookings"
ADD COLUMN "chatEnabled" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "tripStartOtpHash" TEXT,
ADD COLUMN "tripStartOtpExpiresAt" TIMESTAMP(3),
ADD COLUMN "arrivedAt" TIMESTAMP(3),
ADD COLUMN "finalDistanceKm" DECIMAL(10,2),
ADD COLUMN "tollCharges" DECIMAL(12,2) NOT NULL DEFAULT 0,
ADD COLUMN "parkingCharges" DECIMAL(12,2) NOT NULL DEFAULT 0,
ADD COLUMN "waitingCharges" DECIMAL(12,2) NOT NULL DEFAULT 0,
ADD COLUMN "paymentMode" TEXT,
ADD COLUMN "cashCollected" DECIMAL(12,2) NOT NULL DEFAULT 0;

-- New Driver Module Tables
CREATE TABLE "driver_kyc_details" (
    "id" TEXT NOT NULL,
    "driverId" TEXT NOT NULL,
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
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "driver_kyc_details_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "driver_kyc_details_driverId_key" ON "driver_kyc_details"("driverId");
CREATE INDEX "driver_kyc_details_aadhaarLast4_aadhaarDob_idx" ON "driver_kyc_details"("aadhaarLast4", "aadhaarDob");
CREATE INDEX "driver_kyc_details_panMasked_idx" ON "driver_kyc_details"("panMasked");
CREATE INDEX "driver_kyc_details_dlMasked_idx" ON "driver_kyc_details"("dlMasked");

CREATE TABLE "driver_bank_accounts" (
    "id" TEXT NOT NULL,
    "driverId" TEXT NOT NULL,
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
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "driver_bank_accounts_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "driver_bank_accounts_driverId_idx" ON "driver_bank_accounts"("driverId");
CREATE INDEX "driver_bank_accounts_accountLast4_ifsc_idx" ON "driver_bank_accounts"("accountLast4", "ifsc");
CREATE INDEX "driver_bank_accounts_status_idx" ON "driver_bank_accounts"("status");

CREATE TABLE "vehicle_documents" (
    "id" TEXT NOT NULL,
    "vehicleId" TEXT NOT NULL,
    "driverId" TEXT NOT NULL,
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
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "vehicle_documents_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "vehicle_documents_vehicleId_docType_key" ON "vehicle_documents"("vehicleId", "docType");
CREATE INDEX "vehicle_documents_driverId_idx" ON "vehicle_documents"("driverId");
CREATE INDEX "vehicle_documents_status_idx" ON "vehicle_documents"("status");
CREATE INDEX "vehicle_documents_expiryDate_idx" ON "vehicle_documents"("expiryDate");

CREATE TABLE "vehicle_photos" (
    "id" TEXT NOT NULL,
    "vehicleId" TEXT NOT NULL,
    "driverId" TEXT NOT NULL,
    "photoType" "VehiclePhotoType" NOT NULL,
    "fileUrl" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "vehicle_photos_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "vehicle_photos_vehicleId_photoType_key" ON "vehicle_photos"("vehicleId", "photoType");
CREATE INDEX "vehicle_photos_driverId_idx" ON "vehicle_photos"("driverId");

CREATE TABLE "kyc_consents" (
    "id" TEXT NOT NULL,
    "driverId" TEXT NOT NULL,
    "purpose" TEXT NOT NULL,
    "consentTextVersion" TEXT NOT NULL,
    "ip" TEXT,
    "userAgent" TEXT,
    "givenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "kyc_consents_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "kyc_consents_driverId_purpose_idx" ON "kyc_consents"("driverId", "purpose");

CREATE TABLE "booking_driver_selections" (
    "id" TEXT NOT NULL,
    "bookingId" TEXT NOT NULL,
    "driverId" TEXT NOT NULL,
    "status" "SelectionStatus" NOT NULL DEFAULT 'PENDING_APPROVAL',
    "selectedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "approvedBy" TEXT,
    "approvedAt" TIMESTAMP(3),
    "rejectionReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "booking_driver_selections_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "booking_driver_selections_bookingId_driverId_key" ON "booking_driver_selections"("bookingId", "driverId");
CREATE INDEX "booking_driver_selections_status_idx" ON "booking_driver_selections"("status");
CREATE INDEX "booking_driver_selections_driverId_idx" ON "booking_driver_selections"("driverId");

CREATE TABLE "booking_status_history" (
    "id" TEXT NOT NULL,
    "bookingId" TEXT NOT NULL,
    "fromStatus" TEXT,
    "toStatus" TEXT NOT NULL,
    "changedBy" TEXT,
    "role" TEXT,
    "reason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "booking_status_history_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "booking_status_history_bookingId_createdAt_idx" ON "booking_status_history"("bookingId", "createdAt");

CREATE TABLE "driver_locations" (
    "id" TEXT NOT NULL,
    "driverId" TEXT NOT NULL,
    "latitude" DECIMAL(10,7) NOT NULL,
    "longitude" DECIMAL(10,7) NOT NULL,
    "heading" DECIMAL(6,2),
    "speed" DECIMAL(6,2),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "driver_locations_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "driver_locations_driverId_key" ON "driver_locations"("driverId");

CREATE TABLE "device_tokens" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "fcmToken" TEXT NOT NULL,
    "platform" "DevicePlatform" NOT NULL DEFAULT 'ANDROID',
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "device_tokens_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "device_tokens_fcmToken_key" ON "device_tokens"("fcmToken");
CREATE INDEX "device_tokens_userId_idx" ON "device_tokens"("userId");

CREATE TABLE "ratings" (
    "id" TEXT NOT NULL,
    "bookingId" TEXT NOT NULL,
    "fromUserId" TEXT NOT NULL,
    "toUserId" TEXT NOT NULL,
    "fromRole" TEXT NOT NULL,
    "toRole" TEXT NOT NULL,
    "score" INTEGER NOT NULL,
    "comment" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "ratings_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "ratings_bookingId_fromUserId_key" ON "ratings"("bookingId", "fromUserId");
CREATE INDEX "ratings_toUserId_idx" ON "ratings"("toUserId");

CREATE TABLE "sos_alerts" (
    "id" TEXT NOT NULL,
    "driverId" TEXT NOT NULL,
    "bookingId" TEXT,
    "latitude" DECIMAL(10,7) NOT NULL,
    "longitude" DECIMAL(10,7) NOT NULL,
    "note" TEXT,
    "status" "SosAlertStatus" NOT NULL DEFAULT 'OPEN',
    "resolvedBy" TEXT,
    "resolvedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "sos_alerts_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "sos_alerts_driverId_idx" ON "sos_alerts"("driverId");
CREATE INDEX "sos_alerts_status_idx" ON "sos_alerts"("status");

CREATE TABLE "support_tickets" (
    "id" TEXT NOT NULL,
    "ticketNumber" TEXT NOT NULL,
    "driverId" TEXT NOT NULL,
    "bookingId" TEXT,
    "subject" TEXT NOT NULL,
    "category" TEXT NOT NULL DEFAULT 'GENERAL',
    "status" "SupportTicketStatus" NOT NULL DEFAULT 'OPEN',
    "priority" "SupportTicketPriority" NOT NULL DEFAULT 'MEDIUM',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "support_tickets_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "support_tickets_ticketNumber_key" ON "support_tickets"("ticketNumber");
CREATE INDEX "support_tickets_driverId_idx" ON "support_tickets"("driverId");
CREATE INDEX "support_tickets_status_idx" ON "support_tickets"("status");

CREATE TABLE "support_ticket_messages" (
    "id" TEXT NOT NULL,
    "ticketId" TEXT NOT NULL,
    "senderId" TEXT NOT NULL,
    "senderRole" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "support_ticket_messages_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "support_ticket_messages_ticketId_createdAt_idx" ON "support_ticket_messages"("ticketId", "createdAt");

CREATE TABLE "driver_earnings" (
    "id" TEXT NOT NULL,
    "driverId" TEXT NOT NULL,
    "bookingId" TEXT NOT NULL,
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
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "driver_earnings_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "driver_earnings_bookingId_key" ON "driver_earnings"("bookingId");
CREATE INDEX "driver_earnings_driverId_createdAt_idx" ON "driver_earnings"("driverId", "createdAt");

CREATE TABLE "audit_logs" (
    "id" TEXT NOT NULL,
    "adminId" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "entity" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "before" JSONB,
    "after" JSONB,
    "ip" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "audit_logs_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "audit_logs_adminId_idx" ON "audit_logs"("adminId");
CREATE INDEX "audit_logs_entity_entityId_idx" ON "audit_logs"("entity", "entityId");
CREATE INDEX "audit_logs_createdAt_idx" ON "audit_logs"("createdAt");

-- Foreign Keys
ALTER TABLE "driver_kyc_details" ADD CONSTRAINT "driver_kyc_details_driverId_fkey" FOREIGN KEY ("driverId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "driver_bank_accounts" ADD CONSTRAINT "driver_bank_accounts_driverId_fkey" FOREIGN KEY ("driverId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "vehicle_documents" ADD CONSTRAINT "vehicle_documents_vehicleId_fkey" FOREIGN KEY ("vehicleId") REFERENCES "vehicles"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "vehicle_documents" ADD CONSTRAINT "vehicle_documents_driverId_fkey" FOREIGN KEY ("driverId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "vehicle_photos" ADD CONSTRAINT "vehicle_photos_vehicleId_fkey" FOREIGN KEY ("vehicleId") REFERENCES "vehicles"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "vehicle_photos" ADD CONSTRAINT "vehicle_photos_driverId_fkey" FOREIGN KEY ("driverId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "kyc_consents" ADD CONSTRAINT "kyc_consents_driverId_fkey" FOREIGN KEY ("driverId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "booking_driver_selections" ADD CONSTRAINT "booking_driver_selections_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "bookings"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "booking_driver_selections" ADD CONSTRAINT "booking_driver_selections_driverId_fkey" FOREIGN KEY ("driverId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "booking_status_history" ADD CONSTRAINT "booking_status_history_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "bookings"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "driver_locations" ADD CONSTRAINT "driver_locations_driverId_fkey" FOREIGN KEY ("driverId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "device_tokens" ADD CONSTRAINT "device_tokens_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ratings" ADD CONSTRAINT "ratings_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "bookings"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ratings" ADD CONSTRAINT "ratings_fromUserId_fkey" FOREIGN KEY ("fromUserId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ratings" ADD CONSTRAINT "ratings_toUserId_fkey" FOREIGN KEY ("toUserId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "sos_alerts" ADD CONSTRAINT "sos_alerts_driverId_fkey" FOREIGN KEY ("driverId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "sos_alerts" ADD CONSTRAINT "sos_alerts_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "bookings"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "support_tickets" ADD CONSTRAINT "support_tickets_driverId_fkey" FOREIGN KEY ("driverId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "support_ticket_messages" ADD CONSTRAINT "support_ticket_messages_ticketId_fkey" FOREIGN KEY ("ticketId") REFERENCES "support_tickets"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "driver_earnings" ADD CONSTRAINT "driver_earnings_driverId_fkey" FOREIGN KEY ("driverId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "driver_earnings" ADD CONSTRAINT "driver_earnings_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "bookings"("id") ON DELETE CASCADE ON UPDATE CASCADE;
