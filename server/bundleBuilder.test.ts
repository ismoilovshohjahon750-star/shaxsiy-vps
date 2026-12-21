import test from 'node:test';
import assert from 'node:assert/strict';
import JSZip from 'jszip';
import { buildExeBundleFiles, generateExeBundleZip } from './bundleBuilder';

const sampleServer = {
  endpoint: 'vpn.example.uz',
  listenPort: 51820,
  subnet: '10.8.0.0/24',
  serverIp: '10.8.0.1',
  dns: '1.1.1.1',
  publicKey: 'PUB_KEY',
  mtu: 1420,
};

test('build-exe.bat creates Desktop icon, avoids AppData EPERM and cmd.exe syntax traps', () => {
  const files = buildExeBundleFiles(sampleServer, 'NodeDesk Test');

  const bat = files.find((f) => f.path === 'build-exe.bat');
  assert.ok(bat, 'build-exe.bat must be included');
  assert.ok(bat.content.includes('cd /d "%~dp0"'));
  assert.ok(bat.content.includes('--preserve-symlinks'));
  assert.ok(bat.content.includes('NPM_CONFIG_CACHE='));
  assert.ok(bat.content.includes('APPDATA=%CACHE_DIR%\\appdata'));
  assert.ok(bat.content.includes('LOCALAPPDATA=%CACHE_DIR%\\localappdata'));
  assert.ok(bat.content.includes('CSC_IDENTITY_AUTO_DISCOVERY=false'));
  assert.ok(bat.content.includes('NodeDesk.lnk'));
  assert.ok(bat.content.includes('assets\\icon.ico'));

  const lines = bat.content.split('\n').map((l) => l.trim());
  for (const line of lines) {
    if (line.toLowerCase().startsWith('if ') || line.toLowerCase().startsWith('for ')) {
      assert.ok(!line.endsWith('('), `Avoid multi-line batch block: ${line}`);
    }
  }

  // Confirm zero tunnel / cloudflared artifacts exist
  assert.equal(files.find((f) => f.path === 'start-remote-tunnel.bat'), undefined);
  for (const f of files) {
    assert.ok(!/cloudflared|trycloudflare/i.test(f.content), `Tunnel reference found in ${f.path}`);
  }

  const directBat = files.find((f) => f.path === 'setup-direct-vps.bat');
  assert.ok(directBat, 'setup-direct-vps.bat must be included');
  assert.ok(directBat.content.includes('setup-direct-vps.ps1'));
  for (const line of directBat.content.split('\n').map((l) => l.trim())) {
    if (line.toLowerCase().startsWith('if ') || line.toLowerCase().startsWith('for ')) {
      assert.ok(!line.endsWith('('), `Avoid multi-line batch block: ${line}`);
    }
  }

  const directPs1 = files.find((f) => f.path === 'setup-direct-vps.ps1');
  assert.ok(directPs1, 'setup-direct-vps.ps1 must be included');
  assert.ok(directPs1.content.includes('New-NetFirewallRule'));
  assert.ok(directPs1.content.includes('Resolve-DnsName'));
  assert.ok(directPs1.content.includes('caddy.exe'));

  const caddyFile = files.find((f) => f.path === 'Caddyfile');
  assert.ok(caddyFile && caddyFile.content.includes('reverse_proxy 127.0.0.1:4080'));

  const nginxFile = files.find((f) => f.path === 'nginx-server.conf');
  assert.ok(nginxFile && nginxFile.content.includes('proxy_pass http://127.0.0.1:4080;'));

  const pkgFile = files.find((f) => f.path === 'package.json');
  assert.ok(pkgFile);
  const pkg = JSON.parse(pkgFile.content);
  assert.equal(pkg.build.asar, false);
  assert.equal(pkg.build.win.signAndEditExecutable, false);
  assert.equal(pkg.build.win.icon, 'assets/icon.ico');
  assert.equal(pkg.build.win.target[0].target, 'portable');
  assert.ok(pkg.build.files.includes('public/**/*'));
  assert.ok(pkg.build.files.includes('assets/**/*'));

  const agentFile = files.find((f) => f.path === 'agent/server.js');
  assert.ok(agentFile);
  assert.ok(agentFile.content.includes("const HOST = process.env.HOST || '0.0.0.0';"));
  assert.ok(agentFile.content.includes('/api/system/metrics'));
  assert.ok(agentFile.content.includes('/api/auth/claim'));
  assert.ok(agentFile.content.includes('/api/network/public-info'));
  assert.ok(agentFile.content.includes('/api/network/dns-check'));
  assert.ok(agentFile.content.includes('/api/relay/config'));
  assert.ok(agentFile.content.includes('/api/relay/pull'));
  assert.ok(agentFile.content.includes('runRelaySync'));
  assert.ok(agentFile.content.includes('express.static(PUBLIC_DIR)'));
  assert.ok(agentFile.content.includes("slug: 'nodedesk-monitor'"));
  assert.ok(agentFile.content.includes("req.params.slug === 'nodedesk-monitor'"));
  assert.ok(agentFile.content.includes('/api/apps'));
  assert.ok(agentFile.content.includes("/apps/:slug"));
  assert.ok(agentFile.content.includes('shell: false'));
  assert.ok(agentFile.content.includes('app-deploy'));
  assert.ok(agentFile.content.includes('app-control'));
  assert.ok(agentFile.content.includes('app-delete'));
  assert.ok(agentFile.content.includes('appsStatus'));
  assert.ok(agentFile.content.includes('detectPythonCommand'));
  assert.ok(agentFile.content.includes('spawn('));
  assert.ok(agentFile.content.includes('/api/ai/manifest'));
  assert.ok(agentFile.content.includes('/llms.txt'));
  assert.ok(agentFile.content.includes('/api/deploy/sites'));
  assert.ok(agentFile.content.includes('getAiActor'));
  assert.ok(agentFile.content.includes('deploy:full'));
  assert.ok(agentFile.content.includes('/api/relay/offline'));
  assert.ok(agentFile.content.includes('notifyRelayOffline'));
  assert.ok(agentFile.content.includes('/api/upload/chunk'));
  assert.ok(agentFile.content.includes('3 * 1024 * 1024 * 1024'));

  const electronFile = files.find((f) => f.path === 'electron/main.js');
  assert.ok(electronFile);
  assert.ok(electronFile.content.includes('--hidden'));
  assert.ok(electronFile.content.includes('setLoginItemSettings'));
  assert.ok(electronFile.content.includes('restartServerAgent'));
  assert.ok(electronFile.content.includes('setTimeout(() => startServerAgent(), 2000)'));
  assert.ok(electronFile.content.includes('tray.displayBalloon'));

  const readmeFile = files.find((f) => f.path === 'README-UZ.md');
  assert.ok(readmeFile);
  assert.ok(readmeFile.content.includes('NodeDesk Server Monitor'));
  assert.ok(readmeFile.content.includes('--hidden'));
  assert.ok(readmeFile.content.includes('Caddy'));
  assert.ok(readmeFile.content.includes('Nginx'));

  // Domain override is sanitized
  const customFiles = buildExeBundleFiles(sampleServer, 'NodeDesk Test', 'my-vps.uz');
  assert.ok(customFiles.find((f) => f.path === 'Caddyfile')?.content.includes('my-vps.uz {'));
  const badFiles = buildExeBundleFiles(sampleServer, 'NodeDesk Test', 'bad\n{inject}');
  assert.ok(badFiles.find((f) => f.path === 'Caddyfile')?.content.includes('vpn.example.uz {'));
});

test('generateExeBundleZip embeds real icons, VPS configs, and built React dashboard', async () => {
  const buf = await generateExeBundleZip(sampleServer, 'NodeDesk Test', 'vps.example.uz');
  const zip = await JSZip.loadAsync(buf);
  assert.ok(zip.file('assets/icon.ico'), 'ZIP must contain assets/icon.ico');
  assert.ok(zip.file('assets/icon.png'), 'ZIP must contain assets/icon.png');
  assert.ok(zip.file('setup-direct-vps.bat'), 'ZIP must contain setup-direct-vps.bat');
  assert.ok(zip.file('setup-direct-vps.ps1'), 'ZIP must contain setup-direct-vps.ps1');
  assert.ok(zip.file('Caddyfile'), 'ZIP must contain Caddyfile');
  assert.ok(zip.file('nginx-server.conf'), 'ZIP must contain nginx-server.conf');
  assert.equal(zip.file('start-remote-tunnel.bat'), null);
  assert.ok(zip.file('build-exe.bat'), 'ZIP must contain build-exe.bat');
  assert.ok(zip.file('public/index.html'), 'ZIP must contain built public/index.html');
});
