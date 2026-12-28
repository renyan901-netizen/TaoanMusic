import type { AudioQuality, UnifiedTrack } from '../types/music';
import type { LxSourceScript } from '../types/source';
import { unifiedHttp } from './httpClient';
import { aesEncryptBytes, md5Hex, rsaEncryptBytes } from './crypto/wyCrypto';
import { formatTime } from './presets';

type LxRequestHandler = (payload: {
  source: string;
  action: string;
  info: {
    type: string;
    musicInfo: Record<string, unknown>;
  };
}) => Promise<string> | string;

interface LoadedRuntime {
  scriptId: string;
  handler: LxRequestHandler | null;
  sourcesMeta: Record<string, { name?: string; qualitys?: string[]; actions?: string[] }>;
  inited: boolean;
  error?: string;
}

const runtimeRegistry = new Map<string, LoadedRuntime>();

const EVENT_NAMES = {
  request: 'request',
  inited: 'inited',
  updateAlert: 'updateAlert',
} as const;

export function utf8ToBase64(str: string): string {
  const bytes = new TextEncoder().encode(str);
  let bin = '';
  bytes.forEach((b) => {
    bin += String.fromCharCode(b);
  });
  return btoa(bin);
}

export function base64ToUtf8(b64: string): string {
  const bin = atob(b64);
  const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}

/**
 * Full `lx.utils` implementation matching lx-netease-music-mobile `user-api-preload.js`
 */
function createLxUtils() {
  return {
    buffer: {
      from: (input: string | Uint8Array | number[], encoding: 'utf8' | 'utf-8' | 'base64' | 'hex' = 'utf8') => {
        if (input instanceof Uint8Array) return input;
        if (Array.isArray(input)) return new Uint8Array(input);
        if (encoding === 'base64') {
          const bin = atob(input);
          return Uint8Array.from(bin, (c) => c.charCodeAt(0));
        }
        if (encoding === 'hex') {
          const out = new Uint8Array(Math.floor(input.length / 2));
          for (let i = 0; i < out.length; i++) {
            out[i] = parseInt(input.slice(i * 2, i * 2 + 2), 16);
          }
          return out;
        }
        return new TextEncoder().encode(input);
      },
      bufToString: (buf: Uint8Array | string, format: 'utf8' | 'utf-8' | 'base64' | 'hex' | 'binary' = 'utf8') => {
        if (format === 'binary') return buf;
        if (typeof buf === 'string') {
          if (format === 'base64') return utf8ToBase64(buf);
          return buf;
        }
        if (format === 'base64') {
          let bin = '';
          buf.forEach((b) => (bin += String.fromCharCode(b)));
          return btoa(bin);
        }
        if (format === 'hex') {
          return Array.from(buf)
            .map((b) => b.toString(16).padStart(2, '0'))
            .join('');
        }
        return new TextDecoder().decode(buf);
      },
    },
    crypto: {
      aesEncrypt: (buffer: Uint8Array | string, mode: string, key: Uint8Array | string, iv?: Uint8Array | string) =>
        aesEncryptBytes(buffer, mode, key, iv),
      rsaEncrypt: (buffer: Uint8Array | string) => rsaEncryptBytes(buffer),
      randomBytes: (size: number) => {
        const arr = new Uint8Array(size);
        crypto.getRandomValues(arr);
        return arr;
      },
      md5: (str: string) => md5Hex(str),
    },
  };
}

export function simpleMd5(input: string): string {
  return md5Hex(input);
}

export function parseLxScriptHeaders(code: string): {
  name: string;
  description: string;
  version: string;
  author: string;
} {
  const grab = (tag: string, fallback: string) => {
    const m = code.match(new RegExp(`@${tag}\\s+([^\\r\\n]+)`));
    return m ? m[1].trim() : fallback;
  };
  return {
    name: grab('name', '自定义 LX 音源'),
    description: grab('description', 'LX Music 自定义音源脚本'),
    version: grab('version', 'v1.0.0'),
    author: grab('author', 'Community'),
  };
}

function mapPlatformToLxSource(platform: string): string {
  const p = platform.toLowerCase();
  if (p === 'wy' || p.includes('netease') || p.includes('网易')) return 'wy';
  if (p === 'tx' || p.includes('qq')) return 'tx';
  if (p === 'kg' || p.includes('kugou') || p.includes('酷狗')) return 'kg';
  if (p === 'kw' || p.includes('kuwo')) return 'kw';
  if (p === 'mg' || p.includes('migu')) return 'mg';
  return 'wy';
}

/**
 * Resolves quality alias (`hires` <-> `flac24bit`) based on what the loaded LX script declared
 */
function resolveLxQualityType(q: AudioQuality, declaredQualities: string[]): string {
  if (q === 'Hi-Res') {
    if (declaredQualities.includes('hires')) return 'hires';
    if (declaredQualities.includes('flac24bit')) return 'flac24bit';
    return 'flac24bit';
  }
  if (q === 'FLAC') return 'flac';
  if (q === '320k') return '320k';
  return '128k';
}

export async function loadLxScriptIntoSandbox(script: LxSourceScript): Promise<{
  platforms: string[];
  maxQuality: AudioQuality;
  inited: boolean;
  error?: string;
}> {
  const runtime: LoadedRuntime = {
    scriptId: script.id,
    handler: null,
    sourcesMeta: {},
    inited: false,
  };

  let resolveInit: (() => void) | null = null;
  const initPromise = new Promise<void>((resolve) => {
    resolveInit = resolve;
    setTimeout(resolve, 2000);
  });

  const lxApi = {
    EVENT_NAMES,
    version: '2.0.0',
    env: 'mobile',
    currentScriptInfo: {
      name: script.name,
      description: script.description || '',
      version: script.version,
      author: script.author,
      homepage: script.sourceUrl || '',
      rawScript: script.code,
    },
    on: (eventName: string, handler: LxRequestHandler) => {
      if (eventName === EVENT_NAMES.request) {
        runtime.handler = handler;
      }
    },
    send: (eventName: string, data: unknown) => {
      if (eventName === EVENT_NAMES.inited && data && typeof data === 'object') {
        const d = data as {
          status?: boolean;
          sources?: Record<string, { name?: string; qualitys?: string[]; actions?: string[] }>;
        };
        runtime.sourcesMeta = d.sources || {};
        runtime.inited = d.status !== false;
        resolveInit?.();
      }
      return Promise.resolve();
    },
    request: (
      url: string,
      options:
        | {
            method?: string;
            headers?: Record<string, string>;
            body?: unknown;
            form?: Record<string, string>;
            timeout?: number;
          }
        | ((err: Error | null, resp: unknown, body: unknown) => void),
      callback?: (err: Error | null, resp: unknown, body: unknown) => void
    ) => {
      let opts: {
        method?: string;
        headers?: Record<string, string>;
        body?: unknown;
        form?: Record<string, string>;
        timeout?: number;
      } = {};
      let cb = callback;
      if (typeof options === 'function') {
        cb = options;
      } else if (options) {
        opts = options;
      }

      const headers: Record<string, string> = {
        Accept: 'application/json',
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; WOW64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/69.0.3497.100 Safari/537.36',
        ...(opts.headers || {}),
      };

      unifiedHttp({
        url,
        method: (opts.method?.toUpperCase() as 'GET' | 'POST') || 'GET',
        headers,
        body: opts.form ? undefined : opts.body,
        form: opts.form,
        timeout: Math.min(60_000, opts.timeout || 13_000),
      })
        .then((res) => {
          cb?.(
            null,
            { statusCode: res.status, statusMessage: '', headers: res.headers, body: res.data },
            res.data
          );
        })
        .catch((err) => {
          cb?.(err instanceof Error ? err : new Error(String(err)), null, null);
        });

      return () => {};
    },
    utils: createLxUtils(),
  };

  try {
    const sandboxGlobal = Object.create(globalThis);
    sandboxGlobal.lx = lxApi;

    const fn = new Function('globalThis', 'lx', 'window', script.code);
    fn(sandboxGlobal, lxApi, sandboxGlobal);
    await initPromise;

    runtimeRegistry.set(script.id, runtime);

    const detectedPlatforms = Object.keys(runtime.sourcesMeta).map((k) => k.toUpperCase());
    const allQualities = Object.values(runtime.sourcesMeta).flatMap((m) => m.qualitys || []);
    let maxQuality: AudioQuality = '320k';
    if (allQualities.some((q) => q.includes('24bit') || q.toLowerCase().includes('hires'))) {
      maxQuality = 'Hi-Res';
    } else if (allQualities.some((q) => q.includes('flac'))) {
      maxQuality = 'FLAC';
    }

    return {
      platforms: detectedPlatforms.length ? detectedPlatforms : ['WY', 'TX', 'KG'],
      maxQuality,
      inited: runtime.inited || Boolean(runtime.handler),
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    runtime.error = message;
    runtimeRegistry.set(script.id, runtime);
    return {
      platforms: script.platforms,
      maxQuality: script.maxQuality,
      inited: false,
      error: message,
    };
  }
}

export async function importLxSourceFromInput(input: {
  name?: string;
  urlOrCode: string;
}): Promise<LxSourceScript> {
  const raw = input.urlOrCode.trim();
  let code = raw;
  let sourceUrl: string | undefined;

  if (/^https?:\/\//i.test(raw)) {
    sourceUrl = raw;
    const res = await unifiedHttp({ url: raw, method: 'GET', responseType: 'text', timeout: 15000 });
    if (res.status >= 400 || typeof res.data !== 'string') {
      throw new Error(`拉取脚本失败 (HTTP ${res.status})`);
    }
    code = res.data;
  }

  const meta = parseLxScriptHeaders(code);
  const finalName = input.name?.trim() || meta.name;
  const draft: LxSourceScript = {
    id: `lx_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    name: finalName,
    shortName: finalName.slice(0, 5),
    version: meta.version,
    author: meta.author,
    description: meta.description,
    sourceUrl,
    code,
    platforms: ['WY', 'TX', 'KG'],
    maxQuality: 'FLAC',
    ping: 0,
    active: true,
    inited: false,
    importedAt: Date.now(),
  };

  const t0 = performance.now();
  const res = await loadLxScriptIntoSandbox(draft);
  const elapsed = Math.max(12, Math.round(performance.now() - t0));

  return {
    ...draft,
    platforms: res.platforms,
    maxQuality: res.maxQuality,
    inited: res.inited,
    error: res.error,
    ping: elapsed,
  };
}

/**
 * Exact `toOldMusicInfo` shape expected by all community LX Music custom source scripts
 * (supports WY, TX, KG, KW numeric rid, and MG copyrightId!)
 */
function buildLxMusicInfo(track: UnifiedTrack, source: string): Record<string, unknown> {
  const rawId = String(track.songmid || track.copyrightId || track.platformId || track.id)
    .replace(/^(wy|tx|kg|kw|mg)_/i, '')
    .replace(/^MUSIC_/i, '');
  const numericId = /^\d+$/.test(rawId) ? Number(rawId) : rawId;
  const copyrightId = String(track.copyrightId || rawId).replace(/^mg_/i, '');
  return {
    id: rawId,
    songmid: source === 'wy' ? numericId : rawId,
    songId: source === 'mg' ? String(track.platformId || rawId) : numericId,
    copyrightId,
    hash: track.hash || rawId,
    strMediaMid: rawId,
    albumMid: track.albumId || '',
    name: track.title,
    singer: track.artist,
    source,
    albumName: track.album,
    albumId: track.albumId || '',
    interval: formatTime(track.duration),
    img: track.coverUrl || '',
    lrcUrl: track.lrcUrl || '',
    types: [
      { type: '128k', size: '', hash: track.hash || '' },
      { type: '320k', size: '', hash: track.hash || '' },
      { type: 'flac', size: '', hash: track.hash || '' },
      { type: 'flac24bit', size: '', hash: track.hash || '' },
    ],
    _types: {
      '128k': { size: '', hash: track.hash || '' },
      '320k': { size: '', hash: track.hash || '' },
      flac: { size: '', hash: track.hash || '' },
      flac24bit: { size: '', hash: track.hash || '' },
    },
    typeUrl: {},
  };
}

export async function resolveUrlWithLxScript(
  script: LxSourceScript,
  track: UnifiedTrack,
  preferredQuality: AudioQuality,
  strictQuality = false
): Promise<{ url: string; quality: AudioQuality }> {
  let runtime = runtimeRegistry.get(script.id);
  if (!runtime || !runtime.handler) {
    await loadLxScriptIntoSandbox(script);
    runtime = runtimeRegistry.get(script.id);
  }
  if (!runtime || !runtime.handler) {
    throw new Error(runtime?.error || '音源脚本未注册 request 处理器');
  }

  const source = mapPlatformToLxSource(track.platform);
  const declaredQualities = runtime.sourcesMeta[source]?.qualitys || ['128k', '320k', 'flac', 'flac24bit'];
  const qualityOrder: AudioQuality[] = strictQuality
    ? [preferredQuality]
    : preferredQuality === 'Hi-Res'
    ? ['Hi-Res', 'FLAC', '320k', '128k']
    : preferredQuality === 'FLAC'
    ? ['FLAC', '320k', '128k']
    : preferredQuality === '320k'
    ? ['320k', '128k']
    : ['128k'];

  const musicInfo = buildLxMusicInfo(track, source);

  for (const q of qualityOrder) {
    try {
      const lxType = resolveLxQualityType(q, declaredQualities);
      const url = await Promise.race<string>([
        Promise.resolve(
          runtime.handler({
            source,
            action: 'musicUrl',
            info: { type: lxType, musicInfo },
          })
        ),
        new Promise<never>((_, reject) => setTimeout(() => reject(new Error('LX 解析超时')), 15000)),
      ]);
      if (
        typeof url === 'string' &&
        /^https?:\/\//i.test(url) &&
        !/^https?:\/\/175\.27\.166\.236\/(?:wy|kgqq)\//i.test(url)
      ) {
        return { url, quality: q };
      }
    } catch {
      // try lower quality
    }
  }

  throw new Error(`${script.shortName} 未能解析该曲目直链`);
}

export async function pingLxSource(script: LxSourceScript): Promise<number> {
  const start = performance.now();
  try {
    if (script.sourceUrl) {
      await unifiedHttp({ url: script.sourceUrl, method: 'HEAD', timeout: 5000 });
    } else {
      await loadLxScriptIntoSandbox(script);
    }
    return Math.max(15, Math.round(performance.now() - start));
  } catch {
    return 999;
  }
}
