import { create } from 'zustand';
import { get as idbGet, set as idbSet } from 'idb-keyval';
import type {
  CollectedAlbum,
  DownloadTask,
  FavoriteArtist,
  MixedPlaylist,
  PlayHistoryItem,
  TrackComment,
  UnifiedTrack,
} from '../types/music';
import {
  DEFAULT_ALBUMS,
  DEFAULT_ARTISTS,
  DEFAULT_COMMENTS,
  DEFAULT_MIXED_PLAYLISTS,
  DEFAULT_TRACKS,
  pickColorPalette,
} from '../core/presets';
import { useSourceStore } from './useSourceStore';
import type { OfficialPlatformId } from '../types/source';

let libraryAutoSyncHook: (() => void) | null = null;
export function registerLibraryAutoSyncHook(fn: () => void) {
  libraryAutoSyncHook = fn;
}
function notifyLibraryCloudSync() {
  try {
    libraryAutoSyncHook?.();
  } catch {
    // ignore
  }
}

export interface TrackPlayStat {
  count: number;
  lastAt: number;
  track: UnifiedTrack;
}

export interface LikedOpEntry {
  liked: boolean;
  ts: number;
}

interface LibraryState {
  tracks: UnifiedTrack[]; // Home / discovery catalog
  localTracks: UnifiedTrack[];
  navidromeTracks: UnifiedTrack[];
  likedTrackIds: string[];
  likedOps: Record<string, LikedOpEntry>;
  deletedPlaylistIds: Record<string, number>;
  playlists: MixedPlaylist[];
  platformPlaylists: Record<OfficialPlatformId, MixedPlaylist[]>;
  platformArtists: Record<OfficialPlatformId, FavoriteArtist[]>;
  platformAlbums: Record<OfficialPlatformId, CollectedAlbum[]>;
  playlistTracksMap: Record<string, UnifiedTrack[]>;
  customTrackOrders: Record<string, string[]>;
  syncedTracksMap: Record<string, UnifiedTrack>;
  history: PlayHistoryItem[];
  trackPlayCounts: Record<string, TrackPlayStat>;
  artists: FavoriteArtist[];
  albums: CollectedAlbum[];
  downloads: DownloadTask[];
  commentsByTrack: Record<string, TrackComment[]>;
  listeningSeconds: number;
  searchHistory: string[];
  dailyArchiveDate: string;
  dailyArchives: Record<string, UnifiedTrack[]>;
  hydrated: boolean;

  hydrate: () => Promise<void>;
  setHomeTracks: (tracks: UnifiedTrack[]) => void;
  upsertTrack: (track: UnifiedTrack) => void;
  getAllKnownTracks: () => UnifiedTrack[];
  findTrackById: (id: string) => UnifiedTrack | undefined;

  toggleLike: (trackId: string, trackObj?: UnifiedTrack) => boolean;
  isLiked: (trackId: string) => boolean;

  recordPlayStart: (track: UnifiedTrack) => void;
  recordScrobble: (track: UnifiedTrack, progressPct: number) => void;
  addListeningSecond: (delta?: number) => void;

  createPlaylist: (title: string, initialTrackIds?: string[]) => MixedPlaylist;
  addImportedPlaylist: (
    title: string,
    tracks: UnifiedTrack[],
    sourceLabel: string,
    coverUrl?: string
  ) => MixedPlaylist;
  setPlatformPlaylists: (platform: OfficialPlatformId, list: MixedPlaylist[]) => void;
  setPlatformArtists: (platform: OfficialPlatformId, list: FavoriteArtist[]) => void;
  setPlatformAlbums: (platform: OfficialPlatformId, list: CollectedAlbum[]) => void;
  setPlaylistTracksCache: (playlistId: string, tracks: UnifiedTrack[]) => void;
  deletePlaylist: (id: string) => void;
  addTracksToPlaylist: (playlistId: string, tracks: UnifiedTrack[]) => void;
  removeTrackFromPlaylist: (playlistId: string, trackId: string) => void;
  reorderPlaylistTracks: (playlistId: string, orderedVisibleIds: string[]) => void;
  reorderLikedTracks: (orderedVisibleIds: string[]) => void;
  setCustomTrackOrder: (listKey: string, orderedIds: string[]) => void;
  clearCustomTrackOrder: (listKey: string) => void;
  exportPlaylistsJson: () => string;
  exportPlaylistsM3u8: () => string;
  importPlaylistsJson: (jsonText: string) => number;

  setLocalTracks: (tracks: UnifiedTrack[]) => void;
  setNavidromeTracks: (tracks: UnifiedTrack[]) => void;

  toggleFollowArtist: (artistId: string) => boolean;
  addComment: (trackId: string, text: string, userName?: string) => void;
  setTrackComments: (trackId: string, comments: TrackComment[]) => void;

  upsertDownload: (task: DownloadTask, persist?: boolean) => void;
  removeDownload: (id: string) => void;
  removeDownloadByTrackId: (trackId: string) => void;
  clearDownloadManagerHistory: () => number;
  dismissDownloadManagerItem: (id: string) => void;
  addSearchHistory: (keyword: string) => void;
  removeSearchHistory: (keyword: string) => void;
  clearSearchHistory: () => void;
  setDailyArchiveDate: (label: string) => void;
  saveDailyArchiveSnapshot: (tracks: UnifiedTrack[]) => void;
  mergeLikedIds: (ids: string[]) => void;
  mergeSyncedData: (data: {
    playlists?: MixedPlaylist[];
    history?: PlayHistoryItem[];
    likedTrackIds?: string[];
    likedOps?: Record<string, LikedOpEntry>;
    deletedPlaylistIds?: Record<string, number>;
    trackPlayCounts?: Record<string, TrackPlayStat>;
    syncedTracks?: UnifiedTrack[];
    listeningSeconds?: number;
  }) => void;
}

const LIBRARY_STORAGE_KEY = 'tamusic_library_v2';

function persistLibrary(s: LibraryState) {
  // Persist imported link playlists' tracks (pl_imp_*) so 500+ song imported playlists survive restarts
  const persistedTracksMap: Record<string, UnifiedTrack[]> = {};
  for (const [k, v] of Object.entries(s.playlistTracksMap || {})) {
    if (k.startsWith('pl_imp_') && Array.isArray(v) && v.length) {
      persistedTracksMap[k] = v;
    }
  }
  const payload = {
    likedTrackIds: s.likedTrackIds,
    likedOps: s.likedOps || {},
    deletedPlaylistIds: s.deletedPlaylistIds || {},
    playlists: s.playlists,
    platformPlaylists: s.platformPlaylists,
    platformArtists: s.platformArtists,
    platformAlbums: s.platformAlbums,
    playlistTracksMap: persistedTracksMap,
    customTrackOrders: s.customTrackOrders || {},
    syncedTracksMap: s.syncedTracksMap || {},
    history: s.history.slice(0, 300),
    trackPlayCounts: Object.fromEntries(
      Object.entries(s.trackPlayCounts || {})
        .sort((a, b) => (b[1].count - a[1].count) || (b[1].lastAt - a[1].lastAt))
        .slice(0, 200)
    ),
    artists: s.artists,
    albums: s.albums,
    downloads: s.downloads,
    listeningSeconds: s.listeningSeconds,
    searchHistory: s.searchHistory.slice(0, 20),
    localTracks: s.localTracks,
    navidromeTracks: s.navidromeTracks,
    tracks: s.tracks.slice(0, 60),
    dailyArchives: s.dailyArchives,
  };
  void idbSet(LIBRARY_STORAGE_KEY, payload).catch(() => {});
}

export const useLibraryStore = create<LibraryState>((set, get) => ({
  tracks: [],
  localTracks: [],
  navidromeTracks: [],
  likedTrackIds: [],
  likedOps: {},
  deletedPlaylistIds: {},
  playlists: [],
  platformPlaylists: { wy: [], tx: [], kg: [], bd: [] },
  platformArtists: { wy: [], tx: [], kg: [], bd: [] },
  platformAlbums: { wy: [], tx: [], kg: [], bd: [] },
  playlistTracksMap: {},
  customTrackOrders: {},
  syncedTracksMap: {},
  history: [],
  trackPlayCounts: {},
  artists: [],
  albums: [],
  downloads: [],
  commentsByTrack: {},
  listeningSeconds: 0,
  searchHistory: [],
  dailyArchiveDate: '今日日推',
  dailyArchives: {},
  hydrated: false,

  hydrate: async () => {
    try {
      const saved = await idbGet<Partial<LibraryState>>(LIBRARY_STORAGE_KEY);
      if (saved) {
        // Filter out old fake demo playlists (pl_1..pl_4) from earlier prototypes
        const realPlaylists = (saved.playlists || []).filter((p) => !/^pl_[1-4]$/.test(p.id));
        // Convert any stale 'downloading'/'queued' tasks from a prior crashed/closed session into 'error'
        let hadZombieDownloads = false;
        const cleanedDownloads = (saved.downloads || []).map((d) => {
          if (d.status === 'downloading' || d.status === 'queued') {
            hadZombieDownloads = true;
            return {
              ...d,
              status: 'error' as const,
              progress: 0,
              sizeText: '已中断',
              error: '下载因应用退出中断，可重新下载或清除',
              hiddenInManager: false,
            };
          }
          return d;
        });
        set((s) => ({
          ...s,
          ...saved,
          downloads: cleanedDownloads,
          platformPlaylists: {
            wy: [],
            tx: [],
            kg: [],
            bd: [],
            ...(saved.platformPlaylists || {}),
          },
          platformArtists: {
            wy: [],
            tx: [],
            kg: [],
            bd: [],
            ...(saved.platformArtists || {}),
          },
          platformAlbums: {
            wy: [],
            tx: [],
            kg: [],
            bd: [],
            ...(saved.platformAlbums || {}),
          },
          tracks: saved.tracks?.length ? saved.tracks : s.tracks,
          trackPlayCounts: saved.trackPlayCounts && typeof saved.trackPlayCounts === 'object' ? saved.trackPlayCounts : {},
          playlists: realPlaylists,
          artists: saved.artists?.length ? saved.artists : s.artists,
          albums: saved.albums?.length ? saved.albums : s.albums,
          hydrated: true,
        }));
        if (hadZombieDownloads) {
          persistLibrary(get());
        }
      } else {
        set({ hydrated: true });
      }
    } catch {
      set({ hydrated: true });
    }
  },

  setHomeTracks: (tracks) => {
    if (!tracks.length) return;
    // Never pollute user's personal Favorite Artists / Collected Albums with public Hot Chart tracks!
    set({ tracks });
    persistLibrary(get());
  },

  upsertTrack: (track) => {
    set((s) => {
      const exists = s.tracks.some((t) => t.id === track.id);
      if (exists) {
        return { tracks: s.tracks.map((t) => (t.id === track.id ? { ...t, ...track } : t)) };
      }
      return { tracks: [track, ...s.tracks] };
    });
    persistLibrary(get());
  },

  getAllKnownTracks: () => {
    const s = get();
    const map = new Map<string, UnifiedTrack>();
    for (const t of Object.values(s.syncedTracksMap || {})) {
      if (t?.id) map.set(t.id, t);
    }
    for (const list of Object.values(s.playlistTracksMap || {})) {
      if (Array.isArray(list)) {
        for (const t of list) {
          if (t?.id && !map.has(t.id)) map.set(t.id, t);
        }
      }
    }
    for (const list of Object.values(s.dailyArchives || {})) {
      if (Array.isArray(list)) {
        for (const t of list) {
          if (t?.id && !map.has(t.id)) map.set(t.id, t);
        }
      }
    }
    for (const dl of s.downloads || []) {
      if (dl?.trackId && !map.has(dl.trackId)) {
        const cleanId = dl.trackId.replace(/^(wy|tx|kg|kw|mg|bl)_/i, '');
        map.set(dl.trackId, {
          id: dl.trackId,
          title: dl.title,
          artist: dl.artist,
          album: dl.album || '',
          platform: dl.platform || 'WY',
          platformId: cleanId,
          songmid: cleanId,
          duration: dl.duration || 210,
          quality: dl.quality || '320k',
          colors: dl.colors || ['#38bdf8', '#818cf8'],
          coverUrl: dl.coverUrl,
        });
      }
    }
    for (const entry of Object.values(s.trackPlayCounts || {})) {
      if (entry?.track?.id && !map.has(entry.track.id)) {
        map.set(entry.track.id, entry.track);
      }
    }
    for (const t of [...s.tracks, ...s.localTracks, ...s.navidromeTracks]) {
      map.set(t.id, t);
    }
    for (const h of s.history) {
      if (h.trackSnapshot && !map.has(h.trackId)) {
        map.set(h.trackId, h.trackSnapshot);
      }
    }
    return Array.from(map.values());
  },

  findTrackById: (id) => {
    return get().getAllKnownTracks().find((t) => t.id === id);
  },

  toggleLike: (trackId, trackObj) => {
    const s = get();
    const currentlyLiked = s.likedTrackIds.includes(trackId);
    const nextLiked = currentlyLiked
      ? s.likedTrackIds.filter((x) => x !== trackId)
      : [trackId, ...s.likedTrackIds];
    const nextTracks = s.tracks.map((t) => (t.id === trackId ? { ...t, liked: !currentlyLiked } : t));
    if (trackObj && !nextTracks.some((t) => t.id === trackId)) {
      nextTracks.unshift({ ...trackObj, liked: !currentlyLiked });
    }
    const now = Date.now();
    const nextLikedOps: Record<string, LikedOpEntry> = {
      ...(s.likedOps || {}),
      [trackId]: { liked: !currentlyLiked, ts: now },
    };
    const nextSyncedMap = { ...(s.syncedTracksMap || {}) };
    const resolvedObj = trackObj || s.findTrackById(trackId);
    if (!currentlyLiked && resolvedObj) {
      nextSyncedMap[trackId] = { ...resolvedObj, liked: true };
    }
    set({ likedTrackIds: nextLiked, likedOps: nextLikedOps, tracks: nextTracks, syncedTracksMap: nextSyncedMap });
    persistLibrary(get());
    notifyLibraryCloudSync();

    // Local red-heart is strictly isolated inside TaoanMusic:
    // hearting / un-hearting locally NEVER modifies or deletes tracks on Netease / QQ / Kugou / Bodian!
    return !currentlyLiked;
  },

  isLiked: (trackId) => get().likedTrackIds.includes(trackId),

  recordPlayStart: (track) => {
    set((s) => {
      const now = Date.now();
      const filtered = s.history.filter((h) => h.trackId !== track.id);
      const next: PlayHistoryItem = {
        trackId: track.id,
        trackSnapshot: track,
        playedAt: now,
        progressPct: 0,
        scrobbled: false,
      };
      let nextPlayCounts = s.trackPlayCounts || {};
      if (track && track.id && !track.id.startsWith('demo_')) {
        const prev = nextPlayCounts[track.id];
        nextPlayCounts = {
          ...nextPlayCounts,
          [track.id]: {
            count: (prev?.count || 0) + 1,
            lastAt: now,
            track,
          },
        };
      }
      return { history: [next, ...filtered].slice(0, 300), trackPlayCounts: nextPlayCounts };
    });
    persistLibrary(get());
  },

  recordScrobble: (track, progressPct) => {
    set((s) => {
      const existing = s.history.find((h) => h.trackId === track.id);
      if (existing && existing.scrobbled && existing.progressPct >= progressPct) return s;
      const filtered = s.history.filter((h) => h.trackId !== track.id);
      const item: PlayHistoryItem = {
        trackId: track.id,
        trackSnapshot: track,
        playedAt: Date.now(),
        progressPct: Math.min(100, Math.round(progressPct)),
        scrobbled: true,
      };
      return { history: [item, ...filtered].slice(0, 300) };
    });
    persistLibrary(get());
  },

  addListeningSecond: (delta = 1) => {
    const inc = Math.max(0, Math.round(delta));
    if (inc <= 0) return;
    set((s) => {
      const prevBucket = Math.floor(s.listeningSeconds / 15);
      const next = s.listeningSeconds + inc;
      const nextBucket = Math.floor(next / 15);
      if (nextBucket > prevBucket || inc >= 15) {
        persistLibrary({ ...s, listeningSeconds: next });
      }
      return { listeningSeconds: next };
    });
  },

  createPlaylist: (title, initialTrackIds = []) => {
    const palettePool: [string, string][] = [
      ['#38bdf8', '#818cf8'],
      ['#ec4899', '#f59e0b'],
      ['#10b981', '#06b6d4'],
      ['#a855f7', '#6366f1'],
    ];
    const pl: MixedPlaylist = {
      id: `pl_${Date.now()}`,
      title: title.trim(),
      tags: ['混合', 'LX音源'],
      colors: palettePool[Math.floor(Math.random() * palettePool.length)],
      trackIds: initialTrackIds,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
    set((s) => ({ playlists: [pl, ...s.playlists] }));
    persistLibrary(get());
    notifyLibraryCloudSync();
    return pl;
  },

  addImportedPlaylist: (title, importedTracks, sourceLabel, coverUrl) => {
    const cleanTitle = title.trim() || '链接导入歌单';
    const now = Date.now();
    const palette = pickColorPalette(cleanTitle);
    const pl: MixedPlaylist = {
      id: `pl_imp_${now}`,
      title: cleanTitle,
      colors: [palette[0], palette[1]],
      tags: [sourceLabel, `${importedTracks.length}首`],
      coverUrl: coverUrl || importedTracks[0]?.coverUrl,
      trackIds: importedTracks.map((t) => t.id),
      createdAt: now,
      updatedAt: now,
    };
    set((s) => ({
      playlists: [pl, ...s.playlists],
      playlistTracksMap: {
        ...s.playlistTracksMap,
        [pl.id]: importedTracks,
      },
    }));
    persistLibrary(get());
    return pl;
  },

  setPlatformPlaylists: (platform, list) => {
    set((s) => ({
      platformPlaylists: {
        ...s.platformPlaylists,
        [platform]: list,
      },
    }));
    persistLibrary(get());
  },

  setPlatformArtists: (platform, list) => {
    set((s) => ({
      platformArtists: {
        ...s.platformArtists,
        [platform]: list,
      },
    }));
    persistLibrary(get());
  },

  setPlatformAlbums: (platform, list) => {
    set((s) => ({
      platformAlbums: {
        ...s.platformAlbums,
        [platform]: list,
      },
    }));
    persistLibrary(get());
  },

  setPlaylistTracksCache: (playlistId, list) => {
    set((s) => ({
      playlistTracksMap: {
        ...s.playlistTracksMap,
        [playlistId]: list,
      },
    }));
  },

  deletePlaylist: (id) => {
    set((s) => {
      const nextMap = { ...s.playlistTracksMap };
      delete nextMap[id];
      return {
        playlists: s.playlists.filter((p) => p.id !== id),
        playlistTracksMap: nextMap,
        deletedPlaylistIds: { ...(s.deletedPlaylistIds || {}), [id]: Date.now() },
      };
    });
    persistLibrary(get());
    notifyLibraryCloudSync();
  },

  addTracksToPlaylist: (playlistId, tracksToAdd) => {
    set((s) => {
      const trackMap = new Map(s.tracks.map((t) => [t.id, t]));
      for (const tr of tracksToAdd) {
        if (!trackMap.has(tr.id)) trackMap.set(tr.id, tr);
      }
      const nextPlaylists = s.playlists.map((pl) => {
        if (pl.id !== playlistId) return pl;
        const ids = Array.from(new Set([...pl.trackIds, ...tracksToAdd.map((t) => t.id)]));
        const hasCountTag = pl.tags.some((tag) => /^\d+首$/.test(tag));
        const platforms = hasCountTag
          ? pl.tags.map((tag) => (/^\d+首$/.test(tag) ? `${ids.length}首` : tag))
          : Array.from(new Set([...pl.tags, ...tracksToAdd.map((t) => t.platform)])).slice(0, 3);
        return { ...pl, trackIds: ids, tags: platforms, updatedAt: Date.now() };
      });
      const existingCached = s.playlistTracksMap[playlistId];
      let nextMap = s.playlistTracksMap;
      if (existingCached) {
        const merged = [...existingCached];
        const seen = new Set(merged.map((t) => t.id));
        for (const tr of tracksToAdd) {
          if (!seen.has(tr.id)) {
            seen.add(tr.id);
            merged.push(tr);
          }
        }
        nextMap = { ...s.playlistTracksMap, [playlistId]: merged };
      }
      return { playlists: nextPlaylists, tracks: Array.from(trackMap.values()), playlistTracksMap: nextMap };
    });
    persistLibrary(get());
  },

  removeTrackFromPlaylist: (playlistId, trackId) => {
    set((s) => {
      const nextPlaylists = s.playlists.map((pl) => {
        if (pl.id !== playlistId) return pl;
        const nextIds = pl.trackIds.filter((id) => id !== trackId);
        const nextTags = pl.tags.map((tag) => (/^\d+首$/.test(tag) ? `${nextIds.length}首` : tag));
        return { ...pl, trackIds: nextIds, tags: nextTags, updatedAt: Date.now() };
      });
      const existingCached = s.playlistTracksMap[playlistId];
      const nextMap = existingCached
        ? {
            ...s.playlistTracksMap,
            [playlistId]: existingCached.filter((t) => t.id !== trackId),
          }
        : s.playlistTracksMap;
      return {
        playlists: nextPlaylists,
        playlistTracksMap: nextMap,
      };
    });
    persistLibrary(get());
  },

  reorderPlaylistTracks: (playlistId, orderedVisibleIds) => {
    if (!playlistId || !orderedVisibleIds.length) return;
    set((s) => {
      const seen = new Set(orderedVisibleIds);
      const nextPlaylists = s.playlists.map((pl) => {
        if (pl.id !== playlistId) return pl;
        const tail = (pl.trackIds || []).filter((id) => !seen.has(id));
        const nextIds = [...orderedVisibleIds, ...tail];
        return { ...pl, trackIds: nextIds, updatedAt: Date.now() };
      });
      const existingCached = s.playlistTracksMap[playlistId];
      let nextMap = s.playlistTracksMap;
      if (existingCached && existingCached.length) {
        const byId = new Map(existingCached.map((t) => [t.id, t]));
        const reordered: UnifiedTrack[] = [];
        for (const tid of orderedVisibleIds) {
          const hit = byId.get(tid);
          if (hit) {
            reordered.push(hit);
            byId.delete(tid);
          }
        }
        for (const leftover of byId.values()) {
          reordered.push(leftover);
        }
        nextMap = { ...s.playlistTracksMap, [playlistId]: reordered };
      }
      return {
        playlists: nextPlaylists,
        playlistTracksMap: nextMap,
      };
    });
    persistLibrary(get());
  },

  reorderLikedTracks: (orderedVisibleIds) => {
    if (!orderedVisibleIds.length) return;
    set((s) => {
      const seen = new Set(orderedVisibleIds);
      const tail = (s.likedTrackIds || []).filter((id) => !seen.has(id));
      return {
        likedTrackIds: [...orderedVisibleIds, ...tail],
      };
    });
    persistLibrary(get());
  },

  setCustomTrackOrder: (listKey, orderedIds) => {
    if (!listKey || !orderedIds.length) return;
    set((s) => ({
      customTrackOrders: {
        ...s.customTrackOrders,
        [listKey]: orderedIds,
      },
    }));
    persistLibrary(get());
  },

  clearCustomTrackOrder: (listKey) => {
    if (!listKey) return;
    set((s) => {
      if (!(listKey in s.customTrackOrders)) return s;
      const next = { ...s.customTrackOrders };
      delete next[listKey];
      return { customTrackOrders: next };
    });
    persistLibrary(get());
  },

  exportPlaylistsJson: () => {
    const s = get();
    return JSON.stringify(
      {
        app: 'TAMusic',
        version: 't_V0.0.1',
        exportedAt: new Date().toISOString(),
        playlists: s.playlists,
      },
      null,
      2
    );
  },

  exportPlaylistsM3u8: () => {
    const s = get();
    const lines = ['#EXTM3U'];
    const all = s.getAllKnownTracks();
    for (const pl of s.playlists) {
      lines.push(`#PLAYLIST:${pl.title}`);
      for (const tid of pl.trackIds) {
        const t = all.find((x) => x.id === tid);
        if (t) {
          lines.push(`#EXTINF:${Math.round(t.duration)},${t.artist} - ${t.title}`);
          lines.push(t.localUri || t.streamUrl || `tamusic://${t.platform}/${t.id}`);
        }
      }
    }
    return lines.join('\n');
  },

  importPlaylistsJson: (jsonText) => {
    const parsed = JSON.parse(jsonText);
    const incoming: MixedPlaylist[] = Array.isArray(parsed) ? parsed : parsed?.playlists || [];
    if (!incoming.length) return 0;
    set((s) => {
      const map = new Map(s.playlists.map((p) => [p.id, p]));
      for (const pl of incoming) {
        if (pl.id && pl.title) map.set(pl.id, pl);
      }
      return { playlists: Array.from(map.values()) };
    });
    persistLibrary(get());
    return incoming.length;
  },

  setLocalTracks: (localTracks) => {
    set({ localTracks });
    persistLibrary(get());
  },

  setNavidromeTracks: (navidromeTracks) => {
    set({ navidromeTracks });
    persistLibrary(get());
  },

  toggleFollowArtist: (artistId) => {
    let nextState = false;
    set((s) => ({
      artists: s.artists.map((a) => {
        if (a.id !== artistId) return a;
        nextState = !a.followed;
        return { ...a, followed: nextState };
      }),
    }));
    persistLibrary(get());
    return nextState;
  },

  addComment: (trackId, text, userName = '我 (TAMusic)') => {
    const comment: TrackComment = {
      id: `c_${Date.now()}`,
      user: userName,
      time: '刚刚',
      text,
      likes: 1,
    };
    set((s) => ({
      commentsByTrack: {
        ...s.commentsByTrack,
        [trackId]: [comment, ...(s.commentsByTrack[trackId] || DEFAULT_COMMENTS)],
      },
    }));
  },

  setTrackComments: (trackId, comments) => {
    set((s) => ({
      commentsByTrack: { ...s.commentsByTrack, [trackId]: comments },
    }));
  },

  upsertDownload: (task, persist) => {
    let isNew = false;
    set((s) => {
      const exists = s.downloads.some((d) => d.id === task.id);
      isNew = !exists;
      const normalized: DownloadTask = {
        ...task,
        hiddenInManager: task.hiddenInManager ?? false,
      };
      const downloads = exists
        ? s.downloads.map((d) => (d.id === task.id ? { ...d, ...normalized } : d))
        : [normalized, ...s.downloads];
      return { downloads };
    });
    const shouldPersist = persist ?? (isNew || task.status !== 'downloading');
    if (shouldPersist) {
      persistLibrary(get());
    }
  },

  removeDownload: (id) => {
    set((s) => ({
      downloads: s.downloads.filter((d) => d.id !== id),
    }));
    persistLibrary(get());
  },

  removeDownloadByTrackId: (trackId) => {
    set((s) => ({
      downloads: s.downloads.filter((d) => d.trackId !== trackId),
    }));
    persistLibrary(get());
  },

  clearDownloadManagerHistory: () => {
    let cleared = 0;
    set((s) => {
      const next: DownloadTask[] = [];
      for (const d of s.downloads) {
        if (!d.hiddenInManager && d.status === 'error') {
          cleared += 1;
          continue;
        }
        if (!d.hiddenInManager && d.status === 'done') {
          cleared += 1;
          next.push({ ...d, hiddenInManager: true });
          continue;
        }
        next.push(d);
      }
      return { downloads: next };
    });
    if (cleared > 0) {
      persistLibrary(get());
    }
    return cleared;
  },

  dismissDownloadManagerItem: (id) => {
    set((s) => ({
      downloads: s.downloads.flatMap((d) => {
        if (d.id !== id) return [d];
        if (d.status === 'done') return [{ ...d, hiddenInManager: true }];
        return [];
      }),
    }));
    persistLibrary(get());
  },

  addSearchHistory: (keyword) => {
    const cleaned = keyword.trim();
    if (!cleaned) return;
    const lower = cleaned.toLowerCase();
    set((s) => ({
      searchHistory: [cleaned, ...s.searchHistory.filter((k) => k.toLowerCase() !== lower)].slice(0, 20),
    }));
    persistLibrary(get());
  },

  removeSearchHistory: (keyword) => {
    set((s) => ({
      searchHistory: s.searchHistory.filter((k) => k !== keyword),
    }));
    persistLibrary(get());
  },

  clearSearchHistory: () => {
    set({ searchHistory: [] });
    persistLibrary(get());
  },

  setDailyArchiveDate: (dailyArchiveDate) => set({ dailyArchiveDate }),

  saveDailyArchiveSnapshot: (dailyTracks) => {
    if (!dailyTracks.length) return;
    const d = new Date();
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    set((s) => {
      const next = { ...s.dailyArchives, [key]: dailyTracks.slice(0, 30) };
      const keys = Object.keys(next).sort().reverse().slice(0, 15);
      const pruned: Record<string, UnifiedTrack[]> = {};
      for (const k of keys) pruned[k] = next[k];
      return { dailyArchives: pruned };
    });
    persistLibrary(get());
  },

  mergeLikedIds: (ids) => {
    if (!ids.length) return;
    set((s) => ({
      likedTrackIds: Array.from(new Set([...ids, ...s.likedTrackIds])),
    }));
    persistLibrary(get());
  },

  mergeSyncedData: ({ playlists, history, likedTrackIds, likedOps, deletedPlaylistIds, trackPlayCounts, syncedTracks, listeningSeconds }) => {
    set((s) => {
      const nextSyncedMap: Record<string, UnifiedTrack> = { ...(s.syncedTracksMap || {}) };
      if (Array.isArray(syncedTracks)) {
        for (const t of syncedTracks) {
          if (t?.id) {
            nextSyncedMap[t.id] = { ...(nextSyncedMap[t.id] || {}), ...t };
          }
        }
      }
      if (Array.isArray(history)) {
        for (const h of history) {
          if (h?.trackSnapshot?.id && !nextSyncedMap[h.trackSnapshot.id]) {
            nextSyncedMap[h.trackSnapshot.id] = h.trackSnapshot;
          }
        }
      }

      // Merge deletedPlaylistIds tombstones (latest ts wins)
      const mergedDeletedPlaylists: Record<string, number> = { ...(s.deletedPlaylistIds || {}) };
      if (deletedPlaylistIds && typeof deletedPlaylistIds === 'object') {
        for (const [pid, ts] of Object.entries(deletedPlaylistIds)) {
          const n = Number(ts) || 0;
          if (n > (mergedDeletedPlaylists[pid] || 0)) mergedDeletedPlaylists[pid] = n;
        }
      }

      // Merge playlists respecting latest updatedAt and deletion tombstones
      const plMap = new Map<string, MixedPlaylist>();
      for (const p of s.playlists) plMap.set(p.id, p);
      for (const p of playlists || []) {
        const prev = plMap.get(p.id);
        if (!prev) {
          plMap.set(p.id, p);
        } else {
          const prevTs = Number(prev.updatedAt || prev.createdAt) || 0;
          const inTs = Number(p.updatedAt || p.createdAt) || 0;
          const nextTrackIds =
            inTs > prevTs
              ? Array.from(new Set(p.trackIds || []))
              : prevTs > inTs
              ? Array.from(new Set(prev.trackIds || []))
              : Array.from(new Set([...(prev.trackIds || []), ...(p.trackIds || [])]));
          plMap.set(p.id, {
            ...prev,
            ...p,
            trackIds: nextTrackIds,
            updatedAt: Math.max(prevTs, inTs),
          });
        }
      }
      const nextPlaylists = Array.from(plMap.values()).filter((pl) => {
        const delTs = mergedDeletedPlaylists[pl.id] || 0;
        const plTs = Number(pl.updatedAt || pl.createdAt) || 0;
        return !(delTs > 0 && delTs >= plTs);
      });

      const nextPlaylistTracksMap = { ...(s.playlistTracksMap || {}) };
      for (const pl of nextPlaylists) {
        if (pl.id.startsWith('pl_imp_') && (!nextPlaylistTracksMap[pl.id] || !nextPlaylistTracksMap[pl.id].length)) {
          const resolved = (pl.trackIds || []).map((id) => nextSyncedMap[id]).filter(Boolean);
          if (resolved.length) {
            nextPlaylistTracksMap[pl.id] = resolved;
          }
        }
      }

      const nextHistory = history?.length
        ? Array.from(new Map([...history, ...s.history].map((h) => [h.trackId, h])).values())
            .sort((a, b) => (b.playedAt || 0) - (a.playedAt || 0))
            .slice(0, 300)
        : s.history;

      // Merge likedOps tombstones (latest ts wins) so un-hearting NEVER resurrects on sync!
      const mergedLikedOps: Record<string, LikedOpEntry> = { ...(s.likedOps || {}) };
      if (likedOps && typeof likedOps === 'object') {
        for (const [tid, op] of Object.entries(likedOps)) {
          if (!op || typeof op !== 'object') continue;
          const ts = Number(op.ts) || 0;
          const prev = mergedLikedOps[tid];
          if (!prev || ts >= prev.ts) {
            mergedLikedOps[tid] = { liked: Boolean(op.liked), ts };
          }
        }
      }
      const candidateLiked = Array.from(new Set([...(likedTrackIds || []), ...s.likedTrackIds]));
      for (const [tid, op] of Object.entries(mergedLikedOps)) {
        if (op.liked && !candidateLiked.includes(tid)) {
          candidateLiked.push(tid);
        }
      }
      const nextLiked = candidateLiked.filter((tid) => {
        const op = mergedLikedOps[tid];
        return !op || op.liked !== false;
      });

      let nextPlayCounts = s.trackPlayCounts;
      if (trackPlayCounts && typeof trackPlayCounts === 'object') {
        const merged: Record<string, TrackPlayStat> = { ...(s.trackPlayCounts || {}) };
        for (const [tid, entry] of Object.entries(trackPlayCounts)) {
          if (!entry || !entry.track) continue;
          const prev = merged[tid];
          if (!prev) {
            merged[tid] = entry;
          } else {
            merged[tid] = {
              count: Math.max(prev.count || 0, entry.count || 0),
              lastAt: Math.max(prev.lastAt || 0, entry.lastAt || 0),
              track: (entry.lastAt || 0) >= (prev.lastAt || 0) ? entry.track : prev.track,
            };
          }
        }
        nextPlayCounts = merged;
      }
      const nextListeningSeconds =
        typeof listeningSeconds === 'number' && Number.isFinite(listeningSeconds)
          ? Math.max(s.listeningSeconds || 0, listeningSeconds)
          : s.listeningSeconds;
      return {
        playlists: nextPlaylists,
        playlistTracksMap: nextPlaylistTracksMap,
        deletedPlaylistIds: mergedDeletedPlaylists,
        syncedTracksMap: nextSyncedMap,
        history: nextHistory,
        likedTrackIds: nextLiked,
        likedOps: mergedLikedOps,
        trackPlayCounts: nextPlayCounts,
        listeningSeconds: nextListeningSeconds,
      };
    });
    persistLibrary(get());
  },
}));
