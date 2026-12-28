import type { LyricLine, MixedPlaylist, SearchArtist, UnifiedTrack } from '../../types/music';
import { unifiedHttp } from '../httpClient';
import { parseLrc } from '../lrcParser';
import { pickColorPalette } from '../presets';
import { base64ToUtf8 } from '../lxSandbox';
import { md5Hex } from '../crypto/wyCrypto';

// Exact KRC XOR key from lx-netease-music-mobile & folia-major
const KRC_KEY = [0x40, 0x47, 0x61, 0x77, 0x5e, 0x32, 0x74, 0x47, 0x51, 0x36, 0x31, 0x2d, 0xce, 0xd2, 0x6e, 0x69];

async function inflateBytes(compressed: Uint8Array): Promise<string> {
  if (typeof DecompressionStream !== 'undefined') {
    const ds = new DecompressionStream('deflate');
    const writer = ds.writable.getWriter();
    void writer.write(compressed as unknown as BufferSource);
    void writer.close();
    const out = await new Response(ds.readable).arrayBuffer();
    return new TextDecoder('utf-8').decode(out);
  }
  throw new Error('DecompressionStream unavailable');
}

export async function decodeKrcContent(base64Content: string): Promise<string> {
  const bin = atob(base64Content);
  const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
  if (bytes.length <= 4) return '';
  // Skip 4-byte "krc1" header and XOR with KRC_KEY
  const xored = new Uint8Array(bytes.length - 4);
  for (let i = 0; i < xored.length; i++) {
    xored[i] = bytes[i + 4] ^ KRC_KEY[i % 16];
  }
  return inflateBytes(xored);
}

export async function searchKg(keyword: string, limit = 50, page = 1): Promise<UnifiedTrack[]> {
  // Primary: song_search_v2 from lx-netease-music-mobile
  try {
    const url = `https://songsearch.kugou.com/song_search_v2?keyword=${encodeURIComponent(keyword)}&page=${page}&pagesize=${limit}&userid=0&clientver=&platform=WebFilter&filter=2&iscorrection=1&privilege_filter=0&area_code=1`;
    const res = await unifiedHttp({ url, method: 'GET', timeout: 10000 });
    const data = res.data as { data?: { lists?: Array<Record<string, unknown>> } };
    const lists = data?.data?.lists || [];
    if (lists.length) {
      return lists.map((s) => {
        const hash = String(s.SQFileHash || s.HQFileHash || s.FileHash || '');
        const title = String(s.SongName || '未知歌曲').replace(/<\/?em>/g, '');
        const artist = String(s.SingerName || '未知歌手').replace(/<\/?em>/g, '');
        const img = typeof s.Image === 'string' ? s.Image.replace('{size}', '400') : undefined;
        return {
          id: `kg_${hash}`,
          platformId: String(s.Audioid || hash),
          hash,
          songmid: String(s.Audioid || hash),
          title,
          artist,
          album: String(s.AlbumName || '未知专辑').replace(/<\/?em>/g, ''),
          albumId: s.AlbumID ? String(s.AlbumID) : undefined,
          platform: 'KG',
          quality: s.SQFileHash ? 'FLAC' : '320k',
          duration: Number(s.Duration || 210),
          coverUrl: img && img.startsWith('http') ? img : undefined,
          colors: pickColorPalette(title + artist),
        };
      });
    }
  } catch {
    // fall through
  }

  // Backup: mobilecdn v3 search
  try {
    const url = `http://mobilecdn.kugou.com/api/v3/search/song?format=json&keyword=${encodeURIComponent(keyword)}&page=${page}&pagesize=${limit}&showtype=1`;
    const res = await unifiedHttp({ url, method: 'GET', timeout: 10000 });
    const data = res.data as { data?: { info?: Array<Record<string, unknown>> } };
    return (data?.data?.info || []).map((s) => {
      const hash = String(s.sqhash || s['320hash'] || s.hash || '');
      const title = String(s.songname || '未知歌曲');
      const artist = String(s.singername || '未知歌手');
      return {
        id: `kg_${hash}`,
        platformId: hash,
        hash,
        songmid: hash,
        title,
        artist,
        album: String(s.album_name || '未知专辑'),
        platform: 'KG',
        quality: s.sqhash ? 'FLAC' : '320k',
        duration: Number(s.duration || 210),
        colors: pickColorPalette(title + artist),
      };
    });
  } catch {
    return [];
  }
}

export async function fetchKgAllCharts(): Promise<
  Array<{
    id: string;
    boardId: string;
    title: string;
    subtitle: string;
    category: 'hot' | 'region' | 'genre' | 'global';
    categoryLabel: string;
    coverUrl?: string;
    gradient: string;
  }>
> {
  const gradients = [
    'from-sky-500 via-blue-500 to-indigo-500',
    'from-rose-500 via-pink-500 to-fuchsia-500',
    'from-emerald-500 via-teal-500 to-cyan-400',
    'from-amber-500 via-orange-500 to-yellow-400',
    'from-purple-500 via-fuchsia-500 to-pink-400',
    'from-indigo-500 via-violet-500 to-purple-500',
  ];
  try {
    const url =
      'http://mobilecdn.kugou.com/api/v3/rank/list?plat=0&withsong=0&showtype=2&parentid=0&apiver=6&area_code=1&version=9108';
    const res = await unifiedHttp({ url, method: 'GET', timeout: 10000 });
    const list = ((res.data as { data?: { info?: Array<Record<string, unknown>> } })?.data?.info || []) as Array<{
      rankid?: number;
      rankname?: string;
      update_frequency?: string;
      classify?: number;
      imgurl?: string;
      banner7url?: string;
    }>;

    const seen = new Set<string>();
    const out: Array<{
      id: string;
      boardId: string;
      title: string;
      subtitle: string;
      category: 'hot' | 'region' | 'genre' | 'global';
      categoryLabel: string;
      coverUrl?: string;
      gradient: string;
    }> = [];

    list.forEach((item, idx) => {
      if (!item.rankid || !item.rankname) return;
      const bid = String(item.rankid);
      if (seen.has(bid)) return;
      seen.add(bid);
      const name = String(item.rankname);
      let category: 'hot' | 'region' | 'genre' | 'global' = 'genre';
      let categoryLabel = '特色曲风';
      if (item.classify === 1 || /TOP500|飙升|热歌|抖音|快手|分享|新歌/i.test(name)) {
        category = 'hot';
        categoryLabel = '热门榜';
      } else if (/Billboard|UK|Oricon|iTunes|Beatport|Melon|全球|公告牌/i.test(name)) {
        category = 'global';
        categoryLabel = '全球榜';
      } else if (item.classify === 3 || /欧美|韩国|日本|粤语|台湾|香港|内地|华语|东南亚|泰语|俄语/i.test(name)) {
        category = 'region';
        categoryLabel = '地区榜';
      }
      const rawImg = String(item.imgurl || item.banner7url || '');
      const coverUrl = rawImg
        ? rawImg.replace(/\{size\}/g, '400').replace(/^http:\/\//, 'https://')
        : undefined;
      out.push({
        id: `kg_chart_${bid}`,
        boardId: bid,
        title: name,
        subtitle: String(item.update_frequency || '每日更新'),
        category,
        categoryLabel,
        coverUrl,
        gradient: gradients[idx % gradients.length],
      });
    });

    return out;
  } catch {
    return [];
  }
}

export async function fetchKgHotChart(rankId = 8888): Promise<UnifiedTrack[]> {
  try {
    const url = `http://mobilecdnbj.kugou.com/api/v3/rank/song?version=9108&ranktype=1&plat=0&pagesize=60&area_code=1&page=1&rankid=${rankId}&with_res_tag=0&show_portrait_mv=1`;
    const res = await unifiedHttp({ url, method: 'GET', timeout: 10000 });
    const data = res.data as { data?: { info?: Array<Record<string, unknown>> } };
    return (data?.data?.info || []).map((s) => {
      const hash = String(s.sqhash || s['320hash'] || s.hash || '');
      const rawName = String(s.filename || '未知歌曲');
      const parts = rawName.split(/\s*-\s*/);
      const artist = parts.length > 1 ? parts[0].trim() : '酷狗热歌';
      const title = parts.length > 1 ? parts.slice(1).join(' - ').trim() : rawName;
      const tp = (s.trans_param || {}) as { union_cover?: string };
      const rawCover = String(tp.union_cover || s.album_sizable_cover || s.imgurl || '');
      const coverUrl = rawCover
        ? rawCover.replace(/\{size\}/g, '400').replace(/^http:\/\//, 'https://')
        : undefined;
      return {
        id: `kg_${hash}`,
        platformId: String(s.audio_id || hash),
        hash,
        songmid: String(s.audio_id || hash),
        title,
        artist,
        album: String(s.remark || '酷狗 TOP500'),
        platform: 'KG',
        quality: s.sqhash ? 'FLAC' : '320k',
        duration: Number(s.duration || 210),
        coverUrl,
        colors: pickColorPalette(title + artist),
      };
    });
  } catch {
    return [];
  }
}

export async function fetchKgLyrics(
  title: string,
  artist: string,
  hash?: string,
  durationSec = 210
): Promise<LyricLine[]> {
  const headers = {
    'KG-RC': '1',
    'KG-THash': 'expand_search_manager.cpp:852736169:451',
    'User-Agent': 'KuGou2012-9020-ExpandSearchManager',
  };
  try {
    const rawKeyword = artist.trim() ? `${artist.trim()} - ${title.trim()}` : title.trim();
    const keyword = encodeURIComponent(rawKeyword);
    const searchUrl = `http://lyrics.kugou.com/search?ver=1&man=yes&client=pc&keyword=${keyword}${hash ? `&hash=${encodeURIComponent(hash)}` : ''}&timelength=${Math.round(durationSec * 1000)}&lrctxt=1`;
    const searchRes = await unifiedHttp({ url: searchUrl, method: 'GET', headers, timeout: 8000 });
    const candidates = (searchRes.data as { candidates?: Array<{ id?: string; accesskey?: string; krctype?: number; contenttype?: number }> })?.candidates || [];
    if (!candidates.length) return [];

    // WebView 66 lacks DecompressionStream needed for zlib KRC; automatically fall back to plain UTF-8 LRC
    const canInflateKrc = typeof DecompressionStream !== 'undefined';
    // Try up to 3 candidates so if candidate[0] only has KRC or empty content, we still get LRC lyrics
    const toTry = canInflateKrc
      ? candidates.slice(0, 2)
      : [...candidates.filter((c) => c.krctype !== 1), ...candidates.filter((c) => c.krctype === 1)].slice(0, 3);

    for (const cand of toTry) {
      if (!cand?.id || !cand?.accesskey) continue;
      const fmt = canInflateKrc && cand.krctype === 1 && cand.contenttype !== 1 ? 'krc' : 'lrc';
      const dlUrl = `http://lyrics.kugou.com/download?ver=1&client=pc&id=${cand.id}&accesskey=${cand.accesskey}&fmt=${fmt}&charset=utf8`;
      const dlRes = await unifiedHttp({ url: dlUrl, method: 'GET', headers, timeout: 8000 });
      const content = (dlRes.data as { content?: string })?.content;
      if (!content) continue;
      try {
        const decoded = fmt === 'krc' ? await decodeKrcContent(content) : base64ToUtf8(content);
        const parsed = parseLrc(decoded);
        if (parsed.length > 0) return parsed;
      } catch {
        // try next candidate
      }
    }
    return [];
  } catch {
    return [];
  }
}

/* ============================================================================
   Kugou Real QR Code Login & Gateway Signed API (Aligned with folia-android)
   ============================================================================ */
const KG_WEB_SIGN_SALT = 'NVPh5oo715z5DIWAeQlhMDsWXXQV4hwt';
const KG_ANDROID_SIGN_SALT = 'OIlwieks28dk2k092lksi2UIkp';
const KG_GATEWAY = 'https://gateway.kugou.com';
const KG_APP_ID = '1005';
const KG_CLIENT_VER = '20489';
const KG_ANDROID_UA = 'Android15-1070-11083-46-0-DiscoveryDRADProtocol-wifi';
const KG_RF = 'B9EDA08A64250DEFFBCADDEE00F8F25F';
const KG_MID_LS_KEY = 'tamusic_kg_mid_v1';
const KG_DFID_LS_KEY = 'tamusic_kg_dfid_v1';

function randomAlnum(len: number): string {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  let out = '';
  for (let i = 0; i < len; i += 1) {
    out += chars[Math.floor(Math.random() * chars.length)];
  }
  return out;
}

function getStableKgMid(): string {
  try {
    const saved = typeof localStorage !== 'undefined' ? localStorage.getItem(KG_MID_LS_KEY) : null;
    if (saved && /^\d{10,}$/.test(saved)) return saved;
  } catch {
    // ignore
  }
  const hex = md5Hex(`${Date.now()}_${randomAlnum(16)}`);
  let mid = '';
  try {
    mid = BigInt(`0x${hex}`).toString(10);
  } catch {
    mid = String(Date.now()) + String(Math.floor(Math.random() * 1e9));
  }
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(KG_MID_LS_KEY, mid);
  } catch {
    // ignore
  }
  return mid;
}

function getCachedKgDfid(): string {
  try {
    const saved = typeof localStorage !== 'undefined' ? localStorage.getItem(KG_DFID_LS_KEY) : null;
    if (saved && saved !== '-' && saved.length >= 12) return saved;
  } catch {
    // ignore
  }
  return '';
}

function saveKgDfid(dfid: string) {
  if (!dfid || dfid === '-') return;
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(KG_DFID_LS_KEY, dfid);
  } catch {
    // ignore
  }
}

function signKgWebParams(params: Record<string, string>, bodyText = ''): string {
  const sorted = Object.keys(params)
    .map((k) => `${k}=${params[k]}`)
    .sort()
    .join('');
  return md5Hex(`${KG_WEB_SIGN_SALT}${sorted}${bodyText}${KG_WEB_SIGN_SALT}`);
}

function signKgAndroidParams(params: Record<string, string>, bodyText = ''): string {
  const sorted = Object.keys(params)
    .sort()
    .map((k) => `${k}=${params[k]}`)
    .join('');
  return md5Hex(`${KG_ANDROID_SIGN_SALT}${sorted}${bodyText}${KG_ANDROID_SIGN_SALT}`);
}

function buildKgSignedUrl(endpoint: string, params: Record<string, string>): string {
  const signature = signKgWebParams(params);
  const qs = Object.keys(params)
    .map((k) => `${encodeURIComponent(k)}=${encodeURIComponent(params[k])}`)
    .join('&');
  return `${endpoint}?${qs}&signature=${signature}`;
}

function readKgCookieField(cookieStr: string | undefined, ...names: string[]): string {
  if (!cookieStr) return '';
  for (const name of names) {
    const re = new RegExp(`(?:^|[;\\s,])${name}=([^;\\s,]+)`, 'i');
    const m = cookieStr.match(re);
    if (m?.[1]) return m[1].trim();
  }
  return '';
}

async function ensureKgDfid(existingDfid: string, mid: string): Promise<string> {
  if (existingDfid && existingDfid !== '-' && existingDfid.length >= 12) return existingDfid;
  const cached = getCachedKgDfid();
  if (cached) return cached;
  try {
    const devId = randomAlnum(24);
    const params: Record<string, string> = {
      appid: KG_APP_ID,
      businessid: '1',
      clienttime: String(Math.floor(Date.now() / 1000)),
      clientver: KG_CLIENT_VER,
      deviceid: devId,
      dfid: '-',
      mid,
      plat: '0',
      system: 'Android 12',
      uuid: devId,
    };
    const url = buildKgSignedUrl('https://userservice.kugou.com/risk/v1/r/register_dev', params);
    const res = await unifiedHttp({ url, method: 'GET', timeout: 8000 });
    const dfid = String((res.data as { data?: { dfid?: string } })?.data?.dfid || '').trim();
    if (dfid && dfid !== '-') {
      saveKgDfid(dfid);
      return dfid;
    }
  } catch {
    // fallback to local random dfid
  }
  const fallback = randomAlnum(24);
  saveKgDfid(fallback);
  return fallback;
}

async function kgGatewaySignedCall(
  url: string,
  extraParams: Record<string, string>,
  session: { token: string; userid: string; mid: string; dfid: string },
  options: { method?: 'GET' | 'POST'; bodyObj?: Record<string, unknown>; xRouter?: string; appid?: string } = {}
): Promise<Record<string, unknown>> {
  const { method = 'GET', bodyObj, xRouter, appid = KG_APP_ID } = options;
  const bodyText = bodyObj !== undefined ? JSON.stringify(bodyObj) : '';
  const allParams: Record<string, string> = {
    dfid: session.dfid,
    mid: session.mid,
    uuid: '-',
    appid,
    clientver: KG_CLIENT_VER,
    clienttime: String(Math.floor(Date.now() / 1000)),
    ...(session.token ? { token: session.token } : {}),
    ...(session.userid ? { userid: session.userid } : {}),
    ...extraParams,
  };
  allParams.signature = signKgAndroidParams(allParams, bodyText);
  const qs = new URLSearchParams(allParams).toString();
  const fullUrl = url.includes('?') ? `${url}&${qs}` : `${url}?${qs}`;
  const headers: Record<string, string> = {
    'User-Agent': KG_ANDROID_UA,
    'kg-rc': '1',
    'kg-thash': '5d816a0',
    'kg-rec': '1',
    'kg-rf': KG_RF,
    ...(xRouter ? { 'x-router': xRouter } : {}),
    ...(bodyObj !== undefined ? { 'Content-Type': 'application/json;charset=UTF-8' } : {}),
  };
  const res = await unifiedHttp({
    url: fullUrl,
    method: bodyObj !== undefined ? 'POST' : method,
    headers,
    ...(bodyObj !== undefined ? { body: bodyText } : {}),
    timeout: 15000,
  });
  return (typeof res.data === 'string' ? JSON.parse(res.data) : res.data || {}) as Record<string, unknown>;
}

export async function createKgQrKey(): Promise<{ qrcode: string; qrUrl: string; qrImageUrl?: string } | null> {
  try {
    const ts = String(Date.now());
    const mid = getStableKgMid();
    const dfid = getCachedKgDfid() || '-';
    const params: Record<string, string> = {
      appid: '1001',
      clienttime: ts,
      clientver: '1000',
      dfid,
      mid,
      plat: '4',
      qrcode_txt: 'https://h5.kugou.com/apps/loginQRCode/html/index.html?appid=1005&',
      srcappid: '2919',
      type: '1',
      uuid: mid,
    };
    const url = buildKgSignedUrl('https://login-user.kugou.com/v2/qrcode', params);
    const res = await unifiedHttp({ url, method: 'GET', timeout: 10000 });
    const data = (res.data as { data?: { qrcode?: string; qrcode_img?: string } })?.data;
    if (data?.qrcode) {
      return {
        qrcode: data.qrcode,
        qrUrl: `https://h5.kugou.com/apps/loginQRCode/html/index.html?qrcode=${encodeURIComponent(data.qrcode)}`,
        qrImageUrl:
          typeof data.qrcode_img === 'string' && data.qrcode_img.startsWith('data:image')
            ? data.qrcode_img
            : undefined,
      };
    }
    return null;
  } catch {
    return null;
  }
}

export async function checkKgQrStatus(
  qrcode: string
): Promise<{ status: 'waiting' | 'scanned' | 'expired' | 'success'; message: string; cookie?: string; nickname?: string; uid?: string }> {
  try {
    const ts = String(Date.now());
    const mid = getStableKgMid();
    const dfid = getCachedKgDfid() || '-';
    const params: Record<string, string> = {
      appid: '1005',
      clienttime: ts,
      clientver: '1000',
      dfid,
      mid,
      plat: '4',
      qrcode,
      srcappid: '2919',
      uuid: mid,
    };
    const url = buildKgSignedUrl('https://login-user.kugou.com/v2/get_userinfo_qrcode', params);
    const res = await unifiedHttp({ url, method: 'GET', timeout: 10000 });
    const d = (res.data as {
      data?: {
        status?: number;
        nickname?: string;
        userid?: number | string;
        user_id?: number | string;
        KugooID?: number | string;
        token?: string;
        t?: string;
        kg_mid?: string | number;
        kg_dfid?: string;
        dfid?: string;
      };
    })?.data;
    const st = Number(d?.status ?? 1);
    if (st === 0) return { status: 'expired', message: '酷狗二维码已过期，请重新生成' };
    if (st === 1) return { status: 'waiting', message: '等待酷狗音乐 App 扫码...' };
    if (st === 2) return { status: 'scanned', message: '已扫码，请在酷狗 App 点击确认' };
    if (st === 4 && d) {
      const token = String(d.token || d.t || '').trim();
      const uid = String(d.userid || d.user_id || d.KugooID || '').trim();
      if (!token || !uid) return { status: 'waiting', message: '等待酷狗返回登录凭证...' };
      const setCookie = res.headers?.['set-cookie'] || res.headers?.['Set-Cookie'] || '';
      const issuedMid = readKgCookieField(setCookie, 'kg_mid', 'mid') || String(d.kg_mid || mid);
      const issuedDfid = readKgCookieField(setCookie, 'kg_dfid', 'dfid') || d.kg_dfid || d.dfid || dfid;
      if (issuedDfid && issuedDfid !== '-') saveKgDfid(issuedDfid);
      return {
        status: 'success',
        message: '酷狗登录成功',
        nickname: d.nickname || '酷狗用户',
        uid,
        cookie: `token=${token}; userid=${uid}; kg_mid=${issuedMid}; kg_dfid=${issuedDfid}`,
      };
    }
    return { status: 'waiting', message: '等待酷狗扫码...' };
  } catch {
    return { status: 'waiting', message: '检测扫码状态中...' };
  }
}

/* ============================================================================
   Kugou User Playlists & Liked ("我喜欢") Sync (gateway.kugou.com)
   ============================================================================ */
function scoreKgLikedPlaylist(raw: Record<string, unknown>): number {
  const name = String(raw.name ?? raw.listname ?? raw.specialname ?? raw.list_name ?? '').trim();
  const count = Number(raw.count ?? raw.song_count ?? raw.songcount ?? raw.music_num ?? 0) || 0;
  const globalId = String(raw.global_collection_id ?? raw.globalCollectionId ?? '').trim();
  const listIdMatch = globalId.match(/^collection_\d+_\d+_(\d+)_\d+$/i);
  const listId = listIdMatch?.[1] || String(raw.listid ?? raw.list_id ?? '').trim();
  let score = -1;
  if (/^我喜欢$/i.test(name)) score = 1000;
  else if (/我喜欢/.test(name)) score = 800;
  else if (Number(raw.is_favorite) === 1) score = 700;
  else if (Number(raw.is_default) === 1) score = 500;
  else if (/默认收藏|红心|^favorite$/i.test(name)) score = 300;
  else if (listId === '2' && Number(raw.type) !== 1) score = 200;
  return score < 0 ? -1 : score + Math.min(500, count);
}

export async function fetchKgUserPlaylists(cookie?: string, fallbackUid?: string): Promise<MixedPlaylist[]> {
  const token = readKgCookieField(cookie, 'token', 't');
  const userid = readKgCookieField(cookie, 'userid', 'user_id', 'KugooID') || (fallbackUid || '').trim();
  if (!token || !userid) return [];

  const mid = readKgCookieField(cookie, 'kg_mid', 'mid') || getStableKgMid();
  const rawDfid = readKgCookieField(cookie, 'kg_dfid', 'dfid');
  const dfid = await ensureKgDfid(rawDfid, mid);
  const session = { token, userid, mid, dfid };

  let infoList: Array<Record<string, unknown>> = [];
  for (const appid of [KG_APP_ID, '1001']) {
    try {
      const resp = await kgGatewaySignedCall(
        `${KG_GATEWAY}/v7/get_all_list`,
        { plat: '1', userid, token },
        session,
        {
          method: 'POST',
          appid,
          xRouter: 'cloudlist.service.kugou.com',
          bodyObj: {
            userid: Number(userid) || 0,
            token,
            total_ver: 979,
            type: 2,
            page: 1,
            pagesize: 100,
          },
        }
      );
      const dataObj = resp.data as { info?: Array<Record<string, unknown>>; list?: Array<Record<string, unknown>> } | undefined;
      const list = Array.isArray(dataObj?.info)
        ? dataObj.info
        : Array.isArray(dataObj?.list)
        ? dataObj.list
        : [];
      if (list.length > 0) {
        infoList = list;
        break;
      }
    } catch {
      // try fallback appid
    }
  }

  if (!infoList.length) return [];

  // Identify the single best "我喜欢" (favorite) playlist using folia-android's priority scoring
  let bestLikedIdx = -1;
  let bestLikedScore = -1;
  infoList.forEach((item, idx) => {
    const sc = scoreKgLikedPlaylist(item);
    if (sc > bestLikedScore) {
      bestLikedScore = sc;
      bestLikedIdx = idx;
    }
  });

  const out: MixedPlaylist[] = [];
  const seen = new Set<string>();
  const now = Date.now();

  infoList.forEach((item, idx) => {
    // Skip collected albums (type === 1 && list_create_listid) if they have no global_collection_id
    const gid = String(item.global_collection_id ?? item.globalCollectionId ?? '').trim();
    const listId = String(item.listid ?? item.list_id ?? '').trim();
    const idKey = gid || listId;
    if (!idKey || seen.has(idKey)) return;
    seen.add(idKey);

    const isLiked = idx === bestLikedIdx;
    const rawName = String(item.name ?? item.listname ?? item.specialname ?? (isLiked ? '我喜欢' : '酷狗歌单')).trim();
    const title = isLiked && !rawName ? '我喜欢' : rawName || '酷狗歌单';
    const count = Number(item.count ?? item.song_count ?? item.songcount ?? 0) || 0;
    const rawPic = typeof item.pic === 'string' ? item.pic.replace('{size}', '300') : '';
    const coverUrl = rawPic && /^https?:\/\//i.test(rawPic) ? rawPic.replace(/^http:\/\//i, 'https://') : undefined;
    const palette = pickColorPalette(title);

    const pl: MixedPlaylist = {
      id: `kg_pl_${idKey}`,
      title,
      colors: [palette[0], palette[1]],
      tags: isLiked ? ['KG', `${count}首`, '红心'] : ['KG', `${count}首`],
      coverUrl,
      trackIds: [],
      createdAt: now,
      updatedAt: now,
    };
    if (isLiked) out.unshift(pl);
    else out.push(pl);
  });

  return out;
}

export async function fetchKgPlaylistTracks(
  globalCollectionId: string,
  cookie?: string,
  fallbackUid?: string
): Promise<UnifiedTrack[]> {
  if (!globalCollectionId) return [];
  const token = readKgCookieField(cookie, 'token', 't');
  const userid = readKgCookieField(cookie, 'userid', 'user_id', 'KugooID') || (fallbackUid || '').trim();
  const mid = readKgCookieField(cookie, 'kg_mid', 'mid') || getStableKgMid();
  const rawDfid = readKgCookieField(cookie, 'kg_dfid', 'dfid');
  const dfid = await ensureKgDfid(rawDfid, mid);
  const session = { token, userid, mid, dfid };

  const collected: UnifiedTrack[] = [];
  const seen = new Set<string>();
  const pageSize = 100;

  for (let page = 1; page <= 15; page += 1) {
    try {
      const resp = await kgGatewaySignedCall(
        `${KG_GATEWAY}/pubsongs/v2/get_other_list_file_nofilt`,
        {
          global_collection_id: globalCollectionId,
          begin_idx: String((page - 1) * pageSize),
          pagesize: String(pageSize),
          plat: '1',
          type: '1',
          mode: '1',
          personal_switch: '1',
          extend_fields: 'abtags,hot_cmt,popularization',
          area_code: '1',
        },
        session
      );
      const dataObj = resp.data as {
        songs?: Array<Record<string, unknown>>;
        info?: Array<Record<string, unknown>>;
        list?: Array<Record<string, unknown>>;
        count?: number;
      } | undefined;
      const songs = Array.isArray(dataObj?.songs)
        ? dataObj.songs
        : Array.isArray(dataObj?.info)
        ? dataObj.info
        : Array.isArray(dataObj?.list)
        ? dataObj.list
        : [];
      if (!songs.length) break;

      let added = 0;
      for (const s of songs) {
        const relateGoods = Array.isArray(s.relate_goods) ? (s.relate_goods as Array<{ hash?: string; level?: number }>) : [];
        const sqHash = relateGoods.find((g) => Number(g.level) >= 5 && g.hash)?.hash;
        const hqHash = relateGoods.find((g) => Number(g.level) === 4 && g.hash)?.hash;
        const hash = String(sqHash || hqHash || s.hash || s.sqhash || s['320hash'] || '').trim();
        const rawName = String(s.name || s.filename || s.songname || '').trim();
        const parts = rawName.split(/\s*-\s*/);
        const singerInfo = Array.isArray(s.singerinfo) ? (s.singerinfo as Array<{ name?: string }>) : [];
        const artistFromInfo = singerInfo.map((x) => x?.name).filter(Boolean).join(' / ');
        const artist = artistFromInfo || (parts.length >= 2 ? parts[0].trim() : String(s.singername || '未知歌手').trim());
        const title = parts.length >= 2 ? parts.slice(1).join(' - ').trim() : rawName || '未知歌曲';
        if (!title) continue;
        const id = hash ? `kg_${hash}` : `kg_${title}_${artist}`.slice(0, 64);
        if (seen.has(id)) continue;
        seen.add(id);

        const albumInfo = s.albuminfo as { name?: string; id?: string | number } | undefined;
        const album = String(albumInfo?.name || s.album_name || s.remark || '酷狗歌单').trim();
        const rawCover = String(s.cover || s.trans_param || '');
        const coverUrl =
          rawCover && /^https?:\/\//i.test(rawCover)
            ? rawCover.replace('{size}', '400').replace(/^http:\/\//i, 'https://')
            : undefined;
        const rawDur = Number(s.timelen || s.duration || 0);
        const duration = rawDur > 1000 ? Math.round(rawDur / 1000) : rawDur > 0 ? rawDur : 210;

        collected.push({
          id,
          platform: 'KG',
          platformId: String(s.audio_id || s.mixsongid || hash || ''),
          hash: hash || undefined,
          songmid: String(s.audio_id || hash || ''),
          title,
          artist: artist || '未知歌手',
          album,
          albumId: albumInfo?.id ? String(albumInfo.id) : s.album_id ? String(s.album_id) : undefined,
          quality: sqHash || s.sqhash ? 'FLAC' : '320k',
          duration,
          coverUrl,
          colors: pickColorPalette(title + artist),
        });
        added += 1;
      }

      const total = Number(dataObj?.count || 0);
      if (added === 0 || songs.length < pageSize || (total > 0 && collected.length >= total)) break;
    } catch {
      break;
    }
  }

  return collected;
}

/**
 * Legacy Kugou mobile free URL fallback (from folia-major kugouRequests.ts)
 */
export async function resolveKgLegacyUrl(hash: string): Promise<string | null> {
  if (!hash) return null;
  try {
    const url = `https://m.kugou.com/app/i/getSongInfo.php?cmd=playInfo&hash=${encodeURIComponent(hash)}`;
    const res = await unifiedHttp({ url, method: 'GET', timeout: 8000 });
    const data = res.data as { url?: string };
    if (data?.url && /^https?:\/\//i.test(data.url)) {
      return data.url.replace(/^http:\/\//, 'https://');
    }
  } catch {
    // ignore
  }
  return null;
}

export async function searchKgArtists(keyword: string, limit = 10): Promise<SearchArtist[]> {
  const q = keyword.trim();
  if (!q) return [];
  try {
    const url = `http://mobilecdn.kugou.com/api/v3/search/singer?format=json&keyword=${encodeURIComponent(
      q
    )}&page=1&pagesize=${limit}`;
    const res = await unifiedHttp({ url, method: 'GET', timeout: 8000 });
    const info = (res.data as { data?: { info?: Array<Record<string, unknown>> } })?.data?.info || [];
    return info
      .map((a): SearchArtist | null => {
        const sid = String(a.singerid || '');
        const name = String(a.singername || '').trim();
        if (!sid || !name) return null;
        const rawPic = typeof a.imgurl === 'string' ? a.imgurl.replace('{size}', '240') : '';
        const palette = pickColorPalette(name);
        return {
          id: `kg_ar_${sid}`,
          platform: 'KG',
          platformArtistId: sid,
          name,
          avatarUrl: rawPic && rawPic.startsWith('http') ? rawPic.replace(/^http:\/\//, 'https://') : undefined,
          songCount: Number(a.songcount || 0) || undefined,
          colors: [palette[0], palette[1]],
        };
      })
      .filter((x): x is SearchArtist => Boolean(x));
  } catch {
    return [];
  }
}

export async function fetchKgArtistSongsPage(
  singerId: string,
  artistName: string,
  page = 1,
  limit = 100
): Promise<{ tracks: UnifiedTrack[]; hasMore: boolean; total?: number; failed?: boolean }> {
  if (singerId) {
    let hadError = false;
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        if (attempt > 0) await new Promise((r) => setTimeout(r, 380));
        const url = `http://mobilecdn.kugou.com/api/v3/singer/song?singerid=${encodeURIComponent(
          singerId
        )}&page=${page}&pagesize=${limit}&sorttype=2&format=json`;
        const res = await unifiedHttp({ url, method: 'GET', timeout: 10000 });
        const dataObj = (res.data as { data?: { total?: number; info?: Array<Record<string, unknown>> } })?.data;
        if (!dataObj) {
          hadError = true;
          continue;
        }
        const info = dataObj.info || [];
        const total = Number(dataObj.total || 0) || undefined;
        if (info.length) {
          const tracks: UnifiedTrack[] = info.map((s) => {
            const hash = String(s.sqhash || s['320hash'] || s.hash || '');
            const rawFilename = String(s.filename || '');
            const parts = rawFilename.split(' - ');
            const title = String(s.songname || (parts.length > 1 ? parts.slice(1).join(' - ') : rawFilename) || '未知歌曲');
            const artist = String(s.singername || (parts.length > 1 ? parts[0] : artistName) || '未知歌手');
            return {
              id: `kg_${hash}`,
              platformId: String(s.audio_id || hash),
              hash,
              songmid: String(s.audio_id || hash),
              title,
              artist,
              album: String(s.remark || s.album_name || '未知专辑'),
              albumId: s.album_id ? String(s.album_id) : undefined,
              platform: 'KG' as const,
              quality: s.sqhash ? ('FLAC' as const) : ('320k' as const),
              duration: Number(s.duration || 210),
              colors: pickColorPalette(title + artist),
            };
          });
          const hasMore = total ? (page - 1) * limit + info.length < total : info.length >= Math.min(30, limit);
          return { tracks, hasMore, total };
        }
        if (page > 1) return { tracks: [], hasMore: false, total };
        break;
      } catch {
        hadError = true;
      }
    }
    if (page > 1) return { tracks: [], hasMore: hadError, failed: hadError };
  }
  if (artistName) {
    const searched = await searchKg(artistName, 50, page);
    const exact = searched.filter((t) => t.artist.toLowerCase().includes(artistName.toLowerCase()));
    const list = exact.length ? exact : searched;
    return { tracks: list, hasMore: searched.length >= 30 };
  }
  return { tracks: [], hasMore: false };
}
