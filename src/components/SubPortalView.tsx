import { FormEvent, useState } from 'react';
import {
  ArrowRight,
  Check,
  Copy,
  Download,
  Lock,
  Moon,
  ShieldAlert,
  Smartphone,
  Sun,
} from 'lucide-react';
import { copyToClipboard } from '../lib/download';
import { QRCodeSVG } from 'qrcode.react';
import {
  countryFlag,
  FarzadClient,
  FarzadNode,
  Lang,
  PanelSettings,
  SharedCertificates,
  ThemeMode,
} from '../types/farzad';
import {
  downloadClientOvpnOrZip,
  getRemainingInfo,
  resolveClientEndpoint,
  resolveClientPort,
  resolvePortalBaseUrl,
} from '../lib/farzadGenerators';
import { SignatureFooter } from './SignatureFooter';

interface SubPortalViewProps {
  client: FarzadClient;
  settings: PanelSettings;
  nodes: FarzadNode[];
  sharedCerts: SharedCertificates;
  lang: Lang;
  theme: ThemeMode;
  onToggleLang: () => void;
  onToggleTheme: () => void;
  onBack: () => void;
}

type OsTab = 'android' | 'ios' | 'windows' | 'mac' | 'linux';

const OS_GUIDES: Record<OsTab, { labelFa: string; labelEn: string; stepsFa: string[]; stepsEn: string[] }> = {
  android: {
    labelFa: 'اندروید',
    labelEn: 'Android',
    stepsFa: [
      'برنامه OpenVPN Connect را از Google Play نصب کنید.',
      'فایل .ovpn دانلود شده (یا فایل داخل ZIP در حالت Both) را با برنامه باز کنید.',
      'روی Add و سپس کلید اتصال بزنید.',
    ],
    stepsEn: [
      'Install OpenVPN Connect from Google Play.',
      'Open the downloaded .ovpn file (extract first if ZIP).',
      'Tap Add, then toggle to connect.',
    ],
  },
  ios: {
    labelFa: 'iOS',
    labelEn: 'iOS',
    stepsFa: [
      'اپلیکیشن OpenVPN Connect را از App Store دریافت کنید.',
      'روی فایل .ovpn بزنید و گزینه Share -> OpenVPN را انتخاب کنید.',
      'پروفایل را اضافه و اتصال را فعال کنید.',
    ],
    stepsEn: [
      'Install OpenVPN Connect from the App Store.',
      'Tap the .ovpn file and choose Share -> OpenVPN.',
      'Add the profile and connect.',
    ],
  },
  windows: {
    labelFa: 'ویندوز',
    labelEn: 'Windows',
    stepsFa: [
      'نرم‌افزار OpenVPN Connect یا OpenVPN GUI را نصب کنید.',
      'فایل .ovpn را درون برنامه Import کنید (یا در پوشه config بگذارید).',
      'روی Connect کلیک کنید.',
    ],
    stepsEn: [
      'Install OpenVPN Connect or OpenVPN GUI.',
      'Import the .ovpn file (or copy to the config folder).',
      'Click Connect.',
    ],
  },
  mac: {
    labelFa: 'مک',
    labelEn: 'macOS',
    stepsFa: [
      'برنامه OpenVPN Connect یا Tunnelblick را نصب کنید.',
      'فایل .ovpn را درون برنامه بکشید و رها کنید.',
      'اتصال را فعال کنید.',
    ],
    stepsEn: [
      'Install OpenVPN Connect or Tunnelblick.',
      'Drag and drop the .ovpn file into the app.',
      'Enable the connection.',
    ],
  },
  linux: {
    labelFa: 'لینوکس',
    labelEn: 'Linux',
    stepsFa: [
      'بسته openvpn را با دستور apt install openvpn نصب کنید.',
      'با دستور sudo openvpn --config client.ovpn متصل شوید.',
      'برای استفاده گرافیکی می‌توانید از NetworkManager استفاده کنید.',
    ],
    stepsEn: [
      'Install openvpn (e.g. sudo apt install openvpn).',
      'Connect using sudo openvpn --config client.ovpn.',
      'Or import into NetworkManager.',
    ],
  },
};

export function SubPortalView({
  client,
  settings,
  nodes,
  sharedCerts,
  lang,
  theme,
  onToggleLang,
  onToggleTheme,
  onBack,
}: SubPortalViewProps) {
  const [passwordInput, setPasswordInput] = useState('');
  const [unlocked, setUnlocked] = useState(false);
  const [error, setError] = useState('');
  const [attempts, setAttempts] = useState(0);
  const [lockedUntil, setLockedUntil] = useState(0);
  const [osTab, setOsTab] = useState<OsTab>('android');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const handleCopy = async (key: string, val: string) => {
    const ok = await copyToClipboard(val);
    if (ok) {
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey(null), 1500);
    }
  };

  const node = nodes.find((n) => n.id === client.nodeId);
  const endpoint = resolveClientEndpoint(client, settings, nodes);
  const port = resolveClientPort(client, settings, client.protocol === 'tcp' ? 'tcp' : 'udp');
  const rem = getRemainingInfo(client.expiresAt);
  const usedGb = client.downloadGb + client.uploadGb;
  const subUrl = `${resolvePortalBaseUrl(settings)}/${client.subToken}`;

  const handleUnlockAndDownload = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    const now = Date.now();
    if (lockedUntil > now) {
      setError(
        lang === 'fa'
          ? `تلاش زیاد؛ ${Math.ceil((lockedUntil - now) / 1000)} ثانیه صبر کنید.`
          : `Too many tries. Wait ${Math.ceil((lockedUntil - now) / 1000)}s.`,
      );
      return;
    }

    if (passwordInput.trim() !== client.downloadPassword) {
      const next = attempts + 1;
      setAttempts(next);
      if (next >= 5) {
        setLockedUntil(Date.now() + 30_000);
        setAttempts(0);
        setError(
          lang === 'fa'
            ? '۵ تلاش ناموفق؛ دانلود به مدت ۳۰ ثانیه قفل شد.'
            : 'Locked for 30s after 5 wrong passwords.',
        );
      } else {
        setError(lang === 'fa' ? 'رمز دانلود اشتباه است.' : 'Wrong download password.');
      }
      return;
    }

    setUnlocked(true);
    setAttempts(0);
    await downloadClientOvpnOrZip(settings, client, nodes, sharedCerts);
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#F4F7FB] dark:bg-[#0B1220] text-slate-900 dark:text-[#E8EEF9]">
      <header className="w-full max-w-3xl mx-auto flex items-center justify-between gap-3 px-4 py-4">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-slate-200 dark:border-[#233149] bg-white dark:bg-[#121B2E] text-xs font-medium text-slate-700 dark:text-[#E8EEF9] hover:border-teal-500/60 dark:hover:border-[#3DD6C3]/60 cursor-pointer"
        >
          <ArrowRight className={`w-3.5 h-3.5 ${lang === 'en' ? 'rotate-180' : ''}`} />
          {lang === 'fa' ? 'بازگشت به پنل' : 'Back to panel'}
        </button>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onToggleLang}
            className="h-9 px-3 rounded-lg border border-slate-200 dark:border-[#233149] bg-white dark:bg-[#121B2E] text-xs font-medium text-slate-700 dark:text-[#E8EEF9] cursor-pointer"
          >
            {lang === 'fa' ? 'English' : 'فارسی'}
          </button>
          <button
            type="button"
            onClick={onToggleTheme}
            className="w-9 h-9 inline-flex items-center justify-center rounded-lg border border-slate-200 dark:border-[#233149] bg-white dark:bg-[#121B2E] text-slate-600 dark:text-[#9FB0CC] cursor-pointer"
          >
            {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>
        </div>
      </header>

      <main className="flex-1 w-full max-w-3xl mx-auto px-4 pb-10 space-y-5">
        <div className="text-center py-2">
          <div className="text-2xl font-bold text-teal-600 dark:text-[#3DD6C3]">Farzad</div>
          <h1 className="mt-1 text-lg font-semibold text-slate-900 dark:text-[#E8EEF9]">
            {lang === 'fa' ? 'پورتال اشتراک کاربر' : 'User Subscription Portal'}
          </h1>
          <p className="mt-1 text-xs font-mono text-slate-500 dark:text-[#9FB0CC]" dir="ltr">
            {client.name} · {countryFlag(node?.countryCode || 'DE')} {endpoint}:{port}
          </p>
        </div>

        {/* Summary cards */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div className="rounded-xl border border-slate-200 dark:border-[#233149] bg-white dark:bg-[#121B2E] p-4">
            <div className="text-[11px] text-slate-500 dark:text-[#9FB0CC]">
              {lang === 'fa' ? 'زمان باقی‌مانده' : 'Remaining'}
            </div>
            <div className="mt-1.5 text-sm font-semibold tabular-nums">
              {rem.unlimited
                ? lang === 'fa'
                  ? 'نامحدود'
                  : 'Unlimited'
                : rem.expired
                  ? lang === 'fa'
                    ? 'منقضی شده'
                    : 'Expired'
                  : lang === 'fa'
                    ? `${rem.days} روز`
                    : `${rem.days}d ${rem.hours}h`}
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 dark:border-[#233149] bg-white dark:bg-[#121B2E] p-4">
            <div className="text-[11px] text-slate-500 dark:text-[#9FB0CC]">
              {lang === 'fa' ? 'حجم مصرف‌شده' : 'Used Traffic'}
            </div>
            <div className="mt-1.5 text-sm font-semibold font-mono tabular-nums" dir="ltr">
              {usedGb.toFixed(1)} / {client.totalLimitGb > 0 ? `${client.totalLimitGb} GB` : '∞'}
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 dark:border-[#233149] bg-white dark:bg-[#121B2E] p-4">
            <div className="text-[11px] text-slate-500 dark:text-[#9FB0CC]">
              {lang === 'fa' ? 'پروتکل' : 'Protocol'}
            </div>
            <div className="mt-1.5 text-sm font-semibold font-mono uppercase" dir="ltr">
              {client.protocol}
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 dark:border-[#233149] bg-white dark:bg-[#121B2E] p-4">
            <div className="text-[11px] text-slate-500 dark:text-[#9FB0CC]">
              {lang === 'fa' ? 'پورت / سرعت' : 'Port / Speed'}
            </div>
            <div className="mt-1.5 text-sm font-semibold font-mono tabular-nums" dir="ltr">
              {port} · {client.speedLimitMbps > 0 ? `${client.speedLimitMbps}M` : '∞'}
            </div>
          </div>
        </div>

        {/* Download Gate */}
        <section className="rounded-xl border border-slate-200 dark:border-[#233149] bg-white dark:bg-[#121B2E] p-5 flex flex-col sm:flex-row gap-6 items-center">
          <div className="flex-1 w-full">
            <div className="flex items-center gap-2 mb-2">
              <Lock className="w-4 h-4 text-teal-600 dark:text-[#3DD6C3]" />
              <h2 className="text-base font-semibold">
                {lang === 'fa' ? 'دریافت فایل کانفیگ' : 'Download Config File'}
              </h2>
            </div>
            <p className="text-xs text-slate-500 dark:text-[#9FB0CC] mb-4">
              {lang === 'fa'
                ? 'برای جلوگیری از دانلود بدون اجازه، رمز دانلود ۶ رقمی خود را وارد کنید.'
                : 'Enter your 6-digit download password to fetch your OpenVPN profile.'}
            </p>

            <form onSubmit={handleUnlockAndDownload} className="flex flex-col sm:flex-row gap-2.5">
              <input
                type="password"
                dir="ltr"
                value={passwordInput}
                onChange={(e) => setPasswordInput(e.target.value)}
                placeholder={lang === 'fa' ? 'رمز دانلود...' : 'Download password...'}
                className="flex-1 h-11 px-3.5 rounded-xl border border-slate-300 dark:border-[#233149] bg-slate-50 dark:bg-[#0B1220] text-sm font-mono focus:outline-none focus:border-teal-600 dark:focus:border-[#3DD6C3]"
              />
              <button
                type="submit"
                className="inline-flex items-center justify-center gap-2 h-11 px-5 rounded-xl bg-[#3DD6C3] hover:bg-[#2EC2B0] text-[#072320] font-semibold text-sm transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Download className="w-4 h-4" />
                {client.protocol === 'both'
                  ? lang === 'fa'
                    ? 'دانلود ZIP'
                    : 'Download ZIP'
                  : lang === 'fa'
                    ? 'دانلود .ovpn'
                    : 'Download .ovpn'}
              </button>
            </form>

            {error && (
              <div className="mt-3 flex items-center gap-2 text-xs text-red-600 dark:text-red-400">
                <ShieldAlert className="w-4 h-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            {unlocked && !error && (
              <div className="mt-4 space-y-2.5 animate-page-in">
                <p className="text-xs text-teal-700 dark:text-[#3DD6C3]">
                  {lang === 'fa' ? 'فایل کانفیگ آماده و دانلود شد.' : 'Configuration downloaded.'}
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                  <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-slate-50 dark:bg-[#0B1220] border border-slate-200 dark:border-[#233149]">
                    <span className="truncate font-mono" dir="ltr">
                      <span className="text-slate-500 dark:text-[#9FB0CC] me-1">User:</span>
                      {client.vpnUsername || client.name}
                    </span>
                    <button
                      type="button"
                      onClick={() => handleCopy('u', client.vpnUsername || client.name)}
                      className="p-1 text-slate-500 hover:text-teal-600 dark:hover:text-[#3DD6C3] cursor-pointer"
                    >
                      {copiedKey === 'u' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    </button>
                  </div>
                  {client.vpnPassword && (
                    <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-slate-50 dark:bg-[#0B1220] border border-slate-200 dark:border-[#233149]">
                      <span className="truncate font-mono text-teal-700 dark:text-[#3DD6C3]" dir="ltr">
                        <span className="text-slate-500 dark:text-[#9FB0CC] me-1">Pass:</span>
                        {client.vpnPassword}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleCopy('p', client.vpnPassword || '')}
                        className="p-1 text-slate-500 hover:text-teal-600 dark:hover:text-[#3DD6C3] cursor-pointer"
                      >
                        {copiedKey === 'p' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                      </button>
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>

          <div className="p-3 rounded-xl bg-white border border-slate-200 shrink-0">
            <QRCodeSVG value={subUrl} size={116} level="M" />
          </div>
        </section>

        {/* OS Connection Guide */}
        <section className="rounded-xl border border-slate-200 dark:border-[#233149] bg-white dark:bg-[#121B2E] p-5">
          <div className="flex items-center gap-2 mb-4">
            <Smartphone className="w-4 h-4 text-teal-600 dark:text-[#3DD6C3]" />
            <h2 className="text-base font-semibold">
              {lang === 'fa' ? 'راهنمای اتصال روی دستگاه شما' : 'Device Setup Guide'}
            </h2>
          </div>

          <div className="flex flex-wrap gap-2 mb-4">
            {(Object.keys(OS_GUIDES) as OsTab[]).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setOsTab(tab)}
                className={`px-3.5 py-2 rounded-lg text-xs font-medium border transition-colors cursor-pointer whitespace-nowrap ${
                  osTab === tab
                    ? 'bg-[#3DD6C3] border-[#3DD6C3] text-[#072320] font-semibold'
                    : 'border-slate-200 dark:border-[#233149] text-slate-600 dark:text-[#9FB0CC] hover:text-slate-900 dark:hover:text-[#E8EEF9]'
                }`}
              >
                {lang === 'fa' ? OS_GUIDES[tab].labelFa : OS_GUIDES[tab].labelEn}
              </button>
            ))}
          </div>

          <ol className="space-y-2 text-sm text-slate-700 dark:text-[#E8EEF9] list-decimal list-inside">
            {(lang === 'fa' ? OS_GUIDES[osTab].stepsFa : OS_GUIDES[osTab].stepsEn).map(
              (step, idx) => (
                <li key={idx} className="leading-relaxed">
                  {step}
                </li>
              ),
            )}
          </ol>
        </section>
      </main>

      <SignatureFooter lang={lang} />
    </div>
  );
}
