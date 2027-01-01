import { FormEvent, useState } from 'react';
import {
  Check,
  Copy,
  KeyRound,
  Moon,
  Plus,
  Sun,
  Trash2,
} from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import {
  DNS_PRESETS,
  FarzadAdmin,
  FarzadClient,
  Lang,
  NavKey,
  PanelSettings,
  ThemeMode,
} from '../types/farzad';
import {
  generateFarzadServerConf,
  generateVlessLink,
} from '../lib/farzadGenerators';
import { generateSalt, hashPassword, randomBase32 } from '../lib/crypto';
import { copyToClipboard } from '../lib/download';
import { CodeBlock } from './CodeBlock';

interface AdvancedViewProps {
  activeTab: NavKey;
  admins: FarzadAdmin[];
  currentAdminUsername: string;
  settings: PanelSettings;
  clients: FarzadClient[];
  lang: Lang;
  theme: ThemeMode;
  onUpdateSettings: (patch: Partial<PanelSettings>) => void;
  onToggleLang: () => void;
  onToggleTheme: () => void;
  onUpdateAdmins: (admins: FarzadAdmin[]) => void;
}


export function AdvancedView({
  activeTab,
  admins,
  currentAdminUsername,
  settings,
  clients,
  lang,
  theme,
  onUpdateSettings,
  onToggleLang,
  onToggleTheme,
  onUpdateAdmins,
}: AdvancedViewProps) {
  // Server settings local draft
  const [draft, setDraft] = useState<PanelSettings>(settings);
  const [saveNote, setSaveNote] = useState('');

  // Account tab state
  const [currentPass, setCurrentPass] = useState('');
  const [newUser, setNewUser] = useState(currentAdminUsername);
  const [newPass, setNewPass] = useState('');
  const [confirmPass, setConfirmPass] = useState('');
  const [acctMsg, setAcctMsg] = useState('');
  const [acctErr, setAcctErr] = useState('');
  const [extraUser, setExtraUser] = useState('');
  const [extraPass, setExtraPass] = useState('');

  // Proxy test state
  const [proxyTestMsg, setProxyTestMsg] = useState('');

  // VLESS preview client
  const [vlessClientUid, setVlessClientUid] = useState(clients[0]?.uid || '');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);


  const handleSaveSettings = (e?: FormEvent) => {
    e?.preventDefault();
    onUpdateSettings(draft);
    setSaveNote(lang === 'fa' ? 'تنظیمات ذخیره شد.' : 'Settings saved.');
    window.setTimeout(() => setSaveNote(''), 2000);
  };

  const handleChangeOwnAccount = async (e: FormEvent) => {
    e.preventDefault();
    setAcctMsg('');
    setAcctErr('');
    const current = admins.find((a) => a.username === currentAdminUsername);
    if (!current) return;
    const computed = await hashPassword(currentPass, current.salt);
    if (computed !== current.passwordHash) {
      setAcctErr(lang === 'fa' ? 'رمز فعلی اشتباه است.' : 'Current password is incorrect.');
      return;
    }
    if (newPass && newPass !== confirmPass) {
      setAcctErr(lang === 'fa' ? 'رمز جدید و تکرار آن مطابقت ندارند.' : 'Passwords do not match.');
      return;
    }
    const updated = await Promise.all(
      admins.map(async (a) => {
        if (a.id !== current.id) return a;
        if (!newPass) {
          return { ...a, username: newUser.trim() || a.username };
        }
        const salt = generateSalt();
        const passwordHash = await hashPassword(newPass, salt);
        return { ...a, username: newUser.trim() || a.username, salt, passwordHash };
      }),
    );
    onUpdateAdmins(updated);
    setCurrentPass('');
    setNewPass('');
    setConfirmPass('');
    setAcctMsg(lang === 'fa' ? 'اطلاعات ادمین با موفقیت به‌روزرسانی شد.' : 'Admin account updated.');
  };

  const handleAddAdmin = async (e: FormEvent) => {
    e.preventDefault();
    if (!extraUser.trim() || !extraPass.trim()) return;
    if (admins.some((a) => a.username === extraUser.trim())) {
      setAcctErr(lang === 'fa' ? 'این نام کاربری وجود دارد.' : 'Username already exists.');
      return;
    }
    const salt = generateSalt();
    const passwordHash = await hashPassword(extraPass, salt);
    onUpdateAdmins([
      ...admins,
      {
        id: `adm-${Date.now()}`,
        username: extraUser.trim(),
        passwordHash,
        salt,
        role: 'admin',
        createdAt: new Date().toISOString(),
      },
    ]);
    setExtraUser('');
    setExtraPass('');
    setAcctMsg(lang === 'fa' ? 'ادمین جدید اضافه شد.' : 'New admin added.');
  };


  const handleCopy = async (key: string, val: string) => {
    const ok = await copyToClipboard(val);
    if (ok) {
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey(null), 1600);
    }
  };

  // TAB 1: Account
  if (activeTab === 'adv-account') {
    return (
      <div className="max-w-2xl space-y-6">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">
            {lang === 'fa' ? 'حساب کاربری و ادمین‌ها' : 'Account & Admins'}
          </h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-[var(--fz-mut)]">
            {lang === 'fa'
              ? 'رمز عبور تمام ادمین‌ها به‌صورت هش‌شده (Salted SHA-256) ذخیره می‌شود.'
              : 'All admin passwords are stored as salted SHA-256 hashes.'}
          </p>
        </div>

        <form
          onSubmit={handleChangeOwnAccount}
          className="rounded-xl border border-slate-200 dark:border-[var(--fz-line)] bg-white dark:bg-[var(--fz-card)] p-5 space-y-4"
        >
          <h2 className="text-base font-semibold">
            {lang === 'fa' ? 'تغییر نام کاربری و رمز عبور' : 'Change Username & Password'}
          </h2>
          <div>
            <label className="block text-xs text-slate-500 dark:text-[var(--fz-mut)] mb-1.5">
              {lang === 'fa' ? 'نام کاربری' : 'Username'}
            </label>
            <input
              type="text"
              dir="ltr"
              value={newUser}
              onChange={(e) => setNewUser(e.target.value)}
              className="w-full h-11 px-3.5 rounded-xl border border-slate-300 dark:border-[var(--fz-line)] bg-slate-50 dark:bg-[var(--fz-bg)] text-sm font-mono"
            />
          </div>
          <div>
            <label className="block text-xs text-slate-500 dark:text-[var(--fz-mut)] mb-1.5">
              {lang === 'fa' ? 'رمز عبور فعلی' : 'Current Password'}
            </label>
            <input
              type="password"
              dir="ltr"
              required
              value={currentPass}
              onChange={(e) => setCurrentPass(e.target.value)}
              className="w-full h-11 px-3.5 rounded-xl border border-slate-300 dark:border-[var(--fz-line)] bg-slate-50 dark:bg-[var(--fz-bg)] text-sm font-mono"
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-slate-500 dark:text-[var(--fz-mut)] mb-1.5">
                {lang === 'fa' ? 'رمز عبور جدید' : 'New Password'}
              </label>
              <input
                type="password"
                dir="ltr"
                value={newPass}
                onChange={(e) => setNewPass(e.target.value)}
                className="w-full h-11 px-3.5 rounded-xl border border-slate-300 dark:border-[var(--fz-line)] bg-slate-50 dark:bg-[var(--fz-bg)] text-sm font-mono"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-500 dark:text-[var(--fz-mut)] mb-1.5">
                {lang === 'fa' ? 'تکرار رمز جدید' : 'Confirm New Password'}
              </label>
              <input
                type="password"
                dir="ltr"
                value={confirmPass}
                onChange={(e) => setConfirmPass(e.target.value)}
                className="w-full h-11 px-3.5 rounded-xl border border-slate-300 dark:border-[var(--fz-line)] bg-slate-50 dark:bg-[var(--fz-bg)] text-sm font-mono"
              />
            </div>
          </div>

          {acctErr && <p className="text-xs text-red-600 dark:text-red-400">{acctErr}</p>}
          {acctMsg && <p className="text-xs text-teal-700 dark:text-[var(--fz-acc)]">{acctMsg}</p>}

          <button
            type="submit"
            className="h-10 px-5 rounded-xl bg-[var(--fz-acc)] hover:bg-[var(--fz-acc2)] text-[var(--fz-on)] font-semibold text-sm cursor-pointer"
          >
            {lang === 'fa' ? 'ذخیره تغییرات' : 'Update Account'}
          </button>
        </form>

        <section className="rounded-xl border border-slate-200 dark:border-[var(--fz-line)] bg-white dark:bg-[var(--fz-card)] p-5 space-y-4">
          <h2 className="text-base font-semibold">
            {lang === 'fa' ? 'ادمین‌های اضافه' : 'Additional Admins'}
          </h2>
          <div className="divide-y divide-slate-100 dark:divide-[var(--fz-line)]/80">
            {admins.map((a) => (
              <div key={a.id} className="flex items-center justify-between py-2.5 text-sm">
                <div className="flex items-center gap-2 font-mono" dir="ltr">
                  <span className="font-semibold">{a.username}</span>
                  <span className="text-[11px] text-slate-500 dark:text-[var(--fz-mut)]">{a.role}</span>
                </div>
                {a.role !== 'owner' && (
                  <button
                    type="button"
                    onClick={() => onUpdateAdmins(admins.filter((x) => x.id !== a.id))}
                    className="p-1.5 rounded-lg text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-500/10 cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                )}
              </div>
            ))}
          </div>

          <form onSubmit={handleAddAdmin} className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-2">
            <input
              type="text"
              dir="ltr"
              value={extraUser}
              onChange={(e) => setExtraUser(e.target.value)}
              placeholder={lang === 'fa' ? 'نام کاربری' : 'Username'}
              className="h-10 px-3 rounded-xl border border-slate-300 dark:border-[var(--fz-line)] bg-slate-50 dark:bg-[var(--fz-bg)] text-sm font-mono"
            />
            <input
              type="password"
              dir="ltr"
              value={extraPass}
              onChange={(e) => setExtraPass(e.target.value)}
              placeholder={lang === 'fa' ? 'رمز عبور' : 'Password'}
              className="h-10 px-3 rounded-xl border border-slate-300 dark:border-[var(--fz-line)] bg-slate-50 dark:bg-[var(--fz-bg)] text-sm font-mono"
            />
            <button
              type="submit"
              className="inline-flex items-center justify-center gap-1.5 h-10 px-4 rounded-xl bg-[var(--fz-acc)] hover:bg-[var(--fz-acc2)] text-[var(--fz-on)] text-xs font-semibold cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              {lang === 'fa' ? 'افزودن ادمین' : 'Add Admin'}
            </button>
          </form>
        </section>
      </div>
    );
  }

  // TAB 2: Server Settings (matches screenshot 4)
  if (activeTab === 'adv-server') {
    const otpAuthUri = `otpauth://totp/FarzadPanel:${encodeURIComponent(
      currentAdminUsername,
    )}?secret=${draft.twoFactorSecret}&issuer=FarzadPanel`;

    return (
      <div className="space-y-6">
        <div className="max-w-xl">
          <h1 className="text-2xl font-bold tracking-tight mb-5">
            {lang === 'fa' ? 'تنظیمات' : 'Settings'}
          </h1>

          <form onSubmit={handleSaveSettings} className="space-y-4">
            {/* IP vs Domain segmented switch */}
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-[var(--fz-mut)] mb-1.5">
                {lang === 'fa' ? 'آدرس پنل و کانفیگ‌ها' : 'Panel & Config Address'}
              </label>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setDraft((d) => ({ ...d, mode: 'ip' }))}
                  className={`h-11 rounded-xl border text-sm font-semibold transition-colors cursor-pointer ${
                    draft.mode === 'ip'
                      ? 'bg-[var(--fz-acc)] border-[var(--fz-acc)] text-[var(--fz-on)]'
                      : 'border-slate-300 dark:border-[var(--fz-line)] bg-white dark:bg-[var(--fz-bg)] text-slate-700 dark:text-[var(--fz-text)]'
                  }`}
                >
                  IP
                </button>
                <button
                  type="button"
                  onClick={() => setDraft((d) => ({ ...d, mode: 'domain' }))}
                  className={`h-11 rounded-xl border text-sm font-semibold transition-colors cursor-pointer ${
                    draft.mode === 'domain'
                      ? 'bg-[var(--fz-acc)] border-[var(--fz-acc)] text-[var(--fz-on)]'
                      : 'border-slate-300 dark:border-[var(--fz-line)] bg-white dark:bg-[var(--fz-bg)] text-slate-700 dark:text-[var(--fz-text)]'
                  }`}
                >
                  {lang === 'fa' ? 'دامنه' : 'Domain'}
                </button>
              </div>
            </div>

            {draft.mode === 'domain' ? (
              <div>
                <label className="block text-xs text-slate-600 dark:text-[var(--fz-mut)] mb-1.5">
                  {lang === 'fa' ? 'دامنه (پروکسی Cloudflare خاموش)' : 'Domain (Cloudflare proxy OFF)'}
                </label>
                <input
                  type="text"
                  dir="ltr"
                  value={draft.domain}
                  onChange={(e) => setDraft((d) => ({ ...d, domain: e.target.value }))}
                  className="w-full h-11 px-3.5 rounded-xl border border-slate-300 dark:border-[var(--fz-line)] bg-white dark:bg-[var(--fz-bg)] text-sm font-mono"
                />
              </div>
            ) : (
              <div>
                <label className="block text-xs text-slate-600 dark:text-[var(--fz-mut)] mb-1.5">
                  {lang === 'fa' ? 'IP سرور (گواهی خودامضا)' : 'Server IP (self-signed TLS)'}
                </label>
                <input
                  type="text"
                  dir="ltr"
                  value={draft.serverIp}
                  onChange={(e) => setDraft((d) => ({ ...d, serverIp: e.target.value }))}
                  className="w-full h-11 px-3.5 rounded-xl border border-slate-300 dark:border-[var(--fz-line)] bg-white dark:bg-[var(--fz-bg)] text-sm font-mono"
                />
              </div>
            )}

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-slate-600 dark:text-[var(--fz-mut)] mb-1.5">
                  {lang === 'fa' ? 'پورت پنل' : 'Panel Port'}
                </label>
                <input
                  type="number"
                  dir="ltr"
                  value={draft.panelPort}
                  onChange={(e) => setDraft((d) => ({ ...d, panelPort: Number(e.target.value) || 8080 }))}
                  className="w-full h-11 px-3.5 rounded-xl border border-slate-300 dark:border-[var(--fz-line)] bg-white dark:bg-[var(--fz-bg)] text-sm font-mono tabular-nums"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-600 dark:text-[var(--fz-mut)] mb-1.5">
                  {lang === 'fa' ? 'مسیر پنل' : 'Panel Path'}
                </label>
                <input
                  type="text"
                  dir="ltr"
                  value={draft.panelPath}
                  onChange={(e) => setDraft((d) => ({ ...d, panelPath: e.target.value }))}
                  className="w-full h-11 px-3.5 rounded-xl border border-slate-300 dark:border-[var(--fz-line)] bg-white dark:bg-[var(--fz-bg)] text-sm font-mono"
                />
              </div>
            </div>

            <div className="space-y-2.5">
              <label className="block text-xs text-slate-600 dark:text-[var(--fz-mut)]">
                {lang === 'fa' ? 'DNS پیش‌فرض (انتخاب از لیست یا دستی)' : 'Default DNS (preset or manual)'}
              </label>
              <select
                dir="ltr"
                value={DNS_PRESETS.find((p) => p.primary === draft.dns)?.id || 'custom'}
                onChange={(e) => {
                  const found = DNS_PRESETS.find((p) => p.id === e.target.value);
                  if (found) {
                    setDraft((d) => ({
                      ...d,
                      dns: found.primary,
                      secondaryDns: found.secondary || '',
                    }));
                  }
                }}
                className="w-full h-10 px-3 rounded-xl border border-slate-300 dark:border-[var(--fz-line)] bg-white dark:bg-[var(--fz-bg)] text-xs font-mono"
              >
                {DNS_PRESETS.map((dns) => (
                  <option key={dns.id} value={dns.id}>
                    {dns.name}: {dns.primary}
                    {dns.secondary ? ` / ${dns.secondary}` : ''}
                  </option>
                ))}
                <option value="custom">{lang === 'fa' ? 'دستی (Custom)' : 'Custom'}</option>
              </select>
              <div className="grid grid-cols-2 gap-3">
                <input
                  type="text"
                  dir="ltr"
                  value={draft.dns}
                  onChange={(e) => setDraft((d) => ({ ...d, dns: e.target.value }))}
                  placeholder="Primary DNS"
                  className="w-full h-11 px-3.5 rounded-xl border border-slate-300 dark:border-[var(--fz-line)] bg-white dark:bg-[var(--fz-bg)] text-sm font-mono"
                />
                <input
                  type="text"
                  dir="ltr"
                  value={draft.secondaryDns}
                  onChange={(e) => setDraft((d) => ({ ...d, secondaryDns: e.target.value }))}
                  placeholder="Secondary DNS"
                  className="w-full h-11 px-3.5 rounded-xl border border-slate-300 dark:border-[var(--fz-line)] bg-white dark:bg-[var(--fz-bg)] text-sm font-mono"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs text-slate-600 dark:text-[var(--fz-mut)] mb-1.5">
                {lang === 'fa' ? 'پورت پورتال کاربران' : 'User Portal Port'}
              </label>
              <input
                type="number"
                dir="ltr"
                value={draft.portalPort}
                onChange={(e) => setDraft((d) => ({ ...d, portalPort: Number(e.target.value) || 8089 }))}
                className="w-full h-11 px-3.5 rounded-xl border border-slate-300 dark:border-[var(--fz-line)] bg-white dark:bg-[var(--fz-bg)] text-sm font-mono tabular-nums"
              />
            </div>

            <div>
              <label className="block text-xs text-slate-600 dark:text-[var(--fz-mut)] mb-1.5">
                {lang === 'fa'
                  ? 'آدرس سراسری داخل فایل‌های .ovpn (اختیاری — مثلاً IP سرور ایران)'
                  : 'Global .ovpn Endpoint Override (optional, e.g. Iran relay IP)'}
              </label>
              <input
                type="text"
                dir="ltr"
                value={draft.globalOvpnAddress}
                onChange={(e) => setDraft((d) => ({ ...d, globalOvpnAddress: e.target.value }))}
                placeholder="198.51.100.5"
                className="w-full h-11 px-3.5 rounded-xl border border-slate-300 dark:border-[var(--fz-line)] bg-white dark:bg-[var(--fz-bg)] text-sm font-mono"
              />
            </div>

            {/* Shared vs per-port comparison */}
            <div className="rounded-xl border border-slate-200 dark:border-[var(--fz-line)] bg-white dark:bg-[var(--fz-card)] p-4 space-y-2.5">
              <label className="flex items-center justify-between gap-3 cursor-pointer">
                <span className="text-sm font-semibold">
                  {lang === 'fa'
                    ? 'استفاده از سرویس مشترک (۱ UDP + ۱ TCP)'
                    : 'Shared OpenVPN Service (1 UDP + 1 TCP)'}
                </span>
                <input
                  type="checkbox"
                  checked={draft.sharedPortMode}
                  onChange={(e) => setDraft((d) => ({ ...d, sharedPortMode: e.target.checked }))}
                  className="w-4 h-4 accent-[var(--fz-acc)]"
                />
              </label>
              <p className="text-xs text-slate-500 dark:text-[var(--fz-mut)] leading-relaxed">
                {lang === 'fa'
                  ? 'سرویس مشترک به‌طور محسوسی رم و CPU کمتری مصرف می‌کند (حدود ۳۰–۵۰ مگابایت کل در برابر ۲۰–۳۰ مگابایت به ازای هر کاربر/پورت در حالت مجزا) و برای تانل BackPack هم بسیار ساده‌تر است. محدودیت هر کاربر با ccd + tc/iptables اعمال می‌شود.'
                  : 'Shared mode uses far less RAM/CPU (~30–50 MB total vs ~20–30 MB per user instance) and simplifies BackPack port forwarding. Limits are enforced via ccd + tc/iptables.'}
              </p>
            </div>

            {/* 2FA toggle button */}
            <button
              type="button"
              onClick={() =>
                setDraft((d) => ({
                  ...d,
                  twoFactorEnabled: !d.twoFactorEnabled,
                  twoFactorSecret: d.twoFactorSecret || randomBase32(16),
                }))
              }
              className="w-full h-11 rounded-xl border border-slate-300 dark:border-[var(--fz-line)] bg-white dark:bg-[var(--fz-card)] text-sm font-semibold cursor-pointer hover:border-teal-500/60 dark:hover:border-[var(--fz-acc)]/60"
            >
              {lang === 'fa'
                ? `ورود دومرحله‌ای: ${draft.twoFactorEnabled ? 'روشن' : 'خاموش'}`
                : `Two-factor sign-in: ${draft.twoFactorEnabled ? 'ON' : 'OFF'}`}
            </button>

            <div className="smooth-collapse" data-open={draft.twoFactorEnabled}>
              <div>
                <div className="rounded-xl border border-slate-200 dark:border-[var(--fz-line)] bg-white dark:bg-[var(--fz-card)] p-4 flex flex-col sm:flex-row items-center gap-4">
                  <div className="p-2.5 rounded-xl bg-white border border-slate-200 shrink-0">
                    <QRCodeSVG value={otpAuthUri} size={112} />
                  </div>
                  <div className="text-xs space-y-2 min-w-0 flex-1">
                    <div className="font-semibold flex items-center gap-1.5">
                      <KeyRound className="w-3.5 h-3.5 text-teal-600 dark:text-[var(--fz-acc)]" />
                      {lang === 'fa' ? 'اسکن در Google Authenticator / Authy' : 'Scan with Authenticator App'}
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-[var(--fz-mut)] leading-relaxed">
                      {lang === 'fa'
                        ? 'نیازی به ترمینال نیست: فقط QR را با گوشی اسکن کنید و هنگام ورود، کد ۶ رقمی برنامه را بزنید. ترمینال (farzad گزینه ۷) فقط وقتی گوشی گم شود کاربرد دارد.'
                        : 'No terminal needed: scan this QR code on your phone and enter the 6-digit code at login. Use farzad -> 7 only if you lose your phone.'}
                    </p>
                    <div className="flex items-center gap-2">
                      <div
                        className="flex-1 font-mono text-[11px] bg-slate-50 dark:bg-[var(--fz-bg)] px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-[var(--fz-line)] break-all"
                        dir="ltr"
                      >
                        {draft.twoFactorSecret}
                      </div>
                      <button
                        type="button"
                        onClick={() => handleCopy('2fa-secret', draft.twoFactorSecret)}
                        className="h-8 px-2.5 rounded-lg border border-slate-200 dark:border-[var(--fz-line)] text-[11px] font-medium hover:border-teal-500/60 dark:hover:border-[var(--fz-acc)]/60 shrink-0 cursor-pointer"
                      >
                        {copiedKey === '2fa-secret' ? (
                          <Check className="w-3.5 h-3.5 text-teal-600 dark:text-[var(--fz-acc)]" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* Theme & Language toggle row */}
            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={onToggleTheme}
                className="h-11 rounded-xl border border-slate-300 dark:border-[var(--fz-line)] bg-white dark:bg-[var(--fz-card)] text-sm font-medium inline-flex items-center justify-center gap-2 cursor-pointer"
              >
                {theme === 'dark' ? <Moon className="w-4 h-4" /> : <Sun className="w-4 h-4" />}
                {theme === 'dark'
                  ? lang === 'fa'
                    ? 'تم تیره'
                    : 'Dark'
                  : lang === 'fa'
                    ? 'تم روشن'
                    : 'Light'}
              </button>
              <button
                type="button"
                onClick={onToggleLang}
                className="h-11 rounded-xl border border-slate-300 dark:border-[var(--fz-line)] bg-white dark:bg-[var(--fz-card)] text-sm font-medium cursor-pointer"
              >
                {lang === 'fa' ? 'فارسی' : 'English'}
              </button>
            </div>

            <button
              type="submit"
              className="w-full h-11 rounded-xl bg-[var(--fz-acc)] hover:bg-[var(--fz-acc2)] text-[var(--fz-on)] font-bold text-sm transition-colors cursor-pointer"
            >
              {lang === 'fa' ? 'ذخیره' : 'Save'}
            </button>
            {saveNote && (
              <p className="text-center text-xs text-teal-700 dark:text-[var(--fz-acc)]">{saveNote}</p>
            )}
          </form>
        </div>

        {/* Live server.conf previews */}
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-4 pt-2">
          <CodeBlock
            title="udp.conf (OpenVPN Server)"
            filename="udp.conf"
            code={generateFarzadServerConf(draft, 'udp')}
            lang={lang}
          />
          <CodeBlock
            title="tcp.conf (OpenVPN Server)"
            filename="tcp.conf"
            code={generateFarzadServerConf(draft, 'tcp')}
            lang={lang}
          />
        </div>
      </div>
    );
  }

  // TAB 3: Proxy
  if (activeTab === 'adv-proxy') {
    return (
      <div className="max-w-2xl space-y-5">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">
            {lang === 'fa' ? 'پروکسی و سرور خروجی' : 'Proxy & Exit Routing'}
          </h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-[var(--fz-mut)]">
            {lang === 'fa'
              ? 'فقط ترافیک TCP از پروکسی/خروجی عبور می‌کند؛ UDP (تماس، بازی، DNS) مستقیم می‌ماند.'
              : 'Only TCP traffic routes through SOCKS5/HTTP exits; UDP stays direct.'}
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-[var(--fz-line)] bg-white dark:bg-[var(--fz-card)] p-5 space-y-4">
          <label className="flex items-center justify-between text-sm font-semibold cursor-pointer">
            <span>{lang === 'fa' ? 'فعال‌سازی خروجی پروکسی' : 'Enable Proxy Exit'}</span>
            <input
              type="checkbox"
              checked={draft.proxy.enabled}
              onChange={(e) =>
                setDraft((d) => ({ ...d, proxy: { ...d.proxy, enabled: e.target.checked } }))
              }
              className="w-4 h-4 accent-[var(--fz-acc)]"
            />
          </label>

          <div>
            <label className="block text-xs text-slate-500 dark:text-[var(--fz-mut)] mb-1.5">
              {lang === 'fa' ? 'لیست پروکسی (هر خط یک مورد)' : 'Proxy List (one per line)'}
            </label>
            <textarea
              dir="ltr"
              rows={4}
              value={draft.proxy.proxyList}
              onChange={(e) =>
                setDraft((d) => ({ ...d, proxy: { ...d.proxy, proxyList: e.target.value } }))
              }
              placeholder="socks5://user:pass@1.2.3.4:1080"
              className="w-full p-3 rounded-xl border border-slate-300 dark:border-[var(--fz-line)] bg-slate-50 dark:bg-[var(--fz-bg)] text-xs font-mono"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-slate-500 dark:text-[var(--fz-mut)] mb-1.5">
                {lang === 'fa' ? 'چرخش (Rotation)' : 'Rotation Mode'}
              </label>
              <select
                value={draft.proxy.rotation}
                onChange={(e) =>
                  setDraft((d) => ({
                    ...d,
                    proxy: { ...d.proxy, rotation: e.target.value as PanelSettings['proxy']['rotation'] },
                  }))
                }
                className="w-full h-10 px-3 rounded-xl border border-slate-300 dark:border-[var(--fz-line)] bg-slate-50 dark:bg-[var(--fz-bg)] text-sm"
              >
                <option value="per-user">{lang === 'fa' ? 'به ازای هر کاربر' : 'Per User'}</option>
                <option value="failover">{lang === 'fa' ? 'جایگزین خودکار (Failover)' : 'Failover'}</option>
                <option value="timed">{lang === 'fa' ? 'زمان‌بندی‌شده' : 'Timed'}</option>
              </select>
            </div>
            <div>
              <label className="block text-xs text-slate-500 dark:text-[var(--fz-mut)] mb-1.5">
                {lang === 'fa' ? 'بررسی سلامت (ثانیه)' : 'Health Check (sec)'}
              </label>
              <input
                type="number"
                dir="ltr"
                value={draft.proxy.exitHealthCheckSec}
                onChange={(e) =>
                  setDraft((d) => ({
                    ...d,
                    proxy: { ...d.proxy, exitHealthCheckSec: Number(e.target.value) || 30 },
                  }))
                }
                className="w-full h-10 px-3 rounded-xl border border-slate-300 dark:border-[var(--fz-line)] bg-slate-50 dark:bg-[var(--fz-bg)] text-sm font-mono tabular-nums"
              />
            </div>
          </div>

          <div className="space-y-2 text-xs">
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={draft.proxy.blockQuic}
                onChange={(e) =>
                  setDraft((d) => ({ ...d, proxy: { ...d.proxy, blockQuic: e.target.checked } }))
                }
                className="w-4 h-4 accent-[var(--fz-acc)]"
              />
              {lang === 'fa' ? 'مسدودسازی QUIC (UDP 443) برای عبور کامل مرورگر از TCP' : 'Block QUIC (UDP 443)'}
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={draft.proxy.directFallback}
                onChange={(e) =>
                  setDraft((d) => ({ ...d, proxy: { ...d.proxy, directFallback: e.target.checked } }))
                }
                className="w-4 h-4 accent-[var(--fz-acc)]"
              />
              {lang === 'fa' ? 'بازگشت خودکار به اتصال مستقیم در صورت قطعی پروکسی' : 'Direct fallback on failure'}
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-2">
            <button
              type="button"
              onClick={() => handleSaveSettings()}
              className="h-10 px-5 rounded-xl bg-[var(--fz-acc)] hover:bg-[var(--fz-acc2)] text-[var(--fz-on)] text-sm font-semibold cursor-pointer"
            >
              {lang === 'fa' ? 'ذخیره' : 'Save'}
            </button>
            <button
              type="button"
              onClick={() =>
                setProxyTestMsg(
                  draft.proxy.proxyList.trim()
                    ? lang === 'fa'
                      ? 'تست پروکسی‌ها فقط روی سرور واقعی با دسترس‌پذیری SOCKS5 انجام می‌شود.'
                      : 'Live probe runs on the deployed VPS.'
                    : lang === 'fa'
                      ? 'ابتدا حداقل یک پروکسی وارد کنید.'
                      : 'Enter at least one proxy first.',
                )
              }
              className="h-10 px-4 rounded-xl border border-slate-300 dark:border-[var(--fz-line)] text-sm font-medium cursor-pointer"
            >
              {lang === 'fa' ? 'تست همه' : 'Test All'}
            </button>
            {(saveNote || proxyTestMsg) && (
              <span className="text-xs text-teal-700 dark:text-[var(--fz-acc)]">{saveNote || proxyTestMsg}</span>
            )}
          </div>
        </div>
      </div>
    );
  }

  // TAB 4: VLESS + Reality
  if (activeTab === 'adv-vless') {
    const selectedClient = clients.find((c) => c.uid === vlessClientUid) || clients[0];
    const vlessUri = selectedClient ? generateVlessLink(draft, selectedClient) : '';

    return (
      <div className="max-w-2xl space-y-5">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">VLESS + Reality (TCP 443)</h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-[var(--fz-mut)]">
            {lang === 'fa'
              ? 'ماژول آماده برای اضافه شدن بعد از تکمیل OpenVPN (پورت 443 آزاد نگه داشته شده است).'
              : 'Modular protocol slot ready for VLESS + Reality on TCP 443.'}
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-[var(--fz-line)] bg-white dark:bg-[var(--fz-card)] p-5 space-y-4">
          <label className="flex items-center justify-between text-sm font-semibold cursor-pointer">
            <span>{lang === 'fa' ? 'فعال‌سازی ماژول VLESS + Reality' : 'Enable VLESS + Reality'}</span>
            <input
              type="checkbox"
              checked={draft.vless.enabled}
              onChange={(e) =>
                setDraft((d) => ({ ...d, vless: { ...d.vless, enabled: e.target.checked } }))
              }
              className="w-4 h-4 accent-[var(--fz-acc)]"
            />
          </label>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-slate-500 dark:text-[var(--fz-mut)] mb-1.5">Port</label>
              <input
                type="number"
                dir="ltr"
                value={draft.vless.port}
                onChange={(e) =>
                  setDraft((d) => ({ ...d, vless: { ...d.vless, port: Number(e.target.value) || 443 } }))
                }
                className="w-full h-10 px-3 rounded-xl border border-slate-300 dark:border-[var(--fz-line)] bg-slate-50 dark:bg-[var(--fz-bg)] text-sm font-mono tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-500 dark:text-[var(--fz-mut)] mb-1.5">SNI</label>
              <input
                type="text"
                dir="ltr"
                value={draft.vless.sni}
                onChange={(e) =>
                  setDraft((d) => ({ ...d, vless: { ...d.vless, sni: e.target.value } }))
                }
                className="w-full h-10 px-3 rounded-xl border border-slate-300 dark:border-[var(--fz-line)] bg-slate-50 dark:bg-[var(--fz-bg)] text-sm font-mono"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-500 dark:text-[var(--fz-mut)] mb-1.5">Public Key</label>
              <input
                type="text"
                dir="ltr"
                value={draft.vless.publicKey}
                onChange={(e) =>
                  setDraft((d) => ({ ...d, vless: { ...d.vless, publicKey: e.target.value } }))
                }
                className="w-full h-10 px-3 rounded-xl border border-slate-300 dark:border-[var(--fz-line)] bg-slate-50 dark:bg-[var(--fz-bg)] text-xs font-mono"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-500 dark:text-[var(--fz-mut)] mb-1.5">Short ID</label>
              <input
                type="text"
                dir="ltr"
                value={draft.vless.shortId}
                onChange={(e) =>
                  setDraft((d) => ({ ...d, vless: { ...d.vless, shortId: e.target.value } }))
                }
                className="w-full h-10 px-3 rounded-xl border border-slate-300 dark:border-[var(--fz-line)] bg-slate-50 dark:bg-[var(--fz-bg)] text-sm font-mono"
              />
            </div>
          </div>

          <button
            type="button"
            onClick={() => handleSaveSettings()}
            className="h-10 px-5 rounded-xl bg-[var(--fz-acc)] hover:bg-[var(--fz-acc2)] text-[var(--fz-on)] text-sm font-semibold cursor-pointer"
          >
            {lang === 'fa' ? 'ذخیره تنظیمات VLESS' : 'Save VLESS Settings'}
          </button>
          {saveNote && <span className="ms-3 text-xs text-teal-700 dark:text-[var(--fz-acc)]">{saveNote}</span>}
        </div>

        {selectedClient && (
          <div className="rounded-xl border border-slate-200 dark:border-[var(--fz-line)] bg-white dark:bg-[var(--fz-card)] p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-semibold">
                {lang === 'fa' ? 'پیش‌نمایش لینک VLESS برای کاربر' : 'Preview VLESS Link'}
              </h2>
              <select
                value={selectedClient.uid}
                onChange={(e) => setVlessClientUid(e.target.value)}
                dir="ltr"
                className="h-9 px-3 rounded-lg border border-slate-300 dark:border-[var(--fz-line)] bg-slate-50 dark:bg-[var(--fz-bg)] text-xs font-mono"
              >
                {clients.map((c) => (
                  <option key={c.uid} value={c.uid}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex flex-col sm:flex-row items-center gap-4">
              <div className="p-2.5 rounded-xl bg-white border border-slate-200 shrink-0">
                <QRCodeSVG value={vlessUri} size={132} />
              </div>
              <div className="flex-1 min-w-0 space-y-2 w-full">
                <div className="p-3 rounded-xl bg-slate-50 dark:bg-[var(--fz-bg)] border border-slate-200 dark:border-[var(--fz-line)] font-mono text-[11px] break-all" dir="ltr">
                  {vlessUri}
                </div>
                <button
                  type="button"
                  onClick={() => handleCopy('vless-uri', vlessUri)}
                  className="inline-flex items-center gap-1.5 h-9 px-4 rounded-lg bg-[var(--fz-acc)] hover:bg-[var(--fz-acc2)] text-[var(--fz-on)] text-xs font-semibold cursor-pointer"
                >
                  {copiedKey === 'vless-uri' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  {copiedKey === 'vless-uri'
                    ? lang === 'fa'
                      ? 'کپی شد'
                      : 'Copied'
                    : lang === 'fa'
                      ? 'کپی لینک'
                      : 'Copy Link'}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  return null;
}
