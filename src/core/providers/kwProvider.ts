import { unifiedHttp } from '../httpClient';
import { pickColorPalette } from '../presets';
import type { AudioQuality, LyricLine, UnifiedTrack } from '../../types/music';

const KW_HEADERS: Record<string, string> = {
  'User-Agent': 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/126.0 Mobile Safari/537.36',
  Referer: 'https://www.kuwo.cn/',
};

function decodeHtmlEntities(input: string): string {
  if (!input) return '';
  return input
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeKwRid(raw?: string | number): string {
  return String(raw || '')
    .trim()
    .replace(/^MUSIC_/i, '')
    .replace(/^kw_/i, '');
}

function buildKwCoverUrl(shortPath?: string): string | undefined {
  const raw = String(shortPath || '').trim();
  if (!raw) return undefined;
  if (/^https?:\/\//i.test(raw)) {
    return raw
      .replace(/^http:\/\//i, 'https://')
      .replace(/img\d+\.kwcdn\.kuwo\.cn/i, 'img4.kuwo.cn');
  }
  const hd = raw.replace(/^120\//, '300/');
  return `https://img4.kuwo.cn/star/albumcover/${hd.replace(/^\/+/, '')}`;
}

function detectKwQuality(minfo?: string): AudioQuality {
  const s = String(minfo || '').toLowerCase();
  if (s.includes('hires') || s.includes('24bit') || s.includes('zp')) return 'Hi-Res';
  if (s.includes('flac') || s.includes('2000k')) return 'FLAC';
  if (s.includes('320k')) return '320k';
  return '320k';
}

export async function searchKw(keyword: string, limit = 30, page = 1): Promise<UnifiedTrack[]> {
  const q = keyword.trim();
  if (!q) return [];
  try {
    const pn = Math.max(0, page - 1);
    const url =
      `https://search.kuwo.cn/r.s?client=kt&all=${encodeURIComponent(q)}` +
      `&pn=${pn}&rn=${limit}&uid=794762570&ver=kwplayer_ar_9.2.2.1&vipver=1` +
      `&show_copyright_off=1&newver=1&ft=music&cluster=0&strategy=2012` +
      `&encoding=utf8&rformat=json&vermerge=1&mobi=1&issubtitle=1`;

    const res = await unifiedHttp({
      url,
      method: 'GET',
      headers: KW_HEADERS,
      responseType: 'text',
      timeout: 4500,
    });

    if (res.status < 200 || res.status >= 400 || !res.data) return [];
    let parsed: { abslist?: Record<string, unknown>[] } | null = null;
    if (typeof res.data === 'object') {
      parsed = res.data as { abslist?: Record<string, unknown>[] };
    } else {
      const txt = String(res.data).trim();
      try {
        parsed = JSON.parse(txt) as { abslist?: Record<string, unknown>[] };
      } catch {
        // Kuwo occasionally returns non-strict single-quoted JSON
        try {
          parsed = JSON.parse(txt.replace(/'/g, '"')) as { abslist?: Record<string, unknown>[] };
        } catch {
          return [];
        }
      }
    }

    const list = parsed?.abslist;
    if (!Array.isArray(list) || list.length === 0) return [];

    const out: UnifiedTrack[] = [];
    const seen = new Set<string>();
    for (const item of list) {
      const rid = normalizeKwRid(String(item.MUSICRID || item.DC_TARGETID || ''));
      if (!rid || seen.has(rid)) continue;
      seen.add(rid);

      const title = decodeHtmlEntities(String(item.NAME || item.SONGNAME || '未知曲目'));
      const artist = decodeHtmlEntities(String(item.ARTIST || '未知歌手')).replace(/&/g, ' / ');
      const album = decodeHtmlEntities(String(item.ALBUM || '')) || '酷我音乐';
      const dur = Math.max(0, Number(item.DURATION || 0));
      const coverUrl =
        buildKwCoverUrl(String(item.web_albumpic_short || item.hts_MVPIC || '')) || undefined;

      out.push({
        id: `kw_${rid}`,
        title,
        artist,
        artistId: item.ARTISTID ? String(item.ARTISTID) : undefined,
        album,
        albumId: item.ALBUMID ? String(item.ALBUMID) : undefined,
        platform: 'KW',
        platformId: rid,
        songmid: rid,
        quality: detectKwQuality(String(item.MINFO || '')),
        duration: dur || 210,
        coverUrl,
        colors: pickColorPalette(title + artist),
      });
    }
    return out;
  } catch {
    return [];
  }
}

export async function fetchKwLyrics(rid: string): Promise<LyricLine[]> {
  const cleanRid = normalizeKwRid(rid);
  if (!cleanRid) return [];
  try {
    const res = await unifiedHttp({
      url: `https://m.kuwo.cn/newh5/singles/songinfoandlrc?musicId=${encodeURIComponent(cleanRid)}&httpsStatus=1`,
      method: 'GET',
      headers: KW_HEADERS,
      timeout: 5000,
    });

    const payload = res.data as {
      data?: {
        lrclist?: Array<{ time?: string | number; lineLyric?: string }>;
      };
    };
    const rawList = payload?.data?.lrclist;
    if (!Array.isArray(rawList) || rawList.length === 0) return [];

    const lines: LyricLine[] = [];
    for (const item of rawList) {
      const t = Number(item.time);
      const text = decodeHtmlEntities(String(item.lineLyric || ''));
      if (!Number.isFinite(t) || t < 0 || !text) continue;
      // Merge identical-timestamp lines as translation if a previous line has the exact same timestamp
      const prev = lines[lines.length - 1];
      if (prev && Math.abs(prev.t - t) < 0.05 && !prev.translation && prev.text !== text) {
        prev.translation = text;
      } else {
        lines.push({ t, text });
      }
    }
    lines.sort((a, b) => a.t - b.t);
    return lines;
  } catch {
    return [];
  }
}
