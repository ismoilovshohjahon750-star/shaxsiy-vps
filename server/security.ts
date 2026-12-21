import crypto from 'node:crypto';
import path from 'node:path';

export interface ScryptHashRecord {
  salt: string;
  hash: string;
}

export function hashPassword(password: string): ScryptHashRecord {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return { salt, hash: derived };
}

export function verifyPassword(password: string, record: ScryptHashRecord): boolean {
  if (!password || !record?.salt || !record?.hash) return false;
  try {
    const derived = crypto.scryptSync(password, record.salt, 64);
    const expected = Buffer.from(record.hash, 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

export function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export function generateDeployToken(): string {
  return `nd_live_${crypto.randomBytes(24).toString('base64url')}`;
}

export function signSessionToken(
  payload: { role: 'admin'; iat: number; exp: number },
  secret: string,
): string {
  const encodedPayload = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const signature = crypto
    .createHmac('sha256', secret)
    .update(encodedPayload)
    .digest('base64url');
  return `${encodedPayload}.${signature}`;
}

export function verifySessionToken(
  token: string,
  secret: string,
): { role: 'admin'; iat: number; exp: number } | null {
  if (typeof token !== 'string' || !token.includes('.')) return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encodedPayload, signature] = parts;
  const expectedSig = crypto
    .createHmac('sha256', secret)
    .update(encodedPayload)
    .digest('base64url');
  const sigBuf = Buffer.from(signature, 'utf8');
  const expBuf = Buffer.from(expectedSig, 'utf8');
  if (sigBuf.length !== expBuf.length) return null;
  if (!crypto.timingSafeEqual(sigBuf, expBuf)) return null;
  try {
    const decoded = JSON.parse(Buffer.from(encodedPayload, 'base64url').toString('utf8'));
    if (decoded?.role !== 'admin' || typeof decoded?.exp !== 'number') return null;
    if (Date.now() > decoded.exp) return null;
    return decoded;
  } catch {
    return null;
  }
}

export function generateWireGuardKeyPair(): {
  publicKey: string;
  privateKey: string;
  presharedKey: string;
} {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('x25519');
  // Raw 32-byte keys sit at the tail of DER-encoded SPKI (44 bytes) and PKCS8 (48 bytes)
  const rawPub = publicKey.export({ format: 'der', type: 'spki' }).subarray(-32);
  const rawPriv = privateKey.export({ format: 'der', type: 'pkcs8' }).subarray(-32);
  const psk = crypto.randomBytes(32);
  return {
    publicKey: rawPub.toString('base64'),
    privateKey: rawPriv.toString('base64'),
    presharedKey: psk.toString('base64'),
  };
}

export function encryptAes256Gcm(plaintext: string, passphrase: string) {
  const salt = crypto.randomBytes(16);
  const iv = crypto.randomBytes(12);
  const key = crypto.scryptSync(passphrase, salt, 32);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();
  const sha256 = crypto.createHash('sha256').update(plaintext, 'utf8').digest('hex');

  return {
    algorithm: 'AES-256-GCM' as const,
    kdf: 'scrypt' as const,
    salt: salt.toString('base64'),
    iv: iv.toString('base64'),
    authTag: authTag.toString('base64'),
    ciphertext: encrypted.toString('base64'),
    sha256,
  };
}

export function decryptAes256Gcm(
  payload: { salt: string; iv: string; authTag: string; ciphertext: string },
  passphrase: string,
): { plaintext: string; sha256: string } {
  const salt = Buffer.from(payload.salt, 'base64');
  const iv = Buffer.from(payload.iv, 'base64');
  const authTag = Buffer.from(payload.authTag, 'base64');
  const ciphertext = Buffer.from(payload.ciphertext, 'base64');

  const key = crypto.scryptSync(passphrase, salt, 32);
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(authTag);
  const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  const plaintext = decrypted.toString('utf8');
  const sha256 = crypto.createHash('sha256').update(plaintext, 'utf8').digest('hex');
  return { plaintext, sha256 };
}

export function resolveSafeChildPath(baseDir: string, relativePath: string): string | null {
  const normalizedBase = path.resolve(baseDir);
  const target = path.resolve(normalizedBase, relativePath);
  if (!target.startsWith(normalizedBase + path.sep)) {
    return null;
  }
  return target;
}
