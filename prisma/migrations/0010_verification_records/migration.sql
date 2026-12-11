-- CreateEnum
CREATE TYPE "VerificationType" AS ENUM ('AADHAAR', 'PAN', 'DL', 'VEHICLE_RC', 'POLLUTION_PUC');

-- CreateEnum
CREATE TYPE "VerificationRecordStatus" AS ENUM ('PENDING', 'VERIFIED', 'FAILED', 'EXPIRED');

-- CreateTable
CREATE TABLE "verification_records" (
    "id" TEXT NOT NULL,
    "verificationType" "VerificationType" NOT NULL,
    "referenceNumberMasked" TEXT NOT NULL,
    "referenceNumberEncrypted" TEXT,
    "status" "VerificationRecordStatus" NOT NULL DEFAULT 'PENDING',
    "isValid" BOOLEAN NOT NULL DEFAULT false,
    "expiresAt" TIMESTAMP(3),
    "providerName" TEXT NOT NULL,
    "providerRefId" TEXT,
    "driverId" TEXT,
    "vehicleId" TEXT,
    "vehicleNumber" TEXT,
    "cabPartnerName" TEXT,
    "requestedById" TEXT,
    "rawSummary" JSONB,
    "failureReason" TEXT,
    "verifiedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "verification_records_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "verification_records_verificationType_idx" ON "verification_records"("verificationType");
CREATE INDEX "verification_records_status_idx" ON "verification_records"("status");
CREATE INDEX "verification_records_driverId_idx" ON "verification_records"("driverId");
CREATE INDEX "verification_records_vehicleId_idx" ON "verification_records"("vehicleId");
CREATE INDEX "verification_records_vehicleNumber_idx" ON "verification_records"("vehicleNumber");
CREATE INDEX "verification_records_requestedById_idx" ON "verification_records"("requestedById");
CREATE INDEX "verification_records_createdAt_idx" ON "verification_records"("createdAt");

-- AddForeignKey
ALTER TABLE "verification_records" ADD CONSTRAINT "verification_records_driverId_fkey" FOREIGN KEY ("driverId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "verification_records" ADD CONSTRAINT "verification_records_vehicleId_fkey" FOREIGN KEY ("vehicleId") REFERENCES "vehicles"("id") ON DELETE SET NULL ON UPDATE CASCADE;
