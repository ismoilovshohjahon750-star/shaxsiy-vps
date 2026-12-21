import React, { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, Copy, Download, FileCode, Globe, RefreshCw } from 'lucide-react';
import { apiRequest } from './api';
import { formatBytes, validateDomainName } from '../lib/serverLogic';
import type { BundleFilePreview, DnsCheckResult, PublicNetworkInfo } from '../lib/types';

interface BundleViewProps {
  token: string;
  onNotify: (message: string) => void;
}

const IP_TYPE_LABEL: Record<PublicNetworkInfo['ipType'], string> = {
  public: 'Ochiq Public IPv4 (VPS kabi to‘g‘ridan-to‘g‘ri)',
  cgnat: 'CGNAT (provayderdan Static Public IP oling)',
  private: 'Ichki tarmoq IP (tashqaridan ko‘rinmaydi)',
  loopback: 'Mahalliy Loopback',
  invalid: 'Aniqlanmadi',
};

export function BundleView({ token, onNotify }: BundleViewProps) {
  const [files, setFiles] = useState<BundleFilePreview[]>([]);
  const [selectedPath, setSelectedPath] = useState<string>('build-exe.bat');
  const [downloading, setDownloading] = useState(false);
  const [error, setError] = useState('');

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

  const handleDownloadZip = async () => {
    setDownloading(true);
    setError('');
    try {
      const query =
        activeDomain && validateDomainName(activeDomain)
          ? `?domain=${encodeURIComponent(activeDomain)}`
          : '';
      const response = await fetch(`/api/bundle/zip${query}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!response.ok) throw new Error('ZIP arxivni yuklab olib bo‘lmadi.');
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'NodeDesk-PC-Server-EXE-Kit.zip';
      a.click();
      URL.revokeObjectURL(url);
      onNotify('NodeDesk-PC-Server-EXE-Kit.zip yuklab olindi.');
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setDownloading(false);
    }
  };

  const activeFile = files.find((f) => f.path === selectedPath) ?? files[0] ?? null;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="space-y-1 max-w-2xl">
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
            Windows PC (.exe) va to‘g‘ridan-to‘g‘ri VPS
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            ZIP arxiv ichida <strong>NodeDesk monitoring sayti</strong>, <strong>icon</strong>, Electron fon serveri va <strong>tunnelsiz haqiqiy VPS tizimi</strong> (Real Public IP + DNS <code className="font-mono">A</code> + Port Forwarding + <strong>Caddy / Nginx</strong> + Let’s Encrypt SSL) jamlangan.
          </p>
        </div>
        <button
          type="button"
          onClick={handleDownloadZip}
          disabled={downloading || files.length === 0}
          className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Download className="w-4 h-4" />
          <span>{downloading ? 'Tayyorlanmoqda...' : 'ZIP to‘plamni yuklab olish'}</span>
        </button>
      </div>

      {error && (
        <div
          role="alert"
          className="text-sm text-rose-700 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 rounded-lg px-4 py-2.5"
        >
          {error}
        </div>
      )}

      {/* 3-step build guide */}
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

      {/* Direct VPS (No Tunnel) Public IP & DNS check */}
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

      {/* File Inspector */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
        <div className="xl:col-span-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 text-sm font-semibold text-slate-900 dark:text-white">
            To‘plam ichidagi fayllar ({files.length})
          </div>
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {files.map((file) => {
              const active = file.path === selectedPath;
              return (
                <button
                  key={file.path}
                  type="button"
                  onClick={() => setSelectedPath(file.path)}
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
