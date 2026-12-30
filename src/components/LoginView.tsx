import { FormEvent, useState } from 'react';
import { Moon, ShieldAlert, Sun } from 'lucide-react';
import { FarzadAdmin, Lang, ThemeMode } from '../types/farzad';
import { hashPassword } from '../lib/crypto';
import { verifyTotpCode } from '../lib/totp';
import { apiLogin, setApiToken } from '../lib/api';
import { SignatureFooter } from './SignatureFooter';

interface LoginViewProps {
  admins: FarzadAdmin[];
  twoFactorEnabled: boolean;
  twoFactorSecret: string;
  serverMode?: boolean;
  lang: Lang;
  theme: ThemeMode;
  onToggleLang: () => void;
  onToggleTheme: () => void;
  onLoginSuccess: (username: string) => void;
}

const MAX_ATTEMPTS = 5;
const LOCK_MS = 30_000;

export function LoginView({
  admins,
  twoFactorEnabled,
  twoFactorSecret,
  serverMode = false,
  lang,
  theme,
  onToggleLang,
  onToggleTheme,
  onLoginSuccess,
}: LoginViewProps) {
  const [username, setUsername] = useState('admin');
  const [password, setPassword] = useState('');
  const [totp, setTotp] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [attempts, setAttempts] = useState(0);
  const [lockedUntil, setLockedUntil] = useState(0);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');

    const now = Date.now();
    if (lockedUntil > now) {
      const sec = Math.ceil((lockedUntil - now) / 1000);
      setError(
        lang === 'fa'
          ? `تلاش زیاد؛ لطفاً ${sec} ثانیه دیگر امتحان کنید.`
          : `Too many attempts. Try again in ${sec}s.`,
      );
      return;
    }

    setLoading(true);
    try {
      const cleanUser = username.trim();

      if (serverMode) {
        try {
          const res = await apiLogin(cleanUser, password, totp);
          setApiToken(res.token);
          setAttempts(0);
          onLoginSuccess(res.username);
        } catch (err) {
          const msg = err instanceof Error ? err.message : '';
          setError(
            msg.includes('2FA')
              ? lang === 'fa'
                ? 'کد دومرحله‌ای نامعتبر است.'
                : 'Invalid two-factor code.'
              : msg.includes('Too many')
                ? msg
                : lang === 'fa'
                  ? 'نام کاربری یا رمز عبور نادرست است.'
                  : 'Invalid username or password.',
          );
        }
        return;
      }

      const admin = admins.find((a) => a.username === cleanUser);
      const computed = admin ? await hashPassword(password, admin.salt) : '';

      if (!admin || computed !== admin.passwordHash) {
        const next = attempts + 1;
        setAttempts(next);
        if (next >= MAX_ATTEMPTS) {
          setLockedUntil(Date.now() + LOCK_MS);
          setAttempts(0);
          setError(
            lang === 'fa'
              ? 'به دلیل ۵ تلاش ناموفق، ورود به مدت ۳۰ ثانیه قفل شد.'
              : 'Locked for 30 seconds after 5 failed attempts.',
          );
        } else {
          setError(
            lang === 'fa'
              ? 'نام کاربری یا رمز عبور نادرست است.'
              : 'Invalid username or password.',
          );
        }
        return;
      }

      if (twoFactorEnabled) {
        const ok = await verifyTotpCode(twoFactorSecret, totp);
        if (!ok) {
          setError(
            lang === 'fa'
              ? 'کد دومرحله‌ای نامعتبر است.'
              : 'Invalid two-factor authentication code.',
          );
          return;
        }
      }

      setAttempts(0);
      onLoginSuccess(admin.username);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col justify-between bg-[#F4F7FB] dark:bg-[#0B1220] text-slate-900 dark:text-[#E8EEF9] transition-colors">
      <div className="flex items-center justify-end p-4">
        <button
          type="button"
          onClick={onToggleTheme}
          className="inline-flex items-center justify-center w-9 h-9 rounded-lg border border-slate-200 dark:border-[#233149] bg-white dark:bg-[#121B2E] text-slate-600 dark:text-[#9FB0CC] hover:text-slate-900 dark:hover:text-[#E8EEF9] transition-colors cursor-pointer"
          aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
        >
          {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
        </button>
      </div>

      <main className="flex-1 flex items-center justify-center px-4 pb-6">
        <div className="w-full max-w-[390px]">
          <div className="text-center mb-8">
            <h1 className="text-5xl font-bold tracking-tight text-teal-600 dark:text-[#3DD6C3]">
              Farzad
            </h1>
            <p className="mt-3 text-sm text-slate-500 dark:text-[#9FB0CC]">
              {lang === 'fa' ? 'ورود به پنل' : 'Sign in to panel'}
            </p>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-[#9FB0CC] mb-1.5">
                {lang === 'fa' ? 'نام کاربری' : 'Username'}
              </label>
              <input
                type="text"
                dir="ltr"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                autoComplete="username"
                required
                className="w-full h-11 px-3.5 rounded-xl border border-slate-300 dark:border-[#233149] bg-white dark:bg-[#0B1220] text-slate-900 dark:text-[#E8EEF9] text-sm font-mono focus:outline-none focus:border-teal-600 dark:focus:border-[#3DD6C3] transition-colors"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-[#9FB0CC] mb-1.5">
                {lang === 'fa' ? 'رمز عبور' : 'Password'}
              </label>
              <input
                type="password"
                dir="ltr"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                autoComplete="current-password"
                required
                className="w-full h-11 px-3.5 rounded-xl border border-slate-300 dark:border-[#233149] bg-white dark:bg-[#0B1220] text-slate-900 dark:text-[#E8EEF9] text-sm font-mono focus:outline-none focus:border-teal-600 dark:focus:border-[#3DD6C3] transition-colors"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-[#9FB0CC] mb-1.5">
                {lang === 'fa'
                  ? 'کد دومرحله‌ای (در صورت فعال بودن)'
                  : 'Two-factor code (if enabled)'}
              </label>
              <input
                type="text"
                dir="ltr"
                inputMode="numeric"
                maxLength={6}
                value={totp}
                onChange={(e) => setTotp(e.target.value.replace(/\D/g, ''))}
                placeholder={twoFactorEnabled ? '000000' : ''}
                className="w-full h-11 px-3.5 rounded-xl border border-slate-300 dark:border-[#233149] bg-white dark:bg-[#0B1220] text-slate-900 dark:text-[#E8EEF9] text-sm font-mono tracking-widest tabular-nums focus:outline-none focus:border-teal-600 dark:focus:border-[#3DD6C3] transition-colors"
              />
            </div>

            {error && (
              <div className="flex items-center gap-2 rounded-xl border border-red-300 dark:border-red-500/40 bg-red-50 dark:bg-red-500/10 px-3.5 py-2.5 text-xs text-red-700 dark:text-red-300">
                <ShieldAlert className="w-4 h-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full h-11 rounded-xl bg-[#3DD6C3] hover:bg-[#2EC2B0] text-[#072320] font-semibold text-sm transition-colors cursor-pointer disabled:opacity-60"
            >
              {loading
                ? lang === 'fa'
                  ? 'در حال بررسی...'
                  : 'Signing in...'
                : lang === 'fa'
                  ? 'ورود'
                  : 'Sign in'}
            </button>

            <button
              type="button"
              onClick={onToggleLang}
              className="w-full h-11 rounded-xl border border-slate-300 dark:border-[#233149] bg-white dark:bg-[#121B2E] hover:bg-slate-50 dark:hover:bg-[#17233B] text-slate-800 dark:text-[#E8EEF9] font-medium text-sm transition-colors cursor-pointer"
            >
              {lang === 'fa' ? 'English' : 'فارسی'}
            </button>
          </form>

          {!serverMode && (
            <p className="mt-5 text-center text-[11px] text-slate-500 dark:text-[#9FB0CC]/80">
              {lang === 'fa' ? (
                <>
                  ورود پیش‌فرض نمایش:{' '}
                  <span className="font-mono text-slate-700 dark:text-[#E8EEF9]" dir="ltr">
                    admin / admin
                  </span>
                </>
              ) : (
                <>
                  Default preview login:{' '}
                  <span className="font-mono text-slate-700 dark:text-[#E8EEF9]" dir="ltr">
                    admin / admin
                  </span>
                </>
              )}
            </p>
          )}
        </div>
      </main>

      <SignatureFooter lang={lang} compact />
    </div>
  );
}
