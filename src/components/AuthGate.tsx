import React, { useState } from 'react';
import { Lock, Moon, ShieldCheck, Sun } from 'lucide-react';
import type { AuthStatus } from '../lib/types';

interface AuthGateProps {
  status: AuthStatus;
  darkMode: boolean;
  onToggleTheme: () => void;
  onAuthenticated: (token: string, serverName: string) => void;
}

export function AuthGate({ status, darkMode, onToggleTheme, onAuthenticated }: AuthGateProps) {
  const isClaimMode = !status.claimed && !status.envConfigured;
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    if (isClaimMode) {
      if (password.length < 8) {
        setError('Parol kamida 8 ta belgidan iborat bo‘lishi kerak.');
        return;
      }
      if (password !== confirmPassword) {
        setError('Parollar bir-biriga mos kelmadi.');
        return;
      }
    } else if (!password.trim()) {
      setError('Administrator parolini kiriting.');
      return;
    }

    setSubmitting(true);
    try {
      const endpoint = isClaimMode ? '/api/auth/claim' : '/api/auth/login';
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data?.error || 'Kirish amalga oshmadi.');
        return;
      }
      onAuthenticated(data.token, data.serverName || status.serverName);
    } catch {
      setError('Server bilan bog‘lanib bo‘lmadi.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex flex-col">
      <header className="w-full border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-6 py-4 flex items-center justify-between gap-6">
        <span className="font-display text-lg font-bold tracking-tight text-slate-900 dark:text-white whitespace-nowrap shrink-0">
          NodeDesk
        </span>
        <button
          type="button"
          onClick={onToggleTheme}
          aria-label={darkMode ? 'Kunduzgi rejimga o‘tish' : 'Tungi rejimga o‘tish'}
          className="inline-flex items-center gap-2 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          {darkMode ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
          <span>{darkMode ? 'Kunduzgi' : 'Tungi'}</span>
        </button>
      </header>

      <main className="flex-1 grid lg:grid-cols-12 items-stretch">
        <section className="lg:col-span-6 flex items-center justify-center px-6 py-12 lg:px-14">
          <div className="w-full max-w-md space-y-6">
            <div className="space-y-2">
              <div className="text-xs font-medium text-teal-700 dark:text-teal-400">
                {isClaimMode ? 'Birinchi ishga tushirish' : 'Himoyalangan boshqaruv'}
              </div>
              <h1 className="font-display text-3xl font-bold tracking-tight text-slate-900 dark:text-white text-balance">
                {isClaimMode
                  ? 'Administrator parolini o‘rnating'
                  : 'NodeDesk boshqaruv paneliga kirish'}
              </h1>
              <p className="text-sm leading-relaxed text-slate-600 dark:text-slate-400">
                {isClaimMode
                  ? 'Ushbu shaxsiy server paneli birinchi marta ochildi. Parol faqat serverda scrypt bilan xeshlangan holda saqlanadi.'
                  : 'Server monitori, WireGuard VPN, AES-256 shifrlash va AI deploy kalitlarini boshqarish uchun parolingizni kiriting.'}
              </p>
            </div>

            <form
              onSubmit={handleSubmit}
              className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4"
            >
              <div className="space-y-1.5">
                <label
                  htmlFor="admin-password"
                  className="block text-sm font-medium text-slate-800 dark:text-slate-200"
                >
                  Administrator paroli
                </label>
                <input
                  id="admin-password"
                  type="password"
                  autoComplete={isClaimMode ? 'new-password' : 'current-password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={isClaimMode ? 'Kamida 8 ta belgi' : 'Parolingizni kiriting'}
                  className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-600"
                />
              </div>

              {isClaimMode && (
                <div className="space-y-1.5">
                  <label
                    htmlFor="admin-password-confirm"
                    className="block text-sm font-medium text-slate-800 dark:text-slate-200"
                  >
                    Parolni tasdiqlang
                  </label>
                  <input
                    id="admin-password-confirm"
                    type="password"
                    autoComplete="new-password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Parolni qayta kiriting"
                    className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-600"
                  />
                </div>
              )}

              {error && (
                <div
                  role="alert"
                  className="text-sm text-rose-700 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-900 rounded-lg px-3.5 py-2.5"
                >
                  {error}
                </div>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-60 rounded-lg transition-colors cursor-pointer"
              >
                {isClaimMode ? (
                  <>
                    <ShieldCheck className="w-4 h-4" />
                    <span>{submitting ? 'Saqlanmoqda...' : 'Parolni o‘rnatish va kirish'}</span>
                  </>
                ) : (
                  <>
                    <Lock className="w-4 h-4" />
                    <span>{submitting ? 'Tekshirilmoqda...' : 'Panelga kirish'}</span>
                  </>
                )}
              </button>
            </form>

            <p className="text-xs text-slate-500 dark:text-slate-400">
              Server: {status.serverName} · Sessiya xotirada Bearer token bilan himoyalanadi
            </p>
          </div>
        </section>

        <aside className="hidden lg:flex lg:col-span-6 bg-slate-900 text-slate-100 border-l border-slate-800 px-14 py-12 flex-col justify-between">
          <div className="space-y-2">
            <h2 className="font-display text-2xl font-semibold text-white text-balance">
              Kompyuteringizni shaxsiy VPS serverga aylantiring
            </h2>
            <p className="text-sm text-slate-400 max-w-lg leading-relaxed">
              Masofadan boshqarish, WireGuard VPN tuneli, AES-256-GCM shifrlash, tashqi AI agentlar uchun sayt deploy API hamda Windows .exe yig‘ish to‘plami bitta boshqaruv panelida.
            </p>
          </div>

          <div className="divide-y divide-slate-800 border-t border-b border-slate-800">
            <div className="py-5 flex items-baseline justify-between gap-6">
              <span className="text-sm font-medium text-white">Real vaqt server monitori</span>
              <span className="text-xs font-mono text-slate-400 tabular-nums">CPU · RAM · Disk · Tarmoq</span>
            </div>
            <div className="py-5 flex items-baseline justify-between gap-6">
              <span className="text-sm font-medium text-white">WireGuard VPN va X25519 kalitlar</span>
              <span className="text-xs font-mono text-slate-400 tabular-nums">10.8.0.0/24 · UDP 51820</span>
            </div>
            <div className="py-5 flex items-baseline justify-between gap-6">
              <span className="text-sm font-medium text-white">Shifrlangan ma'lumotlar almashinuvi</span>
              <span className="text-xs font-mono text-slate-400 tabular-nums">AES-256-GCM · scrypt · SHA-256</span>
            </div>
            <div className="py-5 flex items-baseline justify-between gap-6">
              <span className="text-sm font-medium text-white">VPS darajasidagi AI Deploy API</span>
              <span className="text-xs font-mono text-slate-400 tabular-nums">POST /api/deploy</span>
            </div>
            <div className="py-5 flex items-baseline justify-between gap-6">
              <span className="text-sm font-medium text-white">Windows PC .exe o‘rnatish to‘plami</span>
              <span className="text-xs font-mono text-slate-400 tabular-nums">Electron · NSIS · Agent</span>
            </div>
          </div>

          <div className="text-xs text-slate-500">
            Sessiya tokenlari brauzer localStorage xotirasida saqlanmaydi.
          </div>
        </aside>
      </main>
    </div>
  );
}
