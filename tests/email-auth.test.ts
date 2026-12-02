import assert from 'node:assert/strict';
import {
  createEmailAuthEngine,
  generateSixDigitOtp,
  hashPassword,
  OTP_TTL_MS,
  REMEMBER_ME_TTL_SEC,
  STANDARD_SESSION_TTL_SEC,
  verifyPassword,
} from '../server/emailAuthEngine';

async function runTests() {
  let currentNow = 1_750_000_000_000;
  let lastDeliveredOtp = '';

  // 1. Password hashing & timing-safe verification
  const hash1 = hashPassword('StrongPass!23');
  const hash2 = hashPassword('StrongPass!23');
  assert.notEqual(hash1, hash2, 'Hashes must use unique random per-user salts');
  assert.ok(hash1.startsWith('scrypt$16384$8$1$'), 'Must use scrypt format');
  assert.equal(verifyPassword('StrongPass!23', hash1), true);
  assert.equal(verifyPassword('WrongPass!23', hash1), false);

  // 2. 6-digit OTP format
  for (let i = 0; i < 20; i++) {
    const code = generateSixDigitOtp();
    assert.match(code, /^\d{6}$/);
  }

  const engine = createEmailAuthEngine({
    sessionSecret: 'test-session-secret-only',
    storeFilePath: null,
    now: () => currentNow,
    sendOtpFn: async ({ otp }) => {
      lastDeliveredOtp = otp;
      return { deliveredVia: 'resend' };
    },
  });

  // 3. Register + Remember Me TTL verification
  const regRes = await engine.registerAccount({
    email: 'Alice@Example.COM ',
    password: 'MySecurePassword1!',
    rememberMe: true,
    ip: '203.0.113.10',
  });
  assert.equal(regRes.status, 201);
  assert.equal(regRes.body.user?.email, 'alice@example.com');
  assert.equal(regRes.body.rememberMe, true);
  const claimsRemember = engine.verifySessionToken(regRes.sessionToken);
  assert.ok(claimsRemember);
  assert.equal(claimsRemember.exp - claimsRemember.iat, REMEMBER_ME_TTL_SEC);

  // Standard (rememberMe: false) login -> 2-hour TTL
  const loginRes = await engine.loginWithPassword({
    email: 'alice@example.com',
    password: 'MySecurePassword1!',
    rememberMe: false,
    ip: '203.0.113.10',
  });
  assert.equal(loginRes.status, 200);
  const claimsStandard = engine.verifySessionToken(loginRes.sessionToken);
  assert.ok(claimsStandard);
  assert.equal(claimsStandard.exp - claimsStandard.iat, STANDARD_SESSION_TTL_SEC);

  // Token revocation
  engine.revokeToken(loginRes.sessionToken);
  assert.equal(engine.verifySessionToken(loginRes.sessionToken), null);

  // 4. Backup 6-digit OTP -> 2-minute expiry check
  const otpReq1 = await engine.requestBackupOtp({
    email: 'alice@example.com',
    ip: '203.0.113.10',
  });
  assert.equal(otpReq1.status, 200);
  assert.match(lastDeliveredOtp, /^\d{6}$/);

  // Advance clock beyond 2 minutes -> OTP must reject as expired
  currentNow += OTP_TTL_MS + 1000;
  const expiredVerify = await engine.verifyBackupOtp({
    email: 'alice@example.com',
    otp: lastDeliveredOtp,
    rememberMe: true,
    ip: '203.0.113.10',
  });
  assert.equal(expiredVerify.status, 401);

  // Request fresh OTP and verify 30s resend cooldown while active
  const otpReq2 = await engine.requestBackupOtp({
    email: 'alice@example.com',
    ip: '203.0.113.10',
  });
  assert.equal(otpReq2.status, 200);
  const freshOtp = lastDeliveredOtp;

  const cooldownHit = await engine.requestBackupOtp({
    email: 'alice@example.com',
    ip: '203.0.113.10',
  });
  assert.equal(cooldownHit.status, 429);

  // Verify within 2 minutes
  currentNow += 45_000;
  const validVerify = await engine.verifyBackupOtp({
    email: 'alice@example.com',
    otp: freshOtp,
    rememberMe: true,
    ip: '203.0.113.10',
  });
  assert.equal(validVerify.status, 200);
  assert.equal(validVerify.body.authenticated, true);
  assert.equal(validVerify.body.rememberMe, true);

  // Single-use check: reusing same OTP must fail
  const reuseVerify = await engine.verifyBackupOtp({
    email: 'alice@example.com',
    otp: freshOtp,
    ip: '203.0.113.10',
  });
  assert.equal(reuseVerify.status, 401);

  // 5. OTP request 3-per-10min window cap (otpReq1 + otpReq2 = 2 so far)
  const otpReq3 = await engine.requestBackupOtp({
    email: 'alice@example.com',
    ip: '203.0.113.10',
  });
  assert.equal(otpReq3.status, 200);

  currentNow += 35_000;
  const otpReq4RateLimited = await engine.requestBackupOtp({
    email: 'alice@example.com',
    ip: '203.0.113.10',
  });
  assert.equal(otpReq4RateLimited.status, 429);

  // 6. Login brute-force rate limiting (5 failures -> 429 + suggestBackupOtp)
  for (let i = 0; i < 5; i++) {
    const fail = await engine.loginWithPassword({
      email: 'alice@example.com',
      password: 'WrongPassword!',
      ip: '203.0.113.99',
    });
    assert.equal(fail.status, 401);
  }
  const lockedOut = await engine.loginWithPassword({
    email: 'alice@example.com',
    password: 'MySecurePassword1!',
    ip: '203.0.113.99',
  });
  assert.equal(lockedOut.status, 429);
  assert.equal((lockedOut.body as { suggestBackupOtp?: boolean }).suggestBackupOtp, true);

  console.log('All email-only auth & rate-limited OTP tests passed.');
}

runTests().catch((err) => {
  console.error('Auth test suite failed:', err);
  process.exit(1);
});
