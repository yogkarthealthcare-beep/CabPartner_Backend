# CabPartner_Backend — Postman API Testing Documentation

> **Codebase Scan Scope:** Generated directly from `app.js`, `server.js`, `src/routes/**`, `src/controllers/**`, `src/validators/**`, `src/middlewares/**`, `src/services/**`, `prisma/schema.prisma`, and `prisma/seed.js`.

---

## 1. Postman Environment Setup

Create a Postman Environment (e.g. **CabPartner - Production** or **CabPartner - Local**) and add the following variables:

| Variable | Initial / Production Value | Local Fallback Value | Description |
| :--- | :--- | :--- | :--- |
| `base_url` | `https://cabapi.yogteck.com` | `http://localhost:5000` | Server base URL (no trailing slash) |
| `auth_token` | *(auto-populated by login/register test scripts)* | *(auto-populated)* | Bearer JWT token for authenticated App Users & Admins |
| `reg_token` | *(auto-populated by `Verify OTP` when `isNewUser: true`)* | *(auto-populated)* | Short-lived registration JWT required by `POST /api/v1/auth/register` |
| `x_api_key` | *(optional / unused currently)* | *(optional / unused currently)* | Reserved if an `X-API-Key` protected route is added later; no current route requires `X-API-Key` |

### Quick Setup in Postman
1. Open Postman → **Environments** → **+** (Create Environment).
2. Add the 4 variables above (`base_url`, `auth_token`, `reg_token`, `x_api_key`) with your target `base_url` (`https://cabapi.yogteck.com` or `http://localhost:5000`).
3. Select that environment in the top-right dropdown before sending requests.
4. Import `CabPartner_Backend.postman_collection.json` (in the project root) via **Import → Upload Files** to get all requests and auto-token test scripts pre-configured.

### Global Conventions Observed in Codebase
- **API Base Prefix:** `/api/v1` (except `/health`, `/uploads/*`, and `/admin-panel`).
- **Standard Response Envelope:** `{ "success": boolean, "message": string, "data": object | array | null }`.
- **Date/Time Format:** All `Date` fields returned by the API (including `createdAt`, `updatedAt`, `timestamp`) are serialized centrally by `src/utils/response.js` using `datetime_format` (`DD-MM-YYYY HH:mm`) and `timezone` (`Asia/Kolkata`) from `app_settings` (never raw ISO strings).
- **Rate Limiting (`src/middlewares/rateLimiter.js`):**
  - Global `/api/v1`: `300` requests / `15` minutes.
  - `POST /api/v1/auth/send-otp`: `5` requests / `10` minutes per `(countryCode, phone)`.
  - `POST /api/v1/auth/verify-otp`: `15` requests / `10` minutes.
  - `POST /api/v1/auth/register` & `POST /api/v1/admin/auth/login`: `30` requests / `15` minutes.

---

## 2. Authentication Flow (Step-by-Step)

### Mobile App Users (`travelAgent` / `driver`)
1. Call **Send OTP** (`POST {{base_url}}/api/v1/auth/send-otp`). When `OTP_MODE=mock` and `NODE_ENV !== production`, `data.mockOtp` is returned directly in the response for testing.
2. Call **Verify OTP** (`POST {{base_url}}/api/v1/auth/verify-otp`):
   - If the phone number is **new** (`data.isNewUser === true`), `data.token` is a short-lived `registration` JWT (`JWT_REG_EXPIRES_IN`, default `30m`). Pass it as `Authorization: Bearer {{reg_token}}` to Step 3 (**Register User**).
   - If the phone number is **already registered** (`data.isNewUser === false`), `data.token` is a full `user` JWT (`JWT_EXPIRES_IN`, default `30d`).
3. Call **Register User** (`POST {{base_url}}/api/v1/auth/register`) with `Authorization: Bearer {{reg_token}}` to create the user, initialize their `Wallet` (`balance: 0`), optionally store initial KYC `documents`, and receive a full `user` JWT (`data.token`).

### Admin Users (`admin`)
1. Call **Admin Login** (`POST {{base_url}}/api/v1/admin/auth/login`) using the seeded credentials from `.env` (`ADMIN_EMAIL` / `ADMIN_PASSWORD`, default `admin@cabpartner.com` / `ChangeMe@12345`).
2. Save `data.token` into `{{auth_token}}` to authenticate admin endpoints or `GET /api/v1/auth/me`.

### Postman `Tests` Script (Auto-Save JWT Token)
Paste this into the **Tests** (or **Scripts → Post-response**) tab for **Verify OTP**, **Register User**, and **Admin Login**:

```javascript
const json = pm.response.json();
if (json && json.success && json.data && json.data.token) {
  if (json.data.isNewUser === true) {
    pm.environment.set("reg_token", json.data.token);
    console.log("Saved registration token to {{reg_token}}");
  } else {
    pm.environment.set("auth_token", json.data.token);
    console.log("Saved access token to {{auth_token}}");
  }
}
```

---

## 3. Codebase Coverage & Implementation Status

### Implemented Modules (Ready to Test)
| Module | Endpoint Count | Routes |
| :--- | :--- | :--- |
| System & Static | 3 | `GET /health`, `GET /uploads/:subdir/:filename`, `GET /admin-panel` |
| App Configuration | 1 | `GET /api/v1/app/config` |
| App User Auth & Registration | 5 | `POST /api/v1/auth/send-otp`, `POST /api/v1/auth/verify-otp`, `POST /api/v1/auth/register`, `GET /api/v1/auth/me`, `POST /api/v1/auth/logout` |
| Admin Auth | 1 | `POST /api/v1/admin/auth/login` |
| 6-Stage Cab Partner Bookings | 9 | `POST /api/bookings/estimate-pricing`, `POST /api/bookings/draft`, `POST /api/bookings`, `GET /api/bookings`, `GET /api/bookings/my-posted` (`GET /api/my-posted-bookings`), `GET /api/bookings/:id`, `PUT /api/bookings/:id`, `PATCH /api/bookings/:id/stage`, `POST /api/bookings/:id/publish` *(also mounted at `/api/v1/bookings`)* |
| Wallet & Transaction Ledger | 7 | `GET /api/wallet`, `GET /api/wallet/:userId`, `POST /api/wallet/add-money`, `POST /api/wallet/debit`, `POST /api/wallet/refund`, `GET /api/wallet/transactions`, `GET /api/wallet/transactions/:transactionId` *(also mounted at `/api/v1/wallet`)* |
| Booking-Linked Driver Chat & Quick Replies | 5 | `PATCH /api/bookings/:bookingId/approve-driver`, `GET /api/bookings/:bookingId/chat/options`, `GET /api/chat/quick-options`, `GET /api/bookings/:bookingId/chat/messages`, `POST /api/bookings/:bookingId/chat/messages` *(also mounted under `/api/v1/...`)* |
| Driver Auth, Profile & Availability | 12 | `POST /api/driver/auth/send-otp`, `POST /api/driver/auth/verify-otp`, `POST /api/driver/auth/logout`, `POST /api/driver/register`, `GET /api/driver/profile`, `PUT /api/driver/profile`, `PUT /api/driver/profile/photo`, `GET /api/driver/onboarding-status`, `PUT /api/driver/availability`, `PUT /api/driver/location`, `PUT /api/driver/device-token`, `DELETE /api/driver/account` *(also mounted under `/api/v1/driver`)* |
| KYC, Driver & Vehicle Verification | 8 | `POST /api/verification/pan`, `POST /api/verification/aadhaar/init`, `POST /api/verification/aadhaar/verify`, `POST /api/verification/dl`, `POST /api/verification/vehicle-rc`, `POST /api/verification/pollution`, `GET /api/verification/history`, `GET /api/verification/:id` *(also mounted under `/api/v1/verification`)* |
| Token-Free Mobile OTP Verification | 2 | `POST /api/otp/send`, `POST /api/otp/verify` *(public, no token required; also mounted under `/api/v1/otp`)* |
| Session & Registration Extensions | 1 | `POST /api/v1/auth/refresh`, enhanced `POST /api/v1/auth/register` (Agency/GST fields) & `POST /api/driver/register` (`driver_type`, `permissions`) |
| Complete Booking Lifecycle (Phase 1) | 11 | `POST /api/bookings/:bookingId/accept`, `GET /api/bookings/:bookingId/applications`, `POST /api/bookings/:bookingId/assign-driver`, `POST /api/bookings/:bookingId/confirm-assignment`, `GET /api/driver/trips`, `POST /api/bookings/:bookingId/arrived`, `POST /api/bookings/:bookingId/start`, `POST /api/bookings/:bookingId/complete`, `POST /api/bookings/:bookingId/cancel`, `GET /api/bookings/:bookingId/timeline`, `GET /api/bookings/:bookingId/tracking` *(all mounted at `/api/...` & `/api/v1/...`)* |
| Driver Vehicles & Compliance (Phase 2) | 7 | `GET /api/driver/vehicles`, `POST /api/driver/vehicles`, `GET /api/driver/vehicles/:vehicleId`, `PUT /api/driver/vehicles/:vehicleId`, `DELETE /api/driver/vehicles/:vehicleId`, `POST /api/driver/vehicles/:vehicleId/documents`, `PATCH /api/driver/vehicles/:vehicleId/availability` |
| Agent & Driver Dashboards + Profiles (Phase 2) | 9 | `GET /api/agent/dashboard`, `GET /api/driver/dashboard`, `GET /api/agent/profile`, `PUT /api/agent/profile`, `PUT /api/agent/profile/photo`, `POST /api/agent/change-mobile`, `PUT /api/agent/device-token`, `DELETE /api/agent/account`, `GET /api/chat/conversations`, `PATCH /api/chat/conversations/:conversationId/read` |
| Notifications & Master Data (Phase 2) | 11 | `GET /api/notifications`, `GET /api/notifications/unread-count`, `PATCH /api/notifications/:notificationId/read`, `PATCH /api/notifications/read-all`, `GET /api/master/countries`, `GET /api/master/states`, `GET /api/master/cities`, `GET /api/master/vehicle-categories`, `GET /api/master/trip-types`, `GET /api/master/payment-terms`, `GET /api/master/cancellation-reasons` |
| Payments, Payouts, Bank & Subscriptions (Phase 3) | 13 | `POST /api/payments/create-order`, `POST /api/payments/verify`, `GET /api/payments/:paymentId`, `GET /api/driver/earnings`, `GET /api/driver/bank-accounts`, `POST /api/driver/bank-accounts`, `POST /api/wallet/withdraw`, `GET /api/wallet/withdrawals`, `GET /api/bookings/:bookingId/settlement`, `GET /api/subscriptions/plans`, `GET /api/subscriptions/current`, `POST /api/subscriptions/purchase`, `GET /api/subscriptions/history` |
| KYC Summary, Resubmission & Vehicle Docs (Phase 3) | 5 | `GET /api/verification/summary`, `POST /api/verification/resubmit`, `POST /api/verification/insurance`, `POST /api/verification/fitness`, `POST /api/verification/permit` |

### Notes on Architecture & Pending Items
- **Real-Time Chat & Push Notifications:** Chat uses booking-gated HTTP endpoints (`GET /api/chat/conversations`, `GET /api/bookings/:bookingId/chat/messages`, `POST /api/bookings/:bookingId/chat/messages`, `PATCH /api/chat/conversations/:conversationId/read`) + non-blocking FCM push notifications via `Notification` / `DeviceToken` (`FCM_MODE=mock|live`); no raw WebSocket server is mounted.
- **Account Statuses & Permissions:** `PENDING_REVIEW`, `APPROVED`, `REJECTED`, `SUSPENDED`, `INACTIVE`, `DELETED` are returned alongside a computed `permissions` object on auth/profile responses.
- **Remaining Admin-Only Endpoints:** Dedicated `/api/admin/drivers/*`, `/api/admin/kyc/*`, `/api/admin/sos-alerts` panels remain separate from user/agent/driver endpoints.

---

## 4. Complete API Reference (All Implemented Endpoints)

---

### Module A: System & Static Endpoints

#### 1. Health Check
Checks Express server status and PostgreSQL connectivity (`SELECT 1`).
- **Method & URL:** `GET {{base_url}}/health`
- **Headers:** None required
- **Path Parameters:** None
- **Query Parameters:** None
- **Request Body:** None
- **Sample Success Response (200 OK):**
```json
{
  "success": true,
  "message": "Service is healthy",
  "data": {
    "status": "ok",
    "uptimeSeconds": 124,
    "timestamp": "10-12-2026 11:05"
  }
}
```
- **Common Error Codes:**
  - `500 Internal Server Error` — PostgreSQL connection failure or unhandled error.

---

#### 2. Serve Uploaded Static File (Icons / Documents / Vehicles)
Serves static files stored under `UPLOAD_BASE_DIR` (`uploads/`).
- **Method & URL:** `GET {{base_url}}/uploads/:subdir/:filename`
- **Example URL:** `GET {{base_url}}/uploads/icons/app_logo.svg`
- **Headers:** None required
- **Path Parameters:**
  - `subdir` *(string, required)* — e.g. `icons`, `documents`, `vehicles`, `temp`
  - `filename` *(string, required)* — e.g. `app_logo.svg`
- **Query Parameters:** None
- **Request Body:** None
- **Sample Success Response (200 OK):** Binary/SVG file content.
- **Common Error Codes:**
  - `404 Not Found` — `{ "success": false, "message": "Route not found: GET /uploads/...", "data": null }`

---

#### 3. Admin Panel Static Placeholder
Serves the static admin panel directory (`public/admin-panel/index.html`).
- **Method & URL:** `GET {{base_url}}/admin-panel`
- **Headers:** None required
- **Path Parameters:** None
- **Query Parameters:** None
- **Request Body:** None
- **Sample Success Response (200 OK):** HTML page (`public/admin-panel/index.html`).

---

### Module B: Public App Configuration

#### 4. Get Dynamic App Configuration
Returns dynamic app branding, role labels, icon URLs, date/time formats, timezone, currency symbol, and support contact from `app_settings` and `app_icons`.
- **Method & URL:** `GET {{base_url}}/api/v1/app/config`
- **Headers:** None required (public endpoint)
- **Path Parameters:** None
- **Query Parameters:** None
- **Request Body:** None
- **Sample Success Response (200 OK):**
```json
{
  "success": true,
  "message": "App configuration fetched successfully",
  "data": {
    "appName": "Cab Partner",
    "roleLabels": {
      "travelAgent": "Travel Agent",
      "driver": "Cab Driver"
    },
    "icons": {
      "app_logo": "http://localhost:5000/uploads/icons/app_logo.svg",
      "splash_logo": "http://localhost:5000/uploads/icons/splash_logo.svg",
      "tab_home": "http://localhost:5000/uploads/icons/tab_home.svg",
      "tab_bookings": "http://localhost:5000/uploads/icons/tab_bookings.svg",
      "tab_chat": "http://localhost:5000/uploads/icons/tab_chat.svg",
      "tab_wallet": "http://localhost:5000/uploads/icons/tab_wallet.svg",
      "tab_profile": "http://localhost:5000/uploads/icons/tab_profile.svg",
      "vehicle_hatchback": "http://localhost:5000/uploads/icons/vehicle_hatchback.svg",
      "vehicle_sedan": "http://localhost:5000/uploads/icons/vehicle_sedan.svg",
      "vehicle_suv": "http://localhost:5000/uploads/icons/vehicle_suv.svg",
      "vehicle_tempo_traveller": "http://localhost:5000/uploads/icons/vehicle_tempo_traveller.svg"
    },
    "dateFormat": "DD-MM-YYYY",
    "timeFormat": "HH:mm",
    "dateTimeFormat": "DD-MM-YYYY HH:mm",
    "timezone": "Asia/Kolkata",
    "currencySymbol": "₹",
    "support": {
      "phone": "+91-9876543210",
      "email": "support@cabpartner.com"
    }
  }
}
```
- **Common Error Codes:**
  - `429 Too Many Requests` — Rate limit exceeded (`apiLimiter`).
  - `500 Internal Server Error` — Database error loading settings.

---

### Module C: Authentication (Travel Agent & Driver)

#### 5. Send OTP
Generates a 6-digit OTP (valid 5 minutes, max 3 attempts), invalidates prior unused OTPs for that phone, and dispatches SMS via configured provider (`OTP_MODE=mock|live`).
- **Method & URL:** `POST {{base_url}}/api/v1/auth/send-otp`
- **Headers:**
  - `Content-Type: application/json`
- **Path Parameters:** None
- **Query Parameters:** None
- **Request Body (`application/json`):**
  - `countryCode` *(string, required)* — Regex `/^\+?[0-9]{1,4}$/` (e.g. `"+91"`)
  - `phone` *(string, required)* — Regex `/^[0-9]{7,15}$/` (7–15 digits)
```json
{
  "countryCode": "+91",
  "phone": "9876543210"
}
```
- **Sample Success Response (200 OK):**
*(Note: `mockOtp` is included only when `OTP_MODE=mock` and `NODE_ENV !== "production"`.)*
```json
{
  "success": true,
  "message": "OTP sent successfully",
  "data": {
    "countryCode": "+91",
    "phone": "9876543210",
    "expiresInSeconds": 300,
    "mockOtp": "482910"
  }
}
```
- **Common Error Codes:**
  - `400 Bad Request` — Zod validation error (`Invalid countryCode format (e.g. +91)` or `Phone number must be 7 to 15 digits`).
  - `429 Too Many Requests` — `Too many OTP requests. Please wait before trying again.` (max 5 per 10 mins).

---

#### 6. Verify OTP
Verifies the 6-digit OTP. Returns either a short-lived `registration` JWT (`isNewUser: true`, `user: null`) or a full `user` JWT (`isNewUser: false`, `user: {...}`).
- **Method & URL:** `POST {{base_url}}/api/v1/auth/verify-otp`
- **Headers:**
  - `Content-Type: application/json`
- **Path Parameters:** None
- **Query Parameters:** None
- **Request Body (`application/json`):**
  - `countryCode` *(string, required)* — Regex `/^\+?[0-9]{1,4}$/`
  - `phone` *(string, required)* — Regex `/^[0-9]{7,15}$/`
  - `otp` *(string, required)* — Regex `/^[0-9]{6}$/` (6 digits)
```json
{
  "countryCode": "+91",
  "phone": "9876543210",
  "otp": "482910"
}
```
- **Sample Success Response — New User (200 OK):**
```json
{
  "success": true,
  "message": "OTP verified. Complete registration.",
  "data": {
    "isNewUser": true,
    "token": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...",
    "user": null
  }
}
```
- **Sample Success Response — Existing User (200 OK):**
```json
{
  "success": true,
  "message": "Login successful",
  "data": {
    "isNewUser": false,
    "token": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...",
    "user": {
      "id": "b1f2c3d4-5678-4901-abcd-1234567890ab",
      "countryCode": "+91",
      "phone": "9876543210",
      "name": "Rahul Sharma",
      "role": "travelAgent",
      "isOnline": false,
      "verificationStatus": "pending",
      "rejectionReason": null,
      "createdAt": "10-12-2026 11:10",
      "updatedAt": "10-12-2026 11:10",
      "roleLabel": "Travel Agent"
    }
  }
}
```
- **Common Error Codes:**
  - `400 Bad Request` — Validation failed, `No active OTP found. Please request a new OTP.`, `OTP has expired...`, `Maximum OTP attempts exceeded...`, or `Invalid OTP. X attempt(s) remaining.`
  - `429 Too Many Requests` — Too many OTP verification attempts (max 15 per 10 mins).

---

#### 7. Register User (Complete Onboarding)
Creates a new `travelAgent` or `driver` account using the verified phone from the `registration` JWT, initializes a `Wallet` (`balance: 0`), optionally stores KYC documents (Aadhaar masked only; PAN/DL/RC AES-256-GCM encrypted), creates a welcome notification, and returns a full `user` JWT.
- **Method & URL:** `POST {{base_url}}/api/v1/auth/register`
- **Headers:**
  - `Content-Type: application/json`
  - `Authorization: Bearer {{reg_token}}` *(registration JWT obtained from `verify-otp`)*
- **Path Parameters:** None
- **Query Parameters:** None
- **Request Body (`application/json`):**
  - `role` *(enum, required)* — `"travelAgent"` or `"driver"`
  - `name` *(string, required)* — 2 to 100 characters
  - `documents` *(array, optional, default `[]`)* — Each item:
    - `docType` *(enum, required)* — `"aadhaar"` | `"pan"` | `"dl"` | `"rc"`
    - `docNumber` *(string, required)* — 4 to 32 characters
    - `fileUrl` *(string, required)* — Uploaded file URL/path (min 1 char)
    - `consentGiven` *(boolean, optional, default `true`)*
```json
{
  "role": "driver",
  "name": "Amit Verma",
  "documents": [
    {
      "docType": "aadhaar",
      "docNumber": "123456789012",
      "fileUrl": "/uploads/documents/aadhaar-front.jpg",
      "consentGiven": true
    },
    {
      "docType": "pan",
      "docNumber": "ABCDE1234F",
      "fileUrl": "/uploads/documents/pan-card.jpg",
      "consentGiven": true
    }
  ]
}
```
- **Sample Success Response (201 Created):**
```json
{
  "success": true,
  "message": "Registration completed successfully",
  "data": {
    "token": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...",
    "user": {
      "id": "a9c8b7d6-1234-4abc-9def-0987654321fe",
      "countryCode": "+91",
      "phone": "9876543210",
      "name": "Amit Verma",
      "role": "driver",
      "isOnline": false,
      "verificationStatus": "pending",
      "rejectionReason": null,
      "createdAt": "10-12-2026 11:12",
      "updatedAt": "10-12-2026 11:12",
      "roleLabel": "Cab Driver"
    }
  }
}
```
- **Common Error Codes:**
  - `400 Bad Request` — Validation failed (`Role must be travelAgent or driver`, `Name must be at least 2 characters`, etc.).
  - `401 Unauthorized` — Missing, expired, invalid, or revoked Bearer token.
  - `409 Conflict` — `User is already registered with this phone number.`

---

#### 8. Get Current Authenticated Profile (`/auth/me`)
Returns the currently authenticated User (`travelAgent`/`driver`) or Admin (`admin`) profile along with dynamic `roleLabel`. *(Does not accept `registration` tokens.)*
- **Method & URL:** `GET {{base_url}}/api/v1/auth/me`
- **Headers:**
  - `Authorization: Bearer {{auth_token}}`
- **Path Parameters:** None
- **Query Parameters:** None
- **Request Body:** None
- **Sample Success Response — App User (200 OK):**
```json
{
  "success": true,
  "message": "Profile fetched successfully",
  "data": {
    "id": "a9c8b7d6-1234-4abc-9def-0987654321fe",
    "countryCode": "+91",
    "phone": "9876543210",
    "name": "Amit Verma",
    "role": "driver",
    "isOnline": false,
    "verificationStatus": "pending",
    "rejectionReason": null,
    "createdAt": "10-12-2026 11:12",
    "updatedAt": "10-12-2026 11:12",
    "tokenType": "user",
    "roleLabel": "Cab Driver"
  }
}
```
- **Common Error Codes:**
  - `401 Unauthorized` — Missing, expired, revoked, or invalid token (`User account not found` / `Admin account is inactive or not found`).
  - `403 Forbidden` — `Please complete registration before accessing this resource` (if a `registration` token is used).

---

#### 9. Logout
Revokes the current JWT by saving its SHA-256 hash into `revoked_tokens` until its expiration timestamp.
- **Method & URL:** `POST {{base_url}}/api/v1/auth/logout`
- **Headers:**
  - `Authorization: Bearer {{auth_token}}`
- **Path Parameters:** None
- **Query Parameters:** None
- **Request Body:** None
- **Sample Success Response (200 OK):**
```json
{
  "success": true,
  "message": "Logged out successfully",
  "data": null
}
```
- **Common Error Codes:**
  - `401 Unauthorized` — Missing, expired, invalid, or already revoked token.

---

### Module D: Admin Authentication

#### 10. Admin Login
Authenticates an active `admin_users` account using email and bcrypt-hashed password.
- **Method & URL:** `POST {{base_url}}/api/v1/admin/auth/login`
- **Headers:**
  - `Content-Type: application/json`
- **Path Parameters:** None
- **Query Parameters:** None
- **Request Body (`application/json`):**
  - `email` *(string, required)* — Valid email address (normalized to lowercase)
  - `password` *(string, required)* — Min 6 characters
```json
{
  "email": "admin@cabpartner.com",
  "password": "ChangeMe@12345"
}
```
- **Sample Success Response (200 OK):**
```json
{
  "success": true,
  "message": "Admin login successful",
  "data": {
    "token": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...",
    "admin": {
      "id": "f1e2d3c4-5678-4abc-8def-112233445566",
      "name": "Super Admin",
      "email": "admin@cabpartner.com",
      "role": "admin",
      "isActive": true,
      "createdAt": "10-12-2026 10:00",
      "updatedAt": "10-12-2026 10:00"
    }
  }
}
```
- **Common Error Codes:**
  - `400 Bad Request` — Validation failed (`Valid email is required`, `Password must be at least 6 characters`).
  - `401 Unauthorized` — `Invalid email or password` (or inactive admin account).
  - `429 Too Many Requests` — `Too many authentication requests. Please try again later.`


---

### Module E: 6-Stage Cab Partner Bookings

> All booking endpoints require `Authorization: Bearer {{auth_token}}` (roles: `travelAgent`, `driver`, or `admin`).
> Every endpoint below works on **both** `{{base_url}}/api/bookings...` and `{{base_url}}/api/v1/bookings...`.

---

#### 11. Estimate Stage 5 Pricing (Helper)
Calculates `suggested_fare`, `suggested_pickup_commission`, and `default_payment_terms` from trip type, route states/cities, selected vehicle(s), luggage count, and AC preference.
- **Method & URL:** `POST {{base_url}}/api/bookings/estimate-pricing`
- **Headers:**
  - `Content-Type: application/json`
  - `Authorization: Bearer {{auth_token}}`
- **Path Parameters:** None
- **Query Parameters:** None
- **Request Body (`application/json`):**
  - `trip_type` *(string, optional, default `ONE_WAY`)* — `ONE_WAY` | `ROUND_TRIP` | `LOCAL` | `MULTI_DAY`
  - `days_count` *(integer, optional)* — Used for `MULTI_DAY`
  - `pickup_state` *(string, optional)*
  - `drop_state` *(string, optional)*
  - `pickup_city` *(string, optional)*
  - `drop_city` *(string, optional)*
  - `vehicle_type` *(string, optional)* — e.g. `SEDAN`, `ERTIGA`, `INNOVA`
  - `selected_vehicles` *(string[], optional)* — e.g. `["SEDAN", "ERTIGA"]`
  - `luggage_count` *(integer or `"6+"`, optional)* — `0` to `6+`
  - `ac_required` *(boolean or `"AC"` / `"NON_AC"`, optional, default `true`)*
```json
{
  "trip_type": "ONE_WAY",
  "pickup_state": "Delhi NCR",
  "pickup_city": "New Delhi",
  "drop_state": "Haryana",
  "drop_city": "Gurugram",
  "vehicle_type": "ERTIGA",
  "selected_vehicles": ["SEDAN", "ERTIGA"],
  "luggage_count": 4,
  "ac_required": "AC"
}
```
- **Sample Success Response (200 OK):**
```json
{
  "success": true,
  "message": "Pricing estimate calculated successfully",
  "data": {
    "suggested_fare": 3700,
    "suggested_pickup_commission": 370,
    "default_payment_terms": {
      "mode": "SPLIT",
      "advance_percent": 20,
      "balance_timing": "AT_PICKUP",
      "description": "20% advance on confirmation, 80% balance at pickup"
    },
    "breakdown": {
      "base_vehicle_rate": 2800,
      "trip_type": "ONE_WAY",
      "trip_multiplier": 1,
      "route_multiplier": 1.15,
      "ac_required": true,
      "ac_multiplier": 1.1,
      "luggage_count": 4,
      "luggage_surcharge": 150
    }
  }
}
```
- **Common Error Codes:**
  - `400 Bad Request` — Invalid `trip_type`, `ac_required`, or `luggage_count`.
  - `401 Unauthorized` — Missing/invalid Bearer token.

---

#### 12. Create / Submit Full 6-Stage Booking (or Save Draft)
Creates a booking. By default (or when `publish: true` / `status: "PUBLISHED"` / `"SUBMITTED"`), validates all Stages 1–5 and publishes immediately (`status: "PUBLISHED"`, `current_stage: 6`). Pass `status: "DRAFT"` or `publish: false` to save as a draft.
- **Method & URL:** `POST {{base_url}}/api/bookings`
- **Headers:**
  - `Content-Type: application/json`
  - `Authorization: Bearer {{auth_token}}`
- **Path Parameters:** None
- **Query Parameters:** None
- **Request Body (`application/json`):**
  - **Stage 1:** `trip_type` *(required to publish: `ONE_WAY` | `ROUND_TRIP` | `LOCAL` | `MULTI_DAY`)*, `days_count` *(optional)*, `drop_date` *(optional, `YYYY-MM-DD`)*
  - **Stage 2:** `pickup_state`, `pickup_city`, `pickup_address`, `drop_state`, `drop_city`, `drop_address`, `booking_date` *(`YYYY-MM-DD` or `DD-MM-YYYY`)* — all required to publish; `booking_time` *(`HH:mm`, optional)*, `return_date` *(optional)*
  - **Stage 3:** `vehicle_type` *(string)* and/or `selected_vehicles` *(string[])* / `vehicle_types`, `vehicle_category_id` *(UUID, optional)*
  - **Stage 4:** `luggage_count` *(integer `0..6+`, required to publish)*, `luggage_notes` *(optional)*, `ac_required` *(boolean or `"AC"`/`"NON_AC"`, required to publish)*, `passengers` *(integer, optional)*
  - **Stage 5:** `total_booking_amount` *(or `total_booking`, number, required to publish)*, `pickup_commission` *(number, required to publish)*, `payment_terms` *(string or object, required to publish)*
  - **Stage 6 / Meta:** `cab_partner_name` *(optional)*, `customer_name` *(optional)*, `customer_phone` *(optional)*, `publish` *(boolean, optional)*, `status` *(`"PUBLISHED"` | `"DRAFT"`, optional)*
```json
{
  "cab_partner_name": "Sharma Travels",
  "trip_type": "ONE_WAY",
  "pickup_state": "Delhi NCR",
  "pickup_city": "New Delhi",
  "pickup_address": "Terminal 3, IGI Airport, New Delhi",
  "drop_state": "Punjab",
  "drop_city": "Chandigarh",
  "drop_address": "Sector 17 Bus Stand, Chandigarh",
  "booking_date": "2026-12-15",
  "booking_time": "09:30",
  "vehicle_type": "ERTIGA",
  "selected_vehicles": ["SEDAN", "ERTIGA"],
  "passengers": 4,
  "luggage_count": 3,
  "luggage_notes": "2 large suitcases + 1 cabin bag",
  "ac_required": "AC",
  "total_booking_amount": 4800,
  "pickup_commission": 500,
  "payment_terms": {
    "mode": "SPLIT",
    "advance_percent": 20,
    "balance_timing": "AT_PICKUP",
    "description": "20% advance on confirmation, remaining 80% at pickup"
  },
  "customer_name": "Rohan Mehta",
  "customer_phone": "9811223344",
  "publish": true
}
```
- **Sample Success Response (201 Created):**
```json
{
  "success": true,
  "message": "Booking published successfully",
  "data": {
    "booking": {
      "id": "e1d2c3b4-5678-4901-abcd-998877665544",
      "booking_code": "CP-20261210-A1B2",
      "cab_partner_name": "Sharma Travels",
      "creator_id": "a9c8b7d6-1234-4abc-9def-0987654321fe",
      "creator_type": "user",
      "current_stage": 6,
      "status": "PUBLISHED",
      "trip_type": "ONE_WAY",
      "days_count": null,
      "drop_date": null,
      "pickup_state": "Delhi NCR",
      "pickup_city": "New Delhi",
      "pickup_address": "Terminal 3, IGI Airport, New Delhi",
      "drop_state": "Punjab",
      "drop_city": "Chandigarh",
      "drop_address": "Sector 17 Bus Stand, Chandigarh",
      "booking_date": "2026-12-15",
      "booking_time": "09:30",
      "return_date": null,
      "pickup_date_display": "15-12-2026 00:00",
      "vehicle_type": "ERTIGA",
      "selected_vehicles": ["ERTIGA", "SEDAN"],
      "vehicle_category_id": null,
      "passengers": 4,
      "luggage_count": 3,
      "luggage_notes": "2 large suitcases + 1 cabin bag",
      "ac_required": true,
      "ac_preference": "AC",
      "total_booking_amount": 4800,
      "pickup_commission": 500,
      "suggested_fare": 3550,
      "payment_terms": {
        "mode": "SPLIT",
        "advance_percent": 20,
        "balance_timing": "AT_PICKUP",
        "description": "20% advance on confirmation, remaining 80% at pickup"
      },
      "customer_name": "Rohan Mehta",
      "customer_phone": "9811223344",
      "cancellation_reason": null,
      "published_at": "10-12-2026 15:10",
      "created_at": "10-12-2026 15:10",
      "updated_at": "10-12-2026 15:10"
    },
    "auto_pricing": {
      "suggested_fare": 3550,
      "suggested_pickup_commission": 360,
      "default_payment_terms": {
        "mode": "SPLIT",
        "advance_percent": 20,
        "balance_timing": "AT_PICKUP",
        "description": "20% advance on confirmation, 80% balance at pickup"
      }
    }
  }
}
```
- **Common Error Codes:**
  - `400 Bad Request` — Missing required Stage 1–5 fields when publishing, invalid date, or invalid enum values.
  - `401 Unauthorized` — Missing/invalid Bearer token.

---

#### 13. Create Booking Draft (Stage-by-Stage Start)
Creates a `DRAFT` booking starting from any stage (e.g. Stage 1 `trip_type` only) without requiring Stage 2–5 fields yet.
- **Method & URL:** `POST {{base_url}}/api/bookings/draft`
- **Headers:**
  - `Content-Type: application/json`
  - `Authorization: Bearer {{auth_token}}`
- **Path Parameters:** None
- **Query Parameters:** None
- **Request Body (`application/json`):**
```json
{
  "trip_type": "MULTI_DAY",
  "days_count": 3,
  "stage": 1
}
```
- **Sample Success Response (201 Created):**
```json
{
  "success": true,
  "message": "Booking draft saved successfully",
  "data": {
    "booking": {
      "id": "c7b6a5d4-1122-4334-8556-778899aabbcc",
      "booking_code": "CP-20261210-D4E5",
      "current_stage": 1,
      "status": "DRAFT",
      "trip_type": "MULTI_DAY",
      "days_count": 3
    }
  }
}
```
- **Common Error Codes:**
  - `400 Bad Request` — Invalid field format/enum.
  - `401 Unauthorized` — Missing/invalid Bearer token.

---

#### 14. Update Booking Stage (`PATCH` / `PUT`)
Updates stage-by-stage progress on an existing booking (by UUID `id` or `booking_code`). Supports both `PATCH {{base_url}}/api/bookings/:id/stage` and `PUT {{base_url}}/api/bookings/:id`.
- **Method & URL:**
  - `PATCH {{base_url}}/api/bookings/:id/stage`
  - `PUT {{base_url}}/api/bookings/:id`
- **Example URL:** `PATCH {{base_url}}/api/bookings/CP-20261210-D4E5/stage`
- **Headers:**
  - `Content-Type: application/json`
  - `Authorization: Bearer {{auth_token}}`
- **Path Parameters:**
  - `id` *(string, required)* — Booking UUID (`id`) or `booking_code` (e.g. `CP-20261210-D4E5`)
- **Query Parameters:** None
- **Request Body (`application/json` — Stage 2 example):**
```json
{
  "stage": 2,
  "pickup_state": "Delhi NCR",
  "pickup_city": "Noida",
  "pickup_address": "Sector 62 Metro Station, Noida",
  "drop_state": "Uttar Pradesh",
  "drop_city": "Agra",
  "drop_address": "Taj East Gate, Agra",
  "booking_date": "2026-12-20",
  "booking_time": "07:00"
}
```
- **Sample Success Response (200 OK):**
```json
{
  "success": true,
  "message": "Booking saved at stage 2",
  "data": {
    "booking": {
      "id": "c7b6a5d4-1122-4334-8556-778899aabbcc",
      "booking_code": "CP-20261210-D4E5",
      "current_stage": 2,
      "status": "DRAFT",
      "pickup_city": "Noida",
      "drop_city": "Agra",
      "booking_date": "2026-12-20"
    }
  }
}
```
- **Common Error Codes:**
  - `400 Bad Request` — Invalid payload or missing fields if `publish: true` was passed.
  - `403 Forbidden` — Trying to edit another user's booking (non-admin).
  - `404 Not Found` — `Booking not found for identifier: ...`

---

#### 15. Publish / Submit Draft Booking (Stage 6)
Validates that all required fields across Stages 1–5 are present (including any final overrides in body) and sets `status: "PUBLISHED"`, `current_stage: 6`.
- **Method & URL:** `POST {{base_url}}/api/bookings/:id/publish`
- **Example URL:** `POST {{base_url}}/api/bookings/CP-20261210-D4E5/publish`
- **Headers:**
  - `Content-Type: application/json`
  - `Authorization: Bearer {{auth_token}}`
- **Path Parameters:**
  - `id` *(string, required)* — Booking UUID (`id`) or `booking_code`
- **Query Parameters:** None
- **Request Body (`application/json`, optional Stage 5/6 overrides or `{}`):**
```json
{}
```
- **Sample Success Response (200 OK):**
```json
{
  "success": true,
  "message": "Booking published successfully",
  "data": {
    "booking": {
      "id": "c7b6a5d4-1122-4334-8556-778899aabbcc",
      "booking_code": "CP-20261210-D4E5",
      "current_stage": 6,
      "status": "PUBLISHED",
      "published_at": "10-12-2026 15:20"
    }
  }
}
```
- **Common Error Codes:**
  - `400 Bad Request` — `Cannot publish booking. Missing required fields from Stages 1-5.` (lists exact missing fields) or booking is `CANCELLED`.
  - `403 Forbidden` — Not booking creator or admin.
  - `404 Not Found` — Booking not found.

---

#### 16. List & Search Bookings
Paginated list of bookings with filtering across status, trip type, vehicle type, AC preference, pickup/drop cities & states, booking date, and full-text search.
- **Method & URL:** `GET {{base_url}}/api/bookings`
- **Example Query URL:** `GET {{base_url}}/api/bookings?page=1&limit=20&status=PUBLISHED&trip_type=ONE_WAY&vehicle_type=ERTIGA&ac_required=AC&pickup_city=Delhi&drop_city=Chandigarh&booking_date=2026-12-15&search=Airport`
- **Headers:**
  - `Authorization: Bearer {{auth_token}}`
- **Path Parameters:** None
- **Query Parameters:**

| Parameter | Type | Required | Description |
| :--- | :--- | :--- | :--- |
| `page` | integer | Optional (default `1`) | Page number (`>= 1`) |
| `limit` | integer | Optional (default `20`) | Chunk size per request (`1..100`, default `20`) |
| `cursor` | UUID | Optional | Keyset cursor (`next_cursor` from previous response) for infinite scroll |
| `status` | string | Optional | `DRAFT`, `PUBLISHED`, `SUBMITTED`, `CANCELLED`, `COMPLETED` |
| `trip_type` | string | Optional | `ONE_WAY`, `ROUND_TRIP`, `LOCAL`, `MULTI_DAY` |
| `vehicle_type` | string | Optional | Matches `vehicle_type` or `selected_vehicles` array (e.g. `SEDAN`, `ERTIGA`, `INNOVA`) |
| `ac_required` | string / boolean | Optional | `true`, `false`, `AC`, `NON_AC` |
| `pickup_city` | string | Optional | Case-insensitive partial match |
| `drop_city` | string | Optional | Case-insensitive partial match |
| `pickup_state` | string | Optional | Case-insensitive partial match |
| `drop_state` | string | Optional | Case-insensitive partial match |
| `booking_date` | string | Optional | `YYYY-MM-DD` (or `DD-MM-YYYY`) — matches bookings on that day |
| `search` | string | Optional | Searches across `booking_code`, `id`, `cab_partner_name`, cities, states, addresses, and `vehicle_type` |
| `sort_by` | string | Optional (default `createdAt`) | `createdAt` \| `pickupDate` \| `bookingAmount` |
| `sort_order` | string | Optional (default `desc`) | `asc` \| `desc` |

- **Sample Success Response (200 OK):**
```json
{
  "success": true,
  "message": "Bookings fetched successfully",
  "data": {
    "items": [
      {
        "id": "e1d2c3b4-5678-4901-abcd-998877665544",
        "booking_code": "CP-20261210-A1B2",
        "cab_partner_name": "Sharma Travels",
        "current_stage": 6,
        "status": "PUBLISHED",
        "trip_type": "ONE_WAY",
        "pickup_state": "Delhi NCR",
        "pickup_city": "New Delhi",
        "drop_state": "Punjab",
        "drop_city": "Chandigarh",
        "booking_date": "2026-12-15",
        "vehicle_type": "ERTIGA",
        "selected_vehicles": ["ERTIGA", "SEDAN"],
        "luggage_count": 3,
        "ac_required": true,
        "ac_preference": "AC",
        "total_booking_amount": 4800,
        "pickup_commission": 500,
        "created_at": "10-12-2026 15:10"
      }
    ],
    "pagination": {
      "page": 1,
      "limit": 20,
      "total_items": 1,
      "total_pages": 1,
      "has_more": false,
      "next_page": null,
      "next_cursor": null
    }
  }
}
```
- **Common Error Codes:**
  - `400 Bad Request` — Invalid filter format (`status`, `trip_type`, `booking_date`, `sort_by`).
  - `401 Unauthorized` — Missing/invalid Bearer token.

---

#### 16B. My Posted Bookings (5 Status Tabs + 20-Record Infinite Scroll)
Returns the authenticated user's posted/assigned bookings, ordered newest first (`createdAt DESC`, `id DESC`), with 5 status tabs (`ALL`, `OPEN`, `CONFIRMED`, `COMPLETED`, `CANCELLED`) and 20-record chunk pagination (`page` or `cursor`).
- **Method & URL:** `GET {{base_url}}/api/bookings/my-posted` *(alias: `GET {{base_url}}/api/my-posted-bookings` and `/api/v1/bookings/my-posted`)*
- **Ready-to-Test URLs:**
  - Tab `ALL` (Page 1, records 1–20): `GET {{base_url}}/api/bookings/my-posted?status=ALL&page=1&limit=20`
  - Tab `OPEN`: `GET {{base_url}}/api/bookings/my-posted?status=OPEN&page=1&limit=20`
  - Tab `CONFIRMED`: `GET {{base_url}}/api/bookings/my-posted?status=CONFIRMED&page=1&limit=20`
  - Tab `COMPLETED`: `GET {{base_url}}/api/bookings/my-posted?status=COMPLETED&page=1&limit=20`
  - Tab `CANCELLED`: `GET {{base_url}}/api/bookings/my-posted?status=CANCELLED&page=1&limit=20`
  - Next Scroll Chunk (records 21–40): `GET {{base_url}}/api/bookings/my-posted?status=ALL&page=2&limit=20` *(or `?cursor={{next_cursor}}&limit=20`)*
- **Headers:**
  - `Authorization: Bearer {{auth_token}}`
- **Path Parameters:** None
- **Query Parameters:**

| Parameter | Type | Required | Description |
| :--- | :--- | :--- | :--- |
| `status` (or `filter`) | string | Optional (default `ALL`) | `ALL` \| `OPEN` \| `CONFIRMED` \| `COMPLETED` \| `CANCELLED` (case-insensitive) |
| `page` | integer | Optional (default `1`) | Page number (`>= 1`) |
| `limit` | integer | Optional (default `20`) | Chunk size (`1..100`, default `20`) |
| `cursor` | UUID | Optional | Last item UUID (`next_cursor`) for cursor-based infinite scroll |
| `trip_type` | string | Optional | `ONE_WAY` \| `ROUND_TRIP` \| `LOCAL` \| `MULTI_DAY` |
| `vehicle_type` | string | Optional | Matches `vehicle_type` or `selected_vehicles` |
| `booking_date` | string | Optional | `YYYY-MM-DD` (or `DD-MM-YYYY`) |
| `search` | string | Optional | Search across `booking_code`, cities, states, addresses, `vehicle_type` |

- **Sample Success Response (200 OK):**
```json
{
  "success": true,
  "message": "My posted bookings fetched successfully",
  "data": {
    "active_filter": "ALL",
    "items": [
      {
        "id": "e1d2c3b4-5678-4901-abcd-998877665544",
        "booking_code": "CP-20261210-A1B2",
        "cab_partner_name": "Sharma Travels",
        "current_stage": 6,
        "status": "PUBLISHED",
        "trip_type": "ONE_WAY",
        "pickup_city": "New Delhi",
        "drop_city": "Chandigarh",
        "booking_date": "2026-12-15",
        "vehicle_type": "ERTIGA",
        "selected_vehicles": ["ERTIGA", "SEDAN"],
        "total_booking_amount": 4800,
        "pickup_commission": 500,
        "refunded_amount": 0,
        "refund_status": null,
        "wallet_summary": {
          "total_paid": 0,
          "total_refunded": 0,
          "net_paid": 0
        },
        "wallet_transactions": [],
        "created_at": "10-12-2026 15:10"
      }
    ],
    "pagination": {
      "page": 1,
      "limit": 20,
      "total_items": 45,
      "total_pages": 3,
      "has_more": true,
      "next_page": 2,
      "next_cursor": "e1d2c3b4-5678-4901-abcd-998877665544"
    }
  }
}
```
- **Common Error Codes:**
  - `400 Bad Request` — `Invalid status filter. Supported tabs: ALL, OPEN, CONFIRMED, COMPLETED, CANCELLED` or invalid `cursor`.
  - `401 Unauthorized` — Missing/invalid Bearer token.

---

#### 17. Get Booking Details by ID or Booking Code
Fetches complete 6-stage booking details by UUID (`id`) or `booking_code` (e.g. `CP-20261210-A1B2`).
- **Method & URL:** `GET {{base_url}}/api/bookings/:id`
- **Example URL:** `GET {{base_url}}/api/bookings/CP-20261210-A1B2`
- **Headers:**
  - `Authorization: Bearer {{auth_token}}`
- **Path Parameters:**
  - `id` *(string, required)* — Booking UUID or `booking_code`
- **Query Parameters:** None
- **Sample Success Response (200 OK):**
```json
{
  "success": true,
  "message": "Booking fetched successfully",
  "data": {
    "booking": {
      "id": "e1d2c3b4-5678-4901-abcd-998877665544",
      "booking_code": "CP-20261210-A1B2",
      "cab_partner_name": "Sharma Travels",
      "current_stage": 6,
      "status": "PUBLISHED",
      "trip_type": "ONE_WAY",
      "pickup_state": "Delhi NCR",
      "pickup_city": "New Delhi",
      "pickup_address": "Terminal 3, IGI Airport, New Delhi",
      "drop_state": "Punjab",
      "drop_city": "Chandigarh",
      "drop_address": "Sector 17 Bus Stand, Chandigarh",
      "booking_date": "2026-12-15",
      "booking_time": "09:30",
      "vehicle_type": "ERTIGA",
      "selected_vehicles": ["ERTIGA", "SEDAN"],
      "luggage_count": 3,
      "luggage_notes": "2 large suitcases + 1 cabin bag",
      "ac_required": true,
      "ac_preference": "AC",
      "total_booking_amount": 4800,
      "pickup_commission": 500,
      "suggested_fare": 3550,
      "payment_terms": {
        "mode": "SPLIT",
        "advance_percent": 20,
        "balance_timing": "AT_PICKUP",
        "description": "20% advance on confirmation, remaining 80% at pickup"
      },
      "published_at": "10-12-2026 15:10",
      "created_at": "10-12-2026 15:10",
      "updated_at": "10-12-2026 15:10"
    }
  }
}
```
- **Common Error Codes:**
  - `401 Unauthorized` — Missing/invalid Bearer token.
  - `404 Not Found` — `Booking not found for identifier: ...`


---

### Module F: Wallet & Transaction Ledger

> All wallet endpoints require `Authorization: Bearer {{auth_token}}`.
> Every endpoint below works on **both** `{{base_url}}/api/wallet...` and `{{base_url}}/api/v1/wallet...`.

---

#### 18. Get My Wallet Balance & Summary
Returns the authenticated user's wallet (auto-created with `0.00` balance if missing) along with lifetime totals.
- **Method & URL:** `GET {{base_url}}/api/wallet`
- **Headers:**
  - `Authorization: Bearer {{auth_token}}`
- **Path Parameters:** None
- **Query Parameters:** None
- **Sample Success Response (200 OK):**
```json
{
  "success": true,
  "message": "Wallet summary fetched successfully",
  "data": {
    "wallet_id": "11223344-5566-4777-8888-999900001111",
    "user_id": "a9c8b7d6-1234-4abc-9def-0987654321fe",
    "balance": 5000,
    "currency": "INR",
    "status": "ACTIVE",
    "total_credited": 6000,
    "total_debited": 1000,
    "total_refunded": 500,
    "created_at": "2026-12-10T09:30:00.000Z",
    "updated_at": "2026-12-10T09:40:00.000Z"
  }
}
```
- **Common Error Codes:**
  - `401 Unauthorized` — Missing or invalid Bearer token.

---

#### 19. Admin Lookup — Get Wallet Summary by User ID
Fetches wallet summary for a specific user UUID (`admin` role only).
- **Method & URL:** `GET {{base_url}}/api/wallet/:userId`
- **Example URL:** `GET {{base_url}}/api/wallet/a9c8b7d6-1234-4abc-9def-0987654321fe`
- **Headers:**
  - `Authorization: Bearer {{auth_token}}` *(Admin JWT)*
- **Path Parameters:**
  - `userId` *(UUID, required)* — Target user ID from `users`
- **Query Parameters:** None
- **Sample Success Response (200 OK):** Same structure as `GET /api/wallet`.
- **Common Error Codes:**
  - `400 Bad Request` — Invalid UUID format.
  - `403 Forbidden` — Non-admin caller.
  - `404 Not Found` — `User not found`.

---

#### 20. Add Money to Wallet (`CREDIT` — `ADD_MONEY`)
Atomically credits the user's wallet inside a Prisma `$transaction` with row-level locking (`FOR UPDATE`) and `gateway_reference_id` idempotency protection.
- **Method & URL:** `POST {{base_url}}/api/wallet/add-money`
- **Headers:**
  - `Content-Type: application/json`
  - `Authorization: Bearer {{auth_token}}`
- **Path Parameters:** None
- **Query Parameters:** None
- **Request Body (`application/json`):**
  - `amount` *(number, required, `> 0`)*
  - `payment_method` *(string, required)* — e.g. `"UPI"`, `"RAZORPAY"`, `"CARD"`, `"NETBANKING"`
  - `gateway_reference_id` *(string, optional, unique)* — Payment gateway order/payment ID for idempotency
  - `counterparty_name` / `sender_name` *(string, optional)* — Source/sender label (defaults to `<payment_method> Top-up`)
  - `description` *(string, optional)*
```json
{
  "amount": 5000,
  "payment_method": "UPI",
  "gateway_reference_id": "pay_Rzp1234567890",
  "counterparty_name": "HDFC UPI Top-up",
  "description": "Wallet top-up for upcoming cab bookings"
}
```
- **Sample Success Response (201 Created):**
```json
{
  "success": true,
  "message": "Money added to wallet successfully",
  "data": {
    "wallet": {
      "wallet_id": "11223344-5566-4777-8888-999900001111",
      "balance": 5000,
      "currency": "INR",
      "status": "ACTIVE"
    },
    "transaction": {
      "id": "99887766-5544-4333-2222-111100009999",
      "transaction_id": "TXN-20261210-A1B2C3",
      "wallet_id": "11223344-5566-4777-8888-999900001111",
      "user_id": "a9c8b7d6-1234-4abc-9def-0987654321fe",
      "booking_id": null,
      "booking_code": null,
      "type": "CREDIT",
      "category": "ADD_MONEY",
      "amount": 5000,
      "balance_before": 0,
      "balance_after": 5000,
      "counterparty_name": "HDFC UPI Top-up",
      "counterparty_id": null,
      "payment_method": "UPI",
      "gateway_reference_id": "pay_Rzp1234567890",
      "status": "SUCCESS",
      "description": "Wallet top-up for upcoming cab bookings",
      "date": "2026-12-10",
      "time": "15:15:30",
      "created_at": "2026-12-10T09:45:30.000Z"
    }
  }
}
```
- **Common Error Codes:**
  - `400 Bad Request` — `amount must be greater than 0` or missing `payment_method`.
  - `403 Forbidden` — Wallet is `FROZEN`.
  - `409 Conflict` — Duplicate `gateway_reference_id`.

---

#### 21. Debit / Pay from Wallet (`DEBIT`)
Atomically deducts money from the wallet after locking the row and validating sufficient balance, recording `counterparty_name` ("किसको गया") and optional `booking_id`.
- **Method & URL:** `POST {{base_url}}/api/wallet/debit`
- **Headers:**
  - `Content-Type: application/json`
  - `Authorization: Bearer {{auth_token}}`
- **Path Parameters:** None
- **Query Parameters:** None
- **Request Body (`application/json`):**
  - `amount` *(number, required, `> 0`)*
  - `counterparty_name` *(string, required)* — Recipient driver/partner/vendor name
  - `counterparty_id` *(string, optional)* — Internal recipient user/partner ID
  - `booking_id` *(string, optional)* — Booking UUID or `booking_code` (e.g. `CP-20261210-A1B2`)
  - `category` *(enum, optional, default `BOOKING_PAYMENT`)* — `BOOKING_PAYMENT` | `COMMISSION_DEBIT` | `ADJUSTMENT`
  - `payment_method` *(string, optional, default `WALLET`)*
  - `gateway_reference_id` *(string, optional)*
  - `description` *(string, optional)*
```json
{
  "amount": 1200,
  "counterparty_name": "Ramesh Kumar (Driver)",
  "booking_id": "CP-20261210-A1B2",
  "category": "BOOKING_PAYMENT",
  "description": "Advance payment for Delhi to Chandigarh cab booking"
}
```
- **Sample Success Response (201 Created):**
```json
{
  "success": true,
  "message": "Wallet debited successfully",
  "data": {
    "wallet": {
      "wallet_id": "11223344-5566-4777-8888-999900001111",
      "balance": 3800,
      "currency": "INR",
      "status": "ACTIVE"
    },
    "transaction": {
      "id": "88776655-4433-4222-1111-000099998888",
      "transaction_id": "TXN-20261210-D4E5F6",
      "type": "DEBIT",
      "category": "BOOKING_PAYMENT",
      "amount": 1200,
      "balance_before": 5000,
      "balance_after": 3800,
      "counterparty_name": "Ramesh Kumar (Driver)",
      "booking_id": "e1d2c3b4-5678-4901-abcd-998877665544",
      "booking_code": "CP-20261210-A1B2",
      "payment_method": "WALLET",
      "status": "SUCCESS",
      "date": "2026-12-10",
      "time": "15:18:10",
      "created_at": "2026-12-10T09:48:10.000Z"
    }
  }
}
```
- **Common Error Codes:**
  - `400 Bad Request` — `Insufficient wallet balance` (with `available_balance` and `requested_amount`).
  - `404 Not Found` — Invalid `booking_id`.

---

#### 22. Booking Refund to Wallet (`CREDIT` — `BOOKING_REFUND`)
Atomically locks the booking and wallet rows, validates that the refund does not exceed the remaining refundable booking amount, credits the wallet, records `BOOKING_REFUND` linked to `booking_id`, and updates `bookings.refundedAmount` / `refundStatus` (cancelling open bookings on full refund).
- **Method & URL:** `POST {{base_url}}/api/wallet/refund`
- **Headers:**
  - `Content-Type: application/json`
  - `Authorization: Bearer {{auth_token}}`
- **Path Parameters:** None
- **Query Parameters:** None
- **Request Body (`application/json`):**
  - `booking_id` *(string, required)* — Booking UUID or `booking_code`
  - `amount` *(number, required, `> 0`)*
  - `counterparty_name` *(string, optional)* — Defaults to booking's `cab_partner_name` / `customer_name` / `"Booking Refund"`
  - `reason` / `description` *(string, optional)*
  - `gateway_reference_id` *(string, optional)*
  - `idempotency_key` *(string, optional)*
  - `cancel_booking` *(boolean, optional, default `true`)* — Cancels active booking on full refund
```json
{
  "booking_id": "CP-20261210-A1B2",
  "amount": 1200,
  "counterparty_name": "Sharma Travels Refund",
  "reason": "Trip cancelled prior to pickup",
  "idempotency_key": "refund-CP-20261210-A1B2-01"
}
```
- **Sample Success Response (201 Created):**
```json
{
  "success": true,
  "message": "Booking refund credited to wallet successfully",
  "data": {
    "wallet": {
      "wallet_id": "11223344-5566-4777-8888-999900001111",
      "balance": 5000,
      "currency": "INR",
      "status": "ACTIVE"
    },
    "booking": {
      "id": "e1d2c3b4-5678-4901-abcd-998877665544",
      "booking_code": "CP-20261210-A1B2",
      "status": "PUBLISHED",
      "total_booking_amount": 4800,
      "refunded_amount": 1200,
      "refund_status": "PARTIAL"
    },
    "transaction": {
      "transaction_id": "TXN-20261210-F7A8B9",
      "type": "CREDIT",
      "category": "BOOKING_REFUND",
      "amount": 1200,
      "balance_before": 3800,
      "balance_after": 5000,
      "counterparty_name": "Sharma Travels Refund",
      "booking_id": "e1d2c3b4-5678-4901-abcd-998877665544",
      "booking_code": "CP-20261210-A1B2",
      "payment_method": "SYSTEM_REFUND",
      "status": "SUCCESS",
      "date": "2026-12-10",
      "time": "15:20:05",
      "created_at": "2026-12-10T09:50:05.000Z"
    }
  }
}
```
- **Common Error Codes:**
  - `400 Bad Request` — `Refund amount exceeds remaining refundable booking amount` or booking has no payable amount.
  - `404 Not Found` — Booking not found.
  - `409 Conflict` — Booking already fully refunded or duplicate `idempotency_key` / `gateway_reference_id`.

---

#### 23. List & Filter Wallet Transactions
Paginated ledger history with filters for type, category, booking ID/code, date range, and text search.
- **Method & URL:** `GET {{base_url}}/api/wallet/transactions`
- **Example Query URL:** `GET {{base_url}}/api/wallet/transactions?page=1&limit=20&type=DEBIT&category=BOOKING_PAYMENT&from_date=2026-12-01&to_date=2026-12-31&search=Ramesh`
- **Headers:**
  - `Authorization: Bearer {{auth_token}}`
- **Path Parameters:** None
- **Query Parameters:**

| Parameter | Type | Required | Description |
| :--- | :--- | :--- | :--- |
| `page` | integer | Optional (default `1`) | Page number (`>= 1`) |
| `limit` | integer | Optional (default `20`) | Chunk size (`1..100`, default `20`) |
| `cursor` | UUID | Optional | Keyset cursor (`next_cursor` from previous response) |
| `type` | string | Optional | `CREDIT` \| `DEBIT` |
| `category` | string | Optional | `ADD_MONEY` \| `BOOKING_PAYMENT` \| `BOOKING_REFUND` \| `COMMISSION_DEBIT` \| `COMMISSION_CREDIT` \| `ADJUSTMENT` |
| `booking_id` | string | Optional | Booking UUID or `booking_code` |
| `from_date` | string | Optional | Start date (`YYYY-MM-DD` or `DD-MM-YYYY`) |
| `to_date` | string | Optional | End date (`YYYY-MM-DD` or `DD-MM-YYYY`) |
| `search` | string | Optional | Case-insensitive match across `transaction_id`, `counterparty_name`, `description`, `gateway_reference_id` |

- **Sample Success Response (200 OK):**
```json
{
  "success": true,
  "message": "Wallet transactions fetched successfully",
  "data": {
    "items": [
      {
        "id": "88776655-4433-4222-1111-000099998888",
        "transaction_id": "TXN-20261210-D4E5F6",
        "wallet_id": "11223344-5566-4777-8888-999900001111",
        "user_id": "a9c8b7d6-1234-4abc-9def-0987654321fe",
        "booking_id": "e1d2c3b4-5678-4901-abcd-998877665544",
        "booking_code": "CP-20261210-A1B2",
        "type": "DEBIT",
        "category": "BOOKING_PAYMENT",
        "amount": 1200,
        "balance_before": 5000,
        "balance_after": 3800,
        "counterparty_name": "Ramesh Kumar (Driver)",
        "status": "SUCCESS",
        "date": "2026-12-10",
        "time": "15:18:10",
        "created_at": "2026-12-10T09:48:10.000Z"
      }
    ],
    "pagination": {
      "page": 1,
      "limit": 20,
      "total_items": 1,
      "total_pages": 1,
      "has_more": false,
      "next_page": null,
      "next_cursor": null
    }
  }
}
```
- **Common Error Codes:**
  - `400 Bad Request` — Invalid filter (`type`, `category`, `from_date`, `to_date`).
  - `401 Unauthorized` — Missing/invalid Bearer token.

---

#### 24. Get Single Transaction Receipt by Transaction ID
Fetches a single transaction receipt by `transaction_id` (e.g. `TXN-20261210-D4E5F6`) or UUID `id`, including linked booking summary.
- **Method & URL:** `GET {{base_url}}/api/wallet/transactions/:transactionId`
- **Example URL:** `GET {{base_url}}/api/wallet/transactions/TXN-20261210-D4E5F6`
- **Headers:**
  - `Authorization: Bearer {{auth_token}}`
- **Path Parameters:**
  - `transactionId` *(string, required)* — Human-readable `TXN-...` ID or UUID `id`
- **Query Parameters:** None
- **Sample Success Response (200 OK):**
```json
{
  "success": true,
  "message": "Wallet transaction fetched successfully",
  "data": {
    "transaction": {
      "id": "88776655-4433-4222-1111-000099998888",
      "transaction_id": "TXN-20261210-D4E5F6",
      "type": "DEBIT",
      "category": "BOOKING_PAYMENT",
      "amount": 1200,
      "balance_before": 5000,
      "balance_after": 3800,
      "counterparty_name": "Ramesh Kumar (Driver)",
      "booking_id": "e1d2c3b4-5678-4901-abcd-998877665544",
      "booking_code": "CP-20261210-A1B2",
      "status": "SUCCESS",
      "date": "2026-12-10",
      "time": "15:18:10",
      "created_at": "2026-12-10T09:48:10.000Z",
      "booking": {
        "id": "e1d2c3b4-5678-4901-abcd-998877665544",
        "booking_code": "CP-20261210-A1B2",
        "trip_type": "ONE_WAY",
        "pickup_city": "New Delhi",
        "drop_city": "Chandigarh",
        "status": "PUBLISHED",
        "total_booking_amount": 4800,
        "refunded_amount": 0,
        "refund_status": null
      }
    }
  }
}
```
- **Common Error Codes:**
  - `403 Forbidden` — Trying to access another user's transaction (non-admin).
  - `404 Not Found` — `Transaction not found for identifier: ...`


---

### Module G: Booking-Linked Cab Driver Chat & Quick Replies

> **Gating Rule:** Chat (`GET` & `POST /chat/messages`) is **blocked (`403 Forbidden`)** until an `admin` assigns and approves a driver for the booking (`driver_approval_status: "APPROVED"` / `status: "DRIVER_APPROVED"` or `"CONFIRMED"`).
> All endpoints below work on both `/api/...` and `/api/v1/...`.

---

#### 25. Approve / Assign Driver for Booking (Company / Admin Only)
Assigns a `driver` user to a booking and sets `driver_approval_status` (`APPROVED` or `REJECTED`), unlocking or locking chat for that booking.
- **Method & URL:** `PATCH {{base_url}}/api/bookings/:bookingId/approve-driver`
- **Example URL:** `PATCH {{base_url}}/api/bookings/CP-20261210-A1B2/approve-driver`
- **Headers:**
  - `Content-Type: application/json`
  - `Authorization: Bearer {{auth_token}}` *(Admin JWT)*
- **Path Parameters:**
  - `bookingId` *(string, required)* — Booking UUID or `booking_code`
- **Request Body (`application/json`):**
  - `driver_id` *(UUID, required)* — Driver user UUID from `users`
  - `approval_status` *(enum, optional, default `APPROVED`)* — `"APPROVED"` | `"REJECTED"`
  - `confirm_booking` *(boolean, optional, default `false`)* — Sets booking `status` to `"CONFIRMED"` instead of `"DRIVER_APPROVED"`
```json
{
  "driver_id": "{{driver_id}}",
  "approval_status": "APPROVED",
  "confirm_booking": false
}
```
- **Sample Success Response (200 OK):**
```json
{
  "success": true,
  "message": "Driver approved for booking and chat enabled",
  "data": {
    "booking_id": "e1d2c3b4-5678-4901-abcd-998877665544",
    "booking_code": "CP-20261210-A1B2",
    "status": "DRIVER_APPROVED",
    "driver_approval_status": "APPROVED",
    "driver_approved_at": "2026-12-10T10:00:00.000Z",
    "assigned_driver": {
      "id": "d1d2d3d4-1111-4222-8333-444455556666",
      "name": "Ramesh Driver",
      "phone": "9876500001",
      "countryCode": "+91",
      "role": "driver"
    },
    "chat_enabled": true
  }
}
```
- **Common Error Codes:**
  - `400 Bad Request` — `Assigned user must have the driver role` or invalid UUID.
  - `403 Forbidden` — Non-admin caller.
  - `404 Not Found` — Booking or driver not found.

---

#### 26. Get Booking Chat Options & Quick-Reply Templates
Returns the 4 pre-set English quick messages + suggested replies, along with `chat_enabled` and `approval_status` for the booking (does not throw 403 when pending so the app can render a waiting banner).
- **Method & URL:** `GET {{base_url}}/api/bookings/:bookingId/chat/options`
- **Global Alias:** `GET {{base_url}}/api/chat/quick-options?booking_id={{booking_id}}`
- **Headers:**
  - `Authorization: Bearer {{auth_token}}`
- **Path Parameters:**
  - `bookingId` *(string, required)* — Booking UUID or `booking_code`
- **Sample Success Response (200 OK):**
```json
{
  "success": true,
  "message": "Booking chat options fetched successfully",
  "data": {
    "booking_id": "e1d2c3b4-5678-4901-abcd-998877665544",
    "booking_code": "CP-20261210-A1B2",
    "chat_enabled": true,
    "approval_status": "APPROVED",
    "booking_status": "DRIVER_APPROVED",
    "assigned_driver_id": "d1d2d3d4-1111-4222-8333-444455556666",
    "quick_messages": [
      {
        "key": "REACHING_SHORTLY",
        "message_text": "Reaching your pickup location shortly.",
        "suggested_replies": [
          "Okay, waiting at pickup point.",
          "Please call on arrival.",
          "Take your time, no rush."
        ],
        "sort_order": 1
      },
      {
        "key": "HEAVY_TRAFFIC",
        "message_text": "Heavy traffic on the way, it will take a little extra time.",
        "suggested_replies": [
          "Okay, thanks for the update.",
          "How many minutes will it take?",
          "No problem, I'm waiting."
        ],
        "sort_order": 2
      },
      {
        "key": "WAIT_AT_PICKUP",
        "message_text": "Please wait at your pickup location, I am on my way.",
        "suggested_replies": [
          "Sure, staying right here.",
          "Sharing my live spot now.",
          "Okay, see you soon."
        ],
        "sort_order": 3
      },
      {
        "key": "ARRIVED_AT_PICKUP",
        "message_text": "I have arrived at the pickup point.",
        "suggested_replies": [
          "Coming down now.",
          "On my way to the cab.",
          "Please wait 2 minutes."
        ],
        "sort_order": 4
      }
    ]
  }
}
```
- **Common Error Codes:**
  - `403 Forbidden` — Caller is not linked to the booking.
  - `404 Not Found` — Booking not found.

---

#### 27. Get Booking Chat Messages (20-Record Pagination)
Returns chat messages for the booking in chronological order (`page=1&limit=20`), plus `latest_suggested_replies` for the latest message. **Blocked (`403`) until the driver is approved.**
- **Method & URL:** `GET {{base_url}}/api/bookings/:bookingId/chat/messages`
- **Example Query URL:** `GET {{base_url}}/api/bookings/CP-20261210-A1B2/chat/messages?page=1&limit=20`
- **Headers:**
  - `Authorization: Bearer {{auth_token}}`
- **Path Parameters:**
  - `bookingId` *(string, required)* — Booking UUID or `booking_code`
- **Query Parameters:**

| Parameter | Type | Required | Description |
| :--- | :--- | :--- | :--- |
| `page` | integer | Optional (default `1`) | Page number (`>= 1`) |
| `limit` | integer | Optional (default `20`) | Messages per chunk (`1..100`, default `20`) |
| `cursor` | UUID | Optional | Keyset cursor (`next_cursor`) to load older message chunks |

- **Sample Success Response (200 OK):**
```json
{
  "success": true,
  "message": "Chat messages fetched successfully",
  "data": {
    "booking_id": "e1d2c3b4-5678-4901-abcd-998877665544",
    "booking_code": "CP-20261210-A1B2",
    "chat_enabled": true,
    "approval_status": "APPROVED",
    "booking_status": "DRIVER_APPROVED",
    "assigned_driver_id": "d1d2d3d4-1111-4222-8333-444455556666",
    "latest_suggested_replies": [
      "Okay, waiting at pickup point.",
      "Please call on arrival.",
      "Take your time, no rush."
    ],
    "items": [
      {
        "id": "m1m2m3m4-1111-4222-8333-444455556666",
        "booking_id": "e1d2c3b4-5678-4901-abcd-998877665544",
        "sender_id": "d1d2d3d4-1111-4222-8333-444455556666",
        "sender_role": "DRIVER",
        "recipient_id": "a9c8b7d6-1234-4abc-9def-0987654321fe",
        "message_text": "Reaching your pickup location shortly.",
        "is_quick_message": true,
        "quick_message_key": "REACHING_SHORTLY",
        "suggested_replies": [
          "Okay, waiting at pickup point.",
          "Please call on arrival.",
          "Take your time, no rush."
        ],
        "read_at": "2026-12-10T10:02:00.000Z",
        "date": "2026-12-10",
        "time": "15:31:00",
        "created_at": "2026-12-10T10:01:00.000Z"
      }
    ],
    "pagination": {
      "page": 1,
      "limit": 20,
      "total_items": 1,
      "total_pages": 1,
      "has_more": false,
      "next_page": null,
      "next_cursor": null
    }
  }
}
```
- **Common Error Codes:**
  - `403 Forbidden` — `"Chat will be enabled once the driver is approved for this booking by the company."` (or unauthorized user).
  - `404 Not Found` — Booking not found.

---

#### 28. Send Booking Chat Message (Quick Message / Quick Reply / Custom Text)
Sends a message on an approved booking and returns `suggested_replies` for clickable reply buttons. **Blocked (`403`) until the driver is approved.**
- **Method & URL:** `POST {{base_url}}/api/bookings/:bookingId/chat/messages`
- **Example URL:** `POST {{base_url}}/api/bookings/CP-20261210-A1B2/chat/messages`
- **Headers:**
  - `Content-Type: application/json`
  - `Authorization: Bearer {{auth_token}}`
- **Path Parameters:**
  - `bookingId` *(string, required)* — Booking UUID or `booking_code`
- **Request Body (`application/json` — send any one of the options below):**
  - *Option A — Quick Message Key:* `{ "quick_message_key": "REACHING_SHORTLY" }` (keys: `REACHING_SHORTLY`, `HEAVY_TRAFFIC`, `WAIT_AT_PICKUP`, `ARRIVED_AT_PICKUP`)
  - *Option B — Clickable Quick Reply:* `{ "selected_reply_text": "Okay, waiting at pickup point." }`
  - *Option C — Custom Text:* `{ "message_text": "I am standing near Gate 2." }`
```json
{
  "quick_message_key": "REACHING_SHORTLY"
}
```
- **Sample Success Response (201 Created):**
```json
{
  "success": true,
  "message": "Message sent successfully",
  "data": {
    "chat_enabled": true,
    "approval_status": "APPROVED",
    "booking_status": "DRIVER_APPROVED",
    "assigned_driver_id": "d1d2d3d4-1111-4222-8333-444455556666",
    "message": {
      "id": "m1m2m3m4-1111-4222-8333-444455556666",
      "booking_id": "e1d2c3b4-5678-4901-abcd-998877665544",
      "sender_id": "d1d2d3d4-1111-4222-8333-444455556666",
      "sender_role": "DRIVER",
      "recipient_id": "a9c8b7d6-1234-4abc-9def-0987654321fe",
      "message_text": "Reaching your pickup location shortly.",
      "is_quick_message": true,
      "quick_message_key": "REACHING_SHORTLY",
      "suggested_replies": [
        "Okay, waiting at pickup point.",
        "Please call on arrival.",
        "Take your time, no rush."
      ],
      "read_at": null,
      "date": "2026-12-10",
      "time": "15:31:00",
      "created_at": "2026-12-10T10:01:00.000Z"
    },
    "suggested_replies": [
      "Okay, waiting at pickup point.",
      "Please call on arrival.",
      "Take your time, no rush."
    ]
  }
}
```
- **Common Error Codes:**
  - `400 Bad Request` — Empty payload or unknown `quick_message_key`.
  - `403 Forbidden` — `"Chat will be enabled once the driver is approved for this booking by the company."`
  - `404 Not Found` — Booking not found.


---

### Module H: Driver Auth, Profile, Onboarding & Availability (`/api/driver`)

> All routes below work on **both** `{{base_url}}/api/driver/...` and `{{base_url}}/api/v1/driver/...`.
> Public static access to `uploads/documents`, `uploads/vehicle-docs`, and `uploads/temp` is blocked (`403 PRIVATE_DOCUMENT_ACCESS_DENIED`); only `icons`, `profiles`, and `vehicles` photos are publicly served.

---

#### 29. Driver Send OTP
- **Method & URL:** `POST {{base_url}}/api/driver/auth/send-otp`
- **Headers:** `Content-Type: application/json`
- **Request Body:**
```json
{
  "country_code": "+91",
  "mobile_no": "9876500001"
}
```
- **Sample Success Response (200 OK):**
```json
{
  "success": true,
  "message": "Driver OTP sent successfully",
  "data": {
    "country_code": "+91",
    "mobile_no": "9876500001",
    "expires_in_seconds": 300,
    "mock_otp": "482910"
  }
}
```

---

#### 30. Driver Verify OTP
- **Method & URL:** `POST {{base_url}}/api/driver/auth/verify-otp`
- **Headers:** `Content-Type: application/json`
- **Request Body:**
```json
{
  "country_code": "+91",
  "mobile_no": "9876500001",
  "otp": "{{mock_otp}}"
}
```
- **Sample Success Response (200 OK — New Driver):**
```json
{
  "success": true,
  "message": "OTP verified. Complete driver registration.",
  "data": {
    "is_new_user": true,
    "token": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...",
    "driver": null
  }
}
```

---

#### 31. Driver Registration
- **Method & URL:** `POST {{base_url}}/api/driver/register`
- **Headers:**
  - `Content-Type: application/json`
  - `Authorization: Bearer {{reg_token}}`
- **Request Body (`dob` uses configured `date_format`, default `DD-MM-YYYY`):**
```json
{
  "full_name": "Ramesh Kumar",
  "dob": "15-05-1992",
  "email": "ramesh.driver@example.com",
  "gender": "MALE",
  "city": "New Delhi",
  "state": "Delhi NCR",
  "address": "House 14, Dwarka Sector 10, New Delhi",
  "pincode": "110075",
  "cab_partner_name": "SELF_OPERATED",
  "experience_years": 6,
  "languages": ["Hindi", "English"],
  "service_cities": ["New Delhi", "Gurugram", "Noida"],
  "emergency_contact_name": "Suresh Kumar",
  "emergency_contact_phone": "9876500099",
  "terms_accepted": true,
  "privacy_accepted": true
}
```
- **Sample Success Response (201 Created):**
```json
{
  "success": true,
  "message": "Driver registration completed successfully",
  "data": {
    "token": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...",
    "driver": {
      "id": "d1d2d3d4-1111-4222-8333-444455556666",
      "country_code": "+91",
      "mobile_no": "9876500001",
      "full_name": "Ramesh Kumar",
      "role": "driver",
      "dob": "15-05-1992",
      "city": "New Delhi",
      "state": "Delhi NCR",
      "account_status": "PENDING_REVIEW",
      "is_available": false,
      "created_at": "10-12-2026 15:45"
    }
  }
}
```

---

#### 32. Driver Logout
- **Method & URL:** `POST {{base_url}}/api/driver/auth/logout`
- **Headers:** `Authorization: Bearer {{auth_token}}`

---

#### 33. Get Driver Profile
- **Method & URL:** `GET {{base_url}}/api/driver/profile`
- **Headers:** `Authorization: Bearer {{auth_token}}`

---

#### 34. Update Driver Profile
- **Method & URL:** `PUT {{base_url}}/api/driver/profile`
- **Headers:** `Content-Type: application/json`, `Authorization: Bearer {{auth_token}}`
- **Request Body:**
```json
{
  "city": "Gurugram",
  "service_cities": ["New Delhi", "Gurugram", "Faridabad"],
  "experience_years": 7
}
```

---

#### 35. Upload Driver Profile Photo
- **Method & URL:** `PUT {{base_url}}/api/driver/profile/photo`
- **Headers:** `Authorization: Bearer {{auth_token}}`
- **Body (`multipart/form-data`):** `photo` *(JPG/JPEG/PNG, max 5 MB, magic-byte verified)*

---

#### 36. Get Driver Onboarding Checklist Status
- **Method & URL:** `GET {{base_url}}/api/driver/onboarding-status`
- **Headers:** `Authorization: Bearer {{auth_token}}`
- **Sample Success Response (200 OK):**
```json
{
  "success": true,
  "message": "Driver onboarding status fetched successfully",
  "data": {
    "account_status": "PENDING_REVIEW",
    "verification_status": "pending",
    "is_available": false,
    "can_go_online": false,
    "blocking_reasons": ["Account status is PENDING_REVIEW (requires APPROVED)"],
    "overall_percent": 13,
    "completed_steps": 1,
    "total_steps": 8,
    "missing_steps": ["aadhaar", "pan", "bank", "dl", "rc", "vehicle_photos", "vehicle_documents"],
    "checklist": {
      "profile": { "status": "VERIFIED", "completed": true },
      "aadhaar": { "status": "NOT_STARTED", "completed": false, "aadhaar_last4": null },
      "pan": { "status": "NOT_STARTED", "completed": false, "pan_masked": null },
      "bank": { "status": "NOT_STARTED", "completed": false, "account_last4": null },
      "dl": { "status": "NOT_STARTED", "completed": false, "dl_masked": null },
      "rc": { "status": "NOT_STARTED", "completed": false, "vehicle_id": null, "vehicle_number": null },
      "vehicle_photos": { "status": "NOT_STARTED", "completed": false, "uploaded_count": 0, "required_count": 6 },
      "vehicle_documents": { "status": "NOT_STARTED", "completed": false, "items": [] }
    }
  }
}
```

---

#### 37. Toggle Driver Availability (`403 DRIVER_NOT_APPROVED` unless `APPROVED`)
- **Method & URL:** `PUT {{base_url}}/api/driver/availability`
- **Headers:** `Content-Type: application/json`, `Authorization: Bearer {{auth_token}}`
- **Request Body:**
```json
{
  "is_available": true,
  "latitude": 28.5921,
  "longitude": 77.0460
}
```

---

#### 38. Update Driver GPS Location
- **Method & URL:** `PUT {{base_url}}/api/driver/location`
- **Headers:** `Content-Type: application/json`, `Authorization: Bearer {{auth_token}}`
- **Request Body:**
```json
{
  "latitude": 28.5921,
  "longitude": 77.0460,
  "heading": 90,
  "speed": 42.5
}
```

---

#### 39. Register / Update Driver FCM Device Token
- **Method & URL:** `PUT {{base_url}}/api/driver/device-token`
- **Headers:** `Content-Type: application/json`, `Authorization: Bearer {{auth_token}}`
- **Request Body:**
```json
{
  "fcm_token": "fcm_sample_device_token_1234567890",
  "platform": "ANDROID"
}
```

---

#### 40. Soft Delete Driver Account
AnonymiSes personal profile fields and revokes active tokens while preserving legal/financial records (`wallets`, `wallet_transactions`, `payouts`, `bookings`, `driver_earnings`).
- **Method & URL:** `DELETE {{base_url}}/api/driver/account`
- **Headers:** `Authorization: Bearer {{auth_token}}`

---

### Module I: KYC, Driver & Vehicle Verification (`/api/verification` & `/api/v1/verification`)

> **Provider Modes (`.env`):** `KYC_PROVIDER_MODE=SANDBOX|MOCK` and `VEHICLE_RC_PROVIDER=SANDBOX|MOCK`. Uses `SANDBOX_BASE_URL`, `SANDBOX_API_KEY`, and `SANDBOX_API_SECRET`. All authenticated roles (`travelAgent`, `driver`, `admin`) can call these routes; `GET /api/verification/history` and `GET /api/verification/:id` enforce ownership for non-admin callers. Raw Aadhaar numbers are never stored or logged.

#### 41. Verify PAN Card
- **Method & URL:** `POST {{base_url}}/api/verification/pan`
- **Headers:** `Content-Type: application/json`, `Authorization: Bearer {{auth_token}}`
- **Request Body:**
```json
{
  "pan_number": "ABCDE1234F",
  "full_name": "Rajesh Kumar",
  "dob": "15-05-1992",
  "driver_id": "{{driver_id}}",
  "cab_partner_name": "Sharma Travels"
}
```
> Only `pan_number` is required; `full_name`, `dob`, `driver_id`, `user_id`, and `cab_partner_name` are optional.
- **Sample Success Response (200 OK):**
```json
{
  "success": true,
  "message": "PAN verified successfully",
  "data": {
    "id": "c7b8e1f2-1111-4444-8888-1234567890ab",
    "verification_type": "PAN",
    "reference_number_masked": "ABCDE****F",
    "status": "VERIFIED",
    "is_valid": true,
    "expires_at": null,
    "provider_name": "MOCK",
    "provider_ref_id": "MOCK-PAN-...",
    "driver_id": "{{driver_id}}",
    "vehicle_id": null,
    "vehicle_number": null,
    "cab_partner_name": "Sharma Travels",
    "raw_summary": {
      "full_name": "Rajesh Kumar",
      "category": "Individual",
      "pan_status": "VALID",
      "name_match": true
    },
    "failure_reason": null,
    "verified_at": "10-12-2026 18:10",
    "created_at": "10-12-2026 18:10",
    "updated_at": "10-12-2026 18:10"
  }
}
```

---

#### 42. Initiate Aadhaar / DigiLocker Verification
- **Method & URL:** `POST {{base_url}}/api/verification/aadhaar/init`
- **Headers:** `Content-Type: application/json`, `Authorization: Bearer {{auth_token}}`
- **Request Body (OTP Flow):**
```json
{
  "aadhaar_number": "123456789012",
  "mode": "OTP",
  "consent": true,
  "consent_text_version": "v1.0",
  "driver_id": "{{driver_id}}"
}
```
- **Request Body (DigiLocker Flow — Recommended for Live `SANDBOX` mode):**
```json
{
  "mode": "DIGILOCKER",
  "doc_types": ["aadhaar", "driving_license"],
  "redirect_url": "https://cabpartner.app/kyc/digilocker-callback",
  "consent": true,
  "consent_text_version": "v1.0",
  "driver_id": "{{driver_id}}"
}
```
> Note: UIDAI discontinued legacy Aadhaar OTP OKYC on `api.sandbox.co.in` (`410 AADHAAR_OKYC_DISCONTINUED`); use `mode: "DIGILOCKER"` in live `SANDBOX` mode (`doc_types` supports `"aadhaar"`, `"driving_license"`, `"pan"`).
- **Sample Success Response (200 OK):**
```json
{
  "success": true,
  "message": "Aadhaar verification OTP sent successfully",
  "data": {
    "verification_id": "d2a4b6c8-2222-4444-8888-1234567890ab",
    "flow": "OTP",
    "reference_id": "MOCK-AADHAAR-REF-...",
    "otp_sent_to_masked_mobile": "XXXXXX9012",
    "expires_in": 600,
    "mock_otp": "123456"
  }
}
```
*(In `PRODUCTION`, `mock_otp` is omitted. In `DIGILOCKER` flow, `authorization_url` is returned instead of `otp_sent_to_masked_mobile`.)*

---

#### 43. Complete Aadhaar / DigiLocker Verification
- **Method & URL:** `POST {{base_url}}/api/verification/aadhaar/verify`
- **Headers:** `Content-Type: application/json`, `Authorization: Bearer {{auth_token}}`
- **Request Body (OTP Flow):**
```json
{
  "verification_id": "{{verification_id}}",
  "reference_id": "{{aadhaar_ref_id}}",
  "otp": "123456",
  "driver_id": "{{driver_id}}"
}
```
- **Request Body (DigiLocker Flow):**
```json
{
  "verification_id": "{{verification_id}}",
  "session_id": "{{aadhaar_ref_id}}",
  "driver_id": "{{driver_id}}"
}
```
- **Sample Success Response (200 OK):**
```json
{
  "success": true,
  "message": "Aadhaar verified successfully",
  "data": {
    "id": "{{verification_id}}",
    "verification_type": "AADHAAR",
    "reference_number_masked": "XXXX-XXXX-9012",
    "status": "VERIFIED",
    "is_valid": true,
    "expires_at": null,
    "provider_name": "MOCK",
    "raw_summary": {
      "aadhaar_last4": "9012",
      "name": "Verified Aadhaar Holder",
      "gender": "M",
      "state": "Delhi",
      "pincode": "110001"
    },
    "verified_at": "10-12-2026 18:12"
  }
}
```

---

#### 44. Verify Driving Licence (DL)
- **Method & URL:** `POST {{base_url}}/api/verification/dl`
- **Headers:** `Content-Type: application/json`, `Authorization: Bearer {{auth_token}}`
- **Request Body:**
```json
{
  "dl_number": "DL0120190012345",
  "dob": "15-05-1992",
  "driver_id": "{{driver_id}}",
  "cab_partner_name": "Sharma Travels"
}
```
> Only `dl_number` is required; `dob` supports `YYYY-MM-DD` or `DD-MM-YYYY`.
- **Sample Success Response (200 OK):**
```json
{
  "success": true,
  "message": "Driving Licence verified successfully",
  "data": {
    "id": "e3b5c7d9-3333-4444-8888-1234567890ab",
    "verification_type": "DL",
    "reference_number_masked": "DL01XXXX2345",
    "status": "VERIFIED",
    "is_valid": true,
    "expires_at": "10-12-2031 00:00",
    "provider_name": "MOCK",
    "raw_summary": {
      "holder_name": "Verified Driver",
      "vehicle_classes": ["LMV", "LMV-TR"],
      "validity_status": "ACTIVE",
      "expires_at": "10-12-2031"
    },
    "verified_at": "10-12-2026 18:14"
  }
}
```

---

#### 45. Verify Vehicle RC Details & Expiry
- **Method & URL:** `POST {{base_url}}/api/verification/vehicle-rc`
- **Headers:** `Content-Type: application/json`, `Authorization: Bearer {{auth_token}}`
- **Request Body:**
```json
{
  "vehicle_number": "DL1CAB1234",
  "driver_id": "{{driver_id}}",
  "cab_partner_name": "Sharma Travels"
}
```
> `vehicle_number` is normalized automatically to uppercase without spaces or hyphens. Optional fields: `vehicle_id`, `driver_id`, `cab_partner_name`.
- **Sample Success Response (200 OK):**
```json
{
  "success": true,
  "message": "Vehicle RC verified successfully",
  "data": {
    "id": "f4c6d8e0-4444-4444-8888-1234567890ab",
    "verification_type": "VEHICLE_RC",
    "reference_number_masked": "DLXXXX1234",
    "status": "VERIFIED",
    "is_valid": true,
    "is_expired": false,
    "expires_at": "10-12-2029 00:00",
    "vehicle_number": "DL1CAB1234",
    "provider_name": "MOCK",
    "raw_summary": {
      "vehicle_number": "DL1CAB1234",
      "owner_name": "Cab Partner Fleet",
      "make": "Maruti Suzuki",
      "model": "Dzire Tour S",
      "vehicle_class": "Motor Cab",
      "fuel_type": "CNG",
      "rc_status": "ACTIVE",
      "is_expired": false
    }
  }
}
```

---

#### 46. Verify Vehicle Pollution / PUC Status
- **Method & URL:** `POST {{base_url}}/api/verification/pollution`
- **Headers:** `Content-Type: application/json`, `Authorization: Bearer {{auth_token}}`
- **Request Body:**
```json
{
  "vehicle_number": "DL1CAB1234",
  "puc_number": "PUC2026000123",
  "driver_id": "{{driver_id}}",
  "cab_partner_name": "Sharma Travels"
}
```
- **Sample Success Response (200 OK):**
```json
{
  "success": true,
  "message": "Vehicle Pollution/PUC is valid and verified",
  "data": {
    "id": "a5d7e9f1-5555-4444-8888-1234567890ab",
    "verification_type": "POLLUTION_PUC",
    "reference_number_masked": "PUC2XXXX0123",
    "status": "VERIFIED",
    "is_valid": true,
    "is_puc_expired": false,
    "expires_at": "10-06-2027 00:00",
    "vehicle_number": "DL1CAB1234",
    "provider_name": "MOCK",
    "raw_summary": {
      "vehicle_number": "DL1CAB1234",
      "puc_number": "PUC2026000123",
      "puc_status": "VALID",
      "is_puc_expired": false
    }
  }
}
```

---

#### 47. List Verification History (20-Record Pagination & Filters)
- **Method & URL:** `GET {{base_url}}/api/verification/history?page=1&limit=20`
- **Headers:** `Authorization: Bearer {{auth_token}}`
- **Query Parameters:**
| Param | Type | Required | Description |
| :--- | :--- | :--- | :--- |
| `page` | Integer | No | Page number (default `1`) |
| `limit` | Integer | No | Chunk size (default `20`, max `100`) |
| `cursor` | UUID | No | Cursor ID for mobile infinite scroll |
| `verification_type` | Enum | No | `AADHAAR`, `PAN`, `DL`, `VEHICLE_RC`, `POLLUTION_PUC` |
| `status` | Enum | No | `PENDING`, `VERIFIED`, `FAILED`, `EXPIRED` |
| `driver_id` | UUID | No | Filter by linked driver ID |
| `vehicle_number` | String | No | Normalized registration number (e.g. `DL1CAB1234`) |

---

#### 48. Get Verification Record by ID
- **Method & URL:** `GET {{base_url}}/api/verification/{{verification_id}}`
- **Headers:** `Authorization: Bearer {{auth_token}}`
- **Error Responses:** `400 VALIDATION_ERROR` (invalid UUID), `403 FORBIDDEN` (not owner/driver/admin), `404 VERIFICATION_NOT_FOUND`

---

### Module J: Token-Free Mobile OTP Verification (`/api/otp` & `/api/v1/otp`)

> **Public / No Token Required:** New cab drivers, travel agents, or users can verify their mobile number before registration/login without any JWT or Admin token. When `ENABLE_MMR_SMS_RELAY=true`, `CabPartner_Backend` generates and stores the 6-digit OTP locally and relays `{ "mobile_no": "<10-digit>", "otp": "<generated-6-digit-otp>" }` server-to-server to `MMR_SEND_OTP_URL` (`https://api.mmrconstructions.in/api/auth/send-custom-otp`), attaching `x-relay-secret` if `MMR_SMS_RELAY_SECRET` is configured.

#### 49. Send OTP (Token-Free SMS Relay)
- **Method & URL:** `POST {{base_url}}/api/otp/send`
- **Headers:** `Content-Type: application/json` *(No `Authorization` header required)*
- **Request Body:**
```json
{
  "mobile_no": "9876543210",
  "purpose": "DriverVerification"
}
```
> - `mobile_no` (required): 10-digit Indian mobile number (`[6-9]\d{9}`). Leading `0` or `91` is stripped automatically.
> - `purpose` (optional): Defaults to `"Login"` if omitted.
- **Sample Success Response (`200 OK`):**
```json
{
  "success": true,
  "message": "OTP sent successfully via SMS text message.",
  "data": {
    "mobile_no": "9876543210",
    "purpose": "DriverVerification",
    "expires_in_seconds": 600
  }
}
```
- **Error Responses:** `400 VALIDATION_ERROR` (invalid mobile number), `429` (rate limit), `502 SMS_RELAY_FAILED` (SMS provider delivery error)

---

#### 50. Verify OTP (Token-Free)
- **Method & URL:** `POST {{base_url}}/api/otp/verify`
- **Headers:** `Content-Type: application/json` *(No `Authorization` header required)*
- **Request Body:**
```json
{
  "mobile_no": "9876543210",
  "otp_code": "123456",
  "purpose": "DriverVerification"
}
```
> - `mobile_no` (required): 10-digit Indian mobile number (`[6-9]\d{9}`).
> - `otp_code` (required): 6-digit OTP (`otp` is also accepted as an alias).
> - `purpose` (optional): Must match the `purpose` used during `/api/otp/send` (default `"Login"`).
- **Sample Success Response (`200 OK`):**
```json
{
  "success": true,
  "message": "OTP verified successfully.",
  "data": {
    "verified": true,
    "mobile_no": "9876543210",
    "purpose": "DriverVerification"
  }
}
```
- **Sample Invalid / Expired OTP Response (`401 Unauthorized`):**
```json
{
  "success": false,
  "message": "Invalid or expired OTP",
  "error_code": "INVALID_OR_EXPIRED_OTP",
  "data": null
}
```

---

### Module K: Complete Booking Lifecycle (Phase 1 — `/api/bookings` & `/api/driver/trips`)

> **Prefix Note:** Every route below is mounted on BOTH `/api/...` and `/api/v1/...`. All date/time fields in responses use `DD-MM-YYYY HH:mm` (`Asia/Kolkata`).

#### 51. Driver Apply / Accept Booking
- **Method & URL:** `POST {{base_url}}/api/bookings/{{booking_id}}/accept`
- **Auth & Role:** Bearer JWT (`driver`, must have `account_status: APPROVED` and `is_available: true`)
- **Request Body:**
```json
{
  "vehicle_id": "{{vehicle_id}}",
  "offered_price": 3200,
  "offered_commission": 300,
  "notes": "Available near pickup point"
}
```
> All fields optional. Prevents duplicate applications (`409 DUPLICATE_APPLICATION`) and checks booking is open (`FOR UPDATE` row lock).
- **Sample Response (`201 Created`):** `{ "success": true, "message": "Booking application submitted successfully", "data": { "application_id": "...", "booking_id": "...", "driver_id": "...", "application_status": "PENDING_APPROVAL", "applied_at": "12-12-2026 12:30" } }`

#### 52. List Booking Applicants
- **Method & URL:** `GET {{base_url}}/api/bookings/{{booking_id}}/applications?page=1&limit=20`
- **Auth & Role:** Bearer JWT (`travelAgent` booking creator or `admin`)
- **Query Params:** `page` (default `1`), `limit` (default `20`), `cursor`, `status` (`PENDING_APPROVAL` | `APPROVED` | `REJECTED` | `WITHDRAWN`)
- **Sample Response (`200 OK`):** Returns `items` with `driver_id`, `driver_name`, `profile_photo_url`, `rating`, `verification_status`, `experience_years`, `vehicle_details`, `application_status`, `offered_price`, `notes`, `applied_at`, plus `pagination`.

#### 53. Agent Assign Driver (Atomic)
- **Method & URL:** `POST {{base_url}}/api/bookings/{{booking_id}}/assign-driver`
- **Auth & Role:** Bearer JWT (`travelAgent` booking creator or `admin`)
- **Request Body:**
```json
{
  "driver_id": "{{driver_id}}",
  "vehicle_id": "{{vehicle_id}}",
  "require_driver_confirmation": false,
  "remarks": "Confirmed for morning pickup"
}
```
> Uses `SELECT ... FOR UPDATE` to prevent double assignment (`409 BOOKING_ALREADY_ASSIGNED`), enables chat (`chat_enabled: true`), rejects competing pending applications, and returns `trip_start_otp` for passenger verification.

#### 54. Driver Confirm Assignment
- **Method & URL:** `POST {{base_url}}/api/bookings/{{booking_id}}/confirm-assignment`
- **Auth & Role:** Bearer JWT (`driver` assigned to booking or `admin`)
- **Request Body:** `{ "remarks": "On my way" }`
- **Response (`200 OK`):** Confirms `DRIVER_APPROVED` → `CONFIRMED` (idempotent if already `CONFIRMED`).

#### 55. Driver My Trips
- **Method & URL:** `GET {{base_url}}/api/driver/trips?status=ALL&page=1&limit=20`
- **Auth & Role:** Bearer JWT (`driver`)
- **Query Params:** `status` (`ALL` | `UPCOMING` | `CONFIRMED` | `ACTIVE` | `COMPLETED` | `CANCELLED`), `from_date`, `to_date`, `search`, `page`, `limit`, `cursor`
- **Response (`200 OK`):** Returns `{ items, summary: { total, upcoming, active, completed, cancelled }, pagination }`.

#### 56. Driver Arrived at Pickup
- **Method & URL:** `POST {{base_url}}/api/bookings/{{booking_id}}/arrived`
- **Auth & Role:** Bearer JWT (assigned `driver` or `admin`)
- **Request Body:** `{ "latitude": 28.5562, "longitude": 77.1000, "remarks": "Parked at Gate 2" }`

#### 57. Start Trip (Optional Passenger OTP)
- **Method & URL:** `POST {{base_url}}/api/bookings/{{booking_id}}/start`
- **Auth & Role:** Bearer JWT (assigned `driver` or `admin`)
- **Request Body:** `{ "latitude": 28.5562, "longitude": 77.1000, "otp": "4821", "remarks": "Passenger boarded" }`
> Prevents duplicate start (`409 TRIP_ALREADY_STARTED`).

#### 58. Complete Trip (Server-Side Fare & Commission Calculation)
- **Method & URL:** `POST {{base_url}}/api/bookings/{{booking_id}}/complete`
- **Auth & Role:** Bearer JWT (assigned `driver` or `admin`)
- **Request Body:**
```json
{
  "actual_distance_km": 42.5,
  "extra_charges": 100,
  "toll_charges": 120,
  "parking_charges": 50,
  "waiting_charges": 0,
  "payment_mode": "ONLINE",
  "cash_collected": 0,
  "latitude": 28.6139,
  "longitude": 77.2090,
  "remarks": "Dropped safely"
}
```
> Atomically computes `final_fare`, `platform_commission`, `driver_earnings`, writes `DriverEarning` and `FinancialAuditLog`.

#### 59. Cancel Booking
- **Method & URL:** `POST {{base_url}}/api/bookings/{{booking_id}}/cancel`
- **Auth & Role:** Bearer JWT (booking creator, assigned `driver`, or `admin`)
- **Request Body:** `{ "reason": "Customer plan changed", "remarks": "Cancelled 3 hours before pickup" }`
> Calculates `cancellation_charges` & `refund_eligible` from `app_settings`, increments driver `cancellationCount` if cancelled post-assignment by driver.

#### 60. Booking Timeline
- **Method & URL:** `GET {{base_url}}/api/bookings/{{booking_id}}/timeline`
- **Auth & Role:** Bearer JWT (booking creator, assigned `driver`, applicant, or `admin`)

#### 61. Booking Live Tracking
- **Method & URL:** `GET {{base_url}}/api/bookings/{{booking_id}}/tracking`
- **Auth & Role:** Bearer JWT (booking creator, assigned `driver`, or `admin`; returns `403 TRACKING_UNAVAILABLE` once `COMPLETED` or `CANCELLED`).

---

### Module L: Driver Vehicles & Dashboards (Phase 2)

- **Vehicles CRUD & Availability (`driver`):**
  - `GET {{base_url}}/api/driver/vehicles?page=1&limit=20`
  - `POST {{base_url}}/api/driver/vehicles` `{ "vehicle_number": "DL1CAB1234", "brand": "Maruti Suzuki", "model": "Ertiga", "vehicle_category": "SUV", "manufacturing_year": 2023, "seating_capacity": 6, "fuel_type": "CNG", "ac_available": true, "color": "White", "ownership_type": "OWNED" }`
  - `GET {{base_url}}/api/driver/vehicles/{{vehicle_id}}`
  - `PUT {{base_url}}/api/driver/vehicles/{{vehicle_id}}`
  - `DELETE {{base_url}}/api/driver/vehicles/{{vehicle_id}}` *(blocked with `409 VEHICLE_IN_ACTIVE_BOOKING` if on an active trip)*
  - `POST {{base_url}}/api/driver/vehicles/{{vehicle_id}}/documents` *(multipart `file` or JSON `file_url` with `doc_type`: `RC|INSURANCE|PUC|FITNESS|PERMIT|OWNER_DECLARATION` or `photo_type`: `FRONT|BACK|LEFT|RIGHT|INTERIOR|NUMBER_PLATE`, `document_number`, `issue_date`, `expiry_date`)*
  - `PATCH {{base_url}}/api/driver/vehicles/{{vehicle_id}}/availability` `{ "is_available": true }`
- **Dashboards:**
  - `GET {{base_url}}/api/agent/dashboard?range=ALL` (`ALL` | `TODAY` | `THIS_WEEK` | `THIS_MONTH` | `CUSTOM&from_date=...&to_date=...`)
  - `GET {{base_url}}/api/driver/dashboard?range=ALL`

---

### Module M: Travel Agent Profile, Chat Inbox, Notifications & Master Data (Phase 2)

- **Session Refresh:** `POST {{base_url}}/api/v1/auth/refresh` (Bearer JWT → returns fresh 30d `token`)
- **Travel Agent Profile & Account (`travelAgent` / `admin`):**
  - `GET {{base_url}}/api/agent/profile`
  - `PUT {{base_url}}/api/agent/profile` `{ "full_name": "...", "email": "...", "agency_name": "...", "business_type": "...", "gst_number": "...", "address": "...", "city": "...", "state": "...", "pincode": "110001" }`
  - `PUT {{base_url}}/api/agent/profile/photo` *(multipart `form-data`, field: `photo`, jpg/jpeg/png max 5MB)*
  - `POST {{base_url}}/api/agent/change-mobile` `{ "country_code": "+91", "new_mobile_no": "9876543211", "otp_code": "123456" }` *(OTP must be sent via `/api/otp/send` with `purpose: "ChangeMobile"`)*
  - `PUT {{base_url}}/api/agent/device-token` `{ "fcm_token": "...", "platform": "ANDROID" }`
  - `DELETE {{base_url}}/api/agent/account` *(blocked with `409 ACTIVE_BOOKINGS_EXIST` while active trips exist)*
- **Chat Inbox & Read Status:**
  - `GET {{base_url}}/api/chat/conversations?page=1&limit=20`
  - `PATCH {{base_url}}/api/chat/conversations/{{booking_id}}/read`
- **Notifications:**
  - `GET {{base_url}}/api/notifications?page=1&limit=20` *(returns `items`, `unread_count`, `pagination`)*
  - `GET {{base_url}}/api/notifications/unread-count`
  - `PATCH {{base_url}}/api/notifications/{{notification_id}}/read`
  - `PATCH {{base_url}}/api/notifications/read-all`
- **Public Master Data (No Auth Required):**
  - `GET {{base_url}}/api/master/countries`
  - `GET {{base_url}}/api/master/states?search=`
  - `GET {{base_url}}/api/master/cities?state=Delhi`
  - `GET {{base_url}}/api/master/vehicle-categories`
  - `GET {{base_url}}/api/master/trip-types`
  - `GET {{base_url}}/api/master/payment-terms`
  - `GET {{base_url}}/api/master/cancellation-reasons`

---

### Module N: Payments, Payouts, Bank Accounts, Subscriptions & KYC Compliance (Phase 3)

- **Payments (`RAZORPAY` / `MOCK` via `PAYMENT_MODE`):**
  - `POST {{base_url}}/api/payments/create-order` `{ "amount": 1000, "purpose": "WALLET_TOPUP", "idempotency_key": "topup-001" }`
  - `POST {{base_url}}/api/payments/verify` `{ "payment_id": "...", "gateway_order_id": "...", "gateway_payment_id": "...", "gateway_signature": "..." }` *(HMAC-SHA256 verified in Razorpay mode, atomic wallet credit + idempotency)*
  - `GET {{base_url}}/api/payments/{{payment_id}}`
- **Driver Earnings, Bank Accounts & Withdrawals:**
  - `GET {{base_url}}/api/driver/earnings?page=1&limit=20`
  - `GET {{base_url}}/api/driver/bank-accounts`
  - `POST {{base_url}}/api/driver/bank-accounts` `{ "account_holder_name": "Rajesh Kumar", "account_number": "123456789012", "ifsc": "HDFC0001234", "bank_name": "HDFC Bank", "is_primary": true }`
  - `POST {{base_url}}/api/wallet/withdraw` `{ "amount": 500, "bank_account_id": "..." }` *(atomic balance check + `FOR UPDATE` row lock)*
  - `GET {{base_url}}/api/wallet/withdrawals?page=1&limit=20`
  - `GET {{base_url}}/api/bookings/{{booking_id}}/settlement`
- **Subscriptions:**
  - `GET {{base_url}}/api/subscriptions/plans?role=driver`
  - `GET {{base_url}}/api/subscriptions/current`
  - `POST {{base_url}}/api/subscriptions/purchase` `{ "plan_id": "...", "payment_method": "WALLET" }`
  - `GET {{base_url}}/api/subscriptions/history?page=1&limit=20`
- **KYC Summary, Resubmission & Vehicle Compliance Checks:**
  - `GET {{base_url}}/api/verification/summary`
  - `POST {{base_url}}/api/verification/resubmit` `{ "doc_type": "PAN", "document_number": "ABCDE1234F", "correction_notes": "Re-uploaded clear scan" }`
  - `POST {{base_url}}/api/verification/insurance` `{ "vehicle_number": "DL1CAB1234", "policy_number": "POL-2026-001" }`
  - `POST {{base_url}}/api/verification/fitness` `{ "vehicle_number": "DL1CAB1234", "certificate_number": "FIT-2026-001" }`
  - `POST {{base_url}}/api/verification/permit` `{ "vehicle_number": "DL1CAB1234", "permit_number": "PRM-2026-001" }`
