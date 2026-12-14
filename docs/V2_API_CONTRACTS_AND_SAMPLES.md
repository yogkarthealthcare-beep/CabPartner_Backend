# Cab Partner V2.0 — Finalized API Contracts & Sample Responses

> **Base URLs:** `https://cabapi.yogteck.com` (Staging/Production) | `http://localhost:5000` (Local)  
> **Mount Prefixes:** All app/admin routes are mounted under both `/api/*` and `/api/v1/*` (except `/health`, `/uploads/*`, and `/admin-panel`).  
> **Standard Envelope:**
> ```json
> {
>   "success": true,
>   "message": "Human readable message",
>   "data": {}
> }
> ```

---

## 1. Driver Registration & Onboarding Contract

### A. Driver OTP Send & Verify
- **`POST /api/driver/auth/send-otp`** (Public)
  - Required: `mobile_no` (7–15 digits)
  - Optional: `country_code` (default `+91`)
- **`POST /api/driver/auth/verify-otp`** (Public)
  - Required: `mobile_no`, `otp` (6 digits)
  - Optional: `country_code` (default `+91`)
  - **Response (New User — `is_new_user: true`):**
    ```json
    {
      "success": true,
      "message": "OTP verified. Complete driver registration.",
      "data": {
        "is_new_user": true,
        "token": "<registration_jwt>",
        "registration_token_expires_in_seconds": 1800,
        "supported_roles": ["driver"],
        "mobile_verified": true,
        "driver": null
      }
    }
    ```
  - **Response (Existing Driver — `is_new_user: false`):**
    Returns full `user` JWT + complete `driver` profile (see Section 2).

### B. Complete Driver Registration
- **`POST /api/driver/register`**
  - **Headers:** `Authorization: Bearer <registration_jwt>`
  - **Mandatory Fields:**
    - `full_name` (string, 2–100 chars)
    - `dob` (string, `YYYY-MM-DD` or `DD-MM-YYYY`, driver must be >= 18 years)
    - `city` (string, 2–100 chars)
    - `state` (string, 2–100 chars)
    - `address` (string, 5–500 chars)
    - `pincode` (string, 6-digit Indian PIN matching `^[1-9][0-9]{5}$`)
    - `terms_accepted` (boolean literal `true`)
    - `privacy_accepted` (boolean literal `true`)
  - **Optional Fields:**
    - `email`, `gender` (`MALE` | `FEMALE` | `OTHER`), `cab_partner_name` (default `SELF_OPERATED`), `driver_type` (`SELF_DRIVEN` | `OWNER_DRIVER` | `FLEET_DRIVER`), `experience_years` (int 0–60), `languages` (string[]), `service_cities` (string[]), `emergency_contact_name`, `emergency_contact_phone`, `referral_code`, `fcm_token`
  - **Sample Success Response (`201 Created`):**
    ```json
    {
      "success": true,
      "message": "Driver registration completed successfully",
      "data": {
        "token": "<driver_access_jwt>",
        "token_expires_in_seconds": 2592000,
        "supported_account_statuses": ["PENDING_REVIEW", "APPROVED", "REJECTED", "SUSPENDED", "INACTIVE", "DELETED"],
        "driver": {
          "id": "8e13a9f2-...",
          "driver_id": "8e13a9f2-...",
          "country_code": "+91",
          "mobile_no": "9876543210",
          "full_name": "Ramesh Kumar",
          "role": "driver",
          "account_status": "PENDING_REVIEW",
          "verification_status": "pending",
          "onboarding_completed": true,
          "has_active_subscription": false,
          "active_subscription": null,
          "permissions": {
            "effective_account_status": "PENDING_REVIEW",
            "can_view_marketplace": true,
            "can_accept_booking": false,
            "can_go_online": false
          }
        }
      }
    }
    ```

### C. Driver Onboarding Checklist
- **`GET /api/driver/onboarding-status`** (`Authorization: Bearer <driver_jwt>`)
  - Returns `account_status`, `verification_status`, `can_go_online`, `blocking_reasons[]`, `overall_percent`, `missing_steps[]`, and `checklist` (`profile`, `aadhaar`, `pan`, `bank`, `dl`, `rc`, `vehicle_photos`, `vehicle_documents`).

---

## 2. Stable Driver Profile APIs (Post-OTP Session Restore)
- **`GET /api/v1/auth/me`** & **`GET /api/driver/profile`**
  - Both endpoints return consistent driver fields (`id`, `driver_id`, `role`, `full_name`, `name`, `country_code`, `mobile_no`, `phone`, `account_status`, `verification_status`, `onboarding_completed`, `has_active_subscription`, `active_subscription`, `profile_photo_url`, `permissions`).
  - **`GET /api/driver/profile` Sample Response:**
    ```json
    {
      "success": true,
      "message": "Driver profile fetched successfully",
      "data": {
        "driver": {
          "id": "8e13a9f2-...",
          "driver_id": "8e13a9f2-...",
          "country_code": "+91",
          "mobile_no": "9876543210",
          "full_name": "Ramesh Kumar",
          "role": "driver",
          "city": "Lucknow",
          "state": "Uttar Pradesh",
          "account_status": "APPROVED",
          "verification_status": "approved",
          "onboarding_completed": true,
          "has_active_subscription": true,
          "active_subscription": {
            "id": "sub-...",
            "plan_name": "Partner Monthly Pass",
            "remaining_days": 28,
            "status": "active"
          },
          "vehicle_count": 1,
          "is_available": true,
          "permissions": {
            "effective_account_status": "APPROVED",
            "can_accept_booking": true,
            "can_go_online": true
          }
        }
      }
    }
    ```

---

## 3. Vehicle Management CRUD + RC & Photo Upload
- `GET /api/driver/vehicles` *(filters: `is_available`, `is_active` [defaults `true`], `page`, `limit`)*
- `POST /api/driver/vehicles` *(required: `vehicle_number`; optional: `category_id` / `vehicle_category`, `brand`, `model`, `manufacturing_year`, `seating_capacity`, `fuel_type`, `ac_available`, `color`, `ownership_type`)*
- `GET /api/driver/vehicles/:vehicleId`
- `PUT /api/driver/vehicles/:vehicleId`
- `DELETE /api/driver/vehicles/:vehicleId` *(soft-deactivates vehicle so it is excluded from active vehicle list)*
- `PATCH /api/driver/vehicles/:vehicleId/availability` (`{ "is_available": true }`)
- **`POST /api/driver/vehicles/:vehicleId/documents`** *(Multipart `file` OR `file_url`)*
  - For RC / compliance docs: `doc_type` = `RC` | `PUC` | `INSURANCE` | `PERMIT` | `FITNESS` | `OWNER_DECLARATION`, plus optional `document_number`, `issue_date`, `expiry_date`.
  - For Vehicle Photos: `photo_type` = `FRONT` | `BACK` | `LEFT` | `RIGHT` | `INTERIOR` | `NUMBER_PLATE`.
  - **Sample Response (`201 Created`):**
    ```json
    {
      "success": true,
      "message": "Vehicle document uploaded successfully",
      "data": {
        "kind": "VEHICLE_DOCUMENT",
        "id": "doc-...",
        "vehicle_id": "veh-...",
        "doc_type": "RC",
        "document_number_masked": "UP32****1234",
        "file_url": "https://cabapi.yogteck.com/uploads/vehicle-docs/file.jpg",
        "status": "PENDING"
      }
    }
    ```

---

## 4. Subscriptions & Server-Side Inactive Driver Lock
- `GET /api/subscriptions/plans?role=driver`
- `GET /api/subscriptions/current`
- `POST /api/subscriptions/purchase` (`{ "plan_id": "...", "payment_method": "WALLET" | "GATEWAY", "payment_id": "..." }`)
- `GET /api/subscriptions/history`
- **Server-Side Enforcement on `GET /api/bookings`, `GET /api/bookings/:id`, `GET /api/bookings/saved`, `POST /api/bookings/:bookingId/accept`, `POST /api/bookings/:bookingId/negotiations`, `POST /api/bookings/:bookingId/agreement`:**
  - If caller is a `driver` who is NOT `APPROVED` OR has `has_active_subscription === false` (and is not the booking creator/assigned driver):
    - `pickup_address`, `drop_address`, `customer_name`, `customer_phone`, `cab_partner_name`, `creator`, `wallet_summary`, `wallet_transactions` are **redacted to `null`/`[]`** on the server.
    - Response includes `"private_details_locked": true` and `"lock_reason": "..."`.
    - Booking accept/negotiate/agree endpoints return `403 SUBSCRIPTION_REQUIRED` or `403 DRIVER_NOT_APPROVED`.

---

## 5. Negotiation APIs (Offers, Counter-Offers & History)
- `GET /api/bookings/:bookingId/negotiations`
- `POST /api/bookings/:bookingId/negotiations` (`{ "revised_amount": 4500, "revised_commission": 500, "driver_id": "...", "notes": "..." }`)
  - Tracks `offered_by_id`, `offered_by_role`, `offer_type` (`OFFER` | `COUNTER_OFFER`), and `status` (`PENDING` | `COUNTERED` | `ACCEPTED` | `REJECTED`).
- `POST /api/bookings/:bookingId/negotiations/:negotiationId/respond` (`{ "action": "ACCEPT" | "REJECT", "notes": "..." }`)

---

## 6. Mutual Agreement APIs
- `GET /api/bookings/:bookingId/agreement`
- `POST /api/bookings/:bookingId/agreement` & `POST /api/bookings/:bookingId/agreement/accept`
  - If `amount` or `commission` changes, the counterparty's acceptance automatically resets to `false` until they accept the updated terms.
  - When both `creator_accepted: true` and `driver_accepted: true`, `mutually_agreed: true` is set, booking moves to `mutuallyAgreed`, and `requires_payment_verification: true` is returned (booking is NOT `CONFIRMED` until payment is verified).
- `POST /api/bookings/:bookingId/agreement/reject`

---

## 7. Secure Single-Use Expiring Booking Links
- **`POST /api/bookings/:bookingId/payment-link`** *(alias `POST /api/bookings/:bookingId/links`)* (Travel Agent / Admin)
  - Body: `{ "driver_id": "...", "amount": 500, "expires_in_minutes": 30, "notes": "..." }`
  - Returns `link_id`, `payment_id`, `single_use: true`, `link_status: "ACTIVE"`, `expires_at`, `verification_token`, `verify_url`.
- **`GET /api/payments/links/:linkId`** & **`POST /api/payments/links/:linkId/verify`** (also `GET /api/payments/links/:linkId/verify?token=...`)
  - Returns `valid: true`, `remaining_seconds`, `link_status: "ACTIVE"` if valid.
  - Returns `410 PAYMENT_LINK_EXPIRED` if expired, or `409 PAYMENT_LINK_ALREADY_USED` if already used.
- **`POST /api/payments/links/:linkId/expire`** (Creator / Admin) — immediately expires an active link.
- **`POST /api/payments/links/:linkId/create-order`** — creates gateway checkout order for the link.
- **`POST /api/payments/links/:linkId/pay`** — atomically verifies single-use + expiry + payment signature (or wallet debit), marks `link_status: "USED"`, `used_at`, `signature_verified: true`, and transitions booking to `CONFIRMED` (`payment_status: "PAID"`).

---

## 8. Payment Gateway & Server-Side Verification
- `POST /api/payments/create-order` (`{ "amount": 500, "purpose": "BOOKING_PAYMENT" | "SUBSCRIPTION" | "WALLET_TOPUP", "booking_id": "...", "plan_id": "..." }`)
- `POST /api/payments/verify` (`{ "payment_id": "...", "gateway_order_id": "...", "gateway_payment_id": "...", "gateway_signature": "..." }`)
  - Server enforces HMAC-SHA256 verification on `gateway_order_id|gateway_payment_id`. Missing or invalid signature returns `400 SIGNATURE_REQUIRED` / `400 INVALID_PAYMENT_SIGNATURE`.
  - Bookings remain `DRIVER_APPROVED` (`requires_payment_verification: true`) when driver is assigned until payment is verified; `confirm-assignment` returns `402 PAYMENT_VERIFICATION_REQUIRED` if unpaid.

---

## 9. Trip Lifecycle & Commission Settlement APIs
- `GET /api/driver/trips` *(filters: `status` = `ALL` | `UPCOMING` | `ACTIVE` | `COMPLETED` | `CANCELLED`)*
- `POST /api/bookings/:bookingId/arrived` (`{ "latitude": ..., "longitude": ... }`)
- `POST /api/bookings/:bookingId/start` (`{ "latitude": ..., "longitude": ..., "otp": "1234" }`)
- `POST /api/bookings/:bookingId/complete` (`{ "actual_distance_km": 120, "toll_charges": 200, "parking_charges": 50, "waiting_charges": 0, "payment_mode": "ONLINE" | "CASH" }`)
  - Computes `final_fare`, `platform_commission`, `driver_earnings`, and creates `DriverEarning` with `settlement_status: "PENDING"`.
- `POST /api/bookings/:bookingId/cancel` (`{ "reason": "..." }`)
- `GET /api/bookings/:bookingId/settlement`

---

## 10. Admin Panel Controls (`/admin-panel` & `/api/v1/admin/*`)
- **Admin Login:** `POST /api/v1/admin/auth/login`
- **Subscription Pricing:**
  - `GET /api/v1/admin/subscription-plans`
  - `POST /api/v1/admin/subscription-plans`
  - `PATCH /api/v1/admin/subscription-plans/:planId`
- **Commission Settlements:**
  - `GET /api/v1/admin/settlements?settlement_status=PENDING|SETTLED|DISPUTED`
  - `POST /api/v1/admin/settlements/:earningId/settle` *(and `PATCH /api/v1/admin/settlements/:earningId`)*
    - Body: `{ "settlement_status": "SETTLED", "commission_deducted": 500, "penalty_deducted": 0, "settlement_ref": "STL-001", "settlement_note": "...", "credit_driver_wallet": false }`
- **Drivers & Withdrawals:**
  - `GET /api/v1/admin/drivers`, `PATCH /api/v1/admin/drivers/:driverId/status`
  - `GET /api/v1/admin/withdrawals`, `PATCH /api/v1/admin/withdrawals/:payoutId`
  - `GET /api/v1/admin/bookings`
