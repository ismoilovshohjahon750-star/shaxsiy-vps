import type { VpnPeer, VpnServerConfig } from './types';

export function validateSlug(slug: string): boolean {
  if (typeof slug !== 'string') return false;
  return /^[a-z0-9][a-z0-9-]{1,47}$/.test(slug.trim());
}

export function sanitizeSlug(input: string): string {
  return input
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
}

export const MAX_DEPLOY_BYTES = 3 * 1024 * 1024 * 1024; // 3 GB

const ALLOWED_EXTENSIONS = new Set([
  '.html',
  '.htm',
  '.css',
  '.js',
  '.mjs',
  '.json',
  '.svg',
  '.txt',
  '.md',
  '.xml',
  '.csv',
  '.png',
  '.jpg',
  '.jpeg',
  '.webp',
  '.gif',
  '.ico',
  '.woff',
  '.woff2',
  '.ttf',
  '.mp4',
  '.webm',
  '.mp3',
  '.wav',
  '.pdf',
  '.wasm',
  '.zip',
  '.gz',
]);

export function validateRelativeAssetPath(filePath: string): boolean {
  if (typeof filePath !== 'string') return false;
  const trimmed = filePath.trim();
  if (!trimmed || trimmed.length > 160) return false;
  if (trimmed.startsWith('/') || trimmed.startsWith('\\')) return false;
  if (trimmed.includes('..') || trimmed.includes('\0') || trimmed.includes(':')) {
    return false;
  }
  const normalized = trimmed.replace(/\\/g, '/');
  if (!/^[a-zA-Z0-9._/-]+$/.test(normalized)) return false;
  const parts = normalized.split('/');
  if (parts.some((part) => !part || part === '.' || part === '..')) return false;
  const dotIdx = normalized.lastIndexOf('.');
  if (dotIdx === -1) return false;
  const ext = normalized.slice(dotIdx).toLowerCase();
  return ALLOWED_EXTENSIONS.has(ext);
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const idx = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const value = bytes / Math.pow(1024, idx);
  return `${value >= 100 ? value.toFixed(0) : value >= 10 ? value.toFixed(1) : value.toFixed(2)} ${units[idx]}`;
}

export function formatUptime(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const days = Math.floor(safe / 86400);
  const hours = Math.floor((safe % 86400) / 3600);
  const minutes = Math.floor((safe % 3600) / 60);
  if (days > 0) return `${days} kun ${hours} soat ${minutes} daq`;
  if (hours > 0) return `${hours} soat ${minutes} daq`;
  return `${minutes} daq ${safe % 60} son`;
}

export function evaluateAlertLevel(
  cpuPercent: number,
  memoryPercent: number,
  diskPercent: number,
): 'normal' | 'warning' | 'critical' {
  const peak = Math.max(cpuPercent, memoryPercent, diskPercent);
  if (peak >= 90) return 'critical';
  if (peak >= 75) return 'warning';
  return 'normal';
}

export function calculateNetworkRateKbps(
  prevBytes: number,
  nextBytes: number,
  elapsedMs: number,
): number {
  if (elapsedMs <= 0 || nextBytes < prevBytes) return 0;
  const deltaBits = (nextBytes - prevBytes) * 8;
  return Number((deltaBits / (elapsedMs / 1000) / 1000).toFixed(1));
}

export function formatWireGuardClientConfig(
  peer: Pick<VpnPeer, 'name' | 'assignedIp' | 'presharedKey' | 'allowedIps'>,
  server: Pick<VpnServerConfig, 'endpoint' | 'listenPort' | 'dns' | 'publicKey' | 'mtu'>,
  clientPrivateKeyPlaceholder = '<SIZNING_MAXFIY_KALITINGIZ>',
): string {
  return [
    `# NodeDesk WireGuard VPN konfiguratsiyasi — ${peer.name}`,
    `[Interface]`,
    `PrivateKey = ${clientPrivateKeyPlaceholder}`,
    `Address = ${peer.assignedIp}/32`,
    `DNS = ${server.dns}`,
    `MTU = ${server.mtu}`,
    ``,
    `[Peer]`,
    `PublicKey = ${server.publicKey}`,
    `PresharedKey = ${peer.presharedKey}`,
    `AllowedIPs = ${peer.allowedIps}`,
    `Endpoint = ${server.endpoint}:${server.listenPort}`,
    `PersistentKeepalive = 25`,
  ].join('\n');
}

export function generateAiDeployPrompt(
  baseUrl: string,
  tokenPlaceholder: string,
  slugHint = 'mening-saytim',
): string {
  const cleanBase = baseUrl.replace(/\/+$/, '');
  return [
    `Quyidagi shaxsiy VPS serverimga (NodeDesk) statik veb-saytni deploy qil.`,
    ``,
    `Server manzili: ${cleanBase}`,
    `Deploy endpoint: POST ${cleanBase}/api/deploy`,
    `Avtorizatsiya header: Authorization: Bearer ${tokenPlaceholder}`,
    `Content-Type: application/json`,
    ``,
    `JSON tana formati:`,
    `{`,
    `  "slug": "${slugHint}",`,
    `  "title": "Sayt nomi",`,
    `  "description": "Qisqa tavsif",`,
    `  "files": [`,
    `    { "path": "index.html", "content": "<!doctype html>..." },`,
    `    { "path": "style.css", "content": "body { margin: 0; }" },`,
    `    { "path": "app.js", "content": "console.log('tayyor');" }`,
    `  ]`,
    `}`,
    ``,
    `Qoidalar:`,
    `- "slug" faqat kichik lotin harflar, raqam va chiziqchadan iborat bo'lsin.`,
    `- Faqat ruxsat etilgan fayllar (.html, .css, .js, .json, .svg, .txt, .md) yuborilsin.`,
    `- Javobda qaytgan "url" manzilini menga taqdim et.`,
  ].join('\n');
}

export function getSafeCommandCatalog(): Array<{ command: string; description: string }> {
  return [
    { command: 'help', description: 'Mavjud xavfsiz server buyruqlari ro‘yxatini ko‘rsatish' },
    { command: 'status', description: 'Server holati, CPU, RAM va disk qisqa xulosasi' },
    { command: 'uptime', description: 'Server ishlab turgan vaqt (uptime)' },
    { command: 'cpu', description: 'Protsessor modeli, yadrolar va yuklanma' },
    { command: 'mem', description: 'Operativ xotira (RAM) sarfi' },
    { command: 'disk', description: 'Disk hajmi va bo‘sh joy' },
    { command: 'net', description: 'Tarmoq interfeyslari va IP manzillar' },
    { command: 'vpn', description: 'Faol WireGuard VPN foydalanuvchilari' },
    { command: 'services', description: 'Server xizmatlari va portlar holati' },
    { command: 'sites', description: 'AI Deploy orqali joylangan saytlar' },
    { command: 'date', description: 'Serverning joriy vaqti' },
    { command: 'uname', description: 'Operatsion tizim va arxitektura' },
    { command: 'whoami', description: 'Joriy boshqaruv sessiyasi' },
    { command: 'clear', description: 'Konsol oynasini tozalash' },
  ];
}

export function validateDomainName(domain: string): boolean {
  if (typeof domain !== 'string') return false;
  const trimmed = domain.trim().toLowerCase();
  if (!trimmed || trimmed.length > 180) return false;
  if (!trimmed.includes('.')) return false;
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(trimmed)) return false;
  const labels = trimmed.split('.');
  if (labels.length < 2) return false;
  const tld = labels[labels.length - 1];
  if (!/^[a-z]{2,24}$/.test(tld)) return false;
  return labels.every(
    (label) =>
      label.length >= 1 &&
      label.length <= 63 &&
      /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/.test(label),
  );
}

export function classifyIpv4(ip: string): 'public' | 'private' | 'cgnat' | 'loopback' | 'invalid' {
  if (typeof ip !== 'string') return 'invalid';
  const parts = ip.trim().split('.');
  if (parts.length !== 4) return 'invalid';
  const octets = parts.map((p) => (/^\d+$/.test(p) ? Number(p) : -1));
  if (octets.some((n) => n < 0 || n > 255)) return 'invalid';
  const [a, b] = octets;
  if (a === 127) return 'loopback';
  if (a === 10) return 'private';
  if (a === 172 && b >= 16 && b <= 31) return 'private';
  if (a === 192 && b === 168) return 'private';
  if (a === 169 && b === 254) return 'private';
  if (a === 100 && b >= 64 && b <= 127) return 'cgnat';
  if (a === 0 || a >= 224) return 'invalid';
  return 'public';
}

export function buildCaddyfile(domain: string, upstreamPort = 4080): string {
  const safeDomain = validateDomainName(domain)
    ? domain.trim().toLowerCase()
    : 'server.sizning-domen.uz';
  const safePort = Number.isInteger(upstreamPort) && upstreamPort > 0 && upstreamPort < 65536
    ? upstreamPort
    : 4080;

  return `# NodeDesk — Haqiqiy VPS Reverse Proxy va Avtomatik Let's Encrypt SSL (Tunnelsiz)
# DNS A yozuvini shu kompyuterning tashqi Public IP manziliga yo'naltiring:
#   ${safeDomain}  ->  A  ->  <SIZNING_PUBLIC_IP>
# Router port forwarding:
#   80/TCP  -> <PC_LAN_IP>:80  (Let's Encrypt SSL tekshiruvi va HTTPS yo'naltirish)
#   443/TCP -> <PC_LAN_IP>:443 (Shifrlangan HTTPS trafik)

${safeDomain} {
    encode zstd gzip

    header {
        Strict-Transport-Security "max-age=31536000; includeSubDomains; preload"
        X-Content-Type-Options "nosniff"
        Referrer-Policy "no-referrer"
        -Server
    }

    reverse_proxy 127.0.0.1:${safePort} {
        header_up Host {host}
        header_up X-Real-IP {remote_host}
        header_up X-Forwarded-Proto {scheme}
    }
}
`;
}

export function buildNginxConfig(domain: string, upstreamPort = 4080): string {
  const safeDomain = validateDomainName(domain)
    ? domain.trim().toLowerCase()
    : 'server.sizning-domen.uz';
  const safePort = Number.isInteger(upstreamPort) && upstreamPort > 0 && upstreamPort < 65536
    ? upstreamPort
    : 4080;

  return `# NodeDesk — Nginx + Certbot (Let's Encrypt) HTTPS konfiguratsiyasi (Tunnelsiz)
# Certbot buyrug'i: certbot --nginx -d ${safeDomain}

server {
    listen 80;
    listen [::]:80;
    server_name ${safeDomain};
    return 301 https://$host$request_uri;
}

server {
    listen 443 ssl http2;
    listen [::]:443 ssl http2;
    server_name ${safeDomain};

    ssl_certificate     /etc/letsencrypt/live/${safeDomain}/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/${safeDomain}/privkey.pem;
    ssl_protocols       TLSv1.2 TLSv1.3;
    ssl_ciphers         HIGH:!aNULL:!MD5;

    add_header Strict-Transport-Security "max-age=31536000; includeSubDomains" always;
    add_header X-Content-Type-Options "nosniff" always;
    add_header Referrer-Policy "no-referrer" always;

    client_max_body_size 3072m;

    location / {
        proxy_pass http://127.0.0.1:${safePort};
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
    }
}
`;
}

const VALID_APP_RUNTIMES = new Set(['node-web', 'node-bot', 'python-web', 'python-bot']);

export function validateAppRuntime(
  runtime: string,
): runtime is 'node-web' | 'node-bot' | 'python-web' | 'python-bot' {
  return typeof runtime === 'string' && VALID_APP_RUNTIMES.has(runtime.trim());
}

const ALLOWED_APP_EXTENSIONS = new Set([
  '.js',
  '.mjs',
  '.cjs',
  '.ts',
  '.json',
  '.py',
  '.txt',
  '.md',
  '.html',
  '.htm',
  '.css',
  '.svg',
  '.xml',
  '.csv',
  '.yml',
  '.yaml',
  '.toml',
  '.sql',
  '.example',
  '.png',
  '.jpg',
  '.jpeg',
  '.webp',
  '.gif',
  '.ico',
  '.woff2',
  '.mp4',
  '.webm',
  '.mp3',
  '.wav',
  '.pdf',
  '.wasm',
  '.db',
  '.sqlite',
  '.sqlite3',
  '.bin',
  '.pkl',
  '.onnx',
  '.zip',
  '.gz',
]);

export function validateRelativeAppPath(filePath: string): boolean {
  if (typeof filePath !== 'string') return false;
  const trimmed = filePath.trim();
  if (!trimmed || trimmed.length > 160) return false;
  if (trimmed.startsWith('/') || trimmed.startsWith('\\')) return false;
  if (trimmed.includes('..') || trimmed.includes('\0') || trimmed.includes(':')) {
    return false;
  }
  const normalized = trimmed.replace(/\\/g, '/');
  if (!/^[a-zA-Z0-9._/-]+$/.test(normalized)) return false;
  const parts = normalized.split('/');
  if (parts.some((part) => !part || part === '.' || part === '..')) return false;
  const baseName = parts[parts.length - 1];
  if (baseName.toLowerCase() === 'dockerfile' || baseName.toLowerCase() === '.env.example') {
    return true;
  }
  const dotIdx = baseName.lastIndexOf('.');
  if (dotIdx === -1) return false;
  const ext = baseName.slice(dotIdx).toLowerCase();
  return ALLOWED_APP_EXTENSIONS.has(ext);
}

export function validateEnvKey(key: string): boolean {
  return typeof key === 'string' && /^[A-Z_][A-Z0-9_]{0,63}$/.test(key.trim());
}

export function parseEnvText(text: string): Record<string, string> {
  const result: Record<string, string> = {};
  if (typeof text !== 'string') return result;
  const lines = text.split(/\r?\n/);
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eqIdx = line.indexOf('=');
    if (eqIdx === -1) continue;
    const key = line.slice(0, eqIdx).trim();
    if (!validateEnvKey(key)) continue;
    let value = line.slice(eqIdx + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (value.length <= 2000) {
      result[key] = value;
    }
  }
  return result;
}

export function generateAiAppDeployPrompt(
  baseUrl: string,
  tokenPlaceholder: string,
  runtime: 'node-web' | 'node-bot' | 'python-web' | 'python-bot' = 'python-bot',
  slugHint = 'mening-botim',
): string {
  const cleanBase = baseUrl.replace(/\/+$/, '');
  const isPython = runtime.startsWith('python');
  const isWeb = runtime.endsWith('web');
  const entry = isPython ? (isWeb ? 'app.py' : 'bot.py') : (isWeb ? 'index.js' : 'bot.js');
  const sampleFile = isPython
    ? isWeb
      ? 'import os\nfrom http.server import BaseHTTPRequestHandler, HTTPServer\n...'
      : 'import os, urllib.request, json, time\nTOKEN = os.environ["BOT_TOKEN"]\n...'
    : isWeb
      ? "import http from 'node:http';\nconst port = Number(process.env.PORT || 4200);\n..."
      : 'const token = process.env.BOT_TOKEN;\n// Telegram Bot API polling...';

  return [
    `Quyidagi shaxsiy VPS serverimga (NodeDesk) ${runtime} ilovasini/botini deploy qil.`,
    ``,
    `Server manzili: ${cleanBase}`,
    `Deploy endpoint: POST ${cleanBase}/api/apps`,
    `Avtorizatsiya header: Authorization: Bearer ${tokenPlaceholder}`,
    `Content-Type: application/json`,
    ``,
    `JSON tana formati:`,
    `{`,
    `  "slug": "${slugHint}",`,
    `  "title": "${isWeb ? 'Backend Saytim' : 'Telegram Botim'}",`,
    `  "description": "Qisqa tavsif",`,
    `  "runtime": "${runtime}",`,
    `  "entry": "${entry}",`,
    `  "autoStart": true,`,
    `  "env": {${isWeb ? '' : '\n    "BOT_TOKEN": "<SIZNING_BOT_TOKEN>"\n  '}},`,
    `  "files": [`,
    `    { "path": "${entry}", "content": ${JSON.stringify(sampleFile)} }${isPython ? ',\n    { "path": "requirements.txt", "content": "" }' : ',\n    { "path": "package.json", "content": "{\\"type\\":\\"module\\"}" }'}`,
    `  ]`,
    `}`,
    ``,
    `Qoidalar:`,
    `- "runtime" qiymati: "node-web", "node-bot", "python-web" yoki "python-bot".`,
    `- "entry" fayli "files" ichida bo'lishi shart.`,
    `- Web ilovalar process.env.PORT / os.environ["PORT"] portida va 127.0.0.1 hostida tinglasin.`,
    `- Server avtomatik Windows PC agentga sinxronlaydi va fonda ishga tushiradi.`,
  ].join('\n');
}

export function generateUniversalAiPrompt(
  baseUrl: string,
  tokenPlaceholder: string,
  slugHint = 'mening-loyiham',
): string {
  const cleanBase = baseUrl.replace(/\/+$/, '');
  return [
    `Quyidagi shaxsiy NodeDesk VPS serverimga statik sayt, Node.js/Python backend yoki bot deploy qila olasan.`,
    ``,
    `Server manzili: ${cleanBase}`,
    `Avtorizatsiya header (barcha so‘rovlarga): Authorization: Bearer ${tokenPlaceholder}`,
    `To‘liq API hujjati: ${cleanBase}/api/ai/manifest  (yoki ${cleanBase}/llms.txt)`,
    ``,
    `1) Statik sayt (HTML/CSS/JS) joylash:`,
    `   POST ${cleanBase}/api/deploy`,
    `   { "slug": "${slugHint}", "title": "Sayt", "files": [{ "path": "index.html", "content": "<!doctype html>..." }] }`,
    `   Ko‘rish: ${cleanBase}/sites/${slugHint}/`,
    ``,
    `2) Backend sayt yoki bot (node-web | node-bot | python-web | python-bot) joylash:`,
    `   POST ${cleanBase}/api/apps`,
    `   {`,
    `     "slug": "${slugHint}",`,
    `     "title": "Ilova / Bot",`,
    `     "runtime": "python-bot",`,
    `     "entry": "bot.py",`,
    `     "autoStart": true,`,
    `     "failoverEnabled": true,`,
    `     "env": { "BOT_TOKEN": "<TOKEN>" },`,
    `     "files": [{ "path": "bot.py", "content": "..." }]`,
    `   }`,
    ``,
    `3) Holat va loglarni tekshirish (AI o‘zi xatoni ko‘rib tuzatishi uchun):`,
    `   GET ${cleanBase}/api/apps`,
    `   GET ${cleanBase}/api/apps/${slugHint}`,
    `   GET ${cleanBase}/api/deploy/sites`,
    ``,
    `4) Ishga tushirish / to‘xtatish / qayta yuklash / zaxira (Render failover):`,
    `   POST ${cleanBase}/api/apps/${slugHint}/control   { "action": "start" | "stop" | "restart" }`,
    `   PATCH ${cleanBase}/api/apps/${slugHint}/failover { "failoverEnabled": true }`,
    ``,
    `5) O‘chirish (faqat deploy:full token bilan):`,
    `   DELETE ${cleanBase}/api/apps/${slugHint}`,
    `   DELETE ${cleanBase}/api/deploy/sites/${slugHint}`,
    ``,
    `Qoidalar:`,
    `- slug: faqat kichik lotin harflar, raqam va chiziqcha (2–48 belgi).`,
    `- Maksimal umumiy hajm: 3 GB (256 MB gacha JSON, undan kattasi uchun POST ${cleanBase}/api/upload/chunk?kind=app|site&slug=...&path=...&offset=0).`,
    `- Backend web ilovalar PORT (process.env.PORT / os.environ["PORT"]) va 127.0.0.1 hostida ishlasin.`,
    `- Deploy natijasida qaytgan URL yoki holat/log natijasini menga yozib ber.`,
  ].join('\n');
}

export function buildLlmsTxt(baseUrl: string): string {
  const cleanBase = baseUrl.replace(/\/+$/, '');
  return [
    `# NodeDesk Personal VPS & Bot Host — AI Deploy API`,
    ``,
    `Base URL: ${cleanBase}`,
    `Authentication: Header \`Authorization: Bearer <nd_live_token>\``,
    `Machine-readable manifest: ${cleanBase}/api/ai/manifest`,
    ``,
    `## Endpoints`,
    `- GET   /api/ai/manifest            (public) Full JSON API spec`,
    `- GET   /api/deploy/sites           (Bearer) List deployed static sites`,
    `- POST  /api/deploy                 (Bearer) Deploy static site (requires index.html; max 200 files / 3 GB total, JSON up to 256 MB)`,
    `- POST  /api/upload/chunk           (Bearer) Stream binary chunk (application/octet-stream, max 32 MB/chunk) up to 3 GB total`,
    `- DELETE /api/deploy/sites/:slug    (Bearer deploy:full) Delete a static site`,
    `- GET   /api/apps                   (Bearer) List backend apps & bots (secrets masked)`,
    `- GET   /api/apps/:slug             (Bearer) Get single app/bot status and last 120 log lines`,
    `- POST  /api/apps                   (Bearer) Deploy node-web, node-bot, python-web, or python-bot (max 200 files / 3 GB total)`,
    `- POST  /api/apps/:slug/control     (Bearer) Body: {"action":"start"|"stop"|"restart"}`,
    `- PATCH /api/apps/:slug/failover    (Bearer) Body: {"failoverEnabled":true|false}`,
    `- DELETE /api/apps/:slug           (Bearer deploy:full) Delete an app or bot`,
    ``,
    `## Runtimes`,
    `- node-web   (HTTP backend, listens on HOST=127.0.0.1 and PORT env var, proxied at /apps/:slug/)`,
    `- python-web (HTTP backend, listens on HOST=127.0.0.1 and PORT env var, proxied at /apps/:slug/)`,
    `- node-bot   (Background Node.js bot/worker)`,
    `- python-bot (Background Python 3 bot/worker)`,
    ``,
    `## Security & Failover`,
    `- Uploaded backend/bot code runs primarily on the owner's Windows PC agent with shell: false; if PC goes offline and failoverEnabled is true, Render runs it safely inside .data/apps/<slug>/ and hands control back when PC reconnects.`,
    `- Secret env var values are never returned by GET endpoints.`,
  ].join('\n');
}

