import { lazy, Suspense, useEffect, useState } from 'react';
import {
  Activity,
  Archive,
  BarChart3,
  ChevronDown,
  Globe,
  Heart,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  Server,
  Settings,
  Shield,
  Sun,
  UserCog,
  Users,
  X,
} from 'lucide-react';
import {
  ClientProtocol,
  DEFAULT_SETTINGS,
  DurationUnit,
  FarzadAdmin,
  FarzadClient,
  FarzadNode,
  FarzadState,
  NavKey,
  PanelSettings,
  ServicePlan,
  SharedCertificates,
} from './types/farzad';
import {
  loadFarzadState,
  loadSessionUser,
  saveFarzadState,
  saveSessionUser,
} from './lib/farzadStorage';
import { getNextAvailablePort, sanitizeName } from './lib/farzadUtils';
import { randomPassword, randomPin, randomToken } from './lib/crypto';
import {
  apiFetchClients,
  apiFetchMetrics,
  apiFetchNodes,
  apiFetchPlans,
  apiFetchPublicSub,
  apiRequest,
  getApiToken,
  mapServerClient,
  probeServerHealth,
  ServerMetrics,
  setApiToken,
} from './lib/api';
import { LoginView } from './components/LoginView';
import { SignatureFooter } from './components/SignatureFooter';
import type { RenewPayload } from './components/ClientsView';

const DashboardView = lazy(() =>
  import('./components/DashboardView').then((m) => ({ default: m.DashboardView })),
);
const NetworkUsageView = lazy(() =>
  import('./components/NetworkUsageView').then((m) => ({ default: m.NetworkUsageView })),
);
const UserUsageView = lazy(() =>
  import('./components/UserUsageView').then((m) => ({ default: m.UserUsageView })),
);
const ClientsView = lazy(() =>
  import('./components/ClientsView').then((m) => ({ default: m.ClientsView })),
);
const ClientFormModal = lazy(() =>
  import('./components/ClientFormModal').then((m) => ({ default: m.ClientFormModal })),
);
const SubPortalView = lazy(() =>
  import('./components/SubPortalView').then((m) => ({ default: m.SubPortalView })),
);
const NodesView = lazy(() =>
  import('./components/NodesView').then((m) => ({ default: m.NodesView })),
);
const BackupView = lazy(() =>
  import('./components/BackupView').then((m) => ({ default: m.BackupView })),
);
const AdvancedView = lazy(() =>
  import('./components/AdvancedView').then((m) => ({ default: m.AdvancedView })),
);
const DonateView = lazy(() =>
  import('./components/DonateView').then((m) => ({ default: m.DonateView })),
);

function computeExpiresAt(value: number, unit: DurationUnit, baseMs?: number): string | null {
  if (!value || value <= 0) return null;
  const start = baseMs && baseMs > Date.now() ? baseMs : Date.now();
  const mult =
    unit === 'minutes' ? 60_000 : unit === 'hours' ? 3_600_000 : 86_400_000;
  return new Date(start + value * mult).toISOString();
}

export default function App() {
  const [state, setState] = useState<FarzadState | null>(null);
  const [currentUser, setCurrentUser] = useState<string | null>(() => loadSessionUser());
  const [activeNav, setActiveNav] = useState<NavKey>('dashboard');
  const [advExpanded, setAdvExpanded] = useState(false);
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const [portalClientUid, setPortalClientUid] = useState<string | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingClient, setEditingClient] = useState<FarzadClient | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [serverMode, setServerMode] = useState(false);
  const [metrics, setMetrics] = useState<ServerMetrics | null>(null);
  const [directSubToken] = useState<string | null>(() => {
    const m = window.location.pathname.match(/^\/sub\/([^/?#]+)/);
    return m ? decodeURIComponent(m[1]) : null;
  });
  const [directSubClient, setDirectSubClient] = useState<FarzadClient | null>(null);
  const [directSubError, setDirectSubError] = useState<string | null>(null);
  const [directSubLoading, setDirectSubLoading] = useState<boolean>(() => {
    return /^\/sub\/[^/?#]+/.test(window.location.pathname);
  });

  const showToast = (msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast(null), 2400);
  };

  const hydrateFromServer = async () => {
    if (!getApiToken()) return;
    try {
      const [srvClients, srvNodes, srvPlans] = await Promise.all([
        apiFetchClients(),
        apiFetchNodes(),
        apiFetchPlans(),
      ]);
      setState((prev) =>
        prev
          ? {
              ...prev,
              clients: srvClients,
              nodes: srvNodes,
              plans: srvPlans,
              updatedAt: new Date().toISOString(),
            }
          : prev,
      );
    } catch {
      // Token may be expired; leave state as-is
    }
  };

  const loadDirectSub = async (token: string, isServer: boolean, localClients: FarzadClient[] = []) => {
    setDirectSubLoading(true);
    setDirectSubError(null);
    if (isServer) {
      try {
        const info = await apiFetchPublicSub(token);
        const mapped: FarzadClient = {
          id: 0,
          uid: info.uid,
          name: info.name,
          displayName: info.display_name || undefined,
          protocol: info.protocol,
          port: info.port,
          nodeId: '',
          endpointOverride: info.endpoint,
          speedLimitMbps: info.speed_limit_mbps,
          dailyLimitGb: 0,
          totalLimitGb: info.total_limit_gb,
          durationValue: 0,
          durationUnit: 'days',
          createdAt: info.created_at,
          expiresAt: info.expires_at,
          status: info.status,
          online: info.online,
          internalIp: '',
          lastSeen: info.created_at,
          downloadGb: info.download_gb,
          uploadGb: info.upload_gb,
          todayGb: info.today_gb,
          instantSpeedMbps: 0,
          downloadPassword: '',
          vpnUsername: info.vpn_username,
          vpnPassword: info.vpn_password,
          subToken: info.sub_token,
        };
        setDirectSubClient(mapped);
        setState((prev) =>
          prev
            ? {
                ...prev,
                settings: {
                  ...prev.settings,
                  countryCode: info.country_code || prev.settings.countryCode,
                  panelPort: info.panel_port || prev.settings.panelPort,
                },
              }
            : prev,
        );
      } catch (err) {
        setDirectSubError(err instanceof Error ? err.message : 'Subscription link not found');
      } finally {
        setDirectSubLoading(false);
      }
    } else {
      const found = localClients.find((c) => c.subToken === token) || null;
      if (!found) {
        setDirectSubError('Subscription link not found');
      }
      setDirectSubClient(found);
      setDirectSubLoading(false);
    }
  };

  useEffect(() => {
    let active = true;
    const buildFallbackState = (): FarzadState => ({
      admins: [],
      settings: { ...DEFAULT_SETTINGS },
      nodes: [],
      clients: [],
      plans: [],
      sharedCerts: { caCert: '', tlsKey: '' },
      lang: 'fa',
      theme: 'dark',
      updatedAt: new Date().toISOString(),
    });

    (async () => {
      let loaded: FarzadState;
      try {
        loaded = await loadFarzadState();
      } catch {
        loaded = buildFallbackState();
      }
      let health = null;
      try {
        health = await probeServerHealth();
      } catch {
        health = null;
      }
      if (!active) return;
      const isServer = Boolean(health);
      if (health) {
        setServerMode(true);
        loaded.settings.serverIp = health.host || loaded.settings.serverIp;
        loaded.settings.panelPort = health.panel_port || loaded.settings.panelPort;
        loaded.settings.portalPort = health.panel_port || loaded.settings.portalPort;
        loaded.settings.udpPort = health.udp_port || loaded.settings.udpPort;
        loaded.settings.tcpPort = health.tcp_port || loaded.settings.tcpPort;
        loaded.settings.countryCode = health.country_code || '';
        loaded.settings.countryNameEn = health.country_name_en || '';
        loaded.settings.countryNameFa = health.country_name_fa || '';
        loaded.settings.city = health.city || '';
        loaded.settings.isp = health.isp || '';
        if (!directSubToken) {
          if (!getApiToken()) {
            setCurrentUser(null);
            saveSessionUser(null);
          } else {
            try {
              const [srvClients, srvNodes, srvPlans] = await Promise.all([
                apiFetchClients(),
                apiFetchNodes(),
                apiFetchPlans(),
              ]);
              loaded.clients = srvClients;
              loaded.nodes = srvNodes;
              loaded.plans = srvPlans;
            } catch {
              // Leave local state if session expired
            }
          }
        }
      }
      if (active) setState(loaded);
      if (active && directSubToken) {
        await loadDirectSub(directSubToken, isServer, loaded.clients);
      }
    })().catch(() => {
      if (active) setState(buildFallbackState());
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!serverMode || !currentUser || !getApiToken()) return;
    let active = true;
    const pull = () => {
      apiFetchMetrics()
        .then((m) => {
          if (active) setMetrics(m);
        })
        .catch(() => {});
    };
    pull();
    const id = window.setInterval(pull, 10_000);
    return () => {
      active = false;
      window.clearInterval(id);
    };
  }, [serverMode, currentUser]);

  // Silently preload tab chunks after sign-in so menu switches are instant with zero blank flash
  useEffect(() => {
    if (!currentUser) return;
    const timer = window.setTimeout(() => {
      void import('./components/DashboardView');
      void import('./components/ClientsView');
      void import('./components/ClientFormModal');
      void import('./components/NodesView');
      void import('./components/NetworkUsageView');
      void import('./components/UserUsageView');
      void import('./components/BackupView');
      void import('./components/AdvancedView');
      void import('./components/DonateView');
    }, 350);
    return () => window.clearTimeout(timer);
  }, [currentUser]);

  useEffect(() => {
    if (!state) return;
    saveFarzadState(state);
    document.documentElement.classList.toggle('dark', state.theme === 'dark');
    document.documentElement.dir = state.lang === 'fa' ? 'rtl' : 'ltr';
    document.documentElement.lang = state.lang;
  }, [state]);

  if (!state) {
    return (
      <div className="min-h-screen bg-[var(--fz-bg)] text-[var(--fz-text)] flex items-center justify-center text-sm font-mono">
        Farzad Panel...
      </div>
    );
  }

  const { lang, theme, settings, nodes, clients, plans, admins, sharedCerts } = state;

  const updateState = (updater: (prev: FarzadState) => FarzadState) => {
    setState((prev) => {
      if (!prev) return prev;
      return { ...updater(prev), updatedAt: new Date().toISOString() };
    });
  };

  const toggleLang = () => updateState((p) => ({ ...p, lang: p.lang === 'fa' ? 'en' : 'fa' }));
  const toggleTheme = () =>
    updateState((p) => ({ ...p, theme: p.theme === 'dark' ? 'light' : 'dark' }));

  const handleLoginSuccess = (username: string) => {
    setCurrentUser(username);
    saveSessionUser(username);
    if (serverMode) {
      void hydrateFromServer();
    }
  };

  const handleLogout = () => {
    setCurrentUser(null);
    setMetrics(null);
    setApiToken(null);
    saveSessionUser(null);
    setPortalClientUid(null);
    setActiveNav('dashboard');
  };

  // Direct public /sub/{token} route (no admin login, no download password)
  if (directSubToken) {
    if (directSubLoading) {
      return (
        <div className="min-h-screen bg-[var(--fz-bg)] text-[var(--fz-text)] flex items-center justify-center text-sm font-mono">
          {lang === 'fa' ? 'در حال بارگذاری اشتراک...' : 'Loading subscription...'}
        </div>
      );
    }
    if (directSubError || !directSubClient) {
      return (
        <div className="min-h-screen bg-[var(--fz-bg)] text-[var(--fz-text)] flex flex-col items-center justify-center gap-3 p-6 text-center">
          <div className="text-lg font-bold text-red-400">
            {lang === 'fa' ? 'لینک اشتراک معتبر نیست یا حذف شده است.' : 'Invalid or expired subscription link.'}
          </div>
          <p className="text-xs text-[var(--fz-mut)] font-mono" dir="ltr">
            {directSubError || ''}
          </p>
        </div>
      );
    }
    return (
      <Suspense
        fallback={
          <div className="min-h-screen bg-[var(--fz-bg)] text-[var(--fz-text)] flex items-center justify-center text-sm font-mono">
            Farzad Panel...
          </div>
        }
      >
        <SubPortalView
          client={directSubClient}
          settings={settings}
          nodes={nodes}
          sharedCerts={sharedCerts}
          serverMode={serverMode}
          isDirectSubRoute
          onRefresh={() => loadDirectSub(directSubToken, serverMode, clients)}
          lang={lang}
          theme={theme}
          onToggleLang={toggleLang}
          onToggleTheme={toggleTheme}
          onBack={() => {}}
        />
      </Suspense>
    );
  }

  // Sub-portal opened from inside the panel
  const portalClient = portalClientUid
    ? clients.find((c) => c.uid === portalClientUid) || null
    : null;
  if (portalClient) {
    return (
      <Suspense
        fallback={
          <div className="min-h-screen bg-[var(--fz-bg)] text-[var(--fz-text)] flex items-center justify-center text-sm font-mono">
            Farzad Panel...
          </div>
        }
      >
        <SubPortalView
          client={portalClient}
          settings={settings}
          nodes={nodes}
          sharedCerts={sharedCerts}
          serverMode={serverMode}
          onRefresh={serverMode ? hydrateFromServer : undefined}
          lang={lang}
          theme={theme}
          onToggleLang={toggleLang}
          onToggleTheme={toggleTheme}
          onBack={() => setPortalClientUid(null)}
        />
      </Suspense>
    );
  }

  if (!currentUser) {
    return (
      <LoginView
        admins={admins}
        twoFactorEnabled={settings.twoFactorEnabled}
        twoFactorSecret={settings.twoFactorSecret}
        serverMode={serverMode}
        lang={lang}
        theme={theme}
        onToggleLang={toggleLang}
        onToggleTheme={toggleTheme}
        onLoginSuccess={handleLoginSuccess}
      />
    );
  }

  // Client CRUD handlers
  const handleSaveClient = (data: {
    name: string;
    displayName?: string;
    protocol: ClientProtocol;
    nodeId: string;
    endpointOverride: string;
    port: number;
    speedLimitMbps: number;
    durationValue: number;
    durationUnit: DurationUnit;
    dailyLimitGb: number;
    totalLimitGb: number;
    vpnUsername: string;
    vpnPassword: string;
    primaryDns: string;
    secondaryDns: string;
    clientCert?: string;
    clientKey?: string;
    autoGeneratedCert?: boolean;
  }) => {
    if (editingClient) {
      updateState((prev) => ({
        ...prev,
        clients: prev.clients.map((c) =>
          c.uid === editingClient.uid
            ? {
                ...c,
                ...data,
                expiresAt: computeExpiresAt(data.durationValue, data.durationUnit),
              }
            : c,
        ),
      }));
      showToast(lang === 'fa' ? 'تغییرات کاربر ذخیره شد.' : 'User updated.');
    } else {
      const uid = `cli-${Date.now()}`;
      const dlPin = randomPin(6);
      const subToken = randomToken(16);
      if (serverMode) {
        apiRequest<{ ok: boolean; client: Record<string, unknown> }>('/api/clients', {
          method: 'POST',
          body: JSON.stringify({
            uid,
            name: data.name,
            display_name: data.displayName || null,
            protocol: data.protocol,
            port: data.port || 1194,
            node_id: data.nodeId,
            endpoint_override: data.endpointOverride,
            speed_limit_mbps: data.speedLimitMbps,
            daily_limit_gb: data.dailyLimitGb,
            total_limit_gb: data.totalLimitGb,
            duration_value: data.durationValue,
            duration_unit: data.durationUnit,
            vpn_username: data.vpnUsername,
            vpn_password: data.vpnPassword,
            download_password: dlPin,
            sub_token: subToken,
            primary_dns: data.primaryDns,
            secondary_dns: data.secondaryDns,
          }),
        })
          .then((res) => {
            const created = mapServerClient(res.client);
            updateState((prev) => ({ ...prev, clients: [created, ...prev.clients] }));
            showToast(lang === 'fa' ? 'کاربر جدید با گواهی واقعی ساخته شد.' : 'User created with OpenVPN certificate.');
          })
          .catch((err) => {
            const msg = err instanceof Error ? err.message : 'Failed to create user';
            showToast(lang === 'fa' ? `خطا در ساخت کاربر: ${msg}` : `Error: ${msg}`);
          });
      } else {
        updateState((prev) => {
          const nextId = Math.max(0, ...prev.clients.map((c) => c.id)) + 1;
          const octet = Math.min(254, nextId + 1);
          const newClient: FarzadClient = {
            id: nextId,
            uid,
            name: data.name,
            displayName: data.displayName,
            protocol: data.protocol,
            port: data.port || getNextAvailablePort(prev.clients, prev.settings),
            nodeId: data.nodeId,
            endpointOverride: data.endpointOverride,
            speedLimitMbps: data.speedLimitMbps,
            dailyLimitGb: data.dailyLimitGb,
            totalLimitGb: data.totalLimitGb,
            durationValue: data.durationValue,
            durationUnit: data.durationUnit,
            createdAt: new Date().toISOString(),
            expiresAt: computeExpiresAt(data.durationValue, data.durationUnit),
            status: 'active',
            online: false,
            internalIp: `10.8.0.${octet}`,
            lastSeen: new Date().toISOString(),
            downloadGb: 0,
            uploadGb: 0,
            todayGb: 0,
            instantSpeedMbps: 0,
            downloadPassword: dlPin,
            vpnUsername: data.vpnUsername,
            vpnPassword: data.vpnPassword,
            primaryDns: data.primaryDns,
            secondaryDns: data.secondaryDns,
            subToken,
            clientCert: data.clientCert,
            clientKey: data.clientKey,
            autoGeneratedCert: data.autoGeneratedCert,
          };
          return { ...prev, clients: [newClient, ...prev.clients] };
        });
        showToast(lang === 'fa' ? 'کاربر جدید با موفقیت ساخته شد.' : 'User created.');
      }
    }
    setModalOpen(false);
    setEditingClient(null);
  };

  const handleDeleteClient = (uid: string) => {
    updateState((prev) => ({
      ...prev,
      clients: prev.clients.filter((c) => c.uid !== uid),
    }));
    if (serverMode) {
      apiRequest(`/api/clients/${encodeURIComponent(uid)}`, { method: 'DELETE' }).catch(() => {});
    }
    showToast(lang === 'fa' ? 'کاربر حذف شد.' : 'User deleted.');
  };

  const handleToggleRevokeClient = (uid: string) => {
    updateState((prev) => ({
      ...prev,
      clients: prev.clients.map((c) =>
        c.uid === uid
          ? { ...c, status: c.status === 'revoked' ? 'active' : 'revoked', online: false }
          : c,
      ),
    }));
    if (serverMode) {
      apiRequest(`/api/clients/${encodeURIComponent(uid)}/toggle-status`, {
        method: 'POST',
      }).catch(() => {});
    }
    showToast(lang === 'fa' ? 'وضعیت دسترسی کاربر تغییر کرد.' : 'User status toggled.');
  };

  const handleAddPlan = (plan: ServicePlan) => {
    updateState((prev) => ({ ...prev, plans: [...prev.plans, plan] }));
    if (serverMode) {
      apiRequest('/api/plans', {
        method: 'POST',
        body: JSON.stringify({
          id: plan.id,
          title: plan.title,
          duration_value: plan.durationValue,
          duration_unit: plan.durationUnit,
          total_limit_gb: plan.totalLimitGb,
          daily_limit_gb: plan.dailyLimitGb,
          speed_limit_mbps: plan.speedLimitMbps,
          protocol: plan.protocol,
        }),
      }).catch(() => {});
    }
    showToast(lang === 'fa' ? 'تعرفه ذخیره شد.' : 'Plan saved.');
  };

  const handleDeletePlan = (id: string) => {
    updateState((prev) => ({ ...prev, plans: prev.plans.filter((p) => p.id !== id) }));
    if (serverMode) {
      apiRequest(`/api/plans/${encodeURIComponent(id)}`, { method: 'DELETE' }).catch(() => {});
    }
  };

  const handleQuickRenew = (uid: string, payload: RenewPayload) => {
    if (serverMode) {
      apiRequest(`/api/clients/${encodeURIComponent(uid)}/renew`, {
        method: 'POST',
        body: JSON.stringify({
          mode: payload.mode,
          time_amount: payload.timeAmount,
          time_unit: payload.timeUnit,
          volume_gb: payload.volumeGb,
        }),
      }).catch(() => {});
    }
    updateState((prev) => ({
      ...prev,
      clients: prev.clients.map((c) => {
        if (c.uid !== uid) return c;
        if (payload.mode === 'unlimited') {
          return {
            ...c,
            durationValue: 0,
            totalLimitGb: 0,
            expiresAt: null,
            status: 'active',
          };
        }
        const mult =
          payload.timeUnit === 'minutes'
            ? 60_000
            : payload.timeUnit === 'hours'
              ? 3_600_000
              : 86_400_000;
        const deltaMs = payload.timeAmount * mult * (payload.mode === 'sub' ? -1 : 1);
        let nextExpiresAt = c.expiresAt;
        if (payload.timeAmount > 0) {
          const baseMs =
            c.expiresAt && new Date(c.expiresAt).getTime() > Date.now()
              ? new Date(c.expiresAt).getTime()
              : Date.now();
          nextExpiresAt = new Date(baseMs + deltaMs).toISOString();
        }
        let nextTotalGb = c.totalLimitGb;
        if (payload.volumeGb > 0) {
          const signed = payload.mode === 'sub' ? -payload.volumeGb : payload.volumeGb;
          nextTotalGb = Math.max(0, Number((c.totalLimitGb + signed).toFixed(2)));
        }
        return {
          ...c,
          status: 'active',
          expiresAt: nextExpiresAt,
          totalLimitGb: nextTotalGb,
        };
      }),
    }));
    showToast(
      payload.mode === 'sub'
        ? lang === 'fa'
          ? 'کسر زمان / حجم اعمال شد.'
          : 'Deduction applied.'
        : payload.mode === 'unlimited'
          ? lang === 'fa'
            ? 'سرویس کاربر نامحدود شد.'
            : 'Set to unlimited.'
          : lang === 'fa'
            ? 'تمدید کاربر با موفقیت انجام شد.'
            : 'Renewal applied.',
    );
  };

  const handleResetUsage = (uid: string) => {
    updateState((prev) => ({
      ...prev,
      clients: prev.clients.map((c) =>
        c.uid === uid
          ? { ...c, downloadGb: 0, uploadGb: 0, todayGb: 0, instantSpeedMbps: 0 }
          : c,
      ),
    }));
    setModalOpen(false);
    setEditingClient(null);
  };

  const handleImportExisting = (raw: string): number => {
    const names = raw
      .split(/[\r\n,;]+/)
      .map((s) => sanitizeName(s))
      .filter(Boolean);
    if (names.length === 0) return 0;

    let added = 0;
    const existing = new Set(clients.map((c) => sanitizeName(c.name)));
    const newOnes: FarzadClient[] = [];
    let nextId = Math.max(0, ...clients.map((c) => c.id)) + 1;
    const working = [...clients];

    for (const nm of names) {
      if (existing.has(nm)) continue;
      const port = getNextAvailablePort(working, settings);
      const item: FarzadClient = {
        id: nextId++,
        uid: `cli-imp-${Date.now()}-${added}`,
        name: nm,
        protocol: 'udp',
        port,
        nodeId: nodes[0]?.id || '',
        endpointOverride: nodes[0]?.primaryIp || settings.serverIp,
        speedLimitMbps: 0,
        dailyLimitGb: 0,
        totalLimitGb: 0,
        durationValue: 0,
        durationUnit: 'days',
        createdAt: new Date().toISOString(),
        expiresAt: null,
        status: 'active',
        online: false,
        internalIp: `10.8.0.${Math.min(254, nextId + 1)}`,
        lastSeen: new Date().toISOString(),
        downloadGb: 0,
        uploadGb: 0,
        todayGb: 0,
        instantSpeedMbps: 0,
        downloadPassword: randomPin(6),
        vpnUsername: nm,
        vpnPassword: randomPassword(10),
        primaryDns: settings.dns,
        secondaryDns: settings.secondaryDns,
        subToken: randomToken(16),
        importedFromExisting: true,
      };
      working.push(item);
      newOnes.push(item);
      existing.add(nm);
      added += 1;
    }

    if (newOnes.length > 0) {
      updateState((prev) => ({ ...prev, clients: [...newOnes, ...prev.clients] }));
    }
    return added;
  };

  // Node handlers
  const handleAddNode = (node: FarzadNode) => {
    updateState((prev) => ({ ...prev, nodes: [...prev.nodes, node] }));
    if (serverMode) {
      apiRequest<{
        ok: boolean;
        id: string;
        country_code?: string;
        country_name_fa?: string;
        country_name_en?: string;
      }>('/api/nodes', {
        method: 'POST',
        body: JSON.stringify({
          id: node.id,
          name: node.name,
          country_code: node.countryCode,
          country_name_fa: node.countryNameFa,
          country_name_en: node.countryNameEn,
          role: node.role,
          primary_ip: node.primaryIp,
          extra_ips: node.extraIps.join(','),
          domain: node.domain,
          connected_exit_id: node.connectedExitId || null,
          mode: node.mode,
          status: node.status,
          token: node.token,
        }),
      })
        .then((res) => {
          if (res.country_code) {
            updateState((prev) => ({
              ...prev,
              nodes: prev.nodes.map((n) =>
                n.id === node.id
                  ? {
                      ...n,
                      countryCode: res.country_code || n.countryCode,
                      countryNameFa: res.country_name_fa || n.countryNameFa,
                      countryNameEn: res.country_name_en || n.countryNameEn,
                    }
                  : n,
              ),
            }));
          }
        })
        .catch(() => {});
    }
  };

  const handleDeleteNode = (id: string) => {
    updateState((prev) => ({ ...prev, nodes: prev.nodes.filter((n) => n.id !== id) }));
    if (serverMode) {
      apiRequest(`/api/nodes/${encodeURIComponent(id)}`, { method: 'DELETE' }).catch(() => {});
    }
  };

  const handleToggleNodeStatus = (id: string) => {
    updateState((prev) => ({
      ...prev,
      nodes: prev.nodes.map((n) =>
        n.id === id ? { ...n, status: n.status === 'active' ? 'offline' : 'active' } : n,
      ),
    }));
    if (serverMode) {
      apiRequest(`/api/nodes/${encodeURIComponent(id)}/toggle`, { method: 'POST' }).catch(() => {});
    }
  };

  const handleUpdateSettings = (patch: Partial<PanelSettings>) => {
    updateState((prev) => ({
      ...prev,
      settings: {
        ...prev.settings,
        ...patch,
        proxy: patch.proxy ? { ...prev.settings.proxy, ...patch.proxy } : prev.settings.proxy,
        vless: patch.vless ? { ...prev.settings.vless, ...patch.vless } : prev.settings.vless,
      },
    }));
  };

  const handleUpdateAdmins = (nextAdmins: FarzadAdmin[]) => {
    updateState((prev) => ({ ...prev, admins: nextAdmins }));
  };

  const handleUpdateSharedCerts = (certs: SharedCertificates) => {
    updateState((prev) => ({ ...prev, sharedCerts: certs }));
  };

  const navItems: Array<{ key: NavKey; fa: string; en: string; icon: typeof LayoutDashboard }> = [
    { key: 'dashboard', fa: 'داشبورد', en: 'Dashboard', icon: LayoutDashboard },
    { key: 'network', fa: 'مصرف شبکه', en: 'Network Usage', icon: Activity },
    { key: 'user-usage', fa: 'مصرف کاربران', en: 'User Usage', icon: BarChart3 },
    { key: 'clients', fa: 'کاربران', en: 'Users', icon: Users },
    { key: 'nodes', fa: 'نودها', en: 'Nodes', icon: Server },
    { key: 'backup', fa: 'بکاپ', en: 'Backup', icon: Archive },
  ];

  const advItems: Array<{ key: NavKey; fa: string; en: string; icon: typeof Settings }> = [
    { key: 'adv-account', fa: 'حساب کاربری', en: 'Account', icon: UserCog },
    { key: 'adv-server', fa: 'تنظیمات سرور', en: 'Server Settings', icon: Settings },
    { key: 'adv-proxy', fa: 'پروکسی و خروجی', en: 'Proxy / Exit', icon: Globe },
    { key: 'adv-vless', fa: 'VLESS + Reality', en: 'VLESS + Reality', icon: Shield },
  ];

  const isAdvActive = activeNav.startsWith('adv-');

  const selectNav = (key: NavKey) => {
    setActiveNav(key);
    if (key.startsWith('adv-')) setAdvExpanded(true);
    setMobileDrawerOpen(false);
  };

  const sidebarContent = (
    <div className="h-full flex flex-col bg-white dark:bg-[var(--fz-side)] border-e border-slate-200 dark:border-[var(--fz-line)]">
      <div className="h-16 px-5 flex items-center justify-between border-b border-slate-200 dark:border-[var(--fz-line)]">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-lg bg-[var(--fz-acc)] text-[var(--fz-on)] font-extrabold flex items-center justify-center text-base">
            F
          </div>
          <span className="text-lg font-bold tracking-tight text-slate-900 dark:text-[var(--fz-text)]">
            Farzad
          </span>
        </div>
        <button
          type="button"
          onClick={() => setMobileDrawerOpen(false)}
          className="lg:hidden w-8 h-8 inline-flex items-center justify-center rounded-lg text-slate-500 dark:text-[var(--fz-mut)] cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <nav className="flex-1 overflow-y-auto thin-scroll p-3 space-y-1">
        {navItems.map((item) => {
          const Icon = item.icon;
          const active = activeNav === item.key;
          return (
            <button
              key={item.key}
              type="button"
              onClick={() => selectNav(item.key)}
              className={`w-full flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl text-sm font-medium transition-colors whitespace-nowrap cursor-pointer ${
                active
                  ? 'bg-teal-50 dark:bg-[var(--fz-acc)]/15 text-teal-800 dark:text-[var(--fz-acc)]'
                  : 'text-slate-600 dark:text-[var(--fz-mut)] hover:bg-slate-100 dark:hover:bg-[var(--fz-soft)] hover:text-slate-900 dark:hover:text-[var(--fz-text)]'
              }`}
            >
              <Icon className="w-4 h-4 shrink-0" />
              <span>{lang === 'fa' ? item.fa : item.en}</span>
            </button>
          );
        })}

        {/* Expandable Advanced group */}
        <div className="pt-1">
          <button
            type="button"
            onClick={() => setAdvExpanded((v) => !v)}
            className={`w-full flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl text-sm font-medium transition-colors cursor-pointer ${
              isAdvActive
                ? 'text-teal-800 dark:text-[var(--fz-acc)]'
                : 'text-slate-600 dark:text-[var(--fz-mut)] hover:bg-slate-100 dark:hover:bg-[var(--fz-soft)]'
            }`}
          >
            <span className="flex items-center gap-2.5 whitespace-nowrap">
              <Settings className="w-4 h-4 shrink-0" />
              {lang === 'fa' ? 'پیشرفته' : 'Advanced'}
            </span>
            <ChevronDown
              className={`w-4 h-4 transition-transform ${advExpanded || isAdvActive ? 'rotate-180' : ''}`}
            />
          </button>

          <div className="smooth-collapse" data-open={advExpanded || isAdvActive}>
            <div>
              <div className="mt-1 ms-4 ps-3 border-s border-slate-200 dark:border-[var(--fz-line)] space-y-0.5 pb-1">
                {advItems.map((sub) => {
                  const SubIcon = sub.icon;
                  const active = activeNav === sub.key;
                  return (
                    <button
                      key={sub.key}
                      type="button"
                      onClick={() => selectNav(sub.key)}
                      className={`w-full flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-medium whitespace-nowrap cursor-pointer ${
                        active
                          ? 'bg-teal-50 dark:bg-[var(--fz-acc)]/15 text-teal-800 dark:text-[var(--fz-acc)]'
                          : 'text-slate-500 dark:text-[var(--fz-mut)] hover:text-slate-900 dark:hover:text-[var(--fz-text)] hover:bg-slate-100 dark:hover:bg-[var(--fz-soft)]/70'
                      }`}
                    >
                      <SubIcon className="w-3.5 h-3.5 shrink-0" />
                      <span>{lang === 'fa' ? sub.fa : sub.en}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </div>

        {/* Donate */}
        <div className="pt-1">
          <button
            type="button"
            onClick={() => selectNav('donate')}
            className={`w-full flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl text-sm font-medium transition-colors whitespace-nowrap cursor-pointer ${
              activeNav === 'donate'
                ? 'bg-teal-50 dark:bg-[var(--fz-acc)]/15 text-teal-800 dark:text-[var(--fz-acc)]'
                : 'text-slate-600 dark:text-[var(--fz-mut)] hover:bg-slate-100 dark:hover:bg-[var(--fz-soft)] hover:text-slate-900 dark:hover:text-[var(--fz-text)]'
            }`}
          >
            <Heart className="w-4 h-4 shrink-0" />
            <span>{lang === 'fa' ? 'حمایت' : 'Donate'}</span>
          </button>
        </div>
      </nav>

      {/* Bottom admin bar */}
      <div className="p-3 border-t border-slate-200 dark:border-[var(--fz-line)] space-y-2.5">
        <div className="flex items-center justify-between px-2">
          <span className="text-xs font-mono font-semibold text-slate-800 dark:text-[var(--fz-text)] truncate" dir="ltr">
            {currentUser}
          </span>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={toggleLang}
              className="h-7 px-2 rounded-md border border-slate-200 dark:border-[var(--fz-line)] text-[11px] font-medium text-slate-600 dark:text-[var(--fz-mut)] hover:text-slate-900 dark:hover:text-[var(--fz-text)] cursor-pointer"
            >
              {lang === 'fa' ? 'EN' : 'فا'}
            </button>
            <button
              type="button"
              onClick={toggleTheme}
              className="w-7 h-7 inline-flex items-center justify-center rounded-md border border-slate-200 dark:border-[var(--fz-line)] text-slate-600 dark:text-[var(--fz-mut)] hover:text-slate-900 dark:hover:text-[var(--fz-text)] cursor-pointer"
              aria-label="Toggle theme"
            >
              {theme === 'dark' ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
            </button>
          </div>
        </div>

        <button
          type="button"
          onClick={handleLogout}
          className="w-full flex items-center justify-center gap-2 h-9 rounded-xl border border-slate-200 dark:border-[var(--fz-line)] text-xs font-medium text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-500/10 transition-colors cursor-pointer"
        >
          <LogOut className="w-3.5 h-3.5" />
          {lang === 'fa' ? 'خروج' : 'Logout'}
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen w-full flex overflow-x-clip bg-[#F4F7FB] dark:bg-[var(--fz-bg)] text-slate-900 dark:text-[var(--fz-text)] transition-colors">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block w-64 shrink-0 sticky top-0 h-screen">
        {sidebarContent}
      </aside>

      {/* Mobile Drawer */}
      {mobileDrawerOpen && (
        <div
          className="fixed inset-0 z-50 lg:hidden flex bg-black/60 backdrop-blur-[2px] animate-backdrop-in"
          onClick={() => setMobileDrawerOpen(false)}
        >
          <div className="w-72 max-w-[82vw] h-full" onClick={(e) => e.stopPropagation()}>
            {sidebarContent}
          </div>
        </div>
      )}

      {/* Main Column */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top bar */}
        <header className="sticky top-0 z-30 h-16 px-4 sm:px-6 flex items-center justify-between gap-3 bg-white/90 dark:bg-[var(--fz-bg)]/90 backdrop-blur border-b border-slate-200 dark:border-[var(--fz-line)]">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileDrawerOpen(true)}
              className="lg:hidden w-9 h-9 inline-flex items-center justify-center rounded-lg border border-slate-200 dark:border-[var(--fz-line)] text-slate-700 dark:text-[var(--fz-text)] cursor-pointer"
              aria-label="Open menu"
            >
              <Menu className="w-4 h-4" />
            </button>
            <span className="text-sm font-semibold text-teal-700 dark:text-[var(--fz-acc)] lg:hidden">
              Farzad
            </span>
            <span className="hidden sm:inline-flex items-center gap-1.5 text-xs text-slate-500 dark:text-[var(--fz-mut)] truncate font-mono" dir="ltr">
              {settings.osLabel} · {settings.mode === 'domain' ? settings.domain : settings.serverIp}
            </span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={toggleLang}
              className="h-9 px-3 rounded-lg border border-slate-200 dark:border-[var(--fz-line)] bg-white dark:bg-[var(--fz-card)] text-xs font-medium text-slate-700 dark:text-[var(--fz-text)] cursor-pointer whitespace-nowrap"
            >
              {lang === 'fa' ? 'English' : 'فارسی'}
            </button>
            <button
              type="button"
              onClick={toggleTheme}
              className="w-9 h-9 inline-flex items-center justify-center rounded-lg border border-slate-200 dark:border-[var(--fz-line)] bg-white dark:bg-[var(--fz-card)] text-slate-600 dark:text-[var(--fz-mut)] cursor-pointer"
              aria-label="Toggle theme"
            >
              {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
          </div>
        </header>

        {/* Page Content */}
        <main className="flex-1 w-full max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8">
          <div key={activeNav} className="animate-page-in">
          <Suspense fallback={<div className="min-h-[240px]" />}>
          {activeNav === 'dashboard' && (
            <DashboardView
              clients={clients}
              nodes={nodes}
              settings={settings}
              metrics={metrics}
              lang={lang}
              onNavigate={selectNav}
              onCreateClient={() => {
                setEditingClient(null);
                setModalOpen(true);
              }}
            />
          )}

          {activeNav === 'network' && <NetworkUsageView settings={settings} lang={lang} />}

          {activeNav === 'user-usage' && <UserUsageView clients={clients} lang={lang} />}

          {activeNav === 'clients' && (
            <ClientsView
              clients={clients}
              nodes={nodes}
              settings={settings}
              sharedCerts={sharedCerts}
              serverMode={serverMode}
              onNotify={showToast}
              lang={lang}
              onCreateNew={() => {
                setEditingClient(null);
                setModalOpen(true);
              }}
              onEdit={(c) => {
                setEditingClient(c);
                setModalOpen(true);
              }}
              onDelete={handleDeleteClient}
              onToggleRevoke={handleToggleRevokeClient}
              onQuickRenew={handleQuickRenew}
              onRegenPassword={(uid) =>
                updateState((prev) => ({
                  ...prev,
                  clients: prev.clients.map((c) =>
                    c.uid === uid ? { ...c, downloadPassword: randomPin(6) } : c,
                  ),
                }))
              }
              onRegenVpnPassword={(uid) =>
                updateState((prev) => ({
                  ...prev,
                  clients: prev.clients.map((c) =>
                    c.uid === uid ? { ...c, vpnPassword: randomPassword(10) } : c,
                  ),
                }))
              }
              onRegenSubToken={(uid) =>
                updateState((prev) => ({
                  ...prev,
                  clients: prev.clients.map((c) =>
                    c.uid === uid ? { ...c, subToken: randomToken(16) } : c,
                  ),
                }))
              }
              onOpenPortal={(c) => setPortalClientUid(c.uid)}
              onImportExisting={handleImportExisting}
            />
          )}

          {activeNav === 'nodes' && (
            <NodesView
              nodes={nodes}
              clients={clients}
              settings={settings}
              serverMode={serverMode}
              lang={lang}
              onAddNode={handleAddNode}
              onDeleteNode={handleDeleteNode}
              onToggleNodeStatus={handleToggleNodeStatus}
            />
          )}

          {activeNav === 'backup' && (
            <BackupView
              state={state}
              lang={lang}
              onUpdateSharedCerts={handleUpdateSharedCerts}
              onToggleAutoBackup={(enabled) =>
                handleUpdateSettings({ autoBackupDaily: enabled })
              }
              onRestoreMerge={(mergedClients, certs) => {
                updateState((prev) => ({
                  ...prev,
                  clients: mergedClients,
                  sharedCerts: certs || prev.sharedCerts,
                }));
              }}
            />
          )}

          {isAdvActive && (
            <AdvancedView
              key={`${activeNav}-${settings.mode}-${settings.serverIp}-${settings.domain}-${settings.twoFactorEnabled}`}
              activeTab={activeNav}
              admins={admins}
              currentAdminUsername={currentUser}
              settings={settings}
              clients={clients}
              lang={lang}
              theme={theme}
              onUpdateSettings={handleUpdateSettings}
              onToggleLang={toggleLang}
              onToggleTheme={toggleTheme}
              onUpdateAdmins={handleUpdateAdmins}
            />
          )}

          {activeNav === 'donate' && <DonateView lang={lang} />}
          </Suspense>
          </div>
        </main>

        <SignatureFooter lang={lang} />
      </div>

      {/* Create/Edit Client Modal */}
      {modalOpen && (
        <Suspense fallback={null}>
          <ClientFormModal
            open={modalOpen}
            editingClient={editingClient}
            clients={clients}
            nodes={nodes}
            plans={plans}
            settings={settings}
            lang={lang}
            onClose={() => {
              setModalOpen(false);
              setEditingClient(null);
            }}
            onAddPlan={handleAddPlan}
            onDeletePlan={handleDeletePlan}
            onSave={handleSaveClient}
            onResetUsage={handleResetUsage}
          />
        </Suspense>
      )}

      {toast && (
        <div className="fixed bottom-5 left-1/2 -translate-x-1/2 z-[60] px-4 py-2.5 rounded-xl bg-[var(--fz-side)] dark:bg-[var(--fz-acc)] text-white dark:text-[var(--fz-on)] text-xs font-semibold shadow-xl animate-toast-in pointer-events-none whitespace-nowrap">
          {toast}
        </div>
      )}
    </div>
  );
}
