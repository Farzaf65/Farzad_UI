import { useMemo, useState } from 'react';
import {
  Ban,
  Check,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  Pencil,
  Plus,
  QrCode,
  RefreshCw,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import {
  countryFlag,
  DurationUnit,
  FarzadClient,
  FarzadNode,
  Lang,
  PanelSettings,
  SharedCertificates,
} from '../types/farzad';
import {
  downloadClientOvpnOrZip,
  generateVlessLink,
  getClientStatusLabel,
  getRemainingInfo,
  resolveClientEndpoint,
  resolveClientPort,
  resolvePortalBaseUrl,
} from '../lib/farzadGenerators';
import { copyToClipboard } from '../lib/download';
import { apiDownloadClientOvpn } from '../lib/api';

export interface RenewPayload {
  mode: 'add' | 'sub' | 'unlimited';
  timeAmount: number;
  timeUnit: DurationUnit;
  volumeGb: number;
}

interface ClientsViewProps {
  clients: FarzadClient[];
  nodes: FarzadNode[];
  settings: PanelSettings;
  sharedCerts: SharedCertificates;
  serverMode?: boolean;
  onNotify?: (msg: string) => void;
  lang: Lang;
  onCreateNew: () => void;
  onEdit: (client: FarzadClient) => void;
  onDelete: (uid: string) => void;
  onToggleRevoke: (uid: string) => void;
  onQuickRenew: (uid: string, payload: RenewPayload) => void;
  onRegenPassword: (uid: string) => void;
  onRegenVpnPassword: (uid: string) => void;
  onRegenSubToken: (uid: string) => void;
  onOpenPortal: (client: FarzadClient) => void;
  onImportExisting: (rawNames: string) => number;
}

export function ClientsView({
  clients,
  nodes,
  settings,
  sharedCerts,
  serverMode = false,
  onNotify,
  lang,
  onCreateNew,
  onEdit,
  onDelete,
  onToggleRevoke,
  onQuickRenew,
  onRegenPassword,
  onRegenVpnPassword,
  onRegenSubToken,
  onOpenPortal,
  onImportExisting,
}: ClientsViewProps) {
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<'all' | 'active' | 'online' | 'expiring'>('all');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [qrClient, setQrClient] = useState<FarzadClient | null>(null);
  const [qrMode, setQrMode] = useState<'sub' | 'vless'>('sub');
  const [confirmDeleteUid, setConfirmDeleteUid] = useState<string | null>(null);
  const [renewOpenUid, setRenewOpenUid] = useState<string | null>(null);
  const [renewMode, setRenewMode] = useState<'add' | 'sub'>('add');
  const [renewAmount, setRenewAmount] = useState(30);
  const [renewUnit, setRenewUnit] = useState<DurationUnit>('days');
  const [renewVolumeGb, setRenewVolumeGb] = useState(0);
  const [importOpen, setImportOpen] = useState(false);
  const [importText, setImportText] = useState('');
  const [importResult, setImportResult] = useState('');

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return clients.filter((c) => {
      const matchQuery =
        !q || c.name.toLowerCase().includes(q) || String(c.port).includes(q);
      if (!matchQuery) return false;
      if (filter === 'online') return c.status === 'active' && c.online;
      if (filter === 'active') return getClientStatusLabel(c, lang).key === 'active';
      if (filter === 'expiring') {
        const k = getClientStatusLabel(c, lang).key;
        return k === 'expiring' || k === 'expired';
      }
      return true;
    });
  }, [clients, search, filter, lang]);

  const handleCopy = async (key: string, text: string) => {
    const ok = await copyToClipboard(text);
    if (ok) {
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey(null), 1500);
    }
  };

  const handleDownloadFile = async (client: FarzadClient) => {
    const fallbackName =
      client.protocol === 'both'
        ? `${client.name}-farzad.zip`
        : `${client.name}-${client.protocol}.ovpn`;
    if (serverMode) {
      try {
        await apiDownloadClientOvpn(client.uid, fallbackName);
        onNotify?.(lang === 'fa' ? 'فایل واقعی OpenVPN دانلود شد.' : 'OpenVPN profile downloaded.');
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Download failed';
        onNotify?.(
          lang === 'fa' ? `خطا در ساخت/دانلود فایل: ${msg}` : `Failed to download: ${msg}`,
        );
      }
      return;
    }
    await downloadClientOvpnOrZip(settings, client, nodes, sharedCerts);
  };

  const handleImportSubmit = () => {
    const count = onImportExisting(importText);
    setImportResult(
      lang === 'fa'
        ? `${count} کاربر جدید از فهرست openvpn-install وارد شد.`
        : `Imported ${count} new users from openvpn-install list.`,
    );
    setImportText('');
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-[var(--fz-text)]">
          {lang === 'fa' ? 'کاربران' : 'Users'}
        </h1>
        <button
          type="button"
          onClick={() => {
            setImportResult('');
            setImportOpen(true);
          }}
          className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-xl border border-slate-200 dark:border-[var(--fz-line)] bg-white dark:bg-[var(--fz-card)] text-xs font-medium text-slate-700 dark:text-[var(--fz-text)] hover:border-teal-500/60 dark:hover:border-[var(--fz-acc)]/60 cursor-pointer whitespace-nowrap"
        >
          <Upload className="w-3.5 h-3.5" />
          {lang === 'fa' ? 'ورود کاربران موجود' : 'Import existing'}
        </button>
      </div>

      {/* Big primary create button matching mockup */}
      <button
        type="button"
        onClick={onCreateNew}
        className="w-full h-12 rounded-xl bg-[var(--fz-acc)] hover:bg-[var(--fz-acc2)] text-[var(--fz-on)] font-bold text-sm inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
      >
        <Plus className="w-4 h-4 stroke-[2.5]" />
        {lang === 'fa' ? 'کاربر جدید' : 'New User'}
      </button>

      {/* Search + Filters */}
      <div className="flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 dark:text-[var(--fz-mut)] absolute top-1/2 -translate-y-1/2 start-3.5 pointer-events-none" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={lang === 'fa' ? 'جستجو بر اساس نام یا پورت...' : 'Search by name or port...'}
            className="w-full h-11 ps-10 pe-3.5 rounded-xl border border-slate-200 dark:border-[var(--fz-line)] bg-white dark:bg-[var(--fz-bg)] text-sm text-slate-900 dark:text-[var(--fz-text)] focus:outline-none focus:border-teal-600 dark:focus:border-[var(--fz-acc)]"
          />
        </div>

        <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
          {(
            [
              { id: 'all', fa: 'همه', en: 'All' },
              { id: 'active', fa: 'فعال', en: 'Active' },
              { id: 'online', fa: 'آنلاین', en: 'Online' },
              { id: 'expiring', fa: 'رو به پایان', en: 'Expiring' },
            ] as const
          ).map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setFilter(f.id)}
              className={`h-11 px-3.5 rounded-xl border text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                filter === f.id
                  ? 'border-teal-600 dark:border-[var(--fz-acc)] bg-teal-50 dark:bg-[var(--fz-acc)]/15 text-teal-800 dark:text-[var(--fz-acc)]'
                  : 'border-slate-200 dark:border-[var(--fz-line)] bg-white dark:bg-[var(--fz-card)] text-slate-600 dark:text-[var(--fz-mut)]'
              }`}
            >
              {lang === 'fa' ? f.fa : f.en}
            </button>
          ))}
        </div>
      </div>

      {/* Cards list matching screenshot */}
      <div className="space-y-3">
        {filtered.map((client) => {
          const status = getClientStatusLabel(client, lang);
          const rem = getRemainingInfo(client.expiresAt);
          const node = nodes.find((n) => n.id === client.nodeId);
          const endpoint = resolveClientEndpoint(client, settings, nodes);
          const port = resolveClientPort(
            client,
            settings,
            client.protocol === 'tcp' ? 'tcp' : 'udp',
          );
          const usedGb = client.downloadGb + client.uploadGb;
          const subUrl = `${resolvePortalBaseUrl(settings)}/${client.subToken}`;
          const isRenewing = renewOpenUid === client.uid;
          const isConfirmingDel = confirmDeleteUid === client.uid;

          return (
            <article
              key={client.uid}
              className="rounded-xl border border-slate-200 dark:border-[var(--fz-line)] bg-white dark:bg-[var(--fz-card)] p-4 sm:p-5 space-y-3.5"
            >
              {/* Top row: name + meta + status */}
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-base font-bold text-slate-900 dark:text-[var(--fz-text)]">
                      {client.displayName || client.name}
                    </h2>
                    {client.displayName && client.displayName !== client.name && (
                      <span className="text-[11px] font-mono text-slate-400 dark:text-[var(--fz-mut)]" dir="ltr">
                        ({client.name})
                      </span>
                    )}
                    <span className="text-[11px] font-mono text-slate-500 dark:text-[var(--fz-mut)] tabular-nums" dir="ltr">
                      #{client.id}
                    </span>
                    <span className="text-[11px] font-mono uppercase text-slate-600 dark:text-[var(--fz-mut)] px-2 py-0.5 rounded-md bg-slate-100 dark:bg-[var(--fz-bg)]" dir="ltr">
                      {client.protocol} · {port}
                    </span>
                    <span className="text-[11px] text-slate-600 dark:text-[var(--fz-mut)] inline-flex items-center gap-1" dir="ltr">
                      {countryFlag(node?.countryCode || settings.countryCode || '')}
                      <span className="font-mono">{endpoint}</span>
                    </span>
                    <span className="text-[11px] font-mono text-slate-500 dark:text-[var(--fz-mut)]" dir="ltr">
                      DNS: {client.primaryDns || settings.dns || '1.1.1.1'}
                    </span>
                  </div>
                  <p className="mt-1.5 text-xs text-slate-500 dark:text-[var(--fz-mut)] tabular-nums">
                    {lang === 'fa'
                      ? `${usedGb.toFixed(1)} از ${client.totalLimitGb > 0 ? `${client.totalLimitGb} گیگ` : 'نامحدود'} · ${
                          rem.unlimited
                            ? 'زمان نامحدود'
                            : rem.expired
                              ? 'منقضی شده'
                              : `${rem.days} روز باقی‌مانده`
                        }`
                      : `${usedGb.toFixed(1)} / ${client.totalLimitGb > 0 ? `${client.totalLimitGb} GB` : 'Unlimited'} · ${
                          rem.unlimited
                            ? 'Unlimited time'
                            : rem.expired
                              ? 'Expired'
                              : `${rem.days}d remaining`
                        }`}
                  </p>
                </div>

                <span
                  className={`inline-flex items-center gap-1.5 text-xs font-semibold whitespace-nowrap ${
                    status.key === 'active'
                      ? 'text-teal-700 dark:text-[var(--fz-acc)]'
                      : status.key === 'expiring'
                        ? 'text-[#D99116] dark:text-[#F5B84B]'
                        : 'text-red-600 dark:text-red-400'
                  }`}
                >
                  <span
                    className={`w-2 h-2 rounded-full ${
                      status.key === 'active'
                        ? 'bg-teal-600 dark:bg-[var(--fz-acc)]'
                        : status.key === 'expiring'
                          ? 'bg-[#F5B84B]'
                          : 'bg-red-500'
                    }`}
                  />
                  {status.label}
                </span>
              </div>

              {/* Progress bar */}
              <div className="h-1.5 w-full rounded-full bg-slate-100 dark:bg-[var(--fz-bg)] overflow-hidden">
                <div
                  className={`h-full rounded-full transition-all ${
                    status.key === 'expiring'
                      ? 'bg-[#F5B84B]'
                      : status.key === 'expired' || status.key === 'revoked'
                        ? 'bg-red-500'
                        : 'bg-teal-600 dark:bg-[var(--fz-acc)]'
                  }`}
                  style={{ width: `${rem.progressPct}%` }}
                />
              </div>

              {/* OpenVPN App Credentials (Username + Password) */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-2.5 text-xs">
                <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-slate-50 dark:bg-[var(--fz-bg)] border border-slate-200/80 dark:border-[var(--fz-line)]/80">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="text-slate-500 dark:text-[var(--fz-mut)] shrink-0">
                      {lang === 'fa' ? 'کاربر OpenVPN:' : 'VPN User:'}
                    </span>
                    <span className="font-mono font-semibold text-slate-900 dark:text-[var(--fz-text)] truncate" dir="ltr">
                      {client.vpnUsername || client.name}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleCopy(`vu-${client.uid}`, client.vpnUsername || client.name)}
                    className="p-1.5 rounded-md hover:bg-slate-200/70 dark:hover:bg-[var(--fz-soft)] text-slate-600 dark:text-[var(--fz-mut)] cursor-pointer shrink-0"
                    title={lang === 'fa' ? 'کپی نام کاربری' : 'Copy username'}
                  >
                    {copiedKey === `vu-${client.uid}` ? (
                      <Check className="w-3.5 h-3.5 text-teal-600 dark:text-[var(--fz-acc)]" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                  </button>
                </div>

                <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-slate-50 dark:bg-[var(--fz-bg)] border border-slate-200/80 dark:border-[var(--fz-line)]/80">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="text-slate-500 dark:text-[var(--fz-mut)] shrink-0">
                      {lang === 'fa' ? 'رمز OpenVPN:' : 'VPN Pass:'}
                    </span>
                    <span className="font-mono font-semibold text-teal-700 dark:text-[var(--fz-acc)] truncate" dir="ltr">
                      {client.vpnPassword || '—'}
                    </span>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    {client.vpnPassword && (
                      <button
                        type="button"
                        onClick={() => handleCopy(`vp-${client.uid}`, client.vpnPassword || '')}
                        className="p-1.5 rounded-md hover:bg-slate-200/70 dark:hover:bg-[var(--fz-soft)] text-slate-600 dark:text-[var(--fz-mut)] cursor-pointer"
                        title={lang === 'fa' ? 'کپی رمز برنامه' : 'Copy VPN password'}
                      >
                        {copiedKey === `vp-${client.uid}` ? (
                          <Check className="w-3.5 h-3.5 text-teal-600 dark:text-[var(--fz-acc)]" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => onRegenVpnPassword(client.uid)}
                      className="p-1.5 rounded-md hover:bg-slate-200/70 dark:hover:bg-[var(--fz-soft)] text-slate-600 dark:text-[var(--fz-mut)] cursor-pointer"
                      title={lang === 'fa' ? 'تغییر رمز برنامه' : 'Regenerate VPN password'}
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>

              {/* Direct Subscription link (no download password required) */}
              <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-slate-50 dark:bg-[var(--fz-bg)] border border-slate-200/80 dark:border-[var(--fz-line)]/80 text-xs">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="text-slate-500 dark:text-[var(--fz-mut)] shrink-0">
                    {lang === 'fa' ? 'لینک ساب:' : 'Sub Link:'}
                  </span>
                  <span className="font-mono text-[11px] text-slate-700 dark:text-[var(--fz-text)] truncate" dir="ltr">
                    {subUrl}
                  </span>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => handleCopy(`sub-${client.uid}`, subUrl)}
                    className="p-1.5 rounded-md hover:bg-slate-200/70 dark:hover:bg-[var(--fz-soft)] text-slate-600 dark:text-[var(--fz-mut)] cursor-pointer"
                    title={lang === 'fa' ? 'کپی لینک' : 'Copy link'}
                  >
                    {copiedKey === `sub-${client.uid}` ? (
                      <Check className="w-3.5 h-3.5 text-teal-600 dark:text-[var(--fz-acc)]" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => onOpenPortal(client)}
                    className="p-1.5 rounded-md hover:bg-slate-200/70 dark:hover:bg-[var(--fz-soft)] text-teal-600 dark:text-[var(--fz-acc)] cursor-pointer"
                    title={lang === 'fa' ? 'باز کردن پورتال کاربر' : 'Open user portal'}
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onRegenSubToken(client.uid)}
                    className="p-1.5 rounded-md hover:bg-slate-200/70 dark:hover:bg-[var(--fz-soft)] text-slate-600 dark:text-[var(--fz-mut)] cursor-pointer"
                    title={lang === 'fa' ? 'تغییر توکن لینک' : 'Regenerate link'}
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              {/* Action buttons matching mockup + quick renew / edit / delete */}
              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setQrClient(client);
                      setQrMode('sub');
                    }}
                    className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg border border-slate-200 dark:border-[var(--fz-line)] bg-slate-50 dark:bg-[var(--fz-side)] text-xs font-semibold text-slate-800 dark:text-[var(--fz-text)] hover:border-teal-500/60 dark:hover:border-[var(--fz-acc)]/60 cursor-pointer"
                  >
                    <QrCode className="w-3.5 h-3.5" />
                    QR
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDownloadFile(client)}
                    className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg border border-slate-200 dark:border-[var(--fz-line)] bg-slate-50 dark:bg-[var(--fz-side)] text-xs font-semibold text-slate-800 dark:text-[var(--fz-text)] hover:border-teal-500/60 dark:hover:border-[var(--fz-acc)]/60 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    {lang === 'fa' ? 'فایل' : 'File'}
                  </button>
                  <button
                    type="button"
                    onClick={() => onOpenPortal(client)}
                    className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg border border-slate-200 dark:border-[var(--fz-line)] bg-slate-50 dark:bg-[var(--fz-side)] text-xs font-semibold text-slate-800 dark:text-[var(--fz-text)] hover:border-teal-500/60 dark:hover:border-[var(--fz-acc)]/60 cursor-pointer"
                  >
                    {lang === 'fa' ? 'لینک' : 'Link'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setRenewOpenUid(isRenewing ? null : client.uid)}
                    className="inline-flex items-center gap-1 h-9 px-3 rounded-lg border border-teal-500/40 dark:border-[var(--fz-acc)]/40 text-xs font-medium text-teal-700 dark:text-[var(--fz-acc)] hover:bg-teal-50 dark:hover-[var(--fz-acc)]/10 cursor-pointer"
                  >
                    {lang === 'fa' ? '+ تمدید' : '+ Renew'}
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onToggleRevoke(client.uid)}
                    className={`inline-flex items-center gap-1 h-9 px-3 rounded-lg border text-xs font-medium cursor-pointer ${
                      client.status === 'revoked'
                        ? 'border-teal-500/40 dark:border-[var(--fz-acc)]/40 text-teal-700 dark:text-[var(--fz-acc)] hover:bg-teal-50 dark:hover:bg-[var(--fz-acc)]/10'
                        : 'border-slate-200 dark:border-[var(--fz-line)] text-amber-700 dark:text-[#F5B84B] hover:bg-amber-50 dark:hover:bg-[#F5B84B]/10'
                    }`}
                  >
                    {client.status === 'revoked' ? (
                      <>
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        {lang === 'fa' ? 'فعال‌سازی' : 'Activate'}
                      </>
                    ) : (
                      <>
                        <Ban className="w-3.5 h-3.5" />
                        {lang === 'fa' ? 'تعلیق' : 'Suspend'}
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => onEdit(client)}
                    className="inline-flex items-center gap-1 h-9 px-3 rounded-lg border border-slate-200 dark:border-[var(--fz-line)] text-xs font-medium text-slate-700 dark:text-[var(--fz-mut)] hover:text-slate-900 dark:hover:text-[var(--fz-text)] cursor-pointer"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                    {lang === 'fa' ? 'ویرایش' : 'Edit'}
                  </button>

                  {isConfirmingDel ? (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          onDelete(client.uid);
                          setConfirmDeleteUid(null);
                        }}
                        className="h-9 px-3 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-semibold cursor-pointer"
                      >
                        {lang === 'fa' ? 'تأیید حذف' : 'Confirm'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteUid(null)}
                        className="h-9 px-2.5 rounded-lg border border-slate-200 dark:border-[var(--fz-line)] text-xs text-slate-600 dark:text-[var(--fz-mut)] cursor-pointer"
                      >
                        {lang === 'fa' ? 'لغو' : 'No'}
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteUid(client.uid)}
                      className="inline-flex items-center gap-1 h-9 px-3 rounded-lg border border-slate-200 dark:border-[var(--fz-line)] text-xs font-medium text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-500/10 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      {lang === 'fa' ? 'حذف' : 'Delete'}
                    </button>
                  )}
                </div>
              </div>

              {/* Inline Renew / Adjust Duration & Volume */}
              {isRenewing && (
                <div className="space-y-3 pt-3 border-t border-slate-100 dark:border-[var(--fz-line)] animate-page-in">
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="inline-flex rounded-lg border border-slate-300 dark:border-[var(--fz-line)] p-0.5 bg-slate-50 dark:bg-[var(--fz-bg)]">
                      <button
                        type="button"
                        onClick={() => setRenewMode('add')}
                        className={`h-8 px-3 rounded-md text-xs font-semibold cursor-pointer ${
                          renewMode === 'add'
                            ? 'bg-[var(--fz-acc)] text-[var(--fz-on)]'
                            : 'text-slate-600 dark:text-[var(--fz-mut)]'
                        }`}
                      >
                        {lang === 'fa' ? 'افزایش (+)' : 'Add (+)'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setRenewMode('sub')}
                        className={`h-8 px-3 rounded-md text-xs font-semibold cursor-pointer ${
                          renewMode === 'sub'
                            ? 'bg-red-500 text-white'
                            : 'text-slate-600 dark:text-[var(--fz-mut)]'
                        }`}
                      >
                        {lang === 'fa' ? 'کسر (-)' : 'Deduct (-)'}
                      </button>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <span className="text-[11px] text-slate-500 dark:text-[var(--fz-mut)]">
                        {lang === 'fa' ? 'زمان:' : 'Time:'}
                      </span>
                      <input
                        type="number"
                        min={0}
                        dir="ltr"
                        value={renewAmount}
                        onChange={(e) => setRenewAmount(Math.max(0, Number(e.target.value) || 0))}
                        className="w-16 h-9 px-2 rounded-lg border border-slate-300 dark:border-[var(--fz-line)] bg-slate-50 dark:bg-[var(--fz-bg)] text-xs font-mono tabular-nums"
                      />
                      <select
                        value={renewUnit}
                        onChange={(e) => setRenewUnit(e.target.value as DurationUnit)}
                        className="h-9 px-2 rounded-lg border border-slate-300 dark:border-[var(--fz-line)] bg-slate-50 dark:bg-[var(--fz-bg)] text-xs"
                      >
                        <option value="minutes">{lang === 'fa' ? 'دقیقه' : 'Min'}</option>
                        <option value="hours">{lang === 'fa' ? 'ساعت' : 'Hr'}</option>
                        <option value="days">{lang === 'fa' ? 'روز' : 'Days'}</option>
                      </select>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <span className="text-[11px] text-slate-500 dark:text-[var(--fz-mut)]">
                        {lang === 'fa' ? 'حجم (GB):' : 'GB:'}
                      </span>
                      <input
                        type="number"
                        min={0}
                        dir="ltr"
                        value={renewVolumeGb}
                        onChange={(e) => setRenewVolumeGb(Math.max(0, Number(e.target.value) || 0))}
                        className="w-16 h-9 px-2 rounded-lg border border-slate-300 dark:border-[var(--fz-line)] bg-slate-50 dark:bg-[var(--fz-bg)] text-xs font-mono tabular-nums"
                      />
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        onQuickRenew(client.uid, {
                          mode: renewMode,
                          timeAmount: renewAmount,
                          timeUnit: renewUnit,
                          volumeGb: renewVolumeGb,
                        });
                        setRenewOpenUid(null);
                      }}
                      className={`h-9 px-4 rounded-lg text-xs font-semibold cursor-pointer ${
                        renewMode === 'sub'
                          ? 'bg-red-600 hover:bg-red-700 text-white'
                          : 'bg-[var(--fz-acc)] hover:bg-[var(--fz-acc2)] text-[var(--fz-on)]'
                      }`}
                    >
                      {renewMode === 'sub'
                        ? lang === 'fa'
                          ? 'اعمال کسر'
                          : 'Apply Deduction'
                        : lang === 'fa'
                          ? 'اعمال افزایش'
                          : 'Apply Renewal'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onQuickRenew(client.uid, {
                          mode: 'unlimited',
                          timeAmount: 0,
                          timeUnit: 'days',
                          volumeGb: 0,
                        });
                        setRenewOpenUid(null);
                      }}
                      className="h-9 px-3 rounded-lg border border-slate-300 dark:border-[var(--fz-line)] text-xs font-medium text-slate-700 dark:text-[var(--fz-text)] cursor-pointer"
                    >
                      {lang === 'fa' ? 'نامحدود کردن' : 'Make Unlimited'}
                    </button>
                    <button
                      type="button"
                      onClick={() => onOpenPortal(client)}
                      className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-teal-500/40 dark:border-[var(--fz-acc)]/40 text-xs font-medium text-teal-700 dark:text-[var(--fz-acc)] cursor-pointer"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      {lang === 'fa' ? 'باز کردن لینک ساب' : 'Open Sub Link'}
                    </button>
                  </div>
                </div>
              )}
            </article>
          );
        })}

        {filtered.length === 0 && (
          <div className="rounded-xl border border-slate-200 dark:border-[var(--fz-line)] bg-white dark:bg-[var(--fz-card)] p-10 text-center text-sm text-slate-500 dark:text-[var(--fz-mut)]">
            {lang === 'fa' ? 'کاربری با این مشخصات پیدا نشد.' : 'No users match your filter.'}
          </div>
        )}
      </div>

      {/* QR Modal */}
      {qrClient && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/65 backdrop-blur-[3px] animate-backdrop-in"
          onClick={() => setQrClient(null)}
        >
          <div
            className="w-full max-w-[360px] rounded-2xl border border-slate-200 dark:border-[var(--fz-line)] bg-white dark:bg-[var(--fz-side)] p-6 text-center space-y-4 animate-modal-in"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold font-mono" dir="ltr">
                {qrClient.name}
              </h3>
              <button
                type="button"
                onClick={() => setQrClient(null)}
                className="w-8 h-8 inline-flex items-center justify-center rounded-lg text-slate-500 dark:text-[var(--fz-mut)] hover:bg-slate-100 dark:hover:bg-[var(--fz-soft)] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setQrMode('sub')}
                className={`h-9 rounded-lg text-xs font-semibold border cursor-pointer ${
                  qrMode === 'sub'
                    ? 'bg-[var(--fz-acc)] border-[var(--fz-acc)] text-[var(--fz-on)]'
                    : 'border-slate-200 dark:border-[var(--fz-line)] text-slate-600 dark:text-[var(--fz-mut)]'
                }`}
              >
                {lang === 'fa' ? 'لینک ساب OpenVPN' : 'OpenVPN Sub'}
              </button>
              <button
                type="button"
                onClick={() => setQrMode('vless')}
                className={`h-9 rounded-lg text-xs font-semibold border cursor-pointer ${
                  qrMode === 'vless'
                    ? 'bg-[var(--fz-acc)] border-[var(--fz-acc)] text-[var(--fz-on)]'
                    : 'border-slate-200 dark:border-[var(--fz-line)] text-slate-600 dark:text-[var(--fz-mut)]'
                }`}
              >
                VLESS Reality
              </button>
            </div>

            <div className="inline-flex p-4 rounded-xl bg-white border border-slate-200">
              <QRCodeSVG
                value={
                  qrMode === 'sub'
                    ? `${resolvePortalBaseUrl(settings)}/${qrClient.subToken}`
                    : generateVlessLink(settings, qrClient)
                }
                size={196}
                level="M"
              />
            </div>

            <p className="text-[11px] font-mono text-slate-500 dark:text-[var(--fz-mut)] break-all" dir="ltr">
              {qrMode === 'sub'
                ? `${resolvePortalBaseUrl(settings)}/${qrClient.subToken}`
                : generateVlessLink(settings, qrClient)}
            </p>

            <button
              type="button"
              onClick={() =>
                handleCopy(
                  'qr-copy',
                  qrMode === 'sub'
                    ? `${resolvePortalBaseUrl(settings)}/${qrClient.subToken}`
                    : generateVlessLink(settings, qrClient),
                )
              }
              className="w-full h-10 rounded-xl bg-[var(--fz-acc)] hover:bg-[var(--fz-acc2)] text-[var(--fz-on)] text-sm font-semibold cursor-pointer"
            >
              {copiedKey === 'qr-copy'
                ? lang === 'fa'
                  ? 'کپی شد!'
                  : 'Copied!'
                : lang === 'fa'
                  ? 'کپی لینک'
                  : 'Copy Link'}
            </button>
          </div>
        </div>
      )}

      {/* Import Existing (openvpn-install) Modal */}
      {importOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/65 backdrop-blur-[3px] animate-backdrop-in"
          onClick={() => setImportOpen(false)}
        >
          <div
            className="w-full max-w-[440px] rounded-2xl border border-slate-200 dark:border-[var(--fz-line)] bg-white dark:bg-[var(--fz-side)] p-6 space-y-4 animate-modal-in"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold">
                {lang === 'fa' ? 'ورود کاربران موجود (openvpn-install)' : 'Import Existing Users'}
              </h3>
              <button
                type="button"
                onClick={() => setImportOpen(false)}
                className="w-8 h-8 inline-flex items-center justify-center rounded-lg text-slate-500 dark:text-[var(--fz-mut)] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-slate-500 dark:text-[var(--fz-mut)] leading-relaxed">
              {lang === 'fa'
                ? 'نام کاربران قبلی (هر کدام در یک خط یا با کاما) را وارد کنید تا با حفظ وضعیت بدون تغییر کلیدها به لیست اضافه شوند.'
                : 'Paste existing client names (one per line or comma-separated) to add them without regenerating keys.'}
            </p>
            <textarea
              dir="ltr"
              rows={5}
              value={importText}
              onChange={(e) => setImportText(e.target.value)}
              placeholder={'ali-old\nmehdi\nmaryam'}
              className="w-full p-3 rounded-xl border border-slate-300 dark:border-[var(--fz-line)] bg-slate-50 dark:bg-[var(--fz-bg)] text-sm font-mono focus:outline-none focus:border-teal-600 dark:focus:border-[var(--fz-acc)]"
            />
            {importResult && (
              <p className="text-xs text-teal-700 dark:text-[var(--fz-acc)]">{importResult}</p>
            )}
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setImportOpen(false)}
                className="h-10 px-4 rounded-xl border border-slate-300 dark:border-[var(--fz-line)] text-xs font-medium cursor-pointer"
              >
                {lang === 'fa' ? 'بستن' : 'Close'}
              </button>
              <button
                type="button"
                onClick={handleImportSubmit}
                className="h-10 px-4 rounded-xl bg-[var(--fz-acc)] hover:bg-[var(--fz-acc2)] text-[var(--fz-on)] text-xs font-semibold cursor-pointer"
              >
                {lang === 'fa' ? 'افزودن کاربران' : 'Import'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
