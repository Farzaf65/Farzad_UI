import {
  DEFAULT_SETTINGS,
  FarzadState,
  INITIAL_CLIENTS,
  INITIAL_NODES,
  INITIAL_PLANS,
} from '../types/farzad';
import { generateSalt, hashPassword, randomBase32, randomToken } from './crypto';

const STORAGE_KEY = 'farzad_panel_state_v2';
const SESSION_KEY = 'farzad_panel_session_v2';

export async function createDefaultState(): Promise<FarzadState> {
  const salt = generateSalt();
  const passwordHash = await hashPassword('admin', salt);
  return {
    admins: [
      {
        id: 'adm-owner',
        username: 'admin',
        passwordHash,
        salt,
        role: 'owner',
        createdAt: new Date().toISOString(),
      },
    ],
    settings: {
      ...DEFAULT_SETTINGS,
      twoFactorSecret: randomBase32(16),
    },
    nodes: INITIAL_NODES.map((n) => ({
      ...n,
      token: n.token || `fzd_${randomToken(14)}`,
      lastHeartbeat: new Date().toISOString(),
    })),
    clients: INITIAL_CLIENTS,
    plans: INITIAL_PLANS,
    sharedCerts: {
      caCert: '',
      tlsKey: '',
    },
    lang: 'fa',
    theme: 'dark',
    updatedAt: new Date().toISOString(),
  };
}

export async function loadFarzadState(): Promise<FarzadState> {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      const def = await createDefaultState();
      saveFarzadState(def);
      return def;
    }
    const parsed = JSON.parse(raw) as Partial<FarzadState>;
    if (!parsed || !parsed.settings || !Array.isArray(parsed.clients)) {
      const def = await createDefaultState();
      saveFarzadState(def);
      return def;
    }
    const def = await createDefaultState();
    return {
      admins: Array.isArray(parsed.admins) && parsed.admins.length > 0 ? parsed.admins : def.admins,
      settings: {
        ...DEFAULT_SETTINGS,
        ...parsed.settings,
        twoFactorSecret: parsed.settings.twoFactorSecret || randomBase32(16),
        proxy: { ...DEFAULT_SETTINGS.proxy, ...(parsed.settings.proxy || {}) },
        vless: { ...DEFAULT_SETTINGS.vless, ...(parsed.settings.vless || {}) },
      },
      nodes: Array.isArray(parsed.nodes)
        ? parsed.nodes.filter((n) => !(n.id === 'node-main' && !n.primaryIp))
        : [],
      clients: parsed.clients,
      plans: Array.isArray(parsed.plans) ? parsed.plans : [],
      sharedCerts: {
        caCert: parsed.sharedCerts?.caCert ?? '',
        tlsKey: parsed.sharedCerts?.tlsKey ?? '',
      },
      lang: parsed.lang === 'en' ? 'en' : 'fa',
      theme: parsed.theme === 'light' ? 'light' : 'dark',
      updatedAt: parsed.updatedAt ?? new Date().toISOString(),
    };
  } catch {
    return createDefaultState();
  }
}

export function saveFarzadState(state: FarzadState): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadSessionUser(): string | null {
  try {
    return window.sessionStorage.getItem(SESSION_KEY) || window.localStorage.getItem(SESSION_KEY);
  } catch {
    return null;
  }
}

export function saveSessionUser(username: string | null): void {
  try {
    if (!username) {
      window.sessionStorage.removeItem(SESSION_KEY);
      window.localStorage.removeItem(SESSION_KEY);
    } else {
      window.sessionStorage.setItem(SESSION_KEY, username);
    }
  } catch {
    // Ignore
  }
}
