import type { UnifiedTrack } from '../types/music';
import { unifiedHttp } from './httpClient';
import { pickColorPalette } from './presets';
import { fetchWyPlaylistTracks } from './providers/wyProvider';
import { fetchTxPlaylistTracks } from './providers/txProvider';
import { fetchKgPlaylistTracks } from './providers/kgProvider';
import { fetchBdPlaylistTracks } from './providers/bdProvider';
import { useSourceStore } from '../store/useSourceStore';

export interface ImportedPlaylistResult {
  title: string;
  sourceLabel: string;
  coverUrl?: string;
  tracks: UnifiedTrack[];
}

const MOBILE_UA =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1';

function extractFirstUrl(raw: string): string | null {
  const m = raw.match(/https?:\/\/[^\s"'<>，。！？、）】\]]+/i);
  return m ? m[0].replace(/[.,;!?]+$/, '') : null;
}

function normalizeKuwoCover(raw?: string): string | undefined {
  if (!raw) return undefined;
  const s = String(raw).trim();
  if (!s) return undefined;
  if (/^https?:\/\//i.test(s)) {
    return s.replace(/^http:\/\//i, 'https://').replace(/img\d*\.kwcdn\.kuwo\.cn/i, 'img4.kuwo.cn');
  }
  const clean = s.replace(/^\/+/, '');
  return `https://img4.kuwo.cn/star/albumcover/300/${clean}`;
}

/**
 * Follows short-link redirects (e.g. 163cn.tv, c6.y.qq.com, t1.kugou.com, bodian.kuwo.cn)
 * and extracts any embedded canonical URL / playlist ID from the final URL or HTML body.
 */
async function expandShareUrl(inputUrl: string): Promise<{ finalUrl: string; html: string }> {
  try {
    const res = await unifiedHttp({
      url: inputUrl,
      method: 'GET',
      headers: {
        'User-Agent': MOBILE_UA,
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      },
      timeout: 12000,
    });
    const html = typeof res.data === 'string' ? res.data : JSON.stringify(res.data || '');
    const headerLoc =
      res.headers?.location || res.headers?.Location || (res as unknown as { url?: string }).url || '';
    let finalUrl = headerLoc && /^https?:\/\//i.test(headerLoc) ? headerLoc : inputUrl;

    // Also inspect HTML for JS/meta redirect URLs if still on a short domain
    if (finalUrl === inputUrl && html) {
      const metaRedirect =
        html.match(/location\.href\s*=\s*['"](https?:\/\/[^'"]+)['"]/i) ||
        html.match(/content=["']\d+;\s*url=(https?:\/\/[^"']+)["']/i) ||
        html.match(/https?:\/\/(?:y\.music\.163\.com|music\.163\.com|y\.qq\.com|i\.y\.qq\.com|m\.kuwo\.cn|www\.kuwo\.cn|bodian\.kuwo\.cn|h5app\.kuwo\.cn|m\.kugou\.com|www\.kugou\.com|music\.migu\.cn|m\.music\.migu\.cn)[^\s"'<>\\]+/i);
      if (metaRedirect) {
        finalUrl = (metaRedirect[1] || metaRedirect[0]).replace(/\\u002F/gi, '/').replace(/&amp;/g, '&');
      }
    }
    return { finalUrl, html };
  } catch {
    return { finalUrl: inputUrl, html: '' };
  }
}

/* ============================================================================
   1. Netease Cloud Music (WY) Playlist Importer
   ============================================================================ */
async function importWyPlaylist(playlistId: string): Promise<ImportedPlaylistResult> {
  const wyCookie = useSourceStore.getState().accounts.find((a) => a.id === 'wy')?.cookie;
  let title = `网易云歌单 ${playlistId}`;
  let coverUrl: string | undefined;
  try {
    const res = await unifiedHttp({
      url: `https://music.163.com/api/v6/playlist/detail?id=${encodeURIComponent(playlistId)}&n=10`,
      method: 'GET',
      headers: {
        Referer: 'https://music.163.com/',
        'User-Agent': MOBILE_UA,
        ...(wyCookie ? { Cookie: wyCookie } : {}),
      },
      timeout: 10000,
    });
    const pl = (res.data as { playlist?: { name?: string; coverImgUrl?: string } })?.playlist;
    if (pl?.name) title = String(pl.name).trim();
    if (pl?.coverImgUrl) coverUrl = String(pl.coverImgUrl).replace(/^http:\/\//i, 'https://');
  } catch {
    // fallback title
  }
  const tracks = await fetchWyPlaylistTracks(playlistId, wyCookie);
  if (!tracks.length) throw new Error('未能获取到该网易云歌单歌曲（请确认歌单未设为隐私）');
  return {
    title,
    sourceLabel: '网易云导入',
    coverUrl: coverUrl || tracks[0]?.coverUrl,
    tracks,
  };
}

/* ============================================================================
   2. QQ Music (TX) Playlist Importer (reuses paginated up-to-5000 fetcher)
   ============================================================================ */
async function importTxPlaylist(disstid: string): Promise<ImportedPlaylistResult> {
  const txCookie = useSourceStore.getState().accounts.find((a) => a.id === 'tx')?.cookie;
  let title = `QQ 音乐歌单 ${disstid}`;
  let coverUrl: string | undefined;
  try {
    const res = await unifiedHttp({
      url: `https://c.y.qq.com/qzone/fcg-bin/fcg_ucc_getcdinfo_byids_cp.fcg?type=1&json=1&utf8=1&onlysong=0&new_format=1&disstid=${encodeURIComponent(
        disstid
      )}&format=json&inCharset=utf8&outCharset=utf-8&platform=yqq.json&needNewCode=0`,
      method: 'GET',
      headers: {
        Referer: 'https://y.qq.com/',
        Origin: 'https://y.qq.com',
        'User-Agent': MOBILE_UA,
        ...(txCookie ? { Cookie: txCookie } : {}),
      },
      timeout: 10000,
    });
    const cd = (res.data as { cdlist?: Array<{ dissname?: string; logo?: string }> })?.cdlist?.[0];
    if (cd?.dissname) title = String(cd.dissname).trim();
    if (cd?.logo) coverUrl = String(cd.logo).replace(/^http:\/\//i, 'https://');
  } catch {
    // fallback title
  }
  const tracks = await fetchTxPlaylistTracks(disstid, txCookie);
  if (!tracks.length) throw new Error('未能获取到该 QQ 音乐歌单歌曲（请确认歌单公开可见）');
  return {
    title,
    sourceLabel: 'QQ 音乐导入',
    coverUrl: coverUrl || tracks[0]?.coverUrl,
    tracks,
  };
}

/* ============================================================================
   3. Kuwo & Bodian Music (KW / 波点音乐) Playlist Importer
   Bodian Music shares Kuwo's underlying song catalog (rid -> KW platformId).
   Imported tracks play natively via KW LX sources AND auto-fallback across all 5 platforms!
   ============================================================================ */
async function importKuwoOrBodianPlaylist(
  pid: string,
  isBodian: boolean,
  bodianSource?: number
): Promise<ImportedPlaylistResult> {
  let title = `${isBodian ? '波点' : '酷我'}歌单 ${pid}`;
  let coverUrl: string | undefined;
  const collected: UnifiedTrack[] = [];
  const seen = new Set<string>();

  // 0. Bodian native desktop API (supports source=5 liked playlists & Bodian-exclusive collection.html links!)
  if (isBodian) {
    const bdCookie = useSourceStore.getState().accounts.find((a) => a.id === 'bd')?.cookie;
    const sourcesToTry = bodianSource ? [bodianSource, bodianSource === 5 ? 4 : 5] : [5, 4];
    for (const srcCode of sourcesToTry) {
      try {
        const infoRes = await unifiedHttp({
          url: `https://bd-api.kuwo.cn/api/service/playlist/info/${encodeURIComponent(
            pid
          )}?source=${srcCode}&uid=-1&token=`,
          method: 'GET',
          headers: {
            'User-Agent': 'Dart/3.3 (dart:io)',
            plat: 'win',
            channel: 'W1',
            ver: '1.1.7',
            svrver: '13',
            'api-ver': 'application/json',
            brand: 'Windows',
            net: 'wifi',
          },
          timeout: 10000,
        });
        const infoData = (typeof infoRes.data === 'string' ? JSON.parse(infoRes.data) : infoRes.data) as {
          code?: number;
          data?: { name?: string; title?: string; pic?: string; img?: string };
        };
        if (infoData?.code === 200 && infoData.data) {
          if (infoData.data.name || infoData.data.title) {
            title = String(infoData.data.name || infoData.data.title).trim();
          }
          if (infoData.data.pic || infoData.data.img) {
            coverUrl = normalizeKuwoCover(infoData.data.pic || infoData.data.img);
          }
        }
      } catch {
        // fallback title
      }
      const bdTracks = await fetchBdPlaylistTracks(`${srcCode}_${pid}`, bdCookie);
      if (bdTracks.length > 0) {
        return {
          title,
          sourceLabel: '波点导入',
          coverUrl: coverUrl || bdTracks[0]?.coverUrl,
          tracks: bdTracks,
        };
      }
    }
  }

  const pushKuwoItems = (items: Array<Record<string, unknown>>) => {
    let added = 0;
    for (const s of items) {
      const rawId = String(s.id ?? s.rid ?? s.musicrid ?? '').replace(/^MUSIC_/i, '').trim();
      const name = String(s.name ?? s.songName ?? s.title ?? '').trim();
      const artist = String(s.artist ?? s.artistName ?? s.singer ?? '未知歌手')
        .replace(/&/g, ' / ')
        .trim();
      if (!name) continue;
      const trackId = rawId ? `kw_${rawId}` : `kw_imp_${name}_${artist}`.slice(0, 64);
      if (seen.has(trackId)) continue;
      seen.add(trackId);
      const dur = Number(s.duration ?? s.songTimeMinutes ?? 210) || 210;
      const pic = normalizeKuwoCover(
        String(s.pic ?? s.albumpic ?? s.web_albumpic_short ?? s.pic120 ?? '')
      );
      collected.push({
        id: trackId,
        platform: 'KW',
        platformId: rawId || undefined,
        title: name,
        artist: artist || '未知歌手',
        album: String(s.album ?? s.albumName ?? (isBodian ? '波点歌单' : '酷我歌单')).trim(),
        quality: '320k',
        duration: dur > 0 ? dur : 210,
        coverUrl: pic,
        colors: pickColorPalette(name + artist),
      });
      added += 1;
    }
    return added;
  };

  // Primary: Kuwo / Bodian nplserver pl.svc (paginated, up to 1000 songs)
  const pageSize = 200;
  for (let pn = 0; pn < 5; pn += 1) {
    try {
      const url = `http://nplserver.kuwo.cn/pl.svc?op=getlistinfo&pid=${encodeURIComponent(
        pid
      )}&pn=${pn}&rn=${pageSize}&encode=utf8&keyset=pl2012&identity=kuwo&pcmp4=1&vipver=MUSIC_9.1.1.2_BCS2&newver=1`;
      const res = await unifiedHttp({
        url,
        method: 'GET',
        headers: {
          'User-Agent': 'Dalvik/2.1.0 (Linux; U; Android 13)',
          Referer: 'https://www.kuwo.cn/',
        },
        timeout: 12000,
      });
      const data = (typeof res.data === 'string' ? JSON.parse(res.data) : res.data) as {
        title?: string;
        pic?: string;
        total?: number | string;
        musiclist?: Array<Record<string, unknown>>;
      };
      if (pn === 0) {
        if (data?.title) title = String(data.title).trim();
        if (data?.pic) coverUrl = normalizeKuwoCover(data.pic);
      }
      const list = Array.isArray(data?.musiclist) ? data.musiclist : [];
      if (!list.length) break;
      const added = pushKuwoItems(list);
      const total = Number(data?.total || 0);
      if (added === 0 || list.length < pageSize || (total > 0 && collected.length >= total)) break;
    } catch {
      break;
    }
  }

  // Fallback: Kuwo mobile H5 API (also serves Bodian playlists)
  if (!collected.length) {
    try {
      const res = await unifiedHttp({
        url: `https://m.kuwo.cn/newh5app/api/mobile/v1/music/playlist/${encodeURIComponent(pid)}?pn=1&rn=300`,
        method: 'GET',
        headers: {
          'User-Agent': MOBILE_UA,
          Referer: 'https://m.kuwo.cn/',
        },
        timeout: 12000,
      });
      const payload = (res.data as { data?: { name?: string; img?: string; musicList?: Array<Record<string, unknown>> } })
        ?.data;
      if (payload?.name) title = String(payload.name).trim();
      if (payload?.img) coverUrl = normalizeKuwoCover(payload.img);
      if (Array.isArray(payload?.musicList)) {
        pushKuwoItems(payload.musicList);
      }
    } catch {
      // ignore
    }
  }

  if (!collected.length) {
    throw new Error(`未能解析到该${isBodian ? '波点' : '酷我'}歌单歌曲（请确认链接有效且歌单未设为私密）`);
  }

  return {
    title,
    sourceLabel: isBodian ? '波点导入' : '酷我导入',
    coverUrl: coverUrl || collected[0]?.coverUrl,
    tracks: collected,
  };
}

/* ============================================================================
   4. Kugou Music (KG) Playlist Importer (supports both gcid_* & legacy specialid)
   ============================================================================ */
function parseKgWindowOutput(html: string): {
  globalCollectionId?: string;
  title?: string;
  coverUrl?: string;
  uid?: string;
  listId?: string;
  ssrSongs: Array<Record<string, unknown>>;
} {
  const empty = { ssrSongs: [] as Array<Record<string, unknown>> };
  if (!html) return empty;
  const marker = 'window.$output = ';
  const idx = html.indexOf(marker);
  if (idx < 0) return empty;
  const sub = html.slice(idx + marker.length);
  const end = sub.indexOf('</script>');
  if (end < 0) return empty;
  let raw = sub.slice(0, end).trim();
  if (raw.endsWith(';')) raw = raw.slice(0, -1).trim();
  try {
    const out = JSON.parse(raw) as {
      global_collection_id?: string;
      info?: {
        listinfo?: {
          global_collection_id?: string;
          name?: string;
          pic?: string;
          list_create_userid?: number | string;
          listid?: number | string;
          is_def?: number | string;
          specialid?: number | string;
        };
        songs?: Array<Record<string, unknown>>;
      };
    };
    const li = out?.info?.listinfo;
    const gcid = String(out?.global_collection_id || li?.global_collection_id || '').trim() || undefined;
    const title = li?.name ? String(li.name).trim() : undefined;
    const coverUrl = li?.pic
      ? String(li.pic).replace('{size}', '400').replace(/^http:\/\//i, 'https://')
      : undefined;
    const uid = li?.list_create_userid ? String(li.list_create_userid).trim() : undefined;
    const rawListId = Number(li?.listid || li?.is_def || li?.specialid || 0);
    const listId = rawListId > 0 ? String(rawListId) : undefined;
    const ssrSongs = Array.isArray(out?.info?.songs) ? out.info.songs : [];
    return { globalCollectionId: gcid, title, coverUrl, uid, listId, ssrSongs };
  } catch {
    return empty;
  }
}

function mapKgSsrSongsToTracks(songs: Array<Record<string, unknown>>): UnifiedTrack[] {
  const out: UnifiedTrack[] = [];
  const seen = new Set<string>();
  for (const s of songs) {
    const relateGoods = Array.isArray(s.relate_goods)
      ? (s.relate_goods as Array<{ hash?: string; level?: number }>)
      : [];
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
    const id = hash ? `kg_${hash}` : `kg_imp_${title}_${artist}`.slice(0, 64);
    if (seen.has(id)) continue;
    seen.add(id);
    const albumInfo = s.albuminfo as { name?: string; id?: string | number } | undefined;
    const rawCover = String(s.cover || '');
    const coverUrl =
      rawCover && /^https?:\/\//i.test(rawCover)
        ? rawCover.replace('{size}', '400').replace(/^http:\/\//i, 'https://')
        : undefined;
    const rawDur = Number(s.timelen || s.duration || 0);
    const duration = rawDur > 1000 ? Math.round(rawDur / 1000) : rawDur > 0 ? rawDur : 210;
    out.push({
      id,
      platform: 'KG',
      platformId: String(s.audio_id || s.mixsongid || hash || ''),
      hash: hash || undefined,
      songmid: String(s.audio_id || hash || ''),
      title,
      artist: artist || '未知歌手',
      album: String(albumInfo?.name || s.album_name || s.remark || '酷狗歌单').trim(),
      albumId: albumInfo?.id ? String(albumInfo.id) : s.album_id ? String(s.album_id) : undefined,
      quality: sqHash || s.sqhash ? 'FLAC' : '320k',
      duration,
      coverUrl,
      colors: pickColorPalette(title + artist),
    });
  }
  return out;
}

async function importKgGcidPlaylist(
  gcid: string,
  meta?: { fallbackTitle?: string; fallbackCover?: string; fallbackUid?: string; html?: string }
): Promise<ImportedPlaylistResult> {
  const kgAcc = useSourceStore.getState().accounts.find((a) => a.id === 'kg');
  const parsed = parseKgWindowOutput(meta?.html || '');
  const resolvedUid = parsed.uid || meta?.fallbackUid;
  const resolvedTitle = parsed.title || meta?.fallbackTitle || `酷狗歌单 ${gcid}`;
  const resolvedCover = parsed.coverUrl || meta?.fallbackCover;

  // Build candidate real global_collection_id list:
  // 1. Real decoded global_collection_id from SSR if present
  // 2. Canonical collection_3_<uid>_<listid>_0 (e.g. collection_3_1034331837_2_0 for liked/def playlists)
  // 3. Raw gcid string as fallback
  const candidates: string[] = [];
  if (parsed.globalCollectionId) candidates.push(parsed.globalCollectionId);
  if (resolvedUid && parsed.listId) {
    candidates.push(`collection_3_${resolvedUid}_${parsed.listId}_0`);
  }
  if (!candidates.includes(gcid)) candidates.push(gcid);

  let tracks: UnifiedTrack[] = [];
  for (const cand of candidates) {
    const fetched = await fetchKgPlaylistTracks(cand, kgAcc?.cookie, kgAcc?.uid || resolvedUid);
    if (fetched.length > 0) {
      tracks = fetched;
      break;
    }
  }

  // Fallback to SSR songs embedded in window.$output if gateway didn't return full list
  if (!tracks.length && parsed.ssrSongs.length > 0) {
    tracks = mapKgSsrSongsToTracks(parsed.ssrSongs);
  }

  if (!tracks.length) {
    throw new Error('未能解析到该酷狗歌单歌曲（请确认歌单公开可见，或先登录酷狗账号后重试）');
  }
  return {
    title: resolvedTitle,
    sourceLabel: '酷狗导入',
    coverUrl: resolvedCover || tracks[0]?.coverUrl,
    tracks,
  };
}

async function importKgPlaylist(specialId: string): Promise<ImportedPlaylistResult> {
  let title = `酷狗歌单 ${specialId}`;
  let coverUrl: string | undefined;
  const tracks: UnifiedTrack[] = [];
  const seen = new Set<string>();

  try {
    const res = await unifiedHttp({
      url: `https://m.kugou.com/plist/list/${encodeURIComponent(specialId)}?json=true`,
      method: 'GET',
      headers: {
        'User-Agent': MOBILE_UA,
        Referer: 'https://m.kugou.com/',
      },
      timeout: 12000,
    });
    const data = res.data as {
      info?: { list?: { specialname?: string; imgurl?: string } };
      list?: { list?: { info?: Array<Record<string, unknown>> } };
    };
    if (data?.info?.list?.specialname) title = String(data.info.list.specialname).trim();
    if (data?.info?.list?.imgurl) {
      coverUrl = String(data.info.list.imgurl).replace('{size}', '400').replace(/^http:\/\//i, 'https://');
    }
    const items = data?.list?.list?.info || [];
    for (const s of items) {
      const hash = String(s.hash || '').trim();
      const filename = String(s.filename || '').trim();
      const parts = filename.split(/\s*-\s*/);
      const artist = parts.length >= 2 ? parts[0].trim() : String(s.singername || '未知歌手').trim();
      const name = parts.length >= 2 ? parts.slice(1).join(' - ').trim() : filename || String(s.songname || '');
      if (!name) continue;
      const id = hash ? `kg_${hash}` : `kg_imp_${name}_${artist}`.slice(0, 64);
      if (seen.has(id)) continue;
      seen.add(id);
      const img = s.album_sizable_cover || s.imgurl || s.trans_param;
      const cover =
        typeof img === 'string' && img.includes('http')
          ? img.replace('{size}', '400').replace(/^http:\/\//i, 'https://')
          : undefined;
      tracks.push({
        id,
        platform: 'KG',
        platformId: hash || undefined,
        hash: hash || undefined,
        title: name,
        artist: artist || '未知歌手',
        album: String(s.remark || '酷狗歌单').trim(),
        quality: '320k',
        duration: Number(s.duration || 210) || 210,
        coverUrl: cover,
        colors: pickColorPalette(name + artist),
      });
    }
  } catch {
    // ignore
  }

  if (!tracks.length) {
    throw new Error('未能解析到该酷狗歌单（酷狗部分加密口令歌单暂不支持，请使用公开歌单网页链接）');
  }

  return {
    title,
    sourceLabel: '酷狗导入',
    coverUrl: coverUrl || tracks[0]?.coverUrl,
    tracks,
  };
}

/* ============================================================================
   5. Migu Music (MG) Playlist Importer
   ============================================================================ */
async function importMgPlaylist(playlistId: string): Promise<ImportedPlaylistResult> {
  let title = `咪咕歌单 ${playlistId}`;
  let coverUrl: string | undefined;
  const tracks: UnifiedTrack[] = [];
  const seen = new Set<string>();

  try {
    const infoRes = await unifiedHttp({
      url: `https://m.music.migu.cn/migu/remoting/query_playlist_by_id_tag?onLine=1&queryChannel=0&createUserId=migu&contentCountMin=5&playListId=${encodeURIComponent(
        playlistId
      )}`,
      method: 'GET',
      headers: { Referer: 'https://m.music.migu.cn/', 'User-Agent': MOBILE_UA },
      timeout: 10000,
    });
    const infoItem = (infoRes.data as { rsp?: { playList?: Array<{ playListName?: string; image?: string }> } })?.rsp
      ?.playList?.[0];
    if (infoItem?.playListName) title = String(infoItem.playListName).trim();
    if (infoItem?.image) coverUrl = String(infoItem.image).replace(/^http:\/\//i, 'https://');

    const songRes = await unifiedHttp({
      url: `https://app.c.nf.migu.cn/MIGUM2.0/v1.0/user/queryMusicListSongs.do?musicListId=${encodeURIComponent(
        playlistId
      )}&pageNo=1&pageSize=200`,
      method: 'GET',
      headers: { Referer: 'https://m.music.migu.cn/', 'User-Agent': MOBILE_UA },
      timeout: 12000,
    });
    const list = (songRes.data as { list?: Array<Record<string, unknown>> })?.list || [];
    for (const s of list) {
      const copyrightId = String(s.copyrightId || '').trim();
      const songId = String(s.songId || copyrightId || '').trim();
      const name = String(s.songName || '').trim();
      const artist = String(s.singer || '未知歌手').trim();
      if (!name) continue;
      const id = `mg_${copyrightId || songId || name}`;
      if (seen.has(id)) continue;
      seen.add(id);
      const albumImgs = Array.isArray(s.albumImgs) ? (s.albumImgs as Array<{ img?: string }>) : [];
      const pic = albumImgs[0]?.img ? String(albumImgs[0].img).replace(/^http:\/\//i, 'https://') : undefined;
      tracks.push({
        id,
        platform: 'MG',
        platformId: songId || undefined,
        copyrightId: copyrightId || undefined,
        title: name,
        artist,
        album: String(s.album || '咪咕歌单').trim(),
        quality: '320k',
        duration: Number(s.length || 210) || 210,
        coverUrl: pic,
        colors: pickColorPalette(name + artist),
      });
    }
  } catch {
    // ignore
  }

  if (!tracks.length) {
    throw new Error('未能解析到该咪咕歌单歌曲（请确认歌单链接有效）');
  }

  return {
    title,
    sourceLabel: '咪咕导入',
    coverUrl: coverUrl || tracks[0]?.coverUrl,
    tracks,
  };
}

/**
 * Main entry: accepts any raw share text or playlist link from
 * Netease (WY), QQ Music (TX), Kugou (KG), Kuwo (KW), Bodian (波点), or Migu (MG).
 */
export async function importPlaylistFromShareLink(rawInput: string): Promise<ImportedPlaylistResult> {
  const url = extractFirstUrl(rawInput.trim());
  if (!url) {
    throw new Error('未识别到有效链接，请粘贴包含 http/https 的歌单分享文案或链接');
  }

  const { finalUrl, html } = await expandShareUrl(url);
  const combined = `${url}\n${finalUrl}`;
  const lower = combined.toLowerCase();

  // 1. Netease Cloud Music (WY)
  if (/163\.com|163cn\.tv/i.test(lower)) {
    const idMatch =
      finalUrl.match(/[?&]id=(\d+)/i) ||
      finalUrl.match(/\/playlist\/(\d+)/i) ||
      html.match(/playlist\?id=(\d+)/i);
    if (idMatch?.[1]) {
      return importWyPlaylist(idMatch[1]);
    }
  }

  // 2. QQ Music (TX)
  if (/qq\.com/i.test(lower)) {
    const idMatch =
      finalUrl.match(/[?&](?:id|disstid|tid)=(\d+)/i) ||
      finalUrl.match(/\/playlist\/(\d+)/i) ||
      finalUrl.match(/\/details\.html[^#]*id=(\d+)/i) ||
      html.match(/["']?(?:disstid|tid)["']?\s*[:=]\s*["']?(\d{6,})["']?/i);
    if (idMatch?.[1]) {
      return importTxPlaylist(idMatch[1]);
    }
  }

  // 3. Bodian Music & Kuwo Music (波点 / KW)
  if (/bodian|kuwo\.cn/i.test(lower)) {
    const isBodian = /bodian/i.test(lower) || /波点/.test(rawInput);
    const idMatch =
      finalUrl.match(/[?&](?:playlistId|playListId|pid|id)=(\d{5,})/i) ||
      url.match(/[?&](?:playlistId|playListId|pid|id)=(\d{5,})/i) ||
      finalUrl.match(/\/(?:playlist_detail|playlist|gedan)\/(\d{5,})/i) ||
      html.match(/["']?(?:playlistId|playListId|pid)["']?\s*[:=]\s*["']?(\d{5,})["']?/i);
    const srcMatch =
      finalUrl.match(/[?&]source=(\d)/i) || url.match(/[?&]source=(\d)/i);
    const bodianSource = srcMatch?.[1] ? Number(srcMatch[1]) : undefined;
    if (idMatch?.[1]) {
      return importKuwoOrBodianPlaylist(idMatch[1], isBodian, bodianSource);
    }
  }

  // 4. Kugou Music (KG) — supports modern gcid_* / src_cid share links AND legacy specialid links
  if (/kugou\.com/i.test(lower)) {
    const gcidMatch =
      finalUrl.match(/(gcid_[a-z0-9]+)/i) ||
      url.match(/(gcid_[a-z0-9]+)/i) ||
      html.match(/(gcid_[a-z0-9]+)/i);
    const srcCidMatch =
      finalUrl.match(/[?&]src_cid=([a-z0-9]+)/i) ||
      url.match(/[?&]src_cid=([a-z0-9]+)/i);
    const resolvedGcid = gcidMatch?.[1]
      ? gcidMatch[1]
      : srcCidMatch?.[1]
      ? srcCidMatch[1].startsWith('gcid_')
        ? srcCidMatch[1]
        : `gcid_${srcCidMatch[1]}`
      : '';
    if (resolvedGcid) {
      const titleFromText = rawInput.match(/《([^》]+)》/)?.[1]?.trim();
      const rawCoverMatch =
        finalUrl.match(/[?&]cover=([^&#]+)/i) || url.match(/[?&]cover=([^&#]+)/i);
      let fallbackCover: string | undefined;
      if (rawCoverMatch?.[1]) {
        try {
          fallbackCover = decodeURIComponent(rawCoverMatch[1])
            .replace('{size}', '400')
            .replace(/^http:\/\//i, 'https://');
        } catch {
          fallbackCover = rawCoverMatch[1].replace(/^http:\/\//i, 'https://');
        }
      }
      const uidMatch = finalUrl.match(/[?&]uid=(\d+)/i) || url.match(/[?&]uid=(\d+)/i);
      return importKgGcidPlaylist(resolvedGcid, {
        fallbackTitle: titleFromText,
        fallbackCover,
        fallbackUid: uidMatch?.[1],
        html,
      });
    }

    const idMatch =
      finalUrl.match(/\/plist\/list\/(\d+)/i) ||
      finalUrl.match(/[?&](?:specialid|id)=(\d+)/i) ||
      html.match(/specialid["']?\s*[:=]\s*["']?(\d{5,})["']?/i);
    if (idMatch?.[1]) {
      return importKgPlaylist(idMatch[1]);
    }
  }

  // 5. Migu Music (MG)
  if (/migu\.cn/i.test(lower)) {
    const idMatch =
      finalUrl.match(/\/playlist\/(\d+)/i) ||
      finalUrl.match(/[?&](?:id|playListId|musicListId)=(\d+)/i) ||
      html.match(/playListId["']?\s*[:=]\s*["']?(\d{5,})["']?/i);
    if (idMatch?.[1]) {
      return importMgPlaylist(idMatch[1]);
    }
  }

  throw new Error('暂未识别到歌单 ID，请确认粘贴的是网易云 / QQ / 酷狗 / 酷我 / 波点 / 咪咕的歌单分享链接');
}
