import React, { useEffect, useState } from 'react';
import { RotateCw, TerminalSquare } from 'lucide-react';
import { apiRequest } from './api';
import type { AuditEntry, ServerService } from '../lib/types';

interface RemoteViewProps {
  token: string;
  onNotify: (message: string) => void;
}

interface TerminalLine {
  id: number;
  command: string;
  output: string;
  status: 'ok' | 'blocked';
}

export function RemoteView({ token, onNotify }: RemoteViewProps) {
  const [services, setServices] = useState<ServerService[]>([]);
  const [auditLog, setAuditLog] = useState<AuditEntry[]>([]);
  const [commands, setCommands] = useState<Array<{ command: string; description: string }>>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [cmdInput, setCmdInput] = useState('');
  const [lines, setLines] = useState<TerminalLine[]>([
    {
      id: 0,
      command: 'status',
      output: 'Xavfsiz masofaviy konsol tayyor. Buyruqlar ro‘yxati uchun "help" yozing yoki quyidagi tugmalarni bosing.',
      status: 'ok',
    },
  ]);

  const loadData = async () => {
    try {
      const data = await apiRequest<{
        services: ServerService[];
        auditLog: AuditEntry[];
        commands: Array<{ command: string; description: string }>;
      }>('/api/remote', token);
      setServices(data.services);
      setAuditLog(data.auditLog);
      setCommands(data.commands);
      setError('');
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [token]);

  const runCommand = async (rawCmd: string) => {
    const trimmed = rawCmd.trim();
    if (!trimmed) return;
    if (trimmed.toLowerCase() === 'clear') {
      setLines([]);
      setCmdInput('');
      return;
    }

    try {
      const res = await apiRequest<{ command: string; output: string; status: 'ok' | 'blocked' }>(
        '/api/terminal',
        token,
        {
          method: 'POST',
          body: JSON.stringify({ command: trimmed }),
        },
      );
      setLines((prev) => [
        ...prev.slice(-24),
        { id: Date.now() + Math.random(), command: res.command, output: res.output, status: res.status },
      ]);
      setCmdInput('');
      loadData();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handleToggleService = async (service: ServerService) => {
    try {
      const res = await apiRequest<{ service: ServerService }>(`/api/services/${service.id}/toggle`, token, {
        method: 'PATCH',
      });
      setServices((prev) => prev.map((s) => (s.id === service.id ? res.service : s)));
      onNotify(`${res.service.name}: ${res.service.enabled ? 'yoqildi' : 'to‘xtatildi'}.`);
      loadData();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handleRestartService = async (service: ServerService) => {
    try {
      const res = await apiRequest<{ service: ServerService }>(`/api/services/${service.id}/restart`, token, {
        method: 'POST',
      });
      setServices((prev) => prev.map((s) => (s.id === service.id ? res.service : s)));
      onNotify(`${res.service.name} qayta ishga tushirildi.`);
      loadData();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  if (loading) {
    return (
      <div className="h-64 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 animate-pulse" />
    );
  }

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
          Masofaviy boshqaruv va xizmatlar
        </h1>
        <p className="text-sm text-slate-600 dark:text-slate-400">
          Ruxsat etilgan xavfsiz buyruqlar konsoli (shell injection xavfisiz), server xizmatlari va xavfsizlik jurnali.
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

      {/* Safe Remote Console */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
          <div className="inline-flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
            <TerminalSquare className="w-4 h-4 text-teal-700 dark:text-teal-400" />
            <span>Xavfsiz server konsoli</span>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {commands.slice(0, 7).map((item) => (
              <button
                key={item.command}
                type="button"
                onClick={() => runCommand(item.command)}
                className="px-2.5 py-1 text-xs font-mono border border-slate-200 dark:border-slate-700 rounded-md hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                {item.command}
              </button>
            ))}
          </div>
        </div>

        <div className="bg-slate-950 text-slate-100 p-4 font-mono text-xs space-y-3 max-h-72 overflow-y-auto">
          {lines.map((line) => (
            <div key={line.id} className="space-y-1">
              <div className="text-teal-400">$ {line.command}</div>
              <pre className={`whitespace-pre-wrap leading-relaxed ${line.status === 'blocked' ? 'text-rose-400' : 'text-slate-200'}`}>
                {line.output}
              </pre>
            </div>
          ))}
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            runCommand(cmdInput);
          }}
          className="border-t border-slate-800 bg-slate-950 px-4 py-3 flex items-center gap-2"
        >
          <span className="text-teal-400 font-mono text-xs select-none">$</span>
          <input
            aria-label="Server buyrug‘ini kiriting"
            value={cmdInput}
            onChange={(e) => setCmdInput(e.target.value)}
            placeholder="help, status, cpu, mem, disk, net, vpn, services, sites..."
            className="flex-1 bg-transparent text-xs font-mono text-slate-100 placeholder:text-slate-500 focus:outline-none"
          />
          <button
            type="submit"
            className="px-3 py-1.5 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-600 rounded-md cursor-pointer"
          >
            Bajarish
          </button>
        </form>
      </div>

      {/* Services + Audit Log */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
        <div className="xl:col-span-7 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800">
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
              Server xizmatlari
            </h2>
          </div>
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {services.map((service) => (
              <div key={service.id} className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="space-y-0.5 min-w-0">
                  <div className="flex items-center gap-2 text-sm font-medium text-slate-900 dark:text-white">
                    <span>{service.name}</span>
                    <span className="text-xs font-mono text-slate-500 tabular-nums">
                      :{service.port}/{service.protocol}
                    </span>
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {service.description}
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <span
                    className={`text-xs font-medium ${
                      service.enabled ? 'text-emerald-700 dark:text-emerald-400' : 'text-slate-500'
                    }`}
                  >
                    {service.enabled ? 'Faol' : 'To‘xtatilgan'}
                  </span>
                  <button
                    type="button"
                    onClick={() => handleToggleService(service)}
                    className="px-2.5 py-1 text-xs font-medium border border-slate-200 dark:border-slate-700 rounded-md hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    {service.enabled ? 'To‘xtatish' : 'Yoqish'}
                  </button>
                  <button
                    type="button"
                    aria-label={`Qayta yuklash ${service.name}`}
                    onClick={() => handleRestartService(service)}
                    className="p-1.5 border border-slate-200 dark:border-slate-700 rounded-md hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    <RotateCw className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="xl:col-span-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800">
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
              Xavfsizlik jurnali
            </h2>
          </div>
          <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-96 overflow-y-auto">
            {auditLog.slice(0, 18).map((entry) => (
              <div key={entry.id} className="px-5 py-3 space-y-0.5 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-medium text-slate-900 dark:text-slate-100">{entry.action}</span>
                  <span
                    className={
                      entry.result === 'ok'
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : 'text-rose-700 dark:text-rose-400'
                    }
                  >
                    {entry.result === 'ok' ? 'OK' : entry.result === 'blocked' ? 'Blok' : 'Xato'}
                  </span>
                </div>
                <div className="text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                  {entry.actor} · {entry.target} ·{' '}
                  {new Date(entry.timestamp).toLocaleTimeString('uz-UZ', {
                    hour: '2-digit',
                    minute: '2-digit',
                    second: '2-digit',
                  })}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
