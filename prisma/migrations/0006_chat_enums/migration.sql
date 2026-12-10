-- Extend BookingStatus and create chat/driver-approval enums
ALTER TYPE "BookingStatus" ADD VALUE IF NOT EXISTS 'DRIVER_APPROVED';
ALTER TYPE "BookingStatus" ADD VALUE IF NOT EXISTS 'CONFIRMED';

CREATE TYPE "DriverApprovalStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED');

CREATE TYPE "ChatSenderRole" AS ENUM ('USER', 'DRIVER', 'ADMIN');
