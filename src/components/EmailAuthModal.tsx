import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Eye,
  EyeOff,
  FolderTree,
  KeyRound,
  Loader2,
  Lock,
  Mail,
  RefreshCw,
  ShieldCheck,
  X,
} from 'lucide-react';
import {
  AuthRequestError,
  loginWithEmail,
  registerWithEmail,
  requestBackupOtp,
  verifyBackupOtp,
  type EmailAuthSessionResponse,
} from '../services/authClient';

interface EmailAuthModalProps {
  isOpen: boolean;
  onClose: () => void;
  onAuthenticated: (session: EmailAuthSessionResponse) => void;
  onGoogleSignIn?: () => Promise<void> | void;
}

type AuthViewMode = 'login' | 'register' | 'otp';

function formatTimer(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const mins = Math.floor(s / 60);
  const rem = s % 60;
  return `${mins}:${rem.toString().padStart(2, '0')}`;
}

export const EmailAuthModal: React.FC<EmailAuthModalProps> = ({
  isOpen,
  onClose,
  onAuthenticated,
  onGoogleSignIn,
}) => {
  const [viewMode, setViewMode] = useState<AuthViewMode>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(false);

  // OTP state (rendered only when user enters the backup OTP flow)
  const [otpSent, setOtpSent] = useState(false);
  const [otpCode, setOtpCode] = useState('');
  const [otpExpiresAt, setOtpExpiresAt] = useState<number | null>(null);
  const [otpRemainingSeconds, setOtpRemainingSeconds] = useState(0);
  const [resendAvailableAt, setResendAvailableAt] = useState<number | null>(null);
  const [resendCooldownSeconds, setResendCooldownSeconds] = useState(0);
  const [sandboxOtpHint, setSandboxOtpHint] = useState<string | null>(null);
  const [otpDeliveryInfo, setOtpDeliveryInfo] = useState<string | null>(null);

  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [suggestOtpShortcut, setSuggestOtpShortcut] = useState(false);
  const [showSetupGuide, setShowSetupGuide] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setErrorMsg(null);
  }, [isOpen]);

  useEffect(() => {
    if (!otpSent || !otpExpiresAt) {
      setOtpRemainingSeconds(0);
      return;
    }
    const tick = () => {
      const left = Math.max(0, Math.ceil((otpExpiresAt - Date.now()) / 1000));
      setOtpRemainingSeconds(left);
    };
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [otpSent, otpExpiresAt]);

  useEffect(() => {
    if (!resendAvailableAt) {
      setResendCooldownSeconds(0);
      return;
    }
    const tick = () => {
      const left = Math.max(0, Math.ceil((resendAvailableAt - Date.now()) / 1000));
      setResendCooldownSeconds(left);
      if (left <= 0) {
        setResendAvailableAt(null);
      }
    };
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [resendAvailableAt]);

  if (!isOpen) return null;

  const resetMessages = () => {
    setErrorMsg(null);
    setSuggestOtpShortcut(false);
  };

  const switchMode = (next: AuthViewMode) => {
    setViewMode(next);
    resetMessages();
    if (next !== 'otp') {
      setOtpSent(false);
      setOtpCode('');
      setSandboxOtpHint(null);
      setOtpDeliveryInfo(null);
    }
  };

  const handlePasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    resetMessages();

    const trimmedEmail = email.trim().toLowerCase();
    if (!trimmedEmail) {
      setErrorMsg('Please enter your email address.');
      return;
    }

    if (viewMode === 'register') {
      if (password.length < 8) {
        setErrorMsg('Password must be at least 8 characters long.');
        return;
      }
      if (password !== confirmPassword) {
        setErrorMsg('Passwords do not match.');
        return;
      }
    }

    setBusy(true);
    try {
      const session =
        viewMode === 'register'
          ? await registerWithEmail({ email: trimmedEmail, password, rememberMe })
          : await loginWithEmail({ email: trimmedEmail, password, rememberMe });
      onAuthenticated(session);
      onClose();
    } catch (err) {
      if (err instanceof AuthRequestError) {
        setErrorMsg(err.message);
        if (err.suggestBackupOtp) {
          setSuggestOtpShortcut(true);
        }
      } else {
        setErrorMsg(err instanceof Error ? err.message : 'Authentication failed.');
      }
    } finally {
      setBusy(false);
    }
  };

  const handleSendOtp = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    resetMessages();
    const trimmedEmail = email.trim().toLowerCase();
    if (!trimmedEmail) {
      setErrorMsg('Enter your email address to receive a 6-digit backup code.');
      return;
    }

    setBusy(true);
    try {
      const res = await requestBackupOtp({ email: trimmedEmail });
      const cooldownSec = res.cooldownSeconds || 30;
      setOtpSent(true);
      setOtpCode('');
      setOtpExpiresAt(res.expiresAt || Date.now() + res.expiresInSeconds * 1000);
      setResendAvailableAt(Date.now() + cooldownSec * 1000);
      setResendCooldownSeconds(cooldownSec);
      setSandboxOtpHint(res.sandboxPreviewOtp || null);
      setOtpDeliveryInfo(res.message);
    } catch (err) {
      if (err instanceof AuthRequestError) {
        setErrorMsg(err.message);
        if (err.retryAfterSeconds) {
          setResendAvailableAt(Date.now() + err.retryAfterSeconds * 1000);
          setResendCooldownSeconds(err.retryAfterSeconds);
        }
      } else {
        setErrorMsg(err instanceof Error ? err.message : 'Could not send backup OTP.');
      }
    } finally {
      setBusy(false);
    }
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    resetMessages();
    const trimmedEmail = email.trim().toLowerCase();
    const cleanOtp = otpCode.replace(/\D/g, '').slice(0, 6);

    if (cleanOtp.length !== 6) {
      setErrorMsg('Enter the complete 6-digit backup code.');
      return;
    }

    setBusy(true);
    try {
      const session = await verifyBackupOtp({
        email: trimmedEmail,
        otp: cleanOtp,
        rememberMe,
      });
      onAuthenticated(session);
      onClose();
    } catch (err) {
      if (err instanceof AuthRequestError) {
        setErrorMsg(err.message);
      } else {
        setErrorMsg(err instanceof Error ? err.message : 'OTP verification failed.');
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="email-auth-modal-title"
    >
      <div className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-blue-600/10 text-blue-600 dark:text-blue-400 flex items-center justify-center">
              <ShieldCheck className="w-4 h-4" />
            </div>
            <div>
              <h2
                id="email-auth-modal-title"
                className="text-sm font-semibold text-slate-900 dark:text-slate-100"
              >
                {viewMode === 'otp'
                  ? 'Backup 6-Digit Email OTP'
                  : viewMode === 'register'
                    ? 'Create Email Account'
                    : 'Email Sign In'}
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                {viewMode === 'otp'
                  ? '2-minute expiry · single-use · rate-limited'
                  : 'Secure scrypt password auth with backup 6-digit OTP'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close sign in dialog"
            className="p-1.5 rounded-lg text-slate-500 hover:text-slate-800 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Mode Switch Tabs (Password Sign In vs Create Account; hidden during focused OTP flow) */}
        {viewMode !== 'otp' && (
          <div className="px-6 pt-4">
            <div className="grid grid-cols-2 p-1 rounded-lg bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs font-medium">
              <button
                type="button"
                onClick={() => switchMode('login')}
                className={`py-1.5 rounded-md transition-colors ${
                  viewMode === 'login'
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-sm'
                    : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                }`}
              >
                Sign In
              </button>
              <button
                type="button"
                onClick={() => switchMode('register')}
                className={`py-1.5 rounded-md transition-colors ${
                  viewMode === 'register'
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-sm'
                    : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                }`}
              >
                Create Account
              </button>
            </div>
          </div>
        )}

        <div className="p-6 space-y-4">
          {errorMsg && (
            <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300 space-y-2">
              <div className="flex items-start gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{errorMsg}</span>
              </div>
              {suggestOtpShortcut && viewMode !== 'otp' && (
                <button
                  type="button"
                  onClick={() => switchMode('otp')}
                  className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-blue-700 dark:text-blue-400 hover:underline"
                >
                  <KeyRound className="w-3.5 h-3.5" />
                  Sign in with a backup 6-digit OTP instead →
                </button>
              )}
            </div>
          )}

          {/* View 1 & 2: Clean Email + Password Form (Login / Register) */}
          {viewMode !== 'otp' && (
            <form onSubmit={handlePasswordSubmit} className="space-y-3.5 text-xs">
              <label className="block space-y-1">
                <span className="font-medium text-slate-700 dark:text-slate-300">
                  Email address
                </span>
                <div className="relative">
                  <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="email"
                    required
                    autoComplete="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@example.com"
                    className="w-full pl-9 pr-3 py-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
              </label>

              <label className="block space-y-1">
                <span className="font-medium text-slate-700 dark:text-slate-300">
                  Password {viewMode === 'register' ? '(min. 8 characters)' : ''}
                </span>
                <div className="relative">
                  <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type={showPassword ? 'text' : 'password'}
                    required
                    minLength={viewMode === 'register' ? 8 : 1}
                    autoComplete={viewMode === 'register' ? 'new-password' : 'current-password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Enter your password"
                    className="w-full pl-9 pr-10 py-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </label>

              {viewMode === 'register' && (
                <label className="block space-y-1">
                  <span className="font-medium text-slate-700 dark:text-slate-300">
                    Confirm password
                  </span>
                  <div className="relative">
                    <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type={showPassword ? 'text' : 'password'}
                      required
                      minLength={8}
                      autoComplete="new-password"
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      placeholder="Re-enter your password"
                      className="w-full pl-9 pr-3 py-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                  </div>
                </label>
              )}

              <div className="flex items-center justify-between pt-0.5">
                <label className="inline-flex items-center gap-2 cursor-pointer select-none text-slate-700 dark:text-slate-300">
                  <input
                    type="checkbox"
                    checked={rememberMe}
                    onChange={(e) => setRememberMe(e.target.checked)}
                    className="rounded border-slate-300 dark:border-slate-700 text-blue-600 focus:ring-blue-500"
                  />
                  <span>Remember me (30 days)</span>
                </label>

                {viewMode === 'login' && (
                  <button
                    type="button"
                    onClick={() => switchMode('otp')}
                    className="text-blue-600 dark:text-blue-400 font-medium hover:underline"
                  >
                    Use backup 6-digit OTP
                  </button>
                )}
              </div>

              <button
                type="submit"
                disabled={busy}
                className="w-full py-2.5 px-4 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-semibold flex items-center justify-center gap-2 disabled:opacity-50 transition-colors"
              >
                {busy && <Loader2 className="w-4 h-4 animate-spin" />}
                {viewMode === 'register' ? 'Create Account & Sign In' : 'Sign In with Email'}
              </button>
            </form>
          )}

          {/* View 3: Backup 6-Digit OTP Flow (Rendered ONLY when requested / needed) */}
          {viewMode === 'otp' && (
            <div className="space-y-4 text-xs">
              {!otpSent ? (
                <form onSubmit={handleSendOtp} className="space-y-3.5">
                  <p className="text-slate-600 dark:text-slate-400 leading-relaxed">
                    Enter your registered email address to generate a rate-limited, single-use{' '}
                    <span className="font-semibold text-slate-800 dark:text-slate-200">
                      6-digit backup OTP
                    </span>{' '}
                    valid for 2 minutes.
                  </p>

                  <label className="block space-y-1">
                    <span className="font-medium text-slate-700 dark:text-slate-300">
                      Email address
                    </span>
                    <div className="relative">
                      <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="email"
                        required
                        autoComplete="email"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="you@example.com"
                        className="w-full pl-9 pr-3 py-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
                      />
                    </div>
                  </label>

                  <label className="inline-flex items-center gap-2 cursor-pointer select-none text-slate-700 dark:text-slate-300">
                    <input
                      type="checkbox"
                      checked={rememberMe}
                      onChange={(e) => setRememberMe(e.target.checked)}
                      className="rounded border-slate-300 dark:border-slate-700 text-blue-600 focus:ring-blue-500"
                    />
                    <span>Remember me (30 days)</span>
                  </label>

                  <button
                    type="submit"
                    disabled={busy || resendCooldownSeconds > 0}
                    className="w-full py-2.5 px-4 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-semibold flex items-center justify-center gap-2 disabled:opacity-50"
                  >
                    {busy && <Loader2 className="w-4 h-4 animate-spin" />}
                    {resendCooldownSeconds > 0
                      ? `Wait ${resendCooldownSeconds}s to send OTP`
                      : 'Send 6-Digit Backup OTP'}
                  </button>
                </form>
              ) : (
                <form onSubmit={handleVerifyOtp} className="space-y-3.5">
                  {otpDeliveryInfo && (
                    <div className="p-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900 text-emerald-800 dark:text-emerald-200 flex items-start gap-2">
                      <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                      <div className="space-y-1">
                        <div>{otpDeliveryInfo}</div>
                        <div className="font-mono text-[11px] opacity-80">{email.trim().toLowerCase()}</div>
                      </div>
                    </div>
                  )}

                  {sandboxOtpHint && (
                    <div className="p-2.5 rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900 text-amber-800 dark:text-amber-200 flex items-center justify-between gap-2">
                      <span>
                        Sandbox preview code:{' '}
                        <strong className="font-mono tracking-widest">{sandboxOtpHint}</strong>
                      </span>
                      <button
                        type="button"
                        onClick={() => setOtpCode(sandboxOtpHint)}
                        className="px-2 py-1 rounded bg-amber-600 text-white text-[11px] font-medium hover:bg-amber-700"
                      >
                        Auto-fill
                      </button>
                    </div>
                  )}

                  <div className="flex items-center justify-between text-[11px]">
                    <span className="font-medium text-slate-700 dark:text-slate-300">
                      Enter 6-digit code
                    </span>
                    <span
                      className={`inline-flex items-center gap-1 font-mono font-semibold ${
                        otpRemainingSeconds > 0
                          ? 'text-blue-600 dark:text-blue-400'
                          : 'text-red-600 dark:text-red-400'
                      }`}
                    >
                      <Clock className="w-3.5 h-3.5" />
                      {otpRemainingSeconds > 0
                        ? `Expires in ${formatTimer(otpRemainingSeconds)}`
                        : 'Code expired'}
                    </span>
                  </div>

                  <input
                    type="text"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    maxLength={6}
                    required
                    value={otpCode}
                    onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    placeholder="000000"
                    className="w-full px-4 py-3 text-center font-mono text-lg tracking-[0.4em] rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />

                  <button
                    type="submit"
                    disabled={busy || otpRemainingSeconds === 0 || otpCode.length !== 6}
                    className="w-full py-2.5 px-4 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-semibold flex items-center justify-center gap-2 disabled:opacity-50"
                  >
                    {busy && <Loader2 className="w-4 h-4 animate-spin" />}
                    Verify 6-Digit Code & Sign In
                  </button>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-800/80">
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={busy || resendCooldownSeconds > 0}
                        onClick={() => void handleSendOtp()}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs font-medium text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/30 disabled:opacity-50 disabled:text-slate-400 dark:disabled:text-slate-500 disabled:hover:bg-slate-50 dark:disabled:hover:bg-slate-950 transition-colors"
                      >
                        <RefreshCw className={`w-3.5 h-3.5 ${busy ? 'animate-spin' : ''}`} />
                        Resend OTP
                      </button>

                      {resendCooldownSeconds > 0 ? (
                        <span
                          aria-live="polite"
                          className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400"
                        >
                          Available in {formatTimer(resendCooldownSeconds)}
                        </span>
                      ) : (
                        <span className="text-[11px] text-emerald-600 dark:text-emerald-400 font-medium">
                          Ready to resend
                        </span>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        setOtpSent(false);
                        setOtpCode('');
                        resetMessages();
                      }}
                      className="text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"
                    >
                      Change email
                    </button>
                  </div>
                </form>
              )}

              <div className="pt-2 border-t border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => switchMode('login')}
                  className="text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 font-medium"
                >
                  ← Back to email & password sign in
                </button>
              </div>
            </div>
          )}

          {/* Optional Google Sign-In for Cloud Sync */}
          {onGoogleSignIn && (
            <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2.5">
              <button
                type="button"
                onClick={async () => {
                  onClose();
                  await onGoogleSignIn();
                }}
                className="w-full py-2 px-3 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
              >
                Or continue with Google (Firebase Cloud Sync)
              </button>
            </div>
          )}

          {/* Collapsible Setup & File Structure Guide */}
          <div className="pt-2 border-t border-slate-200 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setShowSetupGuide((prev) => !prev)}
              className="inline-flex items-center gap-1.5 text-[11px] font-medium text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200"
            >
              <FolderTree className="w-3.5 h-3.5" />
              {showSetupGuide ? 'Hide setup instructions & file structure' : 'View setup instructions & file structure'}
            </button>

            {showSetupGuide && (
              <div className="mt-2.5 p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-[11px] text-slate-600 dark:text-slate-400 space-y-2 leading-relaxed">
                <div className="font-semibold text-slate-800 dark:text-slate-200">
                  Full-Stack Auth Architecture
                </div>
                <pre className="font-mono text-[10px] text-slate-700 dark:text-slate-300 overflow-x-auto whitespace-pre">
{`server/emailAuthEngine.ts   # scrypt hashing, HMAC sessions, 2m OTP, rate limiter
server.ts                   # Mounts /api/auth/* routes + trust proxy
src/services/authClient.ts  # Typed fetch client (HttpOnly cookie + Bearer)
src/components/EmailAuthModal.tsx # Email form, Remember Me, on-demand OTP
tests/email-auth.test.ts    # Unit tests (hash, expiry, rate limit, TTL)`}
                </pre>
                <div>
                  <span className="font-medium text-slate-800 dark:text-slate-200">Production Email Setup:</span>{' '}
                  Set <code className="font-mono">RESEND_API_KEY</code> (or <code className="font-mono">EMAIL_WEBHOOK_URL</code>) and <code className="font-mono">EMAIL_FROM</code> in server environment secrets. See <code className="font-mono">README_EMAIL_AUTH.md</code> for full instructions.
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
