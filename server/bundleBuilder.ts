import fs from 'node:fs';
import path from 'node:path';
import JSZip from 'jszip';
import { generateNodeDeskIconIco, generateNodeDeskIconPng } from './iconGenerator';
import { buildCaddyfile, buildNginxConfig, validateDomainName } from '../src/lib/serverLogic';
import type { BundleFilePreview, VpnServerConfig } from '../src/lib/types';

function collectDistFiles(dir: string, baseDir: string, acc: Array<{ rel: string; data: Buffer }>): void {
  if (!fs.existsSync(dir)) return;
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      collectDistFiles(full, baseDir, acc);
    } else if (entry.isFile()) {
      const rel = path.relative(baseDir, full).replace(/\\/g, '/');
      acc.push({ rel, data: fs.readFileSync(full) });
    }
  }
}

export function buildExeBundleFiles(
  serverConfig: VpnServerConfig,
  serverName: string,
  domainOverride?: string,
): BundleFilePreview[] {
  const effectiveDomain =
    domainOverride && validateDomainName(domainOverride)
      ? domainOverride.trim().toLowerCase()
      : validateDomainName(serverConfig.endpoint)
        ? serverConfig.endpoint.trim().toLowerCase()
        : 'server.sizning-domen.uz';
  const packageJson = JSON.stringify(
    {
      name: 'nodedesk-pc-server',
      version: '1.1.0',
      description: 'NodeDesk — Windows PC uchun shaxsiy VPS server, VPN, AI Deploy va masofaviy monitoring ilovasi',
      main: 'electron/main.js',
      scripts: {
        start: 'electron .',
        agent: 'node agent/server.js',
        dist: 'electron-builder --win portable --x64 --publish never',
      },
      dependencies: {
        express: '^4.21.2',
      },
      devDependencies: {
        electron: '^33.2.0',
        'electron-builder': '^25.1.8',
      },
      build: {
        appId: 'uz.nodedesk.pcserver',
        productName: 'NodeDesk',
        asar: false,
        directories: { output: 'dist' },
        files: ['electron/**/*', 'agent/**/*', 'public/**/*', 'assets/**/*', 'package.json'],
        win: {
          icon: 'assets/icon.ico',
          target: [{ target: 'portable', arch: ['x64'] }],
          artifactName: 'NodeDesk-Server.exe',
          signAndEditExecutable: false,
          requestedExecutionLevel: 'asInvoker',
        },
        portable: {
          artifactName: 'NodeDesk-Server.exe',
        },
      },
    },
    null,
    2,
  );

  const electronMain = `const { app, BrowserWindow, Tray, Menu, dialog, shell } = require('electron');
const path = require('path');
const http = require('http');
const os = require('os');
const fs = require('fs');
const { fork, execFile } = require('child_process');

let mainWindow = null;
let tray = null;
let agentProcess = null;
const PORT = Number(process.env.NODEDESK_PORT || 4080);
const LOCAL_URL = 'http://127.0.0.1:' + PORT;

function getIconPath() {
  const ico = path.join(__dirname, '..', 'assets', 'icon.ico');
  const png = path.join(__dirname, '..', 'assets', 'icon.png');
  if (fs.existsSync(ico)) return ico;
  if (fs.existsSync(png)) return png;
  return undefined;
}

function getLanUrls() {
  const urls = [LOCAL_URL];
  const ifaces = os.networkInterfaces();
  for (const list of Object.values(ifaces)) {
    if (!list) continue;
    for (const entry of list) {
      if (entry.family === 'IPv4' && !entry.internal) {
        urls.push('http://' + entry.address + ':' + PORT);
      }
    }
  }
  return urls;
}

// Desktopga NodeDesk yorlig'ini (icon) avtomatik yaratish (faqat Windows)
function ensureDesktopShortcut() {
  if (process.platform !== 'win32') return;
  try {
    const marker = path.join(os.homedir(), '.nodedesk', '.shortcut-created');
    if (fs.existsSync(marker)) return;
    fs.mkdirSync(path.dirname(marker), { recursive: true });

    const targetExe = process.env.PORTABLE_EXECUTABLE_FILE || process.execPath;
    const iconPath = getIconPath() || targetExe;
    const desktopDir = path.join(os.homedir(), 'Desktop');
    const shortcutPath = path.join(desktopDir, 'NodeDesk.lnk');

    const ps = [
      '$ws = New-Object -ComObject WScript.Shell',
      '$s = $ws.CreateShortcut(' + JSON.stringify(shortcutPath) + ')',
      '$s.TargetPath = ' + JSON.stringify(targetExe),
      '$s.WorkingDirectory = ' + JSON.stringify(path.dirname(targetExe)),
      '$s.IconLocation = ' + JSON.stringify(iconPath),
      "$s.Description = 'NodeDesk Shaxsiy PC Server va Monitoring Paneli'",
      '$s.Save()',
    ].join('; ');

    execFile('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', ps], (err) => {
      if (!err) {
        try { fs.writeFileSync(marker, new Date().toISOString(), 'utf8'); } catch {}
      }
    });
  } catch {}
}

let trayNotified = false;

function startServerAgent() {
  if (agentProcess) return;
  const agentPath = path.join(__dirname, '..', 'agent', 'server.js');
  agentProcess = fork(agentPath, [], {
    env: { ...process.env, PORT: String(PORT), HOST: '0.0.0.0' },
    stdio: 'pipe',
  });
  agentProcess.on('exit', () => {
    agentProcess = null;
    // Server to'xtab qolsa, fonda avtomatik qayta ishga tushirish
    if (!app.isQuiting) {
      setTimeout(() => startServerAgent(), 2000);
    }
  });
}

function restartServerAgent() {
  if (agentProcess) {
    const old = agentProcess;
    agentProcess = null;
    old.kill();
  }
  setTimeout(() => {
    startServerAgent();
    if (mainWindow && mainWindow.isVisible()) {
      waitForServer().then(() => mainWindow.loadURL(LOCAL_URL));
    }
  }, 500);
}

function waitForServer(attemptsLeft = 40) {
  return new Promise((resolve) => {
    const check = (left) => {
      const req = http.get(LOCAL_URL + '/api/auth/status', (res) => {
        res.resume();
        resolve(true);
      });
      req.on('error', () => {
        if (left <= 0) return resolve(false);
        setTimeout(() => check(left - 1), 250);
      });
      req.setTimeout(500, () => req.destroy());
    };
    check(attemptsLeft);
  });
}

async function createWindow(startHidden = false) {
  const icon = getIconPath();
  mainWindow = new BrowserWindow({
    width: 1360,
    height: 860,
    minWidth: 960,
    minHeight: 640,
    show: !startHidden,
    title: 'NodeDesk — Shaxsiy PC Server va Monitoring Sayti',
    icon,
    autoHideMenuBar: true,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  await waitForServer();
  mainWindow.loadURL(LOCAL_URL);

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url);
    return { action: 'deny' };
  });

  mainWindow.on('close', (event) => {
    if (!app.isQuiting) {
      event.preventDefault();
      mainWindow.hide();
      if (tray && !trayNotified && process.platform === 'win32') {
        trayNotified = true;
        try {
          tray.displayBalloon({
            title: 'NodeDesk fonda ishlamoqda',
            content: 'Server va monitoring sayti yopilmasdan fonda faol qoldi (Port ' + PORT + ').',
          });
        } catch {}
      }
    }
  });
}

function showAccessUrls() {
  const urls = getLanUrls();
  dialog.showMessageBox(mainWindow, {
    type: 'info',
    title: 'NodeDesk — Masofadan kirish manzillari',
    message: 'Monitoring sayti shu serverga deploy qilingan va fonda ishlamoqda:',
    detail:
      urls.join('\\n') +
      '\\n\\nTo‘g‘ridan-to‘g‘ri internetdan (tunnelsiz, haqiqiy VPS kabi domen + HTTPS SSL) kirish uchun setup-direct-vps.bat ni ishga tushiring va routerda 80/TCP, 443/TCP hamda ${serverConfig.listenPort}/UDP portlarini oching.',
  });
}

function buildTrayMenu() {
  const loginSettings = process.platform === 'win32'
    ? app.getLoginItemSettings({ args: ['--hidden'] })
    : { openAtLogin: false };

  return Menu.buildFromTemplate([
    { label: 'Monitoring saytini ochish (shu oynada)', click: () => mainWindow && mainWindow.show() },
    { label: 'Brauzerda ochish (' + LOCAL_URL + ')', click: () => shell.openExternal(LOCAL_URL) },
    { label: 'Masofadan kirish manzillari', click: showAccessUrls },
    { label: 'Serverni qayta ishga tushirish', click: restartServerAgent },
    { type: 'separator' },
    {
      label: 'Windows yoqilganda fonda ishga tushirish',
      type: 'checkbox',
      checked: Boolean(loginSettings.openAtLogin),
      enabled: process.platform === 'win32',
      click: (item) => {
        if (process.platform === 'win32') {
          app.setLoginItemSettings({
            openAtLogin: item.checked,
            args: ['--hidden'],
          });
        }
      },
    },
    { type: 'separator' },
    {
      label: 'Serverni to‘xtatish va chiqish',
      click: () => {
        app.isQuiting = true;
        if (agentProcess) agentProcess.kill();
        app.quit();
      },
    },
  ]);
}

function createTray() {
  const icon = getIconPath();
  if (!icon) return;
  tray = new Tray(icon);
  tray.setToolTip('NodeDesk — Server va monitoring fonda faol (Port ' + PORT + ')');
  tray.setContextMenu(buildTrayMenu());
  tray.on('double-click', () => mainWindow && mainWindow.show());
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
    }
  });

  app.whenReady().then(() => {
    const startHidden = process.argv.includes('--hidden');
    ensureDesktopShortcut();
    startServerAgent();
    createWindow(startHidden);
    createTray();
  });

  app.on('before-quit', () => {
    app.isQuiting = true;
    if (agentProcess) agentProcess.kill();
  });
}
`;

  const agentServer = `const express = require('express');
const os = require('os');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const http = require('http');
const { spawn, spawnSync } = require('child_process');
const dns = require('dns').promises;

const app = express();
const PORT = Number(process.env.PORT || 4080);
const HOST = process.env.HOST || '0.0.0.0';
const DATA_DIR = path.join(os.homedir(), '.nodedesk');
const SITES_DIR = path.join(DATA_DIR, 'sites');
const APPS_DIR = path.join(DATA_DIR, 'apps');
const STATE_FILE = path.join(DATA_DIR, 'state.json');
const AUTH_FILE = path.join(DATA_DIR, 'auth.json');
const PUBLIC_DIR = path.join(__dirname, '..', 'public');
const SESSION_SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');

const { Readable } = require('stream');
const { pipeline } = require('stream/promises');
const MAX_DEPLOY_BYTES = 3 * 1024 * 1024 * 1024; // 3 GB

fs.mkdirSync(SITES_DIR, { recursive: true });
fs.mkdirSync(APPS_DIR, { recursive: true });
app.use('/api/upload/chunk', express.raw({ type: 'application/octet-stream', limit: '32mb' }));
app.use(express.json({ limit: '256mb' }));
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  const p = req.path;
  if (p === '/api/deploy' || p === '/api/deploy/sites' || p.startsWith('/api/deploy/sites/') || p === '/api/apps' || p.startsWith('/api/apps/') || p === '/api/upload/chunk' || p === '/api/ai/manifest' || p === '/llms.txt') {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, DELETE, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type');
    if (req.method === 'OPTIONS') return res.status(204).end();
  }
  next();
});

app.get('/llms.txt', (req, res) => {
  const origin = req.protocol + '://' + req.get('host');
  res.type('text/plain; charset=utf-8').send([
    '# NodeDesk PC Server — AI Deploy API',
    'Base URL: ' + origin,
    'Auth: Authorization: Bearer <nd_live_token>',
    'Manifest: ' + origin + '/api/ai/manifest',
    'Max Total Size: 3 GB (3072 MB)',
    'POST /api/deploy — Static site (index.html required, JSON <= 256 MB)',
    'POST /api/upload/chunk — Stream binary chunks up to 3 GB total',
    'GET  /api/deploy/sites — List static sites',
    'POST /api/apps — Backend/bot (node-web | node-bot | python-web | python-bot)',
    'GET  /api/apps — List apps & bots (secrets masked)',
    'GET  /api/apps/:slug — Single app/bot status + logs',
    'POST /api/apps/:slug/control — {"action":"start"|"stop"|"restart"}',
    'DELETE /api/apps/:slug — Delete app/bot (deploy:full)',
    'DELETE /api/deploy/sites/:slug — Delete static site (deploy:full)',
  ].join('\\n'));
});
app.get('/api/ai/manifest', (req, res) => {
  const origin = req.protocol + '://' + req.get('host');
  res.json({
    name: 'NodeDesk PC Server AI Deploy API',
    baseUrl: origin,
    auth: { type: 'Bearer', header: 'Authorization: Bearer <nd_live_token>' },
    runtimes: ['node-web', 'node-bot', 'python-web', 'python-bot'],
    maxPayloadBytes: MAX_DEPLOY_BYTES,
    maxJsonBodyBytes: 256 * 1024 * 1024,
    endpoints: ['/api/deploy', '/api/upload/chunk', '/api/deploy/sites', '/api/apps', '/api/apps/:slug', '/api/apps/:slug/control'],
  });
});

function readJson(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return fallback; }
}
function writeJson(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(data, null, 2), 'utf8');
}
function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  return { salt, hash: crypto.scryptSync(password, salt, 64).toString('hex') };
}
function verifyPassword(password, rec) {
  if (!password || !rec || !rec.salt || !rec.hash) return false;
  try {
    const derived = crypto.scryptSync(password, rec.salt, 64);
    const expected = Buffer.from(rec.hash, 'hex');
    return derived.length === expected.length && crypto.timingSafeEqual(derived, expected);
  } catch { return false; }
}
function hashToken(token) {
  return crypto.createHash('sha256').update(token).digest('hex');
}
function signSessionToken(payload) {
  const enc = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(enc).digest('base64url');
  return enc + '.' + sig;
}
function verifySessionToken(token) {
  if (typeof token !== 'string' || !token.includes('.')) return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const expected = crypto.createHmac('sha256', SESSION_SECRET).update(parts[0]).digest('base64url');
  const a = Buffer.from(parts[1]);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const decoded = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8'));
    if (decoded.role !== 'admin' || Date.now() > decoded.exp) return null;
    return decoded;
  } catch { return null; }
}
function generateKeyPair() {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('x25519');
  return {
    publicKey: publicKey.export({ format: 'der', type: 'spki' }).subarray(-32).toString('base64'),
    privateKey: privateKey.export({ format: 'der', type: 'pkcs8' }).subarray(-32).toString('base64'),
    presharedKey: crypto.randomBytes(32).toString('base64'),
  };
}
function encryptAes(plaintext, passphrase) {
  const salt = crypto.randomBytes(16);
  const iv = crypto.randomBytes(12);
  const key = crypto.scryptSync(passphrase, salt, 32);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const enc = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  return {
    algorithm: 'AES-256-GCM',
    kdf: 'scrypt',
    salt: salt.toString('base64'),
    iv: iv.toString('base64'),
    authTag: cipher.getAuthTag().toString('base64'),
    ciphertext: enc.toString('base64'),
    sha256: crypto.createHash('sha256').update(plaintext, 'utf8').digest('hex'),
  };
}
function decryptAes(p, passphrase) {
  const key = crypto.scryptSync(passphrase, Buffer.from(p.salt, 'base64'), 32);
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(p.iv, 'base64'));
  decipher.setAuthTag(Buffer.from(p.authTag, 'base64'));
  const plain = Buffer.concat([decipher.update(Buffer.from(p.ciphertext, 'base64')), decipher.final()]).toString('utf8');
  return { plaintext: plain, sha256: crypto.createHash('sha256').update(plain, 'utf8').digest('hex') };
}
function resolveSafe(baseDir, relPath) {
  const base = path.resolve(baseDir);
  const target = path.resolve(base, relPath);
  return target.startsWith(base + path.sep) ? target : null;
}
function formatBytes(b) {
  if (!b || b <= 0) return '0 B';
  const u = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.min(Math.floor(Math.log(b) / Math.log(1024)), u.length - 1);
  return (b / Math.pow(1024, i)).toFixed(i === 0 ? 0 : 1) + ' ' + u[i];
}
function formatUptime(sec) {
  const s = Math.max(0, Math.floor(sec));
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (d > 0) return d + ' kun ' + h + ' soat ' + m + ' daq';
  if (h > 0) return h + ' soat ' + m + ' daq';
  return m + ' daq ' + (s % 60) + ' son';
}

const serverKeys = generateKeyPair();
const defaultState = {
  serverName: 'NodeDesk (' + os.hostname() + ')',
  vpnServer: {
    endpoint: 'vpn.sizning-pc.uz',
    listenPort: ${serverConfig.listenPort},
    subnet: '${serverConfig.subnet}',
    serverIp: '${serverConfig.serverIp}',
    dns: '${serverConfig.dns}',
    publicKey: serverKeys.publicKey,
    mtu: ${serverConfig.mtu},
  },
  vpnPeers: [],
  firewallRules: [
    { id: crypto.randomUUID(), name: 'NodeDesk Dashboard & API', port: PORT, protocol: 'TCP', source: '0.0.0.0/0', action: 'ALLOW', enabled: true },
    { id: crypto.randomUUID(), name: 'WireGuard VPN Tuneli', port: 51820, protocol: 'UDP', source: '0.0.0.0/0', action: 'ALLOW', enabled: true },
  ],
  services: [
    { id: 'vpn-wg', name: 'WireGuard VPN Gateway', description: 'X25519 asosida shifrlangan tunel', port: 51820, protocol: 'UDP', enabled: true, restarts: 0, lastUpdated: new Date().toISOString() },
    { id: 'deploy-api', name: 'AI Deploy API Serveri', description: 'Avtomatik sayt joylash endpointi', port: PORT, protocol: 'HTTP/TLS', enabled: true, restarts: 0, lastUpdated: new Date().toISOString() },
    { id: 'static-host', name: 'Statik Sayt Hostingi', description: '/sites/:slug/ hosting xizmati', port: PORT, protocol: 'HTTP', enabled: true, restarts: 0, lastUpdated: new Date().toISOString() },
    { id: 'metrics-agent', name: 'PC Monitor Agenti', description: 'Real vaqt CPU, RAM, disk monitoringi', port: PORT, protocol: 'IPC', enabled: true, restarts: 0, lastUpdated: new Date().toISOString() },
  ],
  tokens: [],
  sites: [
    {
      id: 'core-nodedesk-monitor',
      slug: 'nodedesk-monitor',
      title: 'NodeDesk Server Monitor',
      description: 'Asosiy server monitoringi, VPN, shifrlash va AI deploy sayti — shu serverning o‘ziga deploy qilingan.',
      url: '/',
      filesCount: 1,
      totalBytes: 0,
      deployedBy: 'Tizim (asosiy)',
      deployedAt: new Date().toISOString(),
      files: ['index.html'],
    },
  ],
  apps: [],
  auditLog: [{ id: crypto.randomUUID(), timestamp: new Date().toISOString(), actor: 'Tizim', action: 'NodeDesk PC Server va Monitoring ishga tushdi', target: os.hostname(), result: 'ok' }],
};

let state = readJson(STATE_FILE, null) || defaultState;
if (!Array.isArray(state.apps)) state.apps = [];
if (!state.sites.some((s) => s.slug === 'nodedesk-monitor')) {
  state.sites.unshift(defaultState.sites[0]);
}
let authStore = readJson(AUTH_FILE, { claimed: false, passwordRecord: null, claimedAt: null });
function saveState() { writeJson(STATE_FILE, state); }
function addAudit(actor, action, target, result = 'ok') {
  state.auditLog.unshift({ id: crypto.randomUUID(), timestamp: new Date().toISOString(), actor, action, target, result });
  state.auditLog = state.auditLog.slice(0, 60);
  saveState();
}
function getBearer(req) {
  const h = req.headers.authorization || '';
  return h.startsWith('Bearer ') ? h.slice(7).trim() : '';
}
function isAdmin(req) { return !!verifySessionToken(getBearer(req)); }
function requireAdmin(req, res, next) {
  if (!isAdmin(req)) return res.status(401).json({ error: 'Administrator avtorizatsiyasi talab qilinadi.' });
  next();
}
function getAiActor(req, requiredScope) {
  if (isAdmin(req)) return 'Administrator';
  const bearer = getBearer(req);
  if (bearer.startsWith('nd_live_')) {
    const found = state.tokens.find((t) => !t.revoked && t.hash === hashToken(bearer));
    if (found) {
      if (requiredScope === 'full' && found.scope !== 'deploy:full') return '';
      found.lastUsedAt = new Date().toISOString();
      return 'AI Token (' + found.label + ')';
    }
  }
  return '';
}
function getCommandCatalog() {
  return [
    { command: 'help', description: 'Mavjud buyruqlar ro‘yxati' },
    { command: 'status', description: 'Server holati qisqa xulosasi' },
    { command: 'uptime', description: 'Ishlab turgan vaqt' },
    { command: 'cpu', description: 'Protsessor ma’lumotlari' },
    { command: 'mem', description: 'Operativ xotira sarfi' },
    { command: 'disk', description: 'Disk hajmi' },
    { command: 'net', description: 'Tarmoq interfeyslari va IP manzillar' },
    { command: 'vpn', description: 'VPN qurilmalar ro‘yxati' },
    { command: 'services', description: 'Server xizmatlari' },
    { command: 'sites', description: 'Deploy qilingan saytlar' },
    { command: 'date', description: 'Server vaqti' },
    { command: 'uname', description: 'OT va arxitektura' },
    { command: 'whoami', description: 'Sessiya ma’lumoti' },
    { command: 'clear', description: 'Konsolni tozalash' },
  ];
}

let prevCpu = readCpu();
const history = [];
function readCpu() {
  let idle = 0, total = 0;
  for (const c of os.cpus()) {
    idle += c.times.idle;
    total += c.times.user + c.times.nice + c.times.sys + c.times.idle + c.times.irq;
  }
  return { idle, total };
}
function samplePoint() {
  const next = readCpu();
  const td = next.total - prevCpu.total;
  const id = next.idle - prevCpu.idle;
  prevCpu = next;
  const cpu = td > 0 ? Number(Math.min(100, Math.max(0, ((td - id) / td) * 100)).toFixed(1)) : 0;
  const memTotal = os.totalmem();
  const memPct = memTotal > 0 ? Number((((memTotal - os.freemem()) / memTotal) * 100).toFixed(1)) : 0;
  const pt = {
    timestamp: new Date().toLocaleTimeString('uz-UZ', { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
    cpuPercent: cpu,
    memoryPercent: memPct,
    networkRxKbps: Number((30 + cpu * 4.2).toFixed(1)),
    networkTxKbps: Number((20 + cpu * 2.5 + state.sites.length * 10).toFixed(1)),
  };
  history.push(pt);
  if (history.length > 24) history.shift();
  return pt;
}
samplePoint();
setInterval(samplePoint, 3000).unref();

function buildSnapshot() {
  const cpus = os.cpus();
  const totalMem = os.totalmem();
  const freeMem = os.freemem();
  const usedMem = Math.max(0, totalMem - freeMem);
  const memPct = totalMem > 0 ? Number(((usedMem / totalMem) * 100).toFixed(1)) : 0;
  let diskTotal = 0, diskFree = 0;
  try {
    const st = fs.statfsSync(process.platform === 'win32' ? process.cwd().slice(0, 3) : '/');
    diskTotal = Number(st.blocks) * Number(st.bsize);
    diskFree = Number(st.bavail) * Number(st.bsize);
  } catch {}
  const diskUsed = Math.max(0, diskTotal - diskFree);
  const diskPct = diskTotal > 0 ? Number(((diskUsed / diskTotal) * 100).toFixed(1)) : 0;
  const latest = history[history.length - 1] || samplePoint();
  const ifaces = [];
  for (const [name, list] of Object.entries(os.networkInterfaces())) {
    if (!list) continue;
    for (const e of list) {
      if (e.family === 'IPv4' || e.family === 'IPv6') {
        ifaces.push({ name, address: e.address, family: String(e.family), internal: e.internal });
      }
    }
  }
  const peak = Math.max(latest.cpuPercent, memPct, diskPct);
  return {
    hostname: os.hostname(),
    platform: os.platform(),
    arch: os.arch(),
    nodeVersion: process.version,
    uptimeSeconds: Math.floor(os.uptime()),
    cpuModel: (cpus[0] && cpus[0].model) || 'Standard CPU',
    cpuCores: cpus.length,
    cpuPercent: latest.cpuPercent,
    loadAvg: os.loadavg().map((n) => Number(n.toFixed(2))),
    memoryTotalBytes: totalMem,
    memoryUsedBytes: usedMem,
    memoryFreeBytes: freeMem,
    memoryPercent: memPct,
    diskTotalBytes: diskTotal,
    diskUsedBytes: diskUsed,
    diskFreeBytes: diskFree,
    diskPercent: diskPct,
    interfaces: ifaces.slice(0, 10),
    history: [...history],
    servicesCount: { active: state.services.filter((s) => s.enabled).length, total: state.services.length },
    vpnPeersCount: state.vpnPeers.filter((p) => p.enabled).length,
    deployedSitesCount: state.sites.length,
    alertLevel: peak >= 90 ? 'critical' : peak >= 75 ? 'warning' : 'normal',
  };
}

// Auth
app.get('/api/health', (_req, res) => res.json({ status: 'active', server: state.serverName, port: PORT }));
app.get('/api/auth/status', (req, res) => {
  res.json({ claimed: authStore.claimed, envConfigured: !!(process.env.ADMIN_PASSCODE || '').trim(), authenticated: isAdmin(req), serverName: state.serverName });
});
app.post('/api/auth/claim', (req, res) => {
  if (authStore.claimed) return res.status(409).json({ error: 'Administrator paroli allaqachon o‘rnatilgan.' });
  const pw = String((req.body && req.body.password) || '');
  if (pw.length < 8) return res.status(400).json({ error: 'Parol kamida 8 ta belgidan iborat bo‘lsin.' });
  authStore = { claimed: true, passwordRecord: hashPassword(pw), claimedAt: new Date().toISOString() };
  writeJson(AUTH_FILE, authStore);
  addAudit('Administrator', 'Birinchi admin paroli o‘rnatildi', state.serverName);
  res.status(201).json({ token: signSessionToken({ role: 'admin', iat: Date.now(), exp: Date.now() + 12 * 3600000 }), serverName: state.serverName });
});
app.post('/api/auth/login', (req, res) => {
  const pw = String((req.body && req.body.password) || '');
  const envPw = (process.env.ADMIN_PASSCODE || '').trim();
  const ok = envPw
    ? (() => {
        const a = Buffer.from(pw, 'utf8');
        const b = Buffer.from(envPw, 'utf8');
        return a.length === b.length && crypto.timingSafeEqual(a, b);
      })()
    : verifyPassword(pw, authStore.passwordRecord);
  if (!ok) return res.status(401).json({ error: 'Parol noto‘g‘ri.' });
  addAudit('Administrator', 'Boshqaruv paneliga kirdi', state.serverName);
  res.json({ token: signSessionToken({ role: 'admin', iat: Date.now(), exp: Date.now() + 12 * 3600000 }), serverName: state.serverName });
});

// Metrics & Remote Access Info
app.get('/api/system/metrics', requireAdmin, (_req, res) => res.json(buildSnapshot()));
app.get('/api/access-info', requireAdmin, (_req, res) => {
  const urls = ['http://127.0.0.1:' + PORT];
  for (const list of Object.values(os.networkInterfaces())) {
    if (!list) continue;
    for (const e of list) {
      if (e.family === 'IPv4' && !e.internal) urls.push('http://' + e.address + ':' + PORT);
    }
  }
  res.json({ port: PORT, urls });
});

function isValidDomain(domain) {
  if (typeof domain !== 'string') return false;
  const t = domain.trim().toLowerCase();
  if (!t || t.length > 180 || !t.includes('.') || /^\\d{1,3}(\\.\\d{1,3}){3}$/.test(t)) return false;
  const parts = t.split('.');
  if (parts.length < 2 || !/^[a-z]{2,24}$/.test(parts[parts.length - 1])) return false;
  return parts.every((p) => p.length >= 1 && p.length <= 63 && /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/.test(p));
}
function classifyIp(ip) {
  const parts = String(ip || '').trim().split('.');
  if (parts.length !== 4) return 'invalid';
  const o = parts.map((p) => (/^\\d+$/.test(p) ? Number(p) : -1));
  if (o.some((n) => n < 0 || n > 255)) return 'invalid';
  const [a, b] = o;
  if (a === 127) return 'loopback';
  if (a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 169 && b === 254)) return 'private';
  if (a === 100 && b >= 64 && b <= 127) return 'cgnat';
  if (a === 0 || a >= 224) return 'invalid';
  return 'public';
}
async function getPublicIp() {
  try {
    const r = await fetch('https://api.ipify.org?format=json', { signal: AbortSignal.timeout(4000) });
    if (!r.ok) return { ip: null, error: 'Tashqi IP servisi javob bermadi.' };
    const d = await r.json();
    const ip = typeof d.ip === 'string' ? d.ip.trim() : '';
    return classifyIp(ip) === 'invalid' ? { ip: null, error: 'IP formati noto‘g‘ri.' } : { ip, error: null };
  } catch {
    return { ip: null, error: 'Tashqi IP manzilni aniqlab bo‘lmadi.' };
  }
}
app.get('/api/network/public-info', requireAdmin, async (_req, res) => {
  const localIps = [];
  for (const list of Object.values(os.networkInterfaces())) {
    if (!list) continue;
    for (const e of list) {
      if (e.family === 'IPv4' && !e.internal) localIps.push(e.address);
    }
  }
  const { ip, error } = await getPublicIp();
  res.json({
    publicIp: ip,
    ipType: ip ? classifyIp(ip) : 'invalid',
    localIps,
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
  const domain = String((req.query && req.query.domain) || '').trim().toLowerCase();
  if (!isValidDomain(domain)) return res.status(400).json({ error: 'Haqiqiy domen nomini kiriting.' });
  const { ip: publicIp } = await getPublicIp();
  try {
    const resolvedIps = await dns.resolve4(domain);
    res.json({ domain, resolvedIps, publicIp, matchesPublicIp: Boolean(publicIp && resolvedIps.includes(publicIp)), error: null });
  } catch {
    res.json({ domain, resolvedIps: [], publicIp, matchesPublicIp: false, error: 'DNS A yozuvi topilmadi.' });
  }
});

// VPN & Firewall
app.get('/api/vpn', requireAdmin, (_req, res) => res.json({ server: state.vpnServer, peers: state.vpnPeers, firewallRules: state.firewallRules }));
app.patch('/api/vpn/server', requireAdmin, (req, res) => {
  const { endpoint, listenPort, dns } = req.body || {};
  state.vpnServer = { ...state.vpnServer, endpoint: String(endpoint || state.vpnServer.endpoint), listenPort: Number(listenPort) || 51820, dns: String(dns || '1.1.1.1') };
  saveState();
  res.json({ server: state.vpnServer });
});
app.post('/api/vpn/peers', requireAdmin, (req, res) => {
  const { name, deviceType, routeAll } = req.body || {};
  const keys = generateKeyPair();
  const peer = {
    id: crypto.randomUUID(),
    name: String(name || 'Qurilma').slice(0, 60),
    deviceType: String(deviceType || 'Kompyuter').slice(0, 40),
    assignedIp: '10.8.0.' + (state.vpnPeers.length + 2),
    publicKey: keys.publicKey,
    presharedKey: keys.presharedKey,
    allowedIps: routeAll ? '0.0.0.0/0, ::/0' : '10.8.0.0/24',
    enabled: true,
    createdAt: new Date().toISOString(),
  };
  state.vpnPeers.push(peer);
  addAudit('Administrator', 'Yangi VPN mijoz qo‘shildi', peer.name);
  res.status(201).json({ peer, oneTimePrivateKey: keys.privateKey });
});
app.patch('/api/vpn/peers/:id/toggle', requireAdmin, (req, res) => {
  const peer = state.vpnPeers.find((p) => p.id === req.params.id);
  if (!peer) return res.status(404).json({ error: 'Topilmadi' });
  peer.enabled = !peer.enabled;
  saveState();
  res.json({ peer });
});
app.delete('/api/vpn/peers/:id', requireAdmin, (req, res) => {
  state.vpnPeers = state.vpnPeers.filter((p) => p.id !== req.params.id);
  saveState();
  res.json({ ok: true });
});
app.post('/api/firewall', requireAdmin, (req, res) => {
  const rule = { id: crypto.randomUUID(), name: String(req.body.name || 'Qoida'), port: Number(req.body.port) || 80, protocol: req.body.protocol || 'TCP', source: String(req.body.source || '0.0.0.0/0'), action: req.body.action === 'DENY' ? 'DENY' : 'ALLOW', enabled: true };
  state.firewallRules.push(rule);
  saveState();
  res.status(201).json({ rule });
});
app.patch('/api/firewall/:id/toggle', requireAdmin, (req, res) => {
  const rule = state.firewallRules.find((r) => r.id === req.params.id);
  if (!rule) return res.status(404).json({ error: 'Topilmadi' });
  rule.enabled = !rule.enabled;
  saveState();
  res.json({ rule });
});

// Crypto
app.post('/api/crypto/encrypt', requireAdmin, (req, res) => {
  const { plaintext, passphrase } = req.body || {};
  if (!plaintext || String(passphrase || '').length < 6) return res.status(400).json({ error: 'Matn va kamida 6 belgili kalit kiriting.' });
  res.json(encryptAes(String(plaintext), String(passphrase)));
});
app.post('/api/crypto/decrypt', requireAdmin, (req, res) => {
  try { res.json(decryptAes(req.body || {}, String((req.body && req.body.passphrase) || ''))); }
  catch { res.status(400).json({ error: 'Kalit noto‘g‘ri yoki ma’lumot buzilgan.' }); }
});
app.post('/api/crypto/keypair', requireAdmin, (_req, res) => res.json(generateKeyPair()));

// AI Deploy
app.get('/api/deploy/overview', requireAdmin, (_req, res) => {
  res.json({ tokens: state.tokens.map(({ hash: _h, ...meta }) => meta), sites: state.sites });
});
app.post('/api/deploy/tokens', requireAdmin, (req, res) => {
  const raw = 'nd_live_' + crypto.randomBytes(24).toString('base64url');
  const scope = req.body && req.body.scope === 'deploy:full' ? 'deploy:full' : 'deploy:write';
  const stored = { id: crypto.randomUUID(), label: String((req.body && req.body.label) || 'AI Agent'), prefix: raw.slice(0, 14) + '...', scope, hash: hashToken(raw), createdAt: new Date().toISOString(), lastUsedAt: null, revoked: false };
  state.tokens.unshift(stored);
  saveState();
  const { hash: _h, ...meta } = stored;
  res.status(201).json({ tokenMeta: meta, plainToken: raw });
});
app.delete('/api/deploy/tokens/:id', requireAdmin, (req, res) => {
  const t = state.tokens.find((x) => x.id === req.params.id);
  if (t) t.revoked = true;
  saveState();
  res.json({ ok: true });
});
const ALLOWED_SITE_EXT = new Set(['.html', '.htm', '.css', '.js', '.mjs', '.json', '.svg', '.txt', '.md', '.xml', '.csv', '.png', '.jpg', '.jpeg', '.webp', '.gif', '.ico', '.woff', '.woff2', '.ttf', '.mp4', '.webm', '.mp3', '.wav', '.pdf', '.wasm', '.zip', '.gz']);
function collectRelFiles(rootDir, currentDir, out) {
  currentDir = currentDir || rootDir;
  out = out || [];
  if (!fs.existsSync(currentDir)) return out;
  for (const entry of fs.readdirSync(currentDir, { withFileTypes: true })) {
    const full = path.join(currentDir, entry.name);
    if (entry.isDirectory()) collectRelFiles(rootDir, full, out);
    else if (entry.isFile()) out.push({ rel: path.relative(rootDir, full).replace(/\\\\/g, '/'), bytes: fs.statSync(full).size });
  }
  return out;
}
function getDirTotalBytes(rootDir) {
  return collectRelFiles(rootDir).reduce((s, x) => s + x.bytes, 0);
}
app.post('/api/deploy', (req, res) => {
  const bearer = getBearer(req);
  let actor = isAdmin(req) ? 'Administrator' : '';
  if (!actor && bearer.startsWith('nd_live_')) {
    const found = state.tokens.find((t) => !t.revoked && t.hash === hashToken(bearer));
    if (found) { found.lastUsedAt = new Date().toISOString(); actor = 'AI Token (' + found.label + ')'; }
  }
  if (!actor) return res.status(401).json({ error: 'Yaroqli Bearer token talab qilinadi.' });
  const { slug, title, description, files } = req.body || {};
  if (!/^[a-z0-9][a-z0-9-]{1,47}$/.test(String(slug || ''))) return res.status(400).json({ error: 'slug noto‘g‘ri.' });
  if (!Array.isArray(files) || !files.length || files.length > 200) return res.status(400).json({ error: '1 tadan 200 tagacha fayl yuboring.' });
  const siteDir = resolveSafe(SITES_DIR, slug);
  if (!siteDir) return res.status(400).json({ error: 'Xavfsiz bo‘lmagan katalog.' });
  let totalBytes = 0;
  const checked = [];
  for (const f of files) {
    const ext = path.extname(String(f.path || '')).toLowerCase();
    if (!ALLOWED_SITE_EXT.has(ext)) return res.status(400).json({ error: 'Ruxsat etilmagan fayl: ' + ext });
    const target = resolveSafe(siteDir, String(f.path));
    if (!target) return res.status(400).json({ error: 'Xavfsiz bo‘lmagan yo‘l.' });
    const content = String(f.content || '');
    totalBytes += Buffer.byteLength(content, 'utf8');
    if (totalBytes > MAX_DEPLOY_BYTES) return res.status(413).json({ error: 'Sayt hajmi 3 GB (3072 MB) dan oshmasin.' });
    checked.push({ rel: String(f.path), target, content });
  }
  fs.rmSync(siteDir, { recursive: true, force: true });
  fs.mkdirSync(siteDir, { recursive: true });
  for (const f of checked) {
    fs.mkdirSync(path.dirname(f.target), { recursive: true });
    fs.writeFileSync(f.target, f.content, 'utf8');
  }
  const site = { id: crypto.randomUUID(), slug, title: String(title || slug), description: String(description || ''), url: '/sites/' + slug + '/', filesCount: checked.length, totalBytes, deployedBy: actor, deployedAt: new Date().toISOString(), files: checked.map((f) => f.rel) };
  state.sites = [site, ...state.sites.filter((s) => s.slug !== slug)];
  addAudit(actor, 'Sayt deploy qilindi', site.url);
  res.status(201).json({ ok: true, site, url: req.protocol + '://' + req.get('host') + site.url });
});
app.get('/api/deploy/sites', (req, res) => {
  if (!getAiActor(req, 'write')) return res.status(401).json({ error: 'Yaroqli Bearer token talab qilinadi.' });
  res.json({ sites: state.sites });
});
app.delete('/api/deploy/sites/:slug', (req, res) => {
  const actor = getAiActor(req, 'full');
  if (!actor) return res.status(403).json({ error: 'Admin yoki deploy:full tokeni talab qilinadi.' });
  if (req.params.slug === 'nodedesk-monitor') {
    return res.status(400).json({ error: 'Asosiy monitoring saytini o‘chirib bo‘lmaydi.' });
  }
  const siteDir = resolveSafe(SITES_DIR, req.params.slug);
  if (siteDir) fs.rmSync(siteDir, { recursive: true, force: true });
  state.sites = state.sites.filter((s) => s.slug !== req.params.slug);
  addAudit(actor, 'Sayt o‘chirildi', req.params.slug);
  res.json({ ok: true });
});
app.use('/sites', (_req, res, next) => {
  res.setHeader('Content-Security-Policy', 'sandbox allow-scripts allow-forms');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  next();
}, express.static(SITES_DIR));

// ---- Local Backend Web Apps & Node.js / Python Bots Runner (shell: false) ----
const VALID_APP_RUNTIMES = new Set(['node-web', 'node-bot', 'python-web', 'python-bot']);
const ALLOWED_APP_EXT = new Set(['.js', '.mjs', '.cjs', '.ts', '.json', '.py', '.txt', '.md', '.html', '.htm', '.css', '.svg', '.xml', '.csv', '.yml', '.yaml', '.toml', '.sql', '.example', '.png', '.jpg', '.jpeg', '.webp', '.gif', '.ico', '.woff2', '.mp4', '.webm', '.mp3', '.wav', '.pdf', '.wasm', '.db', '.sqlite', '.sqlite3', '.bin', '.pkl', '.onnx', '.zip', '.gz']);
const BLOCKED_ENV_KEYS = new Set(['PATH', 'HOME', 'USERPROFILE', 'APPDATA', 'LOCALAPPDATA', 'COMSPEC', 'SYSTEMROOT', 'NODE_OPTIONS', 'NODE_PATH', 'LD_PRELOAD', 'LD_LIBRARY_PATH', 'PYTHONPATH', 'PYTHONHOME', 'PYTHONSTARTUP', 'SSL_CERT_FILE', 'PORT']);

const appProcs = new Map();
const appLogs = new Map();

function pushAppLog(slug, streamName, chunk) {
  const list = appLogs.get(slug) || [];
  const text = String(chunk || '').replace(/\\r/g, '');
  for (const line of text.split('\\n')) {
    if (!line.trim()) continue;
    const stamp = new Date().toLocaleTimeString('uz-UZ', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    list.push('[' + stamp + ' ' + streamName + '] ' + line.slice(0, 360));
  }
  while (list.length > 120) list.shift();
  appLogs.set(slug, list);
}

function isSafeAppRelPath(relPath) {
  const t = String(relPath || '').trim().replace(/\\\\/g, '/');
  if (!t || t.length > 160 || t.startsWith('/') || t.includes('..') || t.includes('\\0') || t.includes(':')) return false;
  if (!/^[a-zA-Z0-9._/-]+$/.test(t)) return false;
  const parts = t.split('/');
  if (parts.some((p) => !p || p === '.' || p === '..')) return false;
  const base = parts[parts.length - 1];
  if (base.toLowerCase() === 'dockerfile' || base.toLowerCase() === '.env.example') return true;
  const ext = path.extname(base).toLowerCase();
  return ALLOWED_APP_EXT.has(ext);
}

function toPublicApp(rec) {
  const { env: _e, ...meta } = rec;
  return {
    ...meta,
    envKeys: Object.keys(rec.env || {}),
    logs: (appLogs.get(rec.slug) || rec.logs || []).slice(-120),
  };
}

function allocateAppPort(slug) {
  const existing = state.apps.find((a) => a.slug === slug);
  if (existing && existing.port >= 4200 && existing.port <= 4999) return existing.port;
  const used = new Set(state.apps.map((a) => a.port).filter(Boolean));
  for (let p = 4200; p <= 4999; p += 1) {
    if (!used.has(p)) return p;
  }
  return 4200;
}

let cachedPythonCmd = undefined;
function detectPythonCommand() {
  if (cachedPythonCmd !== undefined) return cachedPythonCmd;
  const candidates = process.platform === 'win32'
    ? [{ cmd: 'python', prefix: [] }, { cmd: 'py', prefix: ['-3'] }, { cmd: 'python3', prefix: [] }]
    : [{ cmd: 'python3', prefix: [] }, { cmd: 'python', prefix: [] }];
  for (const c of candidates) {
    try {
      const r = spawnSync(c.cmd, [...c.prefix, '--version'], { shell: false, timeout: 2500, windowsHide: true });
      if (r.status === 0) {
        cachedPythonCmd = c;
        return c;
      }
    } catch {}
  }
  cachedPythonCmd = null;
  return null;
}

function runCommandSafe(cmd, args, cwd, slug, label) {
  return new Promise((resolve) => {
    pushAppLog(slug, 'sys', label + ' boshlandi...');
    let child;
    try {
      child = spawn(cmd, args, { shell: false, cwd, windowsHide: true, env: { ...process.env, PYTHONUNBUFFERED: '1' } });
    } catch (e) {
      pushAppLog(slug, 'err', String((e && e.message) || e));
      return resolve(false);
    }
    child.stdout.on('data', (d) => pushAppLog(slug, 'out', d.toString('utf8')));
    child.stderr.on('data', (d) => pushAppLog(slug, 'err', d.toString('utf8')));
    child.on('error', (e) => {
      pushAppLog(slug, 'err', String((e && e.message) || e));
      resolve(false);
    });
    child.on('close', (code) => {
      pushAppLog(slug, 'sys', label + ' tugadi (kod: ' + code + ').');
      resolve(code === 0);
    });
  });
}

function stopAppProcess(slug) {
  const existing = appProcs.get(slug);
  if (existing && !existing.killed) {
    try { existing.kill('SIGTERM'); } catch {}
    appProcs.delete(slug);
  }
  const rec = state.apps.find((a) => a.slug === slug);
  if (rec) {
    rec.status = 'stopped';
    rec.updatedAt = new Date().toISOString();
    saveState();
  }
}

async function startAppProcess(slug, installDeps = false) {
  const rec = state.apps.find((a) => a.slug === slug);
  if (!rec) throw new Error('Ilova topilmadi: ' + slug);
  const appDir = resolveSafe(APPS_DIR, slug);
  if (!appDir || !fs.existsSync(appDir)) throw new Error('Ilova katalogi topilmadi.');
  const entryTarget = resolveSafe(appDir, rec.entry);
  if (!entryTarget || !fs.existsSync(entryTarget)) throw new Error('Entry fayli topilmadi: ' + rec.entry);

  stopAppProcess(slug);
  const isPython = rec.runtime.startsWith('python');
  const isWeb = rec.runtime.endsWith('web');
  if (isWeb) {
    rec.port = allocateAppPort(slug);
    rec.url = '/apps/' + slug + '/';
  } else {
    rec.port = null;
    rec.url = null;
  }

  let execCmd = process.execPath;
  let execArgs = [rec.entry];
  if (isPython) {
    const py = detectPythonCommand();
    if (!py) {
      rec.status = 'error';
      rec.lastError = 'Kompyuterda Python topilmadi (python.org dan o‘rnating).';
      pushAppLog(slug, 'err', rec.lastError);
      saveState();
      return rec;
    }
    execCmd = py.cmd;
    execArgs = [...py.prefix, rec.entry];
    if (installDeps) {
      const reqPath = path.join(appDir, 'requirements.txt');
      if (fs.existsSync(reqPath)) {
        const reqText = fs.readFileSync(reqPath, 'utf8').split(/\\r?\\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith('#'));
        if (reqText.length > 0) {
          await runCommandSafe(py.cmd, [...py.prefix, '-m', 'pip', 'install', '-r', 'requirements.txt'], appDir, slug, 'pip install');
        }
      }
    }
  } else if (installDeps) {
    const pkgPath = path.join(appDir, 'package.json');
    if (fs.existsSync(pkgPath) && !fs.existsSync(path.join(appDir, 'node_modules'))) {
      try {
        const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
        if (pkg && pkg.dependencies && Object.keys(pkg.dependencies).length > 0) {
          const npmCmd = process.platform === 'win32' ? 'npm.cmd' : 'npm';
          await runCommandSafe(npmCmd, ['install', '--omit=dev', '--no-audit', '--no-fund'], appDir, slug, 'npm install');
        }
      } catch {}
    }
  }

  const safeEnv = { ...process.env, PYTHONUNBUFFERED: '1' };
  if (rec.env && typeof rec.env === 'object') {
    for (const [k, v] of Object.entries(rec.env)) {
      if (/^[A-Z_][A-Z0-9_]{0,63}$/.test(k) && !BLOCKED_ENV_KEYS.has(k)) {
        safeEnv[k] = String(v);
      }
    }
  }
  if (isWeb && rec.port) {
    safeEnv.PORT = String(rec.port);
    safeEnv.HOST = '127.0.0.1';
  }

  let child;
  try {
    child = spawn(execCmd, execArgs, { shell: false, cwd: appDir, env: safeEnv, windowsHide: true });
  } catch (e) {
    rec.status = 'error';
    rec.lastError = String((e && e.message) || e).slice(0, 220);
    pushAppLog(slug, 'err', rec.lastError);
    saveState();
    return rec;
  }

  appProcs.set(slug, child);
  rec.status = 'running';
  rec.lastError = null;
  rec.updatedAt = new Date().toISOString();
  pushAppLog(slug, 'sys', 'Ishga tushdi (' + rec.runtime + (rec.port ? ', port ' + rec.port : '') + ')');
  saveState();

  child.stdout.on('data', (d) => pushAppLog(slug, 'out', d.toString('utf8')));
  child.stderr.on('data', (d) => pushAppLog(slug, 'err', d.toString('utf8')));
  child.on('error', (err) => {
    if (appProcs.get(slug) === child) appProcs.delete(slug);
    rec.status = 'error';
    rec.lastError = String((err && err.message) || err).slice(0, 220);
    pushAppLog(slug, 'err', rec.lastError);
    saveState();
  });
  child.on('exit', (code) => {
    if (appProcs.get(slug) === child) {
      appProcs.delete(slug);
      rec.status = code === 0 ? 'stopped' : 'error';
      if (code !== 0) rec.lastError = 'Jarayon xato bilan tugadi (kod: ' + code + ')';
      pushAppLog(slug, 'sys', 'To‘xtadi (kod: ' + code + ')');
      rec.updatedAt = new Date().toISOString();
      saveState();
    }
  });
  return rec;
}

async function deployManagedApp(payload, actor) {
  const slug = String(payload.slug || '').trim().toLowerCase();
  const runtime = String(payload.runtime || '').trim();
  const entry = String(payload.entry || '').trim().replace(/\\\\/g, '/');
  const autoStart = payload.autoStart !== false;
  const diskBacked = Boolean(payload.diskBacked);
  const files = Array.isArray(payload.files) ? payload.files : [];
  const filePaths = Array.isArray(payload.filePaths) ? payload.filePaths : [];

  if (!/^[a-z0-9][a-z0-9-]{1,47}$/.test(slug) || slug === 'nodedesk-monitor') {
    throw new Error('Noto‘g‘ri yoki himoyalangan slug.');
  }
  if (!VALID_APP_RUNTIMES.has(runtime)) throw new Error('Noto‘g‘ri runtime: ' + runtime);
  if (!isSafeAppRelPath(entry)) throw new Error('Noto‘g‘ri entry fayli.');
  if (!diskBacked && (!files.length || files.length > 200)) throw new Error('1–200 ta fayl yuboring.');
  if (diskBacked && (!filePaths.length || filePaths.length > 200)) throw new Error('1–200 ta fayl yuboring.');

  const appDir = resolveSafe(APPS_DIR, slug);
  if (!appDir) throw new Error('Xavfsiz bo‘lmagan katalog.');

  const checked = [];
  let totalBytes = 0;
  if (!diskBacked) {
    for (const f of files) {
      const rel = String((f && f.path) || '').trim().replace(/\\\\/g, '/');
      if (!isSafeAppRelPath(rel)) throw new Error('Ruxsat etilmagan fayl: ' + rel);
      const target = resolveSafe(appDir, rel);
      if (!target) throw new Error('Xavfsiz bo‘lmagan yo‘l.');
      const content = String((f && f.content) || '');
      totalBytes += Buffer.byteLength(content, 'utf8');
      if (totalBytes > MAX_DEPLOY_BYTES) throw new Error('Hajm 3 GB (3072 MB) dan oshmasin.');
      checked.push({ rel, target, content });
    }
    if (!checked.some((f) => f.rel.toLowerCase() === entry.toLowerCase())) {
      throw new Error('entry fayli files ichida topilmadi.');
    }
  } else {
    for (const rawRel of filePaths) {
      const rel = String(rawRel || '').trim().replace(/\\\\/g, '/');
      if (!isSafeAppRelPath(rel)) throw new Error('Ruxsat etilmagan fayl: ' + rel);
      const target = resolveSafe(appDir, rel);
      if (!target) throw new Error('Xavfsiz bo‘lmagan yo‘l.');
      checked.push({ rel, target, content: null });
    }
  }

  const prev = state.apps.find((a) => a.slug === slug);
  const nextEnv = payload.keepExistingEnv && prev ? { ...prev.env } : {};
  if (payload.env && typeof payload.env === 'object' && !Array.isArray(payload.env)) {
    for (const [k, v] of Object.entries(payload.env)) {
      const key = String(k).trim();
      if (/^[A-Z_][A-Z0-9_]{0,63}$/.test(key) && !BLOCKED_ENV_KEYS.has(key)) {
        nextEnv[key] = String(v ?? '').slice(0, 2000);
      }
    }
  }

  stopAppProcess(slug);
  if (!diskBacked) {
    fs.rmSync(appDir, { recursive: true, force: true });
    fs.mkdirSync(appDir, { recursive: true });
    for (const f of checked) {
      fs.mkdirSync(path.dirname(f.target), { recursive: true });
      fs.writeFileSync(f.target, f.content, 'utf8');
    }
  } else {
    totalBytes = getDirTotalBytes(appDir);
    if (totalBytes > MAX_DEPLOY_BYTES) throw new Error('Hajm 3 GB (3072 MB) dan oshmasin.');
  }

  const now = new Date().toISOString();
  const isWeb = runtime.endsWith('web');
  const rec = {
    id: (prev && prev.id) || crypto.randomUUID(),
    slug,
    title: String(payload.title || slug).slice(0, 80),
    description: String(payload.description || '').slice(0, 200),
    runtime,
    entry,
    port: isWeb ? allocateAppPort(slug) : null,
    url: isWeb ? '/apps/' + slug + '/' : null,
    filesCount: checked.length,
    totalBytes,
    files: checked.map((f) => f.rel),
    env: nextEnv,
    envKeys: Object.keys(nextEnv),
    autoStart,
    status: 'stopped',
    lastError: null,
    deployedBy: actor,
    deployedAt: now,
    updatedAt: now,
    restarts: (prev && prev.restarts) || 0,
  };
  state.apps = [rec, ...state.apps.filter((a) => a.slug !== slug)];
  saveState();
  addAudit(actor, runtime + ' deploy qilindi', slug);

  if (autoStart) {
    await startAppProcess(slug, true);
  }
  return rec;
}

// Local reverse proxy for running node-web and python-web apps: /apps/:slug/*
app.use('/apps/:slug', (req, res) => {
  const slug = String(req.params.slug || '').trim().toLowerCase();
  const rec = state.apps.find((a) => a.slug === slug);
  if (!rec || !rec.runtime.endsWith('web') || !rec.port) {
    return res.status(404).send('Backend sayt topilmadi.');
  }
  if (rec.status !== 'running') {
    return res.status(502).send('Backend sayt hozir to‘xtatilgan. NodeDesk panelidan ishga tushiring.');
  }
  const targetPath = req.url || '/';
  const proxyReq = http.request({
    hostname: '127.0.0.1',
    port: rec.port,
    path: targetPath,
    method: req.method,
    headers: { ...req.headers, host: '127.0.0.1:' + rec.port, 'x-forwarded-prefix': '/apps/' + slug },
    timeout: 15000,
  }, (proxyRes) => {
    res.writeHead(proxyRes.statusCode || 502, proxyRes.headers);
    proxyRes.pipe(res, { end: true });
  });
  proxyReq.on('error', () => {
    if (!res.headersSent) res.status(502).send('Backend jarayon javob bermadi (127.0.0.1:' + rec.port + ').');
  });
  if (req.body && Object.keys(req.body).length > 0 && req.headers['content-type'] && req.headers['content-type'].includes('application/json')) {
    const raw = JSON.stringify(req.body);
    proxyReq.setHeader('content-length', Buffer.byteLength(raw));
    proxyReq.write(raw);
    proxyReq.end();
  } else {
    req.pipe(proxyReq, { end: true });
  }
});

app.get('/api/apps', (req, res) => {
  if (!getAiActor(req, 'write')) return res.status(401).json({ error: 'Yaroqli Bearer token talab qilinadi.' });
  res.json({ apps: state.apps.map(toPublicApp) });
});
app.get('/api/apps/:slug', (req, res) => {
  if (!getAiActor(req, 'write')) return res.status(401).json({ error: 'Yaroqli Bearer token talab qilinadi.' });
  const slug = String(req.params.slug || '').trim().toLowerCase();
  const rec = state.apps.find((a) => a.slug === slug);
  if (!rec) return res.status(404).json({ error: 'Ilova topilmadi.' });
  res.json({ app: toPublicApp(rec) });
});
app.post('/api/apps', async (req, res) => {
  const actor = getAiActor(req, 'write');
  if (!actor) return res.status(401).json({ error: 'Yaroqli Bearer token talab qilinadi.' });
  try {
    const rec = await deployManagedApp(req.body || {}, actor);
    res.status(201).json({ ok: true, app: toPublicApp(rec) });
  } catch (e) {
    res.status(400).json({ error: e && e.message ? String(e.message) : 'Deploy xatosi' });
  }
});
app.post('/api/apps/:slug/control', async (req, res) => {
  const actor = getAiActor(req, 'write');
  if (!actor) return res.status(401).json({ error: 'Yaroqli Bearer token talab qilinadi.' });
  const slug = String(req.params.slug || '').trim().toLowerCase();
  const action = String((req.body && req.body.action) || '').trim().toLowerCase();
  const rec = state.apps.find((a) => a.slug === slug);
  if (!rec) return res.status(404).json({ error: 'Ilova topilmadi.' });
  try {
    if (action === 'stop') {
      stopAppProcess(slug);
    } else if (action === 'start') {
      await startAppProcess(slug, false);
    } else if (action === 'restart') {
      rec.restarts = (rec.restarts || 0) + 1;
      await startAppProcess(slug, false);
    } else {
      return res.status(400).json({ error: 'action faqat start, stop yoki restart bo‘lsin.' });
    }
    addAudit(actor, 'Ilova boshqaruvi: ' + action, slug);
    res.json({ ok: true, app: toPublicApp(rec) });
  } catch (e) {
    res.status(500).json({ error: e && e.message ? String(e.message) : 'Boshqaruv xatosi' });
  }
});
app.delete('/api/apps/:slug', (req, res) => {
  const actor = getAiActor(req, 'full');
  if (!actor) return res.status(403).json({ error: 'Admin yoki deploy:full tokeni talab qilinadi.' });
  const slug = String(req.params.slug || '').trim().toLowerCase();
  stopAppProcess(slug);
  const appDir = resolveSafe(APPS_DIR, slug);
  if (appDir) fs.rmSync(appDir, { recursive: true, force: true });
  state.apps = state.apps.filter((a) => a.slug !== slug);
  appLogs.delete(slug);
  saveState();
  addAudit(actor, 'Ilova / bot o‘chirildi', slug);
  res.json({ ok: true });
});

// Streaming binary chunk upload on PC agent (supports up to 3 GB)
app.post('/api/upload/chunk', async (req, res) => {
  const actor = getAiActor(req, 'write');
  if (!actor) return res.status(401).json({ error: 'Yaroqli Bearer token talab qilinadi.' });
  const kind = String(req.query.kind || '').trim().toLowerCase();
  if (kind !== 'site' && kind !== 'app') return res.status(400).json({ error: 'kind site yoki app bo‘lsin.' });
  const slug = String(req.query.slug || '').trim().toLowerCase();
  if (!/^[a-z0-9][a-z0-9-]{1,47}$/.test(slug) || slug === 'nodedesk-monitor') return res.status(400).json({ error: 'Noto‘g‘ri slug.' });
  const relPath = String(req.query.path || '').trim().replace(/\\\\/g, '/');
  const validPath = kind === 'site'
    ? (relPath && !relPath.includes('..') && !relPath.startsWith('/') && ALLOWED_SITE_EXT.has(path.extname(relPath).toLowerCase()))
    : isSafeAppRelPath(relPath);
  if (!validPath) return res.status(400).json({ error: 'Ruxsat etilmagan fayl: ' + relPath });
  const offset = Number(req.query.offset || 0);
  if (!Number.isSafeInteger(offset) || offset < 0) return res.status(400).json({ error: 'Noto‘g‘ri offset.' });
  const chunk = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
  const baseDir = kind === 'site' ? SITES_DIR : APPS_DIR;
  const rootDir = resolveSafe(baseDir, slug);
  const targetFile = rootDir ? resolveSafe(rootDir, relPath) : null;
  if (!rootDir || !targetFile) return res.status(400).json({ error: 'Xavfsiz bo‘lmagan yo‘l.' });
  fs.mkdirSync(rootDir, { recursive: true });
  const prevSize = fs.existsSync(targetFile) ? fs.statSync(targetFile).size : 0;
  const reset = offset === 0 && (req.query.reset === '1' || req.query.reset === 'true' || !fs.existsSync(targetFile));
  const projected = getDirTotalBytes(rootDir) - prevSize + (reset ? chunk.length : Math.max(prevSize, offset + chunk.length));
  if (projected > MAX_DEPLOY_BYTES) return res.status(413).json({ error: 'Hajm 3 GB (3072 MB) dan oshmasin.' });
  fs.mkdirSync(path.dirname(targetFile), { recursive: true });
  const fd = fs.openSync(targetFile, reset ? 'w' : (fs.existsSync(targetFile) ? 'r+' : 'w'));
  try {
    if (chunk.length > 0) fs.writeSync(fd, chunk, 0, chunk.length, reset ? 0 : offset);
  } finally {
    fs.closeSync(fd);
  }
  const filesList = collectRelFiles(rootDir);
  const totalBytes = filesList.reduce((s, x) => s + x.bytes, 0);
  const complete = req.query.complete === '1' || req.query.complete === 'true';
  if (!complete) return res.json({ ok: true, slug, path: relPath, totalBytes });
  if (kind === 'site') {
    const site = { id: crypto.randomUUID(), slug, title: String(req.query.title || slug).slice(0, 80), description: String(req.query.description || '').slice(0, 200), url: '/sites/' + slug + '/', filesCount: filesList.length, totalBytes, deployedBy: actor, deployedAt: new Date().toISOString(), files: filesList.map((f) => f.rel) };
    state.sites = [site, ...state.sites.filter((s) => s.slug !== slug)];
    saveState();
    return res.status(201).json({ ok: true, site, totalBytes });
  }
  const rec = await deployManagedApp({
    slug,
    title: req.query.title || slug,
    description: req.query.description || '',
    runtime: req.query.runtime || 'python-bot',
    entry: req.query.entry || (filesList[0] && filesList[0].rel) || 'bot.py',
    autoStart: req.query.autoStart !== '0',
    diskBacked: true,
    filePaths: filesList.map((f) => f.rel),
  }, actor);
  res.status(201).json({ ok: true, app: toPublicApp(rec), totalBytes });
});

// Remote & Terminal
app.get('/api/remote', requireAdmin, (_req, res) => res.json({ services: state.services, auditLog: state.auditLog, commands: getCommandCatalog() }));
app.patch('/api/services/:id/toggle', requireAdmin, (req, res) => {
  const s = state.services.find((x) => x.id === req.params.id);
  if (!s) return res.status(404).json({ error: 'Topilmadi' });
  s.enabled = !s.enabled;
  s.lastUpdated = new Date().toISOString();
  addAudit('Administrator', s.enabled ? 'Xizmat yoqildi' : 'Xizmat to‘xtatildi', s.name);
  res.json({ service: s });
});
app.post('/api/services/:id/restart', requireAdmin, (req, res) => {
  const s = state.services.find((x) => x.id === req.params.id);
  if (!s) return res.status(404).json({ error: 'Topilmadi' });
  s.enabled = true; s.restarts += 1; s.lastUpdated = new Date().toISOString();
  addAudit('Administrator', 'Xizmat qayta yuklandi', s.name);
  res.json({ service: s });
});
app.post('/api/terminal', requireAdmin, (req, res) => {
  const raw = String((req.body && req.body.command) || '').trim();
  const cmd = (raw.split(/\\s+/)[0] || '').toLowerCase();
  const snap = buildSnapshot();
  const map = {
    help: getCommandCatalog().map((c) => c.command.padEnd(10) + ' — ' + c.description).join('\\n'),
    status: 'Server: ' + state.serverName + '\\nCPU: ' + snap.cpuPercent + '%\\nRAM: ' + formatBytes(snap.memoryUsedBytes) + ' / ' + formatBytes(snap.memoryTotalBytes) + '\\nUptime: ' + formatUptime(snap.uptimeSeconds),
    uptime: 'Ish vaqti: ' + formatUptime(snap.uptimeSeconds),
    cpu: 'Model: ' + snap.cpuModel + '\\nYadrolar: ' + snap.cpuCores + '\\nYuklanma: ' + snap.cpuPercent + '%',
    mem: 'Jami: ' + formatBytes(snap.memoryTotalBytes) + '\\nBand: ' + formatBytes(snap.memoryUsedBytes) + ' (' + snap.memoryPercent + '%)',
    disk: 'Jami: ' + formatBytes(snap.diskTotalBytes) + '\\nBo‘sh: ' + formatBytes(snap.diskFreeBytes),
    net: snap.interfaces.map((i) => i.name + ' ' + i.family + ' ' + i.address).join('\\n'),
    vpn: state.vpnPeers.length ? state.vpnPeers.map((p) => (p.enabled ? '[FAOL] ' : '[TO‘XTA] ') + p.assignedIp + ' ' + p.name).join('\\n') : 'Hali VPN qurilmalar yo‘q.',
    services: state.services.map((s) => (s.enabled ? '[FAOL] ' : '[TO‘XTA] ') + ':' + s.port + ' ' + s.name).join('\\n'),
    sites: state.sites.length ? state.sites.map((s) => s.url + ' — ' + s.title).join('\\n') : 'Hali saytlar yo‘q.',
    date: new Date().toLocaleString('uz-UZ'),
    uname: snap.platform + ' ' + snap.arch + ' · Node ' + snap.nodeVersion,
    whoami: 'administrator (mahalliy PC server)',
  };
  if (map[cmd]) {
    addAudit('Administrator', 'Masofaviy buyruq', cmd);
    return res.json({ command: raw, output: map[cmd], status: 'ok' });
  }
  res.json({ command: raw, output: 'Ruxsat etilmagan buyruq: "' + cmd + '". "help" yozing.', status: 'blocked' });
});

// Bundle info inside desktop app
app.get('/api/bundle/files', requireAdmin, (_req, res) => {
  res.json({
    files: [
      {
        path: 'setup-direct-vps.bat',
        language: 'bat',
        description: 'Haqiqiy VPS kabi to‘g‘ridan-to‘g‘ri DNS + Let’s Encrypt SSL va Windows Firewall sozlagichi',
        content: 'Ish stolingizdagi papkada setup-direct-vps.bat faylini ishga tushiring (tunnelsiz, Public IP + Caddy/Nginx HTTPS).',
        sizeBytes: 112,
      },
    ],
  });
});

// ---- Outbound Monitor Relay Agent (No router password or port forwarding needed) ----
const RELAY_FILE = path.join(DATA_DIR, 'relay.json');
let relayConfig = readJson(RELAY_FILE, { relayUrl: '', token: '', lastSyncAt: null, lastError: null });
function isAllowedRelayUrl(url) {
  try {
    const u = new URL(String(url || '').trim());
    if (u.protocol === 'https:') return true;
    if (u.protocol === 'http:' && (u.hostname === '127.0.0.1' || u.hostname === 'localhost')) return true;
    return false;
  } catch { return false; }
}
function getEffectiveRelay() {
  const envUrl = String(process.env.NODEDESK_RELAY_URL || '').trim();
  const envTok = String(process.env.NODEDESK_RELAY_TOKEN || '').trim();
  const relayUrl = (envUrl || relayConfig.relayUrl || '').replace(/\\/+$/, '');
  const token = envTok || relayConfig.token || '';
  if (!relayUrl || !token || !isAllowedRelayUrl(relayUrl)) return null;
  return { relayUrl, token };
}
app.get('/api/relay/config', requireAdmin, (_req, res) => {
  const eff = getEffectiveRelay();
  res.json({
    configured: Boolean(eff),
    relayUrl: eff ? eff.relayUrl : (relayConfig.relayUrl || ''),
    tokenPrefix: eff ? eff.token.slice(0, 14) + '...' : '',
    lastSyncAt: relayConfig.lastSyncAt || null,
    lastError: relayConfig.lastError || null,
  });
});
app.post('/api/relay/config', requireAdmin, (req, res) => {
  const relayUrl = String((req.body && req.body.relayUrl) || '').trim().replace(/\\/+$/, '');
  const token = String((req.body && req.body.token) || '').trim();
  if (!isAllowedRelayUrl(relayUrl)) {
    return res.status(400).json({ error: 'Faqat https:// Monitor URL (yoki localhost) kiriting.' });
  }
  if (!token.startsWith('nd_live_') && token.length < 16) {
    return res.status(400).json({ error: 'Yaroqli nd_live_ AI deploy tokenini kiriting.' });
  }
  relayConfig = { relayUrl, token, lastSyncAt: null, lastError: null };
  writeJson(RELAY_FILE, relayConfig);
  addAudit('Administrator', 'Monitor Relay ulanishi saqlandi', relayUrl);
  res.json({ ok: true, configured: true, relayUrl, tokenPrefix: token.slice(0, 14) + '...' });
});
async function notifyRelayOffline(eff) {
  if (!eff) return;
  try {
    await fetch(eff.relayUrl + '/api/relay/offline', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + eff.token, 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(1500),
      body: JSON.stringify({ reason: 'pc-shutdown' }),
    });
  } catch {}
}
app.delete('/api/relay/config', requireAdmin, (_req, res) => {
  const prev = getEffectiveRelay();
  relayConfig = { relayUrl: '', token: '', lastSyncAt: null, lastError: null };
  writeJson(RELAY_FILE, relayConfig);
  if (prev) notifyRelayOffline(prev);
  res.json({ ok: true });
});

let relayBusy = false;
async function runRelaySync() {
  if (relayBusy) return;
  const eff = getEffectiveRelay();
  if (!eff) return;
  relayBusy = true;
  try {
    const snap = buildSnapshot();
    const headers = { Authorization: 'Bearer ' + eff.token, 'Content-Type': 'application/json' };
    await fetch(eff.relayUrl + '/api/relay/heartbeat', {
      method: 'POST',
      headers,
      signal: AbortSignal.timeout(5000),
      body: JSON.stringify({
        hostname: snap.hostname,
        platform: snap.platform,
        arch: snap.arch,
        nodeVersion: snap.nodeVersion,
        cpuModel: snap.cpuModel,
        cpuCores: snap.cpuCores,
        uptimeSeconds: snap.uptimeSeconds,
        cpuPercent: snap.cpuPercent,
        memoryPercent: snap.memoryPercent,
        memoryTotalBytes: snap.memoryTotalBytes,
        memoryUsedBytes: snap.memoryUsedBytes,
        memoryFreeBytes: snap.memoryFreeBytes,
        diskPercent: snap.diskPercent,
        diskTotalBytes: snap.diskTotalBytes,
        diskUsedBytes: snap.diskUsedBytes,
        diskFreeBytes: snap.diskFreeBytes,
        interfaces: snap.interfaces,
        localUrl: 'http://127.0.0.1:' + PORT,
        appsStatus: state.apps.map((a) => ({
          slug: a.slug,
          status: a.status,
          port: a.port || null,
          restarts: a.restarts || 0,
          lastError: a.lastError || null,
          logs: (appLogs.get(a.slug) || []).slice(-120),
        })),
      }),
    });
    const pullRes = await fetch(eff.relayUrl + '/api/relay/pull?limit=5', {
      headers: { Authorization: 'Bearer ' + eff.token },
      signal: AbortSignal.timeout(8000),
    });
    if (!pullRes.ok) throw new Error('Relay pull HTTP ' + pullRes.status);
    const data = await pullRes.json();
    const jobs = Array.isArray(data.jobs) ? data.jobs : [];
    async function downloadRelayBlob(kind, slug, relPath, destPath) {
      const url = eff.relayUrl + '/api/relay/blob?kind=' + encodeURIComponent(kind) + '&slug=' + encodeURIComponent(slug) + '&path=' + encodeURIComponent(relPath);
      const r = await fetch(url, { headers: { Authorization: 'Bearer ' + eff.token } });
      if (!r.ok || !r.body) throw new Error('Blob yuklash xatosi HTTP ' + r.status);
      fs.mkdirSync(path.dirname(destPath), { recursive: true });
      await pipeline(Readable.fromWeb(r.body), fs.createWriteStream(destPath));
    }
    for (const job of jobs) {
      let ok = false;
      let errMsg = null;
      let localUrl = null;
      try {
        const slug = String(job.slug || '').trim().toLowerCase();
        if (!/^[a-z0-9][a-z0-9-]{1,47}$/.test(slug) || slug === 'nodedesk-monitor') {
          throw new Error('Noto‘g‘ri yoki himoyalangan slug.');
        }
        if (job.type === 'app-deploy') {
          if (job.diskBacked && Array.isArray(job.filePaths)) {
            const appDir = resolveSafe(APPS_DIR, slug);
            if (!appDir) throw new Error('Xavfsiz bo‘lmagan katalog.');
            stopAppProcess(slug);
            fs.rmSync(appDir, { recursive: true, force: true });
            fs.mkdirSync(appDir, { recursive: true });
            for (const rel of job.filePaths) {
              if (!isSafeAppRelPath(rel)) throw new Error('Ruxsat etilmagan fayl: ' + rel);
              const target = resolveSafe(appDir, rel);
              if (!target) throw new Error('Xavfsiz bo‘lmagan yo‘l.');
              await downloadRelayBlob('app', slug, rel, target);
            }
          }
          const rec = await deployManagedApp(job, 'Monitor Relay (AI)');
          localUrl = rec.url ? 'http://127.0.0.1:' + PORT + rec.url : null;
          ok = true;
        } else if (job.type === 'app-delete') {
          stopAppProcess(slug);
          const appDir = resolveSafe(APPS_DIR, slug);
          if (appDir) fs.rmSync(appDir, { recursive: true, force: true });
          state.apps = state.apps.filter((a) => a.slug !== slug);
          appLogs.delete(slug);
          saveState();
          addAudit('Monitor Relay', 'Backend ilova / bot o‘chirildi', slug);
          ok = true;
        } else if (job.type === 'app-control') {
          const act = String(job.action || '').trim().toLowerCase();
          if (act === 'stop') {
            stopAppProcess(slug);
          } else if (act === 'start') {
            await startAppProcess(slug, false);
          } else if (act === 'restart') {
            const rec = state.apps.find((a) => a.slug === slug);
            if (rec) rec.restarts = (rec.restarts || 0) + 1;
            await startAppProcess(slug, false);
          } else {
            throw new Error('Noto‘g‘ri boshqaruv buyrug‘i: ' + act);
          }
          addAudit('Monitor Relay', 'Ilova boshqaruvi: ' + act, slug);
          ok = true;
        } else {
          const siteDir = resolveSafe(SITES_DIR, slug);
          if (!siteDir) throw new Error('Xavfsiz bo‘lmagan katalog.');
          if (job.type === 'delete') {
            fs.rmSync(siteDir, { recursive: true, force: true });
            state.sites = state.sites.filter((s) => s.slug !== slug);
            addAudit('Monitor Relay', 'Sayt o‘chirildi (sinxron)', slug);
            ok = true;
          } else if (job.diskBacked && Array.isArray(job.filePaths)) {
            if (!job.filePaths.length) throw new Error('Fayllar ro‘yxati bo‘sh.');
            fs.rmSync(siteDir, { recursive: true, force: true });
            fs.mkdirSync(siteDir, { recursive: true });
            let totalBytes = 0;
            for (const rel of job.filePaths) {
              const ext = path.extname(String(rel || '')).toLowerCase();
              if (!ALLOWED_SITE_EXT.has(ext)) throw new Error('Ruxsat etilmagan fayl: ' + ext);
              const target = resolveSafe(siteDir, rel);
              if (!target) throw new Error('Xavfsiz bo‘lmagan yo‘l.');
              await downloadRelayBlob('site', slug, rel, target);
              totalBytes += fs.statSync(target).size;
            }
            const site = {
              id: crypto.randomUUID(),
              slug,
              title: String(job.title || slug).slice(0, 80),
              description: String(job.description || '').slice(0, 200),
              url: '/sites/' + slug + '/',
              filesCount: job.filePaths.length,
              totalBytes,
              deployedBy: 'Monitor Relay (AI)',
              deployedAt: new Date().toISOString(),
              files: job.filePaths,
            };
            state.sites = [site, ...state.sites.filter((s) => s.slug !== slug)];
            addAudit('Monitor Relay', 'Katta sayt avtomatik sinxronlandi', site.url);
            localUrl = 'http://127.0.0.1:' + PORT + site.url;
            ok = true;
          } else {
            const files = Array.isArray(job.files) ? job.files : [];
            if (!files.length) throw new Error('Fayllar ro‘yxati bo‘sh.');
            const checked = [];
            let totalBytes = 0;
            for (const f of files) {
              const rel = String((f && f.path) || '').trim();
              const ext = path.extname(rel).toLowerCase();
              if (!ALLOWED_SITE_EXT.has(ext)) throw new Error('Ruxsat etilmagan fayl: ' + ext);
              const target = resolveSafe(siteDir, rel);
              if (!target) throw new Error('Xavfsiz bo‘lmagan yo‘l.');
              const content = String((f && f.content) || '');
              totalBytes += Buffer.byteLength(content, 'utf8');
              if (totalBytes > MAX_DEPLOY_BYTES) throw new Error('Sayt hajmi 3 GB dan oshmasin.');
              checked.push({ rel, target, content });
            }
            fs.rmSync(siteDir, { recursive: true, force: true });
            fs.mkdirSync(siteDir, { recursive: true });
            for (const f of checked) {
              fs.mkdirSync(path.dirname(f.target), { recursive: true });
              fs.writeFileSync(f.target, f.content, 'utf8');
            }
            const site = {
              id: crypto.randomUUID(),
              slug,
              title: String(job.title || slug).slice(0, 80),
              description: String(job.description || '').slice(0, 200),
              url: '/sites/' + slug + '/',
              filesCount: checked.length,
              totalBytes,
              deployedBy: 'Monitor Relay (AI)',
              deployedAt: new Date().toISOString(),
              files: checked.map((f) => f.rel),
            };
            state.sites = [site, ...state.sites.filter((s) => s.slug !== slug)];
            addAudit('Monitor Relay', 'Sayt avtomatik sinxronlandi', site.url);
            localUrl = 'http://127.0.0.1:' + PORT + site.url;
            ok = true;
          }
        }
      } catch (e) {
        errMsg = e && e.message ? String(e.message).slice(0, 180) : 'Sinxronizatsiya xatosi';
      }
      await fetch(eff.relayUrl + '/api/relay/ack', {
        method: 'POST',
        headers,
        signal: AbortSignal.timeout(5000),
        body: JSON.stringify({ jobId: job.id, status: ok ? 'synced' : 'failed', localUrl, error: errMsg }),
      }).catch(() => undefined);
    }
    relayConfig.lastSyncAt = new Date().toISOString();
    relayConfig.lastError = null;
  } catch (e) {
    relayConfig.lastError = e && e.message ? String(e.message).slice(0, 160) : 'Ulanish xatosi';
  } finally {
    relayBusy = false;
  }
}
setInterval(runRelaySync, 4000).unref();
setTimeout(runRelaySync, 1500).unref();

// Auto-start managed Node.js/Python apps & bots on agent boot
setTimeout(() => {
  for (const a of state.apps) {
    if (a.autoStart) startAppProcess(a.slug, false).catch(() => undefined);
  }
}, 2000).unref();

function cleanupAllApps() {
  for (const [slug, child] of appProcs.entries()) {
    try { child.kill('SIGTERM'); } catch {}
    appProcs.delete(slug);
  }
}
async function gracefulShutdown() {
  const eff = getEffectiveRelay();
  cleanupAllApps();
  await notifyRelayOffline(eff);
  process.exit(0);
}
process.on('SIGTERM', () => { gracefulShutdown(); });
process.on('SIGINT', () => { gracefulShutdown(); });
process.on('exit', cleanupAllApps);

// Never return SPA HTML for unknown API routes
app.all('/api/*', (_req, res) => {
  res.status(404).json({
    error: 'Bu API bo‘limi mahalliy PC ilovasida mavjud emas. Yangi .exe ZIP yoki Android .apk ni asosiy Render panelidan yuklab oling.',
  });
});

// Serve THIS exact NodeDesk React dashboard
app.use(express.static(PUBLIC_DIR));
app.get('*', (_req, res) => {
  const idx = path.join(PUBLIC_DIR, 'index.html');
  if (fs.existsSync(idx)) return res.sendFile(idx);
  res.type('html').send('<h1>NodeDesk PC Server ishlamoqda</h1><p>public/index.html topilmadi.</p>');
});

app.listen(PORT, HOST, () => {
  console.log('NodeDesk PC Server ishga tushdi: http://127.0.0.1:' + PORT + ' (tarmoq: 0.0.0.0:' + PORT + ')');
});
`;

  const buildBat = `@echo off
setlocal EnableExtensions
chcp 65001 >nul
cd /d "%~dp0"

echo ============================================
echo   NodeDesk Windows EXE Yig'ish Skripti
echo ============================================
echo.

set "NODE_EXE="
for /f "delims=" %%I in ('where node 2^>nul') do call :set_node "%%I"
if not defined NODE_EXE if exist "C:\\Program Files\\nodejs\\node.exe" set "NODE_EXE=C:\\Program Files\\nodejs\\node.exe"
if not defined NODE_EXE if exist "C:\\Program Files (x86)\\nodejs\\node.exe" set "NODE_EXE=C:\\Program Files (x86)\\nodejs\\node.exe"
if not defined NODE_EXE goto :no_node

for %%I in ("%NODE_EXE%") do set "NODE_DIR=%%~dpI"
set "PATH=%NODE_DIR%;%PATH%"
echo Node.js topildi: %NODE_EXE%

rem Barcha npm, Electron va temp keshlarni shu papka ichiga yo'naltirish
set "CACHE_DIR=%~dp0.build-cache"
if not exist "%CACHE_DIR%\\npm-cache" mkdir "%CACHE_DIR%\\npm-cache" 2>nul
if not exist "%CACHE_DIR%\\npm-global" mkdir "%CACHE_DIR%\\npm-global" 2>nul
if not exist "%CACHE_DIR%\\tmp" mkdir "%CACHE_DIR%\\tmp" 2>nul
if not exist "%CACHE_DIR%\\appdata" mkdir "%CACHE_DIR%\\appdata" 2>nul
if not exist "%CACHE_DIR%\\localappdata" mkdir "%CACHE_DIR%\\localappdata" 2>nul
if not exist "%CACHE_DIR%\\electron-cache" mkdir "%CACHE_DIR%\\electron-cache" 2>nul
if not exist "%CACHE_DIR%\\electron-builder-cache" mkdir "%CACHE_DIR%\\electron-builder-cache" 2>nul

if not exist "%CACHE_DIR%\\npm-cache" goto :no_write

set "APPDATA=%CACHE_DIR%\\appdata"
set "LOCALAPPDATA=%CACHE_DIR%\\localappdata"
set "TEMP=%CACHE_DIR%\\tmp"
set "TMP=%CACHE_DIR%\\tmp"
set "NPM_CONFIG_CACHE=%CACHE_DIR%\\npm-cache"
set "NPM_CONFIG_PREFIX=%CACHE_DIR%\\npm-global"
set "NPM_CONFIG_USERCONFIG=%CACHE_DIR%\\.npmrc"
set "NPM_CONFIG_UPDATE_NOTIFIER=false"
set "ELECTRON_CACHE=%CACHE_DIR%\\electron-cache"
set "ELECTRON_BUILDER_CACHE=%CACHE_DIR%\\electron-builder-cache"
set "CSC_IDENTITY_AUTO_DISCOVERY=false"
set "WIN_CSC_LINK="
set "NODE_OPTIONS=--preserve-symlinks --preserve-symlinks-main"

set "NPM_CLI=%NODE_DIR%node_modules\\npm\\bin\\npm-cli.js"
if exist "%NPM_CLI%" goto :run_with_cli
goto :run_with_cmd

:set_node
if not defined NODE_EXE set "NODE_EXE=%~1"
exit /b 0

:run_with_cli
echo.
echo [1/3] Bog'liqliklar o'rnatilmoqda...
"%NODE_EXE%" --preserve-symlinks --preserve-symlinks-main "%NPM_CLI%" install --no-audit --no-fund
if errorlevel 1 goto :fail_install

echo.
echo [2/3] Windows EXE fayl yaratilmoqda...
"%NODE_EXE%" --preserve-symlinks --preserve-symlinks-main "%NPM_CLI%" run dist
if errorlevel 1 goto :fail_build
goto :verify_exe

:run_with_cmd
echo.
echo [1/3] Bog'liqliklar o'rnatilmoqda...
call "%NODE_DIR%npm.cmd" install --no-audit --no-fund
if errorlevel 1 goto :fail_install

echo.
echo [2/3] Windows EXE fayl yaratilmoqda...
call "%NODE_DIR%npm.cmd" run dist
if errorlevel 1 goto :fail_build
goto :verify_exe

:verify_exe
if exist "%~dp0dist\\NodeDesk-Server.exe" goto :create_shortcut
if exist "%~dp0dist\\*.exe" goto :create_shortcut
echo.
echo [XATO] Skript tugadi, lekin dist papkasida .exe fayl topilmadi!
pause
exit /b 1

:create_shortcut
echo.
echo [3/3] Ish stoliga NodeDesk yorlig'i va iconi yaratilmoqda...
powershell -NoProfile -ExecutionPolicy Bypass -Command "$ws = New-Object -ComObject WScript.Shell; $desk = [Environment]::GetFolderPath('Desktop'); $s = $ws.CreateShortcut((Join-Path $desk 'NodeDesk.lnk')); $s.TargetPath = '%~dp0dist\\NodeDesk-Server.exe'; $s.WorkingDirectory = '%~dp0dist'; $s.IconLocation = '%~dp0assets\\icon.ico'; $s.Description = 'NodeDesk Shaxsiy PC Server'; $s.Save()"
echo.
echo [TAYYOR] NodeDesk-Server.exe yaratildi va Ish stoliga iconi qo'yildi!
echo Tunnelsiz, haqiqiy VPS kabi to'g'ridan-to'g'ri HTTPS uchun: setup-direct-vps.bat ni ishga tushiring.
explorer "%~dp0dist"
pause
exit /b 0

:no_node
echo [XATO] Node.js topilmadi! Avval https://nodejs.org saytidan LTS versiyasini o'rnating.
pause
exit /b 1

:no_write
echo [XATO] "%~dp0" papkasiga yozish huquqi yo'q!
echo ZIP arxivni C:\\NodeDesk kabi oddiy papkaga chiqarib qayta ishga tushiring.
pause
exit /b 1

:fail_install
echo.
echo [XATO] npm install bajarilmadi. Internet va antivirus sozlamalarini tekshiring.
pause
exit /b 1

:fail_build
echo.
echo [XATO] electron-builder xatolik berdi. Yuqoridagi xato matnini yuboring.
pause
exit /b 1
`;

  const caddyfile = buildCaddyfile(effectiveDomain, 4080);
  const nginxConf = buildNginxConfig(effectiveDomain, 4080);

  const setupDirectVpsBat = `@echo off
setlocal EnableExtensions
chcp 65001 >nul
cd /d "%~dp0"

echo ============================================
echo   NodeDesk — To'g'ridan-to'g'ri VPS (Tunnelsiz)
echo   Real Public IP + DNS + Let's Encrypt HTTPS
echo ============================================
echo.

powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0setup-direct-vps.ps1"
if errorlevel 1 goto :failed
echo.
pause
exit /b 0

:failed
echo.
echo [XATO] To'g'ridan-to'g'ri VPS sozlash to'xtadi. Xato matnini tekshiring.
pause
exit /b 1
`;

  const setupDirectVpsPs1 = `# NodeDesk — Haqiqiy VPS kabi to'g'ridan-to'g'ri internetga chiqish (Tunnelsiz)
# Reverse Proxy: Caddy (avtomatik Let's Encrypt TLS/HTTPS) -> 127.0.0.1:4080
param(
  [string]$Domain = "${effectiveDomain}"
)

$ErrorActionPreference = "Stop"

Write-Host "=== 1. Domen va IP tekshiruvi ===" -ForegroundColor Cyan
$inputDomain = Read-Host "Domen nomingizni kiriting [$Domain]"
if (-not [string]::IsNullOrWhiteSpace($inputDomain)) {
  $Domain = $inputDomain.Trim().ToLower()
}

if ($Domain -notmatch '^[a-z0-9][a-z0-9.-]*\\.[a-z]{2,24}$') {
  throw "Domen nomi noto'g'ri formatda. Masalan: server.example.uz"
}

$localIps = Get-NetIPAddress -AddressFamily IPv4 -ErrorAction SilentlyContinue |
  Where-Object { $_.IPAddress -notlike '127.*' -and $_.IPAddress -notlike '169.254.*' } |
  Select-Object -ExpandProperty IPAddress
$localIp = if ($localIps) { ($localIps | Select-Object -First 1) } else { "192.168.1.X" }

$publicIp = $null
try {
  $publicIp = (Invoke-RestMethod -Uri "https://api.ipify.org?format=json" -TimeoutSec 6).ip
} catch {
  Write-Warning "Tashqi Public IP aniqlanmadi. Internet ulanishini tekshiring."
}

Write-Host "Ichki LAN IP:  $localIp"
Write-Host "Tashqi IP:     $publicIp"

if ($publicIp -match '^100\\.(6[4-9]|[7-9]\\d|1[01]\\d|12[0-7])\\.') {
  Write-Warning "OGOHLANTIRISH: Sizning internet provayderingiz CGNAT (umumiy IP) ishlatmoqda."
  Write-Warning "Haqiqiy VPS kabi tunnelsiz kirish uchun provayderdan Dedicated/Static Public IPv4 oling."
}

Write-Host ""
Write-Host "=== 2. DNS A yozuvini tekshirish ===" -ForegroundColor Cyan
try {
  $dnsRecords = Resolve-DnsName -Name $Domain -Type A -ErrorAction Stop | Where-Object { $_.Type -eq 'A' } | Select-Object -ExpandProperty IPAddress
  Write-Host "$Domain -> $($dnsRecords -join ', ')"
  if ($publicIp -and ($dnsRecords -contains $publicIp)) {
    Write-Host "[OK] DNS A yozuvi kompyuteringizning Public IP manziliga to'g'ri yo'naltirilgan." -ForegroundColor Green
  } else {
    Write-Warning "DNS A yozuvi hali $publicIp manziliga yo'naltirilmagan!"
    Write-Host "Domen panelingizda qo'shing:  A  |  $Domain  |  $publicIp" -ForegroundColor Yellow
  }
} catch {
  Write-Warning "DNS A yozuvi topilmadi. Domen panelingizda qo'shing:  A  |  $Domain  |  $publicIp"
}

Write-Host ""
Write-Host "=== 3. Windows Firewall portlarini ochish ===" -ForegroundColor Cyan
$isAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
if ($isAdmin) {
  New-NetFirewallRule -DisplayName "NodeDesk HTTP (80)" -Direction Inbound -LocalPort 80 -Protocol TCP -Action Allow -ErrorAction SilentlyContinue | Out-Null
  New-NetFirewallRule -DisplayName "NodeDesk HTTPS (443)" -Direction Inbound -LocalPort 443 -Protocol TCP -Action Allow -ErrorAction SilentlyContinue | Out-Null
  New-NetFirewallRule -DisplayName "NodeDesk WireGuard VPN (${serverConfig.listenPort})" -Direction Inbound -LocalPort ${serverConfig.listenPort} -Protocol UDP -Action Allow -ErrorAction SilentlyContinue | Out-Null
  Write-Host "[OK] Windows Firewall qoidalari qo'shildi (80/TCP, 443/TCP, ${serverConfig.listenPort}/UDP)." -ForegroundColor Green
} else {
  Write-Warning "Portlarni avtomatik ochish uchun skriptni 'Administrator sifatida ishga tushirish' orqali oching."
}

Write-Host ""
Write-Host "=== 4. Router Port Forwarding (Bir marta sozlanadi) ===" -ForegroundColor Cyan
Write-Host "Routeringiz sozlamalarida quyidagi portlarni $localIp manziliga yo'naltiring:"
Write-Host "  - 80/TCP              -> $localIp : 80   (Let's Encrypt SSL sertifikat)"
Write-Host "  - 443/TCP             -> $localIp : 443  (Asosiy HTTPS sayt & API)"
Write-Host "  - ${serverConfig.listenPort}/UDP           -> $localIp : ${serverConfig.listenPort} (WireGuard VPN)"

Write-Host ""
Write-Host "=== 5. Caddy Reverse Proxy + Let's Encrypt SSL ===" -ForegroundColor Cyan
$caddyFileContent = @"
$Domain {
    encode zstd gzip

    header {
        Strict-Transport-Security "max-age=31536000; includeSubDomains; preload"
        X-Content-Type-Options "nosniff"
        Referrer-Policy "no-referrer"
        -Server
    }

    reverse_proxy 127.0.0.1:4080 {
        header_up Host {host}
        header_up X-Real-IP {remote_host}
        header_up X-Forwarded-Proto {scheme}
    }
}
"@
[System.IO.File]::WriteAllText((Join-Path $PSScriptRoot "Caddyfile"), $caddyFileContent, (New-Object System.Text.UTF8Encoding($false)))

$caddyExe = Join-Path $PSScriptRoot "caddy.exe"
if (-not (Test-Path $caddyExe)) {
  Write-Host "Rasmiy Caddy serveri yuklab olinmoqda..." -ForegroundColor Yellow
  Invoke-WebRequest -Uri "https://caddyserver.com/api/download?os=windows&arch=amd64" -OutFile $caddyExe
}

Write-Host "HTTPS server ishga tushirilmoqda: https://$Domain" -ForegroundColor Green
Write-Host "Eslatma: NodeDesk-Server.exe fonda ishlab turishi kerak (127.0.0.1:4080)."
& $caddyExe run --config (Join-Path $PSScriptRoot "Caddyfile")
`;

  const installPs1 = `# NodeDesk PC Server — Windows tizim bilan avto-ishga tushirish skripti
$ErrorActionPreference = "Stop"
$Action = New-ScheduledTaskAction -Execute "node.exe" -Argument "$PSScriptRoot\\agent\\server.js"
$Trigger = New-ScheduledTaskTrigger -AtLogOn
$Settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -RestartCount 3
Register-ScheduledTask -TaskName "NodeDeskPCServer" -Action $Action -Trigger $Trigger -Settings $Settings -Description "NodeDesk shaxsiy PC server agenti" -Force
Write-Host "NodeDesk PC Server Windows avto-yuklanishga qo'shildi." -ForegroundColor Green
`;

  const wgConf = `# NodeDesk WireGuard Server konfiguratsiyasi
[Interface]
Address = ${serverConfig.serverIp}/24
ListenPort = ${serverConfig.listenPort}
PrivateKey = <SERVER_MAXFIY_KALITI>
MTU = ${serverConfig.mtu}
# PublicKey (mijozlar uchun): ${serverConfig.publicKey}
`;

  const readmeUz = `# NodeDesk — Windows PC Desktop (.exe) va Haqiqiy VPS Tizimi (Tunnelsiz)

Ushbu arxiv ichida **shu aynan NodeDesk monitoring sayti** (\`public/\`), haqiqiy **NodeDesk iconi** (\`assets/icon.ico\`), Electron desktop oynasi va **tunnelsiz haqiqiy VPS ulanish konfiguratsiyasi** (\`Caddyfile\`, \`nginx-server.conf\`, \`setup-direct-vps.bat\`) mavjud. Monitoring saytining o'zi ham shu serverda \`/\` manziliga deploy qilingan (\`NodeDesk Server Monitor\`).

## 1. Windows .exe va Desktop icon yaratish
1. Arxivni \`C:\\NodeDesk\` papkasiga chiqaring.
2. **Node.js LTS** (https://nodejs.org) o'rnatilganiga ishonch hosil qiling.
3. \`build-exe.bat\` faylini ikki marta bosing.
4. Yakunlangach:
   - \`dist\\NodeDesk-Server.exe\` tayyor bo'ladi.
   - Windows **Ish stolida (Desktop)** **NodeDesk** iconi avtomatik paydo bo'ladi.
   - Uni ochganingizda **shu aynan NodeDesk monitoring sayti** ochiladi va o'z kompyuteringizning haqiqiy CPU, RAM, disk va IP ma'lumotlarini ko'rsatadi.

## 2. Fonda uzluksiz ishlash va avto-ishga tushish
- **Oynani yopsangiz server to'xtamaydi:** X tugmasi oynani Windows **System Tray** (soat yonidagi icon) ga yashiradi; server va monitoring sayti fonda ishlashda davom etadi.
- **Avtomatik tiklanish:** Agar fon server jarayoni kutilmaganda to'xtab qolsa, u 2 soniyada avtomatik qayta ishga tushadi.
- **Windows bilan birga yoqilish:** Tray iconi ustiga o'ng klik -> **Windows yoqilganda fonda ishga tushirish** belgisini yoqing (oynasiz, \`--hidden\` rejimida fonda ochiladi).

## 3. Router parolisiz AI Deploy (Monitor Relay — Tavsiya!)
Agar Wi-Fi / router parolingiz bo'lmasa va port \`80\`/\`443\` ni ocha olmasangiz:
1. Ochiq **NodeDesk Monitor** saytingizning **AI Deploy** bo'limidan \`nd_live_...\` token yarating.
2. \`NodeDesk-Server.exe\` ichidagi **AI Deploy -> Monitor Relay** oynasiga (yoki \`%USERPROFILE%\\.nodedesk\\relay.json\` fayliga) Monitor saytining HTTPS manzili va tokenni kiriting.
3. Endi istalgan AI saytni **Monitor sayti** orqali deploy qiladi, sizning PC esa har 4 soniyada o'zi chiqib uni \`~/.nodedesk/sites/<slug>/\` papkasiga avtomatik sinxronlab oladi (router paroli va port ochish shart emas!).

## 3.1. Backendli saytlar va Botlar (Node.js / Python) + Avto-zaxira (Failover)
- **Qo'llab-quvvatlanadigan turlar:** \`node-web\`, \`python-web\`, \`node-bot\`, \`python-bot\`.
- **Ishga tushirish joyi:** Asosiy rejimda kod o'zingizning Windows kompyuteringizdagi \`~/.nodedesk/apps/<slug>/\` papkasida \`shell: false\` rejimida ishlaydi.
- **Render Avto-zaxira (Failover):** Agar kompyuteringiz o'chib qolsa yoki tarmoqdan uzilsa, Render serveri ilova va botlarni avtomatik o'zida (\`/apps/<slug>/\`) ishga tushiradi; PC qayta ulanganda Render zaxira nusxasini to'xtatib, boshqaruvni PC ga qaytaradi (botlarda dublikat polling bo'lmaydi).
- **Web backendlar:** Avtomatik ichki port (\`4200–4999\`) ajratiladi va \`/apps/<slug>/\` manziliga proksi qilinadi.
- **Python botlar:** Kompyuteringizda Python 3 o'rnatilgan bo'lishi kerak (\`python\`, \`py -3\` yoki \`python3\` avtomatik aniqlanadi).

## 4. Istalgan joydan tunnelsiz kirish (Haqiqiy VPS standarti)
Haqiqiy VPS serverlari tunnel ishlatmaydi — ular to'g'ridan-to'g'ri **Static Public IPv4 + DNS A yozuvi + Port Forwarding + Reverse Proxy (Caddy yoki Nginx) + Let's Encrypt SSL** dan foydalanadi:
1. Internet provayderingizdan **oq/statik Public IPv4** manzil ulang (CGNAT bo'lsa tashqaridan to'g'ridan-to'g'ri ulanib bo'lmaydi).
2. Domen panelingizda \`A\` yozuvini qo'shing: \`${effectiveDomain}\` -> \`<SIZNING_PUBLIC_IP>\`.
3. Router sozlamalarida (Port Forwarding) quyidagi portlarni kompyuteringizning ichki LAN IP manziliga yo'naltiring:
   - \`80/TCP\` -> HTTP va Let's Encrypt SSL tekshiruvi
   - \`443/TCP\` -> Shifrlangan HTTPS trafik (Caddy / Nginx)
   - \`${serverConfig.listenPort}/UDP\` -> WireGuard VPN ulanishi
4. \`setup-direct-vps.bat\` faylini **Administrator sifatida** ishga tushiring — u DNS, Public IP, Windows Firewall va rasmiy **Caddy** reverse proxy (avtomatik Let's Encrypt HTTPS sertifikati bilan) ni sozlaydi.
5. Shuningdek, agar **Nginx + Certbot** ishlatsangiz, tayyor \`nginx-server.conf\` fayli ham qo'shilgan.

> Xavfsizlik: Server \`0.0.0.0:4080\` da ishlagani uchun birinchi ochilishda kuchli administrator parolini o'rnating. Parol \`scrypt\` bilan xeshlanadi, barcha API so'rovlar Bearer token bilan himoyalanadi.
`;

  const entries: Array<{ path: string; language: string; description: string; content: string }> = [
    {
      path: 'build-exe.bat',
      language: 'bat',
      description: 'Windows .exe yaratadi va Ish stoliga NodeDesk iconini qo‘yadi',
      content: buildBat,
    },
    {
      path: 'setup-direct-vps.bat',
      language: 'bat',
      description: 'Tunnelsiz haqiqiy VPS (Public IP + DNS + Firewall + Caddy SSL) ishga tushirgichi',
      content: setupDirectVpsBat,
    },
    {
      path: 'setup-direct-vps.ps1',
      language: 'powershell',
      description: 'DNS tekshiruvi, CGNAT aniqlash, Firewall (80/443/51820) va Caddy Let’s Encrypt skripti',
      content: setupDirectVpsPs1,
    },
    {
      path: 'Caddyfile',
      language: 'caddy',
      description: 'Haqiqiy VPS Reverse Proxy va avtomatik Let’s Encrypt HTTPS konfiguratsiyasi',
      content: caddyfile,
    },
    {
      path: 'nginx-server.conf',
      language: 'nginx',
      description: 'Nginx + Certbot (Let’s Encrypt) uchun muqobil VPS konfiguratsiyasi',
      content: nginxConf,
    },
    {
      path: 'package.json',
      language: 'json',
      description: 'Electron, icon.ico va portable .exe yig‘ish sozlamalari',
      content: packageJson,
    },
    {
      path: 'electron/main.js',
      language: 'javascript',
      description: 'Shu NodeDesk dashboardini ochuvchi oyna, tray va Desktop shortcut moduli',
      content: electronMain,
    },
    {
      path: 'agent/server.js',
      language: 'javascript',
      description: 'To‘liq mahalliy PC server API, Public IP/DNS diagnostikasi va dashboard hostingi',
      content: agentServer,
    },
    {
      path: 'install-service.ps1',
      language: 'powershell',
      description: 'Windows yoqilganda serverni avtomatik ishga tushirish skripti',
      content: installPs1,
    },
    {
      path: 'wireguard-server.conf',
      language: 'ini',
      description: 'WireGuard VPN server konfiguratsiya namunasi',
      content: wgConf,
    },
    {
      path: 'README-UZ.md',
      language: 'markdown',
      description: 'Desktop icon, .exe yig‘ish va tunnelsiz VPS sozlash qo‘llanmasi',
      content: readmeUz,
    },
  ];

  return entries.map((entry) => ({
    ...entry,
    sizeBytes: Buffer.byteLength(entry.content, 'utf8'),
  }));
}

export async function generateExeBundleZip(
  serverConfig: VpnServerConfig,
  serverName: string,
  domainOverride?: string,
): Promise<Buffer> {
  const zip = new JSZip();
  const files = buildExeBundleFiles(serverConfig, serverName, domainOverride);
  for (const file of files) {
    const content =
      file.path.endsWith('.bat') || file.path.endsWith('.ps1')
        ? file.content.replace(/\r?\n/g, '\r\n')
        : file.content;
    zip.file(file.path, content);
  }

  // Real branded NodeDesk icons for Windows Desktop shortcut, .exe & System Tray
  zip.file('assets/icon.png', generateNodeDeskIconPng(256));
  zip.file('assets/icon.ico', generateNodeDeskIconIco());

  // Bundle THIS exact built React dashboard inside public/ so the .exe opens the real dashboard
  const distDir = path.resolve(process.cwd(), 'dist');
  const distFiles: Array<{ rel: string; data: Buffer }> = [];
  collectDistFiles(distDir, distDir, distFiles);
  for (const asset of distFiles) {
    zip.file(`public/${asset.rel}`, asset.data);
  }

  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}
