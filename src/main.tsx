import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import './theme.css';

// 24 hues x 5 styles = 120 color themes
const STYLES = [
  { name: 'نئون', c: 0.17, l: 80, mix: 90 },
  { name: 'پاستلی', c: 0.09, l: 84, mix: 50 },
  { name: 'عمیق', c: 0.15, l: 72, mix: 40 },
  { name: 'ترکیبی', c: 0.17, l: 78, mix: 150 },
  { name: 'سایبر', c: 0.2, l: 78, mix: 210 },
];
const HUES = Array.from({ length: 24 }, (_, i) => i * 15);
const KEY = 'farzad_palette';

function readSavedPalette(): [number, number] {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return [0, 180];
    const v: unknown = JSON.parse(raw);
    if (
      Array.isArray(v) &&
      typeof v[0] === 'number' &&
      typeof v[1] === 'number' &&
      STYLES[v[0]] &&
      HUES.includes(v[1])
    ) {
      return [v[0], v[1]];
    }
  } catch {
    /* storage unavailable or malformed */
  }
  return [0, 180];
}

function ThemePicker() {
  const [open, setOpen] = useState(false);
  const [[style, hue], setPick] = useState<[number, number]>(readSavedPalette);

  useEffect(() => {
    const s = STYLES[style];
    const root = document.documentElement.style;
    root.setProperty('--fz-h', String(hue));
    root.setProperty('--fz-h2', String((hue + s.mix) % 360));
    root.setProperty('--fz-c', String(s.c));
    root.setProperty('--fz-l', `${s.l}%`);
    try {
      localStorage.setItem(KEY, JSON.stringify([style, hue]));
    } catch {
      /* ignore */
    }
  }, [style, hue]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open]);

  return (
    <>
      <button
        type="button"
        className="fz-fab"
        aria-label="رنگ پنل"
        title="رنگ پنل (۱۲۰ تم)"
        aria-expanded={open}
        onClick={() => setOpen((prev) => !prev)}
      />
      {open && (
        <>
          <div className="fz-sheet-backdrop" onClick={() => setOpen(false)} aria-hidden="true" />
          <div className="fz-sheet thin-scroll" dir="rtl" role="dialog" aria-label="انتخاب تم رنگی">
            <div className="fz-sheet-head">
              <span>رنگ پنل ({STYLES[style].name})</span>
              <button
                type="button"
                className="fz-sheet-close"
                aria-label="بستن"
                onClick={() => setOpen(false)}
              >
                ×
              </button>
            </div>
            {STYLES.map((s, i) => (
              <div key={s.name}>
                <h4>{s.name}</h4>
                <div className="fz-grid">
                  {HUES.map((h) => (
                    <button
                      key={h}
                      type="button"
                      className="fz-dot"
                      aria-label={`${s.name} ${h}`}
                      aria-pressed={i === style && h === hue}
                      style={{
                        background: `linear-gradient(135deg, oklch(${s.l}% ${s.c} ${h}), oklch(${s.l}% ${s.c} ${(h + s.mix) % 360}))`,
                      }}
                      onClick={() => setPick([i, h])}
                    />
                  ))}
                </div>
              </div>
            ))}
          </div>
        </>
      )}
    </>
  );
}

createRoot(document.getElementById('root')!).render(
  <>
    <App />
    <ThemePicker />
  </>,
);
