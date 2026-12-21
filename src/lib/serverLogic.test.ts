import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildCaddyfile,
  buildNginxConfig,
  calculateNetworkRateKbps,
  classifyIpv4,
  evaluateAlertLevel,
  formatBytes,
  formatUptime,
  formatWireGuardClientConfig,
  generateAiAppDeployPrompt,
  generateAiDeployPrompt,
  generateUniversalAiPrompt,
  buildLlmsTxt,
  MAX_DEPLOY_BYTES,
  parseEnvText,
  sanitizeSlug,
  validateAppRuntime,
  validateDomainName,
  validateEnvKey,
  validateRelativeAppPath,
  validateRelativeAssetPath,
  validateSlug,
} from './serverLogic';

test('validateSlug accepts clean slugs and rejects unsafe values', () => {
  assert.equal(validateSlug('demo-portfolio'), true);
  assert.equal(validateSlug('my-site-2026'), true);
  assert.equal(validateSlug('../etc'), false);
  assert.equal(validateSlug('UPPERCASE'), false);
  assert.equal(validateSlug('a'), false);
  assert.equal(validateSlug('hello world'), false);
});

test('sanitizeSlug normalizes Uzbek/mixed names cleanly', () => {
  assert.equal(sanitizeSlug('Mening Yangi Saytim!'), 'mening-yangi-saytim');
  assert.equal(sanitizeSlug('  ___Test 123___ '), 'test-123');
});

test('validateRelativeAssetPath allows safe web files and blocks traversal', () => {
  assert.equal(validateRelativeAssetPath('index.html'), true);
  assert.equal(validateRelativeAssetPath('assets/app.js'), true);
  assert.equal(validateRelativeAssetPath('styles/main.css'), true);
  assert.equal(validateRelativeAssetPath('../secret.html'), false);
  assert.equal(validateRelativeAssetPath('/etc/passwd'), false);
  assert.equal(validateRelativeAssetPath('shell.exe'), false);
  assert.equal(validateRelativeAssetPath('C:\\Windows\\win.ini'), false);
});

test('formatBytes and formatUptime return human-readable strings', () => {
  assert.equal(formatBytes(0), '0 B');
  assert.equal(formatBytes(1024), '1.00 KB');
  assert.equal(formatBytes(1024 * 1024 * 5), '5.00 MB');
  assert.equal(formatUptime(95), '1 daq 35 son');
  assert.equal(formatUptime(3665), '1 soat 1 daq');
  assert.equal(formatUptime(90060), '1 kun 1 soat 1 daq');
});

test('evaluateAlertLevel classifies server load accurately', () => {
  assert.equal(evaluateAlertLevel(30, 50, 40), 'normal');
  assert.equal(evaluateAlertLevel(76, 50, 40), 'warning');
  assert.equal(evaluateAlertLevel(20, 91, 40), 'critical');
});

test('calculateNetworkRateKbps computes accurate bitrate', () => {
  assert.equal(calculateNetworkRateKbps(1000, 2000, 1000), 8);
  assert.equal(calculateNetworkRateKbps(2000, 1000, 1000), 0);
  assert.equal(calculateNetworkRateKbps(0, 1000, 0), 0);
});

test('formatWireGuardClientConfig generates valid INI sections', () => {
  const conf = formatWireGuardClientConfig(
    {
      name: 'Noutbuk',
      assignedIp: '10.8.0.2',
      presharedKey: 'PSK_SAMPLE',
      allowedIps: '10.8.0.0/24',
    },
    {
      endpoint: 'vpn.example.uz',
      listenPort: 51820,
      dns: '1.1.1.1',
      publicKey: 'PUB_KEY',
      mtu: 1420,
    },
  );
  assert.ok(conf.includes('[Interface]'));
  assert.ok(conf.includes('Address = 10.8.0.2/32'));
  assert.ok(conf.includes('[Peer]'));
  assert.ok(conf.includes('Endpoint = vpn.example.uz:51820'));
  assert.ok(conf.includes('PresharedKey = PSK_SAMPLE'));
});

test('generateAiDeployPrompt embeds endpoint and bearer token placeholder', () => {
  const prompt = generateAiDeployPrompt('https://my-vps.uz/', 'nd_live_abc', 'portfolio');
  assert.ok(prompt.includes('POST https://my-vps.uz/api/deploy'));
  assert.ok(prompt.includes('Authorization: Bearer nd_live_abc'));
  assert.ok(prompt.includes('"slug": "portfolio"'));
});

test('validateDomainName allows real FQDNs and rejects URLs, IPs, or injection', () => {
  assert.equal(validateDomainName('server.example.uz'), true);
  assert.equal(validateDomainName('pc-vps.my-domain.com'), true);
  assert.equal(validateDomainName('https://example.uz'), false);
  assert.equal(validateDomainName('192.168.1.1'), false);
  assert.equal(validateDomainName('localhost'), false);
  assert.equal(validateDomainName('evil.com\nrespond 200'), false);
});

test('classifyIpv4 distinguishes public, private, cgnat, loopback, and invalid', () => {
  assert.equal(classifyIpv4('84.54.72.10'), 'public');
  assert.equal(classifyIpv4('192.168.1.15'), 'private');
  assert.equal(classifyIpv4('10.0.0.5'), 'private');
  assert.equal(classifyIpv4('172.20.1.2'), 'private');
  assert.equal(classifyIpv4('100.64.12.34'), 'cgnat');
  assert.equal(classifyIpv4('127.0.0.1'), 'loopback');
  assert.equal(classifyIpv4('not-an-ip'), 'invalid');
});

test('buildCaddyfile and buildNginxConfig sanitize invalid domains and proxy to 127.0.0.1', () => {
  const caddy = buildCaddyfile('vps.example.uz', 4080);
  assert.ok(caddy.includes('vps.example.uz {'));
  assert.ok(caddy.includes('reverse_proxy 127.0.0.1:4080'));
  assert.ok(caddy.includes('Strict-Transport-Security'));

  const injected = buildCaddyfile('evil.com\n { }', 4080);
  assert.ok(injected.includes('server.sizning-domen.uz {'));
  assert.ok(!injected.includes('evil.com'));

  const nginx = buildNginxConfig('vps.example.uz', 4080);
  assert.ok(nginx.includes('server_name vps.example.uz;'));
  assert.ok(nginx.includes('proxy_pass http://127.0.0.1:4080;'));
  assert.ok(nginx.includes('/etc/letsencrypt/live/vps.example.uz/fullchain.pem'));
});

test('validateAppRuntime and validateRelativeAppPath allow Node.js/Python backends and bots safely', () => {
  assert.equal(validateAppRuntime('node-web'), true);
  assert.equal(validateAppRuntime('node-bot'), true);
  assert.equal(validateAppRuntime('python-web'), true);
  assert.equal(validateAppRuntime('python-bot'), true);
  assert.equal(validateAppRuntime('bash-exec'), false);

  assert.equal(validateRelativeAppPath('index.js'), true);
  assert.equal(validateRelativeAppPath('bot.py'), true);
  assert.equal(validateRelativeAppPath('src/routes/api.mjs'), true);
  assert.equal(validateRelativeAppPath('requirements.txt'), true);
  assert.equal(validateRelativeAppPath('package.json'), true);
  assert.equal(validateRelativeAppPath('.env.example'), true);
  assert.equal(validateRelativeAppPath('../escape.py'), false);
  assert.equal(validateRelativeAppPath('/etc/passwd'), false);
  assert.equal(validateRelativeAppPath('malware.exe'), false);
});

test('parseEnvText and validateEnvKey parse safe KEY=VALUE pairs', () => {
  assert.equal(validateEnvKey('BOT_TOKEN'), true);
  assert.equal(validateEnvKey('API_KEY_2'), true);
  assert.equal(validateEnvKey('lowercase'), false);
  assert.equal(validateEnvKey('BAD KEY'), false);

  const parsed = parseEnvText('# Comment\nBOT_TOKEN="123:abc"\nAPI_MODE=prod\nbad=skip\nEMPTY=\n');
  assert.deepEqual(parsed, {
    BOT_TOKEN: '123:abc',
    API_MODE: 'prod',
    EMPTY: '',
  });
});

test('generateAiAppDeployPrompt targets /api/apps with chosen runtime', () => {
  const prompt = generateAiAppDeployPrompt('https://vps.cloudbot.uz/', 'nd_live_xyz', 'python-bot', 'my-bot');
  assert.ok(prompt.includes('POST https://vps.cloudbot.uz/api/apps'));
  assert.ok(prompt.includes('"runtime": "python-bot"'));
  assert.ok(prompt.includes('"entry": "bot.py"'));
  assert.ok(prompt.includes('Authorization: Bearer nd_live_xyz'));
});

test('generateUniversalAiPrompt and buildLlmsTxt expose full AI deploy surface', () => {
  const prompt = generateUniversalAiPrompt('https://vps.cloudbot.uz/', 'nd_live_all', 'shop');
  assert.ok(prompt.includes('POST https://vps.cloudbot.uz/api/deploy'));
  assert.ok(prompt.includes('POST https://vps.cloudbot.uz/api/apps'));
  assert.ok(prompt.includes('GET https://vps.cloudbot.uz/api/apps/shop'));
  assert.ok(prompt.includes('POST https://vps.cloudbot.uz/api/apps/shop/control'));
  assert.ok(prompt.includes('/api/ai/manifest'));
  assert.ok(prompt.includes('Authorization: Bearer nd_live_all'));

  const llms = buildLlmsTxt('https://vps.cloudbot.uz/');
  assert.ok(llms.includes('/api/deploy'));
  assert.ok(llms.includes('/api/upload/chunk'));
  assert.ok(llms.includes('3 GB'));
  assert.ok(llms.includes('/api/apps/:slug/control'));
  assert.ok(llms.includes('python-bot'));
  assert.ok(llms.includes('shell: false'));
  assert.equal(MAX_DEPLOY_BYTES, 3 * 1024 * 1024 * 1024);
  assert.ok(buildNginxConfig('vps.example.uz', 4080).includes('client_max_body_size 3072m;'));
  assert.equal(validateRelativeAssetPath('video/intro.mp4'), true);
  assert.equal(validateRelativeAppPath('data/bot.sqlite3'), true);
});
