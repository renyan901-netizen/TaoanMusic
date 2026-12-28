import type { LyricLine, SearchArtist, TrackComment, UnifiedTrack } from '../../types/music';
import { useSourceStore } from '../../store/useSourceStore';
import { useLibraryStore } from '../../store/useLibraryStore';
import { getNativeCookiesForUrl } from '../httpClient';
import { pickColorPalette } from '../presets';
import {
  fetchWyArtistSongsPage,
  fetchWyComments,
  fetchWyDailyRecommend,
  fetchWyHeartbeat,
  fetchWyHotChart,
  fetchWyLikedIds,
  fetchWyLyrics,
  fetchWyPlaylistTracks,
  fetchWySongDetails,
  fetchWySubAlbums,
  fetchWySubArtists,
  fetchWyUserPlaylists,
  refreshWySessionCookie,
  searchWy,
  searchWyArtists,
  verifyWyCookie,
} from './wyProvider';
import {
  fetchTxArtistSongsPage,
  fetchTxHotChart,
  fetchTxLyrics,
  fetchTxPlaylistTracks,
  fetchTxUserPlaylists,
  searchTx,
  searchTxArtists,
} from './txProvider';
import {
  fetchKgArtistSongsPage,
  fetchKgHotChart,
  fetchKgLyrics,
  fetchKgPlaylistTracks,
  fetchKgUserPlaylists,
  searchKg,
  searchKgArtists,
} from './kgProvider';
import { fetchBdPlaylistTracks, fetchBdUserPlaylists } from './bdProvider';
import { fetchKwLyrics, searchKw } from './kwProvider';
import { fetchMgLyrics, searchMg } from './mgProvider';
import { hasBiliLinkOrBvid, searchBili } from './biliProvider';
import { cleanTitleForLyricSearch, getCustomLyricBinding } from '../customLyrics';

function safeWithTimeout<T>(promise: Promise<T>, fallback: T, ms = 4800): Promise<T> {
  return new Promise<T>((resolve) => {
    const timer = setTimeout(() => resolve(fallback), ms);
    promise.then(
      (val) => {
        clearTimeout(timer);
        resolve(val);
      },
      () => {
        clearTimeout(timer);
        resolve(fallback);
      }
    );
  });
}

export async function aggregateSearch(
  keyword: string,
  platformFilter: string = 'ALL',
  page: number = 1
): Promise<UnifiedTrack[]> {
  const q = keyword.trim();
  const lib = useLibraryStore.getState();
  const src = useSourceStore.getState();
  const wyCookie = src.accounts.find((a) => a.id === 'wy')?.cookie;
  const txCookie = src.accounts.find((a) => a.id === 'tx')?.cookie;

  const localFilter = (list: UnifiedTrack[]) =>
    list.filter(
      (t) =>
        !q ||
        t.title.toLowerCase().includes(q.toLowerCase()) ||
        t.artist.toLowerCase().includes(q.toLowerCase()) ||
        t.album.toLowerCase().includes(q.toLowerCase())
    );

  if (platformFilter === '本地') return page === 1 ? localFilter(lib.localTracks) : [];
  if (platformFilter === 'Navidrome') return page === 1 ? localFilter(lib.navidromeTracks) : [];
  if (platformFilter === 'BL') return q ? searchBili(q, 20, page) : [];

  // Smart convenience: if user pastes a b23.tv link or BV ID directly into search even on ALL tab, resolve it immediately!
  if (platformFilter === 'ALL' && page === 1 && hasBiliLinkOrBvid(q)) {
    const biliHit = await searchBili(q, 10, 1);
    if (biliHit.length) return biliHit;
  }

  if (!q) {
    if (page > 1) return [];
    const all = lib.getAllKnownTracks();
    return platformFilter === 'ALL' ? all : all.filter((t) => t.platform === platformFilter);
  }

  const pageSize = platformFilter === 'ALL' ? 30 : 50;
  const tasks: Promise<UnifiedTrack[]>[] = [];
  if (platformFilter === 'ALL' || platformFilter === 'WY') {
    tasks.push(safeWithTimeout(searchWy(q, pageSize, wyCookie, page), [], 4800));
  }
  if (platformFilter === 'ALL' || platformFilter === 'TX') {
    tasks.push(safeWithTimeout(searchTx(q, pageSize, txCookie, page), [], 4800));
  }
  if (platformFilter === 'ALL' || platformFilter === 'KG') {
    tasks.push(safeWithTimeout(searchKg(q, pageSize, page), [], 4800));
  }
  if (platformFilter === 'ALL' || platformFilter === 'KW') {
    tasks.push(safeWithTimeout(searchKw(q, pageSize, page), [], 4800));
  }
  if (platformFilter === 'ALL' || platformFilter === 'MG') {
    tasks.push(safeWithTimeout(searchMg(q, pageSize, page), [], 4800));
  }

  const remoteGroups = await Promise.all(tasks);
  // Interleave results across platforms when ALL is selected so users see all sources naturally
  const remote: UnifiedTrack[] = [];
  if (remoteGroups.length > 1) {
    const maxLen = Math.max(...remoteGroups.map((g) => g.length));
    for (let i = 0; i < maxLen; i++) {
      for (const g of remoteGroups) {
        if (g[i]) remote.push(g[i]);
      }
    }
  } else {
    remote.push(...remoteGroups.flat());
  }

  const localMatches =
    page === 1 && platformFilter === 'ALL'
      ? [...localFilter(lib.localTracks), ...localFilter(lib.navidromeTracks)]
      : [];

  const combined = [...localMatches, ...remote];
  if (page === 1 && combined.length === 0) {
    const known = localFilter(lib.getAllKnownTracks());
    // Strict platform isolation: never leak other platforms' cached tracks into a single-platform tab
    return platformFilter === 'ALL' ? known : known.filter((t) => t.platform === platformFilter);
  }
  return combined;
}

function synthesizeArtistsFromTracks(tracks: UnifiedTrack[], platformFilter: string): SearchArtist[] {
  const out: SearchArtist[] = [];
  const seen = new Set<string>();
  for (const t of tracks) {
    if (platformFilter !== 'ALL' && t.platform !== platformFilter) continue;
    const primaryName = t.artist.split(/\s*[/、,]\s*/)[0]?.trim();
    if (!primaryName || primaryName === '未知歌手') continue;
    const dedupKey = `${t.platform}::${primaryName.toLowerCase()}`;
    if (seen.has(dedupKey)) continue;
    seen.add(dedupKey);
    const rawAid = t.artistId?.replace(/^(?:wy|tx|kg)_ar_/, '');
    const palette = pickColorPalette(primaryName);
    out.push({
      id: t.artistId || `${t.platform.toLowerCase()}_ar_name_${encodeURIComponent(primaryName)}`,
      platform: t.platform,
      platformArtistId: rawAid,
      name: primaryName,
      avatarUrl: t.coverUrl,
      colors: [palette[0], palette[1]],
    });
    if (out.length >= 12) break;
  }
  return out;
}

/**
 * Platform-isolated artist search with interleaved aggregation in ALL mode.
 */
export async function aggregateArtistSearch(
  keyword: string,
  platformFilter: string = 'ALL',
  fallbackTracks: UnifiedTrack[] = []
): Promise<SearchArtist[]> {
  const q = keyword.trim();
  if (!q) return [];

  const lib = useLibraryStore.getState();
  if (platformFilter === '本地' || platformFilter === 'Navidrome') {
    const source = platformFilter === '本地' ? lib.localTracks : lib.navidromeTracks;
    const matched = source.filter(
      (t) =>
        t.artist.toLowerCase().includes(q.toLowerCase()) ||
        t.title.toLowerCase().includes(q.toLowerCase())
    );
    return synthesizeArtistsFromTracks(matched, platformFilter);
  }
  if (platformFilter === 'BL' || platformFilter === 'KW' || platformFilter === 'MG') {
    return synthesizeArtistsFromTracks(fallbackTracks, platformFilter);
  }

  const src = useSourceStore.getState();
  const wyCookie = src.accounts.find((a) => a.id === 'wy')?.cookie;
  const txCookie = src.accounts.find((a) => a.id === 'tx')?.cookie;

  const tasks: Promise<SearchArtist[]>[] = [];
  if (platformFilter === 'ALL' || platformFilter === 'WY') tasks.push(searchWyArtists(q, 8, wyCookie));
  if (platformFilter === 'ALL' || platformFilter === 'TX') tasks.push(searchTxArtists(q, 8, txCookie));
  if (platformFilter === 'ALL' || platformFilter === 'KG') tasks.push(searchKgArtists(q, 8));

  const groups = await Promise.all(tasks);
  const merged: SearchArtist[] = [];
  const seen = new Set<string>();
  const pushUnique = (a: SearchArtist) => {
    if (platformFilter !== 'ALL' && a.platform !== platformFilter) return;
    const key = `${a.platform}::${a.name.trim().toLowerCase()}`;
    if (seen.has(key)) return;
    seen.add(key);
    merged.push(a);
  };

  if (groups.length > 1) {
    const maxLen = Math.max(...groups.map((g) => g.length));
    for (let i = 0; i < maxLen; i++) {
      for (const g of groups) {
        if (g[i]) pushUnique(g[i]);
      }
    }
  } else {
    for (const a of groups.flat()) pushUnique(a);
  }

  // Fallback synthesis from already-returned tracks (strictly matching platformFilter)
  if (merged.length === 0 && fallbackTracks.length > 0) {
    for (const a of synthesizeArtistsFromTracks(fallbackTracks, platformFilter)) {
      pushUnique(a);
    }
  }

  return merged.slice(0, 15);
}

export interface ArtistSonglistPage {
  tracks: UnifiedTrack[];
  hasMore: boolean;
  total?: number;
  failed?: boolean;
}

const artistSonglistPageCache = new Map<string, ArtistSonglistPage>();

/**
 * Unlimited paginated artist songlist fetcher (100 songs/page, no 50-song cap).
 */
export async function fetchArtistSonglistPage(
  artist: SearchArtist,
  page = 1
): Promise<ArtistSonglistPage> {
  const cacheKey = `${artist.platform}::${artist.platformArtistId || artist.name}::p${page}`;
  const cached = artistSonglistPageCache.get(cacheKey);
  if (cached?.tracks.length) return cached;

  const lib = useLibraryStore.getState();
  const src = useSourceStore.getState();
  let res: ArtistSonglistPage = { tracks: [], hasMore: false };

  if (artist.platform === '本地' || artist.platform === 'Navidrome') {
    if (page === 1) {
      const pool = artist.platform === '本地' ? lib.localTracks : lib.navidromeTracks;
      const list = pool.filter((t) => t.artist.toLowerCase().includes(artist.name.toLowerCase()));
      res = { tracks: list, hasMore: false, total: list.length };
    }
  } else if (artist.platform === 'WY') {
    const wyCookie = src.accounts.find((a) => a.id === 'wy')?.cookie;
    if (artist.platformArtistId) {
      res = await fetchWyArtistSongsPage(artist.platformArtistId, page, 100, wyCookie);
    }
    if (!res.tracks.length && page === 1) {
      const searched = await searchWy(artist.name, 50, wyCookie, page);
      const exact = searched.filter((t) => t.artist.toLowerCase().includes(artist.name.toLowerCase()));
      const list = exact.length ? exact : searched;
      res = { tracks: list, hasMore: searched.length >= 30 };
    }
  } else if (artist.platform === 'TX') {
    const txCookie = src.accounts.find((a) => a.id === 'tx')?.cookie;
    res = await fetchTxArtistSongsPage(artist.platformArtistId || '', artist.name, page, 100, txCookie);
  } else if (artist.platform === 'KG') {
    res = await fetchKgArtistSongsPage(artist.platformArtistId || '', artist.name, page, 100);
  } else if (artist.platform === 'KW') {
    const list = await searchKw(artist.name, 40, page);
    res = { tracks: list, hasMore: list.length >= 25 };
  } else if (artist.platform === 'MG') {
    const list = await searchMg(artist.name, 40, page);
    res = { tracks: list, hasMore: list.length >= 25 };
  } else if (artist.platform === 'BL') {
    const list = await searchBili(artist.name, 20, page);
    res = { tracks: list, hasMore: list.length >= 15 };
  }

  if (res.tracks.length) {
    artistSonglistPageCache.set(cacheKey, res);
  }
  return res;
}

/**
 * Loads real discovery tracks:
 * - Logged in to WY -> real Daily Recommend Songs (+ saves to 15-issue archive)
 * - Not logged in -> real Netease Hot Chart -> fallback Soaring Chart -> QQ Hot Chart -> Kugou TOP500
 */
export async function loadDiscoveryTracks(): Promise<{ tracks: UnifiedTrack[]; isDailyRec: boolean }> {
  const src = useSourceStore.getState();
  const activePlat = src.activePlatform || 'wy';
  const wyAcc = src.accounts.find((a) => a.id === 'wy');

  if (activePlat === 'tx') {
    const txHot = await fetchTxHotChart(26);
    if (txHot.length) return { tracks: txHot, isDailyRec: false };
  }
  if (activePlat === 'kg') {
    const kgHot = await fetchKgHotChart(8888);
    if (kgHot.length) return { tracks: kgHot, isDailyRec: false };
  }

  if (wyAcc?.loggedIn && wyAcc.cookie) {
    const daily = await fetchWyDailyRecommend(wyAcc.cookie);
    if (daily.length) {
      useLibraryStore.getState().saveDailyArchiveSnapshot(daily);
      return { tracks: daily, isDailyRec: true };
    }
  }

  const wyHot = await fetchWyHotChart('3778678', wyAcc?.cookie);
  if (wyHot.length) return { tracks: wyHot, isDailyRec: false };

  const wySoar = await fetchWyHotChart('19723756', wyAcc?.cookie);
  if (wySoar.length) return { tracks: wySoar, isDailyRec: false };

  const txHot = await fetchTxHotChart(26);
  if (txHot.length) return { tracks: txHot, isDailyRec: false };

  const kgHot = await fetchKgHotChart(8888);
  if (kgHot.length) return { tracks: kgHot, isDailyRec: false };

  return { tracks: [], isDailyRec: false };
}

/**
 * Syncs logged-in Netease user's real playlists (isolated under platformPlaylists.wy), liked IDs, and daily rec
 */
export async function syncWyAccountData(): Promise<void> {
  const wyAcc = useSourceStore.getState().accounts.find((a) => a.id === 'wy');
  if (!wyAcc?.loggedIn || !wyAcc.cookie || !wyAcc.uid) return;

  const [daily, userPl, subArtists, subAlbums] = await Promise.all([
    fetchWyDailyRecommend(wyAcc.cookie),
    fetchWyUserPlaylists(wyAcc.uid, wyAcc.cookie),
    fetchWySubArtists(wyAcc.cookie),
    fetchWySubAlbums(wyAcc.cookie),
  ]);

  const lib = useLibraryStore.getState();
  if (daily.length) {
    lib.setHomeTracks(daily);
    lib.saveDailyArchiveSnapshot(daily);
  }
  if (userPl.playlists.length) {
    lib.setPlatformPlaylists('wy', userPl.playlists);
  }
  if (subArtists.length) {
    lib.setPlatformArtists('wy', subArtists);
  }
  if (subAlbums.length) {
    lib.setPlatformAlbums('wy', subAlbums);
  }
}

export async function syncTxAccountData(): Promise<number> {
  const txAcc = useSourceStore.getState().accounts.find((a) => a.id === 'tx');
  if (!txAcc?.loggedIn || (!txAcc.cookie && !txAcc.uid)) return 0;
  const playlists = await fetchTxUserPlaylists(txAcc.cookie, txAcc.uid);
  const lib = useLibraryStore.getState();
  if (playlists.length) {
    lib.setPlatformPlaylists('tx', playlists);
  }
  return playlists.length;
}

export async function syncBdAccountData(): Promise<number> {
  const bdAcc = useSourceStore.getState().accounts.find((a) => a.id === 'bd');
  if (!bdAcc?.loggedIn || !bdAcc.cookie) return 0;
  const playlists = await fetchBdUserPlaylists(bdAcc.cookie);
  const lib = useLibraryStore.getState();
  if (playlists.length) {
    lib.setPlatformPlaylists('bd', playlists);
  }
  return playlists.length;
}

export async function syncKgAccountData(): Promise<number> {
  const kgAcc = useSourceStore.getState().accounts.find((a) => a.id === 'kg');
  if (!kgAcc?.loggedIn || !kgAcc.cookie) return 0;
  const playlists = await fetchKgUserPlaylists(kgAcc.cookie, kgAcc.uid);
  const lib = useLibraryStore.getState();
  if (playlists.length) {
    lib.setPlatformPlaylists('kg', playlists);
  }
  return playlists.length;
}

export async function fetchPlaylistDetailTracks(playlistId: string): Promise<UnifiedTrack[]> {
  const lib = useLibraryStore.getState();
  if (lib.playlistTracksMap[playlistId]?.length) {
    return lib.playlistTracksMap[playlistId];
  }
  let tracks: UnifiedTrack[] = [];
  if (playlistId.startsWith('wy_pl_')) {
    const wyId = playlistId.replace(/^wy_pl_/, '');
    const wyCookie = useSourceStore.getState().accounts.find((a) => a.id === 'wy')?.cookie;
    tracks = await fetchWyPlaylistTracks(wyId, wyCookie);
  } else if (playlistId.startsWith('tx_pl_')) {
    const txId = playlistId.replace(/^tx_pl_/, '');
    const txCookie = useSourceStore.getState().accounts.find((a) => a.id === 'tx')?.cookie;
    tracks = await fetchTxPlaylistTracks(txId, txCookie);
  } else if (playlistId.startsWith('kg_pl_')) {
    const kgGid = playlistId.replace(/^kg_pl_/, '');
    const kgAcc = useSourceStore.getState().accounts.find((a) => a.id === 'kg');
    tracks = await fetchKgPlaylistTracks(kgGid, kgAcc?.cookie, kgAcc?.uid);
  } else if (playlistId.startsWith('bd_pl_')) {
    const bdKey = playlistId.replace(/^bd_pl_/, '');
    const bdCookie = useSourceStore.getState().accounts.find((a) => a.id === 'bd')?.cookie;
    tracks = await fetchBdPlaylistTracks(bdKey, bdCookie);
  } else if (playlistId.startsWith('wy_chart_')) {
    const boardId = playlistId.replace(/^wy_chart_/, '');
    tracks = await fetchWyHotChart(boardId);
  } else if (playlistId.startsWith('tx_chart_')) {
    const topId = Number(playlistId.replace(/^tx_chart_/, '')) || 26;
    tracks = await fetchTxHotChart(topId);
  } else if (playlistId.startsWith('kg_chart_')) {
    const rankId = Number(playlistId.replace(/^kg_chart_/, '')) || 8888;
    tracks = await fetchKgHotChart(rankId);
  }
  if (tracks.length) {
    lib.setPlaylistTracksCache(playlistId, tracks);
  }
  return tracks;
}

export type LikedPlatformTab = 'ALL' | 'WY' | 'TX' | 'KG' | 'BD' | 'LOCAL';

export async function fetchLikedDetailTracks(platformTab: LikedPlatformTab = 'ALL'): Promise<UnifiedTrack[]> {
  const lib = useLibraryStore.getState();
  const accounts = useSourceStore.getState().accounts;
  const collected: UnifiedTrack[] = [];
  const seenIds = new Set<string>();
  const seenTitleArtist = new Set<string>();

  const normDedupKey = (t: UnifiedTrack) => {
    const title = (t.title || '').trim().toLowerCase().replace(/\s+/g, ' ');
    const artist = (t.artist || '').split(/[/,&、]/)[0].trim().toLowerCase();
    return title && artist ? `${title}::${artist}` : '';
  };

  const pushUnique = (list: UnifiedTrack[], dedupByName = false) => {
    for (const t of list) {
      if (!t?.id || seenIds.has(t.id)) continue;
      if (dedupByName) {
        const key = normDedupKey(t);
        if (key && seenTitleArtist.has(key)) continue;
        if (key) seenTitleArtist.add(key);
      } else {
        const key = normDedupKey(t);
        if (key) seenTitleArtist.add(key);
      }
      seenIds.add(t.id);
      collected.push(t);
    }
  };

  const isAll = platformTab === 'ALL';

  // 1. Netease Cloud Music (WY) Liked Music — strictly from logged-in WY account's liked playlist
  if (isAll || platformTab === 'WY') {
    const wyAcc = accounts.find((a) => a.id === 'wy');
    if (wyAcc?.loggedIn) {
      let wyPlaylists = lib.platformPlaylists?.wy || [];
      let wyPl = wyPlaylists.find((p) => /喜欢的音乐|我喜欢/i.test(p.title)) || wyPlaylists[0];
      if (!wyPl && wyAcc.uid && wyAcc.cookie) {
        await syncWyAccountData();
        wyPlaylists = useLibraryStore.getState().platformPlaylists?.wy || [];
        wyPl = wyPlaylists.find((p) => /喜欢的音乐|我喜欢/i.test(p.title)) || wyPlaylists[0];
      }
      if (wyPl) {
        const wyPlTracks = await fetchPlaylistDetailTracks(wyPl.id);
        pushUnique(wyPlTracks, isAll);
      } else if (wyAcc.uid && wyAcc.cookie) {
        const wyIds = await fetchWyLikedIds(wyAcc.uid, wyAcc.cookie);
        if (wyIds.length) {
          const hydrated = await fetchWySongDetails(
            wyIds.map((id) => id.replace(/^wy_/, '')),
            wyAcc.cookie
          );
          pushUnique(hydrated, isAll);
        }
      }
    }
  }

  // 2. QQ Music (TX) Liked Music — strictly from logged-in TX account's liked playlist
  if (isAll || platformTab === 'TX') {
    const txAcc = accounts.find((a) => a.id === 'tx');
    if (txAcc?.loggedIn) {
      let txPlaylists = lib.platformPlaylists?.tx || [];
      let txLikedPl = txPlaylists.find(
        (p) => p.tags.includes('红心') || /我喜欢|最爱听|喜欢的音乐|红心/i.test(p.title)
      );
      if (!txLikedPl) {
        await syncTxAccountData();
        txPlaylists = useLibraryStore.getState().platformPlaylists?.tx || [];
        txLikedPl = txPlaylists.find(
          (p) => p.tags.includes('红心') || /我喜欢|最爱听|喜欢的音乐|红心/i.test(p.title)
        );
      }
      if (txLikedPl) {
        const txTracks = await fetchPlaylistDetailTracks(txLikedPl.id);
        pushUnique(txTracks, isAll);
      }
    }
  }

  // 3. Kugou Music (KG) Liked Music — strictly from logged-in KG account's liked playlist
  if (isAll || platformTab === 'KG') {
    const kgAcc = accounts.find((a) => a.id === 'kg');
    if (kgAcc?.loggedIn) {
      let kgPlaylists = lib.platformPlaylists?.kg || [];
      let kgLikedPl =
        kgPlaylists.find((p) => p.tags.includes('红心') || /我喜欢|默认收藏|红心/i.test(p.title)) || kgPlaylists[0];
      if (!kgLikedPl) {
        await syncKgAccountData();
        kgPlaylists = useLibraryStore.getState().platformPlaylists?.kg || [];
        kgLikedPl =
          kgPlaylists.find((p) => p.tags.includes('红心') || /我喜欢|默认收藏|红心/i.test(p.title)) || kgPlaylists[0];
      }
      if (kgLikedPl) {
        const kgTracks = await fetchPlaylistDetailTracks(kgLikedPl.id);
        pushUnique(kgTracks, isAll);
      }
    }
  }

  // 3b. Bodian Music (BD) Liked Music — strictly from logged-in BD account's liked playlist
  if (isAll || platformTab === 'BD') {
    const bdAcc = accounts.find((a) => a.id === 'bd');
    if (bdAcc?.loggedIn) {
      let bdPlaylists = lib.platformPlaylists?.bd || [];
      let bdLikedPl = bdPlaylists.find((p) => p.tags.includes('红心') || /我喜欢|喜欢的音乐|红心/i.test(p.title));
      if (!bdLikedPl) {
        await syncBdAccountData();
        bdPlaylists = useLibraryStore.getState().platformPlaylists?.bd || [];
        bdLikedPl = bdPlaylists.find((p) => p.tags.includes('红心') || /我喜欢|喜欢的音乐|红心/i.test(p.title));
      }
      if (bdLikedPl) {
        const bdTracks = await fetchPlaylistDetailTracks(bdLikedPl.id);
        pushUnique(bdTracks, isAll);
      }
    }
  }

  // 4. Local Red-Heart Tracks (ONLY tracks explicitly hearted inside TaoanMusic)
  if (isAll || platformTab === 'LOCAL') {
    const localLiked = lib.likedTrackIds
      .filter((id) => !id.startsWith('demo_'))
      .map((id) => lib.findTrackById(id))
      .filter((x): x is UnifiedTrack => Boolean(x));
    pushUnique(localLiked, isAll);
  }

  return collected;
}

/**
 * Loads real Netease Heartbeat Mode (心动模式) tracks if logged in
 */
export async function loadHeartbeatTracks(seedTrack?: UnifiedTrack): Promise<UnifiedTrack[]> {
  const wyAcc = useSourceStore.getState().accounts.find((a) => a.id === 'wy');
  if (wyAcc?.loggedIn && wyAcc.cookie && wyAcc.uid) {
    const { likedPlaylistId } = await fetchWyUserPlaylists(wyAcc.uid, wyAcc.cookie);
    const songId = seedTrack?.platform === 'WY' && seedTrack.platformId ? seedTrack.platformId : '33894312';
    if (likedPlaylistId) {
      const list = await fetchWyHeartbeat(likedPlaylistId, songId, wyAcc.cookie);
      if (list.length) return list;
    }
  }
  return [];
}

/**
 * Multi-source lyric loader with Folia cross-platform KRC word-by-word fallback
 */
export async function loadLyricsForTrack(track: UnifiedTrack, skipCustomBinding = false): Promise<LyricLine[]> {
  if (!skipCustomBinding) {
    const custom = await getCustomLyricBinding(track.id);
    if (custom && custom.lyrics !== undefined) {
      return custom.lyrics;
    }
  }
  if (track.lyrics && track.lyrics.length > 0 && !skipCustomBinding) return track.lyrics;
  const accounts = useSourceStore.getState().accounts;

  if (track.platform === 'WY' && track.platformId) {
    const cookie = accounts.find((a) => a.id === 'wy')?.cookie;
    const wyLyrics = await fetchWyLyrics(track.platformId, cookie);
    if (wyLyrics.length) return wyLyrics;
  } else if (track.platform === 'TX' && track.songmid) {
    const cookie = accounts.find((a) => a.id === 'tx')?.cookie;
    const txLyrics = await fetchTxLyrics(track.songmid, cookie);
    if (txLyrics.length) return txLyrics;
  } else if (track.platform === 'KG') {
    const kgLyrics = await fetchKgLyrics(track.title, track.artist, track.hash, track.duration);
    if (kgLyrics.length) return kgLyrics;
  } else if (track.platform === 'KW' && (track.platformId || track.songmid)) {
    const kwLyrics = await fetchKwLyrics(track.songmid || track.platformId || '');
    if (kwLyrics.length) return kwLyrics;
  } else if (track.platform === 'MG' && track.lrcUrl) {
    const mgLyrics = await fetchMgLyrics(track.lrcUrl);
    if (mgLyrics.length) return mgLyrics;
  }

  // Cross-platform anonymous KRC/LRC lyric fallback (clean Bilibili noisy titles first!)
  const fallbackTitle =
    track.platform === 'BL' ? cleanTitleForLyricSearch(track.title) : track.title;
  const fallbackArtist = track.platform === 'BL' ? '' : track.artist;
  const fallbackKrc = await fetchKgLyrics(fallbackTitle, fallbackArtist, undefined, track.duration);
  if (fallbackKrc.length) return fallbackKrc;

  // Secondary plain-UTF8 LRC fallback via Netease (guaranteed to work on WebView 66 without zlib/DecompressionStream)
  if (fallbackTitle.trim()) {
    try {
      const wyCookie = accounts.find((a) => a.id === 'wy')?.cookie;
      const wyHits = await safeWithTimeout(
        searchWy(fallbackArtist ? `${fallbackTitle} ${fallbackArtist}` : fallbackTitle, 3, wyCookie, 1),
        [],
        4500
      );
      for (const hit of wyHits.slice(0, 2)) {
        if (!hit.platformId) continue;
        const wyLrc = await fetchWyLyrics(hit.platformId, wyCookie);
        if (wyLrc.length) return wyLrc;
      }
    } catch {
      // ignore fallback error
    }
  }

  return [];
}

export async function loadCommentsForTrack(track: UnifiedTrack): Promise<TrackComment[]> {
  if (track.platform === 'WY' && track.platformId) {
    const cookie = useSourceStore.getState().accounts.find((a) => a.id === 'wy')?.cookie;
    const res = await fetchWyComments(track.platformId, cookie);
    if (res.length) return res;
  }
  return [];
}

const SESSION_KEEPALIVE_KEY = 'tamusic_last_session_keepalive_at';

function mergeCookieStrings(base: string, fresh: string, allowedKeys?: string[]): string {
  const map = new Map<string, string>();
  const addPart = (raw: string, filterKeys?: Set<string>) => {
    for (const part of raw.split(';')) {
      const idx = part.indexOf('=');
      if (idx <= 0) continue;
      const k = part.slice(0, idx).trim();
      const v = part.slice(idx + 1).trim();
      if (!k || !v) continue;
      if (filterKeys && !filterKeys.has(k)) continue;
      map.set(k, v);
    }
  };
  addPart(base);
  addPart(fresh, allowedKeys ? new Set(allowedKeys) : undefined);
  return Array.from(map.entries())
    .map(([k, v]) => `${k}=${v}`)
    .join('; ');
}

/**
 * Long-term silent session keep-alive for WY / TX / KG.
 * Runs at most once every 6 hours, renews/merges fresh cookies into both IDB & Native SharedPreferences,
 * and NEVER auto-logs out on transient network errors.
 */
export async function keepAlivePlatformSessions(force = false): Promise<void> {
  try {
    const now = Date.now();
    const last = Number(
      (typeof localStorage !== 'undefined' ? localStorage.getItem(SESSION_KEEPALIVE_KEY) : '0') || '0'
    );
    if (!force && last > 0 && now - last < 6 * 3600 * 1000) return;
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(SESSION_KEEPALIVE_KEY, String(now));
    }

    const src = useSourceStore.getState();

    // 1. Netease Cloud Music (WY): /weapi/login/token/refresh + profile check
    const wyAcc = src.accounts.find((a) => a.id === 'wy');
    if (wyAcc?.loggedIn && wyAcc.cookie) {
      const renewed = await refreshWySessionCookie(wyAcc.cookie);
      const effectiveCookie = renewed || wyAcc.cookie;
      const info = await verifyWyCookie(effectiveCookie);
      if (renewed || info.ok) {
        src.updatePlatformCookie(
          'wy',
          effectiveCookie,
          info.ok ? { nickname: info.nickname, vip: info.vip, uid: info.uid } : undefined
        );
      }
    }

    // 2. QQ Music (TX): harvest any renewed native cookies & keep session warm
    const txAcc = src.accounts.find((a) => a.id === 'tx');
    if (txAcc?.loggedIn) {
      const nativeTx = await getNativeCookiesForUrl('https://y.qq.com');
      if (nativeTx) {
        const merged = mergeCookieStrings(txAcc.cookie || '', nativeTx, [
          'uin',
          'o_cookie',
          'p_uin',
          'skey',
          'p_skey',
          'qm_keyst',
          'qqmusic_key',
          'psrf_qqaccess_token',
          'psrf_qqrefresh_token',
          'psrf_qqopenid',
          'euin',
        ]);
        if (merged && merged !== txAcc.cookie) {
          src.updatePlatformCookie('tx', merged);
        }
      }
    }

    // 3. Kugou Music (KG): harvest any renewed native cookies & preserve token/userid
    const kgAcc = src.accounts.find((a) => a.id === 'kg');
    if (kgAcc?.loggedIn) {
      const nativeKg = await getNativeCookiesForUrl('https://www.kugou.com');
      if (nativeKg) {
        const merged = mergeCookieStrings(kgAcc.cookie || '', nativeKg, [
          't',
          'token',
          'userid',
          'KugooID',
          'kg_mid',
          'kg_dfid',
        ]);
        if (merged && merged !== kgAcc.cookie) {
          src.updatePlatformCookie('kg', merged);
        }
      }
    }
  } catch {
    // Silent best-effort keep-alive: never disrupt playback or clear login state
  }
}
