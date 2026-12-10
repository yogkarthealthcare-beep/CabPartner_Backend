-- Extend WalletTransactionType and create Wallet ledger enums
ALTER TYPE "WalletTransactionType" ADD VALUE IF NOT EXISTS 'CREDIT';
ALTER TYPE "WalletTransactionType" ADD VALUE IF NOT EXISTS 'DEBIT';

CREATE TYPE "WalletStatus" AS ENUM ('ACTIVE', 'FROZEN');

CREATE TYPE "WalletTransactionCategory" AS ENUM (
  'ADD_MONEY',
  'BOOKING_PAYMENT',
  'BOOKING_REFUND',
  'COMMISSION_DEBIT',
  'COMMISSION_CREDIT',
  'ADJUSTMENT'
);

CREATE TYPE "WalletTransactionStatus" AS ENUM ('SUCCESS', 'PENDING', 'FAILED');
