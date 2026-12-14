# Cab Partner — Backend Deliverables & Verification Report (Tasks 1–25)

**Backend Repository:** `d:\ClientsData\CAB AAP\Cab_Partner_api`  
**Flutter Repository:** `d:\ClientsData\CAB AAP\cab_partner_app`  
**Staging Base URL:** `https://cabapi.yogteck.com` (`GET /health/ready` verified 200 OK `{"status":"ready","db":"connected"}`)

---

## 1. Existing APIs Updated
- `POST /api/driver/register` — Added support for optional initial vehicle & bank account persistence (`vehicle_category`, `vehicle_name`, `vehicle_registration_number`, `bank_account_holder_name`, `bank_account_number`, `ifsc_code`, `upi_id`) and field aliases (`name`, `pin_code`, `driver_owner_type`, `driving_experience`), returning `next_action`.
- `GET /api/driver/profile` & `GET /api/v1/auth/me` — Separated `completed_trips` from `rating_count`, added `kyc_status`, `subscription_status`, `online_status`, `vehicles`, masked `bank_accounts`, `onboarding_progress`, and `allowed_actions`.
- `GET /api/driver/onboarding-status` — Added `completed_step_keys`, `pending_steps`, `required_documents`, `vehicle_status`, `payout_details_status`, `admin_approval_status`, `subscription_status`, `next_required_action`, `rejection_reasons`, `correction_reasons`, and `allowed_actions`.
- `GET /api/driver/vehicles` & `DELETE /api/driver/vehicles/:vehicleId` — Excludes deactivated vehicles by default, fixes vehicle photo URL resolution under `/uploads/vehicles/*`, and blocks deleting vehicles linked to active/upcoming bookings (`409 VEHICLE_IN_ACTIVE_BOOKING`).
- `GET /api/bookings`, `GET /api/bookings/:id`, `GET /api/bookings/saved`, `GET /api/bookings/my-posted` — Enforces server-side redaction of private details (`pickup_address`, `drop_address`, `customer_name`, `customer_phone`, `cab_partner_name`, `payment_terms`, `special_requirements`, `creator`, `wallet_transactions`) for inactive/unsubscribed drivers; keeps confirmed/assigned trips, payments, and settlements accessible; `my-posted` filters by creator ownership; prevents 30s duplicate submissions and duplicate publishes.
- `GET/POST /api/bookings/:id/negotiations`, `GET/POST /api/bookings/:id/agreement` — Tracks `offered_by_id`, `offered_by_role`, `offer_type`, `status`, `proposed_terms`, `agreement_version`, `trip_terms`, `payment_terms`, `cancellation_conditions`, and acceptance timestamps; resets counterparty acceptance on term edits; never confirms booking on offer acceptance.
- `POST /api/bookings/:id/assign-driver`, `POST /api/bookings/:id/confirm-assignment`, `POST /api/bookings/:id/complete` — Prevents `CONFIRMED` status without verified payment (`402 PAYMENT_VERIFICATION_REQUIRED`), applies admin commission rules (`PERCENT`/`FIXED`, min/max), and creates `DriverEarning` with `settlement_status: "PENDING"`.
- `GET /api/agent/dashboard` & `GET /api/driver/dashboard` — Enriched with subscription status, pending agreements, received booking links count, and verification status.
- `GET /api/v1/app/config` — Added client-safe `integrations` flags (`otp_mode`, `payment_mode`, `razorpay_key_id`, `kyc_provider_mode`, `fcm_enabled`, `ws_chat_path: "/ws/chat"`) with zero secrets exposed.

## 2. New APIs Implemented
- **KYC Document Lifecycle:** `GET /api/verification/documents`, `POST /api/verification/documents/upload`, `PUT /api/verification/documents/:documentId`
- **Vehicle Photos & Availability Alias:** `POST /api/driver/vehicles/:vehicleId/photos`, `PUT /api/driver/vehicles/:vehicleId/availability`
- **Subscriptions:** `POST /api/subscriptions/verify`, `POST /api/subscriptions/renew`
- **Accepted Bookings:** `GET /api/bookings/my-accepted`
- **Chat + WebSocket:** `POST /api/bookings/:bookingId/chat/request`, `GET /api/chat/unread-count`, `POST /api/chat/conversations/:conversationId/report`, `POST /api/chat/conversations/:conversationId/block`, plus RFC6455 WebSocket `/ws/chat?token=<jwt>`
- **Negotiation & Agreement Aliases:** `POST /api/bookings/:bookingId/negotiations/:negotiationId/respond`, `POST /api/negotiations/:negotiationId/respond`, `POST /api/agreements/:agreementId/accept`, `POST /api/bookings/:bookingId/agreement/reject`
- **Secure Single-Use Expiring Share/Payment Links:** `POST /api/bookings/:bookingId/share-link`, `GET /api/bookings/shared/:token`, `DELETE /api/bookings/:bookingId/share-link`, `GET /api/driver/booking-links`, `GET|POST /api/payments/links/:linkId/verify`, `POST /api/payments/links/:linkId/expire`, `POST /api/payments/links/:linkId/create-order`
- **Payments Webhook & Refunds:** `POST /api/payments/webhook` (HMAC verified), `POST /api/payments/:paymentId/refund`
- **Creator Commission Ledger & Disputes:** `GET /api/agent/commission-ledger`, `POST /api/bookings/:bookingId/dispute`, `GET /api/bookings/:bookingId/dispute`, `GET /api/disputes/my`
- **Device Token Removal:** `DELETE /api/driver/device-token`, `DELETE /api/agent/device-token`
- **Central Admin APIs + UI (`/admin-panel`):** `GET|PATCH /api/admin/agents`, `GET|PATCH /api/admin/vehicles`, `GET|PATCH /api/admin/kyc`, `GET|POST|PATCH /api/admin/subscription-plans`, `GET|PATCH /api/admin/commission-settings`, `GET|POST|PATCH /api/admin/settlements`, `GET /api/admin/bookings`, `GET /api/admin/payments`, `GET|PATCH /api/admin/disputes`, `POST /api/admin/notifications/broadcast`, `GET /api/admin/reports`, `GET /api/admin/audit-logs`.

## 3. Database Migrations Added
- `prisma/migrations/0015_v2_business_transaction_contracts/migration.sql` — Negotiation tracking, payment link expiry/single-use/token hash, driver earning settlement fields.
- `prisma/migrations/0016_v2_lifecycle_enums/migration.sql` — Lifecycle enum additions (`AGREEMENT_PENDING`, `AGREED`, `LINK_SENT`, `PAYMENT_PENDING`, `TRIP_STARTED`, `EXPIRED`, `PAYMENT_FAILED`, `DISPUTED`) and wallet ledger categories (`PLATFORM_FEE`, `DRIVER_PAYOUT`).
- `prisma/migrations/0017_v2_complete_phases/migration.sql` — Agreement versioning & terms, chat moderation & delivery status, and `disputes` table.

## 4. External Integration Status (Staging `.env` Inspection)
| Service | Current Mode in `.env` | Status & Notes |
| --- | --- | --- |
| **SMS / OTP Gateway** | `OTP_MODE=mock`, `ENABLE_MMR_SMS_RELAY=false` | Mock OTP active for local/dev; live relay endpoint configured via `MMR_SEND_OTP_URL` / `SMS_PROVIDER_BASE_URL` when enabled on staging. |
| **KYC Verification Provider** | `KYC_PROVIDER_MODE=MOCK` (or `SANDBOX` when keys set) | Sandbox provider integration implemented in `src/services/verification/` & `kycVerification.service.js`; requires valid Sandbox/Surepass keys on staging for live provider calls. |
| **Payment Gateway (Razorpay)** | `PAYMENT_MODE=mock` | HMAC-SHA256 verification and webhook signature validation implemented; requires staging/live `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, and `RAZORPAY_WEBHOOK_SECRET` on server for Razorpay sandbox/live checkout. |
| **Firebase FCM** | `FCM_MODE=mock` | Non-blocking FCM dispatch implemented in `notification.service.js`; requires `FCM_MODE=live` and `FCM_SERVER_KEY` on server for push delivery. |

## 5. Verification & Remaining Blockers
- **Verified Locally:**
  - `npm run prisma:generate` passed.
  - `npm run lint:syntax` passed (`Syntax OK`).
  - `node --test test/v2Contracts.test.js` passed (mocked Prisma tests for HMAC verification, redaction, vehicle protection, expiring/single-use links, unpaid confirmation block, and signature rejection).
  - `flutter analyze --no-fatal-infos` passed (`No issues found`).
  - Targeted Flutter tests (`v2_contracts_flutter_test.dart`, `live_api_repositories_test.dart`, `phase3_integration_test.dart`, `phase4_booking_test.dart`, `driver_v2_test.dart`, `developer_ui_test.dart`) passed with MockClient.
- **Remaining Blockers Requiring Staging Server / Device Execution:**
  1. Deploy updated code and run `npm run prisma:deploy` on the staging server (`https://cabapi.yogteck.com`).
  2. Configure live staging credentials (`RAZORPAY_*`, `SANDBOX_*`, `FCM_SERVER_KEY`, `SMS_PROVIDER_*`) in staging `.env`.
  3. Execute full authenticated staging API + physical Android device E2E test (OTP login/register → KYC → subscription → booking → chat/WS → negotiation → agreement → share link → Razorpay checkout/webhook → trip start/complete → commission settlement).
