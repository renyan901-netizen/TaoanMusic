import type { MixedPlaylist, UnifiedTrack } from '../../types/music';
import { unifiedHttp } from '../httpClient';
import { md5Hex } from '../crypto/wyCrypto';
import { pickColorPalette } from '../presets';

const BD_API_ORIGIN = 'https://bd-api.kuwo.cn';
const BD_DEVICE_ID_KEY = 'tamusic_bd_device_id_v1';

function getBodianDeviceId(): string {
  try {
    const existing = typeof localStorage !== 'undefined' ? localStorage.getItem(BD_DEVICE_ID_KEY) : null;
    if (existing && /^[a-f0-9]{32}$/i.test(existing)) return existing.toLowerCase();
  } catch {
    // ignore
  }
  const bytes = new Uint8Array(16);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < 16; i += 1) bytes[i] = Math.floor(Math.random() * 256);
  }
  const id = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(BD_DEVICE_ID_KEY, id);
  } catch {
    // ignore
  }
  return id;
}

function signBodianQuery(path: string, params: Record<string, string>, bodyText = ''): string {
  const query = new URLSearchParams(params).toString();
  const sortedAlnum = Array.from(query)
    .filter((ch) => /[a-z0-9]/i.test(ch))
    .sort()
    .join('');
  let seed = `kuwotest${sortedAlnum}`;
  if (bodyText) {
    seed += md5Hex(`${bodyText}kuwotest`);
  }
  return md5Hex(`${seed}${path}`);
}

function normalizeBodianCover(raw?: unknown): string | undefined {
  if (!raw || typeof raw !== 'string') return undefined;
  const s = raw.trim();
  if (!s) return undefined;
  if (/^https?:\/\//i.test(s)) {
    return s.replace(/^http:\/\//i, 'https://').replace(/img\d*\.kwcdn\.kuwo\.cn/i, 'img4.kuwo.cn');
  }
  return `https://img4.kuwo.cn/star/albumcover/300/${s.replace(/^\/+/, '')}`;
}

export function parseBodianSessionCookie(cookie?: string): { uid: string; token: string } | null {
  if (!cookie) return null;
  const uidMatch = cookie.match(/(?:^|[;\s])uid=([^;\s]+)/i);
  const tokenMatch = cookie.match(/(?:^|[;\s])token=([^;\s]+)/i);
  const uid = uidMatch?.[1]?.trim() || '';
  const token = tokenMatch?.[1]?.trim() || '';
  if (!uid || !token) return null;
  return { uid, token };
}

async function bdRequest<T = Record<string, unknown>>(
  path: string,
  options: {
    method?: 'GET' | 'POST';
    params?: Record<string, string | number | undefined>;
    body?: Record<string, unknown>;
    signed?: boolean;
    session?: { uid: string; token: string } | null;
    timeout?: number;
  } = {}
): Promise<{ code: number; msg?: string; data?: T }> {
  const { method = 'GET', params = {}, body, signed = false, session = null, timeout = 15000 } = options;
  const deviceId = getBodianDeviceId();
  const query: Record<string, string> = {};
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null) query[k] = String(v);
  }
  query.uid = session?.uid ? String(session.uid) : '-1';
  query.token = session?.token || '';
  const bodyText = body !== undefined ? JSON.stringify(body) : '';
  if (signed) {
    query.timestamp = String(Date.now());
    query.sign = signBodianQuery(path, query, bodyText);
  }

  const qs = new URLSearchParams(query).toString();
  const url = `${BD_API_ORIGIN}${path}?${qs}`;
  const headers: Record<string, string> = {
    'User-Agent': 'Dart/3.3 (dart:io)',
    plat: 'win',
    channel: 'W1',
    ver: '1.1.7',
    svrver: '13',
    'api-ver': 'application/json',
    brand: 'Windows',
    net: 'wifi',
    devid: deviceId,
    qimei36: deviceId,
    'Content-Type': 'application/json',
  };
  if (session) {
    headers.uid = session.uid;
    headers.token = session.token;
  }

  const res = await unifiedHttp({
    url,
    method,
    headers,
    ...(bodyText ? { body: bodyText } : {}),
    timeout,
  });
  const payload = (typeof res.data === 'string' ? JSON.parse(res.data) : res.data) as {
    code?: number;
    msg?: string;
    message?: string;
    data?: T;
  };
  return {
    code: Number(payload?.code ?? res.status ?? 0),
    msg: payload?.msg || payload?.message,
    data: payload?.data,
  };
}

/* ============================================================================
   1. Bodian Desktop QR Login (bd-api.kuwo.cn)
   ============================================================================ */
export async function createBdQrKey(): Promise<{ key: string; qrUrl: string; qrImageUrl: string } | null> {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const res = await bdRequest<{ qrCode?: string }>('/api/ucenter/login/qrCode', {
        signed: true,
        timeout: 18000,
      });
      const key = res.data?.qrCode;
      if (res.code === 200 && typeof key === 'string' && key) {
        const qrUrl = `https://bodian-oia.kuwo.cn/bodian/download.html?${new URLSearchParams({
          pageName: 'login_pc',
          pt: '3',
          id: key,
        }).toString()}`;
        const qrImageUrl = `https://api.qrserver.com/v1/create-qr-code/?size=260x260&margin=6&data=${encodeURIComponent(
          qrUrl
        )}`;
        return { key, qrUrl, qrImageUrl };
      }
    } catch {
      if (attempt === 0) await new Promise((r) => setTimeout(r, 450));
    }
  }
  return null;
}

export async function checkBdQrStatus(key: string): Promise<{
  status: 'waiting' | 'scanned' | 'expired' | 'confirmed' | 'error';
  message: string;
  uid?: string;
  nickname?: string;
  cookie?: string;
}> {
  try {
    const stRes = await bdRequest<{ status?: number }>('/api/ucenter/login/qrCodeStatus', {
      params: { qrCode: key },
      signed: true,
      timeout: 20000,
    });
    const st = Number(stRes.data?.status ?? 0);
    if (st === 1) {
      return { status: 'waiting', message: '请打开「波点音乐」App 扫一扫确认登录...' };
    }
    if (st === 2) {
      return { status: 'expired', message: '波点二维码已过期，请重新点击生成' };
    }
    if (st === 3) {
      const loginRes = await bdRequest<{
        id?: string | number;
        uid?: string | number;
        token?: string;
        userInfo?: { id?: string | number; uid?: string | number; nickname?: string; headImg?: string };
        user?: { id?: string | number; uid?: string | number; nickname?: string; headImg?: string };
      }>('/api/ucenter/users/login', {
        method: 'POST',
        body: { authType: 10, qrCode: key },
        signed: true,
        timeout: 15000,
      });
      if (loginRes.code === 11027) {
        return { status: 'scanned', message: '已扫码，请在波点音乐 App 点击确认登录' };
      }
      const d = loginRes.data;
      const uid = String(d?.uid ?? d?.id ?? d?.userInfo?.uid ?? d?.userInfo?.id ?? '').trim();
      const token = String(d?.token || '').trim();
      if (loginRes.code === 200 && uid && token) {
        const rawUser = d?.userInfo || d?.user || {};
        const nickname = String(rawUser.nickname || `波点用户_${uid.slice(-4)}`).trim();
        return {
          status: 'confirmed',
          message: '波点音乐登录成功',
          uid,
          nickname,
          cookie: `uid=${uid}; token=${token}`,
        };
      }
      return { status: 'scanned', message: '已扫码，等待波点音乐确认授权...' };
    }
    return { status: 'waiting', message: '等待波点音乐 App 扫码...' };
  } catch {
    return { status: 'error', message: '网络波动，继续检测扫码状态...' };
  }
}

/* ============================================================================
   2. Bodian User Playlists & Liked Songs (mapped to KW rid for 5-platform playback!)
   ============================================================================ */
function mapBodianSongToTrack(raw: Record<string, unknown>, fallbackAlbum = '波点歌单'): UnifiedTrack | null {
  const rid = String(raw.id ?? raw.musicId ?? raw.rid ?? '').replace(/^MUSIC_/i, '').trim();
  const title = String(raw.name ?? raw.songName ?? raw.title ?? '').trim();
  if (!title) return null;
  const artist = String(raw.artist ?? raw.artistName ?? raw.singer ?? '未知歌手')
    .replace(/&/g, ' / ')
    .trim();
  const dur = Number(raw.duration ?? raw.songTimeMinutes ?? 210) || 210;
  const cover = normalizeBodianCover(raw.pic ?? raw.albumpic ?? raw.pic120 ?? raw.albumPic);
  return {
    id: rid ? `kw_${rid}` : `bd_${title}_${artist}`.slice(0, 64),
    platform: 'KW', // Bodian shares Kuwo rid -> plays across all KW LX sources & 5-platform fallback!
    platformId: rid || undefined,
    title,
    artist: artist || '未知歌手',
    album: String(raw.album ?? raw.albumName ?? fallbackAlbum).trim() || fallbackAlbum,
    quality: '320k',
    duration: dur > 0 ? dur : 210,
    coverUrl: cover,
    colors: pickColorPalette(title + artist),
  };
}

export async function fetchBdUserPlaylists(cookie?: string): Promise<MixedPlaylist[]> {
  const session = parseBodianSessionCookie(cookie);
  if (!session) return [];

  const [ownedRes, likedRes, collectedRes] = await Promise.all([
    bdRequest<{ playLists?: Array<Record<string, unknown>> }>('/api/service/playlist/userCreate', {
      params: { userId: session.uid, fromUid: session.uid },
      session,
    }).catch(() => ({ code: 0, data: undefined })),
    bdRequest<Record<string, unknown>>('/api/service/playlist/fond', {
      params: { userId: session.uid, fromUid: session.uid },
      session,
    }).catch(() => ({ code: 0, data: undefined })),
    bdRequest<{ playLists?: Array<Record<string, unknown>> }>('/api/service/collect/4/list', {
      params: { userId: session.uid, fromUid: session.uid, pn: 1, rn: 50 },
      session,
    }).catch(() => ({ code: 0, data: undefined })),
  ]);

  const out: MixedPlaylist[] = [];
  const seen = new Set<string>();
  const pushPl = (raw: Record<string, unknown>, sourceCode: number, isLiked = false) => {
    const pid = String(raw.id ?? raw.playListId ?? '').trim();
    if (!pid || seen.has(pid)) return;
    seen.add(pid);
    const title = String(raw.name ?? raw.title ?? (isLiked ? '我喜欢的音乐' : '波点歌单')).trim();
    const total = Number(raw.total ?? raw.musicNum ?? raw.count ?? 0);
    const palette = pickColorPalette(title);
    const now = Date.now();
    out.push({
      id: `bd_pl_${sourceCode}_${pid}`,
      title,
      colors: [palette[0], palette[1]],
      tags: isLiked ? ['BD', `${total}首`, '红心'] : ['BD', `${total}首`],
      coverUrl: normalizeBodianCover(raw.pic ?? raw.img ?? raw.cover),
      trackIds: [],
      createdAt: now,
      updatedAt: now,
    });
  };

  if (likedRes.code === 200 && likedRes.data && typeof likedRes.data === 'object' && likedRes.data.id) {
    pushPl(likedRes.data, 5, true);
  }
  const ownedList = ownedRes.data?.playLists || [];
  for (const item of ownedList) {
    pushPl(item, 4, false);
  }
  const collectedList = (collectedRes.data?.playLists || []).filter((item) => Number(item?.sourceType) !== 6);
  for (const item of collectedList) {
    const src = Number(item?.source ?? 4);
    pushPl(item, [1, 2, 3, 4, 5, 6].includes(src) ? src : 4, false);
  }

  return out;
}

export async function fetchBdPlaylistTracks(
  playlistIdWithSource: string,
  cookie?: string
): Promise<UnifiedTrack[]> {
  const session = parseBodianSessionCookie(cookie);
  // Format: "<source>_<pid>" or plain "<pid>"
  let source = 4;
  let pid = playlistIdWithSource;
  const m = playlistIdWithSource.match(/^(\d)_(\d+)$/);
  if (m) {
    source = Number(m[1]);
    pid = m[2];
  }
  if (!/^\d+$/.test(pid)) return [];

  const collected: UnifiedTrack[] = [];
  const seen = new Set<string>();
  const pageSize = 100;

  for (let pn = 1; pn <= 15; pn += 1) {
    try {
      const res = await bdRequest<{ list?: Array<Record<string, unknown>>; total?: number }>(
        `/api/service/playlist/${pid}/musicList`,
        {
          params: { source, pn, rn: pageSize },
          session,
        }
      );
      if (res.code !== 200) break;
      const list = Array.isArray(res.data?.list) ? res.data.list : [];
      if (!list.length) break;
      let added = 0;
      for (const raw of list) {
        const track = mapBodianSongToTrack(raw);
        if (track && !seen.has(track.id)) {
          seen.add(track.id);
          collected.push(track);
          added += 1;
        }
      }
      const total = Number(res.data?.total || 0);
      if (added === 0 || list.length < pageSize || (total > 0 && collected.length >= total)) break;
    } catch {
      break;
    }
  }

  return collected;
}
