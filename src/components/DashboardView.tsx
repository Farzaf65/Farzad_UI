import {
  Activity,
  ArrowUpRight,
  HardDrive,
  Plus,
  Server,
  ShieldCheck,
  Users,
  Wifi,
} from 'lucide-react';
import {
  countryFlag,
  FarzadClient,
  FarzadNode,
  Lang,
  NavKey,
  PanelSettings,
} from '../types/farzad';
import {
  getClientStatusLabel,
  getRemainingInfo,
  resolveClientEndpoint,
  resolvePanelUrl,
} from '../lib/farzadGenerators';

import { ServerMetrics } from '../lib/api';

interface DashboardViewProps {
  clients: FarzadClient[];
  nodes: FarzadNode[];
  settings: PanelSettings;
  metrics?: ServerMetrics | null;
  lang: Lang;
  onNavigate: (nav: NavKey) => void;
  onCreateClient: () => void;
}

export function DashboardView({
  clients,
  nodes,
  settings,
  metrics,
  lang,
  onNavigate,
  onCreateClient,
}: DashboardViewProps) {
  const activeClients = clients.filter((c) => c.status === 'active');
  const onlineCount = activeClients.filter((c) => c.online).length;
  const expiringCount = activeClients.filter((c) => {
    const rem = getRemainingInfo(c.expiresAt);
    const used = c.downloadGb + c.uploadGb;
    return rem.expiringSoon || (c.totalLimitGb > 0 && used / c.totalLimitGb >= 0.85);
  }).length;
  const todayTrafficGb = clients.reduce((sum, c) => sum + c.todayGb, 0);
  const activeNodes = nodes.filter((n) => n.status === 'active').length;

  const services = [
    {
      name: `OpenVPN UDP (${settings.udpPort})`,
      ok: true,
      label: lang === 'fa' ? 'فعال' : 'Active',
    },
    {
      name: `OpenVPN TCP (${settings.tcpPort})`,
      ok: true,
      label: lang === 'fa' ? 'فعال' : 'Active',
    },
    {
      name: lang === 'fa' ? `تانل ایران (BackPack :${settings.tunnelPort})` : `Iran Tunnel (BackPack :${settings.tunnelPort})`,
      ok: nodes.some((n) => n.role === 'iran-relay' && n.status === 'active'),
      label: nodes.some((n) => n.role === 'iran-relay' && n.status === 'active')
        ? lang === 'fa'
          ? 'فعال'
          : 'Active'
        : lang === 'fa'
          ? 'خاموش'
          : 'Off',
    },
    {
      name: lang === 'fa' ? `پنل وب و اشتراک (:${settings.panelPort})` : `Web Panel & Sub (:${settings.panelPort})`,
      ok: true,
      label: lang === 'fa' ? 'فعال' : 'Active',
    },
    {
      name: `VLESS + Reality (:${settings.vless.port})`,
      ok: settings.vless.enabled,
      label: settings.vless.enabled
        ? lang === 'fa'
          ? 'فعال'
          : 'Active'
        : lang === 'fa'
          ? 'ماژول آماده'
          : 'Standby',
    },
  ];

  const resourceBars = [
    {
      label: 'CPU',
      value: metrics ? metrics.cpu_pct : 0,
      note: metrics
        ? `load ${metrics.cpu_load_1m}`
        : lang === 'fa'
          ? 'در انتظار اتصال VPS'
          : 'Awaiting VPS',
    },
    {
      label: 'RAM',
      value: metrics ? metrics.ram_pct : 0,
      note: metrics
        ? lang === 'fa'
          ? 'مصرف زنده'
          : 'Live'
        : lang === 'fa'
          ? 'در انتظار اتصال VPS'
          : 'Awaiting VPS',
    },
    {
      label: lang === 'fa' ? 'دیسک' : 'Disk',
      value: metrics ? metrics.disk_pct : 0,
      note: metrics
        ? lang === 'fa'
          ? 'مصرف زنده'
          : 'Live'
        : lang === 'fa'
          ? 'در انتظار اتصال VPS'
          : 'Awaiting VPS',
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-[var(--fz-text)]">
            {lang === 'fa' ? 'داشبورد' : 'Dashboard'}
          </h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-[var(--fz-mut)] flex flex-wrap items-center gap-x-2 gap-y-1">
            <span>{settings.osLabel}</span>
            <span className="opacity-40">·</span>
            <span className="font-mono text-xs" dir="ltr">
              {resolvePanelUrl(settings)}
            </span>
          </p>
        </div>

        <button
          type="button"
          onClick={onCreateClient}
          className="inline-flex items-center gap-2 h-10 px-4 rounded-xl bg-[var(--fz-acc)] hover:bg-[var(--fz-acc2)] text-[var(--fz-on)] font-semibold text-sm transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          {lang === 'fa' ? 'ساخت کاربر' : 'Create User'}
        </button>
      </div>

      {/* 4 KPI cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="rounded-xl border border-slate-200 dark:border-[var(--fz-line)] bg-white dark:bg-[var(--fz-card)] p-5">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-[var(--fz-mut)]">
            <span>{lang === 'fa' ? 'کل کاربران' : 'Total Users'}</span>
            <Users className="w-4 h-4 text-teal-600 dark:text-[var(--fz-acc)]" />
          </div>
          <div className="mt-3 text-3xl font-bold tabular-nums text-slate-900 dark:text-[var(--fz-text)]">
            {clients.length}
          </div>
          <div className="mt-1.5 text-xs text-slate-500 dark:text-[var(--fz-mut)]">
            {lang === 'fa'
              ? `${activeClients.length} کاربر فعال · ${activeNodes} نود`
              : `${activeClients.length} active · ${activeNodes} nodes`}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-[var(--fz-line)] bg-white dark:bg-[var(--fz-card)] p-5">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-[var(--fz-mut)]">
            <span>{lang === 'fa' ? 'کاربران آنلاین' : 'Online Users'}</span>
            <Wifi className="w-4 h-4 text-teal-600 dark:text-[var(--fz-acc)]" />
          </div>
          <div className="mt-3 text-3xl font-bold tabular-nums text-teal-600 dark:text-[var(--fz-acc)]">
            {onlineCount}
          </div>
          <div className="mt-1.5 text-xs text-slate-500 dark:text-[var(--fz-mut)]">
            {lang === 'fa' ? 'متصل در همین لحظه' : 'Connected right now'}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-[var(--fz-line)] bg-white dark:bg-[var(--fz-card)] p-5">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-[var(--fz-mut)]">
            <span>{lang === 'fa' ? 'نزدیک انقضا' : 'Expiring Soon'}</span>
            <ShieldCheck className="w-4 h-4 text-[#F5B84B]" />
          </div>
          <div className="mt-3 text-3xl font-bold tabular-nums text-[#D99116] dark:text-[#F5B84B]">
            {expiringCount}
          </div>
          <div className="mt-1.5 text-xs text-slate-500 dark:text-[var(--fz-mut)]">
            {lang === 'fa' ? 'کمتر از ۳ روز یا ۸۵٪ حجم' : '< 3 days or ≥ 85% quota'}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-[var(--fz-line)] bg-white dark:bg-[var(--fz-card)] p-5">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-[var(--fz-mut)]">
            <span>{lang === 'fa' ? 'مصرف امروز' : 'Traffic Today'}</span>
            <Activity className="w-4 h-4 text-teal-600 dark:text-[var(--fz-acc)]" />
          </div>
          <div className="mt-3 text-3xl font-bold tabular-nums text-slate-900 dark:text-[var(--fz-text)]">
            {todayTrafficGb.toFixed(2)}
            <span className="text-sm font-medium text-slate-500 dark:text-[var(--fz-mut)] ms-1.5">
              GB
            </span>
          </div>
          <div className="mt-1.5 text-xs text-slate-500 dark:text-[var(--fz-mut)]">
            {lang === 'fa' ? 'مجموع مصرف کاربران ثبت‌شده' : 'Total across registered users'}
          </div>
        </div>
      </div>

      {/* Server status & Services */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <section className="rounded-xl border border-slate-200 dark:border-[var(--fz-line)] bg-white dark:bg-[var(--fz-card)] p-5">
          <div className="flex items-center justify-between mb-5">
            <div className="flex items-center gap-2">
              <HardDrive className="w-4 h-4 text-teal-600 dark:text-[var(--fz-acc)]" />
              <h2 className="text-base font-semibold text-slate-900 dark:text-[var(--fz-text)]">
                {lang === 'fa' ? 'وضعیت سرور' : 'Server Status'}
              </h2>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('network')}
              className="inline-flex items-center gap-1 text-xs font-medium text-teal-600 dark:text-[var(--fz-acc)] hover:underline cursor-pointer"
            >
              {lang === 'fa' ? 'نمودار زنده' : 'Live chart'}
              <ArrowUpRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="space-y-4">
            {resourceBars.map((item) => (
              <div key={item.label}>
                <div className="flex items-center justify-between text-xs mb-1.5">
                  <span className="font-medium text-slate-700 dark:text-[var(--fz-text)]">
                    {item.label}
                  </span>
                  <span className="font-mono tabular-nums text-slate-500 dark:text-[var(--fz-mut)]">
                    {item.value}% · {item.note}
                  </span>
                </div>
                <div className="h-2.5 w-full rounded-full bg-slate-100 dark:bg-[var(--fz-bg)] overflow-hidden">
                  <div
                    className="h-full rounded-full bg-teal-600 dark:bg-[var(--fz-acc)] transition-all"
                    style={{ width: `${item.value}%` }}
                  />
                </div>
              </div>
            ))}
          </div>

          <div className="mt-5 pt-4 border-t border-slate-200 dark:border-[var(--fz-line)] flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-[var(--fz-mut)]">
            <span>
              {lang === 'fa' ? 'حالت پورت:' : 'Port mode:'}{' '}
              <strong className="text-slate-800 dark:text-[var(--fz-text)] font-medium">
                {settings.sharedPortMode
                  ? lang === 'fa'
                    ? 'سرویس مشترک (1194 / 8443)'
                    : 'Shared (1194 / 8443)'
                  : lang === 'fa'
                    ? 'پورت اختصاصی هر کاربر'
                    : 'Per-user port'}
              </strong>
            </span>
            <span className="font-mono tabular-nums" dir="ltr">
              {settings.cipher} · {settings.dns}
            </span>
          </div>
        </section>

        <section className="rounded-xl border border-slate-200 dark:border-[var(--fz-line)] bg-white dark:bg-[var(--fz-card)] p-5">
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-2">
              <Server className="w-4 h-4 text-teal-600 dark:text-[var(--fz-acc)]" />
              <h2 className="text-base font-semibold text-slate-900 dark:text-[var(--fz-text)]">
                {lang === 'fa' ? 'سرویس‌ها' : 'Services'}
              </h2>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('nodes')}
              className="inline-flex items-center gap-1 text-xs font-medium text-teal-600 dark:text-[var(--fz-acc)] hover:underline cursor-pointer"
            >
              {lang === 'fa' ? 'مدیریت نودها' : 'Manage nodes'}
              <ArrowUpRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="divide-y divide-slate-100 dark:divide-[var(--fz-line)]/80">
            {services.map((svc) => (
              <div key={svc.name} className="flex items-center justify-between gap-3 py-3 text-sm">
                <span className="font-medium text-slate-800 dark:text-[var(--fz-text)] truncate">
                  {svc.name}
                </span>
                <span
                  className={`inline-flex items-center gap-1.5 text-xs font-medium whitespace-nowrap shrink-0 ${
                    svc.ok
                      ? 'text-teal-700 dark:text-[var(--fz-acc)]'
                      : 'text-slate-500 dark:text-[var(--fz-mut)]'
                  }`}
                >
                  <span
                    className={`w-2 h-2 rounded-full ${
                      svc.ok ? 'bg-teal-600 dark:bg-[var(--fz-acc)]' : 'bg-slate-400 dark:bg-[#5E708F]'
                    }`}
                  />
                  {svc.label}
                </span>
              </div>
            ))}
          </div>
        </section>
      </div>

      {/* Recent Users Table */}
      <section className="rounded-xl border border-slate-200 dark:border-[var(--fz-line)] bg-white dark:bg-[var(--fz-card)] overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-[var(--fz-line)]">
          <h2 className="text-base font-semibold text-slate-900 dark:text-[var(--fz-text)]">
            {lang === 'fa' ? 'آخرین کاربران' : 'Recent Users'}
          </h2>
          <button
            type="button"
            onClick={() => onNavigate('clients')}
            className="inline-flex items-center gap-1 text-xs font-medium text-teal-600 dark:text-[var(--fz-acc)] hover:underline cursor-pointer"
          >
            {lang === 'fa' ? 'مشاهده همه' : 'View all'}
            <ArrowUpRight className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-xs text-slate-500 dark:text-[var(--fz-mut)] border-b border-slate-100 dark:border-[var(--fz-line)]/80 bg-slate-50/70 dark:bg-[var(--fz-side)]">
                <th className="py-3 px-5 text-start font-medium">{lang === 'fa' ? 'کاربر' : 'User'}</th>
                <th className="py-3 px-4 text-start font-medium">{lang === 'fa' ? 'پروتکل' : 'Protocol'}</th>
                <th className="py-3 px-4 text-start font-medium">{lang === 'fa' ? 'لوکیشن / IP' : 'Location / IP'}</th>
                <th className="py-3 px-4 text-start font-medium">{lang === 'fa' ? 'مصرف' : 'Usage'}</th>
                <th className="py-3 px-5 text-start font-medium">{lang === 'fa' ? 'وضعیت' : 'Status'}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-[var(--fz-line)]/70">
              {clients.slice(0, 6).map((c) => {
                const status = getClientStatusLabel(c, lang);
                const node = nodes.find((n) => n.id === c.nodeId);
                const endpoint = resolveClientEndpoint(c, settings, nodes);
                const used = (c.downloadGb + c.uploadGb).toFixed(1);
                return (
                  <tr key={c.uid} className="hover:bg-slate-50 dark:hover:bg-[var(--fz-soft)]/60 transition-colors">
                    <td className="py-3.5 px-5 font-semibold text-slate-900 dark:text-[var(--fz-text)]">
                      <span className="inline-flex items-center gap-2">
                        <span
                          className={`w-2 h-2 rounded-full ${
                            c.online ? 'bg-teal-600 dark:bg-[var(--fz-acc)]' : 'bg-slate-400/60'
                          }`}
                        />
                        {c.displayName || c.name}
                      </span>
                    </td>
                    <td className="py-3.5 px-4 font-mono text-xs uppercase text-slate-600 dark:text-[var(--fz-mut)]" dir="ltr">
                      {c.protocol} · {settings.sharedPortMode ? (c.protocol === 'tcp' ? settings.tcpPort : settings.udpPort) : c.port}
                    </td>
                    <td className="py-3.5 px-4 text-xs text-slate-700 dark:text-[var(--fz-text)]">
                      <span className="inline-flex items-center gap-1.5" dir="ltr">
                        <span>{countryFlag(node?.countryCode || 'DE')}</span>
                        <span className="font-mono">{endpoint}</span>
                      </span>
                    </td>
                    <td className="py-3.5 px-4 text-xs font-mono tabular-nums text-slate-700 dark:text-[var(--fz-text)]" dir="ltr">
                      {used} / {c.totalLimitGb > 0 ? `${c.totalLimitGb} GB` : '∞'}
                    </td>
                    <td className="py-3.5 px-5 text-xs font-medium whitespace-nowrap">
                      <span
                        className={`inline-flex items-center gap-1.5 ${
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
                    </td>
                  </tr>
                );
              })}
              {clients.length === 0 && (
                <tr>
                  <td colSpan={5} className="py-8 text-center text-sm text-slate-500 dark:text-[var(--fz-mut)]">
                    {lang === 'fa' ? 'هنوز کاربری ساخته نشده است.' : 'No users created yet.'}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
