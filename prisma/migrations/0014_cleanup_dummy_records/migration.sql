-- One-time cleanup of dummy/test user and transactional records so fresh records can be added.
-- Preserves system configuration & master data: app_settings, app_icons, vehicle_categories,
-- quick_message_templates, subscription_plans, and admin_users.

DELETE FROM "support_ticket_messages";
DELETE FROM "support_tickets";
DELETE FROM "sos_alerts";
DELETE FROM "ratings";
DELETE FROM "saved_bookings";
DELETE FROM "notifications";
DELETE FROM "subscriptions";
DELETE FROM "payouts";
DELETE FROM "payments";
DELETE FROM "financial_audit_logs";
DELETE FROM "audit_logs";
DELETE FROM "wallet_transactions" WHERE "adminUserId" IS NULL;
DELETE FROM "wallets" WHERE "adminUserId" IS NULL;
DELETE FROM "messages";
DELETE FROM "chats";
DELETE FROM "booking_chat_messages";
DELETE FROM "agreements";
DELETE FROM "negotiations";
DELETE FROM "booking_status_history";
DELETE FROM "booking_driver_selections";
DELETE FROM "driver_earnings";
DELETE FROM "bookings";
DELETE FROM "verification_logs";
DELETE FROM "verification_records";
DELETE FROM "user_documents";
DELETE FROM "vehicle_documents";
DELETE FROM "vehicle_photos";
DELETE FROM "vehicles";
DELETE FROM "driver_bank_accounts";
DELETE FROM "driver_kyc_details";
DELETE FROM "driver_locations";
DELETE FROM "kyc_consents";
DELETE FROM "device_tokens";
DELETE FROM "otps";
DELETE FROM "revoked_tokens";
DELETE FROM "users";
