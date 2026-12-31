import { ClientProtocol, DurationUnit, FarzadClient, FarzadNode, NodeRole, ServicePlan } from '../types/farzad';

export interface ServerHealth {
  status: string;
  panel: string;
  version: string;
  host: string;
  panel_port: number;
  udp_port: number;
  tcp_port: number;
  ovpn_ready?: boolean;
  country_code?: string;
  country_name_en?: string;
  country_name_fa?: string;
  city?: string;
  isp?: string;
}

export interface ServerMetrics {
  cpu_pct: number;
  cpu_load_1m: number;
  ram_pct: number;
  disk_pct: number;
  uptime_sec: number;
  timestamp: number;
}

export interface GeoIpResult {
  ip: string;
  country_code: string;
  country_name_en: string;
  country_name_fa: string;
  city: string;
  isp: string;
}

export interface PublicSubInfo {
  uid: string;
  name: string;
  display_name?: string | null;
  protocol: ClientProtocol;
  port: number;
  endpoint: string;
  country_code: string;
  status: 'active' | 'revoked';
  online: boolean;
  created_at: string;
  expires_at: string | null;
  download_gb: number;
  upload_gb: number;
  today_gb: number;
  total_limit_gb: number;
  speed_limit_mbps: number;
  vpn_username: string;
  vpn_password: string;
  sub_token: string;
  panel_port: number;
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
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 5000);
  try {
    const res = await fetch('/api/health', { cache: 'no-store', signal: controller.signal });
    if (!res.ok) return null;
    const data = (await res.json()) as Partial<ServerHealth>;
    if (data?.status === 'ok' && data?.panel === 'Farzad') {
      return data as ServerHealth;
    }
    return null;
  } catch {
    return null;
  } finally {
    window.clearTimeout(timer);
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

async function triggerBlobDownload(res: Response, fallbackName: string): Promise<void> {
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
  const disposition = res.headers.get('Content-Disposition') || '';
  const match = disposition.match(/filename="?([^";]+)"?/i);
  const filename = match?.[1] || fallbackName;
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export async function apiDownloadClientOvpn(uid: string, fallbackName: string): Promise<void> {
  const token = getApiToken();
  const headers = new Headers();
  if (token) headers.set('Authorization', `Bearer ${token}`);
  const res = await fetch(`/api/clients/${encodeURIComponent(uid)}/ovpn`, { headers });
  await triggerBlobDownload(res, fallbackName);
}

export async function apiDownloadSubOvpn(
  subToken: string,
  fallbackName: string,
): Promise<void> {
  const res = await fetch(`/sub/${encodeURIComponent(subToken)}/download`);
  await triggerBlobDownload(res, fallbackName);
}

export async function apiFetchPublicSub(subToken: string): Promise<PublicSubInfo> {
  const res = await fetch(`/api/sub/${encodeURIComponent(subToken)}`, { cache: 'no-store' });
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
  return (await res.json()) as PublicSubInfo;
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

export async function apiLookupGeoIp(ip: string): Promise<GeoIpResult> {
  return apiRequest<GeoIpResult>(`/api/geoip?ip=${encodeURIComponent(ip.trim())}`);
}

export function mapServerClient(r: Record<string, unknown>): FarzadClient {
  return {
    id: Number(r.id || 0),
    uid: String(r.uid || ''),
    name: String(r.name || ''),
    displayName: r.display_name ? String(r.display_name) : undefined,
    protocol: (r.protocol as ClientProtocol) || 'udp',
    port: Number(r.port || 1194),
    nodeId: String(r.node_id || ''),
    endpointOverride: String(r.endpoint_override || ''),
    speedLimitMbps: Number(r.speed_limit_mbps || 0),
    dailyLimitGb: Number(r.daily_limit_gb || 0),
    totalLimitGb: Number(r.total_limit_gb || 0),
    durationValue: Number(r.duration_value || 0),
    durationUnit: (r.duration_unit as DurationUnit) || 'days',
    createdAt: String(r.created_at || new Date().toISOString()),
    expiresAt: r.expires_at ? String(r.expires_at) : null,
    status: r.status === 'revoked' ? 'revoked' : 'active',
    online: Boolean(r.online),
    internalIp: '',
    lastSeen: String(r.created_at || new Date().toISOString()),
    downloadGb: Number(r.download_gb || 0),
    uploadGb: Number(r.upload_gb || 0),
    todayGb: Number(r.today_gb || 0),
    instantSpeedMbps: 0,
    downloadPassword: String(r.download_password || ''),
    vpnUsername: r.vpn_username ? String(r.vpn_username) : undefined,
    vpnPassword: r.vpn_password_plain ? String(r.vpn_password_plain) : undefined,
    primaryDns: r.primary_dns ? String(r.primary_dns) : undefined,
    secondaryDns: r.secondary_dns ? String(r.secondary_dns) : undefined,
    subToken: String(r.sub_token || ''),
  };
}

export function mapServerNode(r: Record<string, unknown>): FarzadNode {
  const extraRaw = String(r.extra_ips || '');
  return {
    id: String(r.id || ''),
    name: String(r.name || ''),
    countryCode: String(r.country_code || ''),
    countryNameFa: String(r.country_name_fa || ''),
    countryNameEn: String(r.country_name_en || ''),
    role: (r.role as NodeRole) || 'exit',
    primaryIp: String(r.primary_ip || ''),
    extraIps: extraRaw
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
    domain: String(r.domain || ''),
    connectedExitId: r.connected_exit_id ? String(r.connected_exit_id) : undefined,
    mode: r.mode === 'tunnel' ? 'tunnel' : 'direct',
    status: r.status === 'offline' ? 'offline' : 'active',
    token: String(r.token || ''),
    lastHeartbeat: String(r.last_heartbeat || new Date().toISOString()),
  };
}

export function mapServerPlan(r: Record<string, unknown>): ServicePlan {
  return {
    id: String(r.id || ''),
    title: String(r.title || ''),
    durationValue: Number(r.duration_value || 0),
    durationUnit: (r.duration_unit as DurationUnit) || 'days',
    totalLimitGb: Number(r.total_limit_gb || 0),
    dailyLimitGb: Number(r.daily_limit_gb || 0),
    speedLimitMbps: Number(r.speed_limit_mbps || 0),
    protocol: (r.protocol as ClientProtocol) || 'udp',
    createdAt: String(r.created_at || new Date().toISOString()),
  };
}

export async function apiFetchClients(): Promise<FarzadClient[]> {
  const rows = await apiRequest<Array<Record<string, unknown>>>('/api/clients');
  return rows.map(mapServerClient);
}

export async function apiFetchNodes(): Promise<FarzadNode[]> {
  const rows = await apiRequest<Array<Record<string, unknown>>>('/api/nodes');
  return rows.map(mapServerNode);
}

export async function apiFetchPlans(): Promise<ServicePlan[]> {
  const rows = await apiRequest<Array<Record<string, unknown>>>('/api/plans');
  return rows.map(mapServerPlan);
}
