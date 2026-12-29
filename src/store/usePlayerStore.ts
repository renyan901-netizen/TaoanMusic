import { create } from 'zustand';
import { get as idbGet, set as idbSet } from 'idb-keyval';
import type { LyricStyle, PlayMode, SearchArtist, UnifiedTrack } from '../types/music';
import type { OfficialPlatformId } from '../types/source';
import { DEFAULT_TRACKS } from '../core/presets';

const PLAYER_SESSION_KEY = 'tamusic_player_session_v1';

interface PersistedPlayerSession {
  queue: UnifiedTrack[];
  currentIndex: number;
  currentTime: number;
  duration: number;
  playMode: PlayMode;
  lyricStyle: LyricStyle;
  lyricFontSize: number;
}

let lastSessionPersistAt = 0;

function compactTrackForSession(t: UnifiedTrack, isCurrent: boolean): UnifiedTrack {
  // Strip expired online streamUrl so after restart it resolves fresh; keep lyrics only for current track
  return {
    ...t,
    streamUrl: undefined,
    lyrics: isCurrent ? t.lyrics : undefined,
  };
}

function savePlayerSession(s: PlayerState, force = false) {
  const now = Date.now();
  if (!force && now - lastSessionPersistAt < 5000) return;
  if (!s.queue.length || s.queue[0]?.id?.startsWith('demo_')) return;
  lastSessionPersistAt = now;
  const maxQueue = 300;
  let start = 0;
  if (s.queue.length > maxQueue) {
    start = Math.max(0, Math.min(s.currentIndex - 50, s.queue.length - maxQueue));
  }
  const sliced = s.queue.slice(start, start + maxQueue);
  const adjustedIndex = Math.max(0, Math.min(s.currentIndex - start, sliced.length - 1));
  const payload: PersistedPlayerSession = {
    queue: sliced.map((t, idx) => compactTrackForSession(t, idx === adjustedIndex)),
    currentIndex: adjustedIndex,
    currentTime: Math.max(0, Math.floor(s.currentTime || 0)),
    duration: s.duration || sliced[adjustedIndex]?.duration || 210,
    playMode: s.playMode,
    lyricStyle: s.lyricStyle,
    lyricFontSize: s.lyricFontSize,
  };
  void idbSet(PLAYER_SESSION_KEY, payload).catch(() => {});
}

export type SheetType =
  | null
  | 'quickSource'
  | 'importSource'
  | 'platformLogin'
  | 'aiTheme'
  | 'dailyArchive'
  | 'navidrome'
  | 'localLib'
  | 'newPlaylist'
  | 'queue'
  | 'comments'
  | 'downloads'
  | 'more'
  | 'artistDetail'
  | 'fullHistory'
  | 'stageWallpaper'
  | 'trackMenu'
  | 'addToPlaylist'
  | 'webdavConfig'
  | 'localAuth'
  | 'editProfile'
  | 'listenTogether'
  | 'sleepTimer'
  | 'lyricPoster';

export interface DetailOverlayState {
  open: boolean;
  type: 'playlist' | 'album' | 'daily' | 'liked' | 'artist';
  id: string;
  title?: string;
  artistMeta?: SearchArtist;
}

export interface ToastAction {
  label: string;
  onClick: () => void;
}

interface PlayerState {
  queue: UnifiedTrack[];
  currentIndex: number;
  isPlaying: boolean;
  isResolving: boolean;
  currentTime: number;
  duration: number;
  playMode: PlayMode;

  activeTab: number; // 0..4
  dockCollapsed: boolean;
  isFullPlayerOpen: boolean;
  isLyricView: boolean;
  vinylStageOpen: boolean;
  lyricStyle: LyricStyle;
  lyricFontSize: number;
  stageZen: boolean;
  stageLandscape: boolean;

  spectrum: number[]; // 16 bars, 0..100
  activeSheet: SheetType;
  activeLoginPlatformId: OfficialPlatformId;
  activeArtistId: string;
  activeTrackMenuTrack: UnifiedTrack | null;
  pendingPlaylistTracks: UnifiedTrack[];
  detailOverlay: DetailOverlayState;
  searchOpen: boolean;
  settingsOverlay: null | 'sources' | 'lab' | 'about';

  toastMessage: string;
  toastAction: ToastAction | null;
  toastVisible: boolean;
  sleepTimerEndAt: number | null;
  sleepTimerAfterTrack: boolean;
  hydrated: boolean;

  hydrate: () => Promise<void>;
  persistSessionNow: () => void;
  getCurrentTrack: () => UnifiedTrack;
  setQueueAndPlay: (tracks: UnifiedTrack[], index: number, openStage?: boolean) => void;
  setCurrentIndex: (index: number) => void;
  insertNextInQueue: (track: UnifiedTrack) => void;
  reorderQueue: (fromIdx: number, toIdx: number) => void;
  removeFromQueue: (index: number) => void;
  updateCurrentTrackMeta: (patch: Partial<UnifiedTrack>) => void;
  updateTrackMetaById: (trackId: string, patch: Partial<UnifiedTrack>) => void;
  setIsPlaying: (playing: boolean) => void;
  setIsResolving: (resolving: boolean) => void;
  setTime: (currentTime: number, duration?: number) => void;
  setPlayMode: (mode: PlayMode) => void;
  cyclePlayMode: () => PlayMode;

  setActiveTab: (tab: number) => void;
  setDockCollapsed: (collapsed: boolean) => void;
  setFullPlayerOpen: (open: boolean) => void;
  setLyricView: (isLyric: boolean) => void;
  setVinylStageOpen: (open: boolean) => void;
  setLyricStyle: (style: LyricStyle) => void;
  adjustLyricFontSize: (delta: number) => number;
  setStageZen: (zen: boolean) => void;
  setStageLandscape: (landscape: boolean) => void;
  setSpectrum: (bars: number[]) => void;

  openSheet: (type: SheetType) => void;
  closeSheet: () => void;
  openPlatformLogin: (id: OfficialPlatformId) => void;
  openArtistDetail: (artistId: string) => void;
  openTrackMenu: (track: UnifiedTrack) => void;
  openAddToPlaylist: (tracks: UnifiedTrack[]) => void;
  openDetailOverlay: (
    type: 'playlist' | 'album' | 'daily' | 'liked' | 'artist',
    id: string,
    title?: string,
    artistMeta?: SearchArtist
  ) => void;
  closeDetailOverlay: () => void;
  setSearchOpen: (open: boolean) => void;
  openSettingsOverlay: (tab: 'sources' | 'lab' | 'about') => void;
  closeSettingsOverlay: () => void;
  setSleepTimerMinutes: (minutes: number | null) => void;
  setSleepTimerAfterTrack: (enabled: boolean) => void;
  clearSleepTimer: () => void;

  showToast: (msg: string, action?: ToastAction | null) => void;
  hideToast: () => void;
}

let toastTimeout: ReturnType<typeof setTimeout> | null = null;

export const usePlayerStore = create<PlayerState>((set, get) => ({
  queue: DEFAULT_TRACKS,
  currentIndex: 0,
  isPlaying: false,
  isResolving: false,
  currentTime: 0,
  duration: DEFAULT_TRACKS[0].duration,
  playMode: 0,

  activeTab: 0,
  dockCollapsed: false,
  isFullPlayerOpen: false,
  isLyricView: false,
  vinylStageOpen: false,
  lyricStyle: 'floating',
  lyricFontSize: 18,
  stageZen: false,
  stageLandscape: false,

  spectrum: Array(16).fill(4),
  activeSheet: null,
  activeLoginPlatformId: 'wy',
  activeArtistId: 'a0',
  activeTrackMenuTrack: null,
  pendingPlaylistTracks: [],
  detailOverlay: { open: false, type: 'playlist', id: '' },
  searchOpen: false,
  settingsOverlay: null,

  toastMessage: '',
  toastAction: null,
  toastVisible: false,
  sleepTimerEndAt: null,
  sleepTimerAfterTrack: false,
  hydrated: false,

  hydrate: async () => {
    try {
      const saved = await idbGet<PersistedPlayerSession>(PLAYER_SESSION_KEY);
      if (saved && Array.isArray(saved.queue) && saved.queue.length > 0) {
        const safeIdx = Math.max(0, Math.min(saved.currentIndex || 0, saved.queue.length - 1));
        const restoredTrack = saved.queue[safeIdx];
        const dur = saved.duration || restoredTrack?.duration || 210;
        const safeTime = Math.max(0, Math.min(saved.currentTime || 0, Math.max(0, dur - 2)));
        set({
          queue: saved.queue,
          currentIndex: safeIdx,
          currentTime: safeTime,
          duration: dur,
          isPlaying: false,
          playMode: saved.playMode ?? 0,
          lyricStyle: saved.lyricStyle || 'floating',
          lyricFontSize: saved.lyricFontSize || 18,
          hydrated: true,
        });
        return;
      }
      set({ hydrated: true });
    } catch {
      set({ hydrated: true });
    }
  },

  persistSessionNow: () => {
    savePlayerSession(get(), true);
  },

  getCurrentTrack: () => {
    const s = get();
    return s.queue[s.currentIndex] || DEFAULT_TRACKS[0];
  },

  setQueueAndPlay: (tracks, index, openStage = false) => {
    const safeQueue = tracks.length ? tracks : DEFAULT_TRACKS;
    const safeIdx = Math.max(0, Math.min(index, safeQueue.length - 1));
    set({
      queue: safeQueue,
      currentIndex: safeIdx,
      currentTime: 0,
      duration: safeQueue[safeIdx].duration || 210,
      isFullPlayerOpen: openStage ? true : get().isFullPlayerOpen,
    });
    savePlayerSession(get(), true);
  },

  setCurrentIndex: (index) => {
    const q = get().queue;
    if (!q.length) return;
    const safeIdx = ((index % q.length) + q.length) % q.length;
    set({
      currentIndex: safeIdx,
      currentTime: 0,
      duration: q[safeIdx].duration || 210,
    });
    savePlayerSession(get(), true);
  },

  insertNextInQueue: (track) => {
    set((s) => {
      const q = [...s.queue];
      const existingIdx = q.findIndex((t) => t.id === track.id);
      if (existingIdx !== -1 && existingIdx !== s.currentIndex) {
        q.splice(existingIdx, 1);
      }
      const insertPos = Math.min(q.length, s.currentIndex + 1);
      q.splice(insertPos, 0, track);
      return { queue: q };
    });
    savePlayerSession(get(), true);
  },

  reorderQueue: (fromIdx, toIdx) => {
    set((s) => {
      if (
        fromIdx === toIdx ||
        fromIdx < 0 ||
        toIdx < 0 ||
        fromIdx >= s.queue.length ||
        toIdx >= s.queue.length
      ) {
        return s;
      }
      const q = [...s.queue];
      const [moved] = q.splice(fromIdx, 1);
      q.splice(toIdx, 0, moved);
      let nextCurrentIndex = s.currentIndex;
      if (s.currentIndex === fromIdx) {
        nextCurrentIndex = toIdx;
      } else if (fromIdx < s.currentIndex && toIdx >= s.currentIndex) {
        nextCurrentIndex = s.currentIndex - 1;
      } else if (fromIdx > s.currentIndex && toIdx <= s.currentIndex) {
        nextCurrentIndex = s.currentIndex + 1;
      }
      return { queue: q, currentIndex: nextCurrentIndex };
    });
    savePlayerSession(get(), true);
  },

  removeFromQueue: (index) => {
    set((s) => {
      if (s.queue.length <= 1 || index < 0 || index >= s.queue.length || index === s.currentIndex) {
        return s;
      }
      const q = [...s.queue];
      q.splice(index, 1);
      const nextCurrentIndex = index < s.currentIndex ? s.currentIndex - 1 : s.currentIndex;
      return { queue: q, currentIndex: nextCurrentIndex };
    });
    savePlayerSession(get(), true);
  },

  updateCurrentTrackMeta: (patch) => {
    set((s) => {
      const q = [...s.queue];
      if (!q[s.currentIndex]) return s;
      q[s.currentIndex] = { ...q[s.currentIndex], ...patch };
      return { queue: q };
    });
  },

  updateTrackMetaById: (trackId, patch) => {
    set((s) => {
      let changed = false;
      const q = s.queue.map((t) => {
        if (t.id === trackId) {
          changed = true;
          return { ...t, ...patch };
        }
        return t;
      });
      return changed ? { queue: q } : s;
    });
  },

  setIsPlaying: (isPlaying) => set({ isPlaying }),
  setIsResolving: (isResolving) => set({ isResolving }),
  setTime: (currentTime, duration) => {
    set((s) => ({
      currentTime,
      duration: duration && Number.isFinite(duration) && duration > 0 ? duration : s.duration,
    }));
    savePlayerSession(get(), false);
  },

  setPlayMode: (playMode) => {
    set({ playMode });
    savePlayerSession(get(), true);
  },
  cyclePlayMode: () => {
    const next = ((get().playMode + 1) % 3) as PlayMode;
    set({ playMode: next });
    savePlayerSession(get(), true);
    return next;
  },

  setActiveTab: (activeTab) => set({ activeTab: Math.max(0, Math.min(3, activeTab)), dockCollapsed: false }),
  setDockCollapsed: (dockCollapsed) => set({ dockCollapsed }),
  setFullPlayerOpen: (isFullPlayerOpen) =>
    set((s) => ({
      isFullPlayerOpen,
      stageZen: isFullPlayerOpen ? s.stageZen : false,
      stageLandscape: isFullPlayerOpen ? s.stageLandscape : false,
    })),
  setLyricView: (isLyricView) =>
    set((s) => ({
      isLyricView,
      vinylStageOpen: isLyricView ? false : s.vinylStageOpen,
    })),
  setVinylStageOpen: (vinylStageOpen) =>
    set((s) => ({
      vinylStageOpen,
      isLyricView: vinylStageOpen ? false : s.isLyricView,
      stageZen: vinylStageOpen ? false : s.stageZen,
    })),
  setLyricStyle: (lyricStyle) => {
    set({ lyricStyle });
    savePlayerSession(get(), true);
  },
  adjustLyricFontSize: (delta) => {
    const next = Math.min(26, Math.max(13, get().lyricFontSize + delta));
    set({ lyricFontSize: next });
    savePlayerSession(get(), true);
    return next;
  },
  setStageZen: (stageZen) => set({ stageZen }),
  setStageLandscape: (stageLandscape) => set({ stageLandscape }),
  setSpectrum: (spectrum) => set({ spectrum }),

  openSheet: (activeSheet) => set({ activeSheet }),
  closeSheet: () => set({ activeSheet: null }),
  openPlatformLogin: (id) => set({ activeLoginPlatformId: id, activeSheet: 'platformLogin' }),
  openArtistDetail: (artistId) => set({ activeArtistId: artistId, activeSheet: 'artistDetail' }),
  openTrackMenu: (track) => set({ activeTrackMenuTrack: track, activeSheet: 'trackMenu' }),
  openAddToPlaylist: (tracks) => set({ pendingPlaylistTracks: tracks, activeSheet: 'addToPlaylist' }),
  openDetailOverlay: (type, id, title, artistMeta) =>
    set({ detailOverlay: { open: true, type, id, title, artistMeta } }),
  closeDetailOverlay: () => set((s) => ({ detailOverlay: { ...s.detailOverlay, open: false } })),
  setSearchOpen: (searchOpen) => set({ searchOpen }),
  openSettingsOverlay: (tab) => set({ settingsOverlay: tab }),
  closeSettingsOverlay: () => set({ settingsOverlay: null }),
  setSleepTimerMinutes: (minutes) =>
    set({
      sleepTimerEndAt: minutes && minutes > 0 ? Date.now() + Math.round(minutes * 60 * 1000) : null,
      sleepTimerAfterTrack: false,
    }),
  setSleepTimerAfterTrack: (enabled) =>
    set({
      sleepTimerEndAt: null,
      sleepTimerAfterTrack: enabled,
    }),
  clearSleepTimer: () =>
    set({
      sleepTimerEndAt: null,
      sleepTimerAfterTrack: false,
    }),

  showToast: (msg, action = null) => {
    set({ toastMessage: msg, toastAction: action, toastVisible: true });
    if (toastTimeout) clearTimeout(toastTimeout);
    toastTimeout = setTimeout(() => {
      set({ toastVisible: false });
    }, action ? 4200 : 2400);
  },
  hideToast: () => {
    if (toastTimeout) {
      clearTimeout(toastTimeout);
      toastTimeout = null;
    }
    set({ toastVisible: false });
  },
}));
