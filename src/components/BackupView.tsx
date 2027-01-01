import { ChangeEvent, useState } from 'react';
import JSZip from 'jszip';
import { AlertTriangle, Archive, KeyRound, Upload } from 'lucide-react';
import {
  FarzadClient,
  FarzadState,
  Lang,
  SharedCertificates,
} from '../types/farzad';
import { downloadBackupZip, getNextAvailablePort, sanitizeName } from '../lib/farzadGenerators';

interface BackupViewProps {
  state: FarzadState;
  lang: Lang;
  onUpdateSharedCerts: (certs: SharedCertificates) => void;
  onToggleAutoBackup: (enabled: boolean) => void;
  onRestoreMerge: (
    newClients: FarzadClient[],
    certs?: SharedCertificates,
  ) => void;
}

export function BackupView({
  state,
  lang,
  onUpdateSharedCerts,
  onToggleAutoBackup,
  onRestoreMerge,
}: BackupViewProps) {
  const [restoreCerts, setRestoreCerts] = useState(true);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [caDraft, setCaDraft] = useState(state.sharedCerts.caCert);
  const [tlsDraft, setTlsDraft] = useState(state.sharedCerts.tlsKey);
  const [savedCertMsg, setSavedCertMsg] = useState('');

  const handleExportZip = async () => {
    setError('');
    await downloadBackupZip(state);
    setMessage(
      lang === 'fa'
        ? 'فایل بکاپ ZIP (شامل تنظیمات، کاربران و گواهی‌های ثبت‌شده) دانلود شد.'
        : 'Backup ZIP downloaded.',
    );
  };

  const handleImportFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError('');
    setMessage('');

    try {
      let jsonRaw = '';
      let importedCerts: SharedCertificates | undefined;

      if (file.name.toLowerCase().endsWith('.zip')) {
        const zip = await JSZip.loadAsync(file);
        const jsonEntry = zip.file('farzad-backup.json');
        if (!jsonEntry) {
          throw new Error(
            lang === 'fa'
              ? 'فایل farzad-backup.json درون ZIP پیدا نشد.'
              : 'farzad-backup.json not found inside ZIP.',
          );
        }
        jsonRaw = await jsonEntry.async('text');
        const caFile = zip.file('pki/ca.crt');
        const tcFile = zip.file('pki/tc.key') || zip.file('pki/ta.key');
        if (restoreCerts && (caFile || tcFile)) {
          importedCerts = {
            caCert: caFile ? await caFile.async('text') : state.sharedCerts.caCert,
            tlsKey: tcFile ? await tcFile.async('text') : state.sharedCerts.tlsKey,
          };
        }
      } else {
        jsonRaw = await file.text();
      }

      const parsed = JSON.parse(jsonRaw) as Partial<FarzadState>;
      const incoming = Array.isArray(parsed.clients) ? parsed.clients : [];
      const existingNames = new Set(state.clients.map((c) => sanitizeName(c.name)));
      const merged = [...state.clients];
      let nextId = Math.max(0, ...merged.map((c) => c.id)) + 1;
      let added = 0;

      for (const item of incoming) {
        const safe = sanitizeName(item.name || '');
        if (!safe || existingNames.has(safe)) continue;
        const port = merged.some((c) => c.port === item.port)
          ? getNextAvailablePort(merged, state.settings)
          : item.port;
        merged.push({
          ...item,
          id: nextId++,
          uid: `cli-${Date.now()}-${added}`,
          port,
        });
        existingNames.add(safe);
        added += 1;
      }

      const certsToApply =
        restoreCerts && (importedCerts || parsed.sharedCerts)
          ? importedCerts || parsed.sharedCerts
          : undefined;

      onRestoreMerge(merged, certsToApply);
      if (certsToApply) {
        setCaDraft(certsToApply.caCert);
        setTlsDraft(certsToApply.tlsKey);
      }
      setMessage(
        lang === 'fa'
          ? `بازیابی انجام شد: ${added} کاربر جدید اضافه شد (موارد تکراری رد شدند).`
          : `Restore complete: ${added} new users merged (duplicates skipped).`,
      );
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : lang === 'fa'
            ? 'خطا در خواندن فایل بکاپ.'
            : 'Failed to parse backup file.',
      );
    } finally {
      e.target.value = '';
    }
  };

  const handleSaveCerts = () => {
    onUpdateSharedCerts({
      caCert: caDraft.trim(),
      tlsKey: tlsDraft.trim(),
    });
    setSavedCertMsg(lang === 'fa' ? 'گواهی‌های مشترک ذخیره شد.' : 'Shared certificates saved.');
    window.setTimeout(() => setSavedCertMsg(''), 2000);
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-[var(--fz-text)]">
          {lang === 'fa' ? 'بکاپ و بازیابی' : 'Backup & Restore'}
        </h1>
        <p className="mt-1 text-sm text-slate-500 dark:text-[var(--fz-mut)]">
          {lang === 'fa'
            ? 'خروجی کامل تنظیمات، کاربران و گواهی‌های PKI به صورت ZIP و بازیابی هوشمند بدون تداخل.'
            : 'Export full panel state, users, and PKI certificates as ZIP and safely merge on restore.'}
        </p>
      </div>

      {/* Security Warning */}
      <div className="flex items-start gap-2.5 rounded-xl border border-amber-300 dark:border-[#F5B84B]/40 bg-amber-50 dark:bg-[#F5B84B]/10 p-4 text-xs text-amber-800 dark:text-[#F5B84B] leading-relaxed">
        <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
        <span>
          {lang === 'fa'
            ? 'بکاپ شامل کلید خصوصی CA و کلیدهای کاربران است؛ فایل بکاپ را فقط در جای امن نگهداری کنید و با کسی به اشتراک نگذارید.'
            : 'Backups include the CA private key and client keys. Store backup archives securely and never share them.'}
        </span>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Export */}
        <section className="rounded-xl border border-slate-200 dark:border-[var(--fz-line)] bg-white dark:bg-[var(--fz-card)] p-5 space-y-4">
          <div className="flex items-center gap-2">
            <Archive className="w-4 h-4 text-teal-600 dark:text-[var(--fz-acc)]" />
            <h2 className="text-base font-semibold">
              {lang === 'fa' ? 'گرفتن بکاپ کامل (ZIP)' : 'Create Full Backup (ZIP)'}
            </h2>
          </div>
          <p className="text-xs text-slate-500 dark:text-[var(--fz-mut)] leading-relaxed">
            {lang === 'fa'
              ? `شامل ${state.clients.length} کاربر، ${state.nodes.length} نود، تنظیمات پنل و گواهی‌های ثبت‌شده.`
              : `Includes ${state.clients.length} users, ${state.nodes.length} nodes, settings, and stored certs.`}
          </p>

          <label className="flex items-center justify-between gap-3 py-2.5 px-3 rounded-xl border border-slate-200 dark:border-[var(--fz-line)] bg-slate-50 dark:bg-[var(--fz-bg)] text-xs cursor-pointer">
            <span>
              {lang === 'fa'
                ? 'بکاپ خودکار روزانه روی سرور (نگهداری ۷ نسخه آخر)'
                : 'Daily automatic server backup (keep last 7)'}
            </span>
            <input
              type="checkbox"
              checked={state.settings.autoBackupDaily}
              onChange={(e) => onToggleAutoBackup(e.target.checked)}
              className="w-4 h-4 accent-[var(--fz-acc)]"
            />
          </label>

          <button
            type="button"
            onClick={handleExportZip}
            className="w-full h-11 rounded-xl bg-[var(--fz-acc)] hover:bg-[var(--fz-acc2)] text-[var(--fz-on)] font-semibold text-sm transition-colors cursor-pointer"
          >
            {lang === 'fa' ? 'دانلود بکاپ ZIP' : 'Download Backup ZIP'}
          </button>
        </section>

        {/* Restore */}
        <section className="rounded-xl border border-slate-200 dark:border-[var(--fz-line)] bg-white dark:bg-[var(--fz-card)] p-5 space-y-4">
          <div className="flex items-center gap-2">
            <Upload className="w-4 h-4 text-teal-600 dark:text-[var(--fz-acc)]" />
            <h2 className="text-base font-semibold">
              {lang === 'fa' ? 'بازیابی از فایل ZIP یا JSON' : 'Restore from ZIP or JSON'}
            </h2>
          </div>
          <p className="text-xs text-slate-500 dark:text-[var(--fz-mut)] leading-relaxed">
            {lang === 'fa'
              ? 'کاربران تکراری رد می‌شوند و برای کاربران جدید شناسه و پورت آزاد اختصاص داده می‌شود.'
              : 'Duplicate users are skipped; new entries receive free IDs and ports.'}
          </p>

          <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-[var(--fz-text)] cursor-pointer">
            <input
              type="checkbox"
              checked={restoreCerts}
              onChange={(e) => setRestoreCerts(e.target.checked)}
              className="w-4 h-4 accent-[var(--fz-acc)]"
            />
            {lang === 'fa'
              ? 'بازیابی گواهی‌ها (در سرور واقعی از گواهی فعلی پشتیبان گرفته می‌شود)'
              : 'Restore certificates too (backs up current certs on VPS)'}
          </label>

          <label className="flex items-center justify-center w-full h-11 rounded-xl border border-dashed border-teal-600/60 dark:border-[var(--fz-acc)]/60 bg-teal-50/50 dark:bg-[var(--fz-acc)]/10 text-teal-700 dark:text-[var(--fz-acc)] text-sm font-semibold hover:bg-teal-50 dark:hover:bg-[var(--fz-acc)]/15 transition-colors cursor-pointer">
            <span>{lang === 'fa' ? 'انتخاب فایل بکاپ (.zip / .json)' : 'Choose backup (.zip / .json)'}</span>
            <input
              type="file"
              accept=".zip,.json"
              onChange={handleImportFile}
              className="hidden"
            />
          </label>
        </section>
      </div>

      {message && (
        <div className="rounded-xl border border-teal-300 dark:border-[var(--fz-acc)]/40 bg-teal-50 dark:bg-[var(--fz-acc)]/10 px-4 py-3 text-xs text-teal-800 dark:text-[var(--fz-acc)]">
          {message}
        </div>
      )}
      {error && (
        <div className="rounded-xl border border-red-300 dark:border-red-500/40 bg-red-50 dark:bg-red-500/10 px-4 py-3 text-xs text-red-700 dark:text-red-300">
          {error}
        </div>
      )}

      {/* Shared PEM Certs */}
      <section className="rounded-xl border border-slate-200 dark:border-[var(--fz-line)] bg-white dark:bg-[var(--fz-card)] p-5 space-y-4">
        <div className="flex items-center gap-2">
          <KeyRound className="w-4 h-4 text-teal-600 dark:text-[var(--fz-acc)]" />
          <h2 className="text-base font-semibold">
            {lang === 'fa' ? 'مخزن گواهی‌های مشترک سرور (PEM)' : 'Shared Server Certificates (PEM)'}
          </h2>
        </div>
        <p className="text-xs text-slate-500 dark:text-[var(--fz-mut)]">
          {lang === 'fa'
            ? 'در صورت وارد کردن ca.crt و tc.key/ta.key، این مقادیر به‌صورت خودکار درون تمام فایل‌های .ovpn خروجی قرار می‌گیرند.'
            : 'Paste ca.crt and tc.key/ta.key once to automatically embed them in all exported .ovpn files.'}
        </p>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-mono text-slate-600 dark:text-[var(--fz-mut)] mb-1.5" dir="ltr">
              ca.crt
            </label>
            <textarea
              dir="ltr"
              rows={5}
              value={caDraft}
              onChange={(e) => setCaDraft(e.target.value)}
              placeholder="-----BEGIN CERTIFICATE-----"
              className="w-full p-3 rounded-xl border border-slate-300 dark:border-[var(--fz-line)] bg-slate-50 dark:bg-[var(--fz-bg)] text-xs font-mono focus:outline-none focus:border-teal-600 dark:focus:border-[var(--fz-acc)]"
            />
          </div>
          <div>
            <label className="block text-xs font-mono text-slate-600 dark:text-[var(--fz-mut)] mb-1.5" dir="ltr">
              {state.settings.tlsMode === 'tls-crypt' ? 'tc.key (tls-crypt)' : 'ta.key (tls-auth)'}
            </label>
            <textarea
              dir="ltr"
              rows={5}
              value={tlsDraft}
              onChange={(e) => setTlsDraft(e.target.value)}
              placeholder="-----BEGIN OpenVPN Static key V1-----"
              className="w-full p-3 rounded-xl border border-slate-300 dark:border-[var(--fz-line)] bg-slate-50 dark:bg-[var(--fz-bg)] text-xs font-mono focus:outline-none focus:border-teal-600 dark:focus:border-[var(--fz-acc)]"
            />
          </div>
        </div>

        <div className="flex items-center justify-between gap-3">
          <span className="text-xs text-teal-700 dark:text-[var(--fz-acc)]">{savedCertMsg}</span>
          <button
            type="button"
            onClick={handleSaveCerts}
            className="h-10 px-5 rounded-xl bg-[var(--fz-acc)] hover:bg-[var(--fz-acc2)] text-[var(--fz-on)] text-sm font-semibold cursor-pointer"
          >
            {lang === 'fa' ? 'ذخیره گواهی‌ها' : 'Save Certificates'}
          </button>
        </div>
      </section>
    </div>
  );
}
