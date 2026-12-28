import { Capacitor, CapacitorHttp } from '@capacitor/core';
import { Directory, Encoding, Filesystem } from '@capacitor/filesystem';
import type { AudioQuality, DownloadTask, UnifiedTrack } from '../types/music';
import type { DownloadQuality } from '../types/source';
import { useLibraryStore } from '../store/useLibraryStore';
import { useSourceStore } from '../store/useSourceStore';
import { resolveTrackAudio } from './audioResolver';
import { fetchBiliAudioArrayBuffer } from './providers/biliProvider';
import { loadLyricsForTrack } from './providers';
import { serializeLrc } from './lrcParser';
import { encodeAudioBufferToMp3 } from './download/mp3Encoder';
import { embedId3v2Tags } from './download/id3Writer';
import { withRequestDeadline } from './download/requestDeadline';
import { sanitizeDownloadFileName } from './download/downloadFileName';
import { getDesktopBridge } from '../desktop/desktopBridge';

async function fetchCoverImageBytes(coverUrl?: string): Promise<{ bytes: Uint8Array; mime: string } | null> {
  if (!coverUrl || !/^https?:\/\//i.test(coverUrl)) return null;
  try {
    let rawBuf: ArrayBuffer | null = null;
    let contentType = 'image/jpeg';
    if (Capacitor.isNativePlatform()) {
      const res = await CapacitorHttp.get({
        url: coverUrl,
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Linux; Android 14; Mobile) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36',
          Referer: coverUrl.includes('gtimg.cn')
            ? 'https://y.qq.com/'
            : coverUrl.includes('126.net')
            ? 'https://music.163.com/'
            : 'https://www.kugou.com/',
        },
        responseType: 'blob',
        connectTimeout: 5000,
        readTimeout: 8000,
      });
      if (res.status >= 200 && res.status < 300) {
        const ct = String(res.headers?.['content-type'] || res.headers?.['Content-Type'] || '');
        if (ct.includes('png')) contentType = 'image/png';
        if (typeof res.data === 'string') {
          rawBuf = base64ToArrayBuffer(res.data);
        } else if (typeof Blob !== 'undefined' && res.data instanceof Blob) {
          rawBuf = await res.data.arrayBuffer();
        }
      }
    } else {
      const res = await fetch(coverUrl);
      if (res.ok) {
        const ct = res.headers.get('content-type') || '';
        if (ct.includes('png')) contentType = 'image/png';
        rawBuf = await res.arrayBuffer();
      }
    }
    if (!rawBuf || rawBuf.byteLength < 256 || rawBuf.byteLength > 3_000_000) return null;
    const bytes = new Uint8Array(rawBuf);
    // Verify JPEG (FF D8) or PNG (89 50 4E 47) magic bytes
    const isJpeg = bytes[0] === 0xff && bytes[1] === 0xd8;
    const isPng = bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47;
    if (!isJpeg && !isPng) return null;
    return { bytes, mime: isPng ? 'image/png' : contentType };
  } catch {
    return null;
  }
}

function isRealMp3Bytes(bytes: Uint8Array): boolean {
  if (bytes.length < 4) return false;
  if (bytes[0] === 0x49 && bytes[1] === 0x44 && bytes[2] === 0x33) return true; // ID3
  if (bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0 && (bytes[1] & 0x06) === 0x02) return true; // MPEG L3
  return false;
}

function isRealFlacBytes(bytes: Uint8Array): boolean {
  return (
    bytes.length >= 4 &&
    bytes[0] === 0x66 &&
    bytes[1] === 0x4c &&
    bytes[2] === 0x61 &&
    bytes[3] === 0x43
  ); // fLaC
}

function uint8ToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(offset, Math.min(offset + chunkSize, bytes.length)));
  }
  return btoa(binary);
}

/**
 * Write an ArrayBuffer to Capacitor Directory.Documents in 768 KB Base64 chunks.
 * Avoids Android WebView / Java Heap OOM crashes caused by converting multi-MB files into a single huge Base64 string.
 */
async function writeArrayBufferToNativeFileChunked(
  path: string,
  buffer: ArrayBuffer,
  onProgress?: (ratio: number) => void
): Promise<void> {
  const bytes = new Uint8Array(buffer);
  const total = bytes.length;
  const CHUNK_BYTES = 786_432; // 768 KB (multiple of 3 -> clean base64)
  if (total === 0) {
    await Filesystem.writeFile({
      path,
      data: '',
      directory: Directory.Documents,
      recursive: true,
    });
    onProgress?.(1);
    return;
  }

  for (let offset = 0; offset < total; offset += CHUNK_BYTES) {
    const end = Math.min(offset + CHUNK_BYTES, total);
    const chunkBase64 = uint8ToBase64(bytes.subarray(offset, end));
    if (offset === 0) {
      await Filesystem.writeFile({
        path,
        data: chunkBase64,
        directory: Directory.Documents,
        recursive: true,
      });
    } else {
      await Filesystem.appendFile({
        path,
        data: chunkBase64,
        directory: Directory.Documents,
      });
    }
    onProgress?.(end / total);
    if (end < total) {
      await new Promise((r) => setTimeout(r, 0));
    }
  }
}

function buildAudioHeaders(targetUrl: string): Record<string, string> {
  return {
    'User-Agent':
      'Mozilla/5.0 (Linux; Android 14; Mobile) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36',
    Referer:
      targetUrl.includes('qqmusic') || targetUrl.includes('qq.com')
        ? 'https://y.qq.com/'
        : targetUrl.includes('163.com') || targetUrl.includes('126.net')
        ? 'https://music.163.com/'
        : 'https://www.kugou.com/',
  };
}

function buildCandidateUrls(url: string): string[] {
  const urlsToTry: string[] = [url];
  if (/ws\.stream\.qqmusic\.qq\.com/i.test(url)) {
    urlsToTry.push(url.replace(/^https?:\/\/ws\.stream\.qqmusic\.qq\.com/i, 'https://dl.stream.qqmusic.qq.com'));
  } else if (url.startsWith('http://')) {
    urlsToTry.push(url.replace(/^http:\/\//i, 'https://'));
  }
  return urlsToTry;
}

/**
 * Stream a remote audio URL directly to disk via native Filesystem.downloadFile.
 * Uses 0 MB of JS heap (zero OOM risk on 30-120 MB FLAC/Hi-Res files) and emits real native byte progress.
 * Includes a stall watchdog so slow/dead high-res nodes fail fast and downgrade instead of hanging.
 */
async function downloadNativeStreamToFile(
  url: string,
  tmpPath: string,
  options: {
    totalDeadlineMs: number;
    stallTimeoutMs: number;
    onProgress?: (loaded: number, total: number) => void;
  }
): Promise<{ size: number; finalUrl: string }> {
  await Filesystem.mkdir({ path: tmpPath.split('/').slice(0, -1).join('/') || 'TAMusic', directory: Directory.Documents, recursive: true }).catch(() => {});
  const candidates = buildCandidateUrls(url);
  let lastErr: unknown = new Error('音频节点连接失败');

  for (const candidate of candidates) {
    let listenerHandle: { remove: () => Promise<void> } | null = null;
    let stallTimer: ReturnType<typeof setTimeout> | null = null;
    let deadlineTimer: ReturnType<typeof setTimeout> | null = null;
    let settled = false;

    const cleanup = () => {
      if (stallTimer) {
        clearTimeout(stallTimer);
        stallTimer = null;
      }
      if (deadlineTimer) {
        clearTimeout(deadlineTimer);
        deadlineTimer = null;
      }
      if (listenerHandle) {
        const h = listenerHandle;
        listenerHandle = null;
        void h.remove().catch(() => {});
      }
    };

    try {
      await Filesystem.deleteFile({ path: tmpPath, directory: Directory.Documents }).catch(() => {});

      await new Promise<void>((resolve, reject) => {
        const fail = (err: Error) => {
          if (settled) return;
          settled = true;
          cleanup();
          reject(err);
        };

        const armStall = () => {
          if (stallTimer) clearTimeout(stallTimer);
          stallTimer = setTimeout(() => {
            fail(new Error('高音质节点响应缓慢，自动切换'));
          }, options.stallTimeoutMs);
        };

        armStall();
        deadlineTimer = setTimeout(() => {
          fail(new Error('音频拉取超时'));
        }, options.totalDeadlineMs);

        void Filesystem.addListener('progress', (ev) => {
          if (settled) return;
          if (ev.url && ev.url !== candidate) return;
          armStall();
          options.onProgress?.(ev.bytes || 0, ev.contentLength || 0);
        })
          .then((h) => {
            if (settled) {
              void h.remove().catch(() => {});
            } else {
              listenerHandle = h;
            }
          })
          .catch(() => {});

        void Filesystem.downloadFile({
          url: candidate,
          path: tmpPath,
          directory: Directory.Documents,
          recursive: true,
          progress: true,
          headers: buildAudioHeaders(candidate),
          connectTimeout: 6500,
          readTimeout: Math.max(12000, options.stallTimeoutMs + 4000),
        })
          .then(() => {
            if (settled) return;
            settled = true;
            cleanup();
            resolve();
          })
          .catch((err) => {
            fail(err instanceof Error ? err : new Error(String(err || '音频下载失败')));
          });
      });

      const st = await Filesystem.stat({ path: tmpPath, directory: Directory.Documents });
      const size = st.size || 0;
      if (size >= 4096) {
        return { size, finalUrl: candidate };
      }
      lastErr = new Error('音频数据不完整');
      await Filesystem.deleteFile({ path: tmpPath, directory: Directory.Documents }).catch(() => {});
    } catch (err) {
      cleanup();
      await Filesystem.deleteFile({ path: tmpPath, directory: Directory.Documents }).catch(() => {});
      lastErr = err;
    }
  }

  throw lastErr instanceof Error ? lastErr : new Error('音频节点连接失败');
}

function base64ToArrayBuffer(base64: string): ArrayBuffer {
  const cleaned = base64.replace(/\s/g, '');
  const binary = atob(cleaned);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes.buffer;
}

function formatSizeMb(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 MB';
  const mb = bytes / (1024 * 1024);
  return `${mb >= 10 ? mb.toFixed(1) : mb.toFixed(2)} MB`;
}

function mapDownloadQualityToResolveQuality(dq: DownloadQuality): AudioQuality {
  if (dq === 'Hi-Res') return 'Hi-Res';
  if (dq === 'FLAC') return 'FLAC';
  if (dq === '128k') return '128k';
  return '320k';
}

function mapDownloadQualityToKbps(dq: DownloadQuality): number {
  if (dq === '128k') return 128;
  if (dq === '192k') return 192;
  return 320;
}

async function fetchAudioArrayBuffer(
  url: string,
  onProgress?: (loaded: number, total: number) => void,
  readTimeoutMs = 20000,
  externalSignal?: AbortSignal
): Promise<ArrayBuffer> {
  const tryFetchNative = async (targetUrl: string): Promise<ArrayBuffer> => {
    const response = await CapacitorHttp.get({
      url: targetUrl,
      headers: buildAudioHeaders(targetUrl),
      responseType: 'blob',
      connectTimeout: 6500,
      readTimeout: readTimeoutMs,
    });
    if (response.status < 200 || response.status >= 300) {
      throw new Error(`HTTP ${response.status}`);
    }
    if (typeof response.data === 'string') {
      const buf = base64ToArrayBuffer(response.data);
      onProgress?.(buf.byteLength, buf.byteLength);
      return buf;
    }
    if (typeof Blob !== 'undefined' && response.data instanceof Blob) {
      const buf = await response.data.arrayBuffer();
      onProgress?.(buf.byteLength, buf.byteLength);
      return buf;
    }
    throw new Error('原生音频响应格式异常');
  };

  if (Capacitor.isNativePlatform()) {
    const urlsToTry = buildCandidateUrls(url);

    let lastErr: unknown;
    for (const candidate of urlsToTry) {
      try {
        return await tryFetchNative(candidate);
      } catch (err) {
        lastErr = err;
      }
    }
    throw lastErr instanceof Error ? lastErr : new Error('音频节点连接失败');
  }

  const controller = new AbortController();
  let stallTimer: ReturnType<typeof setTimeout> | null = null;
  const resetStall = () => {
    if (stallTimer) clearTimeout(stallTimer);
    stallTimer = setTimeout(() => controller.abort(), Math.max(10000, Math.min(readTimeoutMs, 15000)));
  };
  const onExtAbort = () => controller.abort();
  if (externalSignal) {
    if (externalSignal.aborted) controller.abort();
    else externalSignal.addEventListener('abort', onExtAbort, { once: true });
  }
  resetStall();
  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const totalHeader = Number(res.headers.get('content-length') || 0);
    const total = Number.isFinite(totalHeader) && totalHeader > 0 ? totalHeader : 0;

    if (res.body && typeof res.body.getReader === 'function') {
      const reader = res.body.getReader();
      const chunks: Uint8Array[] = [];
      let loaded = 0;
      let lastReportAt = 0;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        resetStall();
        if (value) {
          chunks.push(value);
          loaded += value.byteLength;
          const now = Date.now();
          if (onProgress && now - lastReportAt >= 120) {
            lastReportAt = now;
            onProgress(loaded, total);
          }
        }
      }
      onProgress?.(loaded, total || loaded);
      const merged = new Uint8Array(loaded);
      let offset = 0;
      for (const c of chunks) {
        merged.set(c, offset);
        offset += c.byteLength;
      }
      return merged.buffer;
    }

    const buf = await res.arrayBuffer();
    onProgress?.(buf.byteLength, buf.byteLength);
    return buf;
  } finally {
    if (stallTimer) clearTimeout(stallTimer);
    externalSignal?.removeEventListener('abort', onExtAbort);
  }
}

async function decodeAndEncodeMp3(
  rawBuffer: ArrayBuffer,
  kbps: number,
  onProgress?: (ratio: number) => void
): Promise<ArrayBuffer> {
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) {
    throw new Error('当前环境不支持 WebAudio 解码');
  }
  const ctx = new AudioCtx();
  try {
    onProgress?.(0.06);
    const audioBuffer = await ctx.decodeAudioData(rawBuffer.slice(0));
    onProgress?.(0.14);
    const mp3Blob = await encodeAudioBufferToMp3(audioBuffer, kbps, (r) => {
      onProgress?.(0.14 + r * 0.86);
    });
    return mp3Blob.arrayBuffer();
  } finally {
    await ctx.close().catch(() => {});
  }
}

async function pickUniqueBaseName(track: UnifiedTrack, dir: string): Promise<string> {
  const base = sanitizeDownloadFileName(`${track.artist} - ${track.title}`, `track_${track.id}`);
  const existing = useLibraryStore.getState().downloads;
  const prefix = `${dir}/`;
  const usedNames = new Set(
    existing
      .filter((d) => d.trackId !== track.id && d.lrcUri)
      .map((d) => d.lrcUri!.replace(prefix, '').replace(/\.lrc$/i, '').toLowerCase())
  );

  // Also check actual files on disk in Documents/${dir} so Android 11+ Scoped Storage
  // never fails with FILE_NOTCREATED / EACCES when a file with the same name was created by another app/install.
  if (Capacitor.isNativePlatform()) {
    try {
      const res = await Filesystem.readdir({ path: dir, directory: Directory.Documents });
      for (const f of res.files || []) {
        const stem = f.name.replace(/\.(mp3|flac|m4a|wav|ogg|lrc)$/i, '').toLowerCase();
        if (stem) usedNames.add(stem);
      }
    } catch {
      // Directory may not exist yet
    }
  }

  if (!usedNames.has(base.toLowerCase())) return base;
  let seq = 2;
  while (usedNames.has(`${base} (${seq})`.toLowerCase())) seq += 1;
  return `${base} (${seq})`;
}

/**
 * Verify that an offline download record still physically exists on disk (Android).
 * Prevents dead localUri playback freezes when a user deletes the file in system File Manager.
 */
export async function verifyOfflineDownloadExists(task: DownloadTask): Promise<boolean> {
  if (!task.localUri && !task.localPath) return false;
  if (!Capacitor.isNativePlatform()) return Boolean(task.localUri);

  // 1. Prefer relative path inside Directory.Documents
  if (task.localPath) {
    try {
      const st = await Filesystem.stat({ path: task.localPath, directory: Directory.Documents });
      return (st.size ?? 1) > 0;
    } catch {
      return false;
    }
  }

  // 2. Fallback for legacy records without localPath: parse _capacitor_file_/... URI
  const uri = task.localUri || '';
  const capMatch = uri.match(/_capacitor_file_(\/.*)$/);
  if (capMatch?.[1]) {
    try {
      const decodedPath = decodeURIComponent(capMatch[1]);
      const st = await Filesystem.stat({ path: decodedPath });
      return (st.size ?? 1) > 0;
    } catch {
      return false;
    }
  }
  if (uri.startsWith('file://')) {
    try {
      const st = await Filesystem.stat({ path: uri });
      return (st.size ?? 1) > 0;
    } catch {
      return false;
    }
  }
  return Boolean(uri);
}

/**
 * Scan all 'done' download records on Android and auto-prune entries whose files were deleted externally.
 */
export async function pruneMissingDownloads(): Promise<number> {
  if (!Capacitor.isNativePlatform()) return 0;
  const lib = useLibraryStore.getState();
  const doneList = lib.downloads.filter((d) => d.status === 'done');
  let removed = 0;
  for (const item of doneList) {
    const exists = await verifyOfflineDownloadExists(item);
    if (!exists) {
      useLibraryStore.getState().removeDownload(item.id);
      removed += 1;
    }
  }
  return removed;
}

/**
 * Delete a downloaded track both from device storage and from app download records.
 */
export async function deleteDownloadTask(task: DownloadTask): Promise<void> {
  if (Capacitor.isNativePlatform()) {
    if (task.localPath) {
      await Filesystem.deleteFile({ path: task.localPath, directory: Directory.Documents }).catch(() => {});
    } else if (task.localUri) {
      const capMatch = task.localUri.match(/_capacitor_file_(\/.*)$/);
      if (capMatch?.[1]) {
        await Filesystem.deleteFile({ path: decodeURIComponent(capMatch[1]) }).catch(() => {});
      }
    }
    if (task.lrcUri) {
      await Filesystem.deleteFile({ path: task.lrcUri, directory: Directory.Documents }).catch(() => {});
    }
  }
  useLibraryStore.getState().removeDownload(task.id);
}

export async function listDownloadDirectoryFiles(): Promise<{
  dirDisplay: string;
  files: Array<{ name: string; sizeText: string; uri?: string }>;
}> {
  const dir = useSourceStore.getState().downloadDir || 'TAMusic';
  const dirDisplay = `Documents/${dir}`;

  const desktop = getDesktopBridge();
  if (desktop && !Capacitor.isNativePlatform()) {
    try {
      const res = await desktop.listDir(dir);
      return {
        dirDisplay: res.dirPath,
        files: res.files.map((f) => ({
          name: f.name,
          sizeText: formatSizeMb(f.size),
          uri: f.fileUrl,
        })),
      };
    } catch {
      return { dirDisplay, files: [] };
    }
  }

  if (!Capacitor.isNativePlatform()) {
    const known = useLibraryStore
      .getState()
      .downloads.filter((d) => d.status === 'done')
      .map((d) => ({ name: `${d.artist} - ${d.title}`, sizeText: d.sizeText, uri: d.localUri }));
    return { dirDisplay, files: known };
  }

  try {
    void pruneMissingDownloads();
    await Filesystem.mkdir({ path: dir, directory: Directory.Documents, recursive: true }).catch(() => {});
    const res = await Filesystem.readdir({ path: dir, directory: Directory.Documents });
    const audioFiles = (res.files || [])
      .filter((f) => /\.(mp3|flac|m4a|wav|ogg)$/i.test(f.name))
      .map((f) => ({
        name: f.name,
        sizeText: f.size ? formatSizeMb(f.size) : f.name.split('.').pop()?.toUpperCase() || 'AUDIO',
        uri: f.uri ? Capacitor.convertFileSrc(f.uri) : undefined,
      }));
    return { dirDisplay, files: audioFiles };
  } catch {
    return { dirDisplay, files: [] };
  }
}

function buildQualityLadder(startQuality: AudioQuality): AudioQuality[] {
  const full: AudioQuality[] = ['Hi-Res', 'FLAC', '320k', '128k'];
  const idx = full.indexOf(startQuality);
  return idx >= 0 ? full.slice(idx) : ['320k', '128k'];
}

export async function downloadTrackOffline(
  track: UnifiedTrack,
  explicitQuality?: DownloadQuality
): Promise<{ ok: boolean; existed?: boolean; message: string }> {
  const lib = useLibraryStore.getState();
  const srcState = useSourceStore.getState();
  const targetDownloadQuality: DownloadQuality = explicitQuality || srcState.downloadQuality || '320k';
  const resolveQuality = mapDownloadQualityToResolveQuality(targetDownloadQuality);
  const wantLossless = targetDownloadQuality === 'FLAC' || targetDownloadQuality === 'Hi-Res';
  const targetKbps = mapDownloadQualityToKbps(targetDownloadQuality);
  const downloadDir = srcState.downloadDir || 'TAMusic';
  const taskId = `dl_${track.id}`;

  const prev = lib.downloads.find((d) => d.trackId === track.id && d.status === 'done' && d.localUri);
  if (prev) {
    const stillExists = await verifyOfflineDownloadExists(prev);
    if (!stillExists) {
      lib.removeDownload(prev.id);
    } else if (!explicitQuality) {
      return { ok: true, existed: true, message: `「${track.title}」已在离线曲库中` };
    }
  }

  const trackMetaPatch = {
    album: track.album,
    platform: track.platform,
    duration: track.duration,
    coverUrl: track.coverUrl,
    colors: track.colors,
  };

  let currentPct = 2;
  let currentQuality: AudioQuality = resolveQuality;
  let glideTimer: ReturnType<typeof setInterval> | null = null;

  const stopGlide = () => {
    if (glideTimer) {
      clearInterval(glideTimer);
      glideTimer = null;
    }
  };

  const emitProgress = (
    pct: number,
    sizeText: string,
    qualityOverride?: AudioQuality,
    allowReset = false
  ) => {
    if (qualityOverride) currentQuality = qualityOverride;
    const target = Math.max(2, Math.min(99, Math.round(pct)));
    const clamped = allowReset ? target : Math.max(currentPct, target);
    currentPct = clamped;
    useLibraryStore.getState().upsertDownload(
      {
        id: taskId,
        trackId: track.id,
        title: track.title,
        artist: track.artist,
        ...trackMetaPatch,
        quality: currentQuality,
        sizeText,
        progress: clamped,
        status: 'downloading',
        hiddenInManager: false,
      },
      false
    );
  };

  const startGlide = (targetPct: number, tauMs: number, sizeText: string, qualityOverride?: AudioQuality) => {
    stopGlide();
    if (qualityOverride) currentQuality = qualityOverride;
    const startPct = currentPct;
    const span = Math.max(1, targetPct - startPct);
    const startedAt = Date.now();
    emitProgress(startPct, sizeText, currentQuality);
    glideTimer = setInterval(() => {
      const elapsed = Date.now() - startedAt;
      const eased = 1 - Math.exp(-elapsed / Math.max(400, tauMs));
      const next = startPct + span * eased;
      if (next > currentPct && next <= targetPct) {
        emitProgress(next, sizeText, currentQuality);
      }
    }, 160);
  };

  const estimateTransferTauMs = (q: AudioQuality): number => {
    const dur = Math.max(60, Math.min(600, track.duration || 210));
    const kbPerSec = q === 'Hi-Res' ? 220 : q === 'FLAC' ? 115 : q === '128k' ? 16 : 40;
    const estMb = (dur * kbPerSec) / 1024;
    return Math.max(2000, Math.min(13000, Math.round(estMb * 850)));
  };

  useLibraryStore.getState().upsertDownload(
    {
      id: taskId,
      trackId: track.id,
      title: track.title,
      artist: track.artist,
      ...trackMetaPatch,
      quality: resolveQuality,
      sizeText: '正在解析音源...',
      progress: 2,
      status: 'downloading',
      hiddenInManager: false,
    },
    true
  );

  try {
    const lyricsPromise = (track.lyrics?.length ? Promise.resolve(track.lyrics) : loadLyricsForTrack(track)).catch(
      () => []
    );
    const coverPromise = fetchCoverImageBytes(track.coverUrl).catch(() => null);

    const qualityLadder = buildQualityLadder(resolveQuality);
    let rawBuffer: ArrayBuffer | null = null;
    let nativeStreamResult: { tmpPath: string; size: number; finalUrl: string } | null = null;
    let resolvedUrl = '';
    let actualQuality: AudioQuality = resolveQuality;
    let downgradedFrom: AudioQuality | null = null;
    let lastErrorMsg = '无法解析有效音频直链，请切换音源后重试';

    // Direct Bilibili pure audio download path (bypasses LX scripts & VIP checks)
    if (track.platform === 'BL') {
      const bvid = track.platformId || track.songmid || '';
      startGlide(72, estimateTransferTauMs('320k'), '拉取 B站纯音频流...', '320k');
      const biliBuf = bvid
        ? await withRequestDeadline(fetchBiliAudioArrayBuffer(bvid, track.duration), 45000, 'B站音频拉取超时')
        : null;
      stopGlide();
      if (!biliBuf || biliBuf.byteLength < 4096) {
        throw new Error('B站纯音频流获取失败，请稍后重试');
      }
      rawBuffer = biliBuf;
      actualQuality = '320k';
      emitProgress(74, `音频已拉取 (${formatSizeMb(biliBuf.byteLength)})`, '320k');
    }

    for (let qIdx = 0; qIdx < qualityLadder.length && !rawBuffer && !nativeStreamResult; qIdx += 1) {
      const tryQuality = qualityLadder[qIdx];
      const isDowngraded = qIdx > 0;
      const isHighTier = tryQuality === 'Hi-Res' || tryQuality === 'FLAC';
      const excludedSourceIds: string[] = [];
      const maxAttemptsForTier = 2;

      if (isDowngraded) {
        emitProgress(
          14,
          `${resolveQuality} 暂不可用 · 降级 ${tryQuality}...`,
          tryQuality,
          true
        );
      }

      for (let attempt = 0; attempt < maxAttemptsForTier; attempt += 1) {
        const resolveStartPct = attempt === 0 ? Math.max(4, Math.min(currentPct, 14)) : 12;
        if (attempt > 0) {
          emitProgress(resolveStartPct, `切换备用音源 (${attempt + 1}/${maxAttemptsForTier})...`, tryQuality, true);
        }
        startGlide(
          16,
          1200,
          attempt === 0 ? `正在解析 ${tryQuality} 音源...` : `切换备用音源 (${attempt + 1}/${maxAttemptsForTier})...`,
          tryQuality
        );
        let resolved: Awaited<ReturnType<typeof resolveTrackAudio>> = null;
        try {
          resolved = await withRequestDeadline(
            resolveTrackAudio(track, {
              forceFresh: true,
              qualityOverride: tryQuality,
              excludeSourceIds: excludedSourceIds,
            }),
            isHighTier ? 10000 : 14000,
            '音源解析超时'
          );
        } catch (err) {
          stopGlide();
          lastErrorMsg = err instanceof Error ? err.message : '音源解析超时';
          break;
        }
        stopGlide();

        if (!resolved?.url) {
          if (qIdx === 0 && attempt === 0) lastErrorMsg = '无法解析有效音频直链，请切换音源后重试';
          break;
        }

        const pullLabel = isDowngraded
          ? `拉取 ${tryQuality} (${resolved.sourceLabel})...`
          : attempt === 0
          ? `下载中 (${resolved.sourceLabel})...`
          : `换源下载 (${resolved.sourceLabel})...`;

        const isLastChance = qIdx === qualityLadder.length - 1 && attempt === maxAttemptsForTier - 1;

        // Native lossless path: stream directly to final audio file via Filesystem.downloadFile
        // -> 0 MB JS heap (zero OOM crash on 30-120 MB FLAC/Hi-Res) + real native byte progress + 7s stall watchdog
        // -> writes directly to final filename (no rename/copy needed on Android Scoped Storage!)
        if (Capacitor.isNativePlatform() && wantLossless && isHighTier) {
          const baseName = await pickUniqueBaseName(track, downloadDir);
          const urlIsMp3 = /\.mp3(\?|$)/i.test(resolved.url);
          const targetExt: 'flac' | 'mp3' = urlIsMp3 ? 'mp3' : 'flac';
          const directAudioPath = `${downloadDir}/${baseName}.${targetExt}`;
          emitProgress(18, pullLabel, tryQuality, true);
          try {
            const dlRes = await downloadNativeStreamToFile(resolved.url, directAudioPath, {
              totalDeadlineMs: 28000,
              stallTimeoutMs: 7000,
              onProgress: (loaded, total) => {
                if (total > 0) {
                  const ratio = Math.min(1, loaded / total);
                  emitProgress(
                    18 + ratio * 74,
                    `下载 ${tryQuality} ${formatSizeMb(loaded)} / ${formatSizeMb(total)}`,
                    tryQuality
                  );
                } else {
                  const softRatio = 1 - Math.exp(-loaded / (18 * 1024 * 1024));
                  emitProgress(
                    18 + softRatio * 68,
                    `下载 ${tryQuality} ${formatSizeMb(loaded)}...`,
                    tryQuality
                  );
                }
              },
            });
            const looksLikeTrialPreview = track.duration >= 120 && dlRes.size < 1_050_000;
            if (looksLikeTrialPreview && !isLastChance) {
              lastErrorMsg = '跳过试听片段，尝试下一音源';
              await Filesystem.deleteFile({ path: directAudioPath, directory: Directory.Documents }).catch(() => {});
            } else {
              nativeStreamResult = { tmpPath: directAudioPath, size: dlRes.size, finalUrl: dlRes.finalUrl };
              resolvedUrl = dlRes.finalUrl;
              actualQuality = tryQuality;
              if (isDowngraded) downgradedFrom = resolveQuality;
              emitProgress(94, `已拉取 ${formatSizeMb(dlRes.size)}，写入歌词中...`, tryQuality);
              break;
            }
          } catch (err) {
            lastErrorMsg = err instanceof Error ? err.message : '高音质节点拉取失败';
            await Filesystem.deleteFile({ path: directAudioPath, directory: Directory.Documents }).catch(() => {});
          }

          if (resolved.sourceId && !excludedSourceIds.includes(resolved.sourceId)) {
            excludedSourceIds.push(resolved.sourceId);
          } else {
            break;
          }
          continue;
        }

        // Desktop Electron direct-to-disk streaming for lossless (FLAC / Hi-Res):
        // Zero RAM bloat, zero 150MB base64 IPC, 12s stall watchdog (supports 100MB+ Hi-Res FLAC smoothly!)
        const desktopBridge = getDesktopBridge();
        if (desktopBridge && !Capacitor.isNativePlatform() && wantLossless && isHighTier) {
          const baseName = await pickUniqueBaseName(track, downloadDir);
          const urlIsMp3 = /\.mp3(\?|$)/i.test(resolved.url);
          const targetExt: 'flac' | 'mp3' = urlIsMp3 ? 'mp3' : 'flac';
          const fileName = `${baseName}.${targetExt}`;
          emitProgress(18, pullLabel, tryQuality, true);
          let streamDone = false;
          const offProg = desktopBridge.onDownloadProgress((ev) => {
            if (streamDone || ev.taskId !== taskId) return;
            if (ev.total > 0) {
              const ratio = Math.min(1, ev.loaded / ev.total);
              emitProgress(
                18 + ratio * 76,
                `下载 ${tryQuality} ${formatSizeMb(ev.loaded)} / ${formatSizeMb(ev.total)}`,
                tryQuality
              );
            } else {
              const softRatio = 1 - Math.exp(-ev.loaded / (24 * 1024 * 1024));
              emitProgress(18 + softRatio * 72, `下载 ${tryQuality} ${formatSizeMb(ev.loaded)}...`, tryQuality);
            }
          });
          try {
            const saved = await desktopBridge.downloadStream({
              url: resolved.url,
              dir: downloadDir,
              fileName,
              headers: buildAudioHeaders(resolved.url),
              taskId,
            });
            streamDone = true;
            offProg();
            const looksLikeTrialPreview = track.duration >= 120 && saved.size < 1_050_000;
            if (looksLikeTrialPreview && !isLastChance) {
              lastErrorMsg = '跳过试听片段，尝试下一音源';
            } else if (saved.size >= 4096) {
              const lyrics = await Promise.race([
                lyricsPromise,
                new Promise<Awaited<typeof lyricsPromise>>((resolve) => setTimeout(() => resolve([]), 3000)),
              ]);
              const lrcContent = lyrics.length ? serializeLrc(lyrics) : '';
              if (lrcContent) {
                void desktopBridge
                  .writeFile({ dir: downloadDir, fileName: `${baseName}.lrc`, text: lrcContent })
                  .catch(() => {});
              }
              const modeTag =
                targetExt === 'flac' ? (tryQuality === 'Hi-Res' ? 'Hi-Res FLAC' : 'FLAC 无损') : '320k MP3';
              useLibraryStore.getState().upsertDownload(
                {
                  id: taskId,
                  trackId: track.id,
                  title: track.title,
                  artist: track.artist,
                  ...trackMetaPatch,
                  quality: targetExt === 'flac' ? tryQuality : '320k',
                  sizeText: `${formatSizeMb(saved.size)} · ${modeTag}`,
                  progress: 100,
                  status: 'done',
                  localUri: saved.fileUrl,
                  localPath: saved.path,
                  hiddenInManager: false,
                },
                true
              );
              return { ok: true, message: `已保存至 ${saved.path}` };
            } else {
              lastErrorMsg = '音频数据不完整';
            }
          } catch (err) {
            streamDone = true;
            offProg();
            lastErrorMsg = err instanceof Error ? err.message : '高音质节点拉取失败';
          }

          if (resolved.sourceId && !excludedSourceIds.includes(resolved.sourceId)) {
            excludedSourceIds.push(resolved.sourceId);
          } else {
            break;
          }
          continue;
        }

        const fetchStartPct = 18;
        const fetchEndPct = 74;
        emitProgress(fetchStartPct, pullLabel, tryQuality, true);
        if (Capacitor.isNativePlatform()) {
          startGlide(fetchEndPct - 2, estimateTransferTauMs(tryQuality), pullLabel, tryQuality);
        }

        const attemptAbort = new AbortController();
        let attemptCancelled = false;
        try {
          const fetchDeadlineMs = isHighTier ? 90000 : 45000;
          const buf = await withRequestDeadline(
            fetchAudioArrayBuffer(
              resolved.url,
              (loaded, total) => {
                if (Capacitor.isNativePlatform() || attemptCancelled) return;
                if (total > 0) {
                  const ratio = Math.min(1, loaded / total);
                  emitProgress(
                    fetchStartPct + ratio * (fetchEndPct - fetchStartPct),
                    `下载中 ${formatSizeMb(loaded)} / ${formatSizeMb(total)}`,
                    tryQuality
                  );
                } else {
                  const softRatio = 1 - Math.exp(-loaded / (4 * 1024 * 1024));
                  emitProgress(
                    fetchStartPct + softRatio * (fetchEndPct - fetchStartPct - 4),
                    `下载中 ${formatSizeMb(loaded)}...`,
                    tryQuality
                  );
                }
              },
              15000,
              attemptAbort.signal
            ),
            fetchDeadlineMs,
            isHighTier ? '高音质节点超时，自动降级' : '音频节点超时'
          );
          stopGlide();
          const looksLikeTrialPreview = track.duration >= 120 && buf.byteLength < 1_050_000;
          if (looksLikeTrialPreview && !isLastChance) {
            lastErrorMsg = '跳过试听片段，尝试下一音源';
          } else if (buf && buf.byteLength >= 4096) {
            rawBuffer = buf;
            resolvedUrl = resolved.url;
            actualQuality = tryQuality;
            if (isDowngraded) downgradedFrom = resolveQuality;
            emitProgress(75, `已获取 ${formatSizeMb(buf.byteLength)}`, tryQuality);
            break;
          } else {
            lastErrorMsg = '音频数据不完整';
          }
        } catch (err) {
          attemptCancelled = true;
          attemptAbort.abort();
          stopGlide();
          lastErrorMsg = err instanceof Error ? err.message : '音频节点连接失败';
        }

        if (resolved.sourceId && !excludedSourceIds.includes(resolved.sourceId)) {
          excludedSourceIds.push(resolved.sourceId);
        } else {
          break;
        }
      }
    }

    // Fast completion path for native direct-to-disk lossless stream (FLAC / Hi-Res)
    if (nativeStreamResult) {
      const lyrics = await lyricsPromise;
      const lrcContent = lyrics.length ? serializeLrc(lyrics) : '';
      const audioPath = nativeStreamResult.tmpPath;
      const finalExt: 'flac' | 'mp3' = audioPath.toLowerCase().endsWith('.mp3') ? 'mp3' : 'flac';
      const baseNameWithDir = audioPath.replace(/\.(flac|mp3)$/i, '');
      const baseName = baseNameWithDir.split('/').pop() || (await pickUniqueBaseName(track, downloadDir));
      const lrcPath = `${baseNameWithDir}.lrc`;
      const modeTag =
        finalExt === 'flac'
          ? actualQuality === 'Hi-Res'
            ? 'Hi-Res FLAC'
            : 'FLAC 无损'
          : '320k MP3';
      const sizeLabel = `${formatSizeMb(nativeStreamResult.size)} · ${modeTag}`;

      emitProgress(97, '保存同步歌词...', actualQuality);
      if (lrcContent) {
        await Filesystem.writeFile({
          path: lrcPath,
          data: lrcContent,
          directory: Directory.Documents,
          encoding: Encoding.UTF8,
          recursive: true,
        }).catch(() => {});
      }

      const uriRes = await Filesystem.getUri({
        path: audioPath,
        directory: Directory.Documents,
      });
      const localUri = uriRes.uri ? Capacitor.convertFileSrc(uriRes.uri) : resolvedUrl;

      useLibraryStore.getState().upsertDownload(
        {
          id: taskId,
          trackId: track.id,
          title: track.title,
          artist: track.artist,
          ...trackMetaPatch,
          quality: finalExt === 'flac' ? actualQuality : '320k',
          sizeText: sizeLabel,
          progress: 100,
          status: 'done',
          localUri,
          localPath: audioPath,
          lrcUri: lrcPath,
          hiddenInManager: false,
        },
        true
      );
      return {
        ok: true,
        message: downgradedFrom
          ? `无 ${downgradedFrom} 源，已自动降级 ${actualQuality} 保存至 Documents/${downloadDir}/${baseName}.${finalExt}`
          : `已保存至 Documents/${downloadDir}/${baseName}.${finalExt}`,
      };
    }

    if (!rawBuffer) {
      throw new Error(lastErrorMsg);
    }

    const rawBytes = new Uint8Array(rawBuffer);
    let finalBuffer: ArrayBuffer;
    let finalExt: 'mp3' | 'flac' = 'mp3';
    let modeTag: string;
    const effectiveLossless = wantLossless && (actualQuality === 'FLAC' || actualQuality === 'Hi-Res');
    const effectiveKbps = actualQuality === '128k' ? 128 : targetKbps;

    if (effectiveLossless && isRealFlacBytes(rawBytes)) {
      // User requested FLAC / Hi-Res and stream is real FLAC -> save native lossless FLAC
      finalBuffer = rawBuffer;
      finalExt = 'flac';
      modeTag = actualQuality === 'Hi-Res' ? 'Hi-Res FLAC' : 'FLAC 无损';
      emitProgress(86, '校验无损 FLAC 封装...', actualQuality);
    } else if (isRealMp3Bytes(rawBytes)) {
      // Already real MP3 -> pass through directly without re-encoding
      finalBuffer = rawBuffer;
      finalExt = 'mp3';
      modeTag = `${actualQuality === '128k' ? '128k' : '320k'} MP3`;
      emitProgress(86, '校验 MP3 音频流...', actualQuality);
    } else {
      // Non-MP3 (or user chose MP3 while source returned FLAC/M4A/OGG) -> true LAME MP3 encode
      emitProgress(76, `转码 MP3 (${effectiveKbps}k)...`, actualQuality);
      finalBuffer = await withRequestDeadline(
        decodeAndEncodeMp3(rawBuffer, effectiveKbps, (ratio) => {
          emitProgress(
            76 + ratio * 15,
            `转码 MP3 (${effectiveKbps}k · ${Math.round(ratio * 100)}%)`,
            actualQuality
          );
        }),
        90000,
        'MP3 转码超时'
      );
      finalExt = 'mp3';
      modeTag = `MP3 ${effectiveKbps}k`;
    }

    emitProgress(92, '写入封面与歌词标签...', actualQuality);
    const [lyrics, coverImg] = await Promise.race([
      Promise.all([lyricsPromise, coverPromise]),
      new Promise<[Awaited<typeof lyricsPromise>, Awaited<typeof coverPromise>]>((resolve) =>
        setTimeout(() => resolve([[], null]), 4000)
      ),
    ]);
    // Embed ID3v2.3 metadata + album cover artwork into MP3 files so system players & car stereos show cover art
    if (finalExt === 'mp3') {
      try {
        finalBuffer = embedId3v2Tags(finalBuffer, {
          title: track.title,
          artist: track.artist,
          album: track.album,
          coverBytes: coverImg?.bytes,
          coverMime: coverImg?.mime,
        });
      } catch {
        // Non-fatal: keep original MP3 bytes if tagging fails
      }
    }
    const lrcContent = lyrics.length ? serializeLrc(lyrics) : '';
    let baseName = await pickUniqueBaseName(track, downloadDir);
    const sizeLabel = `${formatSizeMb(finalBuffer.byteLength)} · ${modeTag}`;

    if (Capacitor.isNativePlatform()) {
      let audioPath = `${downloadDir}/${baseName}.${finalExt}`;
      let lrcPath = `${downloadDir}/${baseName}.lrc`;

      emitProgress(95, '分段写入本地存储...', actualQuality);
      try {
        await writeArrayBufferToNativeFileChunked(audioPath, finalBuffer, (ratio) => {
          emitProgress(95 + ratio * 4, `写入本地存储 (${Math.round(ratio * 100)}%)...`, actualQuality);
        });
      } catch (writeErr) {
        // Android 11+ Scoped Storage fallback: if MediaStore already holds a hidden entry with this name,
        // retry once with a fresh timestamped filename so write succeeds cleanly.
        const errMsg = writeErr instanceof Error ? writeErr.message : String(writeErr || '');
        if (/FILE_NOTCREATED|EACCES|permission|exist/i.test(errMsg)) {
          baseName = `${baseName}_${Date.now().toString().slice(-4)}`;
          audioPath = `${downloadDir}/${baseName}.${finalExt}`;
          lrcPath = `${downloadDir}/${baseName}.lrc`;
          await writeArrayBufferToNativeFileChunked(audioPath, finalBuffer, (ratio) => {
            emitProgress(95 + ratio * 4, `写入本地存储 (${Math.round(ratio * 100)}%)...`, actualQuality);
          });
        } else {
          throw writeErr;
        }
      }

      if (lrcContent) {
        await Filesystem.writeFile({
          path: lrcPath,
          data: lrcContent,
          directory: Directory.Documents,
          encoding: Encoding.UTF8,
          recursive: true,
        }).catch(() => {});
      }

      const uriRes = await Filesystem.getUri({
        path: audioPath,
        directory: Directory.Documents,
      });
      const localUri = uriRes.uri ? Capacitor.convertFileSrc(uriRes.uri) : resolvedUrl;

      useLibraryStore.getState().upsertDownload(
        {
          id: taskId,
          trackId: track.id,
          title: track.title,
          artist: track.artist,
          ...trackMetaPatch,
          quality: finalExt === 'flac' ? actualQuality : actualQuality === '128k' ? '128k' : '320k',
          sizeText: sizeLabel,
          progress: 100,
          status: 'done',
          localUri,
          localPath: audioPath,
          lrcUri: lrcPath,
          hiddenInManager: false,
        },
        true
      );
      return {
        ok: true,
        message: downgradedFrom
          ? `无 ${downgradedFrom} 源，已自动降级 ${actualQuality} 保存至 Documents/${downloadDir}/${baseName}.${finalExt}`
          : `已保存至 Documents/${downloadDir}/${baseName}.${finalExt}`,
      };
    }

    // Desktop Electron native disk save (direct to user's chosen downloadDir without browser download dialog)
    const desktop = getDesktopBridge();
    if (desktop && !Capacitor.isNativePlatform()) {
      emitProgress(96, '写入本地磁盘...', actualQuality);
      const saved = await desktop.writeFile({
        dir: downloadDir,
        fileName: `${baseName}.${finalExt}`,
        base64: uint8ToBase64(new Uint8Array(finalBuffer)),
      });
      if (lrcContent) {
        void desktop
          .writeFile({
            dir: downloadDir,
            fileName: `${baseName}.lrc`,
            text: lrcContent,
          })
          .catch(() => {});
      }
      useLibraryStore.getState().upsertDownload(
        {
          id: taskId,
          trackId: track.id,
          title: track.title,
          artist: track.artist,
          ...trackMetaPatch,
          quality: finalExt === 'flac' ? actualQuality : actualQuality === '128k' ? '128k' : '320k',
          sizeText: sizeLabel,
          progress: 100,
          status: 'done',
          localUri: saved.fileUrl,
          localPath: saved.path,
          hiddenInManager: false,
        },
        true
      );
      return { ok: true, message: `已保存至 ${saved.path}` };
    }

    emitProgress(97, '导出音频文件...', actualQuality);
    const mime = finalExt === 'flac' ? 'audio/flac' : 'audio/mpeg';
    const blob = new Blob([finalBuffer], { type: mime });
    const blobUrl = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = blobUrl;
    a.download = `${baseName}.${finalExt}`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(blobUrl), 60000);

    useLibraryStore.getState().upsertDownload(
      {
        id: taskId,
        trackId: track.id,
        title: track.title,
        artist: track.artist,
        ...trackMetaPatch,
        quality: resolveQuality,
        sizeText: sizeLabel,
        progress: 100,
        status: 'done',
        localUri: resolvedUrl,
        hiddenInManager: false,
      },
      true
    );
    return { ok: true, message: `已导出：${baseName}.${finalExt}` };
  } catch (err) {
    stopGlide();
    const msg = err instanceof Error ? err.message : '下载失败';
    useLibraryStore.getState().upsertDownload(
      {
        id: taskId,
        trackId: track.id,
        title: track.title,
        artist: track.artist,
        quality: track.quality,
        sizeText: '失败',
        progress: 0,
        status: 'error',
        error: msg,
        hiddenInManager: false,
      },
      true
    );
    return { ok: false, message: `「${track.title}」${msg}` };
  } finally {
    stopGlide();
  }
}

export async function downloadTracksSerial(
  tracks: UnifiedTrack[],
  explicitQuality?: DownloadQuality
): Promise<{ done: number; existed: number; failed: number }> {
  let done = 0;
  let existed = 0;
  let failed = 0;
  for (const t of tracks) {
    const res = await downloadTrackOffline(t, explicitQuality);
    if (res.ok) {
      if (res.existed) existed += 1;
      else done += 1;
    } else {
      failed += 1;
    }
  }
  return { done, existed, failed };
}
