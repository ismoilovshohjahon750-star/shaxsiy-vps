import React, { useEffect, useState } from 'react';
import { Copy, Download, Plus, Trash2 } from 'lucide-react';
import { apiRequest } from './api';
import { formatWireGuardClientConfig } from '../lib/serverLogic';
import type { FirewallRule, VpnPeer, VpnServerConfig } from '../lib/types';

interface VpnViewProps {
  token: string;
  onNotify: (message: string) => void;
}

export function VpnView({ token, onNotify }: VpnViewProps) {
  const [server, setServer] = useState<VpnServerConfig | null>(null);
  const [peers, setPeers] = useState<VpnPeer[]>([]);
  const [firewallRules, setFirewallRules] = useState<FirewallRule[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Server edit fields
  const [endpoint, setEndpoint] = useState('');
  const [listenPort, setListenPort] = useState('51820');
  const [dns, setDns] = useState('1.1.1.1, 9.9.9.9');

  // New peer fields
  const [peerName, setPeerName] = useState('');
  const [deviceType, setDeviceType] = useState('Windows 11');
  const [routeAll, setRouteAll] = useState(false);
  const [selectedPeer, setSelectedPeer] = useState<VpnPeer | null>(null);
  const [oneTimePrivateKey, setOneTimePrivateKey] = useState('');

  // New firewall rule fields
  const [ruleName, setRuleName] = useState('');
  const [rulePort, setRulePort] = useState('');
  const [ruleProto, setRuleProto] = useState<'TCP' | 'UDP' | 'TCP/UDP'>('TCP');
  const [ruleAction, setRuleAction] = useState<'ALLOW' | 'DENY'>('ALLOW');

  const loadData = async () => {
    try {
      const data = await apiRequest<{
        server: VpnServerConfig;
        peers: VpnPeer[];
        firewallRules: FirewallRule[];
      }>('/api/vpn', token);
      setServer(data.server);
      setPeers(data.peers);
      setFirewallRules(data.firewallRules);
      setEndpoint(data.server.endpoint);
      setListenPort(String(data.server.listenPort));
      setDns(data.server.dns);
      if (data.peers.length > 0 && !selectedPeer) {
        setSelectedPeer(data.peers[0]);
      }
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

  const handleSaveServer = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await apiRequest<{ server: VpnServerConfig }>('/api/vpn/server', token, {
        method: 'PATCH',
        body: JSON.stringify({ endpoint, listenPort: Number(listenPort), dns }),
      });
      setServer(res.server);
      onNotify('WireGuard server sozlamalari saqlandi.');
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handleAddPeer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!peerName.trim()) {
      setError('Yangi qurilma nomini kiriting.');
      return;
    }
    try {
      const res = await apiRequest<{ peer: VpnPeer; oneTimePrivateKey: string }>(
        '/api/vpn/peers',
        token,
        {
          method: 'POST',
          body: JSON.stringify({ name: peerName, deviceType, routeAll }),
        },
      );
      setPeers((prev) => [...prev, res.peer]);
      setSelectedPeer(res.peer);
      setOneTimePrivateKey(res.oneTimePrivateKey);
      setPeerName('');
      setError('');
      onNotify(`“${res.peer.name}” uchun X25519 kalitlar yaratildi.`);
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handleTogglePeer = async (peerId: string) => {
    try {
      const res = await apiRequest<{ peer: VpnPeer }>(`/api/vpn/peers/${peerId}/toggle`, token, {
        method: 'PATCH',
      });
      setPeers((prev) => prev.map((p) => (p.id === peerId ? res.peer : p)));
      if (selectedPeer?.id === peerId) setSelectedPeer(res.peer);
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handleDeletePeer = async (peer: VpnPeer) => {
    try {
      await apiRequest(`/api/vpn/peers/${peer.id}`, token, { method: 'DELETE' });
      const next = peers.filter((p) => p.id !== peer.id);
      setPeers(next);
      if (selectedPeer?.id === peer.id) {
        setSelectedPeer(next[0] ?? null);
        setOneTimePrivateKey('');
      }
      onNotify(`“${peer.name}” o‘chirildi.`);
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handleAddFirewall = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await apiRequest<{ rule: FirewallRule }>('/api/firewall', token, {
        method: 'POST',
        body: JSON.stringify({
          name: ruleName,
          port: Number(rulePort),
          protocol: ruleProto,
          action: ruleAction,
          source: ruleAction === 'ALLOW' ? '0.0.0.0/0' : '10.8.0.0/24',
        }),
      });
      setFirewallRules((prev) => [...prev, res.rule]);
      setRuleName('');
      setRulePort('');
      onNotify('Xavfsizlik devori qoidasi qo‘shildi.');
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handleToggleFirewall = async (ruleId: string) => {
    try {
      const res = await apiRequest<{ rule: FirewallRule }>(`/api/firewall/${ruleId}/toggle`, token, {
        method: 'PATCH',
      });
      setFirewallRules((prev) => prev.map((r) => (r.id === ruleId ? res.rule : r)));
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const activeConfig =
    selectedPeer && server
      ? formatWireGuardClientConfig(
          selectedPeer,
          server,
          oneTimePrivateKey || '<SIZNING_MAXFIY_KALITINGIZ>',
        )
      : '';

  const handleDownloadConf = () => {
    if (!activeConfig || !selectedPeer) return;
    const blob = new Blob([activeConfig], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${selectedPeer.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.conf`;
    a.click();
    URL.revokeObjectURL(url);
    onNotify('WireGuard .conf fayli yuklab olindi.');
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
          VPN va tarmoq xavfsizligi
        </h1>
        <p className="text-sm text-slate-600 dark:text-slate-400">
          WireGuard Curve25519 (X25519) kalitlari bilan shifrlangan shaxsiy VPN tuneli va xavfsizlik devori qoidalari.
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

      {/* Server Config + Add Peer */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
        <form
          onSubmit={handleSaveServer}
          className="xl:col-span-6 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4"
        >
          <div className="space-y-0.5">
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
              WireGuard server shlyuzi
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Ichki subnet: {server?.subnet} · Server IP: {server?.serverIp}
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="sm:col-span-2 space-y-1">
              <label htmlFor="wg-endpoint" className="text-xs font-medium text-slate-700 dark:text-slate-300">
                Tashqi IP yoki domen
              </label>
              <input
                id="wg-endpoint"
                value={endpoint}
                onChange={(e) => setEndpoint(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>
            <div className="space-y-1">
              <label htmlFor="wg-port" className="text-xs font-medium text-slate-700 dark:text-slate-300">
                UDP Port
              </label>
              <input
                id="wg-port"
                type="number"
                value={listenPort}
                onChange={(e) => setListenPort(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 tabular-nums"
              />
            </div>
          </div>

          <div className="space-y-1">
            <label htmlFor="wg-dns" className="text-xs font-medium text-slate-700 dark:text-slate-300">
              DNS serverlar
            </label>
            <input
              id="wg-dns"
              value={dns}
              onChange={(e) => setDns(e.target.value)}
              className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
          </div>

          <div className="space-y-1">
            <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Server ochiq kaliti (Public Key)
            </div>
            <div className="flex items-center gap-2">
              <code className="flex-1 text-xs font-mono bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 truncate">
                {server?.publicKey}
              </code>
              <button
                type="button"
                aria-label="Server ochiq kalitini nusxalash"
                onClick={() => {
                  navigator.clipboard.writeText(server?.publicKey || '');
                  onNotify('Public Key nusxalandi.');
                }}
                className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <Copy className="w-4 h-4" />
              </button>
            </div>
          </div>

          <button
            type="submit"
            className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 dark:bg-teal-700 hover:bg-slate-800 dark:hover:bg-teal-800 rounded-lg transition-colors cursor-pointer"
          >
            Sozlamalarni saqlash
          </button>
        </form>

        <form
          onSubmit={handleAddPeer}
          className="xl:col-span-6 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4"
        >
          <div className="space-y-0.5">
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
              Yangi VPN qurilma qo‘shish
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Har bir qurilma uchun haqiqiy X25519 kalit juftligi va Pre-Shared Key yaratiladi.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label htmlFor="peer-name" className="text-xs font-medium text-slate-700 dark:text-slate-300">
                Qurilma nomi
              </label>
              <input
                id="peer-name"
                value={peerName}
                onChange={(e) => setPeerName(e.target.value)}
                placeholder="Masalan: Ofis Noutbuk"
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>
            <div className="space-y-1">
              <label htmlFor="peer-type" className="text-xs font-medium text-slate-700 dark:text-slate-300">
                Operatsion tizim
              </label>
              <select
                id="peer-type"
                value={deviceType}
                onChange={(e) => setDeviceType(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              >
                <option value="Windows 11">Windows 11</option>
                <option value="Android / iOS">Android / iOS</option>
                <option value="macOS">macOS</option>
                <option value="Linux">Linux</option>
              </select>
            </div>
          </div>

          <label className="flex items-center gap-2 text-sm text-slate-700 dark:text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={routeAll}
              onChange={(e) => setRouteAll(e.target.checked)}
              className="rounded border-slate-300"
            />
            <span>Barcha internet trafikni VPN orqali yo‘naltirish (0.0.0.0/0)</span>
          </label>

          <button
            type="submit"
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Qurilma va kalit yaratish</span>
          </button>

          {oneTimePrivateKey && selectedPeer && (
            <div className="rounded-lg border border-amber-200 dark:border-amber-900 bg-amber-50 dark:bg-amber-950/40 p-3 text-xs space-y-1">
              <div className="font-semibold text-amber-900 dark:text-amber-300">
                Bir martalik maxfiy kalit (“{selectedPeer.name}”) — hozir yuklab oling:
              </div>
              <div className="font-mono text-amber-800 dark:text-amber-200 break-all">
                {oneTimePrivateKey}
              </div>
            </div>
          )}
        </form>
      </div>

      {/* Peers Table + Config Preview */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
        <div className="xl:col-span-7 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
              VPN mijoz qurilmalar ({peers.length})
            </h2>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-500 dark:text-slate-400 bg-slate-50/70 dark:bg-slate-900/60">
                  <th className="text-left px-4 py-2.5">Qurilma</th>
                  <th className="text-left px-4 py-2.5">VPN IP</th>
                  <th className="text-left px-4 py-2.5">Holat</th>
                  <th className="text-right px-4 py-2.5">Amal</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {peers.map((peer) => {
                  const isSelected = selectedPeer?.id === peer.id;
                  return (
                    <tr
                      key={peer.id}
                      onClick={() => {
                        setSelectedPeer(peer);
                        setOneTimePrivateKey('');
                      }}
                      className={`cursor-pointer transition-colors ${
                        isSelected
                          ? 'bg-teal-50/60 dark:bg-teal-950/30'
                          : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                      }`}
                    >
                      <td className="px-4 py-3">
                        <div className="font-medium text-slate-900 dark:text-white">{peer.name}</div>
                        <div className="text-xs text-slate-500 dark:text-slate-400">{peer.deviceType}</div>
                      </td>
                      <td className="px-4 py-3 font-mono text-xs tabular-nums text-slate-800 dark:text-slate-200">
                        {peer.assignedIp}
                      </td>
                      <td className="px-4 py-3 text-xs font-medium">
                        <span className={peer.enabled ? 'text-emerald-700 dark:text-emerald-400' : 'text-slate-500'}>
                          {peer.enabled ? 'Faol' : 'To‘xtatilgan'}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex items-center gap-2" onClick={(e) => e.stopPropagation()}>
                          <button
                            type="button"
                            onClick={() => handleTogglePeer(peer.id)}
                            className="px-2.5 py-1 text-xs font-medium border border-slate-200 dark:border-slate-700 rounded-md hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                          >
                            {peer.enabled ? 'To‘xtatish' : 'Yoqish'}
                          </button>
                          <button
                            type="button"
                            aria-label={`Qurilmani o‘chirish: ${peer.name}`}
                            onClick={() => handleDeletePeer(peer)}
                            className="p-1.5 text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded-md cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        <div className="xl:col-span-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
              Konfiguratsiya (.conf)
            </h2>
            {activeConfig && (
              <button
                type="button"
                onClick={handleDownloadConf}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-teal-700 dark:text-teal-400 border border-teal-200 dark:border-teal-800 rounded-lg hover:bg-teal-50 dark:hover:bg-teal-950/40 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Yuklab olish</span>
              </button>
            )}
          </div>
          {activeConfig ? (
            <pre className="text-xs font-mono leading-relaxed bg-slate-950 text-slate-100 rounded-lg p-4 overflow-x-auto">
              {activeConfig}
            </pre>
          ) : (
            <p className="text-sm text-slate-500">Konfiguratsiyani ko‘rish uchun qurilma tanlang.</p>
          )}
        </div>
      </div>

      {/* Firewall Rules */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
            Xavfsizlik devori (Firewall) qoidalari
          </h2>
          <form onSubmit={handleAddFirewall} className="flex flex-wrap items-center gap-2">
            <input
              aria-label="Firewall qoida nomi"
              value={ruleName}
              onChange={(e) => setRuleName(e.target.value)}
              placeholder="Qoida nomi"
              className="px-3 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
            <input
              aria-label="Port raqami"
              type="number"
              value={rulePort}
              onChange={(e) => setRulePort(e.target.value)}
              placeholder="Port"
              className="w-20 px-3 py-1.5 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
            <select
              aria-label="Protokol"
              value={ruleProto}
              onChange={(e) => setRuleProto(e.target.value as 'TCP' | 'UDP' | 'TCP/UDP')}
              className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            >
              <option value="TCP">TCP</option>
              <option value="UDP">UDP</option>
              <option value="TCP/UDP">TCP/UDP</option>
            </select>
            <select
              aria-label="Ruxsat turi"
              value={ruleAction}
              onChange={(e) => setRuleAction(e.target.value as 'ALLOW' | 'DENY')}
              className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            >
              <option value="ALLOW">Ruxsat (ALLOW)</option>
              <option value="DENY">Bloklash (DENY)</option>
            </select>
            <button
              type="submit"
              className="px-3 py-1.5 text-xs font-semibold text-white bg-slate-900 dark:bg-teal-700 rounded-lg cursor-pointer"
            >
              Qo‘shish
            </button>
          </form>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-500 dark:text-slate-400 bg-slate-50/70 dark:bg-slate-900/60">
                <th className="text-left px-5 py-2.5">Qoida</th>
                <th className="text-left px-5 py-2.5">Port / Protokol</th>
                <th className="text-left px-5 py-2.5">Manba</th>
                <th className="text-left px-5 py-2.5">Harakat</th>
                <th className="text-right px-5 py-2.5">Holat</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {firewallRules.map((rule) => (
                <tr key={rule.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                  <td className="px-5 py-2.5 font-medium text-slate-900 dark:text-white">{rule.name}</td>
                  <td className="px-5 py-2.5 font-mono text-xs tabular-nums">
                    {rule.port} / {rule.protocol}
                  </td>
                  <td className="px-5 py-2.5 font-mono text-xs text-slate-600 dark:text-slate-400">
                    {rule.source}
                  </td>
                  <td className="px-5 py-2.5 text-xs font-medium">
                    <span className={rule.action === 'ALLOW' ? 'text-emerald-700 dark:text-emerald-400' : 'text-rose-700 dark:text-rose-400'}>
                      {rule.action === 'ALLOW' ? 'Ruxsat' : 'Bloklash'}
                    </span>
                  </td>
                  <td className="px-5 py-2.5 text-right">
                    <button
                      type="button"
                      onClick={() => handleToggleFirewall(rule.id)}
                      className="px-2.5 py-1 text-xs font-medium border border-slate-200 dark:border-slate-700 rounded-md hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      {rule.enabled ? 'Faol (o‘chirish)' : 'O‘chiq (yoqish)'}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
