# Full-Stack Email-Only Login & Backup 6-Digit OTP System

## File Structure

```text
server/
  emailAuthEngine.ts      # scrypt password hashing, HMAC-SHA256 sessions, 2-min 6-digit OTP, rate limiter, Express router
server.ts                 # Mounts /api/auth/* routes and enables trust proxy for accurate rate-limit IPs
src/
  services/authClient.ts  # Browser API client (HttpOnly cookie + in-memory Bearer token)
  components/
    EmailAuthModal.tsx    # Clean email+password login form, Remember Me checkbox, on-demand 6-digit OTP flow
  App.tsx                 # Restores session on load, displays active identity/Remember Me state, handles sign-out
tests/
  email-auth.test.ts      # Unit tests for scrypt hashing, Remember Me TTL, 2-min OTP expiry, and rate limits
.env.example              # Environment variable placeholders (RESEND_API_KEY, EMAIL_WEBHOOK_URL, EMAIL_FROM)
```

## Security & Authentication Behavior

1. **Email-Only Identity**: Emails are trimmed, lowercased, and validated before lookup or account creation.
2. **Password Hashing**: Passwords (8–128 characters) are hashed with Node's `crypto.scryptSync` (`N=16384, r=8, p=1`, random 16-byte salt) and verified using `crypto.timingSafeEqual`.
3. **Remember Me Sessions**:
   - Unchecked: signed HMAC-SHA256 session cookie (`HttpOnly; Secure; SameSite=None; Partitioned`) valid for **2 hours** (session cookie).
   - Checked: persistent signed session cookie with `Max-Age=2592000` (**30 days**).
   - Signed tokens are never stored in `localStorage` or `sessionStorage`.
4. **Backup 6-Digit OTP (Shown Only When Needed)**:
   - Generated with `crypto.randomInt(100000, 1000000)` and stored only as a salted HMAC-SHA256 digest.
   - Strictly expires after **2 minutes (120 seconds)** and is invalidated immediately upon verification or after 5 failed attempts.
5. **Rate Limiting**:
   - **Password login**: max 5 failed attempts per 15 minutes per `(IP, email)` (`429` + `Retry-After` + backup OTP prompt).
   - **OTP request**: max 3 requests per 10 minutes per `(IP, email)` plus a 30-second resend cooldown.
   - **OTP verify**: max 5 failed attempts per 15 minutes per `(IP, email)`.

## Setup Instructions

1. Configure server environment secrets (optional for local preview, required for live email delivery in production):
   - `RESEND_API_KEY` (send OTP emails via Resend) **or** `EMAIL_WEBHOOK_URL` (HTTPS webhook receiving `{ to, from, subject, otp, expiresInSeconds }`)
   - `EMAIL_FROM` (sender address, e.g., `Auth <no-reply@yourdomain.com>`)
   - `AUTH_SESSION_SECRET` (optional custom HMAC signing key; defaults to an in-memory random 32-byte secret)
2. Start the server (`npm run dev` on port `3000`).
3. Click **Sign In** in the header to register or log in with email + password, toggle **Remember me**, or switch to **Use backup 6-digit OTP** when needed.
4. Run the auth test suite:
   ```bash
   npx tsx tests/email-auth.test.ts
   ```
