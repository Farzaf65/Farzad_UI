import { useState } from 'react';
import { Check, Copy, Download } from 'lucide-react';
import { copyToClipboard, downloadTextFile } from '../lib/download';
import { Lang } from '../types/farzad';

interface CodeBlockProps {
  title: string;
  code: string;
  filename?: string;
  maxHeightClass?: string;
  lang?: Lang;
}

export function CodeBlock({
  title,
  code,
  filename,
  maxHeightClass = 'max-h-[420px]',
  lang = 'fa',
}: CodeBlockProps) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    const ok = await copyToClipboard(code);
    if (ok) {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    }
  };

  const handleDownload = () => {
    if (!filename) return;
    downloadTextFile(filename, code);
  };

  return (
    <div className="rounded-xl border border-slate-200 dark:border-[#233149] bg-white dark:bg-[#121B2E] overflow-hidden">
      <div className="flex items-center justify-between gap-3 px-4 py-2.5 border-b border-slate-200 dark:border-[#233149] bg-slate-50 dark:bg-[#0E1626]">
        <span className="text-xs font-medium text-slate-700 dark:text-[#9FB0CC] font-mono code-surface truncate">
          {title}
        </span>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleCopy}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-[#233149] bg-white dark:bg-[#121B2E] text-slate-700 dark:text-[#E8EEF9] hover:border-teal-500/60 dark:hover:border-[#3DD6C3]/60 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {copied ? (
              <>
                <Check className="w-3.5 h-3.5 text-teal-600 dark:text-[#3DD6C3]" />
                {lang === 'fa' ? 'کپی شد' : 'Copied'}
              </>
            ) : (
              <>
                <Copy className="w-3.5 h-3.5" />
                {lang === 'fa' ? 'کپی' : 'Copy'}
              </>
            )}
          </button>
          {filename && (
            <button
              type="button"
              onClick={handleDownload}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold rounded-lg bg-[#3DD6C3] hover:bg-[#2EC2B0] text-[#081A18] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              {lang === 'fa' ? 'دانلود' : 'Download'}
            </button>
          )}
        </div>
      </div>
      <pre
        className={`code-surface thin-scroll p-4 text-[12px] leading-relaxed overflow-auto bg-[#070C16] text-[#DCE7F7] ${maxHeightClass}`}
      >
        <code>{code}</code>
      </pre>
    </div>
  );
}
