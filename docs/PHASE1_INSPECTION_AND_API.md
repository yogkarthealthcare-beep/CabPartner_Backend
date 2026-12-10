# Driver Module — Phase 1 Inspection Report & Setup Guide

## 1. Step 0 Inspection Report (Existing vs Missing)

### Existing Components Reused
- **Framework & Middleware:** Express (`app.js`, `server.js`), Pino logger (`src/utils/logger.js` with sensitive-key redaction), Zod validation (`src/middlewares/validate.js`), `AppError` & global error handler (`src/middlewares/errorHandler.js`), rate limiters (`src/middlewares/rateLimiter.js`), JWT auth & role middleware (`src/middlewares/auth.js`).
- **Utilities:** Shared `axios` client (`src/utils/httpClient.js`), AES-256-GCM crypto & masking (`src/utils/crypto.js`), central `dayjs` `parseUserDate` / `formatUserDate` (`src/utils/dateFormat.js`), central response serializer (`src/utils/response.js`), shared 20-record pagination (`src/utils/pagination.js`), upload dir manager (`src/config/uploads.js`).
- **Existing Models Reused & Extended Additively:** `users`, `user_documents`, `vehicles`, `vehicle_categories`, `bookings`, `chats`, `messages`, `wallets`, `wallet_transactions`, `payouts`, `subscriptions`, `notifications`, `app_settings`, `app_icons`, `verification_logs`.
- **Existing Endpoints Preserved:** `/health`, `/api/v1/app/config`, `/api/v1/auth/*`, `/api/v1/admin/auth/login`, `/api/bookings/*`, `/api/wallet/*`, `/api/bookings/:bookingId/chat/*`.

### Gaps & Assumptions Stated for Phase 1
1. **`X-API-Key` header support:** Previously no middleware checked `X-API-Key`. Added optional `REQUIRE_API_KEY` + `X_API_KEY` config in `src/config/env.js` and `src/middlewares/auth.js` (defaults to `REQUIRE_API_KEY=false` so existing Bearer JWT flows continue seamlessly while allowing `X-API-Key` enforcement via `.env`).
2. **Error response envelope:** Updated `sendError` and `errorHandler.js` to always include `errors: []` and `error_code` alongside `message` and `data` for full compatibility with both existing clients and the Driver Module spec.
3. **Pagination envelope:** Updated `paginatePrismaQuery` to include `total`, `totalPages`, `hasNext` alongside `total_items`, `total_pages`, `has_more`, `next_page`, `next_cursor` (default `limit=20`, max `100`).
4. **Private upload security:** Added a `403 PRIVATE_DOCUMENT_ACCESS_DENIED` guard on `/uploads/documents`, `/uploads/vehicle-docs`, and `/uploads/temp` before `express.static`, allowing public static access only for `icons`, `profiles`, and `vehicles`.
5. **Phases 2–7 Pending:** Verification provider endpoints (`/api/driver/verification/*`), Vehicle & RC endpoints (`/api/driver/vehicles/*`), Driver booking selection/trip execution, Earnings/Payouts/Ratings/SOS/Support, Admin driver management (`/api/admin/drivers/*`), and Demo seed / full `/docs` suite are scheduled for Phases 2–7.

---

## 2. Database Migrations & New Tables List

- **Prisma Migrations Added:**
  - `prisma/migrations/0008_driver_module_enums/migration.sql`
  - `prisma/migrations/0009_driver_module_tables/migration.sql`
- **Manual DBeaver PostgreSQL Script:**
  - `prisma/sql/001_driver_module_manual.sql` (`IF NOT EXISTS` / non-destructive)

### Complete List of New Table Names (15 Tables)
1. `driver_kyc_details`
2. `driver_bank_accounts`
3. `vehicle_documents`
4. `vehicle_photos`
5. `kyc_consents`
6. `booking_driver_selections`
7. `booking_status_history`
8. `driver_locations`
9. `device_tokens`
10. `ratings`
11. `sos_alerts`
12. `support_tickets`
13. `support_ticket_messages`
14. `driver_earnings`
15. `audit_logs`

*(Plus additive columns on `users`, `vehicle_categories`, `vehicles`, `user_documents`, `verification_logs`, `bookings`.)*
