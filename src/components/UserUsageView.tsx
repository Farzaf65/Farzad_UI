import { FarzadClient, Lang } from '../types/farzad';

interface UserUsageViewProps {
  clients: FarzadClient[];
  lang: Lang;
}

export function UserUsageView({ clients, lang }: UserUsageViewProps) {
  const totalDl = clients.reduce((s, c) => s + c.downloadGb, 0);
  const totalUl = clients.reduce((s, c) => s + c.uploadGb, 0);
  const totalAll = totalDl + totalUl;
  const totalToday = clients.reduce((s, c) => s + c.todayGb, 0);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-[var(--fz-text)]">
          {lang === 'fa' ? 'مصرف کاربران' : 'User Usage'}
        </h1>
        <p className="mt-1 text-sm text-slate-500 dark:text-[var(--fz-mut)]">
          {lang === 'fa'
            ? 'آمار تفکیکی دانلود، آپلود، سهم مصرف و سرعت لحظه‌ای هر کاربر.'
            : 'Detailed download, upload, quota share, and live speed per user.'}
        </p>
      </div>

      {/* Aggregate KPI strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {[
          { label: lang === 'fa' ? 'مجموع دانلود' : 'Total Download', val: `${totalDl.toFixed(2)} GB` },
          { label: lang === 'fa' ? 'مجموع آپلود' : 'Total Upload', val: `${totalUl.toFixed(2)} GB` },
          { label: lang === 'fa' ? 'کل ترافیک' : 'Combined Total', val: `${totalAll.toFixed(2)} GB` },
          { label: lang === 'fa' ? 'مصرف امروز' : 'Today Total', val: `${totalToday.toFixed(2)} GB` },
        ].map((item) => (
          <div
            key={item.label}
            className="rounded-xl border border-slate-200 dark:border-[var(--fz-line)] bg-white dark:bg-[var(--fz-card)] p-4"
          >
            <div className="text-xs text-slate-500 dark:text-[var(--fz-mut)]">{item.label}</div>
            <div className="mt-2 text-xl font-bold font-mono tabular-nums" dir="ltr">
              {item.val}
            </div>
          </div>
        ))}
      </div>

      {/* Per-user table */}
      <section className="rounded-xl border border-slate-200 dark:border-[var(--fz-line)] bg-white dark:bg-[var(--fz-card)] overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-xs text-slate-500 dark:text-[var(--fz-mut)] border-b border-slate-200 dark:border-[var(--fz-line)] bg-slate-50/70 dark:bg-[var(--fz-side)]">
                <th className="py-3 px-4 text-start font-medium">{lang === 'fa' ? 'کاربر' : 'User'}</th>
                <th className="py-3 px-4 text-start font-medium">{lang === 'fa' ? 'IP داخلی' : 'Tunnel IP'}</th>
                <th className="py-3 px-4 text-start font-medium">{lang === 'fa' ? 'دانلود / آپلود' : 'DL / UL'}</th>
                <th className="py-3 px-4 text-start font-medium">{lang === 'fa' ? 'کل / سقف' : 'Total / Cap'}</th>
                <th className="py-3 px-4 text-start font-medium">{lang === 'fa' ? 'امروز' : 'Today'}</th>
                <th className="py-3 px-4 text-start font-medium">{lang === 'fa' ? 'سهم' : 'Share'}</th>
                <th className="py-3 px-4 text-start font-medium">{lang === 'fa' ? 'سرعت لحظه‌ای' : 'Speed'}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-[var(--fz-line)]/70">
              {clients.map((c) => {
                const used = c.downloadGb + c.uploadGb;
                const share = totalAll > 0 ? Math.round((used / totalAll) * 100) : 0;
                return (
                  <tr key={c.uid} className="hover:bg-slate-50 dark:hover:bg-[var(--fz-soft)]/50">
                    <td className="py-3.5 px-4 whitespace-nowrap">
                      <div className="flex items-center gap-2 font-semibold">
                        <span
                          className={`w-2 h-2 rounded-full ${
                            c.online ? 'bg-teal-600 dark:bg-[var(--fz-acc)]' : 'bg-slate-400/60'
                          }`}
                        />
                        {c.displayName || c.name}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-[var(--fz-mut)] mt-0.5">
                        {c.online
                          ? lang === 'fa'
                            ? 'آنلاین'
                            : 'Online'
                          : lang === 'fa'
                            ? 'آفلاین'
                            : 'Offline'}
                      </div>
                    </td>
                    <td className="py-3.5 px-4 font-mono text-xs tabular-nums" dir="ltr">
                      {c.internalIp}
                    </td>
                    <td className="py-3.5 px-4 font-mono text-xs tabular-nums" dir="ltr">
                      {c.downloadGb.toFixed(2)} / {c.uploadGb.toFixed(2)} GB
                    </td>
                    <td className="py-3.5 px-4 font-mono text-xs tabular-nums" dir="ltr">
                      {used.toFixed(2)} / {c.totalLimitGb > 0 ? `${c.totalLimitGb} GB` : '∞'}
                    </td>
                    <td className="py-3.5 px-4 font-mono text-xs tabular-nums" dir="ltr">
                      {c.todayGb.toFixed(2)} GB
                    </td>
                    <td className="py-3.5 px-4 font-mono text-xs tabular-nums">
                      <div className="flex items-center gap-2">
                        <div className="w-16 h-1.5 rounded-full bg-slate-100 dark:bg-[var(--fz-bg)] overflow-hidden">
                          <div
                            className="h-full rounded-full bg-teal-600 dark:bg-[var(--fz-acc)]"
                            style={{ width: `${share}%` }}
                          />
                        </div>
                        <span>{share}%</span>
                      </div>
                    </td>
                    <td className="py-3.5 px-4 font-mono text-xs tabular-nums text-teal-700 dark:text-[var(--fz-acc)]" dir="ltr">
                      {c.instantSpeedMbps.toFixed(1)} Mbps
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
