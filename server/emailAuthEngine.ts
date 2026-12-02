import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import express from 'express';
import type { Request, Response, Router } from 'express';

export const OTP_TTL_MS = 2 * 60 * 1000; // 2 minutes
export const OTP_RESEND_COOLDOWN_MS = 30 * 1000; // 30 seconds
export const OTP_MAX_VERIFY_ATTEMPTS = 5;

export const LOGIN_MAX_FAILURES = 5;
export const LOGIN_WINDOW_MS = 15 * 60 * 1000; // 15 minutes
export const OTP_REQUEST_MAX_PER_WINDOW = 3;
export const OTP_REQUEST_WINDOW_MS = 10 * 60 * 1000; // 10 minutes
export const OTP_VERIFY_MAX_FAILURES = 5;
export const OTP_VERIFY_WINDOW_MS = 15 * 60 * 1000; // 15 minutes
export const REGISTER_MAX_PER_WINDOW = 10;
export const REGISTER_WINDOW_MS = 15 * 60 * 1000; // 15 minutes

export const STANDARD_SESSION_TTL_SEC = 2 * 60 * 60; // 2 hours
export const REMEMBER_ME_TTL_SEC = 30 * 24 * 60 * 60; // 30 days
export const SESSION_COOKIE_NAME = 'fw_email_session';

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const OTP_SIX_DIGIT_REGEX = /^\d{6}$/;

export interface EmailAuthUserRecord {
  id: string;
  email: string;
  passwordHash: string;
  createdAt: string;
  updatedAt: string;
}

export interface PublicEmailUser {
  id: string;
  email: string;
  createdAt: string;
}

export interface SessionClaims {
  jti: string;
  sub: string;
  email: string;
  rememberMe: boolean;
  iat: number;
  exp: number;
}

interface OtpChallengeRecord {
  email: string;
  salt: string;
  otpHash: string;
  expiresAt: number;
  createdAt: number;
  attemptsUsed: number;
}

interface RateBucket {
  count: number;
  resetAt: number;
}

export interface EmailAuthEngineOptions {
  sessionSecret?: string;
  storeFilePath?: string | null;
  now?: () => number;
  sendOtpFn?: (payload: { email: string; otp: string; expiresInSeconds: number }) => Promise<OtpDeliveryOutcome>;
}

export interface OtpDeliveryOutcome {
  deliveredVia: 'resend' | 'webhook' | 'sandbox';
  sandboxPreviewOtp?: string;
}

export function normalizeEmail(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const normalized = raw.trim().toLowerCase();
  if (!normalized || normalized.length > 254 || !EMAIL_REGEX.test(normalized)) {
    return null;
  }
  return normalized;
}

export function validatePasswordStrength(
  raw: unknown
): { ok: true; value: string } | { ok: false; error: string } {
  if (typeof raw !== 'string') {
    return { ok: false, error: 'Password is required.' };
  }
  if (raw.length < 8) {
    return { ok: false, error: 'Password must be at least 8 characters long.' };
  }
  if (raw.length > 128) {
    return { ok: false, error: 'Password must not exceed 128 characters.' };
  }
  return { ok: true, value: raw };
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const N = 16384;
  const r = 8;
  const p = 1;
  const derived = crypto.scryptSync(password, salt, 64, { N, r, p }).toString('hex');
  return `scrypt$${N}$${r}$${p}$${salt}$${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  if (typeof password !== 'string' || typeof storedHash !== 'string') return false;
  const parts = storedHash.split('$');
  if (parts.length !== 6 || parts[0] !== 'scrypt') return false;

  const N = Number(parts[1]);
  const r = Number(parts[2]);
  const p = Number(parts[3]);
  const salt = parts[4];
  const expectedHex = parts[5];

  if (!Number.isInteger(N) || !Number.isInteger(r) || !Number.isInteger(p) || !salt || !expectedHex) {
    return false;
  }

  try {
    const expectedBuf = Buffer.from(expectedHex, 'hex');
    const derivedBuf = crypto.scryptSync(password, salt, expectedBuf.length, { N, r, p });
    if (derivedBuf.length !== expectedBuf.length) return false;
    return crypto.timingSafeEqual(derivedBuf, expectedBuf);
  } catch {
    return false;
  }
}

export function generateSixDigitOtp(): string {
  return crypto.randomInt(100000, 1000000).toString();
}

function hashOtp(secret: string, email: string, salt: string, otp: string): string {
  return crypto.createHmac('sha256', secret).update(`${email}:${salt}:${otp}`).digest('hex');
}

function verifyOtpDigest(
  secret: string,
  email: string,
  salt: string,
  otpInput: string,
  expectedHex: string
): boolean {
  try {
    const actualHex = hashOtp(secret, email, salt, otpInput);
    const actualBuf = Buffer.from(actualHex, 'hex');
    const expectedBuf = Buffer.from(expectedHex, 'hex');
    if (actualBuf.length !== expectedBuf.length) return false;
    return crypto.timingSafeEqual(actualBuf, expectedBuf);
  } catch {
    return false;
  }
}

function toBase64Url(input: Buffer | string): string {
  return Buffer.from(input)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

function fromBase64Url(input: string): Buffer {
  const padded = input.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((input.length + 3) % 4);
  return Buffer.from(padded, 'base64');
}

function getClientIp(req: Request): string {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.trim()) {
    return forwarded.split(',')[0].trim();
  }
  return req.ip || req.socket.remoteAddress || 'unknown';
}

function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    try {
      out[key] = decodeURIComponent(val);
    } catch {
      out[key] = val;
    }
  }
  return out;
}

function isSafeWebhookUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '::1' ||
      host === '169.254.169.254' ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(host)
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

function isSameOriginOrXhr(req: Request): boolean {
  if (req.headers['x-requested-with'] === 'XMLHttpRequest') return true;
  const authHeader = req.headers.authorization;
  if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) return true;
  const origin = req.headers.origin;
  const host = (req.headers['x-forwarded-host'] || req.headers.host || '').toString().toLowerCase();
  if (typeof origin === 'string' && host) {
    try {
      return new URL(origin).host.toLowerCase() === host;
    } catch {
      return false;
    }
  }
  return false;
}

function emitSessionCookie(res: Response, token: string, rememberMe: boolean): void {
  const attrs = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    'Secure',
    'SameSite=None',
    'Partitioned',
  ];
  if (rememberMe) {
    attrs.push(`Max-Age=${REMEMBER_ME_TTL_SEC}`);
  }
  res.setHeader('Set-Cookie', attrs.join('; '));
}

function clearSessionCookie(res: Response): void {
  const attrs = [
    `${SESSION_COOKIE_NAME}=`,
    'Path=/',
    'Max-Age=0',
    'HttpOnly',
    'Secure',
    'SameSite=None',
    'Partitioned',
  ];
  res.setHeader('Set-Cookie', attrs.join('; '));
}

async function defaultDeliverOtp(payload: {
  email: string;
  otp: string;
  expiresInSeconds: number;
}): Promise<OtpDeliveryOutcome> {
  const resendKey = process.env.RESEND_API_KEY?.trim();
  const webhookUrl = process.env.EMAIL_WEBHOOK_URL?.trim();
  const fromEmail = process.env.EMAIL_FROM?.trim() || 'ForgeWorks Auth <onboarding@resend.dev>';

  if (resendKey) {
    const resp = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${resendKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: fromEmail,
        to: [payload.email],
        subject: `Your 6-digit login verification code: ${payload.otp}`,
        text: `Use this backup verification code to sign in: ${payload.otp}. It expires in ${Math.round(
          payload.expiresInSeconds / 60
        )} minutes. If you did not request this, you can safely ignore this email.`,
      }),
    });
    if (!resp.ok) {
      throw new Error(`Email delivery failed (HTTP ${resp.status}).`);
    }
    return { deliveredVia: 'resend' };
  }

  if (webhookUrl) {
    if (!isSafeWebhookUrl(webhookUrl)) {
      throw new Error('EMAIL_WEBHOOK_URL must use a public https:// endpoint.');
    }
    const resp = await fetch(webhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        to: payload.email,
        from: fromEmail,
        subject: 'Your 6-digit login verification code',
        otp: payload.otp,
        expiresInSeconds: payload.expiresInSeconds,
      }),
    });
    if (!resp.ok) {
      throw new Error(`Email webhook delivery failed (HTTP ${resp.status}).`);
    }
    return { deliveredVia: 'webhook' };
  }

  if (process.env.NODE_ENV === 'production') {
    throw new Error(
      'No email transport configured in production. Set RESEND_API_KEY or EMAIL_WEBHOOK_URL in environment secrets.'
    );
  }

  console.info(
    `[EmailAuth Sandbox] 6-digit backup OTP for ${payload.email}: ${payload.otp} (expires in ${payload.expiresInSeconds}s)`
  );
  return {
    deliveredVia: 'sandbox',
    sandboxPreviewOtp: payload.otp,
  };
}

export function createEmailAuthEngine(options: EmailAuthEngineOptions = {}) {
  const sessionSecret =
    options.sessionSecret ||
    process.env.AUTH_SESSION_SECRET ||
    crypto.randomBytes(32).toString('hex');
  const nowFn = options.now || (() => Date.now());
  const deliverOtp = options.sendOtpFn || defaultDeliverOtp;
  const storeFilePath =
    options.storeFilePath === undefined
      ? path.resolve(process.cwd(), 'server', '.data', 'email-auth-users.json')
      : options.storeFilePath;

  const usersByEmail = new Map<string, EmailAuthUserRecord>();
  const otpByEmail = new Map<string, OtpChallengeRecord>();
  const loginFailureBuckets = new Map<string, RateBucket>();
  const otpRequestBuckets = new Map<string, RateBucket>();
  const otpVerifyFailureBuckets = new Map<string, RateBucket>();
  const registerBuckets = new Map<string, RateBucket>();
  const revokedTokens = new Map<string, number>();

  if (storeFilePath) {
    try {
      if (fs.existsSync(storeFilePath)) {
        const raw = fs.readFileSync(storeFilePath, 'utf8');
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          for (const item of parsed) {
            if (
              item &&
              typeof item.id === 'string' &&
              typeof item.email === 'string' &&
              typeof item.passwordHash === 'string'
            ) {
              usersByEmail.set(item.email, item as EmailAuthUserRecord);
            }
          }
        }
      }
    } catch {
      // Start clean if persisted store is unreadable
    }
  }

  function persistUsers(): void {
    if (!storeFilePath) return;
    try {
      fs.mkdirSync(path.dirname(storeFilePath), { recursive: true, mode: 0o700 });
      const tmpPath = `${storeFilePath}.tmp`;
      fs.writeFileSync(tmpPath, JSON.stringify(Array.from(usersByEmail.values()), null, 2), {
        mode: 0o600,
      });
      fs.renameSync(tmpPath, storeFilePath);
    } catch {
      // Non-fatal persistence fallback in read-only environments
    }
  }

  function sweepExpiredState(): void {
    const now = nowFn();
    for (const [k, rec] of otpByEmail.entries()) {
      if (rec.expiresAt <= now) otpByEmail.delete(k);
    }
    for (const map of [
      loginFailureBuckets,
      otpRequestBuckets,
      otpVerifyFailureBuckets,
      registerBuckets,
    ]) {
      for (const [k, b] of map.entries()) {
        if (b.resetAt <= now) map.delete(k);
      }
    }
    for (const [jti, expMs] of revokedTokens.entries()) {
      if (expMs <= now) revokedTokens.delete(jti);
    }
  }

  function isRateLimited(
    buckets: Map<string, RateBucket>,
    key: string,
    limit: number
  ): { limited: boolean; remaining: number; retryAfterSeconds: number } {
    const now = nowFn();
    const bucket = buckets.get(key);
    if (!bucket || bucket.resetAt <= now) {
      buckets.delete(key);
      return { limited: false, remaining: limit, retryAfterSeconds: 0 };
    }
    if (bucket.count >= limit) {
      return {
        limited: true,
        remaining: 0,
        retryAfterSeconds: Math.max(1, Math.ceil((bucket.resetAt - now) / 1000)),
      };
    }
    return {
      limited: false,
      remaining: Math.max(0, limit - bucket.count),
      retryAfterSeconds: 0,
    };
  }

  function incrementBucket(
    buckets: Map<string, RateBucket>,
    key: string,
    windowMs: number
  ): RateBucket {
    const now = nowFn();
    const existing = buckets.get(key);
    if (!existing || existing.resetAt <= now) {
      const fresh: RateBucket = { count: 1, resetAt: now + windowMs };
      buckets.set(key, fresh);
      return fresh;
    }
    existing.count += 1;
    return existing;
  }

  function signSessionToken(user: EmailAuthUserRecord, rememberMe: boolean): {
    token: string;
    claims: SessionClaims;
  } {
    const iat = Math.floor(nowFn() / 1000);
    const ttl = rememberMe ? REMEMBER_ME_TTL_SEC : STANDARD_SESSION_TTL_SEC;
    const claims: SessionClaims = {
      jti: crypto.randomBytes(16).toString('hex'),
      sub: user.id,
      email: user.email,
      rememberMe,
      iat,
      exp: iat + ttl,
    };
    const encodedPayload = toBase64Url(JSON.stringify(claims));
    const sig = toBase64Url(
      crypto.createHmac('sha256', sessionSecret).update(encodedPayload).digest()
    );
    return { token: `${encodedPayload}.${sig}`, claims };
  }

  function verifySessionToken(token: string | undefined): SessionClaims | null {
    if (!token || typeof token !== 'string') return null;
    const parts = token.split('.');
    if (parts.length !== 2) return null;
    const [encodedPayload, encodedSig] = parts;
    if (!encodedPayload || !encodedSig) return null;

    try {
      const expectedSig = crypto.createHmac('sha256', sessionSecret).update(encodedPayload).digest();
      const providedSig = fromBase64Url(encodedSig);
      if (expectedSig.length !== providedSig.length) return null;
      if (!crypto.timingSafeEqual(expectedSig, providedSig)) return null;

      const claims = JSON.parse(fromBase64Url(encodedPayload).toString('utf8')) as SessionClaims;
      if (!claims || typeof claims.sub !== 'string' || typeof claims.email !== 'string') {
        return null;
      }
      const nowSec = Math.floor(nowFn() / 1000);
      if (typeof claims.exp !== 'number' || claims.exp <= nowSec) {
        return null;
      }
      if (revokedTokens.has(claims.jti)) {
        return null;
      }
      return claims;
    } catch {
      return null;
    }
  }

  function extractSessionFromRequest(req: Request): {
    token: string | undefined;
    claims: SessionClaims | null;
  } {
    const authHeader = req.headers.authorization;
    if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
      const bearer = authHeader.slice(7).trim();
      const claims = verifySessionToken(bearer);
      if (claims) return { token: bearer, claims };
    }
    const cookies = parseCookies(req.headers.cookie);
    const cookieToken = cookies[SESSION_COOKIE_NAME];
    if (cookieToken) {
      const claims = verifySessionToken(cookieToken);
      if (claims) return { token: cookieToken, claims };
    }
    return { token: undefined, claims: null };
  }

  function toPublicUser(user: EmailAuthUserRecord): PublicEmailUser {
    return { id: user.id, email: user.email, createdAt: user.createdAt };
  }

  async function registerAccount(input: {
    email: unknown;
    password: unknown;
    rememberMe?: unknown;
    ip?: string;
  }) {
    sweepExpiredState();
    const ip = input.ip || 'unknown';
    const rl = isRateLimited(registerBuckets, `reg:${ip}`, REGISTER_MAX_PER_WINDOW);
    if (rl.limited) {
      return {
        status: 429,
        retryAfterSeconds: rl.retryAfterSeconds,
        body: {
          error: `Too many registration attempts. Please wait ${rl.retryAfterSeconds}s and retry.`,
          retryAfterSeconds: rl.retryAfterSeconds,
        },
      };
    }

    const email = normalizeEmail(input.email);
    if (!email) {
      return { status: 400, body: { error: 'Enter a valid email address.' } };
    }

    const pwCheck = validatePasswordStrength(input.password);
    if (!pwCheck.ok) {
      return { status: 400, body: { error: pwCheck.error } };
    }

    incrementBucket(registerBuckets, `reg:${ip}`, REGISTER_WINDOW_MS);

    if (usersByEmail.has(email)) {
      return {
        status: 409,
        body: {
          error: 'An account with this email already exists. Sign in with your password or backup 6-digit OTP.',
          suggestBackupOtp: true,
        },
      };
    }

    const nowIso = new Date(nowFn()).toISOString();
    const user: EmailAuthUserRecord = {
      id: `usr_${crypto.randomBytes(12).toString('hex')}`,
      email,
      passwordHash: hashPassword(pwCheck.value),
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    usersByEmail.set(email, user);
    persistUsers();

    const rememberMe = Boolean(input.rememberMe);
    const { token, claims } = signSessionToken(user, rememberMe);

    return {
      status: 201,
      sessionToken: token,
      rememberMe,
      body: {
        authenticated: true,
        user: toPublicUser(user),
        token,
        rememberMe,
        expiresAt: claims.exp * 1000,
      },
    };
  }

  async function loginWithPassword(input: {
    email: unknown;
    password: unknown;
    rememberMe?: unknown;
    ip?: string;
  }) {
    sweepExpiredState();
    const email = normalizeEmail(input.email);
    if (!email) {
      return { status: 400, body: { error: 'Enter a valid email address.' } };
    }
    if (typeof input.password !== 'string' || !input.password) {
      return { status: 400, body: { error: 'Password is required.' } };
    }

    const ip = input.ip || 'unknown';
    const pairKey = `login:${ip}:${email}`;
    const ipKey = `login_ip:${ip}`;

    const pairRl = isRateLimited(loginFailureBuckets, pairKey, LOGIN_MAX_FAILURES);
    const ipRl = isRateLimited(loginFailureBuckets, ipKey, LOGIN_MAX_FAILURES * 4);
    if (pairRl.limited || ipRl.limited) {
      const retryAfterSeconds = Math.max(pairRl.retryAfterSeconds, ipRl.retryAfterSeconds);
      return {
        status: 429,
        retryAfterSeconds,
        body: {
          error: `Too many failed login attempts. Try again in ${retryAfterSeconds}s or use a backup 6-digit OTP.`,
          retryAfterSeconds,
          suggestBackupOtp: true,
        },
      };
    }

    const user = usersByEmail.get(email);
    const valid = user ? verifyPassword(input.password, user.passwordHash) : false;

    if (!valid || !user) {
      const pairBucket = incrementBucket(loginFailureBuckets, pairKey, LOGIN_WINDOW_MS);
      incrementBucket(loginFailureBuckets, ipKey, LOGIN_WINDOW_MS);
      const attemptsRemaining = Math.max(0, LOGIN_MAX_FAILURES - pairBucket.count);
      return {
        status: 401,
        body: {
          error:
            attemptsRemaining > 0
              ? `Invalid email or password (${attemptsRemaining} attempt${attemptsRemaining === 1 ? '' : 's'} remaining before rate limit).`
              : 'Invalid email or password. Account login temporarily rate-limited; use backup 6-digit OTP.',
          attemptsRemaining,
          suggestBackupOtp: pairBucket.count >= 2,
        },
      };
    }

    loginFailureBuckets.delete(pairKey);
    const rememberMe = Boolean(input.rememberMe);
    const { token, claims } = signSessionToken(user, rememberMe);

    return {
      status: 200,
      sessionToken: token,
      rememberMe,
      body: {
        authenticated: true,
        user: toPublicUser(user),
        token,
        rememberMe,
        expiresAt: claims.exp * 1000,
      },
    };
  }

  async function requestBackupOtp(input: { email: unknown; ip?: string }) {
    sweepExpiredState();
    const email = normalizeEmail(input.email);
    if (!email) {
      return { status: 400, body: { error: 'Enter a valid email address.' } };
    }

    const ip = input.ip || 'unknown';
    const pairKey = `otp_req:${ip}:${email}`;
    const rl = isRateLimited(otpRequestBuckets, pairKey, OTP_REQUEST_MAX_PER_WINDOW);
    if (rl.limited) {
      return {
        status: 429,
        retryAfterSeconds: rl.retryAfterSeconds,
        body: {
          error: `Backup OTP rate limit reached. Please wait ${rl.retryAfterSeconds}s before requesting another code.`,
          retryAfterSeconds: rl.retryAfterSeconds,
        },
      };
    }

    const now = nowFn();
    const existingOtp = otpByEmail.get(email);
    if (existingOtp && now - existingOtp.createdAt < OTP_RESEND_COOLDOWN_MS) {
      const waitSec = Math.max(
        1,
        Math.ceil((OTP_RESEND_COOLDOWN_MS - (now - existingOtp.createdAt)) / 1000)
      );
      return {
        status: 429,
        retryAfterSeconds: waitSec,
        body: {
          error: `Please wait ${waitSec}s before requesting a new 6-digit OTP.`,
          retryAfterSeconds: waitSec,
        },
      };
    }

    incrementBucket(otpRequestBuckets, pairKey, OTP_REQUEST_WINDOW_MS);

    const user = usersByEmail.get(email);
    if (!user) {
      return {
        status: 200,
        body: {
          ok: true,
          expiresInSeconds: OTP_TTL_MS / 1000,
          cooldownSeconds: OTP_RESEND_COOLDOWN_MS / 1000,
          deliveryChannel: 'none',
          message:
            'If an account exists for that email, a 6-digit backup code valid for 2 minutes has been sent.',
        },
      };
    }

    const otp = generateSixDigitOtp();
    const salt = crypto.randomBytes(16).toString('hex');
    const otpHash = hashOtp(sessionSecret, email, salt, otp);
    const expiresAt = now + OTP_TTL_MS;

    otpByEmail.set(email, {
      email,
      salt,
      otpHash,
      expiresAt,
      createdAt: now,
      attemptsUsed: 0,
    });

    const delivery = await deliverOtp({
      email,
      otp,
      expiresInSeconds: OTP_TTL_MS / 1000,
    });

    return {
      status: 200,
      body: {
        ok: true,
        expiresInSeconds: OTP_TTL_MS / 1000,
        expiresAt,
        cooldownSeconds: OTP_RESEND_COOLDOWN_MS / 1000,
        deliveryChannel: delivery.deliveredVia,
        ...(delivery.sandboxPreviewOtp ? { sandboxPreviewOtp: delivery.sandboxPreviewOtp } : {}),
        message:
          delivery.deliveredVia === 'sandbox'
            ? '6-digit backup OTP generated (2-minute expiry). Running in local sandbox mode without an email provider.'
            : '6-digit backup OTP sent to your email. It expires in 2 minutes.',
      },
    };
  }

  async function verifyBackupOtp(input: {
    email: unknown;
    otp: unknown;
    rememberMe?: unknown;
    ip?: string;
  }) {
    sweepExpiredState();
    const email = normalizeEmail(input.email);
    if (!email) {
      return { status: 400, body: { error: 'Enter a valid email address.' } };
    }
    const otpStr = typeof input.otp === 'string' ? input.otp.trim() : '';
    if (!OTP_SIX_DIGIT_REGEX.test(otpStr)) {
      return { status: 400, body: { error: 'Enter the 6-digit numeric backup code.' } };
    }

    const ip = input.ip || 'unknown';
    const pairKey = `otp_ver:${ip}:${email}`;
    const rl = isRateLimited(otpVerifyFailureBuckets, pairKey, OTP_VERIFY_MAX_FAILURES);
    if (rl.limited) {
      return {
        status: 429,
        retryAfterSeconds: rl.retryAfterSeconds,
        body: {
          error: `Too many invalid OTP attempts. Wait ${rl.retryAfterSeconds}s before trying again.`,
          retryAfterSeconds: rl.retryAfterSeconds,
        },
      };
    }

    const challenge = otpByEmail.get(email);
    const now = nowFn();
    if (!challenge) {
      incrementBucket(otpVerifyFailureBuckets, pairKey, OTP_VERIFY_WINDOW_MS);
      return {
        status: 401,
        body: { error: 'No active 6-digit OTP found for this email. Request a new backup code.' },
      };
    }

    if (challenge.expiresAt <= now) {
      otpByEmail.delete(email);
      return {
        status: 401,
        body: { error: 'This 6-digit OTP has expired (2-minute limit). Request a new backup code.' },
      };
    }

    const valid = verifyOtpDigest(sessionSecret, email, challenge.salt, otpStr, challenge.otpHash);
    if (!valid) {
      challenge.attemptsUsed += 1;
      incrementBucket(otpVerifyFailureBuckets, pairKey, OTP_VERIFY_WINDOW_MS);
      if (challenge.attemptsUsed >= OTP_MAX_VERIFY_ATTEMPTS) {
        otpByEmail.delete(email);
        return {
          status: 429,
          body: {
            error: 'Maximum OTP attempts exceeded. The code was invalidated—request a new 6-digit OTP.',
          },
        };
      }
      const left = OTP_MAX_VERIFY_ATTEMPTS - challenge.attemptsUsed;
      return {
        status: 401,
        body: {
          error: `Incorrect 6-digit OTP (${left} attempt${left === 1 ? '' : 's'} remaining).`,
          attemptsRemaining: left,
        },
      };
    }

    otpByEmail.delete(email);
    otpVerifyFailureBuckets.delete(pairKey);
    loginFailureBuckets.delete(`login:${ip}:${email}`);

    const user = usersByEmail.get(email);
    if (!user) {
      return { status: 401, body: { error: 'Account not found for this email.' } };
    }

    const rememberMe = Boolean(input.rememberMe);
    const { token, claims } = signSessionToken(user, rememberMe);

    return {
      status: 200,
      sessionToken: token,
      rememberMe,
      body: {
        authenticated: true,
        user: toPublicUser(user),
        token,
        rememberMe,
        expiresAt: claims.exp * 1000,
      },
    };
  }

  function revokeToken(token: string | undefined): void {
    const claims = verifySessionToken(token);
    if (claims) {
      revokedTokens.set(claims.jti, claims.exp * 1000);
    }
  }

  function createRouter(): Router {
    const router = express.Router();

    router.post('/register', async (req: Request, res: Response) => {
      try {
        const result = await registerAccount({
          email: req.body?.email,
          password: req.body?.password,
          rememberMe: req.body?.rememberMe,
          ip: getClientIp(req),
        });
        if (result.retryAfterSeconds) {
          res.setHeader('Retry-After', String(result.retryAfterSeconds));
        }
        if (result.sessionToken) {
          emitSessionCookie(res, result.sessionToken, Boolean(result.rememberMe));
        }
        res.status(result.status).json(result.body);
      } catch (err) {
        res.status(500).json({
          error: err instanceof Error ? err.message : 'Registration failed.',
        });
      }
    });

    router.post('/login', async (req: Request, res: Response) => {
      try {
        const result = await loginWithPassword({
          email: req.body?.email,
          password: req.body?.password,
          rememberMe: req.body?.rememberMe,
          ip: getClientIp(req),
        });
        if (result.retryAfterSeconds) {
          res.setHeader('Retry-After', String(result.retryAfterSeconds));
        }
        if (result.sessionToken) {
          emitSessionCookie(res, result.sessionToken, Boolean(result.rememberMe));
        }
        res.status(result.status).json(result.body);
      } catch (err) {
        res.status(500).json({
          error: err instanceof Error ? err.message : 'Sign-in failed.',
        });
      }
    });

    router.post('/otp/request', async (req: Request, res: Response) => {
      try {
        const result = await requestBackupOtp({
          email: req.body?.email,
          ip: getClientIp(req),
        });
        if (result.retryAfterSeconds) {
          res.setHeader('Retry-After', String(result.retryAfterSeconds));
        }
        res.status(result.status).json(result.body);
      } catch (err) {
        res.status(500).json({
          error: err instanceof Error ? err.message : 'Could not issue backup OTP.',
        });
      }
    });

    router.post('/otp/verify', async (req: Request, res: Response) => {
      try {
        const result = await verifyBackupOtp({
          email: req.body?.email,
          otp: req.body?.otp,
          rememberMe: req.body?.rememberMe,
          ip: getClientIp(req),
        });
        if (result.retryAfterSeconds) {
          res.setHeader('Retry-After', String(result.retryAfterSeconds));
        }
        if (result.sessionToken) {
          emitSessionCookie(res, result.sessionToken, Boolean(result.rememberMe));
        }
        res.status(result.status).json(result.body);
      } catch (err) {
        res.status(500).json({
          error: err instanceof Error ? err.message : 'OTP verification failed.',
        });
      }
    });

    router.get('/me', (req: Request, res: Response) => {
      const { claims } = extractSessionFromRequest(req);
      if (!claims) {
        res.status(401).json({ authenticated: false, error: 'No active email session.' });
        return;
      }
      const user = usersByEmail.get(claims.email);
      if (!user) {
        res.status(401).json({ authenticated: false, error: 'Session account no longer exists.' });
        return;
      }
      res.json({
        authenticated: true,
        user: toPublicUser(user),
        rememberMe: claims.rememberMe,
        expiresAt: claims.exp * 1000,
      });
    });

    router.post('/logout', (req: Request, res: Response) => {
      if (!isSameOriginOrXhr(req)) {
        res.status(403).json({ error: 'Cross-site logout request blocked.' });
        return;
      }
      const { token } = extractSessionFromRequest(req);
      revokeToken(token);
      clearSessionCookie(res);
      res.json({ ok: true, authenticated: false });
    });

    return router;
  }

  return {
    registerAccount,
    loginWithPassword,
    requestBackupOtp,
    verifyBackupOtp,
    verifySessionToken,
    revokeToken,
    createRouter,
  };
}
