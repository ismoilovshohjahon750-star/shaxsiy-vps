import React, { useEffect, useState } from 'react';
import { CheckCircle2, Copy, ExternalLink, Link2, Plus, Rocket, Trash2 } from 'lucide-react';
import { Upload } from 'lucide-react';
import { apiRequest, uploadFilesChunked } from './api';
import {
  formatBytes,
  generateAiDeployPrompt,
  generateUniversalAiPrompt,
  sanitizeSlug,
} from '../lib/serverLogic';
import type {
  DeployedSite,
  DeployTokenMeta,
  NavSection,
  RelayLocalConfig,
  RelayStatusResponse,
} from '../lib/types';

interface DeployViewProps {
  token: string;
  onNotify: (message: string) => void;
  onNavigate?: (section: NavSection) => void;
}

const STARTER_HTML = `<!doctype html>
<html lang="uz">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Mening Shaxsiy Saytim</title>
  <style>
    body { margin: 0; font-family: system-ui, sans-serif; background: #0f172a; color: #f8fafc; min-height: 100vh; display: grid; place-items: center; padding: 24px; }
    .card { max-width: 520px; border: 1px solid #334155; background: #1e293b; border-radius: 12px; padding: 32px; }
    h1 { margin: 0 0 12px; font-size: 28px; }
    p { margin: 0; line-height: 1.6; color: #cbd5e1; }
  </style>
</head>
<body>
  <div class="card">
    <h1>Salom, NodeDesk VPS!</h1>
    <p>Ushbu sayt AI Deploy API orqali shaxsiy serverga muvaffaqiyatli joylandi.</p>
  </div>
</body>
</html>`;

export function DeployView({ token, onNotify, onNavigate }: DeployViewProps) {
  const [tokens, setTokens] = useState<DeployTokenMeta[]>([]);
  const [sites, setSites] = useState<DeployedSite[]>([]);
  const [primarySiteSlug, setPrimarySiteSlug] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Token creation
  const [label, setLabel] = useState('');
  const [tokenScope, setTokenScope] = useState<'deploy:write' | 'deploy:full'>('deploy:write');
  const [promptMode, setPromptMode] = useState<'universal' | 'static'>('universal');
  const [newPlainToken, setNewPlainToken] = useState('');

  // Direct deploy form
  const [slug, setSlug] = useState('demo-sayt');
  const [title, setTitle] = useState('Demo Portfolio');
  const [description, setDescription] = useState('AI Deploy orqali joylangan sinov sayti');
  const [htmlContent, setHtmlContent] = useState(STARTER_HTML);
  const [deploying, setDeploying] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<{ done: number; total: number; file: string } | null>(null);

  // Preview site
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);

  // Monitor Relay (outbound PC sync without router port forwarding)
  const [relayStatus, setRelayStatus] = useState<RelayStatusResponse | null>(null);
  const [localRelay, setLocalRelay] = useState<RelayLocalConfig | null>(null);
  const [relayUrlInput, setRelayUrlInput] = useState('');
  const [relayTokenInput, setRelayTokenInput] = useState('');
  const [savingRelay, setSavingRelay] = useState(false);

  const origin = typeof window !== 'undefined' ? window.location.origin : 'http://localhost:3000';

  const loadData = async () => {
    try {
      const data = await apiRequest<{
        tokens: DeployTokenMeta[];
        sites: DeployedSite[];
        primarySiteSlug?: string | null;
      }>('/api/deploy/overview', token);
      setTokens(data.tokens);
      setSites(data.sites);
      setPrimarySiteSlug(data.primarySiteSlug ?? null);
      setError('');
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  const loadRelay = async () => {
    try {
      const st = await apiRequest<RelayStatusResponse>('/api/relay/status', token);
      setRelayStatus(st);
    } catch {
      // Running inside local .exe where /api/relay/status is replaced by /api/relay/config
    }
    try {
      const cfgRes = await fetch('/api/relay/config', {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (cfgRes.ok && cfgRes.headers.get('content-type')?.includes('application/json')) {
        const cfg = (await cfgRes.json()) as RelayLocalConfig;
        setLocalRelay(cfg);
        if (!relayUrlInput && cfg.relayUrl) setRelayUrlInput(cfg.relayUrl);
      }
    } catch {
      // Ignore on hosted Monitor server
    }
  };

  useEffect(() => {
    loadData();
    loadRelay();
    const timer = window.setInterval(loadRelay, 5000);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  const handleSaveLocalRelay = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingRelay(true);
    setError('');
    try {
      await apiRequest('/api/relay/config', token, {
        method: 'POST',
        body: JSON.stringify({ relayUrl: relayUrlInput.trim(), token: relayTokenInput.trim() }),
      });
      setRelayTokenInput('');
      await loadRelay();
      onNotify('Monitor Relay ulanishi saqlandi! Sinxronizatsiya boshlandi.');
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSavingRelay(false);
    }
  };

  const handleDisconnectLocalRelay = async () => {
    try {
      await apiRequest('/api/relay/config', token, { method: 'DELETE' });
      await loadRelay();
      onNotify('Monitor Relay ulanishi uzildi.');
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handleCreateToken = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!label.trim()) {
      setError('Token uchun nom kiriting (masalan: AI Agent).');
      return;
    }
    try {
      const res = await apiRequest<{ tokenMeta: DeployTokenMeta; plainToken: string }>(
        '/api/deploy/tokens',
        token,
        {
          method: 'POST',
          body: JSON.stringify({ label, scope: tokenScope }),
        },
      );
      setTokens((prev) => [res.tokenMeta, ...prev]);
      setNewPlainToken(res.plainToken);
      setLabel('');
      setError('');
      onNotify(`“${res.tokenMeta.label}” AI tokeni yaratildi.`);
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handleRevokeToken = async (item: DeployTokenMeta) => {
    try {
      await apiRequest(`/api/deploy/tokens/${item.id}`, token, { method: 'DELETE' });
      setTokens((prev) => prev.map((t) => (t.id === item.id ? { ...t, revoked: true } : t)));
      onNotify(`“${item.label}” tokeni bekor qilindi.`);
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handleDeploy = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanSlug = sanitizeSlug(slug);
    if (!cleanSlug) {
      setError('To‘g‘ri sayt manzili (slug) kiriting.');
      return;
    }
    setDeploying(true);
    setError('');
    try {
      const res = await apiRequest<{ ok: boolean; site: DeployedSite }>('/api/deploy', token, {
        method: 'POST',
        body: JSON.stringify({
          slug: cleanSlug,
          title: title || cleanSlug,
          description,
          files: [{ path: 'index.html', content: htmlContent }],
        }),
      });
      setSites((prev) => [res.site, ...prev.filter((s) => s.slug !== res.site.slug)]);
      setSlug(cleanSlug);
      setPreviewUrl(res.site.url);
      onNotify(`Sayt /sites/${res.site.slug}/ manzilida deploy qilindi.`);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setDeploying(false);
    }
  };

  const handleLargeSiteFiles = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    const cleanSlug = sanitizeSlug(slug);
    if (!cleanSlug) {
      setError('Avval to‘g‘ri sayt manzili (slug) kiriting.');
      return;
    }
    setDeploying(true);
    setError('');
    const selected = Array.from(fileList);
    const total = selected.reduce((s, f) => s + f.size, 0);
    setUploadProgress({ done: 0, total, file: selected[0].name });
    try {
      const res = (await uploadFilesChunked({
        token,
        kind: 'site',
        slug: cleanSlug,
        files: selected,
        title: title || cleanSlug,
        description,
        onProgress: (done, tot, fileName) => setUploadProgress({ done, total: tot, file: fileName }),
      })) as { site?: DeployedSite };
      if (res?.site) {
        setSites((prev) => [res.site!, ...prev.filter((s) => s.slug !== res.site!.slug)]);
        setPreviewUrl(res.site.url);
      } else {
        await loadData();
      }
      onNotify(`Sayt fayllari (${formatBytes(total)}) 3 GB oqimli yuklash orqali joylandi.`);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setDeploying(false);
      setUploadProgress(null);
    }
  };

  const handleDeleteSite = async (site: DeployedSite) => {
    try {
      await apiRequest(`/api/deploy/sites/${site.slug}`, token, { method: 'DELETE' });
      setSites((prev) => prev.filter((s) => s.slug !== site.slug));
      if (primarySiteSlug === site.slug) setPrimarySiteSlug(null);
      if (previewUrl === site.url) setPreviewUrl(null);
      onNotify(`“${site.title}” sayti o‘chirildi.`);
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handleSetPrimarySite = async (slugToSet: string | null) => {
    try {
      await apiRequest('/api/deploy/primary', token, {
        method: 'POST',
        body: JSON.stringify({ slug: slugToSet }),
      });
      setPrimarySiteSlug(slugToSet);
      onNotify(
        slugToSet
          ? `“${slugToSet}” endi / bosh sahifasida ochiladi (Monitor esa /monitor da).`
          : 'Bosh sahifa (/) Monitor paneliga qaytarildi.',
      );
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const aiPrompt =
    promptMode === 'universal'
      ? generateUniversalAiPrompt(
          origin,
          newPlainToken || '<SIZNING_ND_LIVE_TOKENINGIZ>',
          sanitizeSlug(slug) || 'mening-loyiham',
        )
      : generateAiDeployPrompt(
          origin,
          newPlainToken || '<SIZNING_ND_LIVE_TOKENINGIZ>',
          sanitizeSlug(slug) || 'mening-saytim',
        );

  if (loading) {
    return (
      <div className="h-64 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 animate-pulse" />
    );
  }

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
          AI Deploy va VPS Hosting
        </h1>
        <p className="text-sm text-slate-600 dark:text-slate-400">
          AI agentga quyidagi Bearer token va API ko‘rsatmasini bering — u saytlaringizni haqiqiy VPS kabi to‘g‘ridan-to‘g‘ri serveringizga joylay oladi.
        </p>
      </div>

      {error && (
        <div
          role="alert"
          className="text-sm text-rose-700 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 rounded-lg px-4 py-2.5"
        >
          {error}
        </div>
      )}

      {/* Monitor Relay Bridge (works without Wi-Fi/router password or port forwarding) */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="space-y-0.5">
            <div className="flex items-center gap-2">
              <Link2 className="w-4 h-4 text-teal-700 dark:text-teal-400 shrink-0" />
              <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                Monitor orqali PC ga avto-deploy (Router parolisiz)
              </h2>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              AI saytni shu ochiq Monitor saytiga deploy qiladi, sizning Windows kompyuteringiz esa o‘zi chiqib har 4 soniyada saytlarni avtomatik yuklab oladi.
            </p>
          </div>
          {relayStatus && (
            <div
              className={`inline-flex items-center gap-1.5 text-xs font-semibold whitespace-nowrap shrink-0 ${
                relayStatus.agent?.online
                  ? 'text-teal-700 dark:text-teal-400'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              {relayStatus.agent?.online && <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />}
              <span>
                {relayStatus.agent?.online
                  ? `PC onlayn (${relayStatus.agent.hostname})`
                  : 'PC ulanishi kutilmoqda'}
              </span>
            </div>
          )}
        </div>

        {localRelay ? (
          <form onSubmit={handleSaveLocalRelay} className="space-y-3">
            <div className="grid grid-cols-1 md:grid-cols-12 gap-2">
              <input
                type="url"
                value={relayUrlInput}
                onChange={(e) => setRelayUrlInput(e.target.value)}
                placeholder="Monitor URL (masalan: https://...)"
                aria-label="Monitor Relay URL"
                className="md:col-span-6 px-3 py-2 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
              <input
                type="password"
                value={relayTokenInput}
                onChange={(e) => setRelayTokenInput(e.target.value)}
                placeholder={localRelay.configured ? `Ulangan: ${localRelay.tokenPrefix}` : 'nd_live_... AI tokeni'}
                aria-label="Monitor Relay Token"
                className="md:col-span-4 px-3 py-2 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
              <button
                type="submit"
                disabled={savingRelay}
                className="md:col-span-2 px-3 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-60 rounded-lg cursor-pointer"
              >
                {savingRelay ? 'Saqlanmoqda...' : 'Ulash'}
              </button>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
              <span>
                {localRelay.configured
                  ? `Faol: ${localRelay.relayUrl}${localRelay.lastSyncAt ? ` · oxirgi sinxron: ${new Date(localRelay.lastSyncAt).toLocaleTimeString('uz-UZ')}` : ''}${localRelay.lastError ? ` · Xato: ${localRelay.lastError}` : ''}`
                  : 'Ochiq Monitor saytidagi AI tokenini kiriting — port ochish kerak bo‘lmaydi.'}
              </span>
              {localRelay.configured && (
                <button
                  type="button"
                  onClick={handleDisconnectLocalRelay}
                  className="text-rose-600 dark:text-rose-400 hover:underline cursor-pointer"
                >
                  Uzish
                </button>
              )}
            </div>
          </form>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            <div className="lg:col-span-6 space-y-2 text-xs">
              {relayStatus?.agent && (
                <div className="grid grid-cols-3 gap-2 pb-2 border-b border-slate-100 dark:border-slate-800">
                  <div>
                    <div className="text-slate-500">CPU</div>
                    <div className="font-mono font-semibold text-slate-900 dark:text-white tabular-nums">
                      {relayStatus.agent.cpuPercent}%
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500">RAM</div>
                    <div className="font-mono font-semibold text-slate-900 dark:text-white tabular-nums">
                      {relayStatus.agent.memoryPercent}%
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500">Disk</div>
                    <div className="font-mono font-semibold text-slate-900 dark:text-white tabular-nums">
                      {relayStatus.agent.diskPercent}%
                    </div>
                  </div>
                </div>
              )}
              <div className="flex items-center justify-between gap-2">
                <span className="font-medium text-slate-700 dark:text-slate-300">
                  Windows PC uchun bir martalik ulanish buyrug‘i:
                </span>
                <button
                  type="button"
                  onClick={() => {
                    const tok = newPlainToken || '<ND_LIVE_TOKEN>';
                    const cmd = `New-Item -ItemType Directory -Force "$env:USERPROFILE\\.nodedesk" | Out-Null; @{ relayUrl = "${origin}"; token = "${tok}" } | ConvertTo-Json | Set-Content "$env:USERPROFILE\\.nodedesk\\relay.json" -Encoding UTF8`;
                    navigator.clipboard.writeText(cmd);
                    onNotify('PowerShell Relay ulanish buyrug‘i nusxalandi.');
                  }}
                  className="inline-flex items-center gap-1 text-teal-700 dark:text-teal-400 hover:underline whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Copy className="w-3 h-3" />
                  Nusxalash
                </button>
              </div>
              <pre className="text-[11px] font-mono bg-slate-950 text-slate-100 rounded-lg p-3 overflow-x-auto">
                {`New-Item -ItemType Directory -Force "$env:USERPROFILE\\.nodedesk" | Out-Null; @{ relayUrl = "${origin}"; token = "${newPlainToken || '<ND_LIVE_TOKEN>'}" } | ConvertTo-Json | Set-Content "$env:USERPROFILE\\.nodedesk\\relay.json" -Encoding UTF8`}
              </pre>
            </div>

            <div className="lg:col-span-6 space-y-2">
              <div className="text-xs font-medium text-slate-700 dark:text-slate-300">
                PC sinxronizatsiya navbati ({relayStatus?.jobs.length || 0})
              </div>
              {!relayStatus || relayStatus.jobs.length === 0 ? (
                <p className="text-xs text-slate-500">
                  Yangi sayt deploy qilinganda bu yerda sinxronizatsiya holati ko‘rinadi.
                </p>
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-100 dark:border-slate-800 rounded-lg max-h-36 overflow-y-auto">
                  {relayStatus.jobs.slice(0, 6).map((job) => (
                    <div key={job.id} className="px-3 py-2 flex items-center justify-between gap-2 text-xs">
                      <span className="font-mono text-slate-800 dark:text-slate-200 truncate">
                        {job.type === 'delete' ? 'O‘chirish: ' : ''}
                        {job.slug}
                      </span>
                      <span
                        className={`font-medium shrink-0 ${
                          job.status === 'synced'
                            ? 'text-teal-700 dark:text-teal-400'
                            : job.status === 'failed'
                              ? 'text-rose-600 dark:text-rose-400'
                              : 'text-amber-700 dark:text-amber-400'
                        }`}
                      >
                        {job.status === 'synced'
                          ? 'PC ga tushdi'
                          : job.status === 'failed'
                            ? 'Xato'
                            : job.status === 'syncing'
                              ? 'Yuklanmoqda'
                              : 'Navbatda'}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Tokens + Copyable AI Prompt */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
        <div className="xl:col-span-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
          <div className="space-y-0.5">
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
              AI kirish tokenlari
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Token serverda faqat SHA-256 xesh ko‘rinishida saqlanadi.
            </p>
          </div>

          <form onSubmit={handleCreateToken} className="space-y-2.5">
            <div className="flex gap-2">
              <input
                aria-label="Token nomi"
                value={label}
                onChange={(e) => setLabel(e.target.value)}
                placeholder="Masalan: AI Agent #1"
                className="flex-1 min-w-0 px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
              <button
                type="submit"
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Yaratish</span>
              </button>
            </div>
            <div className="flex items-center gap-3 text-xs text-slate-600 dark:text-slate-400">
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="radio"
                  name="tokenScope"
                  checked={tokenScope === 'deploy:write'}
                  onChange={() => setTokenScope('deploy:write')}
                  className="text-teal-700 focus:ring-teal-600"
                />
                <span>Deploy + log + start/stop</span>
              </label>
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="radio"
                  name="tokenScope"
                  checked={tokenScope === 'deploy:full'}
                  onChange={() => setTokenScope('deploy:full')}
                  className="text-teal-700 focus:ring-teal-600"
                />
                <span>To‘liq (+ o‘chirish)</span>
              </label>
            </div>
          </form>

          {newPlainToken && (
            <div className="rounded-lg border border-amber-200 dark:border-amber-900 bg-amber-50 dark:bg-amber-950/40 p-3 space-y-2">
              <div className="flex items-center justify-between gap-2 text-xs font-semibold text-amber-900 dark:text-amber-300">
                <span>Yangi token (faqat bir marta ko‘rsatiladi)</span>
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard.writeText(newPlainToken);
                    onNotify('AI tokeni nusxalandi.');
                  }}
                  className="inline-flex items-center gap-1 hover:underline cursor-pointer"
                >
                  <Copy className="w-3 h-3" />
                  Nusxalash
                </button>
              </div>
              <code className="block text-xs font-mono break-all text-amber-950 dark:text-amber-100">
                {newPlainToken}
              </code>
            </div>
          )}

          <div className="divide-y divide-slate-100 dark:divide-slate-800 border-t border-slate-200 dark:border-slate-800">
            {tokens.length === 0 ? (
              <p className="py-4 text-xs text-slate-500">
                Hali AI deploy tokeni yaratilmagan.
              </p>
            ) : (
              tokens.map((item) => (
                <div key={item.id} className="py-3 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-slate-900 dark:text-white truncate">
                      {item.label}
                    </div>
                    <div className="text-xs font-mono text-slate-500 tabular-nums">
                      {item.prefix} · {item.revoked ? 'Bekor qilingan' : 'Faol'}
                    </div>
                  </div>
                  {!item.revoked && (
                    <button
                      type="button"
                      onClick={() => handleRevokeToken(item)}
                      className="px-2.5 py-1 text-xs font-medium text-rose-700 dark:text-rose-400 border border-rose-200 dark:border-rose-900 rounded-md hover:bg-rose-50 dark:hover:bg-rose-950/40 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      Bekor qilish
                    </button>
                  )}
                </div>
              ))
            )}
          </div>
        </div>

        <div className="xl:col-span-7 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                AI uchun tayyor ulanish ko‘rsatmasi
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Ushbu ko‘rsatmani AI agentga yuboring — u sayt, backend va botlarni deploy qilib loglarini ham ko‘ra oladi.
                {' '}
                <a
                  href="/llms.txt"
                  target="_blank"
                  rel="noreferrer"
                  className="text-teal-700 dark:text-teal-400 hover:underline font-mono"
                >
                  /llms.txt
                </a>
              </p>
            </div>
            <div className="flex items-center gap-2">
              <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 p-0.5 text-xs">
                <button
                  type="button"
                  onClick={() => setPromptMode('universal')}
                  className={`px-2.5 py-1 rounded-md font-medium cursor-pointer ${
                    promptMode === 'universal'
                      ? 'bg-teal-700 text-white'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  Hammasi
                </button>
                <button
                  type="button"
                  onClick={() => setPromptMode('static')}
                  className={`px-2.5 py-1 rounded-md font-medium cursor-pointer ${
                    promptMode === 'static'
                      ? 'bg-teal-700 text-white'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  Faqat sayt
                </button>
              </div>
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard.writeText(aiPrompt);
                  onNotify('AI Deploy ko‘rsatmasi nusxalandi.');
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-teal-700 dark:text-teal-400 border border-teal-200 dark:border-teal-800 rounded-lg hover:bg-teal-50 dark:hover:bg-teal-950/40 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Copy className="w-3.5 h-3.5" />
                <span>Nusxalash</span>
              </button>
            </div>
          </div>
          <pre className="text-xs font-mono leading-relaxed bg-slate-950 text-slate-100 rounded-lg p-4 overflow-x-auto max-h-96">
            {aiPrompt}
          </pre>
        </div>
      </div>

      {/* Live Deploy Form + Sites Table */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
        <form
          onSubmit={handleDeploy}
          className="xl:col-span-6 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4"
        >
          <div className="space-y-0.5">
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
              Tezkor sayt deploy qilish
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Quyidagi forma ham aynan <code className="font-mono">POST /api/deploy</code> endpointi orqali ishlaydi.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label htmlFor="deploy-slug" className="text-xs font-medium text-slate-700 dark:text-slate-300">
                Sayt manzili (slug)
              </label>
              <input
                id="deploy-slug"
                value={slug}
                onChange={(e) => setSlug(e.target.value)}
                placeholder="demo-sayt"
                className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>
            <div className="space-y-1">
              <label htmlFor="deploy-title" className="text-xs font-medium text-slate-700 dark:text-slate-300">
                Sayt nomi
              </label>
              <input
                id="deploy-title"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Mening Saytim"
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>
          </div>

          <div className="space-y-1">
            <label htmlFor="deploy-desc" className="text-xs font-medium text-slate-700 dark:text-slate-300">
              Qisqa tavsif
            </label>
            <input
              id="deploy-desc"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
          </div>

          <div className="space-y-1">
            <label htmlFor="deploy-html" className="text-xs font-medium text-slate-700 dark:text-slate-300">
              index.html kodi
            </label>
            <textarea
              id="deploy-html"
              rows={7}
              value={htmlContent}
              onChange={(e) => setHtmlContent(e.target.value)}
              className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
          </div>

          <div className="space-y-2 rounded-lg border border-dashed border-slate-300 dark:border-slate-700 p-3 bg-slate-50/70 dark:bg-slate-950/50">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs text-slate-600 dark:text-slate-300">
                Yoki katta fayl / sayt aktivlarini yuklang (<strong>3 GB gacha</strong>):
              </span>
              <label className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer">
                <Upload className="w-3.5 h-3.5" />
                <span>Fayllarni tanlash</span>
                <input
                  type="file"
                  multiple
                  disabled={deploying}
                  onChange={(e) => {
                    handleLargeSiteFiles(e.target.files);
                    e.target.value = '';
                  }}
                  className="sr-only"
                />
              </label>
            </div>
            {uploadProgress && (
              <div className="space-y-1">
                <div className="flex justify-between text-[11px] font-mono text-slate-600 dark:text-slate-400">
                  <span className="truncate max-w-[65%]">{uploadProgress.file}</span>
                  <span>
                    {formatBytes(uploadProgress.done)} / {formatBytes(uploadProgress.total)}
                  </span>
                </div>
                <div className="h-1.5 w-full rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                  <div
                    className="h-full bg-teal-600 transition-all"
                    style={{
                      width: `${uploadProgress.total > 0 ? Math.min(100, Math.round((uploadProgress.done / uploadProgress.total) * 100)) : 100}%`,
                    }}
                  />
                </div>
              </div>
            )}
          </div>

          <button
            type="submit"
            disabled={deploying}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-60 rounded-lg transition-colors cursor-pointer"
          >
            <Rocket className="w-3.5 h-3.5" />
            <span>{deploying ? 'Deploy qilinmoqda...' : 'Saytni serverga deploy qilish'}</span>
          </button>
        </form>

        <div className="xl:col-span-6 space-y-4">
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800">
              <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                Joylangan saytlar ({sites.length})
              </h2>
            </div>
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {sites.length === 0 ? (
                <p className="px-5 py-6 text-sm text-slate-500">Hali hech qanday sayt joylanmagan.</p>
              ) : (
                sites.map((site) => {
                  const isCoreMonitor = site.slug === 'nodedesk-monitor';
                  return (
                    <div key={site.slug} className="px-5 py-3.5 flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="font-medium text-sm text-slate-900 dark:text-white truncate">
                            {site.title}
                          </span>
                          {isCoreMonitor && (
                            <span className="text-xs font-medium text-teal-700 dark:text-teal-400 shrink-0">
                              /monitor
                            </span>
                          )}
                          {!isCoreMonitor && primarySiteSlug === site.slug && (
                            <span className="text-xs font-medium text-teal-700 dark:text-teal-400 shrink-0">
                              Bosh sahifa (/)
                            </span>
                          )}
                        </div>
                        <div className="text-xs font-mono text-slate-500 tabular-nums truncate">
                          {site.url} · {formatBytes(site.totalBytes)} · {site.deployedBy}
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {!isCoreMonitor && !localRelay && (
                          <button
                            type="button"
                            onClick={() =>
                              handleSetPrimarySite(primarySiteSlug === site.slug ? null : site.slug)
                            }
                            className={`px-2 py-1 text-xs font-medium border rounded-md whitespace-nowrap cursor-pointer ${
                              primarySiteSlug === site.slug
                                ? 'border-teal-300 dark:border-teal-800 text-teal-700 dark:text-teal-400 bg-teal-50/70 dark:bg-teal-950/30'
                                : 'border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800'
                            }`}
                          >
                            {primarySiteSlug === site.slug ? '/ dan olish' : '/ qilish'}
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            if (isCoreMonitor && onNavigate) {
                              onNavigate('monitor');
                            } else {
                              setPreviewUrl(site.url);
                            }
                          }}
                          className="px-2.5 py-1 text-xs font-medium border border-slate-200 dark:border-slate-700 rounded-md hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                        >
                          Ko‘rish
                        </button>
                        <a
                          href={site.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          aria-label={`Yangi oynada ochish ${site.title}`}
                          className="p-1.5 border border-slate-200 dark:border-slate-700 rounded-md hover:bg-slate-100 dark:hover:bg-slate-800"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                        </a>
                        {!isCoreMonitor && (
                          <button
                            type="button"
                            aria-label={`O‘chirish ${site.title}`}
                            onClick={() => handleDeleteSite(site)}
                            className="p-1.5 text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded-md cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>

          {previewUrl && (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
              <div className="px-4 py-2.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs">
                <span className="font-mono text-slate-600 dark:text-slate-400">
                  Jonli ko‘rinish: {previewUrl}
                </span>
                <button
                  type="button"
                  onClick={() => setPreviewUrl(null)}
                  className="text-slate-500 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                >
                  Yopish
                </button>
              </div>
              <iframe
                title="Deploy qilingan sayt ko‘rinishi"
                src={previewUrl}
                sandbox="allow-scripts allow-forms"
                className="w-full h-64 bg-white"
              />
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
