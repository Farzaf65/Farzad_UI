import { FIXED_SIGNATURE, Lang } from '../types/farzad';

interface SignatureFooterProps {
  lang: Lang;
  compact?: boolean;
}

export function SignatureFooter({ lang, compact = false }: SignatureFooterProps) {
  return (
    <footer
      className={`w-full text-center text-xs text-slate-500 dark:text-[var(--fz-mut)] select-none ${
        compact ? 'py-4 px-4' : 'py-5 px-4 border-t border-slate-200/80 dark:border-[var(--fz-line)]/70'
      }`}
    >
      <div className="flex flex-wrap items-center justify-center gap-x-2 gap-y-1 leading-relaxed">
        <span>{lang === 'fa' ? 'کانال' : 'Channel'}</span>
        <a
          href={FIXED_SIGNATURE.channelUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="font-mono text-slate-700 dark:text-[var(--fz-text)] hover:text-teal-600 dark:hover:text-[var(--fz-acc)] transition-colors"
          dir="ltr"
        >
          {FIXED_SIGNATURE.channel}
        </a>
        <span className="opacity-50">·</span>
        <span>{lang === 'fa' ? 'پشتیبانی' : 'Support'}</span>
        <a
          href={FIXED_SIGNATURE.supports[0].url}
          target="_blank"
          rel="noopener noreferrer"
          className="font-mono text-slate-700 dark:text-[var(--fz-text)] hover:text-teal-600 dark:hover:text-[var(--fz-acc)] transition-colors"
          dir="ltr"
        >
          {FIXED_SIGNATURE.supports[0].handle}
        </a>
        <span className="opacity-50">·</span>
        <a
          href={FIXED_SIGNATURE.supports[1].url}
          target="_blank"
          rel="noopener noreferrer"
          className="font-mono text-slate-700 dark:text-[var(--fz-text)] hover:text-teal-600 dark:hover:text-[var(--fz-acc)] transition-colors"
          dir="ltr"
        >
          {FIXED_SIGNATURE.supports[1].handle}
        </a>
      </div>
    </footer>
  );
}
