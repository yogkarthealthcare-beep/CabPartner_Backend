# Postman Token Generation Guide (New User & New Driver Only)

**Base URL:** `https://cabapi.yogteck.com`  
*(Local fallback: `http://localhost:5000`)*

> **Important (2-Step Token Rule):**  
> - **Step 2 (`verify-otp`)** me naye user/driver (`isNewUser: true` / `is_new_user: true`) ko jo token milta hai woh sirf **temporary Registration Token** hota hai (`30m` validity) — isse sirf **Step 3 (`/register`)** chalega.  
> - **Step 3 (`/register`)** complete karne ke baad response ke **`data.token`** me **Final Access Token** (`30d` validity) milta hai — isi token se aap **saari APIs** (PAN Verification, Bookings, Wallet, Profile, Chat, etc.) access kar sakte hain.  
> - Agar number **pehle se registered** hai, toh **Step 2 (`verify-otp`)** me hi `isNewUser: false` / `is_new_user: false` aata hai aur wahi `data.token` **Final Access Token** hota hai (Step 3 ki zaroorat nahi).

---

## Flow 1: New User (Travel Agent) — Token Generate Karne Ke Liye

### Step 1: Send OTP
- **Method & URL:** `POST https://cabapi.yogteck.com/api/v1/auth/send-otp`
- **Headers:**
  - `Content-Type: application/json`
- **Request Body:**
```json
{
  "countryCode": "+91",
  "phone": "9811000001"
}
```
- **Response (`200 OK`):**
```json
{
  "success": true,
  "message": "OTP sent successfully",
  "data": {
    "countryCode": "+91",
    "phone": "9811000001",
    "expiresInSeconds": 300
  }
}
```
> Real 6-digit OTP aapke mobile number par SMS se aayega (`mockOtp` production/live mode me nahi aata) — SMS wala OTP Step 2 me daalein.

---

### Step 2: Verify OTP (Yahan Registration Token Milega)
- **Method & URL:** `POST https://cabapi.yogteck.com/api/v1/auth/verify-otp`
- **Headers:**
  - `Content-Type: application/json`
- **Request Body:**
```json
{
  "countryCode": "+91",
  "phone": "9811000001",
  "otp": "123456"
}
```
- **Response (`200 OK` — New User):**
```json
{
  "success": true,
  "message": "OTP verified. Complete registration.",
  "data": {
    "isNewUser": true,
    "token": "<REGISTRATION_TOKEN>",
    "user": null
  }
}
```
> Is **`data.token`** ko copy karein aur Step 3 ke `Authorization: Bearer ...` header me daalein.

---

### Step 3: Complete New User Registration (Yahan Final Token Milega ✅)
- **Method & URL:** `POST https://cabapi.yogteck.com/api/v1/auth/register`
- **Headers:**
  - `Content-Type: application/json`
  - `Authorization: Bearer <REGISTRATION_TOKEN>`
- **Request Body:**
```json
{
  "role": "travelAgent",
  "name": "Rahul Sharma",
  "documents": []
}
```
- **Optional Postman `Tests` Script (Auto-save token into `{{auth_token}}`):**
```javascript
const res = pm.response.json();
if (res && res.success && res.data && res.data.token) {
  pm.environment.set("auth_token", res.data.token);
}
```
- **Response (`201 Created`):**
```json
{
  "success": true,
  "message": "Registration completed successfully",
  "data": {
    "token": "<FINAL_USER_ACCESS_TOKEN>",
    "user": {
      "id": "uuid",
      "countryCode": "+91",
      "phone": "9811000001",
      "name": "Rahul Sharma",
      "role": "travelAgent",
      "roleLabel": "Travel Agent",
      "verificationStatus": "pending"
    }
  }
}
```
> Ab is **`data.token`** se aap `/api/v1/auth/me`, `/api/bookings`, `/api/wallet`, `/api/verification/pan` etc. **saari APIs** call kar sakte hain.

---

## Flow 2: New Driver — Token Generate Karne Ke Liye

### Step 1: Send Driver OTP
- **Method & URL:** `POST https://cabapi.yogteck.com/api/driver/auth/send-otp`
- **Headers:**
  - `Content-Type: application/json`
- **Request Body:**
```json
{
  "country_code": "+91",
  "mobile_no": "9822000001"
}
```
- **Response (`200 OK`):**
```json
{
  "success": true,
  "message": "OTP sent successfully",
  "data": {
    "country_code": "+91",
    "mobile_no": "9822000001",
    "expires_in_seconds": 300
  }
}
```
> Real 6-digit OTP aapke mobile number par SMS se aayega (`mock_otp` production/live mode me nahi aata) — SMS wala OTP Step 2 me daalein.

---

### Step 2: Verify Driver OTP (Yahan Registration Token Milega)
- **Method & URL:** `POST https://cabapi.yogteck.com/api/driver/auth/verify-otp`
- **Headers:**
  - `Content-Type: application/json`
- **Request Body:**
```json
{
  "country_code": "+91",
  "mobile_no": "9822000001",
  "otp": "123456"
}
```
- **Response (`200 OK` — New Driver):**
```json
{
  "success": true,
  "message": "OTP verified. Complete driver registration.",
  "data": {
    "is_new_user": true,
    "token": "<DRIVER_REGISTRATION_TOKEN>",
    "driver": null
  }
}
```
> Is **`data.token`** ko copy karein aur Step 3 ke `Authorization: Bearer ...` header me daalein.

---

### Step 3: Complete New Driver Registration (Yahan Final Token Milega ✅)
- **Method & URL:** `POST https://cabapi.yogteck.com/api/driver/register`
- **Headers:**
  - `Content-Type: application/json`
  - `Authorization: Bearer <DRIVER_REGISTRATION_TOKEN>`
- **Request Body:**
```json
{
  "full_name": "Rajesh Kumar",
  "dob": "15-05-1992",
  "city": "New Delhi",
  "state": "Delhi",
  "address": "Sector 10, Dwarka, New Delhi",
  "pincode": "110075",
  "cab_partner_name": "SELF_OPERATED",
  "terms_accepted": true,
  "privacy_accepted": true
}
```
- **Optional Postman `Tests` Script (Auto-save token into `{{auth_token}}`):**
```javascript
const res = pm.response.json();
if (res && res.success && res.data && res.data.token) {
  pm.environment.set("auth_token", res.data.token);
}
```
- **Response (`201 Created`):**
```json
{
  "success": true,
  "message": "Driver registered successfully",
  "data": {
    "token": "<FINAL_DRIVER_ACCESS_TOKEN>",
    "driver": {
      "id": "uuid",
      "mobile_no": "9822000001",
      "full_name": "Rajesh Kumar",
      "account_status": "PENDING_REVIEW"
    }
  }
}
```
> Ab is **`data.token`** se aap `/api/driver/profile`, `/api/driver/onboarding-status`, `/api/verification/pan`, `/api/bookings`, `/api/wallet` etc. **saari APIs** call kar sakte hain.

---

## Token Test Karne Ke Liye (Postman Check)

Final token (`<FINAL_USER_ACCESS_TOKEN>` ya `<FINAL_DRIVER_ACCESS_TOKEN>`) milne ke baad kisi bhi API me header lagayein:
- **Header:** `Authorization: Bearer <FINAL_TOKEN>`

### Example 1 — Profile Check
- User: `GET https://cabapi.yogteck.com/api/v1/auth/me`
- Driver: `GET https://cabapi.yogteck.com/api/driver/profile`

### Example 2 — PAN Verification Check
- **Method & URL:** `POST https://cabapi.yogteck.com/api/verification/pan`
- **Headers:**
  - `Content-Type: application/json`
  - `Authorization: Bearer <FINAL_TOKEN>`
- **Body:**
```json
{
  "pan_number": "ABCDE1234F",
  "full_name": "Rajesh Kumar",
  "dob": "15-05-1992"
}
```
