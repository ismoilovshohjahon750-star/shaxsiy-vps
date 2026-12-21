import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import {
  decryptAes256Gcm,
  encryptAes256Gcm,
  generateDeployToken,
  generateWireGuardKeyPair,
  hashPassword,
  resolveSafeChildPath,
  signSessionToken,
  verifyPassword,
  verifySessionToken,
} from './security';

test('hashPassword and verifyPassword validate scrypt hashes safely', () => {
  const rec = hashPassword('super-secret-123');
  assert.equal(verifyPassword('super-secret-123', rec), true);
  assert.equal(verifyPassword('wrong-password', rec), false);
});

test('signSessionToken and verifySessionToken reject tampering and expiry', () => {
  const secret = 'test-signing-secret';
  const validToken = signSessionToken(
    { role: 'admin', iat: Date.now(), exp: Date.now() + 60_000 },
    secret,
  );
  assert.ok(verifySessionToken(validToken, secret));
  assert.equal(verifySessionToken(`${validToken}x`, secret), null);
  assert.equal(verifySessionToken(validToken, 'other-secret'), null);

  const expired = signSessionToken(
    { role: 'admin', iat: Date.now() - 5000, exp: Date.now() - 1000 },
    secret,
  );
  assert.equal(verifySessionToken(expired, secret), null);
});

test('generateWireGuardKeyPair produces 32-byte base64 Curve25519 keys', () => {
  const keys = generateWireGuardKeyPair();
  assert.equal(Buffer.from(keys.publicKey, 'base64').length, 32);
  assert.equal(Buffer.from(keys.privateKey, 'base64').length, 32);
  assert.equal(Buffer.from(keys.presharedKey, 'base64').length, 32);
});

test('encryptAes256Gcm and decryptAes256Gcm roundtrip and reject bad passphrase', () => {
  const message = 'NodeDesk shifrlangan maxfiy xabar — 2026!';
  const encrypted = encryptAes256Gcm(message, 'Kalit2026!');
  assert.equal(encrypted.algorithm, 'AES-256-GCM');
  assert.notEqual(encrypted.ciphertext, message);

  const decrypted = decryptAes256Gcm(encrypted, 'Kalit2026!');
  assert.equal(decrypted.plaintext, message);
  assert.equal(decrypted.sha256, encrypted.sha256);

  assert.throws(() => decryptAes256Gcm(encrypted, 'XatoKalit'));
});

test('generateDeployToken starts with nd_live_ prefix', () => {
  const tok = generateDeployToken();
  assert.ok(tok.startsWith('nd_live_'));
  assert.ok(tok.length > 25);
});

test('resolveSafeChildPath confines paths inside baseDir', () => {
  const base = path.resolve('/tmp/nodedesk-sites');
  const safe = resolveSafeChildPath(base, 'my-site/index.html');
  assert.ok(safe && safe.startsWith(base + path.sep));
  assert.equal(resolveSafeChildPath(base, '../secrets.json'), null);
  assert.equal(resolveSafeChildPath(base, '/etc/passwd'), null);
});
