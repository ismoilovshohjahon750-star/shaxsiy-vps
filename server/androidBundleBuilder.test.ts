import test from 'node:test';
import assert from 'node:assert/strict';
import JSZip from 'jszip';
import { buildAndroidBundleFiles, generateAndroidBundleZip } from './androidBundleBuilder';

test('buildAndroidBundleFiles produces complete Android Kotlin APK & Termux VPS kit', () => {
  const files = buildAndroidBundleFiles('https://vps.cloudbot.uz', 'Shaxsiy Phone VPS');
  const paths = new Set(files.map((f) => f.path));

  for (const required of [
    'settings.gradle.kts',
    'build.gradle.kts',
    'gradle.properties',
    'app/build.gradle.kts',
    'app/src/main/AndroidManifest.xml',
    'app/src/main/res/xml/network_security_config.xml',
    'app/src/main/res/layout/activity_main.xml',
    'app/src/main/java/uz/nodedesk/phonevps/MainActivity.kt',
    'app/src/main/java/uz/nodedesk/phonevps/NodeDeskVpsService.kt',
    'app/src/main/java/uz/nodedesk/phonevps/BootReceiver.kt',
    'app/src/main/java/uz/nodedesk/phonevps/LocalHttpServer.kt',
    'app/src/main/java/uz/nodedesk/phonevps/RelayClient.kt',
    '.github/workflows/build-apk.yml',
    'termux-vps-setup.sh',
    'README-ANDROID-UZ.md',
  ]) {
    assert.ok(paths.has(required), `Missing required Android bundle file: ${required}`);
  }

  const appGradle = files.find((f) => f.path === 'app/build.gradle.kts')?.content ?? '';
  assert.ok(appGradle.includes('https://vps.cloudbot.uz'), 'Relay URL should be injected into app/build.gradle.kts');

  const mainActivity = files.find((f) => f.path.endsWith('MainActivity.kt'))?.content ?? '';
  assert.ok(mainActivity.includes('BuildConfig.DEFAULT_RELAY_URL'), 'MainActivity should read BuildConfig.DEFAULT_RELAY_URL');

  const relayClient = files.find((f) => f.path.endsWith('RelayClient.kt'))?.content ?? '';
  assert.ok(relayClient.includes('"deviceKind", "android-phone"'), 'RelayClient must report android-phone deviceKind');
  assert.ok(relayClient.includes('/api/relay/blob'), 'RelayClient must support streaming 3GB diskBacked blobs');
  assert.ok(relayClient.includes('/api/relay/offline'), 'RelayClient must notify Render failover on stop');

  const httpServer = files.find((f) => f.path.endsWith('LocalHttpServer.kt'))?.content ?? '';
  assert.ok(httpServer.includes('canonicalFile'), 'LocalHttpServer must enforce canonical path confinement');
  assert.ok(httpServer.includes('X-Content-Type-Options'), 'LocalHttpServer must set nosniff header');
});

test('buildAndroidBundleFiles rejects unsafe relay URLs and falls back to HTTPS', () => {
  const files = buildAndroidBundleFiles('javascript:alert(1)', 'Test');
  const appGradle = files.find((f) => f.path === 'app/build.gradle.kts')?.content ?? '';
  assert.ok(!appGradle.includes('javascript:'), 'Unsafe URL scheme must be rejected');
  assert.ok(appGradle.includes('https://vps.cloudbot.uz'), 'Fallback HTTPS origin should be used');
});

test('generateAndroidBundleZip packages gradle sources and launcher PNG icons', async () => {
  const buf = await generateAndroidBundleZip('https://vps.cloudbot.uz', 'NodeDesk Phone VPS');
  assert.ok(buf.length > 5000);

  const zip = await JSZip.loadAsync(buf);
  assert.ok(zip.file('app/build.gradle.kts'), 'ZIP missing app/build.gradle.kts');
  assert.ok(zip.file('.github/workflows/build-apk.yml'), 'ZIP missing GitHub Actions APK workflow');
  const iconPng = await zip.file('app/src/main/res/mipmap-xxxhdpi/ic_launcher.png')?.async('nodebuffer');
  assert.ok(iconPng && iconPng.slice(0, 4).toString('hex') === '89504e47', 'Launcher icon must be valid PNG');
});

test('prebuilt signed NodeDesk-Phone-VPS.apk exists and contains valid Android APK entries', async () => {
  const fs = await import('node:fs');
  const path = await import('node:path');
  const apkPath = path.resolve(process.cwd(), 'server', 'assets', 'NodeDesk-Phone-VPS.apk');
  assert.ok(fs.existsSync(apkPath), 'Compiled NodeDesk-Phone-VPS.apk must exist in server/assets');
  const buf = fs.readFileSync(apkPath);
  assert.ok(buf.length > 20000, 'APK should be non-trivial compiled binary');
  assert.equal(buf.slice(0, 2).toString('utf8'), 'PK', 'APK must be valid ZIP/APK archive');

  const apkZip = await JSZip.loadAsync(buf);
  assert.ok(apkZip.file('AndroidManifest.xml'), 'APK missing AndroidManifest.xml');
  assert.ok(apkZip.file('classes.dex'), 'APK missing compiled classes.dex');
  assert.ok(apkZip.file('resources.arsc'), 'APK missing compiled resources.arsc');
  assert.ok(apkZip.file('META-INF/NODEDESK.RSA'), 'APK missing RSA signature');
});
