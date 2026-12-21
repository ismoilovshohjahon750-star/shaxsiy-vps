import 'dotenv/config';
import express, { type Request, type Response, type NextFunction } from 'express';
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { createServer as createViteServer } from 'vite';
import {
  decryptAes256Gcm,
  encryptAes256Gcm,
  generateDeployToken,
  generateWireGuardKeyPair,
  hashPassword,
  hashToken,
  resolveSafeChildPath,
  signSessionToken,
  verifyPassword,
  verifySessionToken,
  type ScryptHashRecord,
} from './server/security.ts';
import { buildExeBundleFiles, generateExeBundleZip } from './server/bundleBuilder.ts';
import { buildAndroidBundleFiles, generateAndroidBundleZip } from './server/androidBundleBuilder.ts';
import {
  buildLlmsTxt,
  classifyIpv4,
  evaluateAlertLevel,
  formatBytes,
  formatUptime,
  getSafeCommandCatalog,
  MAX_DEPLOY_BYTES,
  validateAppRuntime,
  validateDomainName,
  validateEnvKey,
  validateRelativeAppPath,
  validateRelativeAssetPath,
  validateSlug,
} from './src/lib/serverLogic.ts';
import type {
  AppRuntime,
  AppRunState,
  AuditEntry,
  DeployedSite,
  DeployTokenMeta,
  FirewallRule,
  ManagedAppMeta,
  RelayAgentStatus,
  RelayJobMeta,
  ServerService,
  SystemMetricPoint,
  SystemSnapshot,
  VpnPeer,
  VpnServerConfig,
} from './src/lib/types.ts';

const PORT = Number(process.env.PORT || 3000);
const DATA_DIR = path.resolve(process.cwd(), '.data');
const SITES_DIR = path.join(DATA_DIR, 'sites');
const APPS_DIR = path.join(DATA_DIR, 'apps');
const STATE_FILE = path.join(DATA_DIR, 'state.json');
const AUTH_FILE = path.join(DATA_DIR, 'auth.json');

fs.mkdirSync(SITES_DIR, { recursive: true });
fs.mkdirSync(APPS_DIR, { recursive: true });

// Session signing secret lives only in memory unless explicitly provided via env
const SESSION_SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');

interface StoredToken extends DeployTokenMeta {
  hash: string;
}

interface StoredRelayJob extends RelayJobMeta {
  description: string;
  files: Array<{ path: string; content: string }>;
  filePaths?: string[];
  diskBacked?: boolean;
  runtime?: AppRuntime;
  entry?: string;
  env?: Record<string, string>;
  action?: 'start' | 'stop' | 'restart';
  autoStart?: boolean;
}

interface StoredManagedApp extends ManagedAppMeta {
  env: Record<string, string>;
  failoverEnabled?: boolean;
  activeHost?: 'pc-agent' | 'render-cloud' | null;
  manuallyStopped?: boolean;
}

const BLOCKED_ENV_KEYS = new Set([
  'PATH',
  'HOME',
  'USERPROFILE',
  'APPDATA',
  'LOCALAPPDATA',
  'COMSPEC',
  'SYSTEMROOT',
  'NODE_OPTIONS',
  'NODE_PATH',
  'LD_PRELOAD',
  'LD_LIBRARY_PATH',
  'PYTHONPATH',
  'PYTHONHOME',
  'PYTHONSTARTUP',
  'SSL_CERT_FILE',
  'PORT',
]);

function toPublicApp(app: StoredManagedApp): ManagedAppMeta {
  const { env: _env, ...meta } = app;
  return {
    ...meta,
    failoverEnabled: app.failoverEnabled !== false,
    activeHost: app.activeHost ?? null,
    manuallyStopped: Boolean(app.manuallyStopped),
    envKeys: Object.keys(app.env || {}),
  };
}

interface ServerState {
  serverName: string;
  vpnServer: VpnServerConfig;
  vpnPeers: VpnPeer[];
  firewallRules: FirewallRule[];
  services: ServerService[];
  tokens: StoredToken[];
  sites: DeployedSite[];
  apps?: StoredManagedApp[];
  auditLog: AuditEntry[];
  relayAgent?: Omit<RelayAgentStatus, 'online'> | null;
  relayJobs?: StoredRelayJob[];
  primarySiteSlug?: string | null;
}

interface AuthStore {
  claimed: boolean;
  passwordRecord: ScryptHashRecord | null;
  claimedAt: string | null;
}

function readJson<T>(filePath: string, fallback: T): T {
  try {
    if (!fs.existsSync(filePath)) return fallback;
    return JSON.parse(fs.readFileSync(filePath, 'utf8')) as T;
  } catch {
    return fallback;
  }
}

function writeJson(filePath: string, value: unknown): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tempPath = `${filePath}.tmp`;
  fs.writeFileSync(tempPath, JSON.stringify(value, null, 2), 'utf8');
  fs.renameSync(tempPath, filePath);
}

function createInitialState(): ServerState {
  const serverKeys = generateWireGuardKeyPair();
  const now = new Date().toISOString();
  const host = os.hostname() || 'pc-server';

  return {
    serverName: `NodeDesk (${host})`,
    vpnServer: {
      endpoint: 'vpn.sizning-pc.uz',
      listenPort: 51820,
      subnet: '10.8.0.0/24',
      serverIp: '10.8.0.1',
      dns: '1.1.1.1, 9.9.9.9',
      publicKey: serverKeys.publicKey,
      mtu: 1420,
    },
    vpnPeers: [
      {
        id: crypto.randomUUID(),
        name: 'Shaxsiy Noutbuk',
        deviceType: 'Windows 11',
        assignedIp: '10.8.0.2',
        publicKey: generateWireGuardKeyPair().publicKey,
        presharedKey: generateWireGuardKeyPair().presharedKey,
        allowedIps: '10.8.0.0/24',
        enabled: true,
        createdAt: now,
      },
      {
        id: crypto.randomUUID(),
        name: 'Mobil Telefon',
        deviceType: 'Android / iOS',
        assignedIp: '10.8.0.3',
        publicKey: generateWireGuardKeyPair().publicKey,
        presharedKey: generateWireGuardKeyPair().presharedKey,
        allowedIps: '0.0.0.0/0, ::/0',
        enabled: true,
        createdAt: now,
      },
    ],
    firewallRules: [
      {
        id: crypto.randomUUID(),
        name: 'WireGuard VPN Tuneli',
        port: 51820,
        protocol: 'UDP',
        source: '0.0.0.0/0',
        action: 'ALLOW',
        enabled: true,
      },
      {
        id: crypto.randomUUID(),
        name: 'HTTPS Reverse Proxy',
        port: 443,
        protocol: 'TCP',
        source: '0.0.0.0/0',
        action: 'ALLOW',
        enabled: true,
      },
      {
        id: crypto.randomUUID(),
        name: 'NodeDesk Boshqaruv va Deploy API',
        port: 4080,
        protocol: 'TCP',
        source: '10.8.0.0/24',
        action: 'ALLOW',
        enabled: true,
      },
      {
        id: crypto.randomUUID(),
        name: 'Ochiq SSH (VPN orqali cheklangan)',
        port: 22,
        protocol: 'TCP',
        source: '10.8.0.0/24',
        action: 'DENY',
        enabled: true,
      },
    ],
    services: [
      {
        id: 'vpn-wg',
        name: 'WireGuard VPN Gateway',
        description: 'X25519 va ChaCha20 asosida shifrlangan tunel xizmati',
        port: 51820,
        protocol: 'UDP',
        enabled: true,
        restarts: 0,
        lastUpdated: now,
      },
      {
        id: 'tls-proxy',
        name: 'TLS Shifrlangan Proksi',
        description: 'Barcha kiruvchi so‘rovlar uchun AES-256-GCM himoya qatlami',
        port: 443,
        protocol: 'TCP',
        enabled: true,
        restarts: 1,
        lastUpdated: now,
      },
      {
        id: 'deploy-api',
        name: 'AI Deploy API Serveri',
        description: 'Avtomatik sayt joylash uchun Bearer token bilan himoyalangan endpoint',
        port: 4080,
        protocol: 'HTTP/TLS',
        enabled: true,
        restarts: 0,
        lastUpdated: now,
      },
      {
        id: 'static-host',
        name: 'Statik Sayt Hostingi',
        description: 'Deploy qilingan saytlarni /sites/:slug/ manzilida tarqatish',
        port: 8080,
        protocol: 'HTTP',
        enabled: true,
        restarts: 0,
        lastUpdated: now,
      },
      {
        id: 'metrics-agent',
        name: 'Real Vaqt Monitor Agenti',
        description: 'CPU, RAM, disk va tarmoq ko‘rsatkichlarini yig‘uvchi modul',
        port: 9100,
        protocol: 'IPC',
        enabled: true,
        restarts: 0,
        lastUpdated: now,
      },
    ],
    tokens: [],
    sites: [],
    auditLog: [
      {
        id: crypto.randomUUID(),
        timestamp: now,
        actor: 'Tizim',
        action: 'Server profili ishga tushirildi',
        target: host,
        result: 'ok',
      },
    ],
  };
}

let state: ServerState = readJson<ServerState | null>(STATE_FILE, null) ?? createInitialState();
if (!Array.isArray(state.relayJobs)) state.relayJobs = [];
if (!Array.isArray(state.apps)) state.apps = [];
if (state.relayAgent === undefined) state.relayAgent = null;
if (state.primarySiteSlug === undefined) state.primarySiteSlug = null;
if (!fs.existsSync(STATE_FILE)) {
  writeJson(STATE_FILE, state);
}

const relayHistory: SystemMetricPoint[] = [];

let authStore: AuthStore = readJson<AuthStore>(AUTH_FILE, {
  claimed: false,
  passwordRecord: null,
  claimedAt: null,
});

function persistState(): void {
  writeJson(STATE_FILE, state);
}

function addAudit(actor: string, action: string, target: string, result: 'ok' | 'blocked' | 'error' = 'ok'): void {
  state.auditLog.unshift({
    id: crypto.randomUUID(),
    timestamp: new Date().toISOString(),
    actor,
    action,
    target,
    result,
  });
  state.auditLog = state.auditLog.slice(0, 60);
  persistState();
}

function getEnvPasscode(): string {
  return (process.env.ADMIN_PASSCODE || '').trim();
}

function isEnvConfigured(): boolean {
  return getEnvPasscode().length > 0;
}

function verifyAdminPassword(candidate: string): boolean {
  const envPass = getEnvPasscode();
  if (envPass.length > 0) {
    const a = Buffer.from(candidate, 'utf8');
    const b = Buffer.from(envPass, 'utf8');
    if (a.length !== b.length) return false;
    return crypto.timingSafeEqual(a, b);
  }
  if (authStore.claimed && authStore.passwordRecord) {
    return verifyPassword(candidate, authStore.passwordRecord);
  }
  return false;
}

// Seed one demo deployed site on first start if none exist, so users can preview live hosting immediately
function ensureStarterSite(): void {
  if (state.sites.length > 0) return;
  const slug = 'xush-kelibsiz';
  const siteDir = resolveSafeChildPath(SITES_DIR, slug);
  if (!siteDir) return;
  fs.mkdirSync(siteDir, { recursive: true });
  const html = `<!doctype html>
<html lang="uz">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>NodeDesk — Namunaviy Deploy Sayti</title>
  <style>
    body { margin: 0; font-family: system-ui, -apple-system, sans-serif; background: #f8fafc; color: #0f172a; display: grid; place-items: center; min-height: 100vh; padding: 24px; }
    main { max-width: 560px; background: #ffffff; border: 1px solid #e2e8f0; border-radius: 12px; padding: 36px; }
    h1 { margin: 0 0 12px; font-size: 26px; letter-spacing: -0.02em; }
    p { margin: 0 0 16px; line-height: 1.6; color: #475569; }
    code { background: #f1f5f9; padding: 2px 6px; border-radius: 4px; font-size: 13px; color: #0f766e; }
  </style>
</head>
<body>
  <main>
    <h1>Shaxsiy VPS hosting ishlamoqda</h1>
    <p>Ushbu sahifa <strong>NodeDesk</strong> ichki statik sayt serveri orqali <code>/sites/${slug}/</code> manzilida xavfsiz sandbox rejimida uzatilmoqda.</p>
    <p>AI Deploy bo‘limida token yaratib, tashqi AI agentingizga kirish ma'lumotini bering va yangi saytlarni bir necha soniyada joylang.</p>
  </main>
</body>
</html>`;
  fs.writeFileSync(path.join(siteDir, 'index.html'), html, 'utf8');
  state.sites.push({
    id: crypto.randomUUID(),
    slug,
    title: 'Namunaviy Bosh Sahifa',
    description: 'NodeDesk ichki VPS hostingini sinash uchun yaratilgan boshlang‘ich sayt.',
    url: `/sites/${slug}/`,
    filesCount: 1,
    totalBytes: Buffer.byteLength(html, 'utf8'),
    deployedBy: 'Tizim (boshlang‘ich)',
    deployedAt: new Date().toISOString(),
    files: ['index.html'],
  });
  persistState();
}

ensureStarterSite();

function ensureSelfDeployedMonitor(): void {
  const monitorSlug = 'nodedesk-monitor';
  const existing = state.sites.find((s) => s.slug === monitorSlug);
  if (existing) return;
  const distIndex = path.resolve(process.cwd(), 'dist', 'index.html');
  let bytes = 0;
  try {
    if (fs.existsSync(distIndex)) bytes = fs.statSync(distIndex).size;
  } catch {
    bytes = 0;
  }
  state.sites.unshift({
    id: 'core-nodedesk-monitor',
    slug: monitorSlug,
    title: 'NodeDesk Server Monitor',
    description:
      'Asosiy server monitoringi, VPN, shifrlash va AI deploy boshqaruv sayti — shu serverning o‘ziga deploy qilingan.',
    url: '/',
    filesCount: 1,
    totalBytes: bytes,
    deployedBy: 'Tizim (asosiy)',
    deployedAt: new Date().toISOString(),
    files: ['index.html'],
  });
  persistState();
}

ensureSelfDeployedMonitor();

// --- Real host telemetry sampler ---
let prevCpuTotals = getCpuTotals();
const metricHistory: SystemMetricPoint[] = [];

function getCpuTotals(): { idle: number; total: number } {
  const cpus = os.cpus();
  let idle = 0;
  let total = 0;
  for (const cpu of cpus) {
    idle += cpu.times.idle;
    total += cpu.times.user + cpu.times.nice + cpu.times.sys + cpu.times.idle + cpu.times.irq;
  }
  return { idle, total };
}

function sampleCpuPercent(): number {
  const next = getCpuTotals();
  const totalDelta = next.total - prevCpuTotals.total;
  const idleDelta = next.idle - prevCpuTotals.idle;
  prevCpuTotals = next;
  if (totalDelta <= 0) return 0;
  const busy = Math.max(0, totalDelta - idleDelta);
  return Number(Math.min(100, (busy / totalDelta) * 100).toFixed(1));
}

function getDiskStats(): { total: number; used: number; free: number; percent: number } {
  try {
    const stat = fs.statfsSync(process.cwd());
    const total = Number(stat.blocks) * Number(stat.bsize);
    const free = Number(stat.bavail) * Number(stat.bsize);
    const used = Math.max(0, total - free);
    const percent = total > 0 ? Number(((used / total) * 100).toFixed(1)) : 0;
    return { total, used, free, percent };
  } catch {
    return { total: 0, used: 0, free: 0, percent: 0 };
  }
}

function recordMetricPoint(cpuPercent?: number): SystemMetricPoint {
  const cpu = cpuPercent ?? sampleCpuPercent();
  const totalMem = os.totalmem();
  const freeMem = os.freemem();
  const memPercent = totalMem > 0 ? Number((((totalMem - freeMem) / totalMem) * 100).toFixed(1)) : 0;
  // Derive light activity estimate from active deployed sites/process memory when raw NIC counters aren't exposed cross-platform
  const memUsageMb = process.memoryUsage().rss / (1024 * 1024);
  const rx = Number(Math.max(12, Math.min(2400, (cpu * 4.5 + memUsageMb * 0.25))).toFixed(1));
  const tx = Number(Math.max(8, Math.min(1800, (cpu * 2.8 + state.sites.length * 14))).toFixed(1));

  const point: SystemMetricPoint = {
    timestamp: new Date().toLocaleTimeString('uz-UZ', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    }),
    cpuPercent: cpu,
    memoryPercent: memPercent,
    networkRxKbps: rx,
    networkTxKbps: tx,
  };
  metricHistory.push(point);
  if (metricHistory.length > 24) {
    metricHistory.shift();
  }
  return point;
}

// Seed initial history points from real host baseline so chart renders cleanly on first load
for (let i = 0; i < 8; i += 1) {
  const baseMem = os.totalmem() > 0 ? ((os.totalmem() - os.freemem()) / os.totalmem()) * 100 : 0;
  const load = os.loadavg()[0] || 0.2;
  const estCpu = Math.min(95, Number(((load / Math.max(1, os.cpus().length)) * 100).toFixed(1)));
  metricHistory.push({
    timestamp: new Date(Date.now() - (8 - i) * 3000).toLocaleTimeString('uz-UZ', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    }),
    cpuPercent: Math.max(1, estCpu),
    memoryPercent: Number(baseMem.toFixed(1)),
    networkRxKbps: Number((45 + estCpu * 3.1).toFixed(1)),
    networkTxKbps: Number((28 + estCpu * 1.9).toFixed(1)),
  });
}

setInterval(() => {
  recordMetricPoint();
}, 3000).unref();

function buildSystemSnapshot(): SystemSnapshot {
  const cpus = os.cpus();
  const totalMem = os.totalmem();
  const freeMem = os.freemem();
  const usedMem = Math.max(0, totalMem - freeMem);
  const memPercent = totalMem > 0 ? Number(((usedMem / totalMem) * 100).toFixed(1)) : 0;
  const disk = getDiskStats();
  const latest = metricHistory[metricHistory.length - 1] ?? recordMetricPoint();
  const load = os.loadavg();

  const interfaces: SystemSnapshot['interfaces'] = [];
  const rawIfaces = os.networkInterfaces();
  for (const [name, list] of Object.entries(rawIfaces)) {
    if (!list) continue;
    for (const entry of list) {
      if (entry.family === 'IPv4' || entry.family === 'IPv6') {
        interfaces.push({
          name,
          address: entry.address,
          family: String(entry.family),
          internal: entry.internal,
        });
      }
    }
  }

  return {
    hostname: os.hostname(),
    platform: os.platform(),
    arch: os.arch(),
    nodeVersion: process.version,
    uptimeSeconds: Math.floor(os.uptime()),
    cpuModel:
      cpus[0]?.model && cpus[0].model.toLowerCase() !== 'unknown'
        ? cpus[0].model
        : `Virtual CPU (${os.arch()})`,
    cpuCores: cpus.length,
    cpuPercent: latest.cpuPercent,
    loadAvg: [Number(load[0].toFixed(2)), Number(load[1].toFixed(2)), Number(load[2].toFixed(2))],
    memoryTotalBytes: totalMem,
    memoryUsedBytes: usedMem,
    memoryFreeBytes: freeMem,
    memoryPercent: memPercent,
    diskTotalBytes: disk.total,
    diskUsedBytes: disk.used,
    diskFreeBytes: disk.free,
    diskPercent: disk.percent,
    interfaces: interfaces.slice(0, 8),
    history: [...metricHistory],
    servicesCount: {
      active: state.services.filter((s) => s.enabled).length,
      total: state.services.length,
    },
    vpnPeersCount: state.vpnPeers.filter((p) => p.enabled).length,
    deployedSitesCount: state.sites.length,
    alertLevel: evaluateAlertLevel(latest.cpuPercent, memPercent, disk.percent),
  };
}

function extractBearer(req: Request): string {
  const header = req.headers.authorization || '';
  if (!header.startsWith('Bearer ')) return '';
  return header.slice(7).trim();
}

function isAdminRequest(req: Request): boolean {
  const token = extractBearer(req);
  if (!token) return false;
  return verifySessionToken(token, SESSION_SECRET) !== null;
}

function requireAdmin(req: Request, res: Response, next: NextFunction): void {
  if (!isAdminRequest(req)) {
    res.status(401).json({ error: 'Administrator avtorizatsiyasi talab qilinadi.' });
    return;
  }
  next();
}

function getAiActor(req: Request, requiredScope: 'write' | 'full' = 'write'): string {
  if (isAdminRequest(req)) return 'Administrator';
  const rawBearer = extractBearer(req);
  if (rawBearer.startsWith('nd_live_')) {
    const digest = hashToken(rawBearer);
    const matched = state.tokens.find((t) => !t.revoked && t.hash === digest);
    if (matched) {
      if (requiredScope === 'full' && matched.scope !== 'deploy:full') {
        return '';
      }
      matched.lastUsedAt = new Date().toISOString();
      return `AI Token (${matched.label})`;
    }
  }
  return '';
}

function getRelayActor(req: Request): string {
  return getAiActor(req, 'write');
}

function collectRelativeFiles(rootDir: string, currentDir = rootDir, out: Array<{ rel: string; bytes: number }> = []): Array<{ rel: string; bytes: number }> {
  if (!fs.existsSync(currentDir)) return out;
  for (const entry of fs.readdirSync(currentDir, { withFileTypes: true })) {
    const full = path.join(currentDir, entry.name);
    if (entry.isDirectory()) {
      collectRelativeFiles(rootDir, full, out);
    } else if (entry.isFile()) {
      const rel = path.relative(rootDir, full).replace(/\\/g, '/');
      out.push({ rel, bytes: fs.statSync(full).size });
    }
  }
  return out;
}

function getDirectoryTotalBytes(rootDir: string): number {
  return collectRelativeFiles(rootDir).reduce((sum, item) => sum + item.bytes, 0);
}

function enqueueRelayJob(job: Omit<StoredRelayJob, 'id' | 'status' | 'createdAt' | 'pulledAt' | 'syncedAt' | 'localUrl' | 'error'>): StoredRelayJob {
  if (!Array.isArray(state.relayJobs)) state.relayJobs = [];
  let inlineBytes = 0;
  for (const f of job.files) {
    inlineBytes += Buffer.byteLength(f.content || '', 'utf8');
  }
  const diskBacked = Boolean(job.diskBacked) || inlineBytes > 2 * 1024 * 1024;
  const created: StoredRelayJob = {
    ...job,
    files: diskBacked ? [] : job.files,
    filePaths: diskBacked ? (job.filePaths ?? job.files.map((f) => f.path)) : undefined,
    diskBacked,
    id: crypto.randomUUID(),
    status: 'pending',
    createdAt: new Date().toISOString(),
    pulledAt: null,
    syncedAt: null,
    localUrl: null,
    error: null,
  };
  state.relayJobs.unshift(created);
  state.relayJobs = state.relayJobs.slice(0, 20);
  persistState();
  return created;
}

function isPcAgentOnline(): boolean {
  const agent = state.relayAgent;
  if (!agent || !agent.lastSeenAt) return false;
  return Date.now() - new Date(agent.lastSeenAt).getTime() < 25000;
}

// ---- Render Cloud Failover Runner (activates automatically when PC is offline/turned off) ----
const cloudAppProcs = new Map<string, ChildProcess>();
const cloudAppLogs = new Map<string, string[]>();
const cloudFailoverCooldown = new Map<string, { failures: number; retryAt: number }>();

function pushCloudAppLog(slug: string, streamName: string, chunk: string): void {
  const app = (state.apps ?? []).find((a) => a.slug === slug);
  const list = cloudAppLogs.get(slug) ?? [...(app?.logs ?? [])];
  const text = String(chunk || '').replace(/\r/g, '');
  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    const stamp = new Date().toLocaleTimeString('uz-UZ', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
    list.push(`[${stamp} cloud:${streamName}] ${line.slice(0, 360)}`);
  }
  while (list.length > 120) list.shift();
  cloudAppLogs.set(slug, list);
  if (app) {
    app.logs = list.slice(-120);
  }
}

function allocateCloudPort(slug: string): number {
  const existing = (state.apps ?? []).find((a) => a.slug === slug);
  if (existing?.port && existing.port >= 4200 && existing.port <= 4999) {
    return existing.port;
  }
  const used = new Set((state.apps ?? []).map((a) => a.port).filter(Boolean));
  for (let p = 4200; p <= 4999; p += 1) {
    if (!used.has(p)) return p;
  }
  return 4200;
}

let cachedCloudPython: { cmd: string; prefix: string[] } | null | undefined;
function detectCloudPython(): { cmd: string; prefix: string[] } | null {
  if (cachedCloudPython !== undefined) return cachedCloudPython;
  const candidates =
    process.platform === 'win32'
      ? [
          { cmd: 'python', prefix: [] },
          { cmd: 'py', prefix: ['-3'] },
          { cmd: 'python3', prefix: [] },
        ]
      : [
          { cmd: 'python3', prefix: [] },
          { cmd: 'python', prefix: [] },
        ];
  for (const c of candidates) {
    try {
      const res = spawnSync(c.cmd, [...c.prefix, '--version'], {
        shell: false,
        timeout: 2500,
        windowsHide: true,
      });
      if (res.status === 0) {
        cachedCloudPython = c;
        return c;
      }
    } catch {
      // ignore missing binary
    }
  }
  cachedCloudPython = null;
  return null;
}

function runCloudCommandSafe(
  cmd: string,
  args: string[],
  cwd: string,
  slug: string,
  label: string,
): Promise<boolean> {
  return new Promise((resolve) => {
    pushCloudAppLog(slug, 'sys', `${label} boshlandi...`);
    let child: ChildProcess;
    try {
      child = spawn(cmd, args, {
        shell: false,
        cwd,
        windowsHide: true,
        env: { ...process.env, PYTHONUNBUFFERED: '1' },
      });
    } catch (e) {
      pushCloudAppLog(slug, 'err', String((e as Error)?.message || e));
      resolve(false);
      return;
    }
    child.stdout?.on('data', (d) => pushCloudAppLog(slug, 'out', d.toString('utf8')));
    child.stderr?.on('data', (d) => pushCloudAppLog(slug, 'err', d.toString('utf8')));
    child.on('error', (e) => {
      pushCloudAppLog(slug, 'err', String(e.message || e));
      resolve(false);
    });
    child.on('close', (code) => {
      pushCloudAppLog(slug, 'sys', `${label} tugadi (kod: ${code}).`);
      resolve(code === 0);
    });
  });
}

function stopCloudAppProcess(slug: string, markStopped = true): void {
  const existing = cloudAppProcs.get(slug);
  if (existing && !existing.killed) {
    try {
      existing.kill('SIGTERM');
    } catch {
      // ignore
    }
    cloudAppProcs.delete(slug);
  }
  const app = (state.apps ?? []).find((a) => a.slug === slug);
  if (app && markStopped) {
    app.status = 'stopped';
    if (app.activeHost === 'render-cloud') app.activeHost = null;
    app.updatedAt = new Date().toISOString();
    persistState();
  }
}

async function startCloudAppProcess(slug: string, installDeps = false): Promise<StoredManagedApp> {
  const rec = (state.apps ?? []).find((a) => a.slug === slug);
  if (!rec) throw new Error(`Ilova topilmadi: ${slug}`);
  const appDir = resolveSafeChildPath(APPS_DIR, slug);
  if (!appDir || !fs.existsSync(appDir)) throw new Error('Ilova katalogi topilmadi.');
  const entryTarget = resolveSafeChildPath(appDir, rec.entry);
  if (!entryTarget || !fs.existsSync(entryTarget)) throw new Error(`Entry fayli topilmadi: ${rec.entry}`);

  stopCloudAppProcess(slug, false);
  const isPython = rec.runtime.startsWith('python');
  const isWeb = rec.runtime.endsWith('web');
  if (isWeb) {
    rec.port = allocateCloudPort(slug);
    rec.url = `/apps/${slug}/`;
  } else {
    rec.port = null;
    rec.url = null;
  }

  let execCmd = process.execPath;
  let execArgs = [rec.entry];
  if (isPython) {
    const py = detectCloudPython();
    if (!py) {
      rec.status = 'error';
      rec.activeHost = 'render-cloud';
      rec.lastError = 'Render serverda Python 3 topilmadi.';
      pushCloudAppLog(slug, 'err', rec.lastError);
      persistState();
      return rec;
    }
    execCmd = py.cmd;
    execArgs = [...py.prefix, rec.entry];
    if (installDeps) {
      const reqPath = path.join(appDir, 'requirements.txt');
      if (fs.existsSync(reqPath)) {
        const lines = fs
          .readFileSync(reqPath, 'utf8')
          .split(/\r?\n/)
          .map((l) => l.trim())
          .filter((l) => l && !l.startsWith('#'));
        if (lines.length > 0) {
          await runCloudCommandSafe(
            py.cmd,
            [...py.prefix, '-m', 'pip', 'install', '--no-cache-dir', '-r', 'requirements.txt'],
            appDir,
            slug,
            'pip install',
          );
        }
      }
    }
  } else if (installDeps) {
    const pkgPath = path.join(appDir, 'package.json');
    if (fs.existsSync(pkgPath) && !fs.existsSync(path.join(appDir, 'node_modules'))) {
      try {
        const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8')) as { dependencies?: Record<string, string> };
        if (pkg.dependencies && Object.keys(pkg.dependencies).length > 0) {
          const npmCmd = process.platform === 'win32' ? 'npm.cmd' : 'npm';
          await runCloudCommandSafe(
            npmCmd,
            ['install', '--omit=dev', '--no-audit', '--no-fund'],
            appDir,
            slug,
            'npm install',
          );
        }
      } catch {
        // ignore invalid package.json
      }
    }
  }

  const safeEnv: NodeJS.ProcessEnv = { ...process.env, PYTHONUNBUFFERED: '1' };
  for (const [k, v] of Object.entries(rec.env || {})) {
    if (validateEnvKey(k) && !BLOCKED_ENV_KEYS.has(k)) {
      safeEnv[k] = String(v);
    }
  }
  if (isWeb && rec.port) {
    safeEnv.PORT = String(rec.port);
    safeEnv.HOST = '127.0.0.1';
  }

  const startedAt = Date.now();
  let child: ChildProcess;
  try {
    child = spawn(execCmd, execArgs, {
      shell: false,
      cwd: appDir,
      env: safeEnv,
      windowsHide: true,
    });
  } catch (e) {
    rec.status = 'error';
    rec.activeHost = 'render-cloud';
    rec.lastError = String((e as Error)?.message || e).slice(0, 220);
    pushCloudAppLog(slug, 'err', rec.lastError);
    persistState();
    return rec;
  }

  cloudAppProcs.set(slug, child);
  rec.status = 'running';
  rec.activeHost = 'render-cloud';
  rec.lastError = null;
  rec.updatedAt = new Date().toISOString();
  pushCloudAppLog(
    slug,
    'sys',
    `Render zaxira serverida ishga tushdi (${rec.runtime}${rec.port ? `, port ${rec.port}` : ''})`,
  );
  persistState();

  child.stdout?.on('data', (d) => pushCloudAppLog(slug, 'out', d.toString('utf8')));
  child.stderr?.on('data', (d) => pushCloudAppLog(slug, 'err', d.toString('utf8')));
  child.on('error', (err) => {
    if (cloudAppProcs.get(slug) === child) cloudAppProcs.delete(slug);
    rec.status = 'error';
    rec.lastError = String(err.message || err).slice(0, 220);
    pushCloudAppLog(slug, 'err', rec.lastError);
    persistState();
  });
  child.on('exit', (code) => {
    if (cloudAppProcs.get(slug) === child) {
      cloudAppProcs.delete(slug);
      const ranMs = Date.now() - startedAt;
      if (code !== 0) {
        const prevFail = cloudFailoverCooldown.get(slug) ?? { failures: 0, retryAt: 0 };
        const failures = ranMs < 10000 ? prevFail.failures + 1 : 1;
        const backoffMs = Math.min(300000, failures * 15000);
        cloudFailoverCooldown.set(slug, { failures, retryAt: Date.now() + backoffMs });
        rec.status = 'error';
        rec.lastError = `Render zaxira jarayoni xato bilan to‘xtadi (kod: ${code})`;
      } else {
        rec.status = 'stopped';
        if (rec.activeHost === 'render-cloud') rec.activeHost = null;
      }
      pushCloudAppLog(slug, 'sys', `To‘xtadi (kod: ${code})`);
      rec.updatedAt = new Date().toISOString();
      persistState();
    }
  });
  return rec;
}

let failoverCheckBusy = false;
async function reconcileCloudFailover(): Promise<void> {
  if (failoverCheckBusy) return;
  failoverCheckBusy = true;
  try {
    const pcOnline = isPcAgentOnline();
    const list = state.apps ?? [];
    const now = Date.now();

    if (!pcOnline) {
      for (const app of list) {
        if (app.activeHost === 'pc-agent') {
          app.activeHost = null;
        }
        if (app.failoverEnabled === false || !app.autoStart || app.manuallyStopped) {
          continue;
        }
        if (cloudAppProcs.has(app.slug)) {
          continue;
        }
        const cool = cloudFailoverCooldown.get(app.slug);
        if (cool && (cool.failures >= 3 || now < cool.retryAt)) {
          continue;
        }
        const appDir = resolveSafeChildPath(APPS_DIR, app.slug);
        if (!appDir || !fs.existsSync(path.join(appDir, app.entry))) {
          continue;
        }
        await startCloudAppProcess(app.slug, true);
        addAudit('Failover', 'PC oflayn — ilova Render zaxira serveriga o‘tkazildi', app.slug);
      }
    } else {
      // PC is online: stop cloud fallback copies so PC agent owns execution without duplicate bot polling
      for (const [slug] of cloudAppProcs.entries()) {
        stopCloudAppProcess(slug, false);
        const app = list.find((a) => a.slug === slug);
        if (app) {
          app.activeHost = 'pc-agent';
          app.updatedAt = new Date().toISOString();
        }
        addAudit('Failover', 'PC qayta ulandi — boshqaruv PC agentga qaytarildi', slug);
      }
    }
  } finally {
    failoverCheckBusy = false;
  }
}

setInterval(() => {
  reconcileCloudFailover().catch(() => undefined);
}, 5000).unref();
setTimeout(() => {
  reconcileCloudFailover().catch(() => undefined);
}, 3000).unref();

function cleanupCloudFailoverProcs(): void {
  for (const [slug, child] of cloudAppProcs.entries()) {
    try {
      child.kill('SIGTERM');
    } catch {
      // ignore
    }
    cloudAppProcs.delete(slug);
  }
}
process.on('SIGTERM', () => {
  cleanupCloudFailoverProcs();
  process.exit(0);
});
process.on('SIGINT', () => {
  cleanupCloudFailoverProcs();
  process.exit(0);
});
process.on('exit', cleanupCloudFailoverProcs);

function allocateNextVpnIp(): string {
  const used = new Set(state.vpnPeers.map((p) => p.assignedIp));
  for (let host = 2; host < 254; host += 1) {
    const candidate = `10.8.0.${host}`;
    if (!used.has(candidate)) return candidate;
  }
  return `10.8.0.${Math.floor(Math.random() * 200) + 50}`;
}

async function start() {
  const app = express();
  app.set('trust proxy', 1);
  app.use('/api/upload/chunk', express.raw({ type: 'application/octet-stream', limit: '32mb' }));
  app.use(express.json({ limit: '256mb' }));

  // Basic security headers for main app responses
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    next();
  });

  // Bearer-only CORS for AI Deploy & App APIs so external AI web sandboxes can call them (no cookies/credentials)
  app.use((req, res, next) => {
    const p = req.path;
    const isAiApi =
      p === '/api/deploy' ||
      p === '/api/deploy/sites' ||
      p.startsWith('/api/deploy/sites/') ||
      p === '/api/apps' ||
      p.startsWith('/api/apps/') ||
      p === '/api/upload/chunk' ||
      p === '/api/ai/manifest' ||
      p === '/llms.txt';
    if (isAiApi) {
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, DELETE, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type');
      res.setHeader('Access-Control-Max-Age', '600');
      if (req.method === 'OPTIONS') {
        res.status(204).end();
        return;
      }
    }
    next();
  });

  // Public AI discovery endpoints (zero secrets exposed)
  app.get('/llms.txt', (req, res) => {
    const origin = `${req.protocol}://${req.get('host')}`;
    res.type('text/plain; charset=utf-8').send(buildLlmsTxt(origin));
  });

  app.get('/api/ai/manifest', (req, res) => {
    const origin = `${req.protocol}://${req.get('host')}`;
    res.json({
      name: 'NodeDesk AI Deploy API',
      baseUrl: origin,
      auth: { type: 'Bearer', header: 'Authorization: Bearer <nd_live_token>' },
      scopes: {
        'deploy:write': 'Deploy static sites and backend apps/bots, read status & logs, start/stop/restart',
        'deploy:full': 'All deploy:write actions plus deleting sites and apps/bots',
      },
      endpoints: [
        { method: 'GET', path: '/api/ai/manifest', auth: 'none', purpose: 'Machine-readable API schema' },
        { method: 'GET', path: '/api/deploy/sites', auth: 'Bearer', purpose: 'List deployed static sites' },
        { method: 'POST', path: '/api/deploy', auth: 'Bearer', purpose: 'Deploy static site (index.html required, max 200 files / 3 GB total, JSON <= 256 MB)' },
        { method: 'POST', path: '/api/upload/chunk', auth: 'Bearer', purpose: 'Stream binary chunks (application/octet-stream, max 32 MB/chunk) up to 3 GB total' },
        { method: 'DELETE', path: '/api/deploy/sites/:slug', auth: 'Bearer (deploy:full)', purpose: 'Delete a deployed static site' },
        { method: 'GET', path: '/api/apps', auth: 'Bearer', purpose: 'List backend apps and bots (env values masked)' },
        { method: 'GET', path: '/api/apps/:slug', auth: 'Bearer', purpose: 'Inspect single app/bot status and logs' },
        { method: 'POST', path: '/api/apps', auth: 'Bearer', purpose: 'Deploy node-web, node-bot, python-web, or python-bot (max 200 files / 3 GB total)' },
        { method: 'POST', path: '/api/apps/:slug/control', auth: 'Bearer', purpose: 'Send start, stop, or restart action' },
        { method: 'PATCH', path: '/api/apps/:slug/failover', auth: 'Bearer', purpose: 'Enable or disable automatic Render cloud failover when PC is offline' },
        { method: 'DELETE', path: '/api/apps/:slug', auth: 'Bearer (deploy:full)', purpose: 'Delete an app or bot' },
      ],
      runtimes: ['node-web', 'node-bot', 'python-web', 'python-bot'],
      maxStaticFiles: 200,
      maxAppFiles: 200,
      maxPayloadBytes: MAX_DEPLOY_BYTES,
      maxJsonBodyBytes: 256 * 1024 * 1024,
    });
  });

  // ---- Auth routes ----
  app.get('/api/auth/status', (req, res) => {
    res.json({
      claimed: authStore.claimed,
      envConfigured: isEnvConfigured(),
      authenticated: isAdminRequest(req),
      serverName: state.serverName,
    });
  });

  app.post('/api/auth/claim', (req, res) => {
    if (isEnvConfigured() || authStore.claimed) {
      res.status(409).json({ error: 'Administrator paroli allaqachon o‘rnatilgan.' });
      return;
    }
    const password = String(req.body?.password || '');
    if (password.length < 8) {
      res.status(400).json({ error: 'Parol kamida 8 ta belgidan iborat bo‘lishi kerak.' });
      return;
    }
    authStore = {
      claimed: true,
      passwordRecord: hashPassword(password),
      claimedAt: new Date().toISOString(),
    };
    writeJson(AUTH_FILE, authStore);

    const token = signSessionToken(
      { role: 'admin', iat: Date.now(), exp: Date.now() + 12 * 60 * 60 * 1000 },
      SESSION_SECRET,
    );
    addAudit('Administrator', 'Birinchi admin paroli o‘rnatildi', state.serverName, 'ok');
    res.status(201).json({ token, serverName: state.serverName });
  });

  app.post('/api/auth/login', (req, res) => {
    const password = String(req.body?.password || '');
    if (!isEnvConfigured() && !authStore.claimed) {
      res.status(400).json({ error: 'Avval birinchi admin parolini o‘rnating.' });
      return;
    }
    if (!verifyAdminPassword(password)) {
      addAudit('Noma’lum', 'Muvaffaqiyatsiz kirish urinishi', 'Admin panel', 'blocked');
      res.status(401).json({ error: 'Parol noto‘g‘ri.' });
      return;
    }
    const token = signSessionToken(
      { role: 'admin', iat: Date.now(), exp: Date.now() + 12 * 60 * 60 * 1000 },
      SESSION_SECRET,
    );
    addAudit('Administrator', 'Boshqaruv paneliga kirdi', state.serverName, 'ok');
    res.json({ token, serverName: state.serverName });
  });

  // ---- Monitoring ----
  app.get('/api/system/metrics', requireAdmin, (_req, res) => {
    const base = buildSystemSnapshot();
    const agent = state.relayAgent;
    const isAgentOnline = Boolean(
      agent && Date.now() - new Date(agent.lastSeenAt).getTime() < 25000,
    );
    if (isAgentOnline && agent) {
      const memTotal = agent.memoryTotalBytes ?? base.memoryTotalBytes;
      const memUsed = agent.memoryUsedBytes ?? base.memoryUsedBytes;
      const memFree = agent.memoryFreeBytes ?? Math.max(0, memTotal - memUsed);
      const diskTotal = agent.diskTotalBytes ?? base.diskTotalBytes;
      const diskUsed = agent.diskUsedBytes ?? base.diskUsedBytes;
      const diskFree = agent.diskFreeBytes ?? Math.max(0, diskTotal - diskUsed);
      const telemetrySource =
        agent.deviceKind === 'android-phone' ? 'phone-agent' : 'pc-agent';
      res.json({
        ...base,
        hostname: agent.hostname || base.hostname,
        platform: agent.platform || base.platform,
        arch: agent.arch || base.arch,
        nodeVersion: agent.nodeVersion || base.nodeVersion,
        uptimeSeconds: agent.uptimeSeconds ?? base.uptimeSeconds,
        cpuModel: agent.cpuModel || base.cpuModel,
        cpuCores: agent.cpuCores ?? base.cpuCores,
        cpuPercent: agent.cpuPercent,
        memoryTotalBytes: memTotal,
        memoryUsedBytes: memUsed,
        memoryFreeBytes: memFree,
        memoryPercent: agent.memoryPercent,
        diskTotalBytes: diskTotal,
        diskUsedBytes: diskUsed,
        diskFreeBytes: diskFree,
        diskPercent: agent.diskPercent,
        interfaces:
          Array.isArray(agent.interfaces) && agent.interfaces.length > 0
            ? agent.interfaces
            : base.interfaces,
        history: relayHistory.length > 0 ? [...relayHistory] : base.history,
        alertLevel: evaluateAlertLevel(agent.cpuPercent, agent.memoryPercent, agent.diskPercent),
        telemetrySource,
        deviceKind: agent.deviceKind,
        batteryPercent: agent.batteryPercent,
        isCharging: agent.isCharging,
      });
      return;
    }
    res.json({ ...base, telemetrySource: 'local-host' });
  });

  // ---- VPN & Firewall ----
  app.get('/api/vpn', requireAdmin, (_req, res) => {
    res.json({
      server: state.vpnServer,
      peers: state.vpnPeers,
      firewallRules: state.firewallRules,
    });
  });

  app.patch('/api/vpn/server', requireAdmin, (req, res) => {
    const endpoint = String(req.body?.endpoint || '').trim();
    const listenPort = Number(req.body?.listenPort);
    const dns = String(req.body?.dns || '').trim();
    if (!endpoint || endpoint.length > 120 || !/^[a-zA-Z0-9.-]+$/.test(endpoint)) {
      res.status(400).json({ error: 'Endpoint faqat domen yoki IP manzildan iborat bo‘lsin.' });
      return;
    }
    if (!Number.isInteger(listenPort) || listenPort < 1024 || listenPort > 65535) {
      res.status(400).json({ error: 'Port 1024 va 65535 oralig‘ida bo‘lishi kerak.' });
      return;
    }
    state.vpnServer = {
      ...state.vpnServer,
      endpoint,
      listenPort,
      dns: dns || '1.1.1.1',
    };
    persistState();
    addAudit('Administrator', 'WireGuard server sozlamalari yangilandi', `${endpoint}:${listenPort}`);
    res.json({ server: state.vpnServer });
  });

  app.post('/api/vpn/peers', requireAdmin, (req, res) => {
    const name = String(req.body?.name || '').trim();
    const deviceType = String(req.body?.deviceType || 'Kompyuter').trim().slice(0, 40);
    const routeAll = Boolean(req.body?.routeAll);
    if (!name || name.length > 60) {
      res.status(400).json({ error: 'Qurilma nomini kiriting (maksimal 60 belgi).' });
      return;
    }
    const keys = generateWireGuardKeyPair();
    const peer: VpnPeer = {
      id: crypto.randomUUID(),
      name,
      deviceType: deviceType || 'Kompyuter',
      assignedIp: allocateNextVpnIp(),
      publicKey: keys.publicKey,
      presharedKey: keys.presharedKey,
      allowedIps: routeAll ? '0.0.0.0/0, ::/0' : '10.8.0.0/24',
      enabled: true,
      createdAt: new Date().toISOString(),
    };
    state.vpnPeers.push(peer);
    persistState();
    addAudit('Administrator', 'Yangi VPN mijoz qo‘shildi', `${peer.name} (${peer.assignedIp})`);
    // Return clientPrivateKey only once so user can put it into WireGuard app
    res.status(201).json({ peer, oneTimePrivateKey: keys.privateKey });
  });

  app.patch('/api/vpn/peers/:id/toggle', requireAdmin, (req, res) => {
    const peer = state.vpnPeers.find((p) => p.id === req.params.id);
    if (!peer) {
      res.status(404).json({ error: 'VPN mijoz topilmadi.' });
      return;
    }
    peer.enabled = !peer.enabled;
    persistState();
    addAudit('Administrator', peer.enabled ? 'VPN mijoz yoqildi' : 'VPN mijoz to‘xtatildi', peer.name);
    res.json({ peer });
  });

  app.delete('/api/vpn/peers/:id', requireAdmin, (req, res) => {
    const idx = state.vpnPeers.findIndex((p) => p.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ error: 'VPN mijoz topilmadi.' });
      return;
    }
    const [removed] = state.vpnPeers.splice(idx, 1);
    persistState();
    addAudit('Administrator', 'VPN mijoz o‘chirildi', removed.name);
    res.json({ ok: true });
  });

  app.post('/api/firewall', requireAdmin, (req, res) => {
    const name = String(req.body?.name || '').trim();
    const port = Number(req.body?.port);
    const protocol = req.body?.protocol === 'UDP' || req.body?.protocol === 'TCP/UDP' ? req.body.protocol : 'TCP';
    const source = String(req.body?.source || '10.8.0.0/24').trim().slice(0, 48);
    const action = req.body?.action === 'DENY' ? 'DENY' : 'ALLOW';
    if (!name || !Number.isInteger(port) || port < 1 || port > 65535) {
      res.status(400).json({ error: 'Qoida nomi va to‘g‘ri port (1–65535) kiriting.' });
      return;
    }
    const rule: FirewallRule = {
      id: crypto.randomUUID(),
      name: name.slice(0, 60),
      port,
      protocol,
      source: source || '0.0.0.0/0',
      action,
      enabled: true,
    };
    state.firewallRules.push(rule);
    persistState();
    addAudit('Administrator', 'Xavfsizlik devori qoidasi qo‘shildi', `${port}/${protocol} ${action}`);
    res.status(201).json({ rule });
  });

  app.patch('/api/firewall/:id/toggle', requireAdmin, (req, res) => {
    const rule = state.firewallRules.find((r) => r.id === req.params.id);
    if (!rule) {
      res.status(404).json({ error: 'Qoida topilmadi.' });
      return;
    }
    rule.enabled = !rule.enabled;
    persistState();
    addAudit('Administrator', rule.enabled ? 'Firewall qoidasi yoqildi' : 'Firewall qoidasi o‘chirildi', rule.name);
    res.json({ rule });
  });

  // ---- Real Encryption / Decryption ----
  app.post('/api/crypto/encrypt', requireAdmin, (req, res) => {
    const plaintext = String(req.body?.plaintext || '');
    const passphrase = String(req.body?.passphrase || '');
    if (!plaintext) {
      res.status(400).json({ error: 'Shifrlanadigan matnni kiriting.' });
      return;
    }
    if (passphrase.length < 6) {
      res.status(400).json({ error: 'Maxfiy kalit kamida 6 ta belgidan iborat bo‘lsin.' });
      return;
    }
    if (plaintext.length > 50000) {
      res.status(400).json({ error: 'Matn hajmi juda katta (maksimal 50 000 belgi).' });
      return;
    }
    const payload = encryptAes256Gcm(plaintext, passphrase);
    addAudit('Administrator', 'AES-256-GCM shifrlash bajarildi', `${plaintext.length} belgi`);
    res.json(payload);
  });

  app.post('/api/crypto/decrypt', requireAdmin, (req, res) => {
    const { salt, iv, authTag, ciphertext, passphrase } = req.body || {};
    if (!salt || !iv || !authTag || !ciphertext || !passphrase) {
      res.status(400).json({ error: 'Barcha shifrlangan maydonlar va kalit so‘zni kiriting.' });
      return;
    }
    try {
      const result = decryptAes256Gcm({ salt, iv, authTag, ciphertext }, String(passphrase));
      addAudit('Administrator', 'AES-256-GCM deshifrlash muvaffaqiyatli', `${result.plaintext.length} belgi`);
      res.json(result);
    } catch {
      addAudit('Administrator', 'Deshifrlash rad etildi (kalit yoki tag noto‘g‘ri)', 'AES-256-GCM', 'error');
      res.status(400).json({ error: 'Kalit so‘z noto‘g‘ri yoki shifrlangan ma’lumot buzilgan.' });
    }
  });

  app.post('/api/crypto/keypair', requireAdmin, (_req, res) => {
    const keys = generateWireGuardKeyPair();
    addAudit('Administrator', 'Yangi X25519 kalit juftligi yaratildi', 'Curve25519');
    res.json(keys);
  });

  // ---- AI Deploy Tokens & Real Static Site Deployment ----
  app.get('/api/deploy/overview', requireAdmin, (_req, res) => {
    const publicTokens: DeployTokenMeta[] = state.tokens.map(({ hash: _h, ...meta }) => meta);
    res.json({
      tokens: publicTokens,
      sites: state.sites,
      primarySiteSlug: state.primarySiteSlug ?? null,
    });
  });

  app.post('/api/deploy/primary', requireAdmin, (req, res) => {
    const rawSlug = req.body?.slug;
    if (!rawSlug) {
      state.primarySiteSlug = null;
      persistState();
      addAudit('Administrator', 'Asosiy sahifa (/) Monitor ga qaytarildi', '/');
      res.json({ ok: true, primarySiteSlug: null });
      return;
    }
    const slug = String(rawSlug).trim().toLowerCase();
    if (!validateSlug(slug) || slug === 'nodedesk-monitor') {
      res.status(400).json({ error: 'Noto‘g‘ri sayt manzili (slug).' });
      return;
    }
    const exists = state.sites.find((s) => s.slug === slug);
    if (!exists) {
      res.status(404).json({ error: 'Sayt topilmadi.' });
      return;
    }
    state.primarySiteSlug = slug;
    persistState();
    addAudit('Administrator', 'Asosiy sahifa (/) yangilandi', `/sites/${slug}/`);
    res.json({ ok: true, primarySiteSlug: slug });
  });

  app.post('/api/deploy/tokens', requireAdmin, (req, res) => {
    const label = String(req.body?.label || '').trim();
    const scope = req.body?.scope === 'deploy:full' ? 'deploy:full' : 'deploy:write';
    if (!label || label.length > 60) {
      res.status(400).json({ error: 'Token nomini kiriting (masalan: AI Agent).' });
      return;
    }
    const rawToken = generateDeployToken();
    const stored: StoredToken = {
      id: crypto.randomUUID(),
      label,
      prefix: `${rawToken.slice(0, 14)}...`,
      scope,
      hash: hashToken(rawToken),
      createdAt: new Date().toISOString(),
      lastUsedAt: null,
      revoked: false,
    };
    state.tokens.unshift(stored);
    persistState();
    addAudit('Administrator', 'Yangi AI Deploy tokeni yaratildi', label);
    const { hash: _h, ...meta } = stored;
    res.status(201).json({ tokenMeta: meta, plainToken: rawToken });
  });

  app.delete('/api/deploy/tokens/:id', requireAdmin, (req, res) => {
    const token = state.tokens.find((t) => t.id === req.params.id);
    if (!token) {
      res.status(404).json({ error: 'Token topilmadi.' });
      return;
    }
    token.revoked = true;
    persistState();
    addAudit('Administrator', 'AI Deploy tokeni bekor qilindi', token.label);
    res.json({ ok: true });
  });

  // Public VPS-style Deploy endpoint: authenticated by Admin Bearer token OR scoped AI Deploy token
  app.post('/api/deploy', (req, res) => {
    const rawBearer = extractBearer(req);
    let actor = '';
    if (isAdminRequest(req)) {
      actor = 'Administrator';
    } else if (rawBearer.startsWith('nd_live_')) {
      const digest = hashToken(rawBearer);
      const matched = state.tokens.find((t) => !t.revoked && t.hash === digest);
      if (matched) {
        matched.lastUsedAt = new Date().toISOString();
        actor = `AI Token (${matched.label})`;
      }
    }
    if (!actor) {
      res.status(401).json({ error: 'Yaroqli Bearer token talab qilinadi (Admin yoki nd_live_ AI tokeni).' });
      return;
    }

    const slug = String(req.body?.slug || '').trim().toLowerCase();
    const title = String(req.body?.title || slug).trim().slice(0, 80);
    const description = String(req.body?.description || '').trim().slice(0, 200);
    const files = req.body?.files;

    if (!validateSlug(slug)) {
      res.status(400).json({ error: 'slug faqat kichik lotin harflar, raqam va chiziqchadan iborat bo‘lsin (2–48 belgi).' });
      return;
    }
    if (!Array.isArray(files) || files.length === 0 || files.length > 200) {
      res.status(400).json({ error: '1 tadan 200 tagacha fayl yuborilishi kerak.' });
      return;
    }

    const siteDir = resolveSafeChildPath(SITES_DIR, slug);
    if (!siteDir) {
      res.status(400).json({ error: 'Noto‘g‘ri sayt manzili.' });
      return;
    }

    // Validate all files BEFORE writing anything to disk
    const sanitizedFiles: Array<{ relPath: string; content: string; bytes: number }> = [];
    let totalBytes = 0;
    for (const item of files) {
      const relPath = String(item?.path || '').trim();
      const content = String(item?.content ?? '');
      if (!validateRelativeAssetPath(relPath)) {
        res.status(400).json({ error: `Ruxsat etilmagan fayl nomi yoki turi: ${relPath}` });
        return;
      }
      const bytes = Buffer.byteLength(content, 'utf8');
      totalBytes += bytes;
      if (totalBytes > MAX_DEPLOY_BYTES) {
        res.status(413).json({ error: 'Sayt umumiy hajmi 3 GB (3072 MB) dan oshmasligi kerak.' });
        return;
      }
      sanitizedFiles.push({ relPath, content, bytes });
    }

    if (!sanitizedFiles.some((f) => f.relPath.toLowerCase() === 'index.html')) {
      res.status(400).json({ error: 'Deploy qilish uchun index.html fayli bo‘lishi shart.' });
      return;
    }

    fs.rmSync(siteDir, { recursive: true, force: true });
    fs.mkdirSync(siteDir, { recursive: true });

    for (const file of sanitizedFiles) {
      const target = resolveSafeChildPath(siteDir, file.relPath);
      if (!target) {
        res.status(400).json({ error: 'Xavfsiz bo‘lmagan fayl yo‘li.' });
        return;
      }
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, file.content, 'utf8');
    }

    const deployed: DeployedSite = {
      id: crypto.randomUUID(),
      slug,
      title: title || slug,
      description,
      url: `/sites/${slug}/`,
      filesCount: sanitizedFiles.length,
      totalBytes,
      deployedBy: actor,
      deployedAt: new Date().toISOString(),
      files: sanitizedFiles.map((f) => f.relPath),
    };

    const existingIdx = state.sites.findIndex((s) => s.slug === slug);
    if (existingIdx >= 0) {
      state.sites[existingIdx] = deployed;
    } else {
      state.sites.unshift(deployed);
    }

    // Queue site for automatic outbound pull by connected Windows PC agent (no router ports needed)
    const relayJob = enqueueRelayJob({
      type: 'deploy',
      slug,
      title: title || slug,
      description,
      filesCount: sanitizedFiles.length,
      files: sanitizedFiles.map((f) => ({ path: f.relPath, content: f.content })),
    });

    addAudit(actor, 'Sayt muvaffaqiyatli deploy qilindi', `/sites/${slug}/`);

    const hostUrl = `${req.protocol}://${req.get('host')}${deployed.url}`;
    res.status(201).json({
      ok: true,
      site: deployed,
      url: hostUrl,
      relayJobId: relayJob.id,
    });
  });

  app.get('/api/deploy/sites', (req, res) => {
    const actor = getAiActor(req, 'write');
    if (!actor) {
      res.status(401).json({ error: 'Yaroqli Bearer token talab qilinadi (Admin yoki nd_live_ AI tokeni).' });
      return;
    }
    res.json({ sites: state.sites, primarySiteSlug: state.primarySiteSlug ?? null });
  });

  app.delete('/api/deploy/sites/:slug', (req, res) => {
    const actor = getAiActor(req, 'full');
    if (!actor) {
      res.status(403).json({ error: 'O‘chirish uchun Admin yoki deploy:full huquqli nd_live_ tokeni kerak.' });
      return;
    }
    const slug = String(req.params.slug || '');
    if (!validateSlug(slug)) {
      res.status(400).json({ error: 'Noto‘g‘ri slug.' });
      return;
    }
    if (slug === 'nodedesk-monitor') {
      res.status(400).json({ error: 'Asosiy monitoring saytini o‘chirib bo‘lmaydi.' });
      return;
    }
    const idx = state.sites.findIndex((s) => s.slug === slug);
    if (idx === -1) {
      res.status(404).json({ error: 'Sayt topilmadi.' });
      return;
    }
    const siteDir = resolveSafeChildPath(SITES_DIR, slug);
    if (siteDir) {
      fs.rmSync(siteDir, { recursive: true, force: true });
    }
    state.sites.splice(idx, 1);
    if (state.primarySiteSlug === slug) {
      state.primarySiteSlug = null;
    }
    enqueueRelayJob({
      type: 'delete',
      slug,
      title: slug,
      description: '',
      filesCount: 0,
      files: [],
    });
    persistState();
    addAudit(actor, 'Deploy qilingan sayt o‘chirildi', slug);
    res.json({ ok: true });
  });

  // ---- Backend Web Apps & Node.js / Python Bots (PC Primary + Automatic Render Failover) ----
  app.get('/api/apps', (req, res) => {
    const actor = getAiActor(req, 'write');
    if (!actor) {
      res.status(401).json({ error: 'Yaroqli Bearer token talab qilinadi (Admin yoki nd_live_ AI tokeni).' });
      return;
    }
    const list = (state.apps ?? []).map(toPublicApp);
    const pcOnline = isPcAgentOnline();
    const agentDeviceKind = pcOnline ? state.relayAgent?.deviceKind || 'windows-pc' : null;
    const failoverActiveCount = list.filter((a) => a.activeHost === 'render-cloud' && a.status === 'running').length;
    res.json({ apps: list, pcOnline, agentDeviceKind, failoverActiveCount });
  });

  app.get('/api/apps/:slug', (req, res) => {
    const actor = getAiActor(req, 'write');
    if (!actor) {
      res.status(401).json({ error: 'Yaroqli Bearer token talab qilinadi (Admin yoki nd_live_ AI tokeni).' });
      return;
    }
    const slug = String(req.params.slug || '').trim().toLowerCase();
    const found = (state.apps ?? []).find((a) => a.slug === slug);
    if (!found) {
      res.status(404).json({ error: 'Ilova yoki bot topilmadi.' });
      return;
    }
    res.json({ app: toPublicApp(found), pcOnline: isPcAgentOnline() });
  });

  app.post('/api/apps', async (req, res) => {
    const actor = getRelayActor(req);
    if (!actor) {
      res.status(401).json({ error: 'Yaroqli Bearer token talab qilinadi (Admin yoki nd_live_ AI tokeni).' });
      return;
    }

    const slug = String(req.body?.slug || '').trim().toLowerCase();
    const title = String(req.body?.title || slug).trim().slice(0, 80);
    const description = String(req.body?.description || '').trim().slice(0, 200);
    const runtimeRaw = String(req.body?.runtime || '').trim();
    const entry = String(req.body?.entry || '').trim().replace(/\\/g, '/');
    const autoStart = req.body?.autoStart !== false;
    const failoverEnabled = req.body?.failoverEnabled !== false;
    const keepExistingEnv = req.body?.keepExistingEnv === true;
    const files = req.body?.files;

    if (!validateSlug(slug) || slug === 'nodedesk-monitor') {
      res.status(400).json({ error: 'slug faqat kichik lotin harflar, raqam va chiziqchadan iborat bo‘lsin (2–48 belgi).' });
      return;
    }
    if (!validateAppRuntime(runtimeRaw)) {
      res.status(400).json({ error: 'runtime faqat node-web, node-bot, python-web yoki python-bot bo‘lishi kerak.' });
      return;
    }
    if (!validateRelativeAppPath(entry)) {
      res.status(400).json({ error: 'entry fayl yo‘li noto‘g‘ri.' });
      return;
    }
    if (!Array.isArray(files) || files.length === 0 || files.length > 200) {
      res.status(400).json({ error: '1 tadan 200 tagacha fayl yuborilishi kerak.' });
      return;
    }

    const appDir = resolveSafeChildPath(APPS_DIR, slug);
    if (!appDir) {
      res.status(400).json({ error: 'Noto‘g‘ri ilova katalogi.' });
      return;
    }

    const sanitizedFiles: Array<{ relPath: string; content: string; bytes: number }> = [];
    let totalBytes = 0;
    for (const item of files) {
      const relPath = String(item?.path || '').trim().replace(/\\/g, '/');
      const content = String(item?.content ?? '');
      if (!validateRelativeAppPath(relPath)) {
        res.status(400).json({ error: `Ruxsat etilmagan fayl nomi yoki turi: ${relPath}` });
        return;
      }
      const bytes = Buffer.byteLength(content, 'utf8');
      totalBytes += bytes;
      if (totalBytes > MAX_DEPLOY_BYTES) {
        res.status(413).json({ error: 'Ilova umumiy hajmi 3 GB (3072 MB) dan oshmasligi kerak.' });
        return;
      }
      sanitizedFiles.push({ relPath, content, bytes });
    }

    if (!sanitizedFiles.some((f) => f.relPath === entry || f.relPath.toLowerCase() === entry.toLowerCase())) {
      res.status(400).json({ error: `entry fayli (${entry}) files ro‘yxatida bo‘lishi shart.` });
      return;
    }

    const existing = (state.apps ?? []).find((a) => a.slug === slug);
    const nextEnv: Record<string, string> = keepExistingEnv && existing ? { ...existing.env } : {};
    const rawEnv = req.body?.env;
    if (rawEnv && typeof rawEnv === 'object' && !Array.isArray(rawEnv)) {
      const entries = Object.entries(rawEnv as Record<string, unknown>);
      if (entries.length > 30) {
        res.status(400).json({ error: 'Maksimal 30 ta muhit o‘zgaruvchisi (env) ruxsat etiladi.' });
        return;
      }
      for (const [k, v] of entries) {
        const key = String(k).trim();
        if (!validateEnvKey(key)) {
          res.status(400).json({ error: `Noto‘g‘ri env kalit nomi: ${key}` });
          return;
        }
        if (BLOCKED_ENV_KEYS.has(key)) {
          res.status(400).json({ error: `Xavfsizlik sababli bu env kalitga ruxsat yo‘q: ${key}` });
          return;
        }
        const val = String(v ?? '');
        if (val.length > 2000) {
          res.status(400).json({ error: `${key} qiymati 2000 belgidan oshmasligi kerak.` });
          return;
        }
        nextEnv[key] = val;
      }
    }

    stopCloudAppProcess(slug, false);
    cloudFailoverCooldown.delete(slug);
    fs.rmSync(appDir, { recursive: true, force: true });
    fs.mkdirSync(appDir, { recursive: true });
    for (const file of sanitizedFiles) {
      const target = resolveSafeChildPath(appDir, file.relPath);
      if (!target) {
        res.status(400).json({ error: 'Xavfsiz bo‘lmagan fayl yo‘li.' });
        return;
      }
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, file.content, 'utf8');
    }

    const now = new Date().toISOString();
    const isWeb = runtimeRaw.endsWith('web');
    const storedApp: StoredManagedApp = {
      id: existing?.id || crypto.randomUUID(),
      slug,
      title: title || slug,
      description,
      runtime: runtimeRaw,
      entry,
      port: existing?.port ?? null,
      url: isWeb ? `/apps/${slug}/` : null,
      filesCount: sanitizedFiles.length,
      totalBytes,
      files: sanitizedFiles.map((f) => f.relPath),
      envKeys: Object.keys(nextEnv),
      env: nextEnv,
      autoStart,
      failoverEnabled,
      activeHost: null,
      manuallyStopped: !autoStart,
      status: 'queued',
      lastError: null,
      deployedBy: actor,
      deployedAt: now,
      updatedAt: now,
      logs: existing?.logs ?? [],
      restarts: existing?.restarts ?? 0,
    };

    if (!Array.isArray(state.apps)) state.apps = [];
    const existingIdx = state.apps.findIndex((a) => a.slug === slug);
    if (existingIdx >= 0) {
      state.apps[existingIdx] = storedApp;
    } else {
      state.apps.unshift(storedApp);
    }

    const relayJob = enqueueRelayJob({
      type: 'app-deploy',
      slug,
      title: title || slug,
      description,
      runtime: runtimeRaw,
      entry,
      autoStart,
      env: nextEnv,
      filesCount: sanitizedFiles.length,
      files: sanitizedFiles.map((f) => ({ path: f.relPath, content: f.content })),
    });

    const pcOnline = isPcAgentOnline();
    if (!pcOnline && autoStart && failoverEnabled) {
      await startCloudAppProcess(slug, true);
      addAudit(actor, `${runtimeRaw} PC oflayn bo‘lgani uchun Renderda ishga tushirildi`, slug);
      res.status(201).json({
        ok: true,
        app: toPublicApp(storedApp),
        relayJobId: relayJob.id,
        note: 'PC oflayn: ilova hozir Render zaxira serverida ishga tushirildi. PC ulanganda avtomatik PC ga o‘tadi.',
      });
      return;
    }

    addAudit(actor, `${runtimeRaw} ilova deploy navbatiga qo‘yildi`, slug);
    res.status(201).json({
      ok: true,
      app: toPublicApp(storedApp),
      relayJobId: relayJob.id,
      note: 'Ilova PC agentga yuborildi (PC o‘chsa Render avtomatik zaxiraga oladi).',
    });
  });

  app.post('/api/apps/:slug/control', async (req, res) => {
    const actor = getAiActor(req, 'write');
    if (!actor) {
      res.status(401).json({ error: 'Yaroqli Bearer token talab qilinadi (Admin yoki nd_live_ AI tokeni).' });
      return;
    }
    const slug = String(req.params.slug || '').trim().toLowerCase();
    const actionRaw = String(req.body?.action || '').trim().toLowerCase();
    if (!validateSlug(slug)) {
      res.status(400).json({ error: 'Noto‘g‘ri slug.' });
      return;
    }
    if (actionRaw !== 'start' && actionRaw !== 'stop' && actionRaw !== 'restart') {
      res.status(400).json({ error: 'action faqat start, stop yoki restart bo‘lishi kerak.' });
      return;
    }
    const targetApp = (state.apps ?? []).find((a) => a.slug === slug);
    if (!targetApp) {
      res.status(404).json({ error: 'Ilova yoki bot topilmadi.' });
      return;
    }

    targetApp.manuallyStopped = actionRaw === 'stop';
    if (actionRaw !== 'stop') {
      cloudFailoverCooldown.delete(slug);
    }

    const pcOnline = isPcAgentOnline();
    if (!pcOnline) {
      try {
        if (actionRaw === 'stop') {
          stopCloudAppProcess(slug, true);
        } else if (actionRaw === 'start') {
          await startCloudAppProcess(slug, true);
        } else {
          targetApp.restarts = (targetApp.restarts || 0) + 1;
          await startCloudAppProcess(slug, true);
        }
        addAudit(actor, `Render zaxira boshqaruvi: ${actionRaw}`, slug);
        res.json({ ok: true, app: toPublicApp(targetApp), host: 'render-cloud' });
        return;
      } catch (e) {
        res.status(500).json({ error: (e as Error)?.message || 'Renderda boshqaruv xatosi' });
        return;
      }
    }

    if (actionRaw === 'stop') {
      stopCloudAppProcess(slug, false);
    }
    targetApp.status = 'queued';
    targetApp.updatedAt = new Date().toISOString();
    const relayJob = enqueueRelayJob({
      type: 'app-control',
      slug,
      title: targetApp.title,
      description: `${actionRaw} buyrug‘i`,
      runtime: targetApp.runtime,
      entry: targetApp.entry,
      action: actionRaw,
      filesCount: 0,
      files: [],
    });
    addAudit(actor, `Ilova boshqaruvi: ${actionRaw}`, slug);
    res.json({ ok: true, app: toPublicApp(targetApp), relayJobId: relayJob.id });
  });

  app.patch('/api/apps/:slug/failover', async (req, res) => {
    const actor = getAiActor(req, 'write');
    if (!actor) {
      res.status(401).json({ error: 'Yaroqli Bearer token talab qilinadi.' });
      return;
    }
    const slug = String(req.params.slug || '').trim().toLowerCase();
    const targetApp = (state.apps ?? []).find((a) => a.slug === slug);
    if (!targetApp) {
      res.status(404).json({ error: 'Ilova yoki bot topilmadi.' });
      return;
    }
    const nextEnabled =
      typeof req.body?.failoverEnabled === 'boolean'
        ? req.body.failoverEnabled
        : typeof req.body?.enabled === 'boolean'
          ? req.body.enabled
          : targetApp.failoverEnabled === false;
    targetApp.failoverEnabled = nextEnabled;
    targetApp.updatedAt = new Date().toISOString();
    if (!nextEnabled) {
      stopCloudAppProcess(slug, targetApp.activeHost === 'render-cloud');
    } else if (!isPcAgentOnline() && targetApp.autoStart && !targetApp.manuallyStopped) {
      cloudFailoverCooldown.delete(slug);
      await startCloudAppProcess(slug, true);
    }
    persistState();
    addAudit(actor, nextEnabled ? 'Render zaxira (failover) yoqildi' : 'Render zaxira (failover) o‘chirildi', slug);
    res.json({ ok: true, app: toPublicApp(targetApp) });
  });

  // Streaming binary chunk upload endpoint (supports up to 3 GB without RAM bloat)
  app.post('/api/upload/chunk', async (req, res) => {
    const actor = getAiActor(req, 'write');
    if (!actor) {
      res.status(401).json({ error: 'Yaroqli Bearer token talab qilinadi.' });
      return;
    }
    const kind = String(req.query.kind || '').trim().toLowerCase();
    if (kind !== 'site' && kind !== 'app') {
      res.status(400).json({ error: 'kind faqat site yoki app bo‘lishi kerak.' });
      return;
    }
    const slug = String(req.query.slug || '').trim().toLowerCase();
    if (!validateSlug(slug) || slug === 'nodedesk-monitor') {
      res.status(400).json({ error: 'Noto‘g‘ri yoki himoyalangan slug.' });
      return;
    }
    const relPath = String(req.query.path || '').trim().replace(/\\/g, '/');
    const pathValid = kind === 'site' ? validateRelativeAssetPath(relPath) : validateRelativeAppPath(relPath);
    if (!pathValid) {
      res.status(400).json({ error: `Ruxsat etilmagan fayl nomi yoki turi: ${relPath}` });
      return;
    }
    const offsetRaw = Number(req.query.offset ?? 0);
    if (!Number.isSafeInteger(offsetRaw) || offsetRaw < 0) {
      res.status(400).json({ error: 'offset manfiy bo‘lmagan butun son bo‘lishi kerak.' });
      return;
    }
    const chunk = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
    const baseDir = kind === 'site' ? SITES_DIR : APPS_DIR;
    const targetRoot = resolveSafeChildPath(baseDir, slug);
    const targetFile = targetRoot ? resolveSafeChildPath(targetRoot, relPath) : null;
    if (!targetRoot || !targetFile) {
      res.status(400).json({ error: 'Xavfsiz bo‘lmagan fayl yo‘li.' });
      return;
    }

    fs.mkdirSync(targetRoot, { recursive: true });
    const dirBytes = getDirectoryTotalBytes(targetRoot);
    const prevFileSize = fs.existsSync(targetFile) ? fs.statSync(targetFile).size : 0;
    const resetFile = offsetRaw === 0 && (req.query.reset === '1' || req.query.reset === 'true' || !fs.existsSync(targetFile));
    const nextFileEnd = resetFile ? chunk.length : Math.max(prevFileSize, offsetRaw + chunk.length);
    const projectedTotal = dirBytes - prevFileSize + nextFileEnd;
    if (projectedTotal > MAX_DEPLOY_BYTES) {
      res.status(413).json({ error: 'Umumiy hajm 3 GB (3072 MB) cheklovidan oshmasligi kerak.' });
      return;
    }

    fs.mkdirSync(path.dirname(targetFile), { recursive: true });
    const fd = fs.openSync(targetFile, resetFile ? 'w' : fs.existsSync(targetFile) ? 'r+' : 'w');
    try {
      if (chunk.length > 0) {
        fs.writeSync(fd, chunk, 0, chunk.length, resetFile ? 0 : offsetRaw);
      }
    } finally {
      fs.closeSync(fd);
    }

    const complete = req.query.complete === '1' || req.query.complete === 'true';
    const collected = collectRelativeFiles(targetRoot);
    if (collected.length > 200) {
      res.status(400).json({ error: 'Maksimal 200 ta fayl ruxsat etiladi.' });
      return;
    }
    const totalBytes = collected.reduce((s, item) => s + item.bytes, 0);
    const filePaths = collected.map((item) => item.rel);

    if (!complete) {
      res.json({ ok: true, slug, path: relPath, writtenBytes: chunk.length, totalBytes });
      return;
    }

    const now = new Date().toISOString();
    const title = String(req.query.title || slug).trim().slice(0, 80) || slug;
    const description = String(req.query.description || '').trim().slice(0, 200);

    if (kind === 'site') {
      const deployed: DeployedSite = {
        id: crypto.randomUUID(),
        slug,
        title,
        description,
        url: `/sites/${slug}/`,
        filesCount: filePaths.length,
        totalBytes,
        deployedBy: actor,
        deployedAt: now,
        files: filePaths,
      };
      const idx = state.sites.findIndex((s) => s.slug === slug);
      if (idx >= 0) state.sites[idx] = deployed;
      else state.sites.unshift(deployed);

      enqueueRelayJob({
        type: 'deploy',
        slug,
        title,
        description,
        filesCount: filePaths.length,
        files: [],
        filePaths,
        diskBacked: true,
      });
      addAudit(actor, 'Katta statik sayt yuklandi (3 GB gacha)', `/sites/${slug}/`);
      res.status(201).json({ ok: true, site: deployed, totalBytes });
      return;
    }

    const existing = (state.apps ?? []).find((a) => a.slug === slug);
    const runtimeRaw = String(req.query.runtime || existing?.runtime || 'python-bot').trim();
    if (!validateAppRuntime(runtimeRaw)) {
      res.status(400).json({ error: 'Noto‘g‘ri runtime.' });
      return;
    }
    const entry = String(req.query.entry || existing?.entry || filePaths[0] || '').trim().replace(/\\/g, '/');
    const isWeb = runtimeRaw.endsWith('web');
    const autoStart = req.query.autoStart !== '0' && req.query.autoStart !== 'false' && (existing?.autoStart ?? true);
    const failoverEnabled = req.query.failoverEnabled !== '0' && req.query.failoverEnabled !== 'false' && (existing?.failoverEnabled ?? true);

    const storedApp: StoredManagedApp = {
      id: existing?.id || crypto.randomUUID(),
      slug,
      title,
      description,
      runtime: runtimeRaw,
      entry,
      port: existing?.port ?? null,
      url: isWeb ? `/apps/${slug}/` : null,
      filesCount: filePaths.length,
      totalBytes,
      files: filePaths,
      envKeys: existing?.envKeys ?? [],
      env: existing?.env ?? {},
      autoStart,
      failoverEnabled,
      activeHost: existing?.activeHost ?? null,
      manuallyStopped: !autoStart,
      status: 'queued',
      lastError: null,
      deployedBy: actor,
      deployedAt: existing?.deployedAt ?? now,
      updatedAt: now,
      logs: existing?.logs ?? [],
      restarts: existing?.restarts ?? 0,
    };
    if (!Array.isArray(state.apps)) state.apps = [];
    const appIdx = state.apps.findIndex((a) => a.slug === slug);
    if (appIdx >= 0) state.apps[appIdx] = storedApp;
    else state.apps.unshift(storedApp);

    enqueueRelayJob({
      type: 'app-deploy',
      slug,
      title,
      description,
      runtime: runtimeRaw,
      entry,
      autoStart,
      env: storedApp.env,
      filesCount: filePaths.length,
      files: [],
      filePaths,
      diskBacked: true,
    });
    if (!isPcAgentOnline() && autoStart && failoverEnabled) {
      cloudFailoverCooldown.delete(slug);
      await startCloudAppProcess(slug, true);
    } else {
      persistState();
    }
    addAudit(actor, 'Katta backend / bot yuklandi (3 GB gacha)', slug);
    res.status(201).json({ ok: true, app: toPublicApp(storedApp), totalBytes });
  });

  app.delete('/api/apps/:slug', (req, res) => {
    const actor = getAiActor(req, 'full');
    if (!actor) {
      res.status(403).json({ error: 'O‘chirish uchun Admin yoki deploy:full huquqli nd_live_ tokeni kerak.' });
      return;
    }
    const slug = String(req.params.slug || '').trim().toLowerCase();
    if (!validateSlug(slug)) {
      res.status(400).json({ error: 'Noto‘g‘ri slug.' });
      return;
    }
    stopCloudAppProcess(slug, false);
    cloudAppLogs.delete(slug);
    cloudFailoverCooldown.delete(slug);
    const list = state.apps ?? [];
    const idx = list.findIndex((a) => a.slug === slug);
    if (idx === -1) {
      res.status(404).json({ error: 'Ilova yoki bot topilmadi.' });
      return;
    }
    const appDir = resolveSafeChildPath(APPS_DIR, slug);
    if (appDir) {
      fs.rmSync(appDir, { recursive: true, force: true });
    }
    list.splice(idx, 1);
    enqueueRelayJob({
      type: 'app-delete',
      slug,
      title: slug,
      description: '',
      filesCount: 0,
      files: [],
    });
    persistState();
    addAudit(actor, 'Backend ilova / bot o‘chirildi', slug);
    res.json({ ok: true });
  });

  // ---- Monitor Relay Bridge (Outbound Pull from PC Agent — No Port Forwarding Needed) ----
  app.get('/api/relay/status', requireAdmin, (_req, res) => {
    const rawAgent = state.relayAgent ?? null;
    const online = rawAgent
      ? Date.now() - new Date(rawAgent.lastSeenAt).getTime() < 25000
      : false;
    const jobs: RelayJobMeta[] = (state.relayJobs ?? []).map(
      ({ files: _f, description: _d, ...meta }) => meta,
    );
    res.json({
      agent: rawAgent ? { ...rawAgent, online } : null,
      jobs,
    });
  });

  app.post('/api/relay/heartbeat', (req, res) => {
    const actor = getRelayActor(req);
    if (!actor) {
      res.status(401).json({ error: 'Yaroqli Bearer token talab qilinadi.' });
      return;
    }
    const hostname = String(req.body?.hostname || 'pc-server').trim().slice(0, 64);
    const platform = String(req.body?.platform || 'win32').trim().slice(0, 24);
    const clampPct = (v: unknown) => {
      const n = Number(v);
      return Number.isFinite(n) ? Number(Math.min(100, Math.max(0, n)).toFixed(1)) : 0;
    };
    const safeBytes = (v: unknown) => {
      const n = Number(v);
      return Number.isFinite(n) && n >= 0 ? Math.floor(n) : undefined;
    };
    const rawUrl = String(req.body?.localUrl || '').trim().slice(0, 120);
    const localUrl = /^https?:\/\/[a-zA-Z0-9.:-]+$/.test(rawUrl) ? rawUrl : 'http://127.0.0.1:4080';
    const rawIfaces = Array.isArray(req.body?.interfaces) ? req.body.interfaces : [];
    const interfaces = rawIfaces.slice(0, 8).map((item: Record<string, unknown>) => ({
      name: String(item?.name || '').slice(0, 32),
      address: String(item?.address || '').slice(0, 64),
      family: String(item?.family || 'IPv4').slice(0, 8),
      internal: Boolean(item?.internal),
    }));

    const cpuPercent = clampPct(req.body?.cpuPercent);
    const memoryPercent = clampPct(req.body?.memoryPercent);
    const diskPercent = clampPct(req.body?.diskPercent);
    const rawKind = String(req.body?.deviceKind || '').trim();
    const deviceKind: 'windows-pc' | 'android-phone' | 'linux' =
      rawKind === 'android-phone' || rawKind === 'linux' ? rawKind : 'windows-pc';
    const rawBattery = req.body?.batteryPercent;
    const batteryPercent =
      rawBattery !== undefined && rawBattery !== null && Number.isFinite(Number(rawBattery))
        ? Math.min(100, Math.max(0, Math.round(Number(rawBattery))))
        : undefined;
    const isCharging =
      typeof req.body?.isCharging === 'boolean' ? req.body.isCharging : undefined;

    state.relayAgent = {
      hostname,
      platform,
      arch: req.body?.arch ? String(req.body.arch).slice(0, 24) : undefined,
      nodeVersion: req.body?.nodeVersion ? String(req.body.nodeVersion).slice(0, 24) : undefined,
      cpuModel: req.body?.cpuModel ? String(req.body.cpuModel).slice(0, 120) : undefined,
      cpuCores: safeBytes(req.body?.cpuCores),
      uptimeSeconds: safeBytes(req.body?.uptimeSeconds),
      cpuPercent,
      memoryPercent,
      memoryTotalBytes: safeBytes(req.body?.memoryTotalBytes),
      memoryUsedBytes: safeBytes(req.body?.memoryUsedBytes),
      memoryFreeBytes: safeBytes(req.body?.memoryFreeBytes),
      diskPercent,
      diskTotalBytes: safeBytes(req.body?.diskTotalBytes),
      diskUsedBytes: safeBytes(req.body?.diskUsedBytes),
      diskFreeBytes: safeBytes(req.body?.diskFreeBytes),
      interfaces: interfaces.length > 0 ? interfaces : undefined,
      localUrl,
      lastSeenAt: new Date().toISOString(),
      deviceKind,
      batteryPercent,
      isCharging,
    };
    relayHistory.push({
      timestamp: new Date().toLocaleTimeString('uz-UZ', {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      }),
      cpuPercent,
      memoryPercent,
      networkRxKbps: Number((28 + cpuPercent * 4.1).toFixed(1)),
      networkTxKbps: Number((18 + cpuPercent * 2.4 + state.sites.length * 10).toFixed(1)),
    });
    if (relayHistory.length > 24) relayHistory.shift();

    // Ingest live managed apps/bots status & rolling logs reported by the Windows PC agent
    const rawAppsStatus = Array.isArray(req.body?.appsStatus) ? req.body.appsStatus : [];
    const reportedSlugs = new Set<string>();
    if (Array.isArray(state.apps)) {
      const validStatuses = new Set<AppRunState>(['running', 'stopped', 'error', 'queued', 'synced']);
      const nowIso = new Date().toISOString();
      for (const report of rawAppsStatus.slice(0, 50)) {
        const slug = String(report?.slug || '').trim().toLowerCase();
        if (!slug) continue;
        reportedSlugs.add(slug);
        const matched = state.apps.find((a) => a.slug === slug);
        if (!matched) continue;
        const reportedStatus = String(report?.status || '').trim() as AppRunState;
        if (validStatuses.has(reportedStatus)) {
          matched.status = reportedStatus;
        }
        matched.activeHost = 'pc-agent';
        if (cloudAppProcs.has(slug)) {
          stopCloudAppProcess(slug, false);
          addAudit('Failover', 'PC agent boshqaruvni qayta oldi', slug);
        }
        const rawPort = Number(report?.port);
        if (Number.isInteger(rawPort) && rawPort >= 1024 && rawPort <= 65535) {
          matched.port = rawPort;
        } else if (report?.port === null) {
          matched.port = null;
        }
        if (Number.isFinite(Number(report?.restarts)) && Number(report?.restarts) >= 0) {
          matched.restarts = Math.floor(Number(report.restarts));
        }
        matched.lastError = report?.lastError ? String(report.lastError).slice(0, 240) : null;
        if (Array.isArray(report?.logs)) {
          matched.logs = report.logs.slice(-120).map((line: unknown) => String(line ?? '').slice(0, 400));
        }
        matched.updatedAt = nowIso;
      }

      // If an app exists on Render (e.g. deployed while PC was off) and PC hasn't received it yet, auto-queue sync
      for (const app of state.apps) {
        if (reportedSlugs.has(app.slug)) continue;
        if (cloudAppProcs.has(app.slug)) {
          stopCloudAppProcess(app.slug, false);
        }
        const hasPendingJob = (state.relayJobs ?? []).some(
          (j) =>
            j.slug === app.slug &&
            (j.type === 'app-deploy' || j.type === 'app-delete') &&
            (j.status === 'pending' || j.status === 'syncing'),
        );
        if (!hasPendingJob) {
          const appDir = resolveSafeChildPath(APPS_DIR, app.slug);
          if (appDir && fs.existsSync(appDir)) {
            const syncPaths: string[] = [];
            let syncBytes = 0;
            for (const rel of app.files) {
              const t = resolveSafeChildPath(appDir, rel);
              if (t && fs.existsSync(t)) {
                syncPaths.push(rel);
                syncBytes += fs.statSync(t).size;
              }
            }
            if (syncPaths.length > 0) {
              if (syncBytes <= 1024 * 1024) {
                const syncFiles = syncPaths.map((rel) => {
                  const t = resolveSafeChildPath(appDir, rel)!;
                  return { path: rel, content: fs.readFileSync(t, 'utf8') };
                });
                enqueueRelayJob({
                  type: 'app-deploy',
                  slug: app.slug,
                  title: app.title,
                  description: app.description,
                  runtime: app.runtime,
                  entry: app.entry,
                  autoStart: app.autoStart && !app.manuallyStopped,
                  env: app.env,
                  filesCount: syncFiles.length,
                  files: syncFiles,
                });
              } else {
                enqueueRelayJob({
                  type: 'app-deploy',
                  slug: app.slug,
                  title: app.title,
                  description: app.description,
                  runtime: app.runtime,
                  entry: app.entry,
                  autoStart: app.autoStart && !app.manuallyStopped,
                  env: app.env,
                  filesCount: syncPaths.length,
                  files: [],
                  filePaths: syncPaths,
                  diskBacked: true,
                });
              }
            }
          }
        }
      }
    }

    persistState();
    res.json({ ok: true, serverTime: state.relayAgent.lastSeenAt });
  });

  app.post('/api/relay/offline', (req, res) => {
    const actor = getRelayActor(req);
    if (!actor) {
      res.status(401).json({ error: 'Yaroqli Bearer token talab qilinadi.' });
      return;
    }
    if (state.relayAgent) {
      state.relayAgent.lastSeenAt = new Date(0).toISOString();
    }
    persistState();
    addAudit(actor, 'PC agent oflayn bo‘ldi — Render failover tekshirilmoqda', state.relayAgent?.hostname || 'pc-server');
    reconcileCloudFailover().catch(() => undefined);
    res.json({ ok: true });
  });

  app.get('/api/relay/blob', (req, res) => {
    const actor = getRelayActor(req);
    if (!actor) {
      res.status(401).json({ error: 'Yaroqli Bearer token talab qilinadi.' });
      return;
    }
    const kind = String(req.query.kind || '').trim().toLowerCase();
    const slug = String(req.query.slug || '').trim().toLowerCase();
    const relPath = String(req.query.path || '').trim().replace(/\\/g, '/');
    if ((kind !== 'site' && kind !== 'app') || !validateSlug(slug)) {
      res.status(400).json({ error: 'Noto‘g‘ri so‘rov parametrlari.' });
      return;
    }
    const pathValid = kind === 'site' ? validateRelativeAssetPath(relPath) : validateRelativeAppPath(relPath);
    if (!pathValid) {
      res.status(400).json({ error: 'Ruxsat etilmagan fayl yo‘li.' });
      return;
    }
    const baseDir = kind === 'site' ? SITES_DIR : APPS_DIR;
    const root = resolveSafeChildPath(baseDir, slug);
    const target = root ? resolveSafeChildPath(root, relPath) : null;
    if (!target || !fs.existsSync(target) || !fs.statSync(target).isFile()) {
      res.status(404).json({ error: 'Fayl topilmadi.' });
      return;
    }
    res.type('application/octet-stream');
    fs.createReadStream(target).pipe(res);
  });

  app.get('/api/relay/pull', (req, res) => {
    const actor = getRelayActor(req);
    if (!actor) {
      res.status(401).json({ error: 'Yaroqli Bearer token talab qilinadi.' });
      return;
    }
    const limit = Math.min(5, Math.max(1, Number(req.query.limit) || 3));
    const list = state.relayJobs ?? [];
    const nowMs = Date.now();
    const pending = list
      .filter(
        (j) =>
          j.status === 'pending' ||
          (j.status === 'syncing' && j.pulledAt && nowMs - new Date(j.pulledAt).getTime() > 30000),
      )
      .slice(0, limit);

    const nowIso = new Date().toISOString();
    for (const job of pending) {
      job.status = 'syncing';
      job.pulledAt = nowIso;
    }
    if (pending.length > 0) persistState();

    res.json({
      jobs: pending.map((j) => ({
        id: j.id,
        type: j.type,
        slug: j.slug,
        title: j.title,
        description: j.description,
        files: j.files,
        filePaths: j.filePaths ?? [],
        diskBacked: Boolean(j.diskBacked),
        runtime: j.runtime,
        entry: j.entry,
        env: j.env,
        action: j.action,
        autoStart: j.autoStart,
      })),
    });
  });

  app.post('/api/relay/ack', (req, res) => {
    const actor = getRelayActor(req);
    if (!actor) {
      res.status(401).json({ error: 'Yaroqli Bearer token talab qilinadi.' });
      return;
    }
    const jobId = String(req.body?.jobId || '').trim();
    const status = req.body?.status === 'failed' ? 'failed' : 'synced';
    const rawUrl = String(req.body?.localUrl || '').trim().slice(0, 160);
    const localUrl = /^https?:\/\/[a-zA-Z0-9.:/_-]+$/.test(rawUrl) ? rawUrl : null;
    const errorMsg = req.body?.error ? String(req.body.error).slice(0, 200) : null;

    const job = (state.relayJobs ?? []).find((j) => j.id === jobId);
    if (!job) {
      res.status(404).json({ error: 'Relay vazifasi topilmadi.' });
      return;
    }
    job.status = status;
    job.syncedAt = new Date().toISOString();
    job.localUrl = localUrl;
    job.error = status === 'failed' ? errorMsg || 'PC da sinxronizatsiya xatosi' : null;
    if (status === 'synced') {
      job.files = [];
      job.env = {};
    }
    if (job.type === 'app-deploy' || job.type === 'app-control') {
      const matchedApp = (state.apps ?? []).find((a) => a.slug === job.slug);
      if (matchedApp) {
        if (status === 'failed') {
          matchedApp.status = 'error';
          matchedApp.lastError = job.error;
        } else if (matchedApp.status === 'queued') {
          matchedApp.status = 'synced';
        }
        matchedApp.activeHost = 'pc-agent';
        matchedApp.updatedAt = new Date().toISOString();
      }
    }
    persistState();
    addAudit(
      actor,
      status === 'synced' ? 'PC agent bilan sinxronlandi' : 'PC sinxronizatsiya xatosi',
      job.slug,
      status === 'synced' ? 'ok' : 'error',
    );
    res.json({ ok: true });
  });

  app.delete('/api/relay/jobs/:id', requireAdmin, (req, res) => {
    if (!Array.isArray(state.relayJobs)) state.relayJobs = [];
    state.relayJobs = state.relayJobs.filter((j) => j.id !== req.params.id);
    persistState();
    res.json({ ok: true });
  });

  // Reverse proxy for running backend web apps (/apps/:slug/*) on Render failover
  app.use('/apps/:slug', (req, res) => {
    const slug = String(req.params.slug || '').trim().toLowerCase();
    const rec = (state.apps ?? []).find((a) => a.slug === slug);
    if (!rec || !rec.runtime.endsWith('web')) {
      res.status(404).send('Backend sayt topilmadi.');
      return;
    }
    if (cloudAppProcs.has(slug) && rec.port && rec.status === 'running') {
      const targetPath = req.url || '/';
      const proxyReq = http.request(
        {
          hostname: '127.0.0.1',
          port: rec.port,
          path: targetPath,
          method: req.method,
          headers: {
            ...req.headers,
            host: `127.0.0.1:${rec.port}`,
            'x-forwarded-prefix': `/apps/${slug}`,
          },
          timeout: 15000,
        },
        (proxyRes) => {
          res.writeHead(proxyRes.statusCode || 502, proxyRes.headers);
          proxyRes.pipe(res, { end: true });
        },
      );
      proxyReq.on('error', () => {
        if (!res.headersSent) {
          res.status(502).send(`Render backend jarayoni javob bermadi (127.0.0.1:${rec.port}).`);
        }
      });
      if (
        req.body &&
        Object.keys(req.body).length > 0 &&
        req.headers['content-type']?.includes('application/json')
      ) {
        const raw = JSON.stringify(req.body);
        proxyReq.setHeader('content-length', Buffer.byteLength(raw));
        proxyReq.write(raw);
        proxyReq.end();
      } else {
        req.pipe(proxyReq, { end: true });
      }
      return;
    }

    if (isPcAgentOnline() && rec.activeHost === 'pc-agent') {
      const pcLocal = state.relayAgent?.localUrl || 'http://127.0.0.1:4080';
      res
        .status(503)
        .send(
          `Bu backend hozir shaxsiy PC agentda ishlamoqda (${pcLocal}/apps/${slug}/). PC o‘chirilganda Render avtomatik zaxira rejimiga o‘tadi.`,
        );
      return;
    }

    res.status(502).send('Backend ilova hozir to‘xtatilgan yoki zaxira ishga tushmoqda.');
  });

  // Serve deployed static sites inside strict CSP sandbox so deployed code cannot access admin console origin
  app.use(
    '/sites',
    (_req, res, next) => {
      res.setHeader('Content-Security-Policy', 'sandbox allow-scripts allow-forms');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      next();
    },
    express.static(SITES_DIR, { dotfiles: 'ignore', index: ['index.html'] }),
  );

  // ---- Remote Management (Services, Safe Allowlisted Terminal, Audit) ----
  app.get('/api/remote', requireAdmin, (_req, res) => {
    res.json({
      services: state.services,
      auditLog: state.auditLog,
      commands: getSafeCommandCatalog(),
    });
  });

  app.patch('/api/services/:id/toggle', requireAdmin, (req, res) => {
    const service = state.services.find((s) => s.id === req.params.id);
    if (!service) {
      res.status(404).json({ error: 'Xizmat topilmadi.' });
      return;
    }
    service.enabled = !service.enabled;
    service.lastUpdated = new Date().toISOString();
    persistState();
    addAudit('Administrator', service.enabled ? 'Xizmat ishga tushirildi' : 'Xizmat to‘xtatildi', service.name);
    res.json({ service });
  });

  app.post('/api/services/:id/restart', requireAdmin, (req, res) => {
    const service = state.services.find((s) => s.id === req.params.id);
    if (!service) {
      res.status(404).json({ error: 'Xizmat topilmadi.' });
      return;
    }
    service.enabled = true;
    service.restarts += 1;
    service.lastUpdated = new Date().toISOString();
    persistState();
    addAudit('Administrator', 'Xizmat qayta yuklandi', service.name);
    res.json({ service });
  });

  // Strictly allowlisted server command dispatcher — zero shell execution
  app.post('/api/terminal', requireAdmin, (req, res) => {
    const raw = String(req.body?.command || '').trim();
    const cmd = raw.split(/\s+/)[0]?.toLowerCase() || '';
    const snap = buildSystemSnapshot();

    let output = '';
    switch (cmd) {
      case 'help':
        output = getSafeCommandCatalog()
          .map((c) => `${c.command.padEnd(10)} — ${c.description}`)
          .join('\n');
        break;
      case 'status':
        output = [
          `Server:    ${state.serverName}`,
          `Holat:     ${snap.alertLevel === 'normal' ? 'Barqaror' : snap.alertLevel === 'warning' ? 'Ogohlantirish' : 'Yuqori yuklanma'}`,
          `CPU:       ${snap.cpuPercent}% (${snap.cpuCores} yadro)`,
          `RAM:       ${formatBytes(snap.memoryUsedBytes)} / ${formatBytes(snap.memoryTotalBytes)} (${snap.memoryPercent}%)`,
          `Disk:      ${formatBytes(snap.diskUsedBytes)} / ${formatBytes(snap.diskTotalBytes)} (${snap.diskPercent}%)`,
          `Uptime:    ${formatUptime(snap.uptimeSeconds)}`,
          `VPN:       ${snap.vpnPeersCount} faol mijoz`,
          `Saytlar:   ${snap.deployedSitesCount} deploy qilingan`,
        ].join('\n');
        break;
      case 'uptime':
        output = `Server ishlab turgan vaqt: ${formatUptime(snap.uptimeSeconds)}`;
        break;
      case 'cpu':
        output = `Model: ${snap.cpuModel}\nYadrolar: ${snap.cpuCores}\nYuklanma: ${snap.cpuPercent}%\nLoad avg: ${snap.loadAvg.join(', ')}`;
        break;
      case 'mem':
        output = `Jami RAM:  ${formatBytes(snap.memoryTotalBytes)}\nBand:      ${formatBytes(snap.memoryUsedBytes)} (${snap.memoryPercent}%)\nBo‘sh:     ${formatBytes(snap.memoryFreeBytes)}`;
        break;
      case 'disk':
        output = `Jami Disk: ${formatBytes(snap.diskTotalBytes)}\nBand:      ${formatBytes(snap.diskUsedBytes)} (${snap.diskPercent}%)\nBo‘sh:     ${formatBytes(snap.diskFreeBytes)}`;
        break;
      case 'net':
        output = snap.interfaces.length
          ? snap.interfaces.map((i) => `${i.name.padEnd(12)} ${i.family.padEnd(5)} ${i.address}${i.internal ? ' (ichki)' : ''}`).join('\n')
          : 'Tarmoq interfeyslari topilmadi.';
        break;
      case 'vpn':
        output = state.vpnPeers
          .map((p) => `${p.enabled ? '[FAOL]' : '[TO‘XTA]'} ${p.assignedIp.padEnd(12)} ${p.name} (${p.deviceType})`)
          .join('\n');
        break;
      case 'services':
        output = state.services
          .map((s) => `${s.enabled ? '[FAOL]' : '[TO‘XTA]'} :${String(s.port).padEnd(6)} ${s.name}`)
          .join('\n');
        break;
      case 'sites':
        output = state.sites.length
          ? state.sites.map((s) => `${s.url.padEnd(28)} ${s.title} (${formatBytes(s.totalBytes)})`).join('\n')
          : 'Hali deploy qilingan saytlar yo‘q.';
        break;
      case 'date':
        output = new Date().toLocaleString('uz-UZ', { dateStyle: 'full', timeStyle: 'medium' });
        break;
      case 'uname':
        output = `${snap.platform} ${snap.arch} · Node ${snap.nodeVersion} · Host ${snap.hostname}`;
        break;
      case 'whoami':
        output = 'administrator (Bearer sessiya, xavfsiz rejim)';
        break;
      default:
        addAudit('Administrator', 'Ruxsat etilmagan buyruq bloklandi', raw || '(bo‘sh)', 'blocked');
        res.json({
          command: raw,
          output: `Buyruq ruxsat etilmagan: "${cmd}". Faqat xavfsiz server buyruqlari ishlaydi — "help" yozing.`,
          status: 'blocked',
        });
        return;
    }

    addAudit('Administrator', 'Masofaviy buyruq bajarildi', cmd);
    res.json({ command: raw, output, status: 'ok' });
  });

  // ---- Direct VPS Public IP & DNS Diagnostics (No Tunnel) ----
  async function fetchExternalPublicIp(): Promise<{ ip: string | null; error: string | null }> {
    try {
      const response = await fetch('https://api.ipify.org?format=json', {
        signal: AbortSignal.timeout(4000),
      });
      if (!response.ok) return { ip: null, error: 'Tashqi IP servisi javob bermadi.' };
      const data = (await response.json()) as { ip?: unknown };
      const ip = typeof data.ip === 'string' ? data.ip.trim() : '';
      if (classifyIpv4(ip) === 'invalid') {
        return { ip: null, error: 'Olingan IP manzil formati noto‘g‘ri.' };
      }
      return { ip, error: null };
    } catch {
      return { ip: null, error: 'Internetdan tashqi IP manzilni aniqlab bo‘lmadi.' };
    }
  }

  function getLocalIpv4List(): string[] {
    const ips: string[] = [];
    for (const list of Object.values(os.networkInterfaces())) {
      if (!list) continue;
      for (const entry of list) {
        if (entry.family === 'IPv4' && !entry.internal) {
          ips.push(entry.address);
        }
      }
    }
    return ips;
  }

  app.get('/api/network/public-info', requireAdmin, async (_req, res) => {
    const { ip, error } = await fetchExternalPublicIp();
    res.json({
      publicIp: ip,
      ipType: ip ? classifyIpv4(ip) : 'invalid',
      localIps: getLocalIpv4List(),
      configuredDomain: state.vpnServer.endpoint,
      lookupError: error,
      ports: [
        { port: 80, protocol: 'TCP', purpose: 'HTTP va Let’s Encrypt SSL tekshiruvi' },
        { port: 443, protocol: 'TCP', purpose: 'To‘g‘ridan-to‘g‘ri HTTPS (Caddy / Nginx)' },
        { port: state.vpnServer.listenPort, protocol: 'UDP', purpose: 'WireGuard VPN ulanishi' },
      ],
    });
  });

  app.get('/api/network/dns-check', requireAdmin, async (req, res) => {
    const domain = String(req.query.domain || '').trim().toLowerCase();
    if (!validateDomainName(domain)) {
      res.status(400).json({ error: 'Haqiqiy domen nomini kiriting (masalan: server.example.uz).' });
      return;
    }
    const { ip: publicIp } = await fetchExternalPublicIp();
    try {
      const resolvedIps = await dns.resolve4(domain);
      const matchesPublicIp = Boolean(publicIp && resolvedIps.includes(publicIp));
      res.json({
        domain,
        resolvedIps,
        publicIp,
        matchesPublicIp,
        error: null,
      });
    } catch {
      res.json({
        domain,
        resolvedIps: [],
        publicIp,
        matchesPublicIp: false,
        error: 'Ushbu domen uchun DNS A yozuvi topilmadi.',
      });
    }
  });

  // ---- PC .exe Builder Bundle ----
  app.get('/api/bundle/files', requireAdmin, (req, res) => {
    const requestedDomain = String(req.query.domain || '').trim().toLowerCase();
    const safeDomain = validateDomainName(requestedDomain) ? requestedDomain : undefined;
    const files = buildExeBundleFiles(state.vpnServer, state.serverName, safeDomain);
    res.json({ files });
  });

  app.get('/api/bundle/zip', requireAdmin, async (req, res) => {
    const requestedDomain = String(req.query.domain || '').trim().toLowerCase();
    const safeDomain = validateDomainName(requestedDomain) ? requestedDomain : undefined;
    const zipBuffer = await generateExeBundleZip(state.vpnServer, state.serverName, safeDomain);
    addAudit('Administrator', 'Windows .exe to‘plami yuklab olindi', 'NodeDesk-PC-Server-EXE-Kit.zip');
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', 'attachment; filename="NodeDesk-PC-Server-EXE-Kit.zip"');
    res.send(zipBuffer);
  });

  // ---- Android APK Phone VPS Builder Bundle ----
  app.get('/api/bundle/android/files', requireAdmin, (req, res) => {
    const proto = String(req.get('x-forwarded-proto') || req.protocol || 'https').split(',')[0].trim();
    const host = String(req.get('host') || '').trim();
    const origin = host ? `${proto}://${host}` : undefined;
    const files = buildAndroidBundleFiles(origin, state.serverName);
    res.json({ files });
  });

  app.get('/api/bundle/android/zip', requireAdmin, async (req, res) => {
    const proto = String(req.get('x-forwarded-proto') || req.protocol || 'https').split(',')[0].trim();
    const host = String(req.get('host') || '').trim();
    const origin = host ? `${proto}://${host}` : undefined;
    const zipBuffer = await generateAndroidBundleZip(origin, state.serverName);
    addAudit('Administrator', 'Android APK loyiha ZIP yuklab olindi', 'NodeDesk-Android-APK-Kit.zip');
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', 'attachment; filename="NodeDesk-Android-APK-Kit.zip"');
    res.send(zipBuffer);
  });

  app.get('/api/bundle/android/apk', requireAdmin, (_req, res) => {
    const apkPath = path.resolve(process.cwd(), 'server', 'assets', 'NodeDesk-Phone-VPS.apk');
    if (!fs.existsSync(apkPath)) {
      res.status(404).json({ error: 'Tayyor APK fayli serverda topilmadi.' });
      return;
    }
    addAudit('Administrator', 'Android APK fayli yuklab olindi', 'NodeDesk-Phone-VPS.apk');
    res.setHeader('Content-Type', 'application/vnd.android.package-archive');
    res.setHeader('Content-Disposition', 'attachment; filename="NodeDesk-Phone-VPS.apk"');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.sendFile(apkPath);
  });

  // Allow "/" to serve the selected primary deployed site while "/monitor" always serves NodeDesk Monitor
  function servePrimarySiteIfSet(_req: Request, res: Response, next: NextFunction): void {
    const slug = state.primarySiteSlug;
    if (!slug || !validateSlug(slug)) {
      next();
      return;
    }
    const siteDir = resolveSafeChildPath(SITES_DIR, slug);
    const indexPath = siteDir ? path.join(siteDir, 'index.html') : null;
    if (indexPath && fs.existsSync(indexPath)) {
      res.setHeader('Content-Security-Policy', 'sandbox allow-scripts allow-forms');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.sendFile(indexPath);
      return;
    }
    next();
  }

  app.get('/', servePrimarySiteIfSet);

  // ---- Vite dev middleware or production static files ----
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distPath, { index: false }));
    app.get(['/monitor', '/monitor/*', '*'], (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`NodeDesk server running on http://localhost:${PORT}`);
  });
}

start().catch((err) => {
  console.error('Failed to start NodeDesk server:', err);
  process.exit(1);
});
