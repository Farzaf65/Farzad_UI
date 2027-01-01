import { Activity, ArrowDownLeft, ArrowUpRight, Cpu, HardDrive } from 'lucide-react';
import { Lang, PanelSettings } from '../types/farzad';

interface NetworkUsageViewProps {
  settings: PanelSettings;
  lang: Lang;
}

const ZERO_SERIES = Array.from({ length: 24 }, () => 0);

function buildPolyline(values: number[], maxVal: number, width: number, height: number): string {
  const stepX = width / Math.max(1, values.length - 1);
  return values
    .map((v, idx) => {
      const x = idx * stepX;
      const y = height - Math.min(1, v / maxVal) * (height - 16) - 8;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');
}

export function NetworkUsageView({ settings, lang }: NetworkUsageViewProps) {
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-[var(--fz-text)]">
            {lang === 'fa' ? 'مصرف شبکه' : 'Network Usage'}
          </h1>
          <p className="mt-1 text-xs text-slate-500 dark:text-[var(--fz-mut)]">
            {lang === 'fa'
              ? `کارت شبکه: ${settings.networkInterface} · پس از نصب روی سرور لینوکس، آمار واقعی اینترفیس نمایش داده می‌شود.`
              : `Interface: ${settings.networkInterface} · Real interface metrics stream after VPS deployment.`}
          </p>
        </div>
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 dark:text-[var(--fz-mut)]">
          <Activity className="w-3.5 h-3.5" />
          {lang === 'fa' ? 'آماده اتصال به سرور' : 'Ready for VPS'}
        </span>
      </div>

      {/* 4 Clean Raw Metric Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="rounded-xl border border-slate-200 dark:border-[var(--fz-line)] bg-white dark:bg-[var(--fz-card)] p-5">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-[var(--fz-mut)]">
            <span>{lang === 'fa' ? 'دانلود لحظه‌ای (RX)' : 'Download (RX)'}</span>
            <ArrowDownLeft className="w-4 h-4 text-teal-600 dark:text-[var(--fz-acc)]" />
          </div>
          <div className="mt-3 text-3xl font-bold font-mono tabular-nums text-teal-600 dark:text-[var(--fz-acc)]" dir="ltr">
            0 <span className="text-sm font-medium text-slate-500 dark:text-[var(--fz-mut)]">Mbps</span>
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-[var(--fz-line)] bg-white dark:bg-[var(--fz-card)] p-5">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-[var(--fz-mut)]">
            <span>{lang === 'fa' ? 'آپلود لحظه‌ای (TX)' : 'Upload (TX)'}</span>
            <ArrowUpRight className="w-4 h-4 text-[#F5B84B]" />
          </div>
          <div className="mt-3 text-3xl font-bold font-mono tabular-nums text-[#D99116] dark:text-[#F5B84B]" dir="ltr">
            0 <span className="text-sm font-medium text-slate-500 dark:text-[var(--fz-mut)]">Mbps</span>
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-[var(--fz-line)] bg-white dark:bg-[var(--fz-card)] p-5">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-[var(--fz-mut)]">
            <span>CPU</span>
            <Cpu className="w-4 h-4 text-teal-600 dark:text-[var(--fz-acc)]" />
          </div>
          <div className="mt-3 text-3xl font-bold font-mono tabular-nums" dir="ltr">
            —
          </div>
          <div className="mt-1 text-xs text-slate-500 dark:text-[var(--fz-mut)]">
            {lang === 'fa' ? 'خوانده‌نشده از سرور' : 'Awaiting host stats'}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-[var(--fz-line)] bg-white dark:bg-[var(--fz-card)] p-5">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-[var(--fz-mut)]">
            <span>RAM / Swap</span>
            <HardDrive className="w-4 h-4 text-teal-600 dark:text-[var(--fz-acc)]" />
          </div>
          <div className="mt-3 text-3xl font-bold font-mono tabular-nums" dir="ltr">
            —
          </div>
          <div className="mt-1 text-xs text-slate-500 dark:text-[var(--fz-mut)]">
            {lang === 'fa' ? 'خوانده‌نشده از سرور' : 'Awaiting host stats'}
          </div>
        </div>
      </div>

      {/* Baseline Charts */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <section className="rounded-xl border border-slate-200 dark:border-[var(--fz-line)] bg-white dark:bg-[var(--fz-card)] p-5">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-sm font-semibold">
              {lang === 'fa' ? `ترافیک زنده (${settings.networkInterface})` : `Live Traffic (${settings.networkInterface})`}
            </h2>
            <div className="flex items-center gap-3 text-[11px] font-mono">
              <span className="text-teal-600 dark:text-[var(--fz-acc)]">● RX</span>
              <span className="text-[#D99116] dark:text-[#F5B84B]">● TX</span>
            </div>
          </div>

          <svg viewBox="0 0 600 200" className="w-full h-48 overflow-visible">
            {[40, 90, 140, 190].map((y) => (
              <line
                key={y}
                x1="0"
                y1={y}
                x2="600"
                y2={y}
                stroke="currentColor"
                className="text-slate-200 dark:text-[var(--fz-line)]"
                strokeDasharray="4 4"
              />
            ))}
            <polyline
              fill="none"
              stroke="#3DD6C3"
              strokeWidth="2"
              points={buildPolyline(ZERO_SERIES, 100, 600, 196)}
            />
          </svg>
        </section>

        <section className="rounded-xl border border-slate-200 dark:border-[var(--fz-line)] bg-white dark:bg-[var(--fz-card)] p-5">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-sm font-semibold">
              {lang === 'fa' ? 'منابع سیستم (CPU / RAM)' : 'System Resources (CPU / RAM)'}
            </h2>
            <div className="flex items-center gap-3 text-[11px] font-mono">
              <span className="text-teal-600 dark:text-[var(--fz-acc)]">● CPU</span>
              <span className="text-indigo-500 dark:text-sky-400">● RAM</span>
            </div>
          </div>

          <svg viewBox="0 0 600 200" className="w-full h-48 overflow-visible">
            {[40, 90, 140, 190].map((y) => (
              <line
                key={y}
                x1="0"
                y1={y}
                x2="600"
                y2={y}
                stroke="currentColor"
                className="text-slate-200 dark:text-[var(--fz-line)]"
                strokeDasharray="4 4"
              />
            ))}
            <polyline
              fill="none"
              stroke="#38BDF8"
              strokeWidth="2"
              points={buildPolyline(ZERO_SERIES, 100, 600, 196)}
            />
          </svg>
        </section>
      </div>

      {/* Clean Summary */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {[
          { label: lang === 'fa' ? 'مصرف امروز' : 'Today Total', val: '0.00 GB' },
          { label: lang === 'fa' ? 'مصرف ماهانه' : 'Monthly Total', val: '0.00 GB' },
          { label: lang === 'fa' ? 'آپتایم سرور' : 'Server Uptime', val: '—' },
          { label: lang === 'fa' ? 'اوج ۳ دقیقه اخیر' : '3-min Peak', val: '0 / 0 Mbps' },
        ].map((item) => (
          <div
            key={item.label}
            className="rounded-xl border border-slate-200 dark:border-[var(--fz-line)] bg-white dark:bg-[var(--fz-card)] p-4"
          >
            <div className="text-xs text-slate-500 dark:text-[var(--fz-mut)]">{item.label}</div>
            <div className="mt-1.5 text-lg font-bold font-mono tabular-nums" dir="ltr">
              {item.val}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
