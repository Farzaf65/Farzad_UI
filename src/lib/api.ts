export interface ServerHealth {
  status: string;
  panel: string;
  version: string;
  host: string;
  panel_port: number;
  udp_port: number;
  tcp_port: number;
}

export interface ServerMetrics {
  cpu_pct: number;
  cpu_load_1m: number;
  ram_pct: number;
  disk_pct: number;
  uptime_sec: number;
  timestamp: number;
}

const TOKEN_KEY = 'farzad_api_token_v1';

export function getApiToken(): string | null {
  try {
    return window.sessionStorage.getItem(TOKEN_KEY) || window.localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

export function setApiToken(token: string | null): void {
  try {
    if (!token) {
      window.sessionStorage.removeItem(TOKEN_KEY);
      window.localStorage.removeItem(TOKEN_KEY);
    } else {
      window.sessionStorage.setItem(TOKEN_KEY, token);
    }
  } catch {
    // Ignore storage errors
  }
}

export async function probeServerHealth(): Promise<ServerHealth | null> {
  try {
    const res = await fetch('/api/health', { cache: 'no-store' });
    if (!res.ok) return null;
    const data = (await res.json()) as Partial<ServerHealth>;
    if (data?.status === 'ok' && data?.panel === 'Farzad') {
      return data as ServerHealth;
    }
    return null;
  } catch {
    return null;
  }
}

export async function apiRequest<T>(
  path: string,
  options: RequestInit = {},
): Promise<T> {
  const token = getApiToken();
  const headers = new Headers(options.headers || {});
  if (options.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  if (token && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  const res = await fetch(path, { ...options, headers });
  if (!res.ok) {
    let message = `HTTP ${res.status}`;
    try {
      const err = (await res.json()) as { detail?: string };
      if (err?.detail) message = err.detail;
    } catch {
      // Ignore parse error
    }
    throw new Error(message);
  }
  return (await res.json()) as T;
}

export async function apiLogin(
  username: string,
  password: string,
  totp: string,
): Promise<{ token: string; username: string }> {
  return apiRequest<{ token: string; username: string }>('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ username, password, totp }),
  });
}

export async function apiFetchMetrics(): Promise<ServerMetrics> {
  return apiRequest<ServerMetrics>('/api/metrics');
}
