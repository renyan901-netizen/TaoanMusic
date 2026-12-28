import { Capacitor, CapacitorHttp } from '@capacitor/core';
import { Directory, Filesystem } from '@capacitor/filesystem';
import type { UnifiedTrack } from '../../types/music';
import { unifiedHttp } from '../httpClient';
import { getDesktopBridge } from '../../desktop/desktopBridge';
import { pickColorPalette } from '../presets';
import { enforceAudioCacheLimit, registerBiliMemoryCacheClearHook } from '../cacheManager';

const BILI_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';

let cachedAnonCookie = '';
let cachedAnonAt = 0;
const cachedPlayUriMap = new Map<string, string>();
const inFlightBiliDownloads = new Map<string, Promise<string | null>>();

registerBiliMemoryCacheClearHook(() => {
  cachedPlayUriMap.clear();
});

function stripHtmlTags(raw: string): string {
  return String(raw || '')
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .trim();
}

/**
 * Strips leading part/track index numbers (e.g. "P12 · ", "026. ", "01 ", "[03] ", "12、")
 * from Bilibili multi-P part names while preserving real numeric song titles like "1973" or "2002年的第一场雪".
 */
function cleanBiliPartTitle(raw: string): string {
  const original = stripHtmlTags(raw);
  if (!original) return '';
  let s = original;
  for (let i = 0; i < 3; i += 1) {
    const next = s
      .replace(/^P\d{1,4}\s*[·•.\-:：_\s]+/i, '')
      .replace(/^[\[\(【（]\s*\d{1,3}\s*[\]\)】）]\s*[-._·、\s]*/, '')
      .replace(/^\d{1,3}\s*[.、．:：)）]\s*/, '')
      .replace(/^0\d{1,2}\s+/, '')
      .replace(/^\d{1,3}\s*[-–—]\s+(?=\S)/, '')
      .trim();
    if (next === s) break;
    s = next;
  }
  return s || original;
}

function parseBiliDuration(raw: string | number | undefined): number {
  if (typeof raw === 'number' && Number.isFinite(raw)) return Math.max(1, Math.round(raw));
  const str = String(raw || '').trim();
  if (!str) return 210;
  if (/^\d+$/.test(str)) return Math.max(1, Number(str));
  const parts = str.split(':').map((n) => Number(n) || 0);
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  return 210;
}

function normalizeBiliCover(pic?: string): string | undefined {
  if (!pic) return undefined;
  const trimmed = pic.trim();
  if (!trimmed) return undefined;
  if (trimmed.startsWith('//')) return `https:${trimmed}`;
  if (trimmed.startsWith('http://')) return trimmed.replace(/^http:\/\//, 'https://');
  return trimmed.startsWith('https://') ? trimmed : undefined;
}

async function getBiliAnonCookie(): Promise<string> {
  if (cachedAnonCookie && Date.now() - cachedAnonAt < 6 * 3600 * 1000) {
    return cachedAnonCookie;
  }
  try {
    const res = await unifiedHttp({
      url: 'https://api.bilibili.com/x/frontend/finger/spi',
      method: 'GET',
      headers: { 'User-Agent': BILI_UA },
      timeout: 8000,
    });
    const d = (res.data as { data?: { b_3?: string; b_4?: string } })?.data;
    if (d?.b_3) {
      cachedAnonCookie = d.b_4 ? `buvid3=${d.b_3}; buvid4=${d.b_4}` : `buvid3=${d.b_3}`;
      cachedAnonAt = Date.now();
    }
  } catch {
    // proceed without cookie
  }
  return cachedAnonCookie;
}

export function extractBiliBvidFromText(text: string): string | null {
  const m = String(text || '').match(/\b(BV[0-9A-Za-z]{10})\b/);
  return m ? m[1] : null;
}

export function extractBiliAidFromText(text: string): string | null {
  const m = String(text || '').match(/(?:^|[^0-9A-Za-z])av(\d{4,12})(?:[^0-9A-Za-z]|$)/i);
  return m ? m[1] : null;
}

function extractPreferredPageNumber(text: string): number | null {
  const m = String(text || '').match(/[?&]p=(\d{1,4})\b/i);
  if (!m) return null;
  const n = Number(m[1]);
  return Number.isFinite(n) && n >= 1 ? n : null;
}

export function hasBiliLinkOrBvid(text: string): boolean {
  return Boolean(
    extractBiliBvidFromText(text) ||
      extractBiliAidFromText(text) ||
      /b23\.tv\/[0-9A-Za-z]+|(?:www\.|m\.)?bilibili\.com\/video\//i.test(text)
  );
}

async function resolveInputToBiliRef(input: string): Promise<{ bvid?: string; aid?: string; pageNo?: number } | null> {
  let pageNo = extractPreferredPageNumber(input) || undefined;
  const directBv = extractBiliBvidFromText(input);
  if (directBv) return { bvid: directBv, pageNo };
  const directAid = extractBiliAidFromText(input);
  if (directAid) return { aid: directAid, pageNo };

  const shortMatch = input.match(/https?:\/\/(?:b23\.tv|bili2233\.cn)\/[0-9A-Za-z]+/i);
  if (!shortMatch) return null;
  try {
    const res = await unifiedHttp({
      url: shortMatch[0],
      method: 'GET',
      headers: { 'User-Agent': BILI_UA },
      responseType: 'text',
      timeout: 8000,
    });
    const finalUrl = String((res as { url?: string }).url || '');
    const loc = String(res.headers?.location || res.headers?.Location || '');
    const body = typeof res.data === 'string' ? res.data : JSON.stringify(res.data || '');
    const combined = `${finalUrl} ${loc} ${body}`;
    if (!pageNo) {
      pageNo = extractPreferredPageNumber(`${finalUrl} ${loc}`) || undefined;
    }
    const bv = extractBiliBvidFromText(combined);
    if (bv) return { bvid: bv, pageNo };
    const aid = extractBiliAidFromText(combined);
    if (aid) return { aid, pageNo };
  } catch {
    // ignore
  }
  return null;
}

async function fetchBiliTracksByRef(
  ref: { bvid?: string; aid?: string; pageNo?: number },
  cookie: string,
  fallbackCoverUrl?: string
): Promise<UnifiedTrack[]> {
  const queryParam = ref.bvid
    ? `bvid=${encodeURIComponent(ref.bvid)}`
    : ref.aid
    ? `aid=${encodeURIComponent(ref.aid)}`
    : '';
  if (!queryParam) return [];

  try {
    const res = await unifiedHttp({
      url: `https://api.bilibili.com/x/web-interface/view?${queryParam}`,
      method: 'GET',
      headers: {
        'User-Agent': BILI_UA,
        Referer: 'https://www.bilibili.com/',
        ...(cookie ? { Cookie: cookie } : {}),
      },
      timeout: 10000,
    });
    const d = (res.data as {
      code?: number;
      data?: {
        bvid?: string;
        title?: string;
        pic?: string;
        duration?: number;
        owner?: { name?: string; mid?: number };
        pages?: Array<{ cid?: number; page?: number; part?: string; duration?: number }>;
      };
    })?.data;
    if (d?.bvid && d.title) {
      const baseTitle = stripHtmlTags(d.title);
      const artist = String(d.owner?.name || 'B站 UP主').trim();
      const coverUrl = normalizeBiliCover(d.pic) || fallbackCoverUrl;
      const artistId = d.owner?.mid ? `bl_ar_${d.owner.mid}` : undefined;
      const pages = Array.isArray(d.pages) ? d.pages.filter((p) => Boolean(p?.cid)) : [];

      // Multi-P video / concert / music collection -> expand each part into an individually playable track!
      if (pages.length > 1) {
        const mapped: UnifiedTrack[] = pages.map((p, idx) => {
          const pNum = p.page || idx + 1;
          const partName = cleanBiliPartTitle(p.part || '');
          const compositeId = `${d.bvid}::${p.cid}`;
          const title = partName && partName !== baseTitle ? partName : baseTitle || `分段 ${pNum}`;
          return {
            id: `bl_${d.bvid}_p${p.cid}`,
            platformId: compositeId,
            songmid: compositeId,
            title,
            artist,
            artistId,
            album: baseTitle,
            platform: 'BL',
            quality: '320k',
            duration: parseBiliDuration(p.duration),
            coverUrl,
            colors: pickColorPalette(title + artist),
          };
        });
        // If the shared link specified ?p=N, bubble that exact part to the top for instant playback
        if (ref.pageNo && ref.pageNo >= 1 && ref.pageNo <= mapped.length) {
          const picked = mapped[ref.pageNo - 1];
          return [picked, ...mapped.filter((_, i) => i !== ref.pageNo! - 1)];
        }
        return mapped;
      }

      const firstCid = pages[0]?.cid;
      const pid = firstCid ? `${d.bvid}::${firstCid}` : d.bvid;
      return [
        {
          id: `bl_${d.bvid}`,
          platformId: pid,
          songmid: pid,
          title: baseTitle,
          artist,
          artistId,
          album: 'B站音乐视频',
          platform: 'BL',
          quality: '320k',
          duration: parseBiliDuration(d.duration),
          coverUrl,
          colors: pickColorPalette(baseTitle + artist),
        },
      ];
    }
  } catch {
    // fallback via pagelist if bvid is known
  }

  if (!ref.bvid) return [];
  try {
    const pl = await unifiedHttp({
      url: `https://api.bilibili.com/x/player/pagelist?bvid=${encodeURIComponent(ref.bvid)}`,
      method: 'GET',
      headers: {
        'User-Agent': BILI_UA,
        Referer: 'https://www.bilibili.com/',
        ...(cookie ? { Cookie: cookie } : {}),
      },
      timeout: 8000,
    });
    const list = (pl.data as { data?: Array<{ cid?: number; page?: number; part?: string; duration?: number }> })?.data || [];
    if (list.length > 0 && list[0]?.cid) {
      return list
        .filter((p) => Boolean(p?.cid))
        .map((p, idx) => {
          const title = cleanBiliPartTitle(p.part || '') || stripHtmlTags(p.part || '') || `${ref.bvid} 分段 ${p.page || idx + 1}`;
          const pid = `${ref.bvid}::${p.cid}`;
          return {
            id: list.length > 1 ? `bl_${ref.bvid}_p${p.cid}` : `bl_${ref.bvid}`,
            platformId: pid,
            songmid: pid,
            title,
            artist: 'B站音频',
            album: 'B站音乐视频',
            platform: 'BL' as const,
            quality: '320k' as const,
            duration: parseBiliDuration(p.duration),
            coverUrl: fallbackCoverUrl,
            colors: pickColorPalette(title),
          };
        });
    }
  } catch {
    // ignore
  }
  return [];
}

/**
 * Direct link parser for Bilibili share text / b23.tv short links / BV / av links.
 * Automatically expands multi-P videos into individually playable tracks.
 */
export async function parseBiliLinkToTracks(input: string, fallbackCoverUrl?: string): Promise<UnifiedTrack[]> {
  const q = input.trim();
  if (!q) return [];
  const cookie = await getBiliAnonCookie();
  const ref = await resolveInputToBiliRef(q);
  if (!ref) return [];
  return fetchBiliTracksByRef(ref, cookie, fallbackCoverUrl);
}

/**
 * Checks whether a Bilibili search result is actually a multi-P collection (e.g. a 419-min
 * Jay Chou 100-song collection) and expands it into individual 3~5 min playable tracks,
 * preserving the original video cover across all expanded parts.
 */
export async function expandBiliTrackIfMultiPart(track: UnifiedTrack): Promise<UnifiedTrack[]> {
  if (track.platform !== 'BL') return [track];
  const raw = track.platformId || track.songmid || '';
  if (!raw || raw.includes('::')) return [track];
  const expanded = await parseBiliLinkToTracks(raw, track.coverUrl);
  if (expanded.length === 0) return [track];
  return expanded.map((item) => ({
    ...item,
    coverUrl: item.coverUrl || track.coverUrl,
  }));
}

export async function searchBili(keyword: string, limit = 20, page = 1): Promise<UnifiedTrack[]> {
  const q = keyword.trim();
  if (!q) return [];
  const cookie = await getBiliAnonCookie();

  // Direct link / b23.tv / BV / av ID fast path (page 1)
  if (page === 1 && hasBiliLinkOrBvid(q)) {
    const directTracks = await parseBiliLinkToTracks(q);
    if (directTracks.length) return directTracks;
  }

  try {
    const url = `https://api.bilibili.com/x/web-interface/search/type?search_type=video&keyword=${encodeURIComponent(
      q
    )}&page=${page}&page_size=${limit}`;
    const res = await unifiedHttp({
      url,
      method: 'GET',
      headers: {
        'User-Agent': BILI_UA,
        Referer: 'https://search.bilibili.com/',
        Origin: 'https://search.bilibili.com',
        ...(cookie ? { Cookie: cookie } : {}),
      },
      timeout: 12000,
    });
    const list = (res.data as {
      data?: {
        result?: Array<{
          bvid?: string;
          title?: string;
          author?: string;
          mid?: number;
          pic?: string;
          duration?: string | number;
          typename?: string;
        }>;
      };
    })?.data?.result;

    if (!Array.isArray(list) || !list.length) return [];

    return list
      .filter((item) => Boolean(item.bvid))
      .map((item): UnifiedTrack => {
        const bvid = String(item.bvid);
        const title = stripHtmlTags(item.title || bvid);
        const artist = stripHtmlTags(item.author || 'B站 UP主');
        return {
          id: `bl_${bvid}`,
          platformId: bvid,
          songmid: bvid,
          title,
          artist,
          artistId: item.mid ? `bl_ar_${item.mid}` : undefined,
          album: item.typename ? `B站 · ${item.typename}` : 'B站音乐视频',
          platform: 'BL',
          quality: '320k',
          duration: parseBiliDuration(item.duration),
          coverUrl: normalizeBiliCover(item.pic),
          colors: pickColorPalette(title + artist),
        };
      });
  } catch {
    return [];
  }
}

async function getBiliDashAudioCandidates(bvidOrComposite: string): Promise<string[]> {
  const [bvid, explicitCid] = String(bvidOrComposite || '').split('::');
  if (!bvid) return [];
  const cookie = await getBiliAnonCookie();
  const headers = {
    'User-Agent': BILI_UA,
    Referer: 'https://www.bilibili.com/',
    ...(cookie ? { Cookie: cookie } : {}),
  };

  let cid: number | string | undefined = explicitCid && /^\d+$/.test(explicitCid) ? explicitCid : undefined;
  if (!cid) {
    const plRes = await unifiedHttp({
      url: `https://api.bilibili.com/x/player/pagelist?bvid=${encodeURIComponent(bvid)}`,
      method: 'GET',
      headers,
      timeout: 10000,
    });
    cid = (plRes.data as { data?: Array<{ cid?: number }> })?.data?.[0]?.cid;
  }
  if (!cid) return [];

  const playRes = await unifiedHttp({
    url: `https://api.bilibili.com/x/player/playurl?bvid=${encodeURIComponent(
      bvid
    )}&cid=${cid}&fnval=16&fourk=0`,
    method: 'GET',
    headers,
    timeout: 10000,
  });

  const audios =
    (playRes.data as {
      data?: {
        dash?: {
          audio?: Array<{
            id?: number;
            bandwidth?: number;
            baseUrl?: string;
            base_url?: string;
            backupUrl?: string[];
            backup_url?: string[];
          }>;
        };
      };
    })?.data?.dash?.audio || [];

  if (!audios.length) return [];

  // Prefer highest bitrate AAC audio stream (e.g. 30280 / 30232 / 30216)
  const sorted = [...audios].sort((a, b) => Number(b.bandwidth || 0) - Number(a.bandwidth || 0));
  const urls: string[] = [];
  for (const item of sorted) {
    const primary = item.baseUrl || item.base_url;
    if (primary) urls.push(primary);
    for (const bk of item.backupUrl || item.backup_url || []) {
      if (bk) urls.push(bk);
    }
  }
  return urls;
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

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunkSize = 0x8000;
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(offset, Math.min(offset + chunkSize, bytes.length)));
  }
  return btoa(binary);
}

export const BILI_MAX_SINGLE_PART_SEC = 3600; // 60 minutes safe ceiling via zero-RAM native disk download

/**
 * Fetches Bilibili pure DASH audio stream bytes (used for web preview & offline download export).
 */
export async function fetchBiliAudioBytes(bvid: string, durationHint?: number): Promise<{ base64?: string; buffer?: ArrayBuffer } | null> {
  if (durationHint && durationHint > BILI_MAX_SINGLE_PART_SEC) {
    const mins = Math.round(durationHint / 60);
    throw new Error(`该单集长达 ${mins} 分钟（非分P合集），超出本地缓存上限（60分钟），建议选择分P合集或单曲`);
  }
  const candidates = await getBiliDashAudioCandidates(bvid);
  if (!candidates.length) return null;

  for (const url of candidates.slice(0, 4)) {
    try {
      if (Capacitor.isNativePlatform()) {
        const res = await CapacitorHttp.get({
          url,
          headers: {
            'User-Agent': BILI_UA,
            Referer: 'https://www.bilibili.com/',
            Origin: 'https://www.bilibili.com',
          },
          responseType: 'blob',
          connectTimeout: 12000,
          readTimeout: 45000,
        });
        if (res.status >= 200 && res.status < 300) {
          if (typeof res.data === 'string' && res.data.length > 2048) {
            return { base64: res.data };
          }
          if (typeof Blob !== 'undefined' && res.data instanceof Blob && res.data.size > 2048) {
            const buf = await res.data.arrayBuffer();
            return { buffer: buf };
          }
        }
      } else {
        const desktop = getDesktopBridge();
        if (desktop) {
          const dRes = await desktop.httpRequest({
            url,
            method: 'GET',
            headers: {
              'User-Agent': BILI_UA,
              Referer: 'https://www.bilibili.com/',
              Origin: 'https://www.bilibili.com',
            },
            responseType: 'arraybuffer',
            timeout: 45000,
          });
          if (dRes.status >= 200 && dRes.status < 300 && typeof dRes.data === 'string' && dRes.data.length > 2048) {
            return { base64: dRes.data };
          }
        } else {
          const res = await fetch(url);
          if (res.ok) {
            const buf = await res.arrayBuffer();
            if (buf.byteLength > 2048) return { buffer: buf };
          }
        }
      }
    } catch {
      // try next CDN mirror
    }
  }
  return null;
}

export async function fetchBiliAudioArrayBuffer(bvid: string, durationHint?: number): Promise<ArrayBuffer | null> {
  const data = await fetchBiliAudioBytes(bvid, durationHint);
  if (!data) return null;
  if (data.buffer) return data.buffer;
  if (data.base64) return base64ToArrayBuffer(data.base64);
  return null;
}

async function pruneBiliDiskCacheIfNeeded(protectedFileKey?: string) {
  await enforceAudioCacheLimit(protectedFileKey);
}

/**
 * Scheme 1 Playback Resolver (Upgraded to Zero-RAM Native Disk Streaming):
 * Streams pure audio (.m4a) directly from Bilibili CDN to local Directory.Cache via native
 * Filesystem.downloadFile (ZERO JS heap / ZERO Base64 bloat), supporting single-P tracks up to 60 min!
 */
export async function resolveBiliAudioUrl(bvid: string, durationHint?: number): Promise<string | null> {
  if (!bvid) return null;
  if (durationHint && durationHint > BILI_MAX_SINGLE_PART_SEC) {
    const mins = Math.round(durationHint / 60);
    throw new Error(`该单集长达 ${mins} 分钟（非分P合集），超出本地缓存上限（60分钟），建议选择分P合集或单曲`);
  }

  // Deduplicate concurrent downloads for the same Bilibili video/part (e.g. pre-resolve + manual Next / Listen Together)
  const existingInFlight = inFlightBiliDownloads.get(bvid);
  if (existingInFlight) return existingInFlight;

  const task = resolveBiliAudioUrlInner(bvid, durationHint).finally(() => {
    inFlightBiliDownloads.delete(bvid);
  });
  inFlightBiliDownloads.set(bvid, task);
  return task;
}

async function resolveBiliAudioUrlInner(bvid: string, durationHint?: number): Promise<string | null> {
  const safeFileKey = bvid.replace(/[^0-9A-Za-z_-]/g, '_');
  const cachePath = `bili_cache/${safeFileKey}.m4a`;
  const tempPath = `bili_cache/${safeFileKey}.part`;
  const cachedUri = cachedPlayUriMap.get(bvid);
  if (cachedUri) {
    if (!Capacitor.isNativePlatform()) return cachedUri;
    try {
      const st = await Filesystem.stat({ path: cachePath, directory: Directory.Cache });
      if ((st.size ?? 0) > 2048) return cachedUri;
    } catch {
      cachedPlayUriMap.delete(bvid);
    }
  }

  if (Capacitor.isNativePlatform()) {
    // Check if file already exists on disk from a previous session
    try {
      const st = await Filesystem.stat({ path: cachePath, directory: Directory.Cache });
      if ((st.size ?? 0) > 2048) {
        const uriRes = await Filesystem.getUri({ path: cachePath, directory: Directory.Cache });
        const playableUri = uriRes.uri ? Capacitor.convertFileSrc(uriRes.uri) : null;
        if (playableUri) {
          cachedPlayUriMap.set(bvid, playableUri);
          return playableUri;
        }
      }
    } catch {
      // not cached yet
    }

    const candidates = await getBiliDashAudioCandidates(bvid);
    if (!candidates.length) return null;

    // Ensure bili_cache directory exists
    await Filesystem.mkdir({ path: 'bili_cache', directory: Directory.Cache, recursive: true }).catch(() => {});

    for (const url of candidates.slice(0, 4)) {
      try {
        // Download to .part first then atomically rename to .m4a so partial downloads never poison cache
        await Filesystem.downloadFile({
          url,
          path: tempPath,
          directory: Directory.Cache,
          headers: {
            'User-Agent': BILI_UA,
            Referer: 'https://www.bilibili.com/',
            Origin: 'https://www.bilibili.com',
          },
          connectTimeout: 12000,
          readTimeout: 60000,
        });
        const st = await Filesystem.stat({ path: tempPath, directory: Directory.Cache });
        if ((st.size ?? 0) > 2048) {
          await Filesystem.deleteFile({ path: cachePath, directory: Directory.Cache }).catch(() => {});
          await Filesystem.rename({
            from: tempPath,
            to: cachePath,
            directory: Directory.Cache,
            toDirectory: Directory.Cache,
          });
          const uriRes = await Filesystem.getUri({ path: cachePath, directory: Directory.Cache });
          const playableUri = uriRes.uri ? Capacitor.convertFileSrc(uriRes.uri) : null;
          if (playableUri) {
            cachedPlayUriMap.set(bvid, playableUri);
            void pruneBiliDiskCacheIfNeeded(safeFileKey);
            return playableUri;
          }
        }
      } catch {
        await Filesystem.deleteFile({ path: tempPath, directory: Directory.Cache }).catch(() => {});
        // try next CDN mirror
      }
    }
    return null;
  }

  // Non-native (Desktop Electron / Web preview) fallback
  const buffer = await fetchBiliAudioArrayBuffer(bvid, durationHint);
  if (buffer) {
    const blob = new Blob([buffer], { type: 'audio/mp4' });
    const blobUrl = URL.createObjectURL(blob);
    cachedPlayUriMap.set(bvid, blobUrl);
    return blobUrl;
  }
  return null;
}
