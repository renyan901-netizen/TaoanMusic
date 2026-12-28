import type { AudioQuality, CollectedAlbum, FavoriteArtist, LyricLine, MixedPlaylist, SearchArtist, TrackComment, UnifiedTrack } from '../../types/music';
import { getNativeCookiesForUrl, unifiedHttp } from '../httpClient';
import { eapi, weapi } from '../crypto/wyCrypto';
import { parseLrc } from '../lrcParser';
import { pickColorPalette } from '../presets';

const WY_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';

function extractCsrf(cookie?: string): string {
  if (!cookie) return '';
  const m = cookie.match(/__csrf=([^;\s]+)/);
  return m ? m[1] : '';
}

function buildWyHeaders(cookie?: string): Record<string, string> {
  const baseClientCookie = 'os=pc; appver=3.0.18.203152; channel=netease';
  const mergedCookie = cookie ? `${baseClientCookie}; ${cookie}` : baseClientCookie;
  return {
    'User-Agent': WY_UA,
    Origin: 'https://music.163.com',
    Referer: 'https://music.163.com/',
    Cookie: mergedCookie,
  };
}

async function weapiPost(
  path: string,
  payload: Record<string, unknown>,
  cookie?: string
): Promise<{ data: Record<string, unknown>; headers: Record<string, string> }> {
  const csrf_token = extractCsrf(cookie);
  const form = weapi({ ...payload, csrf_token });
  const sep = path.includes('?') ? '&' : '?';
  const url = `https://music.163.com${path}${csrf_token ? `${sep}csrf_token=${csrf_token}` : ''}`;
  const res = await unifiedHttp({
    url,
    method: 'POST',
    headers: buildWyHeaders(cookie),
    form,
    timeout: 12000,
  });
  return {
    data: (res.data && typeof res.data === 'object' ? res.data : {}) as Record<string, unknown>,
    headers: res.headers,
  };
}

async function eapiPost(
  host: 'interface' | 'interface3',
  apiPath: string,
  payload: Record<string, unknown>,
  cookie?: string
): Promise<Record<string, unknown>> {
  const form = eapi(apiPath, payload);
  const eapiPath = apiPath.replace(/^\/api/, '/eapi');
  const url = `https://${host}.music.163.com${eapiPath}`;
  const res = await unifiedHttp({
    url,
    method: 'POST',
    headers: buildWyHeaders(cookie),
    form,
    timeout: 12000,
  });
  return (res.data && typeof res.data === 'object' ? res.data : {}) as Record<string, unknown>;
}

function mapWySong(s: Record<string, unknown>): UnifiedTrack {
  const id = String(s.id || '');
  const ar = (s.ar || s.artists || []) as Array<{ name?: string; id?: number }>;
  const al = (s.al || s.album || {}) as { name?: string; picUrl?: string; id?: number };
  const dt = Number(s.dt || s.duration || 210000);
  const title = String(s.name || '未知歌曲');
  const artist = ar.map((a) => a.name).filter(Boolean).join(' / ') || '未知歌手';

  return {
    id: `wy_${id}`,
    platformId: id,
    songmid: id,
    title,
    artist,
    artistId: ar[0]?.id ? `wy_ar_${ar[0].id}` : undefined,
    album: al.name || '未知专辑',
    albumId: al.id ? `wy_al_${al.id}` : undefined,
    platform: 'WY',
    quality: s.hr ? 'Hi-Res' : s.sq ? 'FLAC' : '320k',
    duration: Math.max(1, Math.round(dt / 1000)),
    coverUrl: al.picUrl ? `${al.picUrl.replace(/^http:\/\//, 'https://')}?param=400y400` : undefined,
    colors: pickColorPalette(title + artist),
  };
}

/* ============================================================================
   1. Real QR Code Login & Cookie Verification
   ============================================================================ */

function extractNeteaseCookies(rawSetCookie: string, nativeCookieFallback = ''): string {
  const combined = `${rawSetCookie}; ${nativeCookieFallback}`;
  const wanted = ['MUSIC_U', '__csrf', 'NMTID', 'MUSIC_A_T', 'MUSIC_R_T', 'MUSIC_A'];
  const map = new Map<string, string>();
  for (const key of wanted) {
    const m = combined.match(new RegExp(`(?:^|[,;\\s])${key}=([^;,\\s]+)`));
    if (m && m[1]) map.set(key, m[1]);
  }
  return Array.from(map.entries())
    .map(([k, v]) => `${k}=${v}`)
    .join('; ');
}

export async function createWyQrKey(): Promise<{ unikey: string; qrUrl: string } | null> {
  try {
    const { data } = await weapiPost('/weapi/login/qrcode/unikey', { type: 1 });
    const unikey = String(data.unikey || '');
    if (!unikey) return null;
    return {
      unikey,
      qrUrl: `https://music.163.com/login?codekey=${unikey}`,
    };
  } catch {
    return null;
  }
}

export async function checkWyQrStatus(
  unikey: string
): Promise<{ code: number; message: string; cookie?: string }> {
  try {
    const { data, headers } = await weapiPost('/weapi/login/qrcode/client/login', {
      key: unikey,
      type: 1,
    });
    const code = Number(data.code || 0);
    const message = String(data.message || '');
    if (code === 803) {
      const setCookie = headers['set-cookie'] || '';
      const nativeCookies = await getNativeCookiesForUrl('https://music.163.com');
      const cookie = extractNeteaseCookies(setCookie, nativeCookies);
      return { code, message: '登录成功', cookie };
    }
    return { code, message };
  } catch {
    return { code: 0, message: '检查扫码状态失败' };
  }
}

export async function sendWySmsCaptcha(phone: string): Promise<{ ok: boolean; message: string }> {
  try {
    const { data } = await weapiPost('/weapi/sms/captcha/sent', {
      cellphone: phone.trim(),
      ctcode: '86',
    });
    if (Number(data.code) === 200) {
      return { ok: true, message: '验证码已发送至手机' };
    }
    return { ok: false, message: String(data.message || '发送验证码失败') };
  } catch {
    return { ok: false, message: '发送验证码请求失败' };
  }
}

export async function loginWyWithCaptcha(
  phone: string,
  captcha: string
): Promise<{ ok: boolean; cookie?: string; message: string }> {
  try {
    const { data, headers } = await weapiPost('/weapi/login/cellphone', {
      phone: phone.trim(),
      countrycode: '86',
      captcha: captcha.trim(),
      rememberLogin: 'true',
      os: 'pc',
      type: '1',
    });
    if (Number(data.code) === 200) {
      const setCookie = headers['set-cookie'] || '';
      const nativeCookies = await getNativeCookiesForUrl('https://music.163.com');
      const cookie = extractNeteaseCookies(setCookie, nativeCookies);
      return { ok: true, cookie, message: '登录成功' };
    }
    return { ok: false, message: String(data.message || `登录失败 (${data.code})`) };
  } catch {
    return { ok: false, message: '手机号登录请求失败' };
  }
}

export async function verifyWyCookie(
  cookie: string
): Promise<{ ok: boolean; nickname: string; uid: string; vip: string; vipType: number; avatarUrl?: string }> {
  try {
    const { data } = await weapiPost('/weapi/nuser/account/get', {}, cookie);
    const account = (data.account || {}) as { id?: number; vipType?: number };
    const profile = (data.profile || {}) as { nickname?: string; userId?: number; avatarUrl?: string };
    if (profile.nickname || account.id) {
      const vipType = Number(account.vipType || 0);
      return {
        ok: true,
        nickname: profile.nickname || `网易云_${account.id}`,
        uid: String(profile.userId || account.id || ''),
        vip: vipType > 0 ? '黑胶 VIP' : '官方账号',
        vipType,
        avatarUrl: profile.avatarUrl,
      };
    }
  } catch {
    // ignore
  }
  return { ok: false, nickname: '', uid: '', vip: '未登录', vipType: 0 };
}

/**
 * Silently renew Netease MUSIC_U / __csrf session token via /weapi/login/token/refresh.
 * Merges renewed keys on top of existing cookie and NEVER wipes existing credentials on error.
 */
export async function refreshWySessionCookie(currentCookie: string): Promise<string | null> {
  if (!currentCookie.trim()) return null;
  try {
    const { data, headers } = await weapiPost('/weapi/login/token/refresh', {}, currentCookie);
    if (Number(data.code) !== 200) return null;
    const setCookie = headers['set-cookie'] || '';
    const nativeCookies = await getNativeCookiesForUrl('https://music.163.com');
    const fresh = extractNeteaseCookies(setCookie, nativeCookies);
    if (!fresh) return null;

    // Merge fresh keys onto existing cookie so we never drop any valid fields
    const map = new Map<string, string>();
    for (const part of `${currentCookie}; ${fresh}`.split(';')) {
      const idx = part.indexOf('=');
      if (idx <= 0) continue;
      const k = part.slice(0, idx).trim();
      const v = part.slice(idx + 1).trim();
      if (k && v) map.set(k, v);
    }
    return Array.from(map.entries())
      .map(([k, v]) => `${k}=${v}`)
      .join('; ');
  } catch {
    return null;
  }
}

/* ============================================================================
   2. Song Detail Hydration, Hot Chart, Daily Recommend, Heartbeat Mode
   ============================================================================ */

export async function fetchWySongDetails(ids: string[], cookie?: string): Promise<UnifiedTrack[]> {
  if (!ids.length) return [];
  const chunkSize = 200;
  const chunks: string[][] = [];
  for (let i = 0; i < ids.length; i += chunkSize) {
    chunks.push(ids.slice(i, i + chunkSize));
  }

  const allSongs: UnifiedTrack[] = [];
  // Process up to 3 chunks in parallel for fast full-playlist hydration
  for (let i = 0; i < chunks.length; i += 3) {
    const group = chunks.slice(i, i + 3);
    const results = await Promise.all(
      group.map(async (batch) => {
        try {
          const c = JSON.stringify(batch.map((id) => ({ id: Number(id) })));
          const { data } = await weapiPost(
            '/weapi/v3/song/detail',
            { c, ids: `[${batch.join(',')}]` },
            cookie
          );
          const songs = (data.songs || []) as Array<Record<string, unknown>>;
          if (songs.length) return songs.map((s) => mapWySong(s));
        } catch {
          // fallback to public GET below
        }
        try {
          const c = JSON.stringify(batch.map((id) => ({ id: Number(id) })));
          const res = await unifiedHttp({
            url: `https://music.163.com/api/v3/song/detail?c=${encodeURIComponent(c)}`,
            method: 'GET',
            headers: buildWyHeaders(cookie),
            timeout: 12000,
          });
          const d = (res.data && typeof res.data === 'object' ? res.data : {}) as {
            songs?: Array<Record<string, unknown>>;
          };
          return (d.songs || []).map((s) => mapWySong(s));
        } catch {
          return [];
        }
      })
    );
    for (const r of results) allSongs.push(...r);
  }
  return allSongs;
}

export type ChartCategory = 'hot' | 'region' | 'genre' | 'global';

export interface PublicChartItem {
  id: string;
  boardId: string;
  title: string;
  subtitle: string;
  category: ChartCategory;
  categoryLabel: string;
  coverUrl?: string;
  gradient: string;
}

const CHART_GRADIENTS = [
  'from-indigo-500 via-violet-500 to-purple-500',
  'from-rose-500 via-pink-500 to-red-400',
  'from-emerald-500 via-teal-500 to-cyan-400',
  'from-amber-500 via-orange-500 to-yellow-400',
  'from-sky-500 via-blue-500 to-indigo-400',
  'from-fuchsia-500 via-purple-500 to-pink-500',
];

function classifyChartByName(name: string): { category: ChartCategory; categoryLabel: string } {
  if (/飙升|新歌|原创|热歌|热搜|TOP500|流行指数|巅峰|黑胶|赏音|红心|听歌识曲|潜力|网络热歌|抖音|快手/i.test(name)) {
    return { category: 'hot', categoryLabel: '热门官方' };
  }
  if (/Billboard|UK|Oricon|iTunes|Beatport|Melon|全球|公告牌|公信榜|英国|美国|法国|德国|俄罗斯/i.test(name)) {
    return { category: 'global', categoryLabel: '全球榜单' };
  }
  if (/华语|欧美|日语|日本|韩语|韩国|粤语|港台|内地|台湾|香港|泰语|越南|俄语|法语|西班牙|东南亚/i.test(name)) {
    return { category: 'region', categoryLabel: '地区榜' };
  }
  return { category: 'genre', categoryLabel: '曲风特色' };
}

export async function fetchWyAllCharts(): Promise<PublicChartItem[]> {
  try {
    let rawList: Array<Record<string, unknown>> = [];
    try {
      const { data } = await weapiPost('/weapi/toplist', {});
      if (Array.isArray(data.list)) rawList = data.list as Array<Record<string, unknown>>;
    } catch {
      // fallback below
    }
    if (!rawList.length) {
      const res = await unifiedHttp({
        url: 'https://music.163.com/api/toplist',
        method: 'GET',
        headers: buildWyHeaders(),
        timeout: 12000,
      });
      const d = res.data as { list?: Array<Record<string, unknown>> };
      if (Array.isArray(d?.list)) rawList = d.list;
    }

    return rawList
      .filter((item) => item.id && item.name)
      .map((item, idx) => {
        const boardId = String(item.id);
        const title = String(item.name);
        const subtitle = String(item.updateFrequency || '每日更新');
        const coverRaw = String(item.coverImgUrl || '');
        const coverUrl = coverRaw ? `${coverRaw.replace(/^http:\/\//, 'https://')}?param=300y300` : undefined;
        const { category, categoryLabel } = classifyChartByName(title);
        return {
          id: `wy_chart_${boardId}`,
          boardId,
          title,
          subtitle,
          category,
          categoryLabel,
          coverUrl,
          gradient: CHART_GRADIENTS[idx % CHART_GRADIENTS.length],
        };
      });
  } catch {
    return [];
  }
}

/**
 * Fetches public Netease playlists by genre / region category (no login required)
 */
export async function fetchWyPublicPlaylists(_platform: string = 'wy', cat = '全部'): Promise<MixedPlaylist[]> {
  let raw: Array<{
    id?: number;
    name?: string;
    coverImgUrl?: string;
    trackCount?: number;
    playCount?: number;
  }> = [];
  try {
    const { data } = await weapiPost('/weapi/playlist/list', {
      cat,
      order: 'hot',
      limit: 30,
      offset: 0,
      total: true,
    });
    if (Array.isArray(data.playlists)) {
      raw = data.playlists as typeof raw;
    }
  } catch {
    // fallback to public GET below
  }

  if (!raw.length) {
    try {
      const res = await unifiedHttp({
        url: `https://music.163.com/api/playlist/list?cat=${encodeURIComponent(cat)}&order=hot&limit=30&offset=0`,
        method: 'GET',
        headers: buildWyHeaders(),
        timeout: 12000,
      });
      const d = (res.data && typeof res.data === 'object' ? res.data : {}) as {
        playlists?: typeof raw;
      };
      if (Array.isArray(d.playlists)) raw = d.playlists;
    } catch {
      // ignore
    }
  }

  return raw.map((p) => {
    const pid = String(p.id || '');
    const palette = pickColorPalette(p.name || pid);
    const plays = p.playCount ? `${Math.round(p.playCount / 10000)}万播放` : `${p.trackCount || 0}首`;
    return {
      id: `wy_pl_${pid}`,
      title: p.name || '精选歌单',
      tags: [cat === '全部' ? 'WY' : cat, plays],
      colors: [palette[0], palette[1]],
      coverUrl: p.coverImgUrl ? `${p.coverImgUrl.replace(/^http:\/\//, 'https://')}?param=300y300` : undefined,
      trackIds: [],
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
  });
}

async function fetchWyPlaylistDetailPublicFallback(
  playlistId: string,
  limit = 100,
  cookie?: string
): Promise<UnifiedTrack[]> {
  try {
    const res = await unifiedHttp({
      url: `https://music.163.com/api/v6/playlist/detail?id=${encodeURIComponent(playlistId)}&n=${limit}`,
      method: 'GET',
      headers: buildWyHeaders(cookie),
      timeout: 12000,
    });
    const d = (res.data && typeof res.data === 'object' ? res.data : {}) as {
      playlist?: { tracks?: Array<Record<string, unknown>>; trackIds?: Array<{ id?: number }> };
    };
    const tracks = d.playlist?.tracks || [];
    if (tracks.length) return tracks.slice(0, limit).map((s) => mapWySong(s));
    const ids = (d.playlist?.trackIds || [])
      .slice(0, limit)
      .map((x) => String(x.id || ''))
      .filter(Boolean);
    if (ids.length) return fetchWySongDetails(ids, cookie);
  } catch {
    // try legacy v1 public endpoint below
  }

  try {
    const res = await unifiedHttp({
      url: `https://music.163.com/api/playlist/detail?id=${encodeURIComponent(playlistId)}`,
      method: 'GET',
      headers: buildWyHeaders(cookie),
      timeout: 12000,
    });
    const d = (res.data && typeof res.data === 'object' ? res.data : {}) as {
      result?: { tracks?: Array<Record<string, unknown>> };
      playlist?: { tracks?: Array<Record<string, unknown>> };
    };
    const tracks = d.result?.tracks || d.playlist?.tracks || [];
    if (tracks.length) return tracks.slice(0, limit).map((s) => mapWySong(s));
  } catch {
    // ignore
  }
  return [];
}

export async function fetchWyPlaylistTracks(playlistId: string, cookie?: string): Promise<UnifiedTrack[]> {
  try {
    const { data } = await weapiPost(
      '/weapi/v3/playlist/detail',
      { id: playlistId, n: 100000, s: 0 },
      cookie
    );
    const playlist = (data.playlist || {}) as {
      tracks?: Array<Record<string, unknown>>;
      trackIds?: Array<{ id?: number }>;
    };
    const allIds = (playlist.trackIds || [])
      .map((x) => String(x.id || ''))
      .filter(Boolean);

    if (allIds.length > (playlist.tracks?.length || 0)) {
      // Hydrate ALL songs in batches of 200
      const hydrated = await fetchWySongDetails(allIds, cookie);
      if (hydrated.length) return hydrated;
    }
    if (playlist.tracks?.length) {
      return playlist.tracks.map((s) => mapWySong(s));
    }
  } catch {
    // fallback below
  }
  return fetchWyPlaylistDetailPublicFallback(playlistId, 120, cookie);
}

export async function fetchWyHotChart(boardId = '3778678', cookie?: string): Promise<UnifiedTrack[]> {
  try {
    const { data } = await weapiPost(
      '/weapi/v3/playlist/detail',
      { id: boardId, n: 50, s: 0 },
      cookie
    );
    const playlist = (data.playlist || {}) as {
      tracks?: Array<Record<string, unknown>>;
      trackIds?: Array<{ id?: number }>;
    };
    if (playlist.tracks && playlist.tracks.length >= 5) {
      return playlist.tracks.slice(0, 50).map((s) => mapWySong(s));
    }
    const ids = (playlist.trackIds || [])
      .slice(0, 50)
      .map((x) => String(x.id || ''))
      .filter(Boolean);
    if (ids.length) {
      const hydrated = await fetchWySongDetails(ids, cookie);
      if (hydrated.length) return hydrated;
    }
  } catch {
    // fallback below
  }
  return fetchWyPlaylistDetailPublicFallback(boardId, 50, cookie);
}

export async function fetchWyDailyRecommend(cookie: string): Promise<UnifiedTrack[]> {
  try {
    const { data } = await weapiPost(
      '/weapi/v3/discovery/recommend/songs',
      { offset: 0, total: true, limit: 30 },
      cookie
    );
    const inner = (data.data || {}) as { dailySongs?: Array<Record<string, unknown>> };
    const songs = inner.dailySongs || [];
    return songs.map((s) => mapWySong(s));
  } catch {
    return [];
  }
}

export async function fetchWyHeartbeat(
  playlistId: string,
  songId: string,
  cookie: string
): Promise<UnifiedTrack[]> {
  try {
    const { data } = await weapiPost(
      '/weapi/playmode/intelligence/list',
      {
        playlistId,
        songId,
        type: 'fromPlayOne',
        startMusicId: songId,
        count: '50',
      },
      cookie
    );
    const list = (data.data || []) as Array<{ id?: number; songInfo?: Record<string, unknown> }>;
    const hydrated: UnifiedTrack[] = [];
    const missingIds: string[] = [];
    for (const item of list) {
      if (item.songInfo && item.songInfo.id) {
        hydrated.push(mapWySong(item.songInfo));
      } else if (item.id) {
        missingIds.push(String(item.id));
      }
    }
    if (missingIds.length) {
      hydrated.push(...(await fetchWySongDetails(missingIds.slice(0, 30), cookie)));
    }
    return hydrated;
  } catch {
    return [];
  }
}

export async function fetchWyUserPlaylists(
  uid: string,
  cookie: string
): Promise<{ playlists: MixedPlaylist[]; likedPlaylistId?: string }> {
  try {
    const { data } = await weapiPost(
      '/weapi/user/playlist',
      { uid, limit: 50, offset: 0, includeVideo: false },
      cookie
    );
    const raw = (data.playlist || []) as Array<{
      id?: number;
      name?: string;
      coverImgUrl?: string;
      trackCount?: number;
      specialType?: number;
    }>;
    let likedPlaylistId: string | undefined;
    const playlists: MixedPlaylist[] = raw.slice(0, 12).map((p) => {
      const pid = String(p.id || '');
      if (p.specialType === 5) likedPlaylistId = pid;
      const palette = pickColorPalette(p.name || pid);
      return {
        id: `wy_pl_${pid}`,
        title: p.name || '网易云歌单',
        tags: ['WY', `${p.trackCount || 0}首`],
        colors: [palette[0], palette[1]],
        coverUrl: p.coverImgUrl ? `${p.coverImgUrl.replace(/^http:\/\//, 'https://')}?param=300y300` : undefined,
        trackIds: [],
        createdAt: Date.now(),
        updatedAt: Date.now(),
      };
    });
    return { playlists, likedPlaylistId };
  } catch {
    return { playlists: [] };
  }
}

export async function fetchWySubArtists(cookie: string): Promise<FavoriteArtist[]> {
  try {
    const { data } = await weapiPost('/weapi/artist/sublist', { limit: 30, offset: 0, total: true }, cookie);
    const raw = (data.data || []) as Array<{
      id?: number;
      name?: string;
      picUrl?: string;
      img1v1Url?: string;
      musicSize?: number;
      albumSize?: number;
    }>;
    return raw
      .filter((a) => a?.id && a?.name)
      .slice(0, 20)
      .map((a) => {
        const name = String(a.name).trim();
        const pal = pickColorPalette(name);
        const pic = (a.picUrl || a.img1v1Url || '').replace(/^http:\/\//i, 'https://');
        return {
          id: `wy_ar_${a.id}`,
          name,
          genre: `网易云 · ${a.musicSize || 0} 首歌曲`,
          fans: `${a.albumSize || 0} 张专辑`,
          followed: true,
          colors: [pal[0], pal[1]],
          avatarUrl: pic ? `${pic}?param=240y240` : undefined,
          trackIds: [],
        };
      });
  } catch {
    return [];
  }
}

export async function fetchWySubAlbums(cookie: string): Promise<CollectedAlbum[]> {
  try {
    const { data } = await weapiPost('/weapi/album/sublist', { limit: 20, offset: 0, total: true }, cookie);
    const raw = (data.data || []) as Array<{
      id?: number;
      name?: string;
      picUrl?: string;
      size?: number;
      artists?: Array<{ name?: string }>;
    }>;
    return raw
      .filter((al) => al?.id && al?.name)
      .slice(0, 16)
      .map((al) => {
        const title = String(al.name).trim();
        const artist = (al.artists || []).map((x) => x.name).filter(Boolean).join(' / ') || '网易云歌手';
        const pal = pickColorPalette(title + artist);
        const pic = (al.picUrl || '').replace(/^http:\/\//i, 'https://');
        return {
          id: `wy_al_${al.id}`,
          title,
          artist,
          year: 'WY',
          colors: [pal[0], pal[1]],
          coverUrl: pic ? `${pic}?param=300y300` : undefined,
          trackIds: [],
        };
      });
  } catch {
    return [];
  }
}

export async function fetchWyLikedIds(uid: string, cookie: string): Promise<string[]> {
  try {
    const { data } = await weapiPost('/weapi/song/like/get', { uid: String(uid) }, cookie);
    const ids = (data.ids || []) as Array<number | string>;
    return ids.map((id) => `wy_${id}`);
  } catch {
    return [];
  }
}

export async function syncWyLikeSong(songId: string, like: boolean, cookie: string): Promise<boolean> {
  try {
    const { data } = await weapiPost(
      '/weapi/song/like',
      { trackId: songId, like, time: 3, alg: 'itembased' },
      cookie
    );
    return Number(data.code) === 200;
  } catch {
    return false;
  }
}

export async function scrobbleWyPlay(songId: string, timeSec: number, cookie: string): Promise<void> {
  try {
    await weapiPost(
      '/weapi/feedback/weblog',
      {
        logs: JSON.stringify([
          {
            action: 'play',
            json: {
              id: Number(songId),
              download: 0,
              type: 'song',
              sourceId: '',
              time: Math.round(timeSec),
              end: 'playend',
              wifi: 0,
            },
          },
        ]),
      },
      cookie
    );
  } catch {
    // non-fatal
  }
}

/* ============================================================================
   3. Search, YRC Word-by-Word Lyrics, Hot Comments, Official Audio URL
   ============================================================================ */

export async function searchWy(
  keyword: string,
  limit = 50,
  cookie?: string,
  page = 1
): Promise<UnifiedTrack[]> {
  const offset = Math.max(0, (page - 1) * limit);
  // Primary: EAPI /api/search/song/list/page (exact match to lx-netease-music-mobile)
  try {
    const data = await eapiPost(
      'interface',
      '/api/search/song/list/page',
      {
        keyword,
        needCorrect: '1',
        channel: 'typing',
        offset,
        scene: 'normal',
        total: true,
        limit,
      },
      cookie
    );
    const inner = (data.data || {}) as {
      resources?: Array<{ baseInfo?: { simpleSongData?: Record<string, unknown> } }>;
    };
    const items = inner.resources || [];
    const mapped = items
      .map((r) => r.baseInfo?.simpleSongData)
      .filter((x): x is Record<string, unknown> => Boolean(x && x.id))
      .map((s) => mapWySong(s));
    if (mapped.length) return mapped;
  } catch {
    // fall through to cloudsearch
  }

  // Fallback: cloudsearch/pc
  try {
    const url = `https://music.163.com/api/cloudsearch/pc?s=${encodeURIComponent(keyword)}&type=1&limit=${limit}&offset=${offset}`;
    const res = await unifiedHttp({ url, method: 'POST', headers: buildWyHeaders(cookie), timeout: 10000 });
    const data = res.data as { result?: { songs?: Array<Record<string, unknown>> } };
    return (data?.result?.songs || []).map((s) => mapWySong(s));
  } catch {
    return [];
  }
}

export async function fetchWyLyrics(songId: string, cookie?: string): Promise<LyricLine[]> {
  try {
    const data = await eapiPost(
      'interface3',
      '/api/song/lyric/v1',
      { id: songId, cp: false, tv: 0, lv: 0, rv: 0, kv: 0, yv: 0, ytv: 0, yrv: 0 },
      cookie
    );
    const yrc = (data.yrc as { lyric?: string } | undefined)?.lyric;
    const lrc = (data.lrc as { lyric?: string } | undefined)?.lyric;
    const tlyric = (data.tlyric as { lyric?: string } | undefined)?.lyric;
    const ytlrc = (data.ytlrc as { lyric?: string } | undefined)?.lyric;
    if (yrc && yrc.trim()) {
      const parsed = parseLrc(yrc, ytlrc || tlyric);
      if (parsed.length) return parsed;
    }
    if (lrc && lrc.trim()) {
      return parseLrc(lrc, tlyric);
    }
  } catch {
    // fallback anonymous GET
  }

  try {
    const url = `https://music.163.com/api/song/lyric/v1?id=${encodeURIComponent(songId)}&lv=-1&kv=-1&tv=-1&rv=-1&yv=1`;
    const res = await unifiedHttp({ url, method: 'GET', headers: buildWyHeaders(cookie), timeout: 8000 });
    const d = res.data as { yrc?: { lyric?: string }; lrc?: { lyric?: string }; tlyric?: { lyric?: string } };
    if (d?.yrc?.lyric) {
      const parsed = parseLrc(d.yrc.lyric, d.tlyric?.lyric);
      if (parsed.length) return parsed;
    }
    if (d?.lrc?.lyric) return parseLrc(d.lrc.lyric, d.tlyric?.lyric);
  } catch {
    // ignore
  }
  return [];
}

export async function fetchWyComments(songId: string, cookie?: string): Promise<TrackComment[]> {
  try {
    const rid = `R_SO_4_${songId}`;
    const { data } = await weapiPost(
      `/weapi/v1/resource/hotcomments/${rid}`,
      { rid, limit: 15, offset: 0, beforeTime: Date.now() },
      cookie
    );
    const list = (data.hotComments || []) as Array<{
      commentId?: number;
      content?: string;
      timeStr?: string;
      likedCount?: number;
      user?: { nickname?: string };
    }>;
    return list.map((c, idx) => ({
      id: String(c.commentId || idx),
      user: c.user?.nickname || '网易云乐迷',
      time: c.timeStr || '热评',
      text: c.content || '',
      likes: c.likedCount || 0,
    }));
  } catch {
    return [];
  }
}

function mapQualityToWyLevel(q: AudioQuality): { level: string; encodeType: string } {
  switch (q) {
    case 'Hi-Res':
      return { level: 'hires', encodeType: 'flac' };
    case 'FLAC':
      return { level: 'lossless', encodeType: 'flac' };
    case '320k':
      return { level: 'exhigh', encodeType: 'aac' };
    default:
      return { level: 'standard', encodeType: 'aac' };
  }
}

export async function resolveWyOfficialUrl(
  songId: string,
  preferredQuality: AudioQuality = '320k',
  cookie?: string
): Promise<{ url: string; quality: AudioQuality } | null> {
  if (!songId || songId.startsWith('demo_')) return null;

  const { level, encodeType } = mapQualityToWyLevel(preferredQuality);
  try {
    const { data } = await weapiPost(
      '/weapi/song/enhance/player/url/v1',
      { ids: `[${songId}]`, level, encodeType },
      cookie
    );
    const item = ((data.data || []) as Array<{ url?: string; freeTrialInfo?: unknown; level?: string }>)[0];
    if (item?.url && !item.freeTrialInfo) {
      const actualQ: AudioQuality =
        item.level === 'hires' || item.level === 'jymaster'
          ? 'Hi-Res'
          : item.level === 'lossless'
          ? 'FLAC'
          : item.level === 'exhigh'
          ? '320k'
          : '128k';
      return {
        url: item.url.replace(/^http:\/\//, 'https://'),
        quality: actualQ,
      };
    }
  } catch {
    // ignore
  }

  return null;
}

export async function searchWyArtists(
  keyword: string,
  limit = 10,
  cookie?: string
): Promise<SearchArtist[]> {
  const q = keyword.trim();
  if (!q) return [];
  try {
    const { data } = await weapiPost(
      '/weapi/cloudsearch/get/web',
      { s: q, type: 100, limit, offset: 0, total: true },
      cookie
    );
    const artists = (data.result as { artists?: Array<Record<string, unknown>> })?.artists || [];
    return artists
      .map((a): SearchArtist | null => {
        const id = String(a.id || '');
        const name = String(a.name || '').trim();
        if (!id || !name) return null;
        const rawPic = String(a.img1v1Url || a.picUrl || '');
        const palette = pickColorPalette(name);
        return {
          id: `wy_ar_${id}`,
          platform: 'WY',
          platformArtistId: id,
          name,
          avatarUrl: rawPic && rawPic.startsWith('http') ? `${rawPic.replace(/^http:\/\//, 'https://')}?param=240y240` : undefined,
          songCount: Number(a.musicSize || 0) || undefined,
          colors: [palette[0], palette[1]],
        };
      })
      .filter((x): x is SearchArtist => Boolean(x));
  } catch {
    return [];
  }
}

export async function fetchWyArtistSongsPage(
  artistId: string,
  page = 1,
  limit = 100,
  cookie?: string
): Promise<{ tracks: UnifiedTrack[]; hasMore: boolean; total?: number; failed?: boolean }> {
  if (!artistId) return { tracks: [], hasMore: false };
  const offset = Math.max(0, (page - 1) * limit);

  // 1. Primary: paginated /weapi/v1/artist/songs (retry once on transient error / rate-limit)
  let hadError = false;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      if (attempt > 0) await new Promise((r) => setTimeout(r, 380));
      const { data } = await weapiPost(
        '/weapi/v1/artist/songs',
        {
          id: artistId,
          private_cloud: 'true',
          work_type: 1,
          order: 'hot',
          offset,
          limit,
        },
        cookie
      );
      const code = Number(data.code ?? 200);
      if (code !== 200) {
        hadError = true;
        continue;
      }
      const songs = (data.songs as Array<Record<string, unknown>>) || [];
      const total = Number(data.total || 0) || undefined;
      const more = Boolean(data.more) || (total ? offset + songs.length < total : songs.length >= limit);
      if (songs.length) {
        return {
          tracks: songs.map((s) => mapWySong(s)),
          hasMore: more,
          total,
        };
      }
      // Valid empty page at end of list
      if (page > 1) return { tracks: [], hasMore: false, total };
      break;
    } catch {
      hadError = true;
    }
  }

  if (page > 1) return { tracks: [], hasMore: hadError, failed: hadError };

  // 2. Fallback (page 1): /weapi/artist/top/song
  try {
    const { data } = await weapiPost('/weapi/artist/top/song', { id: artistId }, cookie);
    const songs = (data.songs as Array<Record<string, unknown>>) || [];
    if (songs.length) return { tracks: songs.map((s) => mapWySong(s)), hasMore: false, total: songs.length };
  } catch {
    // fallback to v1 artist detail
  }
  try {
    const { data } = await weapiPost(`/weapi/v1/artist/${encodeURIComponent(artistId)}`, {}, cookie);
    const hotSongs = (data.hotSongs as Array<Record<string, unknown>>) || [];
    if (hotSongs.length) return { tracks: hotSongs.map((s) => mapWySong(s)), hasMore: false, total: hotSongs.length };
  } catch {
    // ignore
  }
  return { tracks: [], hasMore: false };
}
