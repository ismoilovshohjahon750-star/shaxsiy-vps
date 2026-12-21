import React from 'react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { formatBytes, formatUptime } from '../lib/serverLogic';
import type { NavSection, SystemSnapshot } from '../lib/types';

interface MonitorViewProps {
  metrics: SystemSnapshot | null;
  loading: boolean;
  onNavigate: (section: NavSection) => void;
}

export function MonitorView({ metrics, loading, onNavigate }: MonitorViewProps) {
  if (loading && !metrics) {
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div
              key={i}
              className="h-28 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 animate-pulse"
            />
          ))}
        </div>
        <div className="h-80 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 animate-pulse" />
      </div>
    );
  }

  if (!metrics) {
    return (
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 text-center space-y-2">
        <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
          Server ko‘rsatkichlari olinmadi
        </h2>
        <p className="text-sm text-slate-600 dark:text-slate-400">
          Bir necha soniyadan so‘ng yuqoridagi “Yangilash” tugmasini bosing.
        </p>
      </div>
    );
  }

  const alertLabel =
    metrics.alertLevel === 'critical'
      ? 'Yuqori yuklanma'
      : metrics.alertLevel === 'warning'
        ? 'Ogohlantirish'
        : 'Barqaror holat';

  const alertColor =
    metrics.alertLevel === 'critical'
      ? 'text-rose-700 dark:text-rose-400'
      : metrics.alertLevel === 'warning'
        ? 'text-amber-700 dark:text-amber-400'
        : 'text-emerald-700 dark:text-emerald-400';

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="space-y-1">
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
            Server monitori
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            Host: <span className="font-mono text-slate-800 dark:text-slate-200">{metrics.hostname}</span>
            <span aria-hidden="true" className="mx-2 text-slate-300 dark:text-slate-700">·</span>
            <span>{metrics.platform} ({metrics.arch})</span>
            <span aria-hidden="true" className="mx-2 text-slate-300 dark:text-slate-700">·</span>
            <span className={`font-medium ${alertColor}`}>{alertLabel}</span>
            {metrics.telemetrySource === 'phone-agent' ? (
              <>
                <span aria-hidden="true" className="mx-2 text-slate-300 dark:text-slate-700">·</span>
                <span className="font-medium text-teal-700 dark:text-teal-400">
                  Android Telefon VPS (onlayn)
                  {typeof metrics.batteryPercent === 'number'
                    ? ` · Batareya: ${metrics.batteryPercent}%${metrics.isCharging ? ' (zaryadda)' : ''}`
                    : ''}
                </span>
              </>
            ) : metrics.telemetrySource === 'pc-agent' ? (
              <>
                <span aria-hidden="true" className="mx-2 text-slate-300 dark:text-slate-700">·</span>
                <span className="font-medium text-teal-700 dark:text-teal-400">Shaxsiy PC agenti (onlayn)</span>
              </>
            ) : (
              <>
                <span aria-hidden="true" className="mx-2 text-slate-300 dark:text-slate-700">·</span>
                <span className="font-medium text-amber-700 dark:text-amber-400">Render zaxira serveri (PC/Telefon oflayn — Failover)</span>
              </>
            )}
          </p>
        </div>
        <div className="text-xs font-mono text-slate-500 dark:text-slate-400 tabular-nums">
          Ish vaqti: {formatUptime(metrics.uptimeSeconds)}
        </div>
      </div>

      {/* Primary KPI Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Protsessor (CPU)
          </div>
          <div className="flex items-baseline justify-between gap-2">
            <span className="font-mono text-3xl font-semibold text-slate-900 dark:text-white tabular-nums">
              {metrics.cpuPercent.toFixed(1)}%
            </span>
            <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
              {metrics.cpuCores} yadro
            </span>
          </div>
          <div className="h-1.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
            <div
              className="h-full bg-teal-600 rounded-full transition-all duration-300"
              style={{ width: `${Math.min(100, Math.max(2, metrics.cpuPercent))}%` }}
            />
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Operativ xotira (RAM)
          </div>
          <div className="flex items-baseline justify-between gap-2">
            <span className="font-mono text-3xl font-semibold text-slate-900 dark:text-white tabular-nums">
              {metrics.memoryPercent.toFixed(1)}%
            </span>
            <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
              {formatBytes(metrics.memoryUsedBytes)} / {formatBytes(metrics.memoryTotalBytes)}
            </span>
          </div>
          <div className="h-1.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
            <div
              className="h-full bg-slate-700 dark:bg-slate-300 rounded-full transition-all duration-300"
              style={{ width: `${Math.min(100, Math.max(2, metrics.memoryPercent))}%` }}
            />
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Disk xotira
          </div>
          <div className="flex items-baseline justify-between gap-2">
            <span className="font-mono text-3xl font-semibold text-slate-900 dark:text-white tabular-nums">
              {metrics.diskPercent.toFixed(1)}%
            </span>
            <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
              {formatBytes(metrics.diskFreeBytes)} bo‘sh
            </span>
          </div>
          <div className="h-1.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
            <div
              className="h-full bg-amber-600 rounded-full transition-all duration-300"
              style={{ width: `${Math.min(100, Math.max(2, metrics.diskPercent))}%` }}
            />
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Server resurslari
          </div>
          <div className="flex items-baseline justify-between gap-2">
            <span className="font-mono text-3xl font-semibold text-slate-900 dark:text-white tabular-nums">
              {metrics.servicesCount.active}/{metrics.servicesCount.total}
            </span>
            <span className="text-xs text-slate-500 dark:text-slate-400">faol xizmat</span>
          </div>
          <div className="text-xs text-slate-600 dark:text-slate-400 tabular-nums">
            {metrics.vpnPeersCount} VPN mijoz · {metrics.deployedSitesCount} sayt
          </div>
        </div>
      </div>

      {/* Live Charts */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
        <div className="xl:col-span-7 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
          <div className="flex items-center justify-between gap-4">
            <div>
              <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                CPU va RAM yuklanmasi
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Har 3 soniyada host tizimdan yangilanadi (%)
              </p>
            </div>
            <div className="flex items-center gap-4 text-xs text-slate-600 dark:text-slate-400 shrink-0">
              <span className="font-medium text-teal-700 dark:text-teal-400 whitespace-nowrap">CPU %</span>
              <span className="font-medium text-slate-700 dark:text-slate-300 whitespace-nowrap">RAM %</span>
            </div>
          </div>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={metrics.history} margin={{ top: 8, right: 8, left: -18, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#94a3b8" strokeOpacity={0.2} />
                <XAxis
                  dataKey="timestamp"
                  tick={{ fontSize: 11, fill: '#64748b' }}
                  axisLine={false}
                  tickLine={false}
                />
                <YAxis
                  domain={[0, 100]}
                  tick={{ fontSize: 11, fill: '#64748b' }}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip
                  contentStyle={{
                    borderRadius: '8px',
                    border: '1px solid #e2e8f0',
                    fontSize: '12px',
                  }}
                />
                <Area
                  type="monotone"
                  dataKey="memoryPercent"
                  name="RAM %"
                  stroke="#475569"
                  fill="#475569"
                  fillOpacity={0.1}
                  strokeWidth={2}
                />
                <Area
                  type="monotone"
                  dataKey="cpuPercent"
                  name="CPU %"
                  stroke="#0f766e"
                  fill="#0f766e"
                  fillOpacity={0.18}
                  strokeWidth={2}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="xl:col-span-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
          <div className="flex items-center justify-between gap-4">
            <div>
              <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                Tarmoq faolligi
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Kiruvchi va chiquvchi trafik (Kbps)
              </p>
            </div>
            <div className="flex items-center gap-3 text-xs text-slate-600 dark:text-slate-400">
              <span className="font-medium text-teal-700 dark:text-teal-400">RX</span>
              <span className="font-medium text-amber-700 dark:text-amber-400">TX</span>
            </div>
          </div>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={metrics.history} margin={{ top: 8, right: 8, left: -10, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#94a3b8" strokeOpacity={0.2} />
                <XAxis
                  dataKey="timestamp"
                  tick={{ fontSize: 11, fill: '#64748b' }}
                  axisLine={false}
                  tickLine={false}
                />
                <YAxis
                  tick={{ fontSize: 11, fill: '#64748b' }}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip
                  contentStyle={{
                    borderRadius: '8px',
                    border: '1px solid #e2e8f0',
                    fontSize: '12px',
                  }}
                />
                <Area
                  type="monotone"
                  dataKey="networkRxKbps"
                  name="Kiruvchi (Kbps)"
                  stroke="#0f766e"
                  fill="#0f766e"
                  fillOpacity={0.14}
                  strokeWidth={2}
                />
                <Area
                  type="monotone"
                  dataKey="networkTxKbps"
                  name="Chiquvchi (Kbps)"
                  stroke="#d97706"
                  fill="#d97706"
                  fillOpacity={0.12}
                  strokeWidth={2}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Bottom Split: Hardware specs + Network Interfaces */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
        <div className="xl:col-span-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
          <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
            Tizim ma’lumotlari
          </h2>
          <dl className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
            <div className="py-2.5 flex justify-between gap-4">
              <dt className="text-slate-500 dark:text-slate-400">CPU modeli</dt>
              <dd className="text-right font-medium text-slate-900 dark:text-slate-100 truncate max-w-[60%]">
                {metrics.cpuModel}
              </dd>
            </div>
            <div className="py-2.5 flex justify-between gap-4">
              <dt className="text-slate-500 dark:text-slate-400">O‘rtacha yuklanma</dt>
              <dd className="font-mono text-slate-900 dark:text-slate-100 tabular-nums">
                {metrics.loadAvg.join(' / ')}
              </dd>
            </div>
            <div className="py-2.5 flex justify-between gap-4">
              <dt className="text-slate-500 dark:text-slate-400">Jami disk</dt>
              <dd className="font-mono text-slate-900 dark:text-slate-100 tabular-nums">
                {formatBytes(metrics.diskTotalBytes)}
              </dd>
            </div>
            <div className="py-2.5 flex justify-between gap-4">
              <dt className="text-slate-500 dark:text-slate-400">Runtime</dt>
              <dd className="font-mono text-slate-900 dark:text-slate-100 tabular-nums">
                Node.js {metrics.nodeVersion}
              </dd>
            </div>
          </dl>

          <div className="pt-2 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => onNavigate('deploy')}
              className="px-3.5 py-2 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
            >
              AI Deploy sozlash
            </button>
            <button
              type="button"
              onClick={() => onNavigate('bundle')}
              className="px-3.5 py-2 text-xs font-medium text-slate-800 dark:text-slate-200 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
            >
              PC .exe to‘plami
            </button>
          </div>
        </div>

        <div className="xl:col-span-7 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800">
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
              Tarmoq interfeyslari
            </h2>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-500 dark:text-slate-400 bg-slate-50/70 dark:bg-slate-900/60">
                  <th className="text-left px-5 py-2.5">Interfeys</th>
                  <th className="text-left px-5 py-2.5">Protokol</th>
                  <th className="text-left px-5 py-2.5">IP manzil</th>
                  <th className="text-right px-5 py-2.5">Tur</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {metrics.interfaces.map((iface, idx) => (
                  <tr key={`${iface.name}-${iface.address}-${idx}`} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="px-5 py-2.5 font-mono text-xs text-slate-900 dark:text-slate-100">
                      {iface.name}
                    </td>
                    <td className="px-5 py-2.5 text-slate-600 dark:text-slate-400">
                      {iface.family}
                    </td>
                    <td className="px-5 py-2.5 font-mono text-xs text-slate-800 dark:text-slate-200 tabular-nums">
                      {iface.address}
                    </td>
                    <td className="px-5 py-2.5 text-right text-xs text-slate-500 dark:text-slate-400">
                      {iface.internal ? 'Ichki (Loopback)' : 'Tashqi / LAN'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}
