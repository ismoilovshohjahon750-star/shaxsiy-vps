export async function apiRequest<T>(
  url: string,
  token: string,
  options: RequestInit = {},
): Promise<T> {
  const headers = new Headers(options.headers);
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  if (options.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const response = await fetch(url, {
    ...options,
    headers,
  });

  if (!response.ok) {
    let message = 'So‘rovni bajarishda xatolik yuz berdi.';
    try {
      const data = (await response.json()) as { error?: string };
      if (data?.error) message = data.error;
    } catch {
      // ignore json parse failure
    }
    const err = new Error(message) as Error & { status?: number };
    err.status = response.status;
    throw err;
  }

  const contentType = (response.headers.get('content-type') || '').toLowerCase();
  if (!contentType.includes('application/json')) {
    const err = new Error(
      'Server JSON o‘rniga HTML qaytardi. Bu bo‘lim yangilangan server yoki asosiy Render panelida ishlaydi.',
    ) as Error & { status?: number };
    err.status = response.status;
    throw err;
  }

  return (await response.json()) as T;
}

const CHUNK_BYTES = 8 * 1024 * 1024;
const MAX_UPLOAD_BYTES = 3 * 1024 * 1024 * 1024;

export async function uploadFilesChunked(params: {
  token: string;
  kind: 'site' | 'app';
  slug: string;
  files: File[];
  title?: string;
  description?: string;
  runtime?: string;
  entry?: string;
  autoStart?: boolean;
  failoverEnabled?: boolean;
  onProgress?: (uploadedBytes: number, totalBytes: number, fileName: string) => void;
}): Promise<unknown> {
  const { token, kind, slug, files, title, description, runtime, entry, autoStart, failoverEnabled, onProgress } = params;
  if (!files.length) throw new Error('Kamida bitta fayl tanlang.');
  const totalBytes = files.reduce((sum, f) => sum + f.size, 0);
  if (totalBytes > MAX_UPLOAD_BYTES) {
    throw new Error('Tanlangan fayllar umumiy hajmi 3 GB (3072 MB) dan oshmasligi kerak.');
  }

  let uploadedTotal = 0;
  let lastResult: unknown = null;

  for (let i = 0; i < files.length; i += 1) {
    const file = files[i];
    const relPath = (file.webkitRelativePath || file.name).replace(/\\/g, '/').replace(/^\/+/, '');
    const isLastFile = i === files.length - 1;
    let offset = 0;

    do {
      const slice = file.slice(offset, offset + CHUNK_BYTES);
      const isLastChunk = isLastFile && offset + slice.size >= file.size;
      const qs = new URLSearchParams({
        kind,
        slug,
        path: relPath,
        offset: String(offset),
        reset: offset === 0 ? '1' : '0',
        complete: isLastChunk ? '1' : '0',
      });
      if (isLastChunk) {
        if (title) qs.set('title', title);
        if (description) qs.set('description', description);
        if (runtime) qs.set('runtime', runtime);
        if (entry) qs.set('entry', entry);
        if (typeof autoStart === 'boolean') qs.set('autoStart', autoStart ? '1' : '0');
        if (typeof failoverEnabled === 'boolean') qs.set('failoverEnabled', failoverEnabled ? '1' : '0');
      }

      const headers: Record<string, string> = { 'Content-Type': 'application/octet-stream' };
      if (token) headers.Authorization = `Bearer ${token}`;
      const res = await fetch(`/api/upload/chunk?${qs.toString()}`, {
        method: 'POST',
        headers,
        body: slice,
      });
      if (!res.ok) {
        let msg = `Yuklash xatosi (HTTP ${res.status})`;
        try {
          const data = (await res.json()) as { error?: string };
          if (data?.error) msg = data.error;
        } catch {
          // ignore
        }
        throw new Error(msg);
      }
      lastResult = await res.json();
      offset += slice.size;
      uploadedTotal += slice.size;
      onProgress?.(uploadedTotal, totalBytes, relPath);
    } while (offset < file.size);
  }

  return lastResult;
}

