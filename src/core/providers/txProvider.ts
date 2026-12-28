import type { LyricLine, MixedPlaylist, SearchArtist, UnifiedTrack } from '../../types/music';
import { getNativeCookiesForUrl, unifiedHttp } from '../httpClient';
import { zzcSign } from '../crypto/wyCrypto';
import { parseLrc } from '../lrcParser';
import { pickColorPalette } from '../presets';
import { base64ToUtf8 } from '../lxSandbox';

const TX_HEADERS = {
  Referer: 'https://y.qq.com/',
  Origin: 'https://y.qq.com',
  'User-Agent': 'QQMusic 14090508(android 12)',
};

async function txSignedPost(body: Record<string, unknown>, cookie?: string): Promise<Record<string, unknown>> {
  const payloadStr = JSON.stringify(body);
  const sign = zzcSign(payloadStr);
  const res = await unifiedHttp({
    url: `https://u.y.qq.com/cgi-bin/musics.fcg?sign=${sign}`,
    method: 'POST',
    headers: {
      ...TX_HEADERS,
      'Content-Type': 'application/json',
      ...(cookie ? { Cookie: cookie } : {}),
    },
    body: payloadStr,
    timeout: 12000,
  });
  return (res.data && typeof res.data === 'object' ? res.data : {}) as Record<string, unknown>;
}

export async function searchTx(
  keyword: string,
  limit = 50,
  cookie?: string,
  page = 1
): Promise<UnifiedTrack[]> {
  const safeQuery = keyword.trim().slice(0, 60);
  if (!safeQuery) return [];

  const litePayload = {
    comm: {
      ct: 11,
      cv: '1003006',
      v: '1003006',
      os_ver: '15',
      phonetype: '24122RKC7C',
      rom: 'Redmi/miro/miro:15/AE3A.240806.005/OS2.0.102.0.VOMCNXM:user/release-keys',
      tmeAppID: 'qqmusiclight',
      nettype: 'NETWORK_WIFI',
      udid: '0',
      uid: '0',
    },
    request: {
      module: 'music.search.SearchCgiService',
      method: 'DoSearchForQQMusicLite',
      param: {
        search_id: String(Math.floor(Math.random() * 100000000000000 + (Date.now() % 86400000))),
        remoteplace: 'search.android.keyboard',
        query: safeQuery,
        search_type: 7,
        num_per_page: limit,
        page_num: page,
        highlight: 0,
        nqc_flag: 0,
        page_id: 1,
        grp: 1,
      },
    },
  };

  // 1. Primary: Anonymous GET musicu.fcg DoSearchForQQMusicLite (retry up to 3x with fresh search_id on transient 2001/hiccup)
  for (let retry = 0; retry < 3; retry += 1) {
    try {
      if (retry > 0) {
        litePayload.request.param.search_id = String(
          Math.floor(Math.random() * 100000000000000 + (Date.now() % 86400000))
        );
        await new Promise((r) => setTimeout(r, 220 * retry));
      }
      const getUrl = `https://u.y.qq.com/cgi-bin/musicu.fcg?format=json&data=${encodeURIComponent(
        JSON.stringify(litePayload)
      )}`;
      const res = await unifiedHttp({
        url: getUrl,
        method: 'GET',
        headers: {
          Referer: 'https://y.qq.com/',
          'User-Agent': 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36',
        },
        timeout: 12000,
      });
      const data = (res.data && typeof res.data === 'object' ? res.data : {}) as Record<string, unknown>;
      const reqBody = ((data.request as Record<string, unknown>)?.data as Record<string, unknown>)?.body as {
        item_song?: Array<Record<string, unknown>>;
      };
      const liteSongs = reqBody?.item_song || [];
      if (liteSongs.length) {
        return liteSongs.map((s) => mapTxSong(s));
      }
    } catch {
      // retry or fall through to POST
    }
  }

  // 2. Fallback: Anonymous POST musicu.fcg DoSearchForQQMusicLite (passing JS object for CapacitorHttp)
  try {
    const res = await unifiedHttp({
      url: 'https://u.y.qq.com/cgi-bin/musicu.fcg',
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Referer: 'https://y.qq.com/',
      },
      body: litePayload,
      timeout: 12000,
    });
    const data = (res.data && typeof res.data === 'object' ? res.data : {}) as Record<string, unknown>;
    const reqBody = ((data.request as Record<string, unknown>)?.data as Record<string, unknown>)?.body as {
      item_song?: Array<Record<string, unknown>>;
    };
    const liteSongs = reqBody?.item_song || [];
    if (liteSongs.length) {
      return liteSongs.map((s) => mapTxSong(s));
    }
  } catch {
    // fall through to signed desktop search
  }

  // 3. Fallback: signed DoSearchForQQMusicDesktop
  try {
    const body = {
      comm: { ct: '11', cv: '14090508', v: '14090508', tmeAppID: 'qqmusic', phonetype: 'EBG-AN10', deviceScore: '553.47', devicelevel: '50', newdevicelevel: '20', ram: '12', rom: '256' },
      req: {
        module: 'music.search.SearchCgiService',
        method: 'DoSearchForQQMusicDesktop',
        param: {
          grp: 1,
          num_per_page: limit,
          page_num: page,
          query: safeQuery,
          remoteplace: 'txt.newclient.top',
          search_type: 0,
        },
      },
    };
    const data = await txSignedPost(body, cookie);
    const list = ((data.req as Record<string, unknown>)?.data as Record<string, unknown>)?.body as {
      song?: { list?: Array<Record<string, unknown>> };
    };
    const songs = list?.song?.list || [];
    if (songs.length) return songs.map((s) => mapTxSong(s));
  } catch {
    // fall through to smartbox
  }

  // 4. Last-resort fallback (page 1 only): smartbox_new.fcg
  if (page === 1) {
    try {
      const res = await unifiedHttp({
        url: `https://c.y.qq.com/splcloud/fcgi-bin/smartbox_new.fcg?key=${encodeURIComponent(safeQuery)}&format=json`,
        method: 'GET',
        headers: { Referer: 'https://y.qq.com/' },
        timeout: 8000,
      });
      const data = res.data as { data?: { song?: { itemlist?: Array<{ id?: string; mid?: string; name?: string; singer?: string }> } } };
      return (data?.data?.song?.itemlist || []).map((s) => ({
        id: `tx_${s.mid || s.id}`,
        platformId: String(s.id || s.mid || ''),
        songmid: String(s.mid || ''),
        title: String(s.name || '未知歌曲'),
        artist: String(s.singer || '未知歌手'),
        album: 'QQ音乐',
        platform: 'TX',
        quality: '320k',
        duration: 210,
        colors: pickColorPalette(`${s.name || ''}${s.singer || ''}`),
      }));
    } catch {
      return [];
    }
  }
  return [];
}

export async function fetchTxAllCharts(): Promise<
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
    'from-indigo-500 via-blue-500 to-cyan-400',
    'from-rose-500 via-pink-500 to-orange-400',
    'from-emerald-500 via-teal-500 to-green-400',
    'from-amber-500 via-orange-500 to-yellow-400',
    'from-violet-500 via-purple-500 to-fuchsia-400',
    'from-sky-500 via-indigo-400 to-blue-400',
  ];
  try {
    const body = {
      comm: { ct: '19', cv: '1859', uin: '0' },
      req: {
        module: 'musicToplist.ToplistInfoServer',
        method: 'GetAll',
        param: {},
      },
    };
    const data = await txSignedPost(body);
    const groups = ((data.req as Record<string, unknown>)?.data as {
      group?: Array<{
        groupName?: string;
        toplist?: Array<{
          topId?: number;
          title?: string;
          period?: string;
          frontPicUrl?: string;
          mbFrontPicUrl?: string;
          headPicUrl?: string;
        }>;
      }>;
    })?.group;

    if (!Array.isArray(groups) || !groups.length) return [];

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
    const seen = new Set<string>();
    let idx = 0;

    for (const g of groups) {
      const gName = String(g.groupName || '');
      const cat: 'hot' | 'region' | 'genre' | 'global' = /巅峰|热门/i.test(gName)
        ? 'hot'
        : /地区/i.test(gName)
        ? 'region'
        : /全球/i.test(gName)
        ? 'global'
        : 'genre';
      const catLabel = gName || (cat === 'hot' ? '巅峰榜' : cat === 'region' ? '地区榜' : cat === 'global' ? '全球榜' : '特色曲风');

      for (const item of g.toplist || []) {
        if (!item.topId || !item.title) continue;
        const bid = String(item.topId);
        if (seen.has(bid)) continue;
        seen.add(bid);
        const rawPic = item.frontPicUrl || item.mbFrontPicUrl || item.headPicUrl || '';
        out.push({
          id: `tx_chart_${bid}`,
          boardId: bid,
          title: item.title,
          subtitle: item.period ? `${item.period} 更新` : catLabel,
          category: cat,
          categoryLabel: catLabel,
          coverUrl: rawPic ? rawPic.replace(/^http:\/\//, 'https://') : undefined,
          gradient: gradients[idx++ % gradients.length],
        });
      }
    }
    return out;
  } catch {
    return [];
  }
}

export async function fetchTxHotChart(topId = 26, cookie?: string): Promise<UnifiedTrack[]> {
  try {
    const body = {
      comm: { ct: '19', cv: '1859', uin: '0' },
      req: {
        module: 'musicToplist.ToplistInfoServer',
        method: 'GetDetail',
        param: { topid: topId, num: 60, offset: 0 },
      },
    };
    const data = await txSignedPost(body, cookie);
    const songList = (
      (data.req as Record<string, unknown>)?.data as {
        songInfoList?: Array<Record<string, unknown>>;
      }
    )?.songInfoList;
    return (songList || []).map((s) => mapTxSong(s));
  } catch {
    return [];
  }
}

export async function fetchTxLyrics(songmid: string, cookie?: string): Promise<LyricLine[]> {
  try {
    const url = `https://c.y.qq.com/lyric/fcgi-bin/fcg_query_lyric_new.fcg?songmid=${encodeURIComponent(songmid)}&format=json&nobase64=0`;
    const res = await unifiedHttp({
      url,
      method: 'GET',
      headers: {
        Referer: 'https://y.qq.com/',
        ...(cookie ? { Cookie: cookie } : {}),
      },
      timeout: 8000,
    });
    const data = res.data as { lyric?: string; trans?: string };
    if (data?.lyric) {
      const rawLrc = base64ToUtf8(data.lyric);
      const rawTrans = data.trans ? base64ToUtf8(data.trans) : undefined;
      return parseLrc(rawLrc, rawTrans);
    }
    return [];
  } catch {
    return [];
  }
}

/* ============================================================================
   QQ Music Real QR Code Login (ssl.ptlogin2.qq.com)
   ============================================================================ */
function calcPtqrToken(qrsig: string): number {
  let e = 0;
  for (let i = 0; i < qrsig.length; i++) {
    e += (e << 5) + qrsig.charCodeAt(i);
  }
  return e & 2147483647;
}

export async function createTxQrCode(): Promise<{ qrsig: string; qrImageUrl: string } | null> {
  try {
    const url = `https://ssl.ptlogin2.qq.com/ptqrshow?appid=716027609&e=2&l=M&s=3&d=72&v=4&t=${Math.random()}&daid=383&pt_3rd_aid=100497308`;
    const res = await unifiedHttp({
      url,
      method: 'GET',
      headers: { Referer: 'https://xui.ptlogin2.qq.com/' },
      responseType: 'arraybuffer',
      timeout: 10000,
    });
    const setCookie = res.headers['set-cookie'] || '';
    const nativeCookie = await getNativeCookiesForUrl('https://ssl.ptlogin2.qq.com');
    const combined = `${setCookie}; ${nativeCookie}`;
    const m = combined.match(/(?:^|[,;\s])qrsig=([^;,\s]+)/);
    const qrsig = m ? m[1] : '';
    if (!qrsig) return null;

    let qrImageUrl = '';
    if (res.data instanceof ArrayBuffer) {
      const bytes = new Uint8Array(res.data);
      let bin = '';
      bytes.forEach((b) => (bin += String.fromCharCode(b)));
      qrImageUrl = `data:image/png;base64,${btoa(bin)}`;
    } else if (typeof res.data === 'string') {
      qrImageUrl = res.data.startsWith('data:') ? res.data : `data:image/png;base64,${res.data}`;
    }
    return qrImageUrl ? { qrsig, qrImageUrl } : null;
  } catch {
    return null;
  }
}

export async function checkTxQrStatus(
  qrsig: string
): Promise<{
  status: 'waiting' | 'scanned' | 'expired' | 'success';
  message: string;
  cookie?: string;
  nickname?: string;
  uid?: string;
}> {
  try {
    const token = calcPtqrToken(qrsig);
    const url = `https://ssl.ptlogin2.qq.com/ptqrlogin?u1=${encodeURIComponent(
      'https://graph.qq.com/oauth2.0/login_jump'
    )}&ptqrtoken=${token}&ptredirect=0&h=1&t=1&g=1&from_ui=1&ptlang=2052&action=0-0-${Date.now()}&js_ver=20102616&js_type=1&pt_uistyle=40&aid=716027609&daid=383&pt_3rd_aid=100497308&`;
    const res = await unifiedHttp({
      url,
      method: 'GET',
      headers: {
        Referer: 'https://xui.ptlogin2.qq.com/',
        Cookie: `qrsig=${qrsig}`,
      },
      responseType: 'text',
      timeout: 10000,
    });
    const text = String(res.data || '');
    // ptuiCB('66','0','','0','二维码未失效。', '')
    const args = Array.from(text.matchAll(/'([^']*)'/g)).map((m) => m[1]);
    const code = args[0] || '';
    if (code === '65') return { status: 'expired', message: 'QQ 二维码已过期，请重新生成' };
    if (code === '66') return { status: 'waiting', message: '等待手机 QQ 扫码...' };
    if (code === '67') return { status: 'scanned', message: '已扫码，请在手机 QQ 上确认登录' };
    if (code === '0') {
      const nickname = args[5] || 'QQ音乐用户';
      const jumpUrl = args[2] || '';
      const uinFromJump = jumpUrl.match(/[?&]uin=(\d{5,})/)?.[1] || '';
      let finalCookie = res.headers['set-cookie'] || '';
      if (jumpUrl && jumpUrl.startsWith('http')) {
        try {
          const jumpRes = await unifiedHttp({ url: jumpUrl, method: 'GET', timeout: 8000 });
          finalCookie = `${finalCookie}; ${jumpRes.headers['set-cookie'] || ''}`;
        } catch {
          // ignore
        }
      }
      const [yCookies, qqCookies, graphCookies, ptCookies] = await Promise.all([
        getNativeCookiesForUrl('https://y.qq.com'),
        getNativeCookiesForUrl('https://qq.com'),
        getNativeCookiesForUrl('https://graph.qq.com'),
        getNativeCookiesForUrl('https://ssl.ptlogin2.qq.com'),
      ]);
      const rawMerged = [finalCookie, yCookies, qqCookies, graphCookies, ptCookies].filter(Boolean).join('; ');
      const extractedUid = uinFromJump || extractTxUin(rawMerged);
      const mergedCookie =
        extractedUid && !extractTxUin(rawMerged)
          ? `uin=o${extractedUid}; ${rawMerged}`.trim()
          : rawMerged;
      return {
        status: 'success',
        message: 'QQ 音乐登录成功',
        nickname,
        uid: extractedUid || undefined,
        cookie: mergedCookie,
      };
    }
    return { status: 'waiting', message: args[4] || '等待扫码...' };
  } catch {
    return { status: 'waiting', message: '检测扫码状态中...' };
  }
}

function mapTxSong(s: Record<string, unknown>): UnifiedTrack {
  const mid = String(s.mid || s.songmid || s.id || '');
  const singers = (s.singer || []) as Array<{ name?: string; mid?: string }>;
  const album = (s.album || {}) as { name?: string; mid?: string; pmid?: string; id?: number };
  const albPicId = album.pmid || album.mid || '';
  const title = String(s.name || s.title || '未知歌曲');
  const artist = singers.map((x) => x.name).filter(Boolean).join(' / ') || '未知歌手';
  const file = (s.file || {}) as { media_mid?: string; size_flac?: number; size_hires?: number };

  return {
    id: `tx_${mid}`,
    platformId: String(s.id || mid),
    songmid: mid,
    title,
    artist,
    artistId: singers[0]?.mid ? `tx_ar_${singers[0].mid}` : undefined,
    album: album.name || '未知专辑',
    albumId: album.mid || undefined,
    platform: 'TX',
    quality: file.size_hires ? 'Hi-Res' : file.size_flac ? 'FLAC' : '320k',
    duration: Number(s.interval || 210),
    coverUrl: albPicId
      ? `https://y.gtimg.cn/music/photo_new/T002R300x300M000${albPicId}.jpg`
      : undefined,
    colors: pickColorPalette(title + artist),
  };
}

/* ============================================================================
   QQ Music User Playlists & Playlist Track Detail Hydration
   ============================================================================ */
export function extractTxUin(cookie?: string): string {
  if (!cookie) return '';
  const trimmed = cookie.trim();
  if (/^\d{5,13}$/.test(trimmed)) return trimmed;
  const m = trimmed.match(/(?:^|[,;\s&?])(?:pt2gguin|p_uin|uin|wxuin)=o?0*(\d{5,})/i);
  return m ? m[1] : '';
}

function calcTxGtk(cookie?: string): number {
  let str = '';
  if (cookie) {
    const m = cookie.match(/(?:^|[,;\s])(?:p_skey|qm_keyst|qqmusic_key|skey)=([^;,\s]+)/i);
    if (m) str = m[1];
  }
  let hash = 5381;
  for (let i = 0; i < str.length; i++) {
    hash += (hash << 5) + str.charCodeAt(i);
  }
  return hash & 0x7fffffff;
}

export async function fetchTxUserPlaylists(cookie?: string, explicitUid?: string): Promise<MixedPlaylist[]> {
  const uin = explicitUid || extractTxUin(cookie);
  const gtk = calcTxGtk(cookie);
  if (!uin) return [];

  const result: MixedPlaylist[] = [];
  const seen = new Set<string>();

  const pushPlaylist = (
    tid: string,
    name: string,
    songCnt: number,
    picUrl?: string,
    tag = 'TX',
    prepend = false
  ) => {
    if (!tid || tid === '0' || seen.has(tid)) return;
    seen.add(tid);
    const palette = pickColorPalette(name || tid);
    const cleanPic = picUrl && picUrl.startsWith('http') ? picUrl.replace(/^http:\/\//, 'https://') : undefined;
    const item: MixedPlaylist = {
      id: `tx_pl_${tid}`,
      title: name || 'QQ音乐歌单',
      tags: [tag, `${songCnt || 0}首`],
      colors: [palette[0], palette[1]],
      coverUrl: cleanPic,
      trackIds: [],
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
    if (prepend) {
      result.unshift(item);
    } else {
      result.push(item);
    }
  };

  // 0. Primary musicu PlaylistBaseRead.GetPlaylistByUin via GET (works reliably with just uin, includes "我喜欢")
  try {
    const payload = {
      comm: { ct: 24, cv: 0 },
      req: {
        module: 'music.musicasset.PlaylistBaseRead',
        method: 'GetPlaylistByUin',
        param: { uin: String(uin) },
      },
    };
    const res = await unifiedHttp({
      url: `https://u.y.qq.com/cgi-bin/musicu.fcg?format=json&data=${encodeURIComponent(JSON.stringify(payload))}`,
      method: 'GET',
      headers: {
        ...TX_HEADERS,
        ...(cookie ? { Cookie: cookie } : {}),
      },
      timeout: 10000,
    });
    const data = res.data as {
      req?: {
        data?: {
          v_playlist?: Array<{
            tid?: number | string;
            dirId?: number;
            dirName?: string;
            songNum?: number;
            picUrl?: string;
          }>;
        };
      };
    };
    for (const p of data?.req?.data?.v_playlist || []) {
      const tid = String(p.tid || '');
      if (!tid || tid === '0') continue;
      const isLiked = p.dirId === 201 || /^我喜欢$/i.test(String(p.dirName || '').trim());
      pushPlaylist(
        tid,
        p.dirName || (isLiked ? '我喜欢' : 'QQ音乐歌单'),
        Number(p.songNum || 0),
        p.picUrl,
        isLiked ? '红心' : 'TX',
        isLiked
      );
    }
  } catch {
    // continue to c6 endpoints
  }

  // 1. User created playlists (includes "我喜欢" dirid=201)
  try {
    const url = `https://c6.y.qq.com/rsc/fcgi-bin/fcg_user_created_diss?hostuin=${encodeURIComponent(
      uin
    )}&sin=0&size=60&r=${Date.now()}&g_tk=${gtk}&loginUin=${encodeURIComponent(
      uin
    )}&format=json&inCharset=utf-8&outCharset=utf-8&notice=0&platform=yqq.json&needNewCode=0`;
    const res = await unifiedHttp({
      url,
      method: 'GET',
      headers: {
        ...TX_HEADERS,
        ...(cookie ? { Cookie: cookie } : {}),
      },
      timeout: 10000,
    });
    const data = res.data as {
      data?: {
        disslist?: Array<{
          tid?: number | string;
          diss_name?: string;
          song_cnt?: number;
          diss_cover?: string;
          dirid?: number;
        }>;
      };
    };
    const disslist = data?.data?.disslist || [];
    for (const d of disslist) {
      const tid = String(d.tid || '');
      if (!tid || tid === '0') continue;
      const isLiked = d.dirid === 201 || /^我喜欢$/i.test(String(d.diss_name || '').trim());
      pushPlaylist(
        tid,
        d.diss_name || (isLiked ? '我喜欢' : 'QQ音乐歌单'),
        Number(d.song_cnt || 0),
        d.diss_cover,
        isLiked ? '红心' : 'TX',
        isLiked
      );
    }
  } catch {
    // try collected playlists & homepage fallback below
  }

  // 2. User collected/favorited playlists
  try {
    const url = `https://c6.y.qq.com/fav/fcgi-bin/fcg_get_profile_order_asset.fcg?g_tk=${gtk}&loginUin=${encodeURIComponent(
      uin
    )}&hostUin=0&format=json&inCharset=utf8&outCharset=utf-8&notice=0&platform=yqq.json&needNewCode=0&ct=20&cid=205360956&userid=${encodeURIComponent(
      uin
    )}&reqtype=3&sin=0&ein=50`;
    const res = await unifiedHttp({
      url,
      method: 'GET',
      headers: {
        ...TX_HEADERS,
        ...(cookie ? { Cookie: cookie } : {}),
      },
      timeout: 10000,
    });
    const data = res.data as {
      data?: {
        cdlist?: Array<{
          dissid?: number | string;
          dissname?: string;
          songnum?: number;
          logo?: string;
        }>;
      };
    };
    const cdlist = data?.data?.cdlist || [];
    for (const c of cdlist) {
      pushPlaylist(String(c.dissid || ''), c.dissname || '收藏歌单', Number(c.songnum || 0), c.logo, '收藏');
    }
  } catch {
    // ignore
  }

  // 3. Always run profile homepage API if "我喜欢" (红心) was omitted by GetPlaylistByUin / fcg_user_created_diss,
  // or if no playlists were returned at all. (QQ Music frequently omits dirId=201 or returns tid=0 on newer accounts.)
  const hasLikedPlaylist = result.some(
    (p) => p.tags.includes('红心') || /我喜欢|最爱听|喜欢的音乐/i.test(p.title)
  );
  if (!hasLikedPlaylist || result.length === 0) {
    try {
      const url = `https://c.y.qq.com/rsc/fcgi-bin/fcg_get_profile_homepage.fcg?g_tk=${gtk}&loginUin=${encodeURIComponent(
        uin
      )}&hostUin=0&format=json&inCharset=utf8&outCharset=utf-8&notice=0&platform=yqq.json&needNewCode=0&cid=205360838&ct=20&userid=${encodeURIComponent(
        uin
      )}&reqfrom=1&reqtype=0`;
      const res = await unifiedHttp({
        url,
        method: 'GET',
        headers: {
          ...TX_HEADERS,
          ...(cookie ? { Cookie: cookie } : {}),
        },
        timeout: 10000,
      });
      const data = res.data as {
        data?: {
          mymusic?: Array<{ id?: number | string; title?: string; num0?: number; laypic?: string }>;
          mydiss?: {
            list?: Array<{ dissid?: number | string; title?: string; subtitle?: string; picurl?: string }>;
          };
        };
      };
      for (const m of data?.data?.mymusic || []) {
        const mid = String(m.id || '');
        if (mid && mid !== '0') {
          pushPlaylist(mid, m.title || '我喜欢', Number(m.num0 || 0), m.laypic, '红心', true);
        }
      }
      for (const d of data?.data?.mydiss?.list || []) {
        const cntMatch = String(d.subtitle || '').match(/(\d+)/);
        pushPlaylist(
          String(d.dissid || ''),
          d.title || 'QQ歌单',
          cntMatch ? Number(cntMatch[1]) : 0,
          d.picurl,
          'TX'
        );
      }
    } catch {
      // ignore
    }
  }

  return result;
}

export async function fetchTxPlaylistTracks(disstid: string, cookie?: string): Promise<UnifiedTrack[]> {
  const gtk = calcTxGtk(cookie);
  const uin = extractTxUin(cookie) || '0';
  const collected: UnifiedTrack[] = [];
  const seen = new Set<string>();
  const appendUnique = (items: UnifiedTrack[]) => {
    let added = 0;
    for (const t of items) {
      if (t && t.id && !seen.has(t.id)) {
        seen.add(t.id);
        collected.push(t);
        added += 1;
      }
    }
    return added;
  };

  let expectedTotal = 0;

  // 1. Primary: fcg_ucc_getcdinfo_byids_cp (fast first batch up to 1000 songs + total_song_num)
  try {
    const url = `https://c.y.qq.com/qzone/fcg-bin/fcg_ucc_getcdinfo_byids_cp.fcg?type=1&json=1&utf8=1&onlysong=0&new_format=1&disstid=${encodeURIComponent(
      disstid
    )}&g_tk=${gtk}&loginUin=${encodeURIComponent(uin)}&hostUin=0&format=json&inCharset=utf8&outCharset=utf-8&notice=0&platform=yqq.json&needNewCode=0`;
    const res = await unifiedHttp({
      url,
      method: 'GET',
      headers: {
        ...TX_HEADERS,
        ...(cookie ? { Cookie: cookie } : {}),
      },
      timeout: 12000,
    });
    const data = res.data as {
      cdlist?: Array<{ total_song_num?: number; songnum?: number; songlist?: Array<Record<string, unknown>> }>;
    };
    const cd = data?.cdlist?.[0];
    expectedTotal = Number(cd?.total_song_num || cd?.songnum || 0);
    const list = cd?.songlist || [];
    if (list.length) {
      appendUnique(list.map((s) => mapTxSong(s)));
    }
  } catch {
    // fall through to signed API
  }

  // 2. Paginated signed musicu uniform_get_Dissinfo:
  //    - Runs from song_begin=0 if primary failed
  //    - Also paginates beyond 1000 songs (up to 5000 cap) when playlist has >1000 tracks!
  const needsMorePages = collected.length === 0 || (expectedTotal > collected.length) || collected.length >= 1000;
  if (needsMorePages) {
    const pageSize = 500;
    const maxPages = 10; // up to 5000 tracks safely
    let begin = collected.length;
    for (let p = 0; p < maxPages; p += 1) {
      try {
        const body = {
          comm: { ct: '11', cv: '14090508', v: '14090508', uin },
          req: {
            module: 'music.srfDissInfo.aiDissInfo',
            method: 'uniform_get_Dissinfo',
            param: {
              disstid: Number(disstid),
              userinfo: 1,
              tag: 1,
              orderlist: 1,
              song_begin: begin,
              song_num: pageSize,
              onlysonglist: 1,
              enc_host_uin: '',
            },
          },
        };
        const data = await txSignedPost(body, cookie);
        const reqData = (data.req as Record<string, unknown>)?.data as {
          total_song_num?: number;
          songlist?: Array<Record<string, unknown>>;
        };
        const totalFromApi = Number(reqData?.total_song_num || 0);
        if (totalFromApi > expectedTotal) expectedTotal = totalFromApi;
        const songlist = reqData?.songlist || [];
        if (!songlist.length) break;
        const added = appendUnique(songlist.map((s) => mapTxSong(s)));
        begin += songlist.length;
        if (added === 0 || songlist.length < pageSize) break;
        if (expectedTotal > 0 && collected.length >= expectedTotal) break;
      } catch {
        break;
      }
    }
  }

  return collected;
}

export async function searchTxArtists(
  keyword: string,
  limit = 10,
  cookie?: string
): Promise<SearchArtist[]> {
  const safeQuery = keyword.trim().slice(0, 60);
  if (!safeQuery) return [];
  try {
    const body = {
      comm: { ct: '11', cv: '14090508', v: '14090508' },
      req: {
        module: 'music.search.SearchCgiService',
        method: 'DoSearchForQQMusicDesktop',
        param: {
          grp: 1,
          num_per_page: limit,
          page_num: 1,
          query: safeQuery,
          remoteplace: 'txt.newclient.singer',
          search_type: 1,
          searchid: String(Date.now()),
        },
      },
    };
    const data = await txSignedPost(body, cookie);
    const singerList = (
      ((data.req as Record<string, unknown>)?.data as Record<string, unknown>)?.body as {
        singer?: { list?: Array<Record<string, unknown>> };
      }
    )?.singer?.list;
    if (singerList?.length) {
      return singerList
        .map((a): SearchArtist | null => {
          const mid = String(a.singerMID || a.singerMid || '');
          const name = String(a.singerName || '').trim();
          if (!mid || !name) return null;
          const rawPic = String(a.singerPic || '');
          const avatarUrl =
            rawPic && rawPic.startsWith('http')
              ? rawPic.replace(/^http:\/\//, 'https://')
              : `https://y.gtimg.cn/music/photo_new/T001R300x300M000${mid}.jpg`;
          const palette = pickColorPalette(name);
          return {
            id: `tx_ar_${mid}`,
            platform: 'TX',
            platformArtistId: mid,
            name,
            avatarUrl,
            songCount: Number(a.songNum || 0) || undefined,
            colors: [palette[0], palette[1]],
          };
        })
        .filter((x): x is SearchArtist => Boolean(x));
    }
  } catch {
    // ignore
  }
  return [];
}

export async function fetchTxArtistSongsPage(
  singerMid: string,
  artistName: string,
  page = 1,
  limit = 100,
  cookie?: string
): Promise<{ tracks: UnifiedTrack[]; hasMore: boolean; total?: number; failed?: boolean }> {
  const begin = Math.max(0, (page - 1) * limit);
  if (singerMid) {
    let hadError = false;
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        if (attempt > 0) await new Promise((r) => setTimeout(r, 400));
        const payload = {
          comm: { ct: 24, cv: 0 },
          req: {
            module: 'musichall.song_list_server',
            method: 'GetSingerSongList',
            param: {
              singerMid,
              order: 1,
              begin,
              num: limit,
            },
          },
        };
        const res = await unifiedHttp({
          url: `https://u.y.qq.com/cgi-bin/musicu.fcg?format=json&data=${encodeURIComponent(JSON.stringify(payload))}`,
          method: 'GET',
          headers: {
            ...TX_HEADERS,
            ...(cookie ? { Cookie: cookie } : {}),
          },
          timeout: 12000,
        });
        const reqObj = (res.data as {
          req?: { code?: number; data?: { totalNum?: number; songList?: Array<{ songInfo?: Record<string, unknown> }> } };
        })?.req;
        if (!reqObj || (typeof reqObj.code === 'number' && reqObj.code !== 0)) {
          hadError = true;
          continue;
        }
        const reqData = reqObj.data;
        const list = (reqData?.songList || [])
          .map((item) => item.songInfo)
          .filter((x): x is Record<string, unknown> => Boolean(x));
        const total = Number(reqData?.totalNum || 0) || undefined;
        if (list.length) {
          const hasMore = total ? begin + list.length < total : list.length >= Math.min(30, limit);
          return {
            tracks: list.map((s) => mapTxSong(s)),
            hasMore,
            total,
          };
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
    const searched = await searchTx(artistName, 50, cookie, page);
    const exact = searched.filter((t) => t.artist.toLowerCase().includes(artistName.toLowerCase()));
    const list = exact.length ? exact : searched;
    return { tracks: list, hasMore: searched.length >= 30 };
  }
  return { tracks: [], hasMore: false };
}
