import { unifiedHttp } from '../httpClient';
import { md5Hex } from '../crypto/wyCrypto';
import { pickColorPalette } from '../presets';
import type { AudioQuality, LyricLine, UnifiedTrack } from '../../types/music';

const MG_DEVICE_ID = '963B7AA0D21511ED807EE5846EC87D20';
const MG_SIGNATURE_MD5 = '6cdc72a439cef99a3418d2a78aa28c73';
const MG_SIGN_APP = 'yyapp2d16148780a1dcc7408e06336b98cfd50';

function normalizeMiguAssetUrl(raw?: string): string | undefined {
  const s = String(raw || '').trim();
  if (!s) return undefined;
  if (/^https?:\/\//i.test(s)) return s.replace(/^http:\/\//i, 'https://');
  if (s.startsWith('//')) return `https:${s}`;
  return `https://d.musicapp.migu.cn/${s.replace(/^\/+/, '')}`;
}

function parseLrcText(raw: string): LyricLine[] {
  if (!raw) return [];
  const timeRegex = /\[(\d{1,2}):(\d{2})(?:\.(\d{1,3}))?\]/g;
  const rows: LyricLine[] = [];
  for (const rawLine of raw.split(/\r?\n/)) {
    const times: number[] = [];
    let match: RegExpExecArray | null;
    timeRegex.lastIndex = 0;
    while ((match = timeRegex.exec(rawLine)) !== null) {
      const min = Number(match[1]);
      const sec = Number(match[2]);
      const fracStr = match[3] || '0';
      const frac = Number(fracStr) / Math.pow(10, fracStr.length);
      if (Number.isFinite(min) && Number.isFinite(sec)) {
        times.push(min * 60 + sec + (Number.isFinite(frac) ? frac : 0));
      }
    }
    const text = rawLine.replace(timeRegex, '').trim();
    if (!times.length || !text) continue;
    for (const t of times) {
      rows.push({ t, text });
    }
  }
  rows.sort((a, b) => a.t - b.t);
  const merged: LyricLine[] = [];
  for (const row of rows) {
    const prev = merged[merged.length - 1];
    if (prev && Math.abs(prev.t - row.t) < 0.05 && !prev.translation && prev.text !== row.text) {
      prev.translation = row.text;
    } else {
      merged.push(row);
    }
  }
  return merged;
}

function detectMgQuality(formats?: Array<{ formatType?: string }>): AudioQuality {
  if (!Array.isArray(formats)) return '320k';
  const types = new Set(formats.map((f) => String(f.formatType || '').toUpperCase()));
  if (types.has('ZQ24') || types.has('ZQ')) return 'Hi-Res';
  if (types.has('SQ')) return 'FLAC';
  if (types.has('HQ')) return '320k';
  return '320k';
}

interface MiguSongItem {
  name?: string;
  songId?: string | number;
  copyrightId?: string;
  duration?: number | string;
  album?: string;
  albumId?: string | number;
  img1?: string;
  img2?: string;
  img3?: string;
  lrcUrl?: string;
  mrcUrl?: string;
  singerList?: Array<{ id?: string | number; name?: string }>;
  audioFormats?: Array<{ formatType?: string }>;
}

export async function searchMg(keyword: string, limit = 30, page = 1): Promise<UnifiedTrack[]> {
  const q = keyword.trim();
  if (!q) return [];
  try {
    const ts = String(Date.now());
    const sign = md5Hex(`${q}${MG_SIGNATURE_MD5}${MG_SIGN_APP}${MG_DEVICE_ID}${ts}`).toLowerCase();
    const searchSwitch = encodeURIComponent(
      JSON.stringify({
        song: 1,
        album: 0,
        singer: 0,
        tagSong: 1,
        mvSong: 0,
        bestShow: 1,
        songlist: 0,
        lyricSong: 0,
      })
    );
    const url =
      `https://jadeite.migu.cn/music_search/v3/search/searchAll` +
      `?isCorrect=0&isCopyright=1&searchSwitch=${searchSwitch}` +
      `&pageSize=${limit}&text=${encodeURIComponent(q)}&pageNo=${Math.max(1, page)}&sort=0&sid=USS`;

    const res = await unifiedHttp({
      url,
      method: 'GET',
      headers: {
        uiVersion: 'A_music_3.6.1',
        deviceId: MG_DEVICE_ID,
        timestamp: ts,
        sign,
        channel: '0146921',
        'User-Agent':
          'Mozilla/5.0 (Linux; U; Android 11.0.0; zh-cn; MI 11 Build/OPR1.170623.032) AppleWebKit/534.30 (KHTML, like Gecko) Version/4.0 Mobile Safari/534.30',
      },
      timeout: 4500,
    });

    if (res.status < 200 || res.status >= 400) return [];
    const payload = res.data as {
      code?: string;
      songResultData?: {
        resultList?: MiguSongItem[][];
      };
    };
    const groups = payload?.songResultData?.resultList;
    if (!Array.isArray(groups) || groups.length === 0) return [];

    const out: UnifiedTrack[] = [];
    const seen = new Set<string>();
    for (const group of groups) {
      if (!Array.isArray(group) || group.length === 0) continue;
      const item = group.find((g) => Boolean(g?.copyrightId)) || group[0];
      if (!item) continue;

      const copyrightId = String(item.copyrightId || '').trim();
      const songId = String(item.songId || copyrightId).trim();
      if (!copyrightId && !songId) continue;
      const dedupeKey = copyrightId || songId;
      if (seen.has(dedupeKey)) continue;
      seen.add(dedupeKey);

      const title = String(item.name || '未知曲目').trim();
      const artist =
        (item.singerList || [])
          .map((s) => s?.name)
          .filter(Boolean)
          .join(' / ') || '未知歌手';
      const firstArtistId = item.singerList?.[0]?.id ? String(item.singerList[0].id) : undefined;
      const album = String(item.album || '').trim() || '咪咕音乐';
      const dur = Math.max(0, Number(item.duration || 0));
      const coverUrl = normalizeMiguAssetUrl(item.img3 || item.img2 || item.img1);
      const lrcUrl = normalizeMiguAssetUrl(item.lrcUrl);

      out.push({
        id: `mg_${dedupeKey}`,
        title,
        artist,
        artistId: firstArtistId,
        album,
        albumId: item.albumId ? String(item.albumId) : undefined,
        platform: 'MG',
        platformId: songId,
        songmid: copyrightId || songId,
        copyrightId: copyrightId || songId,
        lrcUrl,
        quality: detectMgQuality(item.audioFormats),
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

export async function fetchMgLyrics(lrcUrl?: string): Promise<LyricLine[]> {
  const url = normalizeMiguAssetUrl(lrcUrl);
  if (!url) return [];
  try {
    const res = await unifiedHttp({
      url,
      method: 'GET',
      responseType: 'text',
      timeout: 5000,
    });
    if (res.status < 200 || res.status >= 400 || typeof res.data !== 'string') return [];
    return parseLrcText(res.data);
  } catch {
    return [];
  }
}
