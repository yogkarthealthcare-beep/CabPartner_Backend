-- Add 6-stage booking workflow enum values in a dedicated transaction
ALTER TYPE "BookingStatus" ADD VALUE IF NOT EXISTS 'DRAFT';
ALTER TYPE "BookingStatus" ADD VALUE IF NOT EXISTS 'PUBLISHED';
ALTER TYPE "BookingStatus" ADD VALUE IF NOT EXISTS 'CANCELLED';
ALTER TYPE "BookingStatus" ADD VALUE IF NOT EXISTS 'COMPLETED';
