-- Enum extensions for DriverAccountStatus and BookingStatus
ALTER TYPE "DriverAccountStatus" ADD VALUE IF NOT EXISTS 'INACTIVE';
ALTER TYPE "DriverAccountStatus" ADD VALUE IF NOT EXISTS 'DELETED';

ALTER TYPE "BookingStatus" ADD VALUE IF NOT EXISTS 'ARRIVED';
ALTER TYPE "BookingStatus" ADD VALUE IF NOT EXISTS 'STARTED';
