export interface EmailAuthUser {
  id: string;
  email: string;
  createdAt: string;
}

export interface EmailAuthSessionResponse {
  authenticated: boolean;
  user: EmailAuthUser;
  token?: string;
  rememberMe: boolean;
  expiresAt: number;
}

export interface OtpRequestResponse {
  ok: boolean;
  expiresInSeconds: number;
  expiresAt?: number;
  cooldownSeconds: number;
  deliveryChannel: 'resend' | 'webhook' | 'sandbox' | 'none';
  sandboxPreviewOtp?: string;
  message: string;
}

export class AuthRequestError extends Error {
  status: number;
  retryAfterSeconds?: number;
  attemptsRemaining?: number;
  suggestBackupOtp?: boolean;

  constructor(
    message: string,
    status: number,
    meta?: {
      retryAfterSeconds?: number;
      attemptsRemaining?: number;
      suggestBackupOtp?: boolean;
    }
  ) {
    super(message);
    this.name = 'AuthRequestError';
    this.status = status;
    this.retryAfterSeconds = meta?.retryAfterSeconds;
    this.attemptsRemaining = meta?.attemptsRemaining;
    this.suggestBackupOtp = meta?.suggestBackupOtp;
  }
}

async function authFetch<T>(
  url: string,
  options: RequestInit = {},
  bearerToken?: string | null
): Promise<T> {
  const headers: Record<string, string> = {
    'X-Requested-With': 'XMLHttpRequest',
    ...(options.headers as Record<string, string> | undefined),
  };
  if (options.body && !headers['Content-Type']) {
    headers['Content-Type'] = 'application/json';
  }
  if (bearerToken) {
    headers.Authorization = `Bearer ${bearerToken}`;
  }

  const res = await fetch(url, {
    ...options,
    credentials: 'include',
    headers,
  });

  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    throw new AuthRequestError(
      typeof data.error === 'string' ? data.error : `Authentication request failed (${res.status}).`,
      res.status,
      {
        retryAfterSeconds:
          typeof data.retryAfterSeconds === 'number' ? data.retryAfterSeconds : undefined,
        attemptsRemaining:
          typeof data.attemptsRemaining === 'number' ? data.attemptsRemaining : undefined,
        suggestBackupOtp: Boolean(data.suggestBackupOtp),
      }
    );
  }
  return data as unknown as T;
}

export async function fetchEmailSession(
  bearerToken?: string | null
): Promise<EmailAuthSessionResponse | null> {
  try {
    const res = await fetch('/api/auth/me', {
      method: 'GET',
      credentials: 'include',
      headers: bearerToken ? { Authorization: `Bearer ${bearerToken}` } : undefined,
    });
    if (!res.ok) return null;
    const data = (await res.json()) as EmailAuthSessionResponse;
    return data.authenticated ? data : null;
  } catch {
    return null;
  }
}

export function registerWithEmail(payload: {
  email: string;
  password: string;
  rememberMe: boolean;
}): Promise<EmailAuthSessionResponse> {
  return authFetch<EmailAuthSessionResponse>('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function loginWithEmail(payload: {
  email: string;
  password: string;
  rememberMe: boolean;
}): Promise<EmailAuthSessionResponse> {
  return authFetch<EmailAuthSessionResponse>('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function requestBackupOtp(payload: { email: string }): Promise<OtpRequestResponse> {
  return authFetch<OtpRequestResponse>('/api/auth/otp/request', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function verifyBackupOtp(payload: {
  email: string;
  otp: string;
  rememberMe: boolean;
}): Promise<EmailAuthSessionResponse> {
  return authFetch<EmailAuthSessionResponse>('/api/auth/otp/verify', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function logoutEmailSession(bearerToken?: string | null): Promise<void> {
  await authFetch('/api/auth/logout', { method: 'POST' }, bearerToken);
}
