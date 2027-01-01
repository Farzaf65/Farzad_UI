import { useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { CRYPTO_WALLETS, DONATION_CARD, Lang } from '../types/farzad';
import { copyToClipboard } from '../lib/download';

interface DonateViewProps {
  lang: Lang;
}

function WalletIcon({ id }: { id: string }) {
  if (id === 'ton') {
    return (
      <div className="w-11 h-11 rounded-full bg-[#0098EA] flex items-center justify-center shrink-0">
        <svg viewBox="0 0 24 24" className="w-6 h-6 fill-white" aria-hidden="true">
          <path d="M12 21L4 8.5c-.6-1 .1-2.5 1.3-2.5h13.4c1.2 0 1.9 1.5 1.3 2.5L12 21zm-1-4.8V8H7.2c-.4 0-.7.5-.5.8L11 16.2zm2 0l4.3-7.4c.2-.3-.1-.8-.5-.8H13v8.2z" />
        </svg>
      </div>
    );
  }
  if (id === 'usdt-trc20') {
    return (
      <div className="w-11 h-11 rounded-full bg-gradient-to-br from-[#26A17B] to-[#1A7A5D] flex items-center justify-center shrink-0 relative">
        <span className="text-white font-bold text-lg leading-none">₮</span>
        <span className="w-4 h-4 rounded-full bg-[#EF0027] border-2 border-[var(--fz-card)] absolute -bottom-0.5 -end-0.5" />
      </div>
    );
  }
  if (id === 'trx') {
    return (
      <div className="w-11 h-11 rounded-full bg-[#EF0027] flex items-center justify-center shrink-0">
        <svg viewBox="0 0 24 24" className="w-6 h-6 fill-none stroke-white stroke-[1.7]" aria-hidden="true">
          <path d="M4 6l15 2-8 12L4 6zm0 0l9 5 6-3m-6 3l-2 9" strokeLinejoin="round" />
        </svg>
      </div>
    );
  }
  if (id === 'usdt-ton') {
    return (
      <div className="w-11 h-11 rounded-full bg-gradient-to-br from-[#26A17B] to-[#0098EA] flex items-center justify-center shrink-0 relative">
        <span className="text-white font-bold text-lg leading-none">₮</span>
        <span className="w-4 h-4 rounded-full bg-[#0098EA] border-2 border-[var(--fz-card)] absolute -bottom-0.5 -end-0.5" />
      </div>
    );
  }
  // NOT coin: clean white triangle emblem inside dark circle
  return (
    <div className="w-11 h-11 rounded-full bg-black border border-[var(--fz-line)] flex items-center justify-center shrink-0">
      <svg viewBox="0 0 24 24" className="w-6 h-6 fill-none stroke-white stroke-[2.2]" aria-hidden="true">
        <path d="M12 4L4.5 18h15L12 4zm0 0v14" strokeLinejoin="round" strokeLinecap="round" />
      </svg>
    </div>
  );
}

export function DonateView({ lang }: DonateViewProps) {
  const [tab, setTab] = useState<'rial' | 'crypto'>('rial');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const handleCopy = async (id: string, value: string) => {
    const ok = await copyToClipboard(value);
    if (ok) {
      setCopiedId(id);
      window.setTimeout(() => setCopiedId(null), 1800);
    }
  };

  return (
    <div className="max-w-lg mx-auto space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-[var(--fz-text)]">
          {lang === 'fa' ? 'حمایت از Farzad' : 'Support Farzad'}
        </h1>
        <p className="mt-1.5 text-sm text-slate-500 dark:text-[var(--fz-mut)]">
          {lang === 'fa'
            ? 'این پنل رایگان است؛ حمایت اختیاری است.'
            : 'This panel is free; donations are completely optional.'}
        </p>
      </div>

      {/* Segmented switch */}
      <div className="grid grid-cols-2 gap-1.5 p-1.5 rounded-2xl border border-slate-200 dark:border-[var(--fz-line)] bg-white dark:bg-[var(--fz-side)]">
        <button
          type="button"
          onClick={() => setTab('rial')}
          className={`h-11 rounded-xl text-xs sm:text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap ${
            tab === 'rial'
              ? 'bg-[var(--fz-acc)] text-[var(--fz-on)]'
              : 'text-slate-600 dark:text-[var(--fz-mut)] hover:text-slate-900 dark:hover:text-[var(--fz-text)]'
          }`}
        >
          {lang === 'fa' ? 'حمایت ریالی (تومان)' : 'Rial (Card)'}
        </button>
        <button
          type="button"
          onClick={() => setTab('crypto')}
          className={`h-11 rounded-xl text-xs sm:text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap ${
            tab === 'crypto'
              ? 'bg-[var(--fz-acc)] text-[var(--fz-on)]'
              : 'text-slate-600 dark:text-[var(--fz-mut)] hover:text-slate-900 dark:hover:text-[var(--fz-text)]'
          }`}
        >
          {lang === 'fa' ? 'حمایت کریپتو (ارز دیجیتال)' : 'Crypto Wallets'}
        </button>
      </div>

      {tab === 'rial' ? (
        <div className="space-y-4">
          {/* Gold Bank Keshavarzi card */}
          <div className="relative overflow-hidden rounded-2xl p-6 text-[#1E2414] bg-gradient-to-br from-[#DEC568] via-[#D4B852] to-[#C6A43E] shadow-xl">
            <div className="flex items-start justify-between gap-4">
              <div>
                <div className="text-lg font-extrabold text-[#165A2B] leading-tight">
                  {DONATION_CARD.bankFa}
                </div>
                <div className="text-[10px] font-bold tracking-wider text-[#165A2B]/90 uppercase mt-0.5" dir="ltr">
                  {DONATION_CARD.bankEn}
                </div>
              </div>
              <div className="text-[10px] font-bold tracking-wide text-[#165A2B] uppercase leading-tight text-end" dir="ltr">
                DEBIT
                <br />
                CARD
              </div>
            </div>

            {/* Red stripe */}
            <div className="mt-3 -mx-6 h-2.5 bg-[#D12B2B]" />

            {/* EMV Chip */}
            <div className="mt-5 flex items-center justify-end">
              <div className="w-11 h-8 rounded-md bg-[#EFE1A8] border border-[#9E8739]/60 shadow-inner" />
            </div>

            {/* Card number in exact LTR grouping */}
            <div
              dir="ltr"
              className="mt-4 flex items-center justify-between text-xl sm:text-2xl font-bold font-mono tabular-nums tracking-wider text-[#1F1F18]"
            >
              {DONATION_CARD.groups.map((grp, i) => (
                <span key={i}>{grp}</span>
              ))}
            </div>

            <div className="mt-4 text-sm font-bold text-[#1F1F18]">
              {lang === 'fa' ? DONATION_CARD.holderFa : DONATION_CARD.holderEn}
            </div>
          </div>

          <button
            type="button"
            onClick={() => handleCopy('card', DONATION_CARD.numberRaw)}
            className="w-full h-12 rounded-xl bg-[var(--fz-acc)] hover:bg-[var(--fz-acc2)] text-[var(--fz-on)] font-bold text-sm inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
          >
            {copiedId === 'card' ? (
              <>
                <Check className="w-4 h-4" />
                {lang === 'fa' ? 'شماره کارت کپی شد' : 'Card number copied'}
              </>
            ) : (
              <>
                <Copy className="w-4 h-4" />
                {lang === 'fa' ? 'کپی شماره کارت' : 'Copy Card Number'}
              </>
            )}
          </button>

          <p className="text-center text-xs text-slate-500 dark:text-[var(--fz-mut)]">
            {lang === 'fa'
              ? `کارت‌به‌کارت به نام ${DONATION_CARD.holderFa}`
              : `Card-to-card transfer to ${DONATION_CARD.holderEn}`}
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {CRYPTO_WALLETS.map((wallet) => {
            const isCopied = copiedId === wallet.id;
            return (
              <div
                key={wallet.id}
                className="rounded-2xl border border-slate-200 dark:border-[var(--fz-line)] bg-white dark:bg-[var(--fz-card)] p-4 space-y-3"
              >
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <WalletIcon id={wallet.id} />
                    <div className="min-w-0">
                      <div className="text-sm font-bold text-slate-900 dark:text-[var(--fz-text)]" dir="ltr">
                        {wallet.name}
                      </div>
                      <div className="text-xs text-slate-500 dark:text-[var(--fz-mut)]">
                        {lang === 'fa' ? wallet.networkFa : wallet.networkEn}
                      </div>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => handleCopy(wallet.id, wallet.address)}
                    className="h-10 px-4 rounded-xl border border-teal-500/40 dark:border-[var(--fz-acc)]/35 bg-teal-50 dark:bg-[#0D3233] text-teal-800 dark:text-[var(--fz-acc)] text-xs font-semibold hover:bg-teal-100 dark:hover:bg-[#124244] transition-colors shrink-0 cursor-pointer"
                  >
                    {isCopied
                      ? lang === 'fa'
                        ? 'کپی شد'
                        : 'Copied'
                      : lang === 'fa'
                        ? 'کپی'
                        : 'Copy'}
                  </button>
                </div>

                <div
                  dir="ltr"
                  className="rounded-xl bg-slate-50 dark:bg-[var(--fz-bg)] border border-slate-200/80 dark:border-[var(--fz-line)]/80 px-3 py-2.5 text-xs font-mono text-slate-800 dark:text-[var(--fz-text)] break-all select-all"
                >
                  {wallet.address}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
