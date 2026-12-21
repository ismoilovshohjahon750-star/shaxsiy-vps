import { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  Download,
  Lock,
  LogOut,
  Menu,
  Moon,
  RefreshCw,
  Rocket,
  Server,
  Shield,
  Sun,
  TerminalSquare,
  X,
} from 'lucide-react';
import { AppsView } from './components/AppsView';
import { AuthGate } from './components/AuthGate';
import { BundleView } from './components/BundleView';
import { CryptoView } from './components/CryptoView';
import { DeployView } from './components/DeployView';
import { MonitorView } from './components/MonitorView';
import { RemoteView } from './components/RemoteView';
import { VpnView } from './components/VpnView';
import { apiRequest } from './components/api';
import type { AuthStatus, NavSection, SystemSnapshot } from './lib/types';

const NAV_ITEMS: Array<{ id: NavSection; label: string; icon: typeof Activity }> = [
  { id: 'monitor', label: 'Monitor', icon: Activity },
  { id: 'vpn', label: 'VPN va Tarmoq', icon: Shield },
  { id: 'crypto', label: 'Shifrlash', icon: Lock },
  { id: 'deploy', label: 'AI Deploy', icon: Rocket },
  { id: 'apps', label: 'Backend va Botlar', icon: Server },
  { id: 'remote', label: 'Masofaviy boshqaruv', icon: TerminalSquare },
  { id: 'bundle', label: 'PC .exe / Android APK', icon: Download },
];

export default function App() {
  const [darkMode, setDarkMode] = useState(false);
  const [authStatus, setAuthStatus] = useState<AuthStatus | null>(null);
  const [token, setToken] = useState(''); // In-memory Bearer token only
  const [activeSection, setActiveSection] = useState<NavSection>('monitor');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [metrics, setMetrics] = useState<SystemSnapshot | null>(null);
  const [metricsLoading, setMetricsLoading] = useState(false);
  const [toast, setToast] = useState('');

  useEffect(() => {
    document.documentElement.classList.toggle('dark', darkMode);
  }, [darkMode]);

  const showToast = useCallback((message: string) => {
    setToast(message);
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(''), 3200);
    return () => clearTimeout(timer);
  }, [toast]);

  const fetchAuthStatus = useCallback(async () => {
    try {
      const res = await fetch('/api/auth/status');
      const data = (await res.json()) as AuthStatus;
      setAuthStatus(data);
    } catch {
      setAuthStatus({
        claimed: false,
        envConfigured: false,
        authenticated: false,
        serverName: 'NodeDesk PC Server',
      });
    }
  }, []);

  useEffect(() => {
    fetchAuthStatus();
  }, [fetchAuthStatus]);

  const fetchMetrics = useCallback(async () => {
    if (!token) return;
    setMetricsLoading(true);
    try {
      const data = await apiRequest<SystemSnapshot>('/api/system/metrics', token);
      setMetrics(data);
    } catch (err) {
      if ((err as { status?: number }).status === 401) {
        setToken('');
        fetchAuthStatus();
      }
    } finally {
      setMetricsLoading(false);
    }
  }, [token, fetchAuthStatus]);

  useEffect(() => {
    if (!token) return;
    fetchMetrics();
    const interval = setInterval(fetchMetrics, 3000);
    return () => clearInterval(interval);
  }, [token, fetchMetrics]);

  const handleAuthenticated = (newToken: string, serverName: string) => {
    setToken(newToken);
    setAuthStatus((prev) => ({
      claimed: true,
      envConfigured: prev?.envConfigured ?? false,
      authenticated: true,
      serverName,
    }));
    showToast('NodeDesk boshqaruv paneliga xush kelibsiz.');
  };

  const handleLogout = () => {
    setToken('');
    setMetrics(null);
    fetchAuthStatus();
  };

  if (!authStatus) {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex items-center justify-center text-sm text-slate-500">
        NodeDesk yuklanmoqda...
      </div>
    );
  }

  if (!token) {
    return (
      <AuthGate
        status={authStatus}
        darkMode={darkMode}
        onToggleTheme={() => setDarkMode((d) => !d)}
        onAuthenticated={handleAuthenticated}
      />
    );
  }

  const currentNav = NAV_ITEMS.find((item) => item.id === activeSection) ?? NAV_ITEMS[0];

  const renderSidebarContent = () => (
    <div className="h-full flex flex-col justify-between">
      <div className="space-y-6">
        <div className="px-4 pt-5 flex items-center justify-between gap-2">
          <span className="font-display text-lg font-bold tracking-tight text-slate-900 dark:text-white whitespace-nowrap">
            NodeDesk
          </span>
          <button
            type="button"
            aria-label="Menyuni yopish"
            onClick={() => setMobileMenuOpen(false)}
            className="lg:hidden p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <nav aria-label="Asosiy menyu" className="px-2.5 space-y-1">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeSection === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setActiveSection(item.id);
                  setMobileMenuOpen(false);
                }}
                className={`w-full flex items-center gap-2.5 px-3 py-2 text-sm font-medium rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                  active
                    ? 'bg-teal-700 text-white'
                    : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>
      </div>

      <div className="p-3 border-t border-slate-200 dark:border-slate-800 space-y-1.5">
        <button
          type="button"
          onClick={() => setDarkMode((d) => !d)}
          className="w-full flex items-center gap-2.5 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-300 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
        >
          {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          <span>{darkMode ? 'Kunduzgi rejim' : 'Tungi rejim'}</span>
        </button>
        <button
          type="button"
          onClick={handleLogout}
          className="w-full flex items-center gap-2.5 px-3 py-2 text-xs font-medium text-rose-700 dark:text-rose-400 rounded-lg hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors cursor-pointer"
        >
          <LogOut className="w-4 h-4" />
          <span>Sessiyani yopish</span>
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block w-60 shrink-0 border-r border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 sticky top-0 h-screen">
        {renderSidebarContent()}
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-950/50"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative z-10 w-64 max-w-[80vw] bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800 h-full">
            {renderSidebarContent()}
          </aside>
        </div>
      )}

      {/* Main Content */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="sticky top-0 z-30 h-14 border-b border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-slate-900/95 backdrop-blur px-4 sm:px-6 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              aria-label="Menyuni ochish"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-2 -ml-2 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="text-sm text-slate-500 dark:text-slate-400 truncate whitespace-nowrap">
              <span className="font-medium text-slate-800 dark:text-slate-200">NodeDesk</span>
              <span aria-hidden="true" className="mx-2">/</span>
              <span>{currentNav.label}</span>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={fetchMetrics}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${metricsLoading ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline">Yangilash</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveSection('bundle')}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>.exe / .apk</span>
            </button>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 max-w-[1400px] w-full mx-auto">
          {activeSection === 'monitor' && (
            <MonitorView
              metrics={metrics}
              loading={metricsLoading}
              onNavigate={setActiveSection}
            />
          )}
          {activeSection === 'vpn' && <VpnView token={token} onNotify={showToast} />}
          {activeSection === 'crypto' && <CryptoView token={token} onNotify={showToast} />}
          {activeSection === 'deploy' && (
            <DeployView token={token} onNotify={showToast} onNavigate={setActiveSection} />
          )}
          {activeSection === 'apps' && <AppsView token={token} onNotify={showToast} />}
          {activeSection === 'remote' && <RemoteView token={token} onNotify={showToast} />}
          {activeSection === 'bundle' && <BundleView token={token} onNotify={showToast} />}
        </main>
      </div>

      {/* Transient Feedback Notice */}
      {toast && (
        <div
          role="status"
          className="fixed bottom-5 right-5 z-50 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 px-4 py-2.5 text-xs font-medium shadow-lg"
        >
          {toast}
        </div>
      )}
    </div>
  );
}
