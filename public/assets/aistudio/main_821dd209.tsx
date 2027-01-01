import {useEffect, useState} from 'react';
import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import './theme.css';

// 24 hues x 5 styles = 120 color themes
const STYLES = [
  {name: 'نئون', c: 0.17, l: 80, mix: 90},
  {name: 'پاستلی', c: 0.09, l: 84, mix: 50},
  {name: 'عمیق', c: 0.15, l: 72, mix: 40},
  {name: 'ترکیبی', c: 0.17, l: 78, mix: 150},
  {name: 'سایبر', c: 0.2, l: 78, mix: 210},
];
const HUES = Array.from({length: 24}, (_, i) => i * 15);
const KEY = 'farzad_palette';

function saved(): [number, number] {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) || '');
    if (STYLES[v[0]] && HUES.includes(v[1])) return [v[0], v[1]];
  } catch {
    /* storage unavailable or empty */
  }
  return [0, 180];
}

function ThemePicker() {
  const [open, setOpen] = useState(false);
  const [[style, hue], setPick] = useState(saved);

  useEffect(() => {
    const s = STYLES[style];
    const root = document.documentElement.style;
    root.setProperty('--fz-h', String(hue));
    root.setProperty('--fz-h2', String((hue + s.mix) % 360));
    root.setProperty('--fz-c', String(s.c));
    root.setProperty('--fz-l', s.l + '%');
    try {
      localStorage.setItem(KEY, JSON.stringify([style, hue]));
    } catch {
      /* ignore */
    }
  }, [style, hue]);

  return (
    <>
      <button type="button" className="fz-fab" aria-label="رنگ پنل" aria-expanded={open} onClick={() => setOpen(!open)} />
      {open && (
        <div className="fz-sheet" dir="rtl">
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
                    style={{background: `linear-gradient(135deg, oklch(${s.l}% ${s.c} ${h}), oklch(${s.l}% ${s.c} ${(h + s.mix) % 360}))`}}
                    onClick={() => setPick([i, h])}
                  />
                ))}
              </div>
            </div>
          ))}
        </div>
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
