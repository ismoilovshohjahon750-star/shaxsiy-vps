import React, { useState } from 'react';
import { Copy, KeyRound, Lock, Unlock } from 'lucide-react';
import { apiRequest } from './api';
import type { EncryptedPayload } from '../lib/types';

interface CryptoViewProps {
  token: string;
  onNotify: (message: string) => void;
}

export function CryptoView({ token, onNotify }: CryptoViewProps) {
  const [plaintext, setPlaintext] = useState('NodeDesk orqali shifrlangan maxfiy server ma’lumoti');
  const [encryptPass, setEncryptPass] = useState('');
  const [encryptedResult, setEncryptedResult] = useState<EncryptedPayload | null>(null);

  const [decryptJson, setDecryptJson] = useState('');
  const [decryptPass, setDecryptPass] = useState('');
  const [decryptedText, setDecryptedText] = useState('');
  const [decryptedHash, setDecryptedHash] = useState('');

  const [keyPair, setKeyPair] = useState<{ publicKey: string; privateKey: string; presharedKey: string } | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const handleEncrypt = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      const payload = await apiRequest<EncryptedPayload>('/api/crypto/encrypt', token, {
        method: 'POST',
        body: JSON.stringify({ plaintext, passphrase: encryptPass }),
      });
      setEncryptedResult(payload);
      setDecryptJson(JSON.stringify(payload, null, 2));
      setDecryptPass(encryptPass);
      onNotify('Ma’lumot AES-256-GCM bilan shifrlandi.');
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const handleDecrypt = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setDecryptedText('');
    setDecryptedHash('');
    let parsed: Partial<EncryptedPayload>;
    try {
      parsed = JSON.parse(decryptJson);
    } catch {
      setError('JSON paketi noto‘g‘ri formatda.');
      return;
    }

    setBusy(true);
    try {
      const result = await apiRequest<{ plaintext: string; sha256: string }>('/api/crypto/decrypt', token, {
        method: 'POST',
        body: JSON.stringify({
          salt: parsed.salt,
          iv: parsed.iv,
          authTag: parsed.authTag,
          ciphertext: parsed.ciphertext,
          passphrase: decryptPass,
        }),
      });
      setDecryptedText(result.plaintext);
      setDecryptedHash(result.sha256);
      onNotify('Ma’lumot muvaffaqiyatli deshifrlandi va yaxlitligi tasdiqlandi.');
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const handleGenerateKeypair = async () => {
    setError('');
    try {
      const res = await apiRequest<{ publicKey: string; privateKey: string; presharedKey: string }>(
        '/api/crypto/keypair',
        token,
        { method: 'POST' },
      );
      setKeyPair(res);
      onNotify('Yangi X25519 kalit juftligi yaratildi.');
    } catch (err) {
      setError((err as Error).message);
    }
  };

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
          Shifrlangan ma’lumotlar almashinuvi
        </h1>
        <p className="text-sm text-slate-600 dark:text-slate-400">
          Serverda haqiqiy AES-256-GCM (scrypt kalit hosil qilish), SHA-256 nazorat summasi va Curve25519 kalit almashish moduli.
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

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        {/* Encrypt */}
        <form
          onSubmit={handleEncrypt}
          className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4"
        >
          <div className="space-y-0.5">
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
              Ma’lumotni shifrlash
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Har bir shifrlashda tasodifiy 16-bayt salt va 12-bayt IV ishlatiladi.
            </p>
          </div>

          <div className="space-y-1">
            <label htmlFor="crypto-plain" className="text-xs font-medium text-slate-700 dark:text-slate-300">
              Ochiq matn yoki JSON
            </label>
            <textarea
              id="crypto-plain"
              rows={4}
              value={plaintext}
              onChange={(e) => setPlaintext(e.target.value)}
              className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
          </div>

          <div className="space-y-1">
            <label htmlFor="crypto-enc-pass" className="text-xs font-medium text-slate-700 dark:text-slate-300">
              Maxfiy kalit so‘z (kamida 6 belgi)
            </label>
            <input
              id="crypto-enc-pass"
              type="password"
              value={encryptPass}
              onChange={(e) => setEncryptPass(e.target.value)}
              placeholder="Masalan: MaxfiyKalit2026"
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
          </div>

          <button
            type="submit"
            disabled={busy}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-60 rounded-lg transition-colors cursor-pointer"
          >
            <Lock className="w-3.5 h-3.5" />
            <span>AES-256-GCM bilan shifrlash</span>
          </button>

          {encryptedResult && (
            <div className="space-y-2 pt-2 border-t border-slate-200 dark:border-slate-800">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-slate-600 dark:text-slate-400">
                  Shifrlangan paket (authTag + SHA-256)
                </span>
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard.writeText(JSON.stringify(encryptedResult, null, 2));
                    onNotify('Shifrlangan JSON nusxalandi.');
                  }}
                  className="inline-flex items-center gap-1 text-xs text-teal-700 dark:text-teal-400 hover:underline cursor-pointer"
                >
                  <Copy className="w-3 h-3" />
                  Nusxalash
                </button>
              </div>
              <pre className="text-xs font-mono bg-slate-950 text-slate-100 rounded-lg p-3 overflow-x-auto max-h-44">
                {JSON.stringify(encryptedResult, null, 2)}
              </pre>
            </div>
          )}
        </form>

        {/* Decrypt */}
        <form
          onSubmit={handleDecrypt}
          className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4"
        >
          <div className="space-y-0.5">
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
              Ma’lumotni deshifrlash va tekshirish
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Bitta belgi o‘zgargan bo‘lsa ham AuthTag tekshiruvi rad etadi.
            </p>
          </div>

          <div className="space-y-1">
            <label htmlFor="crypto-json" className="text-xs font-medium text-slate-700 dark:text-slate-300">
              Shifrlangan JSON paket
            </label>
            <textarea
              id="crypto-json"
              rows={4}
              value={decryptJson}
              onChange={(e) => setDecryptJson(e.target.value)}
              placeholder='{"salt": "...", "iv": "...", "authTag": "...", "ciphertext": "..."}'
              className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
          </div>

          <div className="space-y-1">
            <label htmlFor="crypto-dec-pass" className="text-xs font-medium text-slate-700 dark:text-slate-300">
              Maxfiy kalit so‘z
            </label>
            <input
              id="crypto-dec-pass"
              type="password"
              value={decryptPass}
              onChange={(e) => setDecryptPass(e.target.value)}
              placeholder="Shifrlashda ishlatilgan kalit"
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
          </div>

          <button
            type="submit"
            disabled={busy}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-slate-900 dark:bg-slate-100 dark:text-slate-900 hover:bg-slate-800 dark:hover:bg-white disabled:opacity-60 rounded-lg transition-colors cursor-pointer"
          >
            <Unlock className="w-3.5 h-3.5" />
            <span>Deshifrlash</span>
          </button>

          {decryptedText && (
            <div className="space-y-2 pt-2 border-t border-slate-200 dark:border-slate-800">
              <div className="text-xs font-medium text-emerald-700 dark:text-emerald-400">
                Yaxlitlik tasdiqlandi — ochiq matn:
              </div>
              <div className="text-sm font-mono bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900 rounded-lg p-3 break-words">
                {decryptedText}
              </div>
              <div className="text-[11px] font-mono text-slate-500 break-all">
                SHA-256: {decryptedHash}
              </div>
            </div>
          )}
        </form>
      </div>

      {/* X25519 Keypair Generator */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
              X25519 (Curve25519) kalit juftligi generatori
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              WireGuard, SSH va shifrlangan peer-to-peer kanal almashinuvi uchun haqiqiy 256-bit kalitlar.
            </p>
          </div>
          <button
            type="button"
            onClick={handleGenerateKeypair}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
          >
            <KeyRound className="w-3.5 h-3.5" />
            <span>Yangi kalitlar yaratish</span>
          </button>
        </div>

        {keyPair && (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
            {[
              { label: 'Public Key (Ochiq)', value: keyPair.publicKey },
              { label: 'Private Key (Maxfiy)', value: keyPair.privateKey },
              { label: 'Pre-Shared Key (PSK)', value: keyPair.presharedKey },
            ].map((item) => (
              <div
                key={item.label}
                className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-3 space-y-1.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-medium text-slate-600 dark:text-slate-400">{item.label}</span>
                  <button
                    type="button"
                    aria-label={`${item.label} nusxalash`}
                    onClick={() => {
                      navigator.clipboard.writeText(item.value);
                      onNotify(`${item.label} nusxalandi.`);
                    }}
                    className="text-teal-700 dark:text-teal-400 hover:underline cursor-pointer"
                  >
                    Nusxalash
                  </button>
                </div>
                <div className="font-mono break-all text-slate-900 dark:text-slate-100">
                  {item.value}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
