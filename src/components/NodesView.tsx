import { FormEvent, useEffect, useState } from 'react';
import {
  Activity,
  Check,
  Copy,
  Network,
  Plus,
  Server,
  Trash2,
} from 'lucide-react';
import {
  COUNTRY_PRESETS,
  countryFlag,
  FarzadClient,
  FarzadNode,
  guessCountryFromIp,
  Lang,
  NodeRole,
  PanelSettings,
} from '../types/farzad';
import {
  generateExitServerScript,
  generateIranTunnelScript,
  generateNodeJoinCommand,
  generateNodeJoinScript,
} from '../lib/farzadGenerators';
import { randomToken } from '../lib/crypto';
import { copyToClipboard } from '../lib/download';
import { CodeBlock } from './CodeBlock';
import { apiLookupGeoIp } from '../lib/api';

interface NodesViewProps {
  nodes: FarzadNode[];
  clients: FarzadClient[];
  settings: PanelSettings;
  serverMode?: boolean;
  lang: Lang;
  onAddNode: (node: FarzadNode) => void;
  onDeleteNode: (id: string) => void;
  onToggleNodeStatus: (id: string) => void;
}

export function NodesView({
  nodes,
  clients,
  settings,
  serverMode = false,
  lang,
  onAddNode,
  onDeleteNode,
  onToggleNodeStatus,
}: NodesViewProps) {
  const [name, setName] = useState('');
  const [primaryIp, setPrimaryIp] = useState('');
  const [extraIpsRaw, setExtraIpsRaw] = useState('');
  const [domain, setDomain] = useState('');
  const [countryCode, setCountryCode] = useState('');
  const [detectedCountryFa, setDetectedCountryFa] = useState('');
  const [detectedCountryEn, setDetectedCountryEn] = useState('');
  const [role, setRole] = useState<NodeRole>('exit');
  const [connectedExitId, setConnectedExitId] = useState(
    nodes.find((n) => n.role !== 'iran-relay')?.id || '',
  );
  const [createdNode, setCreatedNode] = useState<FarzadNode | null>(null);
  const [testingId, setTestingId] = useState<string | null>(null);
  const [testResults, setTestResults] = useState<Record<string, string>>({});
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [activeScriptTab, setActiveScriptTab] = useState<'backpack' | 'node' | 'exit'>('backpack');

  const exitNodes = nodes.filter((n) => n.role !== 'iran-relay');

  useEffect(() => {
    if (role !== 'iran-relay') return;
    const stillValid = exitNodes.some((n) => n.id === connectedExitId);
    if (!stillValid && exitNodes.length > 0) {
      setConnectedExitId(exitNodes[0].id);
    }
  }, [role, exitNodes, connectedExitId]);

  const handleIpChange = (val: string) => {
    setPrimaryIp(val);
    const trimmed = val.trim();
    if (/^\d{1,3}(\.\d{1,3}){3}$/.test(trimmed)) {
      if (serverMode) {
        apiLookupGeoIp(trimmed)
          .then((geo) => {
            if (geo.country_code) {
              setCountryCode(geo.country_code);
              setDetectedCountryFa(geo.country_name_fa || geo.country_code);
              setDetectedCountryEn(geo.country_name_en || geo.country_code);
            }
          })
          .catch(() => {});
      } else {
        const guessed = guessCountryFromIp(trimmed);
        setCountryCode(guessed.code);
        setDetectedCountryFa(guessed.fa);
        setDetectedCountryEn(guessed.en);
      }
    }
  };

  const handleCreate = (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !primaryIp.trim()) return;
    const preset = COUNTRY_PRESETS.find((p) => p.code === countryCode);
    const finalCode = preset?.code || countryCode || '';
    const finalFa = preset?.fa || detectedCountryFa || finalCode || 'نامشخص';
    const finalEn = preset?.en || detectedCountryEn || finalCode || 'Unknown';
    const extraIps = extraIpsRaw
      .split(/[\s,]+/)
      .map((s) => s.trim())
      .filter(Boolean);

    const newNode: FarzadNode = {
      id: `node-${Date.now()}`,
      name: name.trim(),
      countryCode: finalCode,
      countryNameFa: finalFa,
      countryNameEn: finalEn,
      role,
      primaryIp: primaryIp.trim(),
      extraIps,
      domain: domain.trim(),
      connectedExitId: role === 'iran-relay' ? connectedExitId : undefined,
      mode: role === 'iran-relay' ? 'tunnel' : 'direct',
      status: 'active',
      token: `fzd_${randomToken(14)}`,
      lastHeartbeat: new Date().toISOString(),
    };
    onAddNode(newNode);
    setCreatedNode(newNode);
    setName('');
    setPrimaryIp('');
    setExtraIpsRaw('');
    setDomain('');
    setCountryCode('');
    setDetectedCountryFa('');
    setDetectedCountryEn('');
  };

  const handleTest = async (node: FarzadNode) => {
    if (!serverMode) {
      setTestResults((prev) => ({
        ...prev,
        [node.id]: lang === 'fa' ? 'تست واقعی فقط روی VPS فعال است' : 'Live check runs on VPS only',
      }));
      return;
    }
    setTestingId(node.id);
    try {
      const geo = await apiLookupGeoIp(node.primaryIp);
      const label = geo.country_code
        ? `${countryFlag(geo.country_code)} ${lang === 'fa' ? geo.country_name_fa : geo.country_name_en}${geo.city ? ` · ${geo.city}` : ''}${geo.isp ? ` (${geo.isp})` : ''}`
        : lang === 'fa'
          ? 'کشور شناسایی نشد'
          : 'Country not detected';
      setTestResults((prev) => ({ ...prev, [node.id]: label }));
    } catch {
      setTestResults((prev) => ({
        ...prev,
        [node.id]: lang === 'fa' ? 'خطا در استعلام IP' : 'GeoIP lookup failed',
      }));
    } finally {
      setTestingId(null);
    }
  };

  const handleCopy = async (key: string, text: string) => {
    const ok = await copyToClipboard(text);
    if (ok) {
      setCopiedId(key);
      window.setTimeout(() => setCopiedId(null), 1600);
    }
  };

  const roleLabel = (r: NodeRole) => {
    if (r === 'main') return lang === 'fa' ? 'پنل اصلی' : 'Main';
    if (r === 'iran-relay') return lang === 'fa' ? 'رله ایران' : 'Iran Relay';
    return lang === 'fa' ? 'خروجی خارج' : 'Exit Node';
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-[var(--fz-text)]">
          {lang === 'fa' ? 'نودها و تانل ایران' : 'Nodes & Iran Tunnel'}
        </h1>
        <p className="mt-1 text-sm text-slate-500 dark:text-[var(--fz-mut)]">
          {lang === 'fa'
            ? 'پنل اصلی روی سرور خارج مدیریت می‌شود و نودهای خروجی یا رله ایران با توکن یک‌بارمصرف متصل می‌شوند.'
            : 'Manage external exit nodes and Iran BackPack relay servers using one-time join tokens.'}
        </p>
      </div>

      {/* Nodes Table */}
      <section className="rounded-xl border border-slate-200 dark:border-[var(--fz-line)] bg-white dark:bg-[var(--fz-card)] overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-[var(--fz-line)]">
          <div className="flex items-center gap-2">
            <Server className="w-4 h-4 text-teal-600 dark:text-[var(--fz-acc)]" />
            <h2 className="text-base font-semibold">
              {lang === 'fa' ? 'لیست نودها' : 'Registered Nodes'}
            </h2>
          </div>
          <span className="text-xs font-mono text-slate-500 dark:text-[var(--fz-mut)] tabular-nums">
            {nodes.length} {lang === 'fa' ? 'نود' : 'nodes'}
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-xs text-slate-500 dark:text-[var(--fz-mut)] border-b border-slate-100 dark:border-[var(--fz-line)]/80 bg-slate-50/70 dark:bg-[var(--fz-side)]">
                <th className="py-3 px-5 text-start font-medium">{lang === 'fa' ? 'نام و کشور' : 'Node'}</th>
                <th className="py-3 px-4 text-start font-medium">{lang === 'fa' ? 'نقش / حالت' : 'Role / Mode'}</th>
                <th className="py-3 px-4 text-start font-medium">{lang === 'fa' ? 'آدرس‌ها (IP / دامنه)' : 'IPs / Domain'}</th>
                <th className="py-3 px-4 text-start font-medium">{lang === 'fa' ? 'وضعیت' : 'Status'}</th>
                <th className="py-3 px-5 text-start font-medium">{lang === 'fa' ? 'عملیات' : 'Actions'}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-[var(--fz-line)]/70">
              {nodes.map((node) => (
                <tr key={node.id} className="hover:bg-slate-50 dark:hover:bg-[var(--fz-soft)]/50 transition-colors">
                  <td className="py-3.5 px-5 whitespace-nowrap">
                    <div className="flex items-center gap-2 font-semibold text-slate-900 dark:text-[var(--fz-text)]">
                      <span>{countryFlag(node.countryCode)}</span>
                      <span className="font-mono" dir="ltr">
                        {node.name}
                      </span>
                      <span className="text-xs font-normal text-slate-500 dark:text-[var(--fz-mut)]">
                        {lang === 'fa' ? node.countryNameFa : node.countryNameEn}
                      </span>
                    </div>
                  </td>
                  <td className="py-3.5 px-4 text-xs whitespace-nowrap">
                    <div className="font-medium text-slate-800 dark:text-[var(--fz-text)]">
                      {roleLabel(node.role)}
                    </div>
                    <div className="text-slate-500 dark:text-[var(--fz-mut)]">
                      {node.mode === 'tunnel'
                        ? lang === 'fa'
                          ? 'تانل BackPack'
                          : 'BackPack Tunnel'
                        : lang === 'fa'
                          ? 'مستقیم'
                          : 'Direct'}
                    </div>
                  </td>
                  <td className="py-3.5 px-4 text-xs font-mono text-slate-700 dark:text-[var(--fz-text)]" dir="ltr">
                    <div>{node.primaryIp || (lang === 'fa' ? 'IP تنظیم نشده' : 'Not set')}</div>
                    {node.role === 'main' && (settings.city || settings.isp) && (
                      <div className="text-[11px] text-slate-500 dark:text-[var(--fz-mut)]">
                        {[settings.city, settings.isp].filter(Boolean).join(' · ')}
                      </div>
                    )}
                    {node.extraIps.length > 0 && (
                      <div className="text-slate-500 dark:text-[var(--fz-mut)]">
                        +{node.extraIps.join(', ')}
                      </div>
                    )}
                    {node.domain && (
                      <div className="text-teal-600 dark:text-[var(--fz-acc)]">{node.domain}</div>
                    )}
                  </td>
                  <td className="py-3.5 px-4 text-xs whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => onToggleNodeStatus(node.id)}
                      className={`inline-flex items-center gap-1.5 font-medium cursor-pointer ${
                        node.status === 'active'
                          ? 'text-teal-700 dark:text-[var(--fz-acc)]'
                          : 'text-slate-500 dark:text-[var(--fz-mut)]'
                      }`}
                    >
                      <span
                        className={`w-2 h-2 rounded-full ${
                          node.status === 'active' ? 'bg-teal-600 dark:bg-[var(--fz-acc)]' : 'bg-slate-400'
                        }`}
                      />
                      {node.status === 'active'
                        ? lang === 'fa'
                          ? 'فعال'
                          : 'Active'
                        : lang === 'fa'
                          ? 'آفلاین'
                          : 'Offline'}
                    </button>
                    {testResults[node.id] && (
                      <div className="mt-1 text-[11px] font-mono text-teal-600 dark:text-[var(--fz-acc)]" dir="ltr">
                        {testResults[node.id]}
                      </div>
                    )}
                  </td>
                  <td className="py-3.5 px-5 whitespace-nowrap">
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => handleTest(node)}
                        disabled={testingId === node.id}
                        className="inline-flex items-center gap-1 h-8 px-2.5 rounded-lg border border-slate-200 dark:border-[var(--fz-line)] text-xs font-medium hover:border-teal-500/60 dark:hover:border-[var(--fz-acc)]/60 cursor-pointer disabled:opacity-60"
                      >
                        <Activity className="w-3.5 h-3.5" />
                        {testingId === node.id
                          ? lang === 'fa'
                            ? '...'
                            : '...'
                          : lang === 'fa'
                            ? 'تست'
                            : 'Test'}
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          handleCopy(`join-${node.id}`, generateNodeJoinCommand(settings, node))
                        }
                        className="inline-flex items-center gap-1 h-8 px-2.5 rounded-lg border border-slate-200 dark:border-[var(--fz-line)] text-xs font-medium hover:border-teal-500/60 dark:hover:border-[var(--fz-acc)]/60 cursor-pointer"
                      >
                        {copiedId === `join-${node.id}` ? (
                          <Check className="w-3.5 h-3.5 text-teal-600 dark:text-[var(--fz-acc)]" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                        {lang === 'fa' ? 'دستور اتصال' : 'Join Cmd'}
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteNode(node.id)}
                        className="w-8 h-8 inline-flex items-center justify-center rounded-lg border border-slate-200 dark:border-[var(--fz-line)] text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-500/10 cursor-pointer"
                        title={lang === 'fa' ? 'حذف نود' : 'Delete node'}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
              {nodes.length === 0 && (
                <tr>
                  <td
                    colSpan={5}
                    className="py-8 text-center text-sm text-slate-500 dark:text-[var(--fz-mut)]"
                  >
                    {lang === 'fa'
                      ? 'هنوز نودی ثبت نشده است. از فرم زیر نود جدید اضافه کنید.'
                      : 'No nodes added yet. Add a node using the form below.'}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Add new node form */}
      <section className="rounded-xl border border-slate-200 dark:border-[var(--fz-line)] bg-white dark:bg-[var(--fz-card)] p-5 space-y-4">
        <div className="flex items-center gap-2">
          <Plus className="w-4 h-4 text-teal-600 dark:text-[var(--fz-acc)]" />
          <h2 className="text-base font-semibold">
            {lang === 'fa' ? 'ساخت نود جدید' : 'Add New Node'}
          </h2>
        </div>

        <form onSubmit={handleCreate} className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          <div>
            <label className="block text-xs text-slate-500 dark:text-[var(--fz-mut)] mb-1.5">
              {lang === 'fa' ? 'نام نود' : 'Node Name'}
            </label>
            <input
              type="text"
              dir="ltr"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="FI-1"
              required
              className="w-full h-10 px-3 rounded-xl border border-slate-300 dark:border-[var(--fz-line)] bg-slate-50 dark:bg-[var(--fz-bg)] text-sm font-mono focus:outline-none focus:border-teal-600 dark:focus:border-[var(--fz-acc)]"
            />
          </div>

          <div>
            <label className="block text-xs text-slate-500 dark:text-[var(--fz-mut)] mb-1.5">
              {lang === 'fa' ? 'IP اصلی (تشخیص خودکار کشور)' : 'Primary IP (auto country)'}
            </label>
            <input
              type="text"
              dir="ltr"
              value={primaryIp}
              onChange={(e) => handleIpChange(e.target.value)}
              placeholder="95.216.10.20"
              required
              className="w-full h-10 px-3 rounded-xl border border-slate-300 dark:border-[var(--fz-line)] bg-slate-50 dark:bg-[var(--fz-bg)] text-sm font-mono focus:outline-none focus:border-teal-600 dark:focus:border-[var(--fz-acc)]"
            />
          </div>

          <div>
            <label className="block text-xs text-slate-500 dark:text-[var(--fz-mut)] mb-1.5">
              {lang === 'fa' ? 'کشور (قابل تغییر دستی)' : 'Country'}
            </label>
            <select
              value={countryCode}
              onChange={(e) => setCountryCode(e.target.value)}
              className="w-full h-10 px-3 rounded-xl border border-slate-300 dark:border-[var(--fz-line)] bg-slate-50 dark:bg-[var(--fz-bg)] text-sm focus:outline-none focus:border-teal-600 dark:focus:border-[var(--fz-acc)]"
            >
              <option value="">
                {lang === 'fa' ? '🌐 تشخیص خودکار از روی IP' : '🌐 Auto-detect from IP'}
              </option>
              {COUNTRY_PRESETS.map((c) => (
                <option key={c.code} value={c.code}>
                  {countryFlag(c.code)} {lang === 'fa' ? c.fa : c.en} ({c.code})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs text-slate-500 dark:text-[var(--fz-mut)] mb-1.5">
              {lang === 'fa' ? 'نقش نود' : 'Role'}
            </label>
            <select
              value={role}
              onChange={(e) => setRole(e.target.value as NodeRole)}
              className="w-full h-10 px-3 rounded-xl border border-slate-300 dark:border-[var(--fz-line)] bg-slate-50 dark:bg-[var(--fz-bg)] text-sm focus:outline-none focus:border-teal-600 dark:focus:border-[var(--fz-acc)]"
            >
              <option value="exit">{lang === 'fa' ? 'خروجی خارج' : 'External Exit'}</option>
              <option value="iran-relay">{lang === 'fa' ? 'رله ایران (تانل BackPack)' : 'Iran Relay (BackPack)'}</option>
            </select>
          </div>

          <div>
            <label className="block text-xs text-slate-500 dark:text-[var(--fz-mut)] mb-1.5">
              {lang === 'fa' ? 'IPهای اضافه (با کاما)' : 'Extra IPs (comma separated)'}
            </label>
            <input
              type="text"
              dir="ltr"
              value={extraIpsRaw}
              onChange={(e) => setExtraIpsRaw(e.target.value)}
              placeholder="203.0.113.31, 203.0.113.32"
              className="w-full h-10 px-3 rounded-xl border border-slate-300 dark:border-[var(--fz-line)] bg-slate-50 dark:bg-[var(--fz-bg)] text-sm font-mono focus:outline-none focus:border-teal-600 dark:focus:border-[var(--fz-acc)]"
            />
          </div>

          {role === 'iran-relay' ? (
            <div>
              <label className="block text-xs text-slate-500 dark:text-[var(--fz-mut)] mb-1.5">
                {lang === 'fa' ? 'متصل به نود خروجی' : 'Connected Exit Node'}
              </label>
              <select
                value={connectedExitId}
                onChange={(e) => setConnectedExitId(e.target.value)}
                className="w-full h-10 px-3 rounded-xl border border-slate-300 dark:border-[var(--fz-line)] bg-slate-50 dark:bg-[var(--fz-bg)] text-sm focus:outline-none focus:border-teal-600 dark:focus:border-[var(--fz-acc)]"
              >
                {exitNodes.length === 0 ? (
                  <option value="">
                    {lang === 'fa' ? 'ابتدا یک نود خروجی اضافه کنید' : 'Add an exit node first'}
                  </option>
                ) : (
                  exitNodes.map((n) => (
                    <option key={n.id} value={n.id}>
                      {countryFlag(n.countryCode)} {n.name} ({n.primaryIp})
                    </option>
                  ))
                )}
              </select>
            </div>
          ) : (
            <div>
              <label className="block text-xs text-slate-500 dark:text-[var(--fz-mut)] mb-1.5">
                {lang === 'fa' ? 'دامنه (اختیاری)' : 'Domain (optional)'}
              </label>
              <input
                type="text"
                dir="ltr"
                value={domain}
                onChange={(e) => setDomain(e.target.value)}
                placeholder="fi.example.com"
                className="w-full h-10 px-3 rounded-xl border border-slate-300 dark:border-[var(--fz-line)] bg-slate-50 dark:bg-[var(--fz-bg)] text-sm font-mono focus:outline-none focus:border-teal-600 dark:focus:border-[var(--fz-acc)]"
              />
            </div>
          )}

          <div className="md:col-span-2 lg:col-span-3 flex justify-end">
            <button
              type="submit"
              className="h-10 px-5 rounded-xl bg-[var(--fz-acc)] hover:bg-[var(--fz-acc2)] text-[var(--fz-on)] font-semibold text-sm transition-colors cursor-pointer"
            >
              {lang === 'fa' ? 'ایجاد نود و ساخت دستور نصب' : 'Create Node & Join Command'}
            </button>
          </div>
        </form>

        {createdNode && (
          <div className="pt-2">
            <CodeBlock
              title={`${createdNode.name} — one-time token join command`}
              code={generateNodeJoinCommand(settings, createdNode)}
              lang={lang}
              maxHeightClass="max-h-[160px]"
            />
          </div>
        )}
      </section>

      {/* BackPack Tunnel & Exit Server scripts */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Network className="w-4 h-4 text-teal-600 dark:text-[var(--fz-acc)]" />
            <h2 className="text-base font-semibold">
              {lang === 'fa'
                ? 'اسکریپت تانل ایران (BackPack) و سرور خروجی ارزان'
                : 'Iran Tunnel (BackPack) & SOCKS5 Exit Scripts'}
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setActiveScriptTab('backpack')}
              className={`h-9 px-3.5 rounded-lg text-xs font-semibold border cursor-pointer ${
                activeScriptTab === 'backpack'
                  ? 'bg-[var(--fz-acc)] border-[var(--fz-acc)] text-[var(--fz-on)]'
                  : 'border-slate-200 dark:border-[var(--fz-line)] text-slate-600 dark:text-[var(--fz-mut)]'
              }`}
            >
              iran-tunnel-setup.sh
            </button>
            <button
              type="button"
              onClick={() => setActiveScriptTab('node')}
              className={`h-9 px-3.5 rounded-lg text-xs font-semibold border cursor-pointer ${
                activeScriptTab === 'node'
                  ? 'bg-[var(--fz-acc)] border-[var(--fz-acc)] text-[var(--fz-on)]'
                  : 'border-slate-200 dark:border-[var(--fz-line)] text-slate-600 dark:text-[var(--fz-mut)]'
              }`}
            >
              node.sh
            </button>
            <button
              type="button"
              onClick={() => setActiveScriptTab('exit')}
              className={`h-9 px-3.5 rounded-lg text-xs font-semibold border cursor-pointer ${
                activeScriptTab === 'exit'
                  ? 'bg-[var(--fz-acc)] border-[var(--fz-acc)] text-[var(--fz-on)]'
                  : 'border-slate-200 dark:border-[var(--fz-line)] text-slate-600 dark:text-[var(--fz-mut)]'
              }`}
            >
              exit-server-setup.sh
            </button>
          </div>
        </div>

        <p className="text-xs text-slate-500 dark:text-[var(--fz-mut)] leading-relaxed">
          {lang === 'fa'
            ? `مسیر تانل: گوشی ← سرور ایران ← تانل BackPack (TCP + PCK روی پورت ${settings.tunnelPort} تا پورت 443 برای VLESS آزاد بماند) ← سرور خارج. در صورت اختلال UDP روی مسیر ایران، OpenVPN TCP پیشنهاد می‌شود.`
            : `Tunnel flow: Device → Iran Relay → BackPack (TCP+PCK port ${settings.tunnelPort}, keeping 443 free for VLESS) → Kharej Exit. If UDP is degraded, switch clients to OpenVPN TCP.`}
        </p>

        {activeScriptTab === 'backpack' ? (
          <CodeBlock
            title="iran-tunnel-setup.sh (BackPack)"
            filename="iran-tunnel-setup.sh"
            code={generateIranTunnelScript(settings, clients)}
            lang={lang}
          />
        ) : activeScriptTab === 'node' ? (
          <CodeBlock
            title="node.sh (Join Node Agent)"
            filename="node.sh"
            code={generateNodeJoinScript(settings, nodes[nodes.length - 1])}
            lang={lang}
          />
        ) : (
          <CodeBlock
            title="exit-server-setup.sh (Dante SOCKS5)"
            filename="exit-server-setup.sh"
            code={generateExitServerScript(settings)}
            lang={lang}
          />
        )}
      </section>
    </div>
  );
}
