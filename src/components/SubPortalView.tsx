import { useState } from 'react';
import {
  ArrowRight,
  Check,
  Copy,
  Download,
  Moon,
  RefreshCw,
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
import { apiDownloadSubOvpn } from '../lib/api';

interface SubPortalViewProps {
  client: FarzadClient;
  settings: PanelSettings;
  nodes: FarzadNode[];
  sharedCerts: SharedCertificates;
  serverMode?: boolean;
  isDirectSubRoute?: boolean;
  onRefresh?: () => Promise<void> | void;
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
  serverMode = false,
  isDirectSubRoute = false,
  onRefresh,
  lang,
  theme,
  onToggleLang,
  onToggleTheme,
  onBack,
}: SubPortalViewProps) {
  const [downloading, setDownloading] = useState(false);
  const [downloaded, setDownloaded] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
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
  const usagePct =
    client.totalLimitGb > 0
      ? Math.min(100, Math.round((usedGb / client.totalLimitGb) * 100))
      : 0;
  const subUrl = `${resolvePortalBaseUrl(settings)}/${client.subToken}`;
  const isRevoked = client.status === 'revoked';

  const statusLabel = isRevoked
    ? lang === 'fa'
      ? 'تعلیق شده'
      : 'Suspended'
    : rem.expired
      ? lang === 'fa'
        ? 'منقضی شده'
        : 'Expired'
      : client.online
        ? lang === 'fa'
          ? 'آنلاین'
          : 'Online'
        : lang === 'fa'
          ? 'فعال'
          : 'Active';

  const statusColor =
    isRevoked || rem.expired
      ? 'text-red-600 dark:text-red-400'
      : client.online
        ? 'text-emerald-600 dark:text-emerald-400'
        : 'text-teal-700 dark:text-[var(--fz-acc)]';

  const handleDirectDownload = async () => {
    setError('');
    setDownloading(true);
    try {
      if (serverMode) {
        const fallbackName =
          client.protocol === 'both'
            ? `${client.name}-farzad.zip`
            : `${client.name}-${client.protocol}.ovpn`;
        await apiDownloadSubOvpn(client.subToken, fallbackName);
      } else {
        await downloadClientOvpnOrZip(settings, client, nodes, sharedCerts);
      }
      setDownloaded(true);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : lang === 'fa'
            ? 'خطا در دریافت فایل از سرور.'
            : 'Failed to download file from server.',
      );
    } finally {
      setDownloading(false);
    }
  };

  const handleRefreshClick = async () => {
    if (!onRefresh) return;
    setRefreshing(true);
    try {
      await onRefresh();
    } finally {
      setRefreshing(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#F4F7FB] dark:bg-[var(--fz-bg)] text-slate-900 dark:text-[var(--fz-text)]">
      <header className="w-full max-w-3xl mx-auto flex items-center justify-between gap-3 px-4 py-4">
        {!isDirectSubRoute ? (
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-slate-200 dark:border-[var(--fz-line)] bg-white dark:bg-[var(--fz-card)] text-xs font-medium text-slate-700 dark:text-[var(--fz-text)] hover:border-teal-500/60 dark:hover:border-[var(--fz-acc)]/60 cursor-pointer"
          >
            <ArrowRight className={`w-3.5 h-3.5 ${lang === 'en' ? 'rotate-180' : ''}`} />
            {lang === 'fa' ? 'بازگشت به پنل' : 'Back to panel'}
          </button>
        ) : (
          <span className="text-sm font-bold text-teal-600 dark:text-[var(--fz-acc)]">Farzad</span>
        )}

        <div className="flex items-center gap-2">
          {onRefresh && (
            <button
              type="button"
              onClick={handleRefreshClick}
              disabled={refreshing}
              className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-slate-200 dark:border-[var(--fz-line)] bg-white dark:bg-[var(--fz-card)] text-xs font-medium text-slate-700 dark:text-[var(--fz-text)] cursor-pointer disabled:opacity-60"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
              {lang === 'fa' ? 'به‌روزرسانی' : 'Refresh'}
            </button>
          )}
          <button
            type="button"
            onClick={onToggleLang}
            className="h-9 px-3 rounded-lg border border-slate-200 dark:border-[var(--fz-line)] bg-white dark:bg-[var(--fz-card)] text-xs font-medium text-slate-700 dark:text-[var(--fz-text)] cursor-pointer"
          >
            {lang === 'fa' ? 'English' : 'فارسی'}
          </button>
          <button
            type="button"
            onClick={onToggleTheme}
            className="w-9 h-9 inline-flex items-center justify-center rounded-lg border border-slate-200 dark:border-[var(--fz-line)] bg-white dark:bg-[var(--fz-card)] text-slate-600 dark:text-[var(--fz-mut)] cursor-pointer"
          >
            {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>
        </div>
      </header>

      <main className="flex-1 w-full max-w-3xl mx-auto px-4 pb-10 space-y-5">
        <div className="text-center py-2 space-y-1">
          <div className="text-2xl font-bold text-teal-600 dark:text-[var(--fz-acc)]">
            {client.displayName || client.name}
          </div>
          <p className="text-xs font-mono text-slate-500 dark:text-[var(--fz-mut)]" dir="ltr">
            {countryFlag(node?.countryCode || settings.countryCode || '')} {endpoint}:{port}
          </p>
          <div className={`inline-flex items-center gap-1.5 text-xs font-semibold ${statusColor}`}>
            <span
              className={`w-2 h-2 rounded-full ${
                isRevoked || rem.expired
                  ? 'bg-red-500'
                  : client.online
                    ? 'bg-emerald-500'
                    : 'bg-teal-500'
              }`}
            />
            {statusLabel}
          </div>
        </div>

        {/* Summary cards */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div className="rounded-xl border border-slate-200 dark:border-[var(--fz-line)] bg-white dark:bg-[var(--fz-card)] p-4">
            <div className="text-[11px] text-slate-500 dark:text-[var(--fz-mut)]">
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

          <div className="rounded-xl border border-slate-200 dark:border-[var(--fz-line)] bg-white dark:bg-[var(--fz-card)] p-4">
            <div className="text-[11px] text-slate-500 dark:text-[var(--fz-mut)]">
              {lang === 'fa' ? 'حجم مصرف‌شده' : 'Used Traffic'}
            </div>
            <div className="mt-1.5 text-sm font-semibold font-mono tabular-nums" dir="ltr">
              {usedGb.toFixed(2)} / {client.totalLimitGb > 0 ? `${client.totalLimitGb} GB` : '∞'}
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 dark:border-[var(--fz-line)] bg-white dark:bg-[var(--fz-card)] p-4">
            <div className="text-[11px] text-slate-500 dark:text-[var(--fz-mut)]">
              {lang === 'fa' ? 'پروتکل' : 'Protocol'}
            </div>
            <div className="mt-1.5 text-sm font-semibold font-mono uppercase" dir="ltr">
              {client.protocol}
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 dark:border-[var(--fz-line)] bg-white dark:bg-[var(--fz-card)] p-4">
            <div className="text-[11px] text-slate-500 dark:text-[var(--fz-mut)]">
              {lang === 'fa' ? 'پورت / سرعت' : 'Port / Speed'}
            </div>
            <div className="mt-1.5 text-sm font-semibold font-mono tabular-nums" dir="ltr">
              {port} · {client.speedLimitMbps > 0 ? `${client.speedLimitMbps}M` : '∞'}
            </div>
          </div>
        </div>

        {/* Traffic Breakdown & Bar */}
        <section className="rounded-xl border border-slate-200 dark:border-[var(--fz-line)] bg-white dark:bg-[var(--fz-card)] p-4 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 dark:text-[var(--fz-mut)]">
            <span>
              {lang === 'fa'
                ? `دانلود: ${client.downloadGb.toFixed(2)} GB · آپلود: ${client.uploadGb.toFixed(2)} GB`
                : `Down: ${client.downloadGb.toFixed(2)} GB · Up: ${client.uploadGb.toFixed(2)} GB`}
            </span>
            <span className="font-mono tabular-nums" dir="ltr">
              {client.totalLimitGb > 0 ? `${usagePct}%` : lang === 'fa' ? 'نامحدود' : 'Unlimited'}
            </span>
          </div>
          <div className="h-2 w-full rounded-full bg-slate-100 dark:bg-[var(--fz-bg)] overflow-hidden">
            <div
              className={`h-full rounded-full transition-all ${
                usagePct >= 90 ? 'bg-red-500' : usagePct >= 75 ? 'bg-[#F5B84B]' : 'bg-teal-600 dark:bg-[var(--fz-acc)]'
              }`}
              style={{ width: `${client.totalLimitGb > 0 ? Math.max(2, usagePct) : 100}%` }}
            />
          </div>
        </section>

        {/* Direct Download (No Password Prompt) */}
        <section className="rounded-xl border border-slate-200 dark:border-[var(--fz-line)] bg-white dark:bg-[var(--fz-card)] p-5 flex flex-col sm:flex-row gap-6 items-center">
          <div className="flex-1 w-full space-y-3.5">
            <div>
              <h2 className="text-base font-semibold">
                {lang === 'fa' ? 'دریافت مستقیم فایل کانفیگ' : 'Download Config File'}
              </h2>
              <p className="mt-1 text-xs text-slate-500 dark:text-[var(--fz-mut)]">
                {lang === 'fa'
                  ? 'بدون نیاز به رمز دانلود؛ مستقیم فایل OpenVPN خود را دریافت و داخل برنامه ایمپورت کنید.'
                  : 'Download your signed OpenVPN profile directly without a download password.'}
              </p>
            </div>

            <button
              type="button"
              disabled={downloading || isRevoked}
              onClick={handleDirectDownload}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-2 h-11 px-6 rounded-xl bg-[var(--fz-acc)] hover:bg-[var(--fz-acc2)] disabled:opacity-60 text-[var(--fz-on)] font-semibold text-sm transition-colors cursor-pointer"
            >
              <Download className="w-4 h-4" />
              {downloading
                ? lang === 'fa'
                  ? 'در حال آماده‌سازی...'
                  : 'Preparing...'
                : client.protocol === 'both'
                  ? lang === 'fa'
                    ? 'دانلود ZIP (UDP + TCP)'
                    : 'Download ZIP (UDP + TCP)'
                  : lang === 'fa'
                    ? 'دانلود فایل .ovpn'
                    : 'Download .ovpn'}
            </button>

            {error && (
              <div className="flex items-center gap-2 text-xs text-red-600 dark:text-red-400">
                <ShieldAlert className="w-4 h-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            {downloaded && !error && (
              <p className="text-xs text-teal-700 dark:text-[var(--fz-acc)]">
                {lang === 'fa' ? 'فایل کانفیگ دانلود شد.' : 'Configuration downloaded.'}
              </p>
            )}

            {/* OpenVPN App Credentials (reference only for OpenVPN app) */}
            {(client.vpnUsername || client.vpnPassword) && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1 text-xs">
                <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-slate-50 dark:bg-[var(--fz-bg)] border border-slate-200 dark:border-[var(--fz-line)]">
                  <span className="truncate font-mono" dir="ltr">
                    <span className="text-slate-500 dark:text-[var(--fz-mut)] me-1">User:</span>
                    {client.vpnUsername || client.name}
                  </span>
                  <button
                    type="button"
                    onClick={() => handleCopy('u', client.vpnUsername || client.name)}
                    className="p-1 text-slate-500 hover:text-teal-600 dark:hover:text-[var(--fz-acc)] cursor-pointer"
                  >
                    {copiedKey === 'u' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  </button>
                </div>
                {client.vpnPassword && (
                  <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-slate-50 dark:bg-[var(--fz-bg)] border border-slate-200 dark:border-[var(--fz-line)]">
                    <span className="truncate font-mono text-teal-700 dark:text-[var(--fz-acc)]" dir="ltr">
                      <span className="text-slate-500 dark:text-[var(--fz-mut)] me-1">Pass:</span>
                      {client.vpnPassword}
                    </span>
                    <button
                      type="button"
                      onClick={() => handleCopy('p', client.vpnPassword || '')}
                      className="p-1 text-slate-500 hover:text-teal-600 dark:hover:text-[var(--fz-acc)] cursor-pointer"
                    >
                      {copiedKey === 'p' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="p-3 rounded-xl bg-white border border-slate-200 shrink-0">
            <QRCodeSVG value={subUrl} size={116} level="M" />
          </div>
        </section>

        {/* OS Connection Guide */}
        <section className="rounded-xl border border-slate-200 dark:border-[var(--fz-line)] bg-white dark:bg-[var(--fz-card)] p-5">
          <div className="flex items-center gap-2 mb-4">
            <Smartphone className="w-4 h-4 text-teal-600 dark:text-[var(--fz-acc)]" />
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
                    ? 'bg-[var(--fz-acc)] border-[var(--fz-acc)] text-[var(--fz-on)] font-semibold'
                    : 'border-slate-200 dark:border-[var(--fz-line)] text-slate-600 dark:text-[var(--fz-mut)] hover:text-slate-900 dark:hover:text-[var(--fz-text)]'
                }`}
              >
                {lang === 'fa' ? OS_GUIDES[tab].labelFa : OS_GUIDES[tab].labelEn}
              </button>
            ))}
          </div>

          <ol className="space-y-2 text-sm text-slate-700 dark:text-[var(--fz-text)] list-decimal list-inside">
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
