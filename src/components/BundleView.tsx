import React, { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  Copy,
  Download,
  FileCode,
  Globe,
  KeyRound,
  Monitor,
  RefreshCw,
  Smartphone,
} from 'lucide-react';
import { apiRequest } from './api';
import { formatBytes, validateDomainName } from '../lib/serverLogic';
import type { BundleFilePreview, DnsCheckResult, PublicNetworkInfo } from '../lib/types';

interface BundleViewProps {
  token: string;
  onNotify: (message: string) => void;
}

type BundlePlatform = 'pc' | 'android';

const IP_TYPE_LABEL: Record<PublicNetworkInfo['ipType'], string> = {
  public: 'Ochiq Public IPv4 (VPS kabi to‘g‘ridan-to‘g‘ri)',
  cgnat: 'CGNAT (provayderdan Static Public IP oling)',
  private: 'Ichki tarmoq IP (tashqaridan ko‘rinmaydi)',
  loopback: 'Mahalliy Loopback',
  invalid: 'Aniqlanmadi',
};

export function BundleView({ token, onNotify }: BundleViewProps) {
  const [platform, setPlatform] = useState<BundlePlatform>('pc');
  const [files, setFiles] = useState<BundleFilePreview[]>([]);
  const [androidFiles, setAndroidFiles] = useState<BundleFilePreview[]>([]);
  const [selectedPath, setSelectedPath] = useState<string>('build-exe.bat');
  const [selectedAndroidPath, setSelectedAndroidPath] = useState<string>('README-ANDROID-UZ.md');
  const [downloading, setDownloading] = useState(false);
  const [error, setError] = useState('');
  const [androidToken, setAndroidToken] = useState('');
  const [creatingAndroidToken, setCreatingAndroidToken] = useState(false);

  const [netInfo, setNetInfo] = useState<PublicNetworkInfo | null>(null);
  const [domainInput, setDomainInput] = useState('');
  const [activeDomain, setActiveDomain] = useState('');
  const [checkingDns, setCheckingDns] = useState(false);
  const [dnsResult, setDnsResult] = useState<DnsCheckResult | null>(null);

  const loadBundleFiles = useCallback(
    (domain?: string) => {
      const clean = domain && validateDomainName(domain) ? domain.trim().toLowerCase() : '';
      const query = clean ? `?domain=${encodeURIComponent(clean)}` : '';
      apiRequest<{ files: BundleFilePreview[] }>(`/api/bundle/files${query}`, token)
        .then((res) => {
          setFiles(res.files);
          setSelectedPath((prev) =>
            res.files.some((f) => f.path === prev) ? prev : res.files[0]?.path || 'build-exe.bat',
          );
        })
        .catch((err) => setError((err as Error).message));
    },
    [token],
  );

  const loadAndroidBundleFiles = useCallback(() => {
    apiRequest<{ files: BundleFilePreview[] }>('/api/bundle/android/files', token)
      .then((res) => {
        setAndroidFiles(res.files);
        setSelectedAndroidPath((prev) =>
          res.files.some((f) => f.path === prev)
            ? prev
            : res.files[0]?.path || 'README-ANDROID-UZ.md',
        );
      })
      .catch((err) => setError((err as Error).message));
  }, [token]);

  const loadPublicInfo = useCallback(() => {
    apiRequest<PublicNetworkInfo>('/api/network/public-info', token)
      .then((info) => {
        setNetInfo(info);
        if (!domainInput && validateDomainName(info.configuredDomain)) {
          setDomainInput(info.configuredDomain);
          setActiveDomain(info.configuredDomain);
        }
      })
      .catch(() => undefined);
  }, [token, domainInput]);

  useEffect(() => {
    loadBundleFiles(activeDomain);
  }, [loadBundleFiles, activeDomain]);

  useEffect(() => {
    if (platform === 'android' && androidFiles.length === 0) {
      loadAndroidBundleFiles();
    }
  }, [platform, androidFiles.length, loadAndroidBundleFiles]);

  useEffect(() => {
    loadPublicInfo();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  const handleDnsCheck = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = domainInput.trim().toLowerCase();
    if (!validateDomainName(cleaned)) {
      setError('Haqiqiy domen nomini kiriting (masalan: server.example.uz).');
      return;
    }
    setError('');
    setCheckingDns(true);
    try {
      const result = await apiRequest<DnsCheckResult>(
        `/api/network/dns-check?domain=${encodeURIComponent(cleaned)}`,
        token,
      );
      setDnsResult(result);
      setActiveDomain(cleaned);
      onNotify(`Caddyfile va Nginx konfiguratsiyalari ${cleaned} uchun yangilandi.`);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setCheckingDns(false);
    }
  };

  const triggerDownload = async (endpoint: string, filename: string) => {
    setDownloading(true);
    setError('');
    try {
      const response = await fetch(endpoint, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!response.ok) {
        let msg = `${filename} faylini yuklab olib bo‘lmadi.`;
        try {
          const ct = (response.headers.get('content-type') || '').toLowerCase();
          if (ct.includes('application/json')) {
            const data = (await response.json()) as { error?: string };
            if (data?.error) msg = data.error;
          }
        } catch {
          // ignore
        }
        throw new Error(msg);
      }
      const ct = (response.headers.get('content-type') || '').toLowerCase();
      if (ct.includes('text/html')) {
        throw new Error(`${filename} ni yuklab olish uchun asosiy Render panelini oching.`);
      }
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      a.click();
      URL.revokeObjectURL(url);
      onNotify(`${filename} yuklab olindi.`);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setDownloading(false);
    }
  };

  const handleDownloadPrimary = async () => {
    if (platform === 'android') {
      await triggerDownload('/api/bundle/android/apk', 'NodeDesk-Phone-VPS.apk');
      return;
    }
    const query =
      activeDomain && validateDomainName(activeDomain)
        ? `?domain=${encodeURIComponent(activeDomain)}`
        : '';
    await triggerDownload(`/api/bundle/zip${query}`, 'NodeDesk-PC-Server-EXE-Kit.zip');
  };

  const handleCreateAndroidToken = async () => {
    setCreatingAndroidToken(true);
    setError('');
    try {
      const res = await apiRequest<{ plainToken: string }>('/api/deploy/tokens', token, {
        method: 'POST',
        body: JSON.stringify({
          label: `Android Phone VPS (${new Date().toLocaleDateString('uz-UZ')})`,
          scope: 'deploy:write',
        }),
      });
      setAndroidToken(res.plainToken);
      onNotify('Android APK uchun API token yaratildi.');
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setCreatingAndroidToken(false);
    }
  };

  const shownFiles = platform === 'android' ? androidFiles : files;
  const currentSelectedPath = platform === 'android' ? selectedAndroidPath : selectedPath;
  const activeFile = shownFiles.find((f) => f.path === currentSelectedPath) ?? shownFiles[0] ?? null;
  const relayOrigin = typeof window !== 'undefined' ? window.location.origin : 'https://vps.cloudbot.uz';

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="space-y-2 max-w-2xl">
          <div
            role="tablist"
            aria-label="Platforma tanlovi"
            className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-1 gap-1"
          >
            <button
              type="button"
              role="tab"
              aria-selected={platform === 'pc'}
              onClick={() => {
                setError('');
                setPlatform('pc');
              }}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                platform === 'pc'
                  ? 'bg-teal-700 text-white'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              <Monitor className="w-3.5 h-3.5" />
              <span>Windows PC (.exe)</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={platform === 'android'}
              onClick={() => {
                setError('');
                setPlatform('android');
              }}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                platform === 'android'
                  ? 'bg-teal-700 text-white'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              <Smartphone className="w-3.5 h-3.5" />
              <span>Android Telefon (.apk)</span>
            </button>
          </div>

          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
            {platform === 'android'
              ? 'Android APK va Telefon VPS tizimi'
              : 'Windows PC (.exe) va to‘g‘ridan-to‘g‘ri VPS'}
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            {platform === 'android' ? (
              <>
                To‘g‘ridan-to‘g‘ri telefonga o‘rnatish uchun tayyor imzolangan <strong>NodeDesk-Phone-VPS.apk</strong> fayli, fonda ishlovchi <strong>HTTP VPS serveri (:4080)</strong>, Render API Relay sinxronizatsiyasi va Node.js/Python botlar uchun <strong>Termux VPS</strong> skripti.
              </>
            ) : (
              <>
                ZIP arxiv ichida <strong>NodeDesk monitoring sayti</strong>, <strong>icon</strong>, Electron fon serveri va <strong>tunnelsiz haqiqiy VPS tizimi</strong> (Real Public IP + DNS <code className="font-mono">A</code> + Port Forwarding + <strong>Caddy / Nginx</strong> + Let’s Encrypt SSL) jamlangan.
              </>
            )}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleDownloadPrimary}
            disabled={downloading || shownFiles.length === 0}
            className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Download className="w-4 h-4" />
            <span>
              {downloading
                ? 'Yuklanmoqda...'
                : platform === 'android'
                  ? 'Tayyor APK (.apk) yuklab olish'
                  : 'ZIP to‘plamni yuklab olish'}
            </span>
          </button>
          {platform === 'android' && (
            <button
              type="button"
              onClick={() => triggerDownload('/api/bundle/android/zip', 'NodeDesk-Android-APK-Kit.zip')}
              disabled={downloading}
              className="inline-flex items-center gap-1.5 px-3 py-2.5 text-xs font-medium text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <span>Manba kodi (.zip)</span>
            </button>
          )}
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="text-sm text-rose-700 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 rounded-lg px-4 py-2.5"
        >
          {error}
        </div>
      )}

      {platform === 'android' ? (
        <>
          {/* 3-step Android build & Phone VPS guide */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {[
              {
                num: '01.',
                title: 'Tayyor .apk faylni o‘rnating',
                body: '“Tayyor APK (.apk) yuklab olish” tugmasini bosing — imzolangan NodeDesk-Phone-VPS.apk to‘g‘ridan-to‘g‘ri telefonga yuklanadi va darhol o‘rnatishga tayyor.',
              },
              {
                num: '02.',
                title: 'API orqali NodeDesk’ga ulash',
                body: 'Telefonda APK ni ochib quyidagi Relay API URL va nd_live_ tokenni kiriting, “VPS ni yoqish” tugmasini bosing. Telefon CPU/RAM/batareya ko‘rinadi va saytlar telefonga keladi.',
              },
              {
                num: '03.',
                title: 'Telefon = Haqiqiy VPS (Termux)',
                body: 'APK ichidagi server statik saytlar va HTTP API ni :4080 portda beradi. Node.js va Python botlarni ham telefonda yurgizish uchun Termux’da termux-vps-setup.sh ni ishga tushiring.',
              },
            ].map((step) => (
              <div
                key={step.num}
                className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-1.5"
              >
                <div className="text-xs font-mono font-semibold text-teal-700 dark:text-teal-400">
                  {step.num}
                </div>
                <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                  {step.title}
                </h2>
                <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                  {step.body}
                </p>
              </div>
            ))}
          </div>

          {/* 1-click Android API connection settings */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="space-y-0.5">
                <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                  APK ni API orqali ulash sozlamalari
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Shu URL va bir martalik tokenni Android ilovadagi Relay sozlamasiga kiriting. Telefon uzilsa Render zaxira serveri o‘zi davom ettiradi.
                </p>
              </div>
              <button
                type="button"
                disabled={creatingAndroidToken}
                onClick={handleCreateAndroidToken}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg bg-teal-700 hover:bg-teal-800 text-white disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <KeyRound className="w-3.5 h-3.5" />
                <span>
                  {creatingAndroidToken ? 'Yaratilmoqda...' : 'API token yaratish (Android uchun)'}
                </span>
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
              <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-3 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">Relay API URL</div>
                  <div className="font-mono font-semibold text-slate-900 dark:text-white truncate">
                    {relayOrigin}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard.writeText(relayOrigin);
                    onNotify('Relay API URL nusxalandi.');
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 border border-slate-200 dark:border-slate-700 rounded-md hover:bg-white dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 shrink-0 cursor-pointer"
                >
                  <Copy className="w-3.5 h-3.5" />
                  <span>Nusxalash</span>
                </button>
              </div>

              <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-3 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    Android API Token (nd_live_...)
                  </div>
                  <div className="font-mono font-semibold text-slate-900 dark:text-white truncate">
                    {androidToken || 'Yuqoridagi tugma bilan yangi token yarating'}
                  </div>
                </div>
                {androidToken && (
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard.writeText(androidToken);
                      onNotify('Android API token nusxalandi.');
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 border border-slate-200 dark:border-slate-700 rounded-md hover:bg-white dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 shrink-0 cursor-pointer"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    <span>Nusxalash</span>
                  </button>
                )}
              </div>
            </div>
          </div>
        </>
      ) : (
        <>
          {/* 3-step PC build guide */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {[
              {
                num: '01.',
                title: 'Desktopga icon va .exe',
                body: 'Arxivni C:\\NodeDesk papkasiga chiqaring va build-exe.bat ni bosing. NodeDesk-Server.exe yaratilib, Ish stoliga iconi qo‘yiladi.',
              },
              {
                num: '02.',
                title: 'Fonda ishlaydi va o‘zi deploy',
                body: 'Shu monitoring sayti serverning o‘ziga deploy qilingan (/). Oynani yopsangiz ham server System Tray’da fonda ishlab turadi va Windows yoqilganda avtomatik boshlanadi.',
              },
              {
                num: '03.',
                title: 'Tunnelsiz haqiqiy VPS kirish',
                body: 'Static Public IP + domeningiz DNS A yozuvi + routerda 80/443/51820 portlarini oching va setup-direct-vps.bat (Caddy + Let’s Encrypt SSL) ni ishga tushiring.',
              },
            ].map((step) => (
              <div
                key={step.num}
                className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-1.5"
              >
                <div className="text-xs font-mono font-semibold text-teal-700 dark:text-teal-400">
                  {step.num}
                </div>
                <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                  {step.title}
                </h2>
                <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                  {step.body}
                </p>
              </div>
            ))}
          </div>

      {/* Direct VPS (No Tunnel) Public IP & DNS check (shown on PC tab) */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Globe className="w-4 h-4 text-teal-700 dark:text-teal-400 shrink-0" />
            <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
              To‘g‘ridan-to‘g‘ri VPS ulanish (tunnelsiz: Real IP + DNS + SSL)
            </h2>
          </div>
          <button
            type="button"
            onClick={loadPublicInfo}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white cursor-pointer self-start sm:self-auto"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>IP ni yangilash</span>
          </button>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <div className="lg:col-span-5 space-y-2 text-xs">
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-2 gap-3">
              <span className="text-slate-500 dark:text-slate-400">Tashqi Public IP</span>
              <span className="font-mono font-semibold text-slate-900 dark:text-white tabular-nums">
                {netInfo?.publicIp || netInfo?.lookupError || 'Tekshirilmoqda...'}
              </span>
            </div>
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-2 gap-3">
              <span className="text-slate-500 dark:text-slate-400">IP turi</span>
              <span
                className={`font-medium text-right ${
                  netInfo?.ipType === 'public'
                    ? 'text-teal-700 dark:text-teal-400'
                    : 'text-amber-700 dark:text-amber-400'
                }`}
              >
                {netInfo ? IP_TYPE_LABEL[netInfo.ipType] : '—'}
              </span>
            </div>
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-2 gap-3">
              <span className="text-slate-500 dark:text-slate-400">Ichki LAN IP</span>
              <span className="font-mono text-slate-900 dark:text-white tabular-nums text-right">
                {netInfo?.localIps.length ? netInfo.localIps.join(', ') : '—'}
              </span>
            </div>
            <div className="pt-1 space-y-1 text-slate-600 dark:text-slate-400">
              <div className="font-medium text-slate-800 dark:text-slate-200">
                Router Port Forwarding qoidalari:
              </div>
              {(netInfo?.ports ?? [
                { port: 80, protocol: 'TCP', purpose: 'HTTP va Let’s Encrypt SSL tekshiruvi' },
                { port: 443, protocol: 'TCP', purpose: 'To‘g‘ridan-to‘g‘ri HTTPS (Caddy / Nginx)' },
                { port: 51820, protocol: 'UDP', purpose: 'WireGuard VPN ulanishi' },
              ]).map((p) => (
                <div key={`${p.port}-${p.protocol}`} className="flex items-center justify-between gap-2">
                  <span className="font-mono text-slate-900 dark:text-white tabular-nums">
                    {p.port}/{p.protocol}
                  </span>
                  <span className="text-right">{p.purpose}</span>
                </div>
              ))}
            </div>
          </div>

          <div className="lg:col-span-7 space-y-3">
            <form onSubmit={handleDnsCheck} className="flex flex-col sm:flex-row gap-2">
              <input
                type="text"
                value={domainInput}
                onChange={(e) => setDomainInput(e.target.value)}
                placeholder="Domen (masalan: server.example.uz)"
                aria-label="VPS domen nomi"
                className="flex-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-teal-600"
              />
              <button
                type="submit"
                disabled={checkingDns}
                className="px-4 py-2 text-sm font-medium text-white bg-slate-900 hover:bg-slate-800 dark:bg-teal-700 dark:hover:bg-teal-800 disabled:opacity-60 rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
              >
                {checkingDns ? 'Tekshirilmoqda...' : 'DNS tekshirish'}
              </button>
            </form>
            <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
              Domen panelingizda <code className="font-mono">A</code> yozuvini qo‘shing: <code className="font-mono">{activeDomain || 'server.example.uz'}</code> → <code className="font-mono">{netInfo?.publicIp || '<PUBLIC_IP>'}</code>. Shu domenga mos tayyor <code className="font-mono">Caddyfile</code> va <code className="font-mono">nginx-server.conf</code> ZIP ichiga avtomatik joylanadi.
            </p>
            {dnsResult && (
              <div
                className={`rounded-lg border px-3.5 py-2.5 text-xs space-y-1 ${
                  dnsResult.matchesPublicIp
                    ? 'border-teal-200 dark:border-teal-900 bg-teal-50/70 dark:bg-teal-950/30 text-teal-800 dark:text-teal-300'
                    : 'border-amber-200 dark:border-amber-900 bg-amber-50/70 dark:bg-amber-950/30 text-amber-800 dark:text-amber-300'
                }`}
              >
                <div className="flex items-center gap-1.5 font-semibold">
                  {dnsResult.matchesPublicIp && <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />}
                  <span>
                    {dnsResult.matchesPublicIp
                      ? `${dnsResult.domain} to‘g‘ridan-to‘g‘ri ${dnsResult.publicIp} ga ulangan.`
                      : dnsResult.error ||
                        `${dnsResult.domain} hozircha ${dnsResult.resolvedIps.join(', ') || 'hech qanday IP'} ga yo‘naltirilgan (kutilayotgan: ${dnsResult.publicIp || 'noma’lum'}).`}
                  </span>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
      </>
      )}

      {/* File Inspector */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
        <div className="xl:col-span-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 text-sm font-semibold text-slate-900 dark:text-white">
            To‘plam ichidagi fayllar ({shownFiles.length})
          </div>
          <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-[480px] overflow-y-auto">
            {shownFiles.map((file) => {
              const active = file.path === currentSelectedPath;
              return (
                <button
                  key={file.path}
                  type="button"
                  onClick={() =>
                    platform === 'android'
                      ? setSelectedAndroidPath(file.path)
                      : setSelectedPath(file.path)
                  }
                  className={`w-full text-left px-4 py-3 transition-colors cursor-pointer ${
                    active
                      ? 'bg-teal-50/70 dark:bg-teal-950/30'
                      : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-2 font-mono text-xs font-medium text-slate-900 dark:text-white truncate">
                      <FileCode className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      {file.path}
                    </span>
                    <span className="text-[11px] font-mono text-slate-500 tabular-nums shrink-0">
                      {formatBytes(file.sizeBytes)}
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 line-clamp-1">
                    {file.description}
                  </p>
                </button>
              );
            })}
          </div>
        </div>

        <div className="xl:col-span-8 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden flex flex-col">
          <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
            <span className="font-mono text-xs font-medium text-slate-900 dark:text-white truncate">
              {activeFile?.path || 'Fayl tanlang'}
            </span>
            {activeFile && (
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard.writeText(activeFile.content);
                  onNotify(`${activeFile.path} nusxalandi.`);
                }}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium border border-slate-200 dark:border-slate-700 rounded-md hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Copy className="w-3.5 h-3.5" />
                <span>Nusxalash</span>
              </button>
            )}
          </div>
          <pre className="flex-1 text-xs font-mono leading-relaxed bg-slate-950 text-slate-100 p-4 overflow-x-auto max-h-[480px]">
            {activeFile?.content || ''}
          </pre>
        </div>
      </div>
    </div>
  );
}
