import { FarzadClient, PanelSettings } from '../types/farzad';

export function sanitizeName(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
}

export function getNextAvailablePort(clients: FarzadClient[], settings: PanelSettings): number {
  const used = new Set(clients.map((c) => c.port));
  let p = settings.tunnelPortRangeStart || 1196;
  while (used.has(p)) p += 1;
  return p;
}
