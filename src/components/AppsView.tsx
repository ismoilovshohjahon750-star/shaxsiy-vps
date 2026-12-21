import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Bot,
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  FileCode2,
  Globe,
  KeyRound,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Square,
  Terminal,
  Trash2,
  Upload,
} from 'lucide-react';
import { apiRequest, uploadFilesChunked } from './api';
import {
  formatBytes,
  generateAiAppDeployPrompt,
  generateUniversalAiPrompt,
  parseEnvText,
  sanitizeSlug,
} from '../lib/serverLogic';
import type { AppRuntime, ManagedAppMeta } from '../lib/types';

interface AppsViewProps {
  token: string;
  onNotify: (msg: string) => void;
}

interface EditableFile {
  path: string;
  content: string;
}

interface RuntimePreset {
  id: AppRuntime;
  label: string;
  short: string;
  description: string;
  slug: string;
  title: string;
  entry: string;
  envSample: string;
  files: EditableFile[];
}

const RUNTIME_PRESETS: RuntimePreset[] = [
  {
    id: 'node-web',
    label: 'Node.js Backend Sayt',
    short: 'Node Web',
    description: 'HTTP API va dinamik HTML sahifa (process.env.PORT)',
    slug: 'node-api-sayt',
    title: 'Node.js Backend Sayt',
    entry: 'index.js',
    envSample: 'APP_GREETING=Salom NodeDesk!',
    files: [
      {
        path: 'package.json',
        content: JSON.stringify({ name: 'node-api-sayt', version: '1.0.0', type: 'module' }, null, 2),
      },
      {
        path: 'index.js',
        content: `import http from 'node:http';

const port = Number(process.env.PORT || 4200);
const host = process.env.HOST || '127.0.0.1';
const greeting = process.env.APP_GREETING || 'Salom NodeDesk!';

const server = http.createServer((req, res) => {
  if (req.url === '/health') {
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ ok: true, runtime: 'node-web', time: new Date().toISOString() }));
    return;
  }
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
  res.end(\`<!doctype html><html lang="uz"><head><meta charset="utf-8"><title>Node Backend</title></head>
<body style="font-family:system-ui;padding:32px;background:#f8fafc;color:#0f172a">
  <h1>\${greeting}</h1>
  <p>Ushbu backend sayt shaxsiy Windows kompyuteringizda Node.js orqali ishlayapti.</p>
  <p>Yo'l: <code>\${req.url}</code></p>
</body></html>\`);
});

server.listen(port, host, () => {
  console.log(\`Node backend ishga tushdi: http://\${host}:\${port}\`);
});
`,
      },
    ],
  },
  {
    id: 'node-bot',
    label: 'Node.js Bot',
    short: 'Node Bot',
    description: 'Telegram yoki fon skript (kutubxonasiz polling)',
    slug: 'node-telegram-bot',
    title: 'Node.js Telegram Bot',
    entry: 'bot.js',
    envSample: 'BOT_TOKEN=123456:ABC-DEF-BOT-TOKEN',
    files: [
      {
        path: 'package.json',
        content: JSON.stringify({ name: 'node-telegram-bot', version: '1.0.0', type: 'module' }, null, 2),
      },
      {
        path: 'bot.js',
        content: `const token = process.env.BOT_TOKEN;
if (!token || token.includes('ABC-DEF')) {
  console.error('Iltimos, haqiqiy BOT_TOKEN muhit o\\'zgaruvchisini kiriting.');
  process.exit(1);
}

const API = \`https://api.telegram.org/bot\${token}\`;
let offset = 0;

async function call(method, body) {
  const res = await fetch(\`\${API}/\${method}\`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  return res.json();
}

async function poll() {
  console.log('Node.js Telegram bot ishga tushdi...');
  while (true) {
    try {
      const data = await call('getUpdates', { offset, timeout: 25 });
      for (const upd of data.result || []) {
        offset = upd.update_id + 1;
        const msg = upd.message;
        if (msg && msg.text) {
          await call('sendMessage', {
            chat_id: msg.chat.id,
            text: \`Qabul qilindi: \${msg.text}\`,
          });
          console.log('Xabar qaytarildi:', msg.chat.id);
        }
      }
    } catch (err) {
      console.error('Polling xatosi:', err.message);
      await new Promise((r) => setTimeout(r, 3000));
    }
  }
}

poll();
`,
      },
    ],
  },
  {
    id: 'python-web',
    label: 'Python Backend Sayt',
    short: 'Python Web',
    description: 'Standart Python HTTP server (PORT muhit o‘zgaruvchisi)',
    slug: 'python-web-app',
    title: 'Python Backend Sayt',
    entry: 'app.py',
    envSample: 'APP_NAME=Python NodeDesk API',
    files: [
      {
        path: 'requirements.txt',
        content: '# Qo‘shimcha kutubxonalar kerak bo‘lsa shu yerga yozing (masalan: flask)\n',
      },
      {
        path: 'app.py',
        content: `import json
import os
from http.server import BaseHTTPRequestHandler, HTTPServer

PORT = int(os.environ.get("PORT", "4200"))
HOST = os.environ.get("HOST", "127.0.0.1")
APP_NAME = os.environ.get("APP_NAME", "Python NodeDesk API")


class Handler(BaseHTTPRequestHandler):
    def do_GET(self):
        if self.path == "/health":
            payload = json.dumps({"ok": True, "runtime": "python-web", "name": APP_NAME}).encode("utf-8")
            self.send_response(200)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.end_headers()
            self.wfile.write(payload)
            return
        html = f"""<!doctype html><html lang="uz"><head><meta charset="utf-8"><title>{APP_NAME}</title></head>
<body style="font-family:system-ui;padding:32px;background:#f8fafc;color:#0f172a">
  <h1>{APP_NAME}</h1>
  <p>Ushbu sahifa Windows PC dagi Python backend orqali uzatilmoqda.</p>
  <p>Yo'l: <code>{self.path}</code></p>
</body></html>""".encode("utf-8")
        self.send_response(200)
        self.send_header("Content-Type", "text/html; charset=utf-8")
        self.end_headers()
        self.wfile.write(html)

    def log_message(self, fmt, *args):
        print("[http]", fmt % args, flush=True)


if __name__ == "__main__":
    print(f"Python backend ishga tushdi: http://{HOST}:{PORT}", flush=True)
    HTTPServer((HOST, PORT), Handler).serve_forever()
`,
      },
    ],
  },
  {
    id: 'python-bot',
    label: 'Python Bot',
    short: 'Python Bot',
    description: 'Telegram bot (urllib bilan, qo‘shimcha paket shart emas)',
    slug: 'python-telegram-bot',
    title: 'Python Telegram Bot',
    entry: 'bot.py',
    envSample: 'BOT_TOKEN=123456:ABC-DEF-BOT-TOKEN',
    files: [
      {
        path: 'requirements.txt',
        content: '# Agar aiogram yoki python-telegram-bot kerak bo‘lsa shu yerga yozing\n',
      },
      {
        path: 'bot.py',
        content: `import json
import os
import sys
import time
import urllib.request

TOKEN = os.environ.get("BOT_TOKEN", "").strip()
if not TOKEN or "ABC-DEF" in TOKEN:
    print("Iltimos, haqiqiy BOT_TOKEN muhit o'zgaruvchisini kiriting.", flush=True)
    sys.exit(1)

API = f"https://api.telegram.org/bot{TOKEN}"


def call(method, payload):
    data = json.dumps(payload).encode("utf-8")
    req = urllib.request.Request(
        f"{API}/{method}",
        data=data,
        headers={"Content-Type": "application/json"},
    )
    with urllib.request.urlopen(req, timeout=35) as resp:
        return json.loads(resp.read().decode("utf-8"))


def main():
    offset = 0
    print("Python Telegram bot ishga tushdi...", flush=True)
    while True:
        try:
            updates = call("getUpdates", {"offset": offset, "timeout": 25})
            for upd in updates.get("result", []):
                offset = upd["update_id"] + 1
                msg = upd.get("message") or {}
                text = msg.get("text")
                chat_id = (msg.get("chat") or {}).get("id")
                if text and chat_id:
                    call("sendMessage", {"chat_id": chat_id, "text": f"Qabul qilindi: {text}"})
                    print(f"Xabar qaytarildi: {chat_id}", flush=True)
        except Exception as exc:
            print(f"Polling xatosi: {exc}", flush=True)
            time.sleep(3)


if __name__ == "__main__":
    main()
`,
      },
    ],
  },
];

const STATUS_META: Record<string, { label: string; dot: string; text: string }> = {
  running: { label: 'Ishlamoqda', dot: 'bg-emerald-500', text: 'text-emerald-700 dark:text-emerald-400' },
  stopped: { label: 'To‘xtatilgan', dot: 'bg-slate-400', text: 'text-slate-600 dark:text-slate-400' },
  queued: { label: 'PC navbatida', dot: 'bg-amber-500', text: 'text-amber-700 dark:text-amber-400' },
  synced: { label: 'PC ga yetkazildi', dot: 'bg-teal-500', text: 'text-teal-700 dark:text-teal-400' },
  error: { label: 'Xatolik', dot: 'bg-rose-500', text: 'text-rose-700 dark:text-rose-400' },
};

export function AppsView({ token, onNotify }: AppsViewProps) {
  const [apps, setApps] = useState<ManagedAppMeta[]>([]);
  const [pcOnline, setPcOnline] = useState<boolean>(false);
  const [agentDeviceKind, setAgentDeviceKind] = useState<'windows-pc' | 'android-phone' | 'linux' | null>(null);
  const [failoverActiveCount, setFailoverActiveCount] = useState<number>(0);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [busySlug, setBusySlug] = useState('');
  const [error, setError] = useState('');

  const [runtime, setRuntime] = useState<AppRuntime>('python-bot');
  const [slug, setSlug] = useState(RUNTIME_PRESETS[3].slug);
  const [title, setTitle] = useState(RUNTIME_PRESETS[3].title);
  const [description, setDescription] = useState('NodeDesk PC serverda fonda ishlaydigan ilova');
  const [entry, setEntry] = useState(RUNTIME_PRESETS[3].entry);
  const [files, setFiles] = useState<EditableFile[]>(RUNTIME_PRESETS[3].files);
  const [activeFileIdx, setActiveFileIdx] = useState(0);
  const [newFilePath, setNewFilePath] = useState('');
  const [envText, setEnvText] = useState(RUNTIME_PRESETS[3].envSample);
  const [showEnv, setShowEnv] = useState(false);
  const [autoStart, setAutoStart] = useState(true);
  const [failoverEnabled, setFailoverEnabled] = useState(true);
  const [selectedLogsSlug, setSelectedLogsSlug] = useState<string | null>(null);
  const [aiToken, setAiToken] = useState('');
  const [creatingToken, setCreatingToken] = useState(false);
  const [promptMode, setPromptMode] = useState<'runtime' | 'universal'>('universal');
  const [uploadProgress, setUploadProgress] = useState<{ done: number; total: number; file: string } | null>(null);

  const fetchApps = useCallback(async () => {
    try {
      const data = await apiRequest<{
        apps: ManagedAppMeta[];
        pcOnline?: boolean;
        agentDeviceKind?: 'windows-pc' | 'android-phone' | 'linux' | null;
        failoverActiveCount?: number;
      }>('/api/apps', token);
      setApps(data.apps ?? []);
      setPcOnline(Boolean(data.pcOnline));
      setAgentDeviceKind(data.agentDeviceKind ?? null);
      setFailoverActiveCount(Number(data.failoverActiveCount || 0));
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    fetchApps();
    const timer = setInterval(fetchApps, 4000);
    return () => clearInterval(timer);
  }, [fetchApps]);

  const applyPreset = (presetId: AppRuntime) => {
    const preset = RUNTIME_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    setRuntime(preset.id);
    setSlug(preset.slug);
    setTitle(preset.title);
    setEntry(preset.entry);
    setFiles(preset.files.map((f) => ({ ...f })));
    setActiveFileIdx(0);
    setEnvText(preset.envSample);
    setError('');
  };

  const handleAddFile = () => {
    const cleaned = newFilePath.trim().replace(/\\/g, '/');
    if (!cleaned) return;
    if (files.some((f) => f.path.toLowerCase() === cleaned.toLowerCase())) {
      setError('Bu nomdagi fayl allaqachon mavjud.');
      return;
    }
    setFiles((prev) => [...prev, { path: cleaned, content: '' }]);
    setActiveFileIdx(files.length);
    setNewFilePath('');
    setError('');
  };

  const handleRemoveFile = (idx: number) => {
    if (files.length <= 1) return;
    setFiles((prev) => prev.filter((_, i) => i !== idx));
    setActiveFileIdx(0);
  };

  const handleDeploy = async () => {
    setError('');
    const cleanSlug = sanitizeSlug(slug);
    if (!cleanSlug || cleanSlug.length < 2) {
      setError('Kamida 2 belgili slug kiriting (masalan: mening-botim).');
      return;
    }
    const env = parseEnvText(envText);
    setSubmitting(true);
    try {
      const res = await apiRequest<{ ok: boolean; app: ManagedAppMeta; note?: string }>(
        '/api/apps',
        token,
        {
          method: 'POST',
          body: JSON.stringify({
            slug: cleanSlug,
            title: title.trim() || cleanSlug,
            description: description.trim(),
            runtime,
            entry: entry.trim(),
            autoStart,
            failoverEnabled,
            env,
            keepExistingEnv: Object.keys(env).length === 0,
            files,
          }),
        },
      );
      setSelectedLogsSlug(res.app.slug);
      onNotify(res.note || 'Ilova / bot muvaffaqiyatli yuborildi.');
      await fetchApps();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSubmitting(false);
    }
  };

  const handleLargeAppFiles = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    const cleanSlug = sanitizeSlug(slug);
    if (!cleanSlug || cleanSlug.length < 2) {
      setError('Avval kamida 2 belgili slug kiriting.');
      return;
    }
    setSubmitting(true);
    setError('');
    const selected = Array.from(fileList);
    const total = selected.reduce((s, f) => s + f.size, 0);
    setUploadProgress({ done: 0, total, file: selected[0].name });
    try {
      await uploadFilesChunked({
        token,
        kind: 'app',
        slug: cleanSlug,
        files: selected,
        title: title.trim() || cleanSlug,
        description: description.trim(),
        runtime,
        entry: entry.trim() || selected[0].name,
        autoStart,
        failoverEnabled,
        onProgress: (done, tot, fileName) => setUploadProgress({ done, total: tot, file: fileName }),
      });
      setSelectedLogsSlug(cleanSlug);
      onNotify(`Fayllar (${formatBytes(total)}) 3 GB oqimli yuklash orqali joylandi.`);
      await fetchApps();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSubmitting(false);
      setUploadProgress(null);
    }
  };

  const handleControl = async (appSlug: string, action: 'start' | 'stop' | 'restart') => {
    setBusySlug(appSlug);
    setError('');
    try {
      await apiRequest(`/api/apps/${appSlug}/control`, token, {
        method: 'POST',
        body: JSON.stringify({ action }),
      });
      const labels = {
        start: 'Ishga tushirish buyrug‘i yuborildi.',
        stop: 'To‘xtatish buyrug‘i yuborildi.',
        restart: 'Qayta yuklash buyrug‘i yuborildi.',
      };
      onNotify(labels[action]);
      await fetchApps();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusySlug('');
    }
  };

  const handleToggleFailover = async (appSlug: string, nextValue: boolean) => {
    setBusySlug(appSlug);
    setError('');
    try {
      await apiRequest(`/api/apps/${appSlug}/failover`, token, {
        method: 'PATCH',
        body: JSON.stringify({ failoverEnabled: nextValue }),
      });
      onNotify(
        nextValue
          ? `${appSlug}: PC o‘chsa Renderda avto-zaxira yoqildi.`
          : `${appSlug}: Render avto-zaxira o‘chirildi.`,
      );
      await fetchApps();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusySlug('');
    }
  };

  const handleDelete = async (appSlug: string) => {
    setBusySlug(appSlug);
    setError('');
    try {
      await apiRequest(`/api/apps/${appSlug}`, token, { method: 'DELETE' });
      if (selectedLogsSlug === appSlug) setSelectedLogsSlug(null);
      onNotify(`${appSlug} o‘chirildi.`);
      await fetchApps();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusySlug('');
    }
  };

  const handleCreateAiToken = async () => {
    setCreatingToken(true);
    setError('');
    try {
      const res = await apiRequest<{ plainToken: string }>('/api/deploy/tokens', token, {
        method: 'POST',
        body: JSON.stringify({
          label: `AI Deploy (${new Date().toLocaleDateString('uz-UZ')})`,
          scope: 'deploy:write',
        }),
      });
      setAiToken(res.plainToken);
      onNotify('Yangi AI tokeni yaratildi va promptga joylandi.');
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setCreatingToken(false);
    }
  };

  const aiPrompt = useMemo(() => {
    const origin = typeof window !== 'undefined' ? window.location.origin : 'https://vps.cloudbot.uz';
    const tok = aiToken || '<SIZNING_ND_LIVE_TOKENINGIZ>';
    const s = sanitizeSlug(slug) || 'mening-botim';
    return promptMode === 'universal'
      ? generateUniversalAiPrompt(origin, tok, s)
      : generateAiAppDeployPrompt(origin, tok, runtime, s);
  }, [runtime, slug, aiToken, promptMode]);

  const copyPrompt = async () => {
    try {
      await navigator.clipboard.writeText(aiPrompt);
      onNotify('AI deploy ko‘rsatmasi nusxalandi.');
    } catch {
      onNotify('Nusxalab bo‘lmadi — qo‘lda belgilang.');
    }
  };

  const currentFile = files[activeFileIdx] ?? files[0];
  const selectedApp = apps.find((a) => a.slug === selectedLogsSlug) ?? null;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
            Backend va Botlar
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1 max-w-2xl">
            Node.js backend saytlari, Python web ilovalari va Node.js / Python botlarini xavfsiz qabul qilish hamda Windows PC yoki Telefon VPS (Termux) agentda fonda ishga tushirish.
          </p>
        </div>
        <button
          type="button"
          onClick={fetchApps}
          className="inline-flex items-center gap-1.5 self-start sm:self-auto px-3 py-2 text-xs font-medium border border-slate-200 dark:border-slate-700 rounded-lg text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          Yangilash
        </button>
      </div>

      {/* Failover & execution status notice */}
      <div
        className={`rounded-lg border px-4 py-3 text-xs leading-relaxed ${
          pcOnline
            ? 'border-teal-200 dark:border-teal-900/60 bg-teal-50/70 dark:bg-teal-950/30 text-teal-900 dark:text-teal-200'
            : 'border-amber-200 dark:border-amber-900/60 bg-amber-50/80 dark:bg-amber-950/30 text-amber-900 dark:text-amber-200'
        }`}
      >
        {pcOnline ? (
          agentDeviceKind === 'android-phone' ? (
            <>
              <strong>Asosiy rejim (Android Telefon VPS onlayn):</strong> Telefon API va statik saytlarni qabul qilmoqda. Node.js / Python botlarni ham telefonda ishlatish uchun <code className="font-mono">termux-vps-setup.sh</code> skriptidan foydalaning, aks holda Render zaxira serveri o‘zi ishlatadi.
            </>
          ) : (
            <>
              <strong>Asosiy rejim (Shaxsiy PC onlayn):</strong> Barcha ilova va botlar o‘zingizning Windows kompyuteringizda (<code className="font-mono">shell: false</code>) ishlayapti. Agar kompyuteringiz o‘chib qolsa yoki tarmoqdan uzilsa, Render zaxira serveri zaxirasi yoqilgan ilovalarni avtomatik o‘zida ishga tushiradi.
            </>
          )
        ) : (
          <>
            <strong>Render Avto-zaxira (PC / Telefon oflayn):</strong> Qurilma bilan aloqa yo‘q — zaxirasi yoqilgan ilova va botlar hozir avtomatik tarzda Render serverida ishga tushiriladi{failoverActiveCount > 0 ? ` (${failoverActiveCount} ta faol)` : ''}. Qurilma qayta ulanganda Render zaxira jarayonini to‘xtatib, boshqaruvni qaytaradi.
          </>
        )}
      </div>

      {error && (
        <div role="alert" className="rounded-lg border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/40 px-4 py-3 text-xs text-rose-700 dark:text-rose-300">
          {error}
        </div>
      )}

      {/* Managed apps / bots list */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
            Joylangan backend ilovalar va botlar ({apps.length})
          </h2>
          <span className="text-xs text-slate-500 dark:text-slate-400">
            Har 4 soniyada yangilanadi
          </span>
        </div>

        {loading ? (
          <div className="px-5 py-8 text-sm text-slate-500">Yuklanmoqda...</div>
        ) : apps.length === 0 ? (
          <div className="px-5 py-10 text-center text-sm text-slate-500 dark:text-slate-400">
            Hali birorta backend sayt yoki bot joylanmagan. Quyidagi shablonlardan birini tanlab darhol sinab ko‘ring.
          </div>
        ) : (
          <div className="divide-y divide-slate-200 dark:divide-slate-800">
            {apps.map((item) => {
              const st = STATUS_META[item.status] ?? STATUS_META.stopped;
              const isWeb = item.runtime.endsWith('web');
              const isBusy = busySlug === item.slug;
              return (
                <div
                  key={item.slug}
                  className="px-5 py-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4 hover:bg-slate-50/70 dark:hover:bg-slate-800/30 transition-colors"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2.5">
                      {isWeb ? (
                        <Globe className="w-4 h-4 text-teal-600 dark:text-teal-400 shrink-0" />
                      ) : (
                        <Bot className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
                      )}
                      <span className="font-semibold text-sm text-slate-900 dark:text-white truncate">
                        {item.title}
                      </span>
                      <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                        {item.runtime}
                      </span>
                      <span className={`inline-flex items-center gap-1.5 text-xs font-medium ${st.text}`}>
                        <span className={`w-2 h-2 rounded-full ${st.dot}`} />
                        {st.label}
                      </span>
                      {item.activeHost === 'render-cloud' ? (
                        <span className="text-[11px] font-medium text-amber-700 dark:text-amber-400">
                          Render zaxira
                        </span>
                      ) : item.activeHost === 'pc-agent' ? (
                        <span className="text-[11px] font-medium text-teal-700 dark:text-teal-400">
                          {agentDeviceKind === 'android-phone' ? 'Telefon VPS (Android)' : 'Shaxsiy PC'}
                        </span>
                      ) : null}
                    </div>
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
                      <span className="font-mono">{item.slug}</span>
                      <span>Entry: <code className="font-mono">{item.entry}</code></span>
                      <span>{item.filesCount} fayl · {formatBytes(item.totalBytes)}</span>
                      {item.port && <span>Port: {item.port}</span>}
                      {item.envKeys.length > 0 && <span>Env: {item.envKeys.length} kalit</span>}
                    </div>
                    {item.lastError && (
                      <p className="text-xs text-rose-600 dark:text-rose-400 font-mono truncate">
                        Xato: {item.lastError}
                      </p>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => handleToggleFailover(item.slug, item.failoverEnabled === false)}
                      title="PC o‘chib qolsa Render serverida avtomatik ishga tushirish"
                      className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg border disabled:opacity-50 cursor-pointer ${
                        item.failoverEnabled !== false
                          ? 'border-teal-200 dark:border-teal-800 text-teal-700 dark:text-teal-300 bg-teal-50/50 dark:bg-teal-950/30'
                          : 'border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      {item.failoverEnabled !== false ? 'Zaxira: Yoqilgan' : 'Zaxira: O‘chirilgan'}
                    </button>
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => handleControl(item.slug, 'start')}
                      title="Ishga tushirish"
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-emerald-50 hover:text-emerald-700 dark:hover:bg-emerald-950/40 disabled:opacity-50 cursor-pointer"
                    >
                      <Play className="w-3.5 h-3.5" />
                      Start
                    </button>
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => handleControl(item.slug, 'stop')}
                      title="To‘xtatish"
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-amber-50 hover:text-amber-700 dark:hover:bg-amber-950/40 disabled:opacity-50 cursor-pointer"
                    >
                      <Square className="w-3.5 h-3.5" />
                      Stop
                    </button>
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => handleControl(item.slug, 'restart')}
                      title="Qayta yuklash"
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      Restart
                    </button>
                    <button
                      type="button"
                      onClick={() => setSelectedLogsSlug(selectedLogsSlug === item.slug ? null : item.slug)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      <Terminal className="w-3.5 h-3.5" />
                      Loglar
                    </button>
                    {isWeb && item.url && (
                      <a
                        href={item.url}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-teal-200 dark:border-teal-800 text-teal-700 dark:text-teal-300 hover:bg-teal-50 dark:hover:bg-teal-950/40"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        Ochish
                      </a>
                    )}
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => handleDelete(item.slug)}
                      aria-label={`${item.slug} o‘chirish`}
                      className="inline-flex items-center p-1.5 rounded-lg text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 disabled:opacity-50 cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Logs panel */}
      {selectedApp && (
        <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-950 text-slate-100 overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-800 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-mono">
              <Terminal className="w-4 h-4 text-teal-400" />
              <span>{selectedApp.slug} ({selectedApp.runtime}) — loglar</span>
            </div>
            <button
              type="button"
              onClick={() => setSelectedLogsSlug(null)}
              className="text-xs text-slate-400 hover:text-white cursor-pointer"
            >
              Yopish
            </button>
          </div>
          <pre className="p-4 text-[11px] leading-relaxed font-mono overflow-x-auto max-h-64 whitespace-pre-wrap">
            {selectedApp.logs && selectedApp.logs.length > 0
              ? selectedApp.logs.join('\n')
              : 'Hozircha loglar yo‘q. Windows PC agent ulanganda loglar shu yerda ko‘rinadi.'}
          </pre>
        </section>
      )}

      {/* Deploy form */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-5">
        <div>
          <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
            Yangi backend sayt yoki bot joylash
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Turini tanlang — tayyor boshlang‘ich kod avtomatik to‘ldiriladi.
          </p>
        </div>

        {/* Runtime selector */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {RUNTIME_PRESETS.map((preset) => {
            const active = runtime === preset.id;
            const isWeb = preset.id.endsWith('web');
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => applyPreset(preset.id)}
                className={`text-left p-3.5 rounded-lg border transition-colors cursor-pointer ${
                  active
                    ? 'border-teal-600 bg-teal-50/80 dark:bg-teal-950/40 dark:border-teal-500'
                    : 'border-slate-200 dark:border-slate-700 hover:border-slate-300 dark:hover:border-slate-600'
                }`}
              >
                <div className="flex items-center gap-2 font-semibold text-xs text-slate-900 dark:text-white">
                  {isWeb ? (
                    <Globe className="w-4 h-4 text-teal-600 dark:text-teal-400 shrink-0" />
                  ) : (
                    <Bot className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
                  )}
                  <span>{preset.label}</span>
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 leading-snug">
                  {preset.description}
                </p>
              </button>
            );
          })}
        </div>

        {/* Metadata */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <label className="block space-y-1.5">
            <span className="text-xs font-medium text-slate-700 dark:text-slate-300">Manzil nomi (slug)</span>
            <input
              value={slug}
              onChange={(e) => setSlug(e.target.value)}
              placeholder="mening-botim"
              className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-white"
            />
          </label>
          <label className="block space-y-1.5">
            <span className="text-xs font-medium text-slate-700 dark:text-slate-300">Sarlavha</span>
            <input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Telegram Botim"
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-white"
            />
          </label>
          <label className="block space-y-1.5">
            <span className="text-xs font-medium text-slate-700 dark:text-slate-300">Asosiy fayl (entry)</span>
            <input
              value={entry}
              onChange={(e) => setEntry(e.target.value)}
              placeholder={runtime.startsWith('python') ? 'bot.py' : 'index.js'}
              className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-white"
            />
          </label>
        </div>

        <label className="block space-y-1.5">
          <span className="text-xs font-medium text-slate-700 dark:text-slate-300">Qisqa tavsif</span>
          <input
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-white"
          />
        </label>

        {/* Multi-file editor */}
        <div className="space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              {files.map((f, idx) => (
                <div
                  key={`${f.path}-${idx}`}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-mono ${
                    idx === activeFileIdx
                      ? 'border-teal-600 bg-teal-50 dark:bg-teal-950/50 text-teal-800 dark:text-teal-200'
                      : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => setActiveFileIdx(idx)}
                    className="inline-flex items-center gap-1 cursor-pointer"
                  >
                    <FileCode2 className="w-3.5 h-3.5" />
                    {f.path}
                  </button>
                  {files.length > 1 && (
                    <button
                      type="button"
                      aria-label={`${f.path} o‘chirish`}
                      onClick={() => handleRemoveFile(idx)}
                      className="text-slate-400 hover:text-rose-600 cursor-pointer"
                    >
                      ×
                    </button>
                  )}
                </div>
              ))}
            </div>
            <div className="flex items-center gap-1.5">
              <input
                value={newFilePath}
                onChange={(e) => setNewFilePath(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleAddFile();
                  }
                }}
                placeholder="utils.py yoki helpers.js"
                className="px-2.5 py-1 text-xs font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-white w-44"
              />
              <button
                type="button"
                onClick={handleAddFile}
                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                Fayl
              </button>
            </div>
          </div>

          {currentFile && (
            <textarea
              value={currentFile.content}
              onChange={(e) => {
                const nextVal = e.target.value;
                setFiles((prev) =>
                  prev.map((item, i) => (i === activeFileIdx ? { ...item, content: nextVal } : item)),
                );
              }}
              rows={12}
              spellCheck={false}
              className="w-full p-3.5 text-xs font-mono leading-relaxed rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-950 text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-600"
            />
          )}
        </div>

        {/* Large binary/project upload up to 3 GB */}
        <div className="space-y-2 rounded-lg border border-dashed border-slate-300 dark:border-slate-700 p-3 bg-slate-50/70 dark:bg-slate-950/50">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs text-slate-600 dark:text-slate-300">
              Katta loyiha, model, ma’lumotlar bazasi yoki media fayllarni yuklash (<strong>3 GB gacha</strong>):
            </span>
            <label className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer">
              <Upload className="w-3.5 h-3.5" />
              <span>Fayllarni yuklash (3 GB)</span>
              <input
                type="file"
                multiple
                disabled={submitting}
                onChange={(e) => {
                  handleLargeAppFiles(e.target.files);
                  e.target.value = '';
                }}
                className="sr-only"
              />
            </label>
          </div>
          {uploadProgress && (
            <div className="space-y-1">
              <div className="flex justify-between text-[11px] font-mono text-slate-600 dark:text-slate-400">
                <span className="truncate max-w-[65%]">{uploadProgress.file}</span>
                <span>
                  {formatBytes(uploadProgress.done)} / {formatBytes(uploadProgress.total)}
                </span>
              </div>
              <div className="h-1.5 w-full rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                <div
                  className="h-full bg-teal-600 transition-all"
                  style={{
                    width: `${uploadProgress.total > 0 ? Math.min(100, Math.round((uploadProgress.done / uploadProgress.total) * 100)) : 100}%`,
                  }}
                />
              </div>
            </div>
          )}
        </div>

        {/* Env variables */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
              Muhit o‘zgaruvchilari (KEY=VALUE, har qatorda bittadan)
            </span>
            <button
              type="button"
              onClick={() => setShowEnv((s) => !s)}
              className="inline-flex items-center gap-1 text-xs text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 cursor-pointer"
            >
              {showEnv ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
              {showEnv ? 'Yashirish' : 'Ko‘rsatish'}
            </button>
          </div>
          {showEnv ? (
            <textarea
              value={envText}
              onChange={(e) => setEnvText(e.target.value)}
              rows={3}
              spellCheck={false}
              placeholder="BOT_TOKEN=123456:ABCDEF"
              className="w-full p-3 text-xs font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-white"
            />
          ) : (
            <input
              type="password"
              value={envText.replace(/\r?\n/g, ' ; ')}
              readOnly
              onClick={() => setShowEnv(true)}
              placeholder="Tahrirlash uchun bosing (BOT_TOKEN=...)"
              className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-white cursor-pointer"
            />
          )}
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 border-t border-slate-200 dark:border-slate-800">
          <div className="flex flex-col gap-1.5">
            <label className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={autoStart}
                onChange={(e) => setAutoStart(e.target.checked)}
                className="rounded border-slate-300 text-teal-700 focus:ring-teal-600"
              />
              Joylangach avtomatik ishga tushirish
            </label>
            <label className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={failoverEnabled}
                onChange={(e) => setFailoverEnabled(e.target.checked)}
                className="rounded border-slate-300 text-teal-700 focus:ring-teal-600"
              />
              PC o‘chsa Renderda avtomatik ishga tushsin (Avto-zaxira)
            </label>
          </div>
          <button
            type="button"
            disabled={submitting}
            onClick={handleDeploy}
            className="inline-flex items-center justify-center gap-2 px-4 py-2 text-sm font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg disabled:opacity-50 cursor-pointer"
          >
            <Upload className="w-4 h-4" />
            {submitting ? 'Yuborilmoqda...' : 'Deploy qilish'}
          </button>
        </div>
      </section>

      {/* AI deploy prompt */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
              Tashqi AI agent uchun API ko‘rsatma
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              AI ga quyidagi token va ko‘rsatmani bering — u sayt, Node.js/Python backend va botlarni deploy qilib, loglarini o‘qib, start/stop/restart bera oladi.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 p-0.5 text-xs">
              <button
                type="button"
                onClick={() => setPromptMode('universal')}
                className={`px-2.5 py-1 rounded-md font-medium cursor-pointer ${
                  promptMode === 'universal' ? 'bg-teal-700 text-white' : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                Hammasi
              </button>
              <button
                type="button"
                onClick={() => setPromptMode('runtime')}
                className={`px-2.5 py-1 rounded-md font-medium cursor-pointer ${
                  promptMode === 'runtime' ? 'bg-teal-700 text-white' : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                Shu tur
              </button>
            </div>
            <button
              type="button"
              disabled={creatingToken}
              onClick={handleCreateAiToken}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-teal-700 hover:bg-teal-800 text-white disabled:opacity-50 cursor-pointer"
            >
              <KeyRound className="w-3.5 h-3.5" />
              {creatingToken ? 'Yaratilmoqda...' : 'AI token yaratish'}
            </button>
            <button
              type="button"
              onClick={copyPrompt}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              <Copy className="w-3.5 h-3.5" />
              Nusxalash
            </button>
          </div>
        </div>
        {aiToken && (
          <div className="rounded-lg border border-amber-200 dark:border-amber-900 bg-amber-50 dark:bg-amber-950/40 px-3 py-2 text-xs text-amber-900 dark:text-amber-200">
            Yangi token yaratildi va quyidagi ko‘rsatmaga avtomatik joylandi (faqat bir marta ko‘rsatiladi — hozir nusxalab oling).
          </div>
        )}
        <pre className="p-3.5 rounded-lg bg-slate-950 text-slate-100 text-[11px] font-mono leading-relaxed overflow-x-auto whitespace-pre-wrap">
          {aiPrompt}
        </pre>
      </section>
    </div>
  );
}
