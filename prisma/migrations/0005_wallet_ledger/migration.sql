-- AlterTable bookings for refund tracking
ALTER TABLE "bookings"
ADD COLUMN "refundedAmount" DECIMAL(12,2) NOT NULL DEFAULT 0,
ADD COLUMN "refundStatus" TEXT;

-- AlterTable wallets
ALTER TABLE "wallets"
ADD COLUMN "adminUserId" TEXT,
ADD COLUMN "currency" TEXT NOT NULL DEFAULT 'INR',
ADD COLUMN "status" "WalletStatus" NOT NULL DEFAULT 'ACTIVE',
ALTER COLUMN "userId" DROP NOT NULL;

-- CreateIndex
CREATE UNIQUE INDEX "wallets_adminUserId_key" ON "wallets"("adminUserId");

-- AddForeignKey
ALTER TABLE "wallets" ADD CONSTRAINT "wallets_adminUserId_fkey" FOREIGN KEY ("adminUserId") REFERENCES "admin_users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AlterTable wallet_transactions
ALTER TABLE "wallet_transactions"
ADD COLUMN "transactionId" TEXT,
ADD COLUMN "userId" TEXT,
ADD COLUMN "adminUserId" TEXT,
ADD COLUMN "category" "WalletTransactionCategory" NOT NULL DEFAULT 'ADJUSTMENT',
ADD COLUMN "balanceBefore" DECIMAL(12,2) NOT NULL DEFAULT 0,
ADD COLUMN "balanceAfter" DECIMAL(12,2) NOT NULL DEFAULT 0,
ADD COLUMN "counterpartyName" TEXT NOT NULL DEFAULT 'System',
ADD COLUMN "counterpartyId" TEXT,
ADD COLUMN "paymentMethod" TEXT,
ADD COLUMN "gatewayReferenceId" TEXT,
ADD COLUMN "idempotencyKey" TEXT,
ADD COLUMN "status" "WalletTransactionStatus" NOT NULL DEFAULT 'SUCCESS';

-- CreateIndex
CREATE UNIQUE INDEX "wallet_transactions_transactionId_key" ON "wallet_transactions"("transactionId");

-- CreateIndex
CREATE UNIQUE INDEX "wallet_transactions_gatewayReferenceId_key" ON "wallet_transactions"("gatewayReferenceId");

-- CreateIndex
CREATE UNIQUE INDEX "wallet_transactions_idempotencyKey_key" ON "wallet_transactions"("idempotencyKey");

-- CreateIndex
CREATE INDEX "wallet_transactions_userId_idx" ON "wallet_transactions"("userId");

-- CreateIndex
CREATE INDEX "wallet_transactions_adminUserId_idx" ON "wallet_transactions"("adminUserId");

-- CreateIndex
CREATE INDEX "wallet_transactions_type_idx" ON "wallet_transactions"("type");

-- CreateIndex
CREATE INDEX "wallet_transactions_category_idx" ON "wallet_transactions"("category");

-- CreateIndex
CREATE INDEX "wallet_transactions_createdAt_idx" ON "wallet_transactions"("createdAt");

-- AddForeignKey
ALTER TABLE "wallet_transactions" ADD CONSTRAINT "wallet_transactions_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "wallet_transactions" ADD CONSTRAINT "wallet_transactions_adminUserId_fkey" FOREIGN KEY ("adminUserId") REFERENCES "admin_users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
