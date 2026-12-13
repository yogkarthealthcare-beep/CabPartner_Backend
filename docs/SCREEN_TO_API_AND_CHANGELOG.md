# Cab Partner — Screen-wise API Mapping & Complete Changelog

**Backend Repository:** `D:\ClientsData\Cab Partner` (`https://github.com/yogkarthealthcare-beep/CabPartner_Backend.git`)  
**Flutter App Workspace:** `d:\ClientsData\CAB AAP\cab_partner`  
**Live Base URL:** `https://cabapi.yogteck.com`

---

## 1. Screen-wise API Mapping (All 30 Screens)

| # | Screen Class | Flutter File | Backend APIs Used (Method + Path) | Notes / Forms / Filters |
|---|---|---|---|---|
| 1 | `SplashScreen` | `lib/features/splash/splash_screen.dart` | `GET /api/v1/app/config`<br>`GET /api/v1/auth/me` | App branding/config + session restore |
| 2 | `OnboardingScreen` | `lib/features/onboarding/onboarding_screen.dart` | — *(Local SharedPreferences)* | 4 walkthrough slides (`PageView`) |
| 3 | `LoginScreen` | `lib/features/authentication/login_screen.dart` | `POST /api/v1/auth/send-otp`<br>`POST /api/v1/auth/verify-otp`<br>`POST /api/driver/auth/send-otp`<br>`POST /api/driver/auth/verify-otp` | Role toggle (Agent vs Driver), country code + phone + 6-digit OTP |
| 4 | `RoleSelectionScreen` | `lib/features/registration/role_selection_screen.dart` | — *(Navigates to `RegistrationScreen`)* | Role selection (`travelAgent` / `driver`) |
| 5 | `RegistrationScreen` | `lib/features/registration/registration_screen.dart` | `GET /api/master/states`<br>`GET /api/master/cities`<br>`GET /api/master/vehicle-categories`<br>`POST /api/v1/auth/register` *(Agent)*<br>`POST /api/driver/register` *(Driver)*<br>`POST /api/driver/vehicles` *(optional initial vehicle)*<br>`POST /api/driver/bank-accounts` *(optional initial bank)* | Added Driver required fields: `dob`, `address` (min 5), 6-digit `pincode`, `driver_type`, `terms_accepted`, `privacy_accepted`. Agent supports `agency_name` & `gst_number`. |
| 6 | `VerificationStatusScreen` | `lib/features/registration/registration_screen.dart` | `GET /api/v1/auth/me` | Shows `pending` / `approved` / `rejected` / `correctionRequired` |
| 7 | `MainShell` | `lib/features/dashboard/main_shell.dart` | `GET /api/v1/app/config`<br>`GET /api/notifications/unread-count` | 5-tab navigation shell + live unread notification badge |
| 8 | `AgentDashboardScreen` | `lib/features/agent/agent_dashboard_screen.dart` | `GET /api/agent/dashboard`<br>`GET /api/bookings/my-posted`<br>`GET /api/wallet` | Live counts (`total`, `open`, `confirmed`, `completed`), recent bookings, wallet balance |
| 9 | `DriverDashboardScreen` | `lib/features/driver/driver_dashboard_screen.dart` | `GET /api/driver/dashboard`<br>`GET /api/driver/onboarding-status`<br>`PUT /api/driver/availability`<br>`PUT /api/driver/location`<br>`GET /api/bookings`<br>`GET /api/wallet` | Live availability switch, GPS sync, onboarding progress, trip counts, wallet balance |
| 10 | `PostBookingScreen` | `lib/features/bookings/post_booking_screen.dart` | `GET /api/master/states`, `/cities`, `/vehicle-categories`, `/trip-types`, `/payment-terms`<br>`POST /api/bookings/estimate-pricing`<br>`POST /api/bookings/draft`<br>`PATCH /api/bookings/:id/stage`<br>`POST /api/bookings/:id/publish`<br>`POST /api/bookings` | 6-stage wizard (`trip_type`, `days_count`, pickup/drop state+city+address+date/time, vehicle, passengers+luggage+notes+AC+customer, fare+commission+`payment_terms`, review/publish) |
| 11 | `MarketplaceBookingsScreen` | `lib/features/bookings/marketplace_bookings_screen.dart` | `GET /api/bookings` *(filters: `search`, `vehicle_type`, `trip_type`, `ac_required`, `sort_by`, `sort_order`, `page`, `limit`)*<br>`GET /api/master/vehicle-categories`<br>`GET /api/bookings/saved`<br>`POST /api/bookings/:bookingId/save`<br>`DELETE /api/bookings/:bookingId/save` | Fixed `ONE_WAY`/`ROUND_TRIP` filter values, live sorting (`createdAt`, `bookingAmount`, `pickupCommission`, `pickupDate`), live pagination & bookmarks |
| 12 | `MyBookingsScreen` | `lib/features/bookings/my_bookings_screen.dart` | `GET /api/bookings/my-posted` *(filters: `status` (`ALL`, `OPEN`, `CONFIRMED`, `COMPLETED`, `CANCELLED`), `search`, `page`, `limit`)* | Status filter chips, live search, Load More pagination |
| 13 | `BookingDetailsScreen` | `lib/features/bookings/booking_details_screen.dart` | `GET /api/bookings/:id`<br>`POST /api/bookings/:bookingId/accept`<br>`GET /api/bookings/:bookingId/applications`<br>`POST /api/bookings/:bookingId/assign-driver`<br>`POST /api/bookings/:bookingId/confirm-assignment`<br>`POST /api/bookings/:bookingId/arrived`<br>`POST /api/bookings/:bookingId/start`<br>`POST /api/bookings/:bookingId/complete`<br>`POST /api/bookings/:bookingId/cancel`<br>`GET /api/bookings/:bookingId/timeline`<br>`GET /api/bookings/:bookingId/settlement`<br>`POST /api/bookings/:bookingId/payment-link`<br>`POST /api/bookings/:bookingId/rate`<br>`POST/DELETE /api/bookings/:bookingId/save`<br>`GET /api/master/cancellation-reasons` | Full live Driver & Agent lifecycle actions, OTP trip start, charges settlement, rating, bookmark, payment link |
| 14 | `MyTripsScreen` | `lib/features/trips/my_trips_screen.dart` | `GET /api/driver/trips` *(filters: `status` (`ALL`, `UPCOMING`, `ACTIVE`, `COMPLETED`, `CANCELLED`), `search`, `page`, `limit`)* | Live driver trips list with status chips & search |
| 15 | `MyVehiclesScreen` | `lib/features/vehicles/my_vehicles_screen.dart` | `GET /api/driver/vehicles` *(filter: `is_available`)*<br>`POST /api/driver/vehicles`<br>`PUT /api/driver/vehicles/:vehicleId`<br>`DELETE /api/driver/vehicles/:vehicleId`<br>`PATCH /api/driver/vehicles/:vehicleId/availability`<br>`POST /api/driver/vehicles/:vehicleId/documents`<br>`GET /api/master/vehicle-categories` | Live vehicle CRUD, availability toggle, filter chips |
| 16 | `WalletScreen` | `lib/features/wallet/wallet_screen.dart` | `GET /api/wallet`<br>`GET /api/wallet/transactions` *(filter: `type` = `ALL`/`CREDIT`/`DEBIT`)*<br>`GET /api/wallet/transactions/:transactionId`<br>`POST /api/payments/create-order` + `POST /api/payments/verify` *(Top-up)*<br>`POST /api/wallet/withdraw`<br>`GET /api/wallet/withdrawals`<br>`GET /api/driver/bank-accounts`<br>`GET /api/driver/earnings` | Live balance, Add Money, Withdraw to Bank, transaction receipt dialog |
| 17 | `PaymentScreen` | `lib/features/payments/payment_screen.dart` | `POST /api/payments/create-order`<br>`POST /api/payments/verify`<br>`GET /api/payments/:paymentId`<br>`GET /api/payments/links/:linkId`<br>`POST /api/payments/links/:linkId/pay` | Supports both generic order checkout (`WALLET_TOPUP`, `SUBSCRIPTION`, `BOOKING_PAYMENT`) and Booking Payment Link (`linkId`) flow |
| 18 | `SubscriptionScreen` | `lib/features/subscriptions/subscription_screen.dart` | `GET /api/subscriptions/plans`<br>`GET /api/subscriptions/current`<br>`POST /api/subscriptions/purchase`<br>`GET /api/subscriptions/history`<br>`POST /api/payments/create-order` + `POST /api/payments/verify` | Live active plan card, plan list, Wallet & Online purchase |
| 19 | `ChatListScreen` | `lib/features/chat/chat_list_screen.dart` | `GET /api/chat/conversations`<br>`PATCH /api/chat/conversations/:conversationId/read` | Live booking conversation list with unread counts |
| 20 | `ChatConversationScreen` | `lib/features/chat/chat_conversation_screen.dart` | `GET /api/bookings/:bookingId/chat/options`<br>`GET /api/bookings/:bookingId/chat/messages`<br>`POST /api/bookings/:bookingId/chat/messages`<br>`GET/POST /api/bookings/:bookingId/negotiations`<br>`GET/POST /api/bookings/:bookingId/agreement`<br>`POST /api/bookings/:bookingId/agreement/accept` | Live messages, quick replies, Negotiate Terms dialog, Mutual Agreement dialog |
| 21 | `NotificationsScreen` | `lib/features/notifications/notifications_screen.dart` | `GET /api/notifications` *(filter: `is_read`)*<br>`PATCH /api/notifications/:notificationId/read`<br>`PATCH /api/notifications/read-all` | Live notifications list, All/Unread filter, Mark All Read |
| 22 | `ProfileScreen` | `lib/features/profile/profile_screen.dart` | `GET/PUT /api/driver/profile`, `PUT /api/driver/profile/photo`, `DELETE /api/driver/account`, `POST /api/driver/change-mobile`<br>`GET/PUT /api/agent/profile`, `PUT /api/agent/profile/photo`, `DELETE /api/agent/account`, `POST /api/agent/change-mobile`<br>`GET /health/ready` | Edit profile, photo upload, GPS check, backend health check, account delete, logout |
| 23 | `DriverKycScreen` | `lib/features/verification/driver_kyc_screen.dart` | `GET /api/driver/onboarding-status`<br>`GET /api/driver/profile`<br>`POST /api/driver/bank-accounts`<br>`POST /api/verification/insurance`, `/fitness`, `/permit`<br>`GET /api/verification/summary` | Onboarding checklist + bank details + vehicle compliance docs |
| 24 | `DriverSmsScreen` | `lib/features/verification/driver_sms_screen.dart` | `POST /api/otp/send`<br>`POST /api/otp/verify` | Driver mobile OTP verification |
| 25 | `VerificationFormScreen` | `lib/features/verification/verification_form_screen.dart` | `POST /api/verification/pan`<br>`POST /api/verification/aadhaar/init`<br>`POST /api/verification/dl`<br>`POST /api/verification/vehicle-rc`<br>`POST /api/verification/pollution`<br>`POST /api/verification/resubmit` | 5 document verification forms (PAN, Aadhaar, DL, RC, PUC) |
| 26 | `AadhaarOtpScreen` | `lib/features/verification/verification_form_screen.dart` | `POST /api/verification/aadhaar/verify` | 6-digit Aadhaar OTP verification |
| 27 | `VerificationHistoryScreen` | `lib/features/verification/verification_history_screen.dart` | `GET /api/verification/history` *(filters: `verification_type`, `status`, `page`, `limit`)* | Verification history list |
| 28 | `_VerificationDetailScreen` | `lib/features/verification/verification_history_screen.dart` | `GET /api/verification/:id` | Single verification record details |
| 29 | `DeveloperAccountSelectionScreen` | `lib/features/developer_ui/developer_account_selection_screen.dart` | — *(UI Inspection Mode only)* | Internal developer role selector |
| 30 | `DeveloperNavigationScreen` | `lib/features/developer_ui/developer_navigation_screen.dart` | — *(UI Inspection Mode only)* | Internal 30-route UI tester |

---

## 2. New Backend APIs Created (`D:\ClientsData\Cab Partner`)

All routes below are mounted under both `/api/*` and `/api/v1/*`:

### A. Negotiations & Mutual Agreements
- `GET /api/bookings/:bookingId/negotiations` — Booking ke sabhi price/commission negotiation offers list karta hai.
- `POST /api/bookings/:bookingId/negotiations` — Revised fare (`revised_amount`), revised commission (`revised_commission`), aur `notes` submit karta hai + counterparty ko notification bhejta hai.
- `GET /api/bookings/:bookingId/agreement` — Booking aur driver ke beech current agreement state fetch karta hai.
- `POST /api/bookings/:bookingId/agreement` & `POST /api/bookings/:bookingId/agreement/accept` — Agreement create/accept karta hai; jab Agent aur Driver dono accept kar lete hain (`mutually_agreed: true`), booking ki `bookingAmount`, `pickupCommission`, aur `assignedDriverId` update ho jaati hai.

### B. Booking Payment Links
- `POST /api/bookings/:bookingId/payment-link` *(Agent/Admin)* — Specific driver ke liye booking payment link (`link_id`) generate karta hai aur notification bhejta hai.
- `GET /api/payments/links/:linkId` — Payment link ki details aur payable amount fetch karta hai.
- `POST /api/payments/links/:linkId/pay` — `WALLET` ya `GATEWAY` se link pay karta hai, payment status `paid` mark karta hai, aur booking ko `CONFIRMED` + `paymentStatus: PAID` update karta hai.

### C. Saved / Bookmarked Bookings
- `GET /api/bookings/saved` *(Driver/Admin)* — Driver ki saved/bookmarked bookings list karta hai.
- `POST /api/bookings/:bookingId/save` — Booking ko bookmark karta hai.
- `DELETE /api/bookings/:bookingId/save` — Bookmark remove karta hai.

### D. Post-Trip Ratings & Reviews
- `POST /api/bookings/:bookingId/rate` — Completed booking ke baad partner ko `1..5` stars aur `comment` deta hai; `users.averageRating` aur `users.ratingCount` automatically recalculate hote hain.
- `GET /api/ratings/my` — Logged-in user ko mili sabhi ratings list karta hai.
- `GET /api/ratings/user/:userId` — Kisi bhi partner ki public ratings list karta hai.

### E. Driver Change Mobile & Private Document Stream
- `POST /api/driver/change-mobile` — OTP verify hone ke baad driver ka mobile number update karta hai.
- `GET /api/verification/documents/file?path=...` — Authenticated owner ya admin ke liye private `/uploads/documents` / `/uploads/vehicle-docs` files safely stream karta hai.

### F. Admin Management APIs
- `GET /api/admin/drivers` — Drivers list & filter (`account_status`, `verification_status`, `search`).
- `PATCH /api/admin/drivers/:driverId/status` — Driver ko `APPROVED`, `REJECTED`, `SUSPENDED`, `PENDING_REVIEW`, ya `INACTIVE` mark karta hai aur driver ko notification bhejta hai.
- `GET /api/admin/withdrawals` — Payout/withdrawal requests list karta hai.
- `PATCH /api/admin/withdrawals/:payoutId` — Withdrawal ko `approved`, `rejected`, ya `processed` mark karta hai (`rejected` hone par wallet balance automatically refund hota hai).

---

## 3. Summary of Changes Made

### Backend Changes (`D:\ClientsData\Cab Partner`)
1. **New Files Created:**
   - `src/validators/marketplaceExtras.validator.js`
   - `src/services/marketplaceExtras.service.js`
   - `src/controllers/marketplaceExtras.controller.js`
   - `src/routes/app/rating.routes.js`
   - `src/controllers/admin.controller.js`
   - `src/routes/admin/admin.routes.js`
   - `prisma/migrations/0014_cleanup_dummy_records/migration.sql` *(one-time dummy/test user & transactional records cleanup; preserves `app_settings`, `app_icons`, `vehicle_categories`, `quick_message_templates`, `subscription_plans`, `admin_users`)*
2. **Existing Files Updated:**
   - `app.js` & `src/routes/index.js`: Mounted `/ratings` and `/admin` routes.
   - `src/routes/app/booking.routes.js`: Added `/saved`, `/save`, `/negotiations`, `/agreement`, `/rate`, `/payment-link`.
   - `src/routes/app/payment.routes.js`: Added `/links/:linkId` and `/links/:linkId/pay`.
   - `src/routes/app/driver.routes.js` & `src/controllers/driver.controller.js`: Added `POST /change-mobile`.
   - `src/routes/app/verification.routes.js` & `src/controllers/verification.controller.js`: Added `GET /documents/file`.
   - `src/validators/auth.validator.js`: Added camelCase/snake_case normalization for registration payloads (`agencyName`/`agency_name`, `gstNumber`/`gst_number`, etc.).
   - `src/validators/booking.validator.js` & `src/services/booking.service.js`: Added `AIRPORT_TRANSFER`, `ONEWAY`/`ROUNDTRIP` aliases, `sort_by=pickupCommission`, `notes`/`special_requirements`, and vehicle category aliases.

### Flutter App Changes (`d:\ClientsData\CAB AAP\cab_partner`)
1. **API & Repositories:**
   - Updated `lib/core/network/api_client.dart` with `postMultipart` and all missing backend endpoint wrappers.
   - Created `master_repository.dart`, `agent_repository.dart`, `subscription_repository.dart`, `notification_repository.dart`.
   - Updated `auth_repository.dart`, `booking_repository.dart`, `driver_repository.dart`, `wallet_repository.dart`, `chat_repository.dart`, `verification_repository.dart`.
2. **Screens Wired & Fixed:**
   - Fixed `RegistrationScreen` (driver `dob`, `address`, `pincode`, `driver_type`, live states/cities/categories, terms checkbox, optional vehicle & bank creation).
   - Fixed `PostBookingScreen` (live master dropdowns, missing `payment_terms` payload, `days_count`, `notes`, optional customer details).
   - Fixed `MarketplaceBookingsScreen` (`ONE_WAY`/`ROUND_TRIP` filter bug, live vehicle category chips, live sorting, bookmarks).
   - Wired `MyBookingsScreen`, `BookingDetailsScreen`, `MyTripsScreen`, `MyVehiclesScreen`, `WalletScreen`, `PaymentScreen`, `SubscriptionScreen`, `ChatListScreen`, `ChatConversationScreen`, `NotificationsScreen`, `MainShell`, `AgentDashboardScreen`, `DriverDashboardScreen`, `ProfileScreen`, `DriverKycScreen`.
