-- DropForeignKey
ALTER TABLE "bookings" DROP CONSTRAINT "bookings_creatorId_fkey";

-- DropForeignKey
ALTER TABLE "bookings" DROP CONSTRAINT "bookings_vehicleCategoryId_fkey";

-- AlterTable
ALTER TABLE "bookings"
ADD COLUMN "bookingCode" TEXT,
ADD COLUMN "adminCreatorId" TEXT,
ADD COLUMN "cabPartnerName" TEXT,
ADD COLUMN "daysCount" INTEGER,
ADD COLUMN "dropDate" TIMESTAMP(3),
ADD COLUMN "bookingTime" TEXT,
ADD COLUMN "returnDate" TIMESTAMP(3),
ADD COLUMN "vehicleType" TEXT,
ADD COLUMN "selectedVehicles" JSONB,
ADD COLUMN "luggageCount" INTEGER,
ADD COLUMN "acRequired" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN "suggestedFare" DECIMAL(12,2),
ADD COLUMN "currentStage" INTEGER NOT NULL DEFAULT 1,
ADD COLUMN "publishedAt" TIMESTAMP(3),
ALTER COLUMN "creatorId" DROP NOT NULL,
ALTER COLUMN "tripType" DROP NOT NULL,
ALTER COLUMN "pickupState" DROP NOT NULL,
ALTER COLUMN "pickupCity" DROP NOT NULL,
ALTER COLUMN "pickupAddress" DROP NOT NULL,
ALTER COLUMN "dropState" DROP NOT NULL,
ALTER COLUMN "dropCity" DROP NOT NULL,
ALTER COLUMN "dropAddress" DROP NOT NULL,
ALTER COLUMN "pickupDate" DROP NOT NULL,
ALTER COLUMN "vehicleCategoryId" DROP NOT NULL,
ALTER COLUMN "passengers" DROP NOT NULL,
ALTER COLUMN "bookingAmount" DROP NOT NULL,
ALTER COLUMN "pickupCommission" DROP NOT NULL,
ALTER COLUMN "paymentTerms" TYPE JSONB USING (
  CASE
    WHEN "paymentTerms" IS NULL THEN NULL
    ELSE to_jsonb("paymentTerms")
  END
),
ALTER COLUMN "customerName" DROP NOT NULL,
ALTER COLUMN "customerPhone" DROP NOT NULL,
ALTER COLUMN "status" SET DEFAULT 'DRAFT';

-- CreateIndex
CREATE UNIQUE INDEX "bookings_bookingCode_key" ON "bookings"("bookingCode");

-- CreateIndex
CREATE INDEX "bookings_tripType_idx" ON "bookings"("tripType");

-- CreateIndex
CREATE INDEX "bookings_vehicleType_idx" ON "bookings"("vehicleType");

-- CreateIndex
CREATE INDEX "bookings_currentStage_idx" ON "bookings"("currentStage");

-- CreateIndex
CREATE INDEX "bookings_adminCreatorId_idx" ON "bookings"("adminCreatorId");

-- AddForeignKey
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_creatorId_fkey" FOREIGN KEY ("creatorId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_adminCreatorId_fkey" FOREIGN KEY ("adminCreatorId") REFERENCES "admin_users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_vehicleCategoryId_fkey" FOREIGN KEY ("vehicleCategoryId") REFERENCES "vehicle_categories"("id") ON DELETE SET NULL ON UPDATE CASCADE;
