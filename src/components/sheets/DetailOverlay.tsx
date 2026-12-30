import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { usePlayerStore } from '../../store/usePlayerStore';
import { useLibraryStore } from '../../store/useLibraryStore';
import { useSourceStore } from '../../store/useSourceStore';
import { audioEngine } from '../../core/audioEngine';
import { downloadTracksSerial } from '../../core/downloadManager';
import {
  fetchArtistSonglistPage,
  fetchLikedDetailTracks,
  fetchPlaylistDetailTracks,
  type LikedPlatformTab,
} from '../../core/providers';
import {
  detectTrackGenre,
  detectTrackLanguage,
  extractTrackArtists,
  type TrackGenre,
  type TrackLanguage,
} from '../../core/trackClassifier';
import { ArtCover } from '../glass/ArtCover';
import { getPlatformShortName, PlatformBadge } from '../glass/PlatformBadge';
import { PlaylistCoverWallModal } from './PlaylistCoverWallModal';
import {
  getCachedLikedTracksSync,
  loadCachedLikedTracks,
  saveCachedLikedTracks,
  warmCoverWallThumbnails,
} from '../../core/coverWallCache';
import type { MusicPlatform, UnifiedTrack } from '../../types/music';

export const DetailOverlay: React.FC = () => {
  const {
    detailOverlay,
    closeDetailOverlay,
    openTrackMenu,
    openSheet,
    showToast,
    isFullPlayerOpen,
    currentTrackId,
  } = usePlayerStore(
    useShallow((s) => ({
      detailOverlay: s.detailOverlay,
      closeDetailOverlay: s.closeDetailOverlay,
      openTrackMenu: s.openTrackMenu,
      openSheet: s.openSheet,
      showToast: s.showToast,
      isFullPlayerOpen: s.isFullPlayerOpen,
      currentTrackId: s.queue[s.currentIndex]?.id || '',
    }))
  );

  const {
    playlists,
    platformPlaylists,
    playlistTracksMap,
    customTrackOrders,
    likedTrackIds,
    albums,
    findTrackById,
    tracks,
    deletePlaylist,
    removeTrackFromPlaylist,
    reorderPlaylistTracks,
    reorderLikedTracks,
    setCustomTrackOrder,
    clearCustomTrackOrder,
  } = useLibraryStore(
    useShallow((s) => ({
      playlists: s.playlists,
      platformPlaylists: s.platformPlaylists,
      playlistTracksMap: s.playlistTracksMap,
      customTrackOrders: s.customTrackOrders,
      likedTrackIds: s.likedTrackIds,
      albums: s.albums,
      findTrackById: s.findTrackById,
      tracks: s.tracks,
      deletePlaylist: s.deletePlaylist,
      removeTrackFromPlaylist: s.removeTrackFromPlaylist,
      reorderPlaylistTracks: s.reorderPlaylistTracks,
      reorderLikedTracks: s.reorderLikedTracks,
      setCustomTrackOrder: s.setCustomTrackOrder,
      clearCustomTrackOrder: s.clearCustomTrackOrder,
    }))
  );
  const accounts = useSourceStore((s) => s.accounts);
  const activePlatform = useSourceStore((s) => s.activePlatform);
  const [likedTab, setLikedTab] = useState<LikedPlatformTab>('ALL');
  const [remoteTracks, setRemoteTracks] = useState<UnifiedTrack[]>([]);
  const [loading, setLoading] = useState(false);
  const [artistPage, setArtistPage] = useState(1);
  const [artistHasMore, setArtistHasMore] = useState(false);
  const [artistTotal, setArtistTotal] = useState<number | undefined>(undefined);
  const [artistLoadingMore, setArtistLoadingMore] = useState(false);
  const [artistLoadError, setArtistLoadError] = useState(false);
  const [playlistQuery, setPlaylistQuery] = useState('');
  const [coverWallOpen, setCoverWallOpen] = useState(false);
  // Progressive track rendering: render first 24 rows during slide-in animation (60fps!), then expand smoothly on settle & scroll
  const [renderLimit, setRenderLimit] = useState(24);
  // Multi-dimensional playlist filter state
  const [filterModalOpen, setFilterModalOpen] = useState(false);
  const [filterArtist, setFilterArtist] = useState<string>('');
  const [filterLanguage, setFilterLanguage] = useState<TrackLanguage | ''>('');
  const [filterGenre, setFilterGenre] = useState<TrackGenre | ''>('');
  const [filterPlatform, setFilterPlatform] = useState<MusicPlatform | ''>('');
  // Sort mode (drag handle + numeric index insert) state
  const [sortMode, setSortMode] = useState(false);
  const [dragFromIdx, setDragFromIdx] = useState<number | null>(null);
  const [dragOverIdx, setDragOverIdx] = useState<number | null>(null);
  const [dragOffsetY, setDragOffsetY] = useState<number>(0);
  const [dragRowStep, setDragRowStep] = useState<number>(68);
  const [moveModal, setMoveModal] = useState<{ fromIdx: number; track: UnifiedTrack } | null>(null);
  const [moveTargetInput, setMoveTargetInput] = useState('');
  const dragAutoScrollRafRef = useRef<number | null>(null);
  const dragClientYRef = useRef<number>(0);
  const dragStartYRef = useRef<number>(0);
  const dragStartScrollTopRef = useRef<number>(0);
  const dragRowStepRef = useRef<number>(68);
  const dragOverIdxRef = useRef<number | null>(null);
  const commitReorderRef = useRef<(fromIdx: number, toIdx: number, showFeedback?: boolean) => void>(() => {});
  const displayTracksLenRef = useRef<number>(0);
  const detailScrollRef = useRef<HTMLDivElement | null>(null);
  const trackRowRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const prevFullPlayerOpenRef = useRef(isFullPlayerOpen);
  const artistSeqRef = useRef(0);
  const loadedArtistIdsRef = useRef<Set<string>>(new Set());

  const { open, type, id, title: customTitle, artistMeta } = detailOverlay;

  const scrollToCurrentTrack = useCallback((smooth = true) => {
    if (!currentTrackId) return;
    const el = trackRowRefs.current.get(currentTrackId);
    if (el) {
      el.scrollIntoView({ behavior: smooth ? 'smooth' : 'auto', block: 'center' });
    }
  }, [currentTrackId]);

  // When returning from FullPlayerStage (cover/lyrics) back into an open playlist, auto-locate the currently playing track!
  useEffect(() => {
    const wasOpen = prevFullPlayerOpenRef.current;
    prevFullPlayerOpenRef.current = isFullPlayerOpen;
    if (open && wasOpen && !isFullPlayerOpen && currentTrackId) {
      const timer = setTimeout(() => scrollToCurrentTrack(true), 120);
      return () => clearTimeout(timer);
    }
  }, [open, isFullPlayerOpen, currentTrackId, scrollToCurrentTrack]);

  // Reset renderLimit to 24 on open/tab-switch so slide-in animation NEVER builds 10,000+ DOM nodes on frame 0!
  useEffect(() => {
    if (!open) {
      setRenderLimit(24);
      return;
    }
    setRenderLimit(24);
    const tExpand = setTimeout(() => {
      setRenderLimit((prev) => Math.max(prev, 64));
    }, 380);
    return () => clearTimeout(tExpand);
  }, [open, type, id, likedTab]);

  // Reset likedTab to explicitly requested platform (from Profile card) or active platform whenever Liked detail opens
  useEffect(() => {
    if (open && type === 'liked') {
      const requested = id?.startsWith('liked:') ? id.slice(6).toUpperCase() : '';
      if (
        requested === 'ALL' ||
        requested === 'WY' ||
        requested === 'TX' ||
        requested === 'KG' ||
        requested === 'BD' ||
        requested === 'LOCAL'
      ) {
        setLikedTab(requested as LikedPlatformTab);
        return;
      }
      const loggedCount = accounts.filter((a) => a.loggedIn).length;
      if (loggedCount > 1) {
        setLikedTab('ALL');
      } else if (activePlatform === 'wy' || activePlatform === 'tx' || activePlatform === 'kg' || activePlatform === 'bd') {
        setLikedTab(activePlatform.toUpperCase() as LikedPlatformTab);
      } else {
        setLikedTab('ALL');
      }
    }
  }, [open, type, id]);

  const allPlatformPlaylists = [
    ...(platformPlaylists?.wy || []),
    ...(platformPlaylists?.tx || []),
    ...(platformPlaylists?.kg || []),
    ...(platformPlaylists?.bd || []),
  ];
  const playlist =
    type === 'playlist'
      ? allPlatformPlaylists.find((p) => p.id === id) || playlists.find((p) => p.id === id)
      : undefined;
  const allPlatformAlbums = [
    ...(useLibraryStore.getState().platformAlbums?.wy || []),
    ...(useLibraryStore.getState().platformAlbums?.tx || []),
    ...(useLibraryStore.getState().platformAlbums?.kg || []),
    ...(useLibraryStore.getState().platformAlbums?.bd || []),
  ];
  const album =
    type === 'album'
      ? allPlatformAlbums.find((a) => a.id === id) || albums.find((a) => a.id === id)
      : undefined;

  useEffect(() => {
    if (!open) {
      setRemoteTracks([]);
      setLoading(false);
      setPlaylistQuery('');
      setCoverWallOpen(false);
      setFilterModalOpen(false);
      setFilterArtist('');
      setFilterLanguage('');
      setFilterGenre('');
      setFilterPlatform('');
      setSortMode(false);
      setDragFromIdx(null);
      setDragOverIdx(null);
      setMoveModal(null);
      setArtistPage(1);
      setArtistHasMore(false);
      setArtistTotal(undefined);
      setArtistLoadingMore(false);
      setArtistLoadError(false);
      return;
    }
    let cancelled = false;
    const seq = ++artistSeqRef.current;
    if (detailScrollRef.current) {
      detailScrollRef.current.scrollTop = 0;
    }
    setArtistPage(1);
    setPlaylistQuery('');
    setCoverWallOpen(false);
    setFilterModalOpen(false);
    setFilterArtist('');
    setFilterLanguage('');
    setFilterGenre('');
    setFilterPlatform('');
    setSortMode(false);
    setDragFromIdx(null);
    setDragOverIdx(null);
    setMoveModal(null);
    setArtistHasMore(false);
    setArtistTotal(undefined);
    setArtistLoadingMore(false);
    setArtistLoadError(false);

    if (type === 'liked') {
      if (likedTab === 'LOCAL') {
        setRemoteTracks([]);
        setLoading(false);
        return () => {
          cancelled = true;
        };
      }
      const memCached = getCachedLikedTracksSync(likedTab);
      if (memCached && memCached.length > 0) {
        setRemoteTracks(memCached);
        setLoading(false);
        setTimeout(() => {
          if (!cancelled) warmCoverWallThumbnails(memCached, { maxCount: 72, concurrency: 3 });
        }, 450);
      } else {
        setLoading(true);
        void loadCachedLikedTracks(likedTab).then((idbList) => {
          if (!cancelled && seq === artistSeqRef.current && idbList && idbList.length > 0) {
            setRemoteTracks((cur) => (cur.length > 0 ? cur : idbList));
            setLoading(false);
            setTimeout(() => {
              if (!cancelled) warmCoverWallThumbnails(idbList, { maxCount: 72, concurrency: 3 });
            }, 450);
          }
        });
      }
      void fetchLikedDetailTracks(likedTab).then((list) => {
        if (!cancelled && seq === artistSeqRef.current) {
          if (list.length > 0 || !memCached?.length) {
            setRemoteTracks(list);
          }
          setLoading(false);
          if (list.length > 0) {
            saveCachedLikedTracks(likedTab, list);
            setTimeout(() => {
              if (!cancelled) warmCoverWallThumbnails(list, { maxCount: 84, concurrency: 3 });
            }, 500);
          }
        }
      });
    } else if (type === 'artist' && artistMeta) {
      setLoading(true);
      setRemoteTracks([]);
      loadedArtistIdsRef.current.clear();
      void fetchArtistSonglistPage(artistMeta, 1).then((res) => {
        if (!cancelled && seq === artistSeqRef.current) {
          const uniqueFirst: UnifiedTrack[] = [];
          for (const t of res.tracks) {
            if (!loadedArtistIdsRef.current.has(t.id)) {
              loadedArtistIdsRef.current.add(t.id);
              uniqueFirst.push(t);
            }
          }
          setRemoteTracks(uniqueFirst);
          setArtistHasMore(res.hasMore);
          setArtistTotal(res.total || artistMeta.songCount);
          setLoading(false);
        }
      });
    } else if (
      type === 'playlist' &&
      (id.startsWith('wy_pl_') ||
        id.startsWith('tx_pl_') ||
        id.startsWith('kg_pl_') ||
        id.startsWith('bd_pl_') ||
        id.startsWith('wy_chart_') ||
        id.startsWith('tx_chart_') ||
        id.startsWith('kg_chart_'))
    ) {
      setLoading(true);
      void fetchPlaylistDetailTracks(id).then((list) => {
        if (!cancelled && seq === artistSeqRef.current) {
          setRemoteTracks(list);
          setLoading(false);
        }
      });
    } else {
      setRemoteTracks([]);
      setLoading(false);
    }

    return () => {
      cancelled = true;
    };
  }, [open, type, id, likedTab, artistMeta]);

  const loadMoreArtistTracks = useCallback(async () => {
    if (type !== 'artist' || !artistMeta || loading || artistLoadingMore || !artistHasMore) return;
    const nextPage = artistPage + 1;
    const seq = artistSeqRef.current;
    setArtistLoadingMore(true);
    setArtistLoadError(false);
    try {
      const res = await fetchArtistSonglistPage(artistMeta, nextPage);
      if (seq !== artistSeqRef.current) return;
      if (res.total) setArtistTotal(res.total);
      if (res.failed) {
        // Transient network / rate-limit error: keep artistHasMore = true so user can tap retry without losing progress
        setArtistLoadError(true);
        setArtistHasMore(true);
        return;
      }
      if (!res.tracks.length) {
        setArtistHasMore(false);
        return;
      }
      const unique = res.tracks.filter((x) => !loadedArtistIdsRef.current.has(x.id));
      for (const t of unique) {
        loadedArtistIdsRef.current.add(t.id);
      }
      if (unique.length) {
        setRemoteTracks((prev) => [...prev, ...unique]);
      }
      setArtistPage(nextPage);
      setArtistHasMore(res.hasMore);
    } finally {
      if (seq === artistSeqRef.current) setArtistLoadingMore(false);
    }
  }, [type, artistMeta, loading, artistLoadingMore, artistHasMore, artistPage]);

  const handleDetailScroll = (e: React.UIEvent<HTMLDivElement>) => {
    const el = e.currentTarget;
    const distBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    if (distBottom < 560) {
      setRenderLimit((prev) => (prev < displayTracksLenRef.current ? prev + 60 : prev));
    }
    if (type !== 'artist' || !artistHasMore || artistLoadingMore || artistLoadError) return;
    if (distBottom < 320) {
      void loadMoreArtistTracks();
    }
  };

  // Keep 'ALL' liked view in sync if user un-hearts a local song while inside the playlist
  const prevLikedIdsRef = useRef<string[]>(likedTrackIds);
  useEffect(() => {
    const prev = prevLikedIdsRef.current;
    prevLikedIdsRef.current = likedTrackIds;
    if (!open || type !== 'liked' || likedTab !== 'ALL') return;
    if (prev.length === likedTrackIds.length && prev.every((v, idx) => v === likedTrackIds[idx])) return;
    void fetchLikedDetailTracks('ALL').then((list) => {
      setRemoteTracks(list);
    });
  }, [open, type, likedTab, likedTrackIds]);

  let displayTracks: UnifiedTrack[] = [];
  if (type === 'daily') {
    displayTracks = tracks;
  } else if (type === 'liked' && likedTab === 'LOCAL') {
    displayTracks = likedTrackIds
      .filter((tid) => !tid.startsWith('demo_'))
      .map((tid) => findTrackById(tid))
      .filter((x): x is UnifiedTrack => Boolean(x));
  } else if (type === 'liked' || type === 'artist') {
    displayTracks = remoteTracks;
  } else if (type === 'playlist') {
    if (remoteTracks.length) {
      displayTracks = remoteTracks;
    } else if (playlist && playlistTracksMap[playlist.id]?.length) {
      displayTracks = playlistTracksMap[playlist.id];
    } else if (playlist) {
      displayTracks = playlist.trackIds
        .map((tid) => findTrackById(tid))
        .filter((x): x is UnifiedTrack => Boolean(x));
    }
  } else if (type === 'album' && album) {
    displayTracks = album.trackIds
      .map((tid) => findTrackById(tid))
      .filter((x): x is UnifiedTrack => Boolean(x));
  }

  const headerType =
    type === 'daily'
      ? '每日推荐歌单'
      : type === 'liked'
      ? '我喜欢的音乐'
      : type === 'artist'
      ? '歌手热门歌单'
      : type === 'playlist'
      ? playlist?.id.startsWith('wy_pl_')
        ? '网易云同步歌单'
        : playlist?.id.startsWith('tx_pl_')
        ? 'QQ音乐同步歌单'
        : playlist?.id.startsWith('kg_pl_')
        ? '酷狗音乐同步歌单'
        : playlist?.id.startsWith('bd_pl_')
        ? '波点音乐同步歌单'
        : '跨平台混合歌单'
      : '无损专辑详情';

  const isEditableUserPlaylist = type === 'playlist' && playlists.some((p) => p.id === id);
  const isLocalLikedList = type === 'liked' && likedTab === 'LOCAL';
  // Every "我喜欢的音乐" tab (ALL / WY / TX / KG / BD / LOCAL) and every playlist (user + synced) supports custom ordering!
  const customOrderKey =
    type === 'liked' && !isLocalLikedList
      ? `liked:${likedTab}`
      : type === 'playlist' && !isEditableUserPlaylist && id
      ? `pl:${id}`
      : '';
  const activeCustomOrder = customOrderKey ? customTrackOrders?.[customOrderKey] : undefined;

  if (activeCustomOrder && activeCustomOrder.length > 0 && displayTracks.length > 1) {
    const byId = new Map(displayTracks.map((t) => [t.id, t]));
    const orderSet = new Set(activeCustomOrder);
    // Keep newly hearted/added songs at the top, followed by user's exact saved custom order
    const newlyAdded = displayTracks.filter((t) => !orderSet.has(t.id));
    const ordered: UnifiedTrack[] = [...newlyAdded];
    for (const tid of activeCustomOrder) {
      const hit = byId.get(tid);
      if (hit) {
        ordered.push(hit);
        byId.delete(tid);
      }
    }
    displayTracks = ordered;
  }

  const canSortPlaylist =
    (isEditableUserPlaylist || isLocalLikedList || Boolean(customOrderKey)) &&
    !loading &&
    displayTracks.length > 1;

  // Exit sort mode automatically if switching away from sortable list
  useEffect(() => {
    if (!canSortPlaylist && sortMode) {
      setSortMode(false);
      setDragFromIdx(null);
      setDragOverIdx(null);
      setMoveModal(null);
    }
  }, [canSortPlaylist, sortMode]);

  const commitReorder = useCallback(
    (fromIdx: number, toIdx: number, showFeedback = true) => {
      const total = displayTracks.length;
      if (total < 2) return;
      const safeFrom = Math.max(0, Math.min(total - 1, fromIdx));
      const safeTo = Math.max(0, Math.min(total - 1, toIdx));
      if (safeFrom === safeTo) return;
      const nextList = [...displayTracks];
      const [moved] = nextList.splice(safeFrom, 1);
      if (!moved) return;
      nextList.splice(safeTo, 0, moved);
      const orderedIds = nextList.map((x) => x.id);
      if (isEditableUserPlaylist) {
        reorderPlaylistTracks(id, orderedIds);
        if (remoteTracks.length) setRemoteTracks(nextList);
      } else if (isLocalLikedList) {
        reorderLikedTracks(orderedIds);
      } else if (customOrderKey) {
        setCustomTrackOrder(customOrderKey, orderedIds);
      }
      if (showFeedback) {
        showToast(`已将「${moved.title}」移至第 ${safeTo + 1} 位`);
      }
    },
    [customOrderKey, displayTracks, id, isEditableUserPlaylist, isLocalLikedList, remoteTracks.length, reorderLikedTracks, reorderPlaylistTracks, setCustomTrackOrder, showToast]
  );

  // Compute filter facets (artists, languages, genres, platforms) once per playlist track list
  const filterFacets = useMemo(() => {
    const artistCount = new Map<string, number>();
    const langCount = new Map<TrackLanguage, number>();
    const genreCount = new Map<TrackGenre, number>();
    const platCount = new Map<MusicPlatform, number>();
    for (const t of displayTracks) {
      for (const a of extractTrackArtists(t.artist)) {
        artistCount.set(a, (artistCount.get(a) || 0) + 1);
      }
      const lang = detectTrackLanguage(t);
      langCount.set(lang, (langCount.get(lang) || 0) + 1);
      const genre = detectTrackGenre(t);
      genreCount.set(genre, (genreCount.get(genre) || 0) + 1);
      platCount.set(t.platform, (platCount.get(t.platform) || 0) + 1);
    }
    return {
      artists: Array.from(artistCount.entries())
        .sort((a, b) => b[1] - a[1])
        .slice(0, 30),
      languages: Array.from(langCount.entries()).sort((a, b) => b[1] - a[1]),
      genres: Array.from(genreCount.entries()).sort((a, b) => b[1] - a[1]),
      platforms: Array.from(platCount.entries()).sort((a, b) => b[1] - a[1]),
    };
  }, [displayTracks]);

  const activeFilterCount =
    (filterArtist ? 1 : 0) +
    (filterLanguage ? 1 : 0) +
    (filterGenre ? 1 : 0) +
    (filterPlatform ? 1 : 0);

  const clearAllFilters = () => {
    setFilterArtist('');
    setFilterLanguage('');
    setFilterGenre('');
    setFilterPlatform('');
  };

  // Keep latest refs so drag pointer listeners NEVER re-bind or reset dragOverIdxRef on re-renders!
  commitReorderRef.current = commitReorder;
  displayTracksLenRef.current = displayTracks.length;

  // Drag-and-drop pointer tracking with smooth GPU translate3d finger-following + live sibling displacement
  const updateDragVisuals = useCallback((clientY: number, fromIdx: number) => {
    const container = detailScrollRef.current;
    const scrollDelta = container ? container.scrollTop - dragStartScrollTopRef.current : 0;
    const deltaY = clientY - dragStartYRef.current + scrollDelta;
    const step = Math.max(48, dragRowStepRef.current);
    const total = displayTracksLenRef.current;
    const nextTarget = Math.max(0, Math.min(Math.max(0, total - 1), fromIdx + Math.round(deltaY / step)));
    setDragOffsetY(deltaY);
    if (dragOverIdxRef.current !== nextTarget) {
      dragOverIdxRef.current = nextTarget;
      setDragOverIdx(nextTarget);
    }
  }, []);

  useEffect(() => {
    if (dragFromIdx === null) {
      if (dragAutoScrollRafRef.current) {
        cancelAnimationFrame(dragAutoScrollRafRef.current);
        dragAutoScrollRafRef.current = null;
      }
      return;
    }

    const fromIdx = dragFromIdx;

    const tickAutoScroll = () => {
      const container = detailScrollRef.current;
      if (container) {
        const rect = container.getBoundingClientRect();
        const y = dragClientYRef.current;
        const edge = 72;
        if (y < rect.top + edge) {
          container.scrollTop -= Math.max(4, Math.round((rect.top + edge - y) * 0.24));
          updateDragVisuals(y, fromIdx);
        } else if (y > rect.bottom - edge) {
          container.scrollTop += Math.max(4, Math.round((y - (rect.bottom - edge)) * 0.24));
          updateDragVisuals(y, fromIdx);
        }
      }
      dragAutoScrollRafRef.current = requestAnimationFrame(tickAutoScroll);
    };
    dragAutoScrollRafRef.current = requestAnimationFrame(tickAutoScroll);

    const onPointerMove = (e: PointerEvent) => {
      dragClientYRef.current = e.clientY;
      updateDragVisuals(e.clientY, fromIdx);
    };
    const onPointerUp = () => {
      const finalTarget = dragOverIdxRef.current;
      if (finalTarget !== null && fromIdx !== finalTarget) {
        commitReorderRef.current(fromIdx, finalTarget, true);
      }
      setDragFromIdx(null);
      setDragOverIdx(null);
      setDragOffsetY(0);
      dragOverIdxRef.current = null;
    };
    window.addEventListener('pointermove', onPointerMove, { passive: true });
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerUp);
    return () => {
      if (dragAutoScrollRafRef.current) {
        cancelAnimationFrame(dragAutoScrollRafRef.current);
        dragAutoScrollRafRef.current = null;
      }
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerUp);
    };
  }, [dragFromIdx, updateDragVisuals]);

  const heroTitle =
    customTitle ||
    artistMeta?.name ||
    playlist?.title ||
    album?.title ||
    (type === 'daily' ? '今日日推 · 专属精选' : type === 'liked' ? '我喜欢的音乐' : '歌单详情');

  const heroColors: [string, string] =
    artistMeta?.colors ||
    playlist?.colors ||
    album?.colors ||
    (type === 'liked' ? ['#f43f5e', '#fb923c'] : ['#6366f1', '#06b6d4']);

  const heroCoverUrl =
    artistMeta?.avatarUrl || playlist?.coverUrl || album?.coverUrl || displayTracks[0]?.coverUrl;

  const likedTabLabel =
    likedTab === 'ALL'
      ? '全部平台'
      : likedTab === 'WY'
      ? '网易云 WY'
      : likedTab === 'TX'
      ? 'QQ音乐 TX'
      : likedTab === 'KG'
      ? '酷狗 KG'
      : likedTab === 'BD'
      ? '波点 BD'
      : '本地红心';

  const heroSubtitle =
    type === 'daily'
      ? `${displayTracks.length} 首专属推荐 · 每日更新`
      : type === 'liked'
      ? loading
        ? `正在同步 ${likedTabLabel} 红心曲目...`
        : `${displayTracks.length} 首红心收藏 · ${likedTabLabel}`
      : type === 'artist'
      ? loading
        ? `正在加载 ${artistMeta?.name || '歌手'} 全部曲目...`
        : artistTotal && artistTotal > displayTracks.length
        ? `已加载 ${displayTracks.length} / 共 ${artistTotal} 首 · ${artistMeta?.platform || '全网'}`
        : `共 ${displayTracks.length} 首曲目 · ${artistMeta?.platform || '全网'}`
      : playlist
      ? `${displayTracks.length || playlist.trackIds.length} 首曲目 · 自动同步`
      : `${album?.artist || ''} · ${album?.year || ''}`;

  const heroTags =
    type === 'daily'
      ? ['每日推荐', 'LX 解析']
      : type === 'liked'
      ? ['红心收藏', '同步']
      : type === 'artist'
      ? [artistMeta?.platform ? getPlatformShortName(artistMeta.platform) : '歌手', '热门歌单']
      : playlist
      ? playlist.tags
      : ['Hi-Res', 'FLAC'];

  const handleDownloadAll = async () => {
    if (!displayTracks.length) return;
    showToast(`开始下载 ${displayTracks.length} 首歌曲（含歌词）`, {
      label: '查看进度',
      onClick: () => openSheet('downloads'),
    });
    const summary = await downloadTracksSerial(displayTracks);
    showToast(
      `下载完成：新增 ${summary.done} 首${summary.existed ? ` · 已存在 ${summary.existed} 首` : ''}${
        summary.failed ? ` · 失败 ${summary.failed} 首` : ''
      }`,
      {
        label: '下载管理',
        onClick: () => openSheet('downloads'),
      }
    );
  };

  const trimmedPlaylistQuery = sortMode ? '' : playlistQuery.trim().toLowerCase();
  const isFiltered = !sortMode && (Boolean(trimmedPlaylistQuery) || activeFilterCount > 0);
  const visibleTracks = isFiltered
    ? displayTracks.filter((t) => {
        if (trimmedPlaylistQuery) {
          const hit =
            (t.title || '').toLowerCase().includes(trimmedPlaylistQuery) ||
            (t.artist || '').toLowerCase().includes(trimmedPlaylistQuery) ||
            (t.album || '').toLowerCase().includes(trimmedPlaylistQuery);
          if (!hit) return false;
        }
        if (filterArtist && !extractTrackArtists(t.artist).includes(filterArtist)) return false;
        if (filterLanguage && detectTrackLanguage(t) !== filterLanguage) return false;
        if (filterGenre && detectTrackGenre(t) !== filterGenre) return false;
        if (filterPlatform && t.platform !== filterPlatform) return false;
        return true;
      })
    : displayTracks;

  return (
    <section
      style={{
        paddingTop: 'calc(18px + var(--safe-top))',
        paddingBottom: 'calc(20px + var(--safe-bottom))',
      }}
      className={`full-player liquid-glass-dark flex flex-col px-4 ${open ? 'open' : ''}`}
    >
      <div className="flex items-center justify-between mb-4">
        <button
          onClick={closeDetailOverlay}
          className="w-10 h-10 rounded-full liquid-glass flex items-center justify-center tap-spring-sm"
          aria-label="返回"
        >
          <svg className="w-5 h-5 text-white" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
            <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
          </svg>
        </button>
        <span className="text-[12px] font-semibold tracking-wider text-white/75">{headerType}</span>
        <button
          onClick={handleDownloadAll}
          className="px-3 h-9 rounded-full liquid-glass text-[11px] font-medium text-sky-200 tap-spring-sm"
        >
          全部下载
        </button>
      </div>

      {/* Interactive Cover Wall Entry Strip — pinned at top of EVERY playlist (including "我喜欢的音乐") */}
      {displayTracks.length > 0 && (
        <button
          type="button"
          onClick={() => {
            setFilterModalOpen(false);
            setMoveModal(null);
            setCoverWallOpen(true);
          }}
          className="w-full mb-3 p-2.5 rounded-[22px] liquid-glass border border-white/20 flex items-center justify-between gap-3 text-left tap-spring shrink-0"
        >
          <div className="flex items-center gap-2.5 min-w-0 flex-1">
            <div className="flex -space-x-2 shrink-0">
              {displayTracks.slice(0, 5).map((t, idx) => (
                <div
                  key={`cw_${t.id}_${idx}`}
                  style={{ zIndex: 5 - idx }}
                  className="w-8 h-8 rounded-[9px] overflow-hidden border border-white/30 shadow-md relative"
                >
                  <ArtCover colors={t.colors} coverUrl={t.coverUrl} seed={idx + 1} />
                </div>
              ))}
            </div>
            <div className="min-w-0">
              <div className="text-[12.5px] font-bold text-white flex items-center gap-1.5">
                <span>封面墙</span>
                <span className="px-1.5 py-[1px] rounded-md bg-white/12 text-[9.5px] font-mono text-sky-200">
                  {displayTracks.length} 张
                </span>
              </div>
              <div className="text-[10px] text-white/55 truncate mt-0.5">
                自由拖动浏览全部封面方块 · 点击出播放键点播
              </div>
            </div>
          </div>
          <span className="px-2.5 py-1 rounded-full bg-white/12 border border-white/20 text-[10.5px] font-semibold text-white/90 shrink-0">
            进入 →
          </span>
        </button>
      )}

      <div className="p-4 rounded-[28px] liquid-glass glass-sheen flex items-center gap-4 mb-4">
        <div
          className={`w-24 h-24 overflow-hidden border border-white/25 shadow-xl shrink-0 ${
            type === 'artist' ? 'rounded-full' : 'rounded-[20px]'
          }`}
        >
          <ArtCover colors={heroColors} coverUrl={heroCoverUrl} seed={15} />
        </div>
        <div className="min-w-0 flex-1 space-y-1.5">
          <h3 className="text-[16px] font-bold text-white leading-snug line-clamp-2">{heroTitle}</h3>
          <div className="text-[11px] text-white/60">{heroSubtitle}</div>
          <div className="flex flex-wrap gap-1 pt-0.5">
            {heroTags.map((tg) => (
              <span
                key={tg}
                className="px-1.5 py-0.5 rounded-md bg-white/12 border border-white/20 text-[9px] font-semibold text-white/90"
              >
                {tg}
              </span>
            ))}
          </div>
        </div>
      </div>

      {/* Multi-Platform Switcher for "我喜欢的音乐" */}
      {type === 'liked' && (
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar mb-3 pb-0.5">
          {(
            [
              { id: 'ALL', label: '全部平台', logged: accounts.some((a) => a.loggedIn) },
              { id: 'WY', label: '网易', logged: Boolean(accounts.find((a) => a.id === 'wy')?.loggedIn) },
              { id: 'TX', label: 'QQ', logged: Boolean(accounts.find((a) => a.id === 'tx')?.loggedIn) },
              { id: 'KG', label: '酷狗', logged: Boolean(accounts.find((a) => a.id === 'kg')?.loggedIn) },
              { id: 'BD', label: '波点', logged: Boolean(accounts.find((a) => a.id === 'bd')?.loggedIn) },
              { id: 'LOCAL', label: '本地红心', logged: false },
            ] as Array<{ id: LikedPlatformTab; label: string; logged: boolean }>
          ).map((tab) => {
            const active = likedTab === tab.id;
            return (
              <button
                key={tab.id}
                onClick={() => setLikedTab(tab.id)}
                className={`px-3 py-1.5 rounded-full text-[11px] shrink-0 flex items-center gap-1.5 transition tap-spring-sm ${
                  active
                    ? 'bg-rose-400/25 border border-rose-300/55 font-semibold text-white'
                    : 'bg-white/8 border border-white/15 font-medium text-white/70'
                }`}
              >
                {tab.logged && tab.id !== 'ALL' && (
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 shrink-0" />
                )}
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>
      )}

      <div className="flex items-center justify-between px-1 mb-2.5 gap-2">
        {sortMode ? (
          <div className="flex items-center justify-between w-full gap-2 px-3 py-2 rounded-2xl bg-sky-500/15 border border-sky-400/35">
            <span className="text-[11px] font-medium text-sky-200 truncate">
              按住右侧 ≡ 拖动，或点左侧序号插入
            </span>
            <div className="flex items-center gap-1.5 shrink-0">
              {Boolean(customOrderKey && activeCustomOrder?.length) && (
                <button
                  type="button"
                  onClick={() => {
                    clearCustomTrackOrder(customOrderKey);
                    showToast('已恢复默认顺序');
                  }}
                  className="px-2.5 py-1 rounded-full bg-white/12 text-white/80 text-[11px] font-medium shrink-0 tap-spring-sm"
                >
                  恢复默认
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setSortMode(false);
                  setDragFromIdx(null);
                  setDragOverIdx(null);
                  setMoveModal(null);
                }}
                className="px-3.5 py-1 rounded-full bg-sky-500/85 text-white text-[11.5px] font-semibold shrink-0 tap-spring-sm"
              >
                完成
              </button>
            </div>
          </div>
        ) : (
          <>
            <div className="flex items-center gap-2 flex-wrap">
              <button
                onClick={() => {
                  if (visibleTracks.length) {
                    void audioEngine.playTrack(visibleTracks[0], visibleTracks, true);
                  }
                }}
                className="px-4 py-2 rounded-full liquid-glass-pill flex items-center gap-2 text-xs font-semibold text-white tap-spring-sm"
              >
                <svg className="w-3.5 h-3.5 translate-x-[1px]" viewBox="0 0 24 24" fill="currentColor">
                  <path d="M8 5v14l11-7z" />
                </svg>
                <span>{isFiltered ? `播放筛选 (${visibleTracks.length})` : '播放全部'}</span>
              </button>
              {canSortPlaylist && (
                <button
                  type="button"
                  onClick={() => {
                    setPlaylistQuery('');
                    clearAllFilters();
                    setFilterModalOpen(false);
                    setSortMode(true);
                  }}
                  className="px-3 py-2 rounded-full bg-white/10 border border-white/20 text-[11px] font-medium text-white/90 tap-spring-sm"
                >
                  排序
                </button>
              )}
              {Boolean(currentTrackId && !isFiltered && displayTracks.some((t) => t.id === currentTrackId)) && (
                <button
                  onClick={() => scrollToCurrentTrack(true)}
                  className="px-3 py-2 rounded-full bg-white/10 border border-white/20 text-[11px] font-medium text-sky-200 tap-spring-sm"
                >
                  定位当前
                </button>
              )}
              {isEditableUserPlaylist && (
                <button
                  onClick={() => {
                    deletePlaylist(id);
                    closeDetailOverlay();
                    showToast(`已删除歌单「${heroTitle}」`);
                  }}
                  className="px-3 py-2 rounded-full bg-rose-500/18 border border-rose-400/40 text-[11px] font-semibold text-rose-300 tap-spring-sm"
                >
                  删除歌单
                </button>
              )}
            </div>
            <span className="text-[11px] text-white/55 shrink-0">
              {loading
                ? '正在同步歌单曲目...'
                : isFiltered
                ? `匹配 ${visibleTracks.length} / ${displayTracks.length} 首`
                : `共 ${displayTracks.length} 首可播`}
            </span>
          </>
        )}
      </div>

      {/* Sticky In-Playlist Search + Multi-Dimensional Filter Bar (Pinned at top, never scrolls away; locked during sortMode) */}
      {!sortMode && (
        <div className="shrink-0 mb-2.5 space-y-2">
          <div className="flex items-center gap-2">
            <div className="flex-1 min-w-0 flex items-center gap-2 px-3 py-2 rounded-2xl bg-white/10 border border-white/18">
              <svg className="w-3.5 h-3.5 text-white/55 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                <circle cx="11" cy="11" r="7" />
                <path strokeLinecap="round" d="M20 20l-3.5-3.5" />
              </svg>
              <input
                type="text"
                value={playlistQuery}
                onChange={(e) => setPlaylistQuery(e.target.value)}
                placeholder="在歌单中搜索歌曲、歌手或专辑..."
                className="flex-1 min-w-0 bg-transparent border-0 outline-none text-[12px] text-white placeholder:text-white/45"
              />
              {playlistQuery && (
                <button
                  type="button"
                  onClick={() => setPlaylistQuery('')}
                  className="w-5 h-5 rounded-full bg-white/15 flex items-center justify-center text-[11px] text-white/80 shrink-0 tap-spring-sm"
                  aria-label="清空歌单搜索"
                >
                  ×
                </button>
              )}
            </div>
            <button
              type="button"
              onClick={() => {
                setMoveModal(null);
                setFilterModalOpen((v) => !v);
              }}
              className={`px-3 py-2 rounded-2xl border text-[11.5px] font-semibold flex items-center gap-1.5 shrink-0 tap-spring-sm ${
                activeFilterCount > 0
                  ? 'bg-sky-500/25 border-sky-400/55 text-sky-200'
                  : 'bg-white/10 border-white/18 text-white/85'
              }`}
            >
              <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <path strokeLinecap="round" strokeLinejoin="round" d="M4 6h16M7 12h10M10 18h4" />
              </svg>
              <span>{activeFilterCount > 0 ? `筛选 · ${activeFilterCount}` : '筛选'}</span>
            </button>
          </div>

          {activeFilterCount > 0 && (
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
              {filterArtist && (
                <button
                  type="button"
                  onClick={() => setFilterArtist('')}
                  className="px-2.5 py-1 rounded-full bg-sky-500/20 border border-sky-400/40 text-[10.5px] text-sky-200 shrink-0"
                >
                  歌手：{filterArtist} ×
                </button>
              )}
              {filterLanguage && (
                <button
                  type="button"
                  onClick={() => setFilterLanguage('')}
                  className="px-2.5 py-1 rounded-full bg-emerald-500/20 border border-emerald-400/40 text-[10.5px] text-emerald-200 shrink-0"
                >
                  语种：{filterLanguage} ×
                </button>
              )}
              {filterGenre && (
                <button
                  type="button"
                  onClick={() => setFilterGenre('')}
                  className="px-2.5 py-1 rounded-full bg-amber-500/20 border border-amber-400/40 text-[10.5px] text-amber-200 shrink-0"
                >
                  流派：{filterGenre} ×
                </button>
              )}
              {filterPlatform && (
                <button
                  type="button"
                  onClick={() => setFilterPlatform('')}
                  className="px-2.5 py-1 rounded-full bg-violet-500/20 border border-violet-400/40 text-[10.5px] text-violet-200 shrink-0"
                >
                  平台：{getPlatformShortName(filterPlatform)} ×
                </button>
              )}
              <button
                type="button"
                onClick={clearAllFilters}
                className="px-2.5 py-1 rounded-full bg-white/10 border border-white/15 text-[10.5px] text-white/70 shrink-0"
              >
                重置
              </button>
            </div>
          )}
        </div>
      )}

      <div
        ref={detailScrollRef}
        onScroll={handleDetailScroll}
        className="flex-1 overflow-y-auto no-scrollbar smooth-scroll space-y-2 pb-4"
      >
        {loading ? (
          <div className="text-center py-12 text-xs text-white/55">正在加载真实歌单曲目...</div>
        ) : displayTracks.length === 0 ? (
          <div className="text-center py-12 text-xs text-white/50">暂无歌曲 · 请确认平台账号已登录或添加歌曲</div>
        ) : visibleTracks.length === 0 ? (
          <div className="text-center py-12 text-xs text-white/55">
            {trimmedPlaylistQuery
              ? `歌单中没有找到包含「${playlistQuery.trim()}」的歌曲`
              : '当前筛选条件下暂无匹配歌曲，可重置筛选条件'}
          </div>
        ) : (
          <>
            {open && (sortMode ? visibleTracks : visibleTracks.slice(0, renderLimit)).map((t, i) => {
              const isCurrent = Boolean(currentTrackId && t.id === currentTrackId);
              const isDraggingThis = sortMode && dragFromIdx === i;
              let shiftY = 0;
              if (sortMode && dragFromIdx !== null && dragOverIdx !== null && dragFromIdx !== i) {
                if (dragFromIdx < dragOverIdx && i > dragFromIdx && i <= dragOverIdx) {
                  shiftY = -dragRowStep;
                } else if (dragFromIdx > dragOverIdx && i >= dragOverIdx && i < dragFromIdx) {
                  shiftY = dragRowStep;
                }
              }
              const rowTransformStyle: React.CSSProperties | undefined = sortMode && dragFromIdx !== null
                ? isDraggingThis
                  ? {
                      transform: `translate3d(0, ${dragOffsetY}px, 0) scale(1.025)`,
                      zIndex: 30,
                      position: 'relative',
                      boxShadow: '0 14px 36px rgba(0, 0, 0, 0.35)',
                      transition: 'box-shadow 140ms ease',
                      willChange: 'transform',
                    }
                  : {
                      transform: `translate3d(0, ${shiftY}px, 0)`,
                      transition: 'transform 180ms cubic-bezier(0.22, 1, 0.36, 1)',
                      willChange: 'transform',
                    }
                : undefined;
              return (
              <div
                key={`${t.id}_${i}`}
                data-sort-idx={sortMode ? i : undefined}
                style={rowTransformStyle}
                ref={(node) => {
                  if (node) trackRowRefs.current.set(t.id, node);
                  else trackRowRefs.current.delete(t.id);
                }}
                onClick={() => {
                  if (sortMode) return;
                  void audioEngine.playTrack(t, isFiltered ? visibleTracks : displayTracks, true);
                }}
                className={`p-2.5 rounded-[20px] liquid-glass-row flex items-center gap-3 ${
                  sortMode ? '' : 'tap-spring'
                } ${
                  isDraggingThis
                    ? 'ring-2 ring-sky-400 bg-sky-500/22'
                    : isCurrent
                    ? 'ring-1 ring-rose-400/55 bg-rose-500/12'
                    : ''
                }`}
              >
                {sortMode ? (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setFilterModalOpen(false);
                      setMoveModal({ fromIdx: i, track: t });
                      setMoveTargetInput(String(i + 1));
                    }}
                    className="min-w-[34px] h-7 px-1.5 rounded-lg bg-sky-500/20 border border-sky-400/45 text-[11px] font-mono font-bold text-sky-200 flex items-center justify-center shrink-0 tap-spring-sm"
                    title="点击输入目标序号"
                  >
                    {String(i + 1).padStart(2, '0')}
                  </button>
                ) : (
                  <span className={`w-6 text-center text-[11px] font-mono shrink-0 ${isCurrent ? 'text-rose-300 font-bold' : 'text-white/45'}`}>
                    {isCurrent ? '♪' : String(i + 1).padStart(2, '0')}
                  </span>
                )}
                <div className="w-10 h-10 rounded-[12px] overflow-hidden border border-white/20 shrink-0">
                  <ArtCover colors={t.colors} coverUrl={t.coverUrl} seed={i + 1} />
                </div>
                <div className="min-w-0 flex-1">
                  <div className={`text-[13px] font-semibold truncate ${isCurrent ? 'text-rose-200' : 'text-white'}`}>{t.title}</div>
                  <div className="flex items-center gap-1.5 mt-0.5">
                    <span
                      className={`px-1.5 py-[1px] rounded text-[8.5px] font-bold shrink-0 ${
                        t.quality === 'Hi-Res' ? 'badge-hires' : 'badge-sq'
                      }`}
                    >
                      {t.quality}
                    </span>
                    <PlatformBadge platform={t.platform} trackId={t.id} />
                    <span className="text-[10.5px] text-white/55 truncate">{t.artist}</span>
                  </div>
                </div>
                {sortMode ? (
                  <div
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      try {
                        (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
                      } catch {
                        // ignore
                      }
                      const rowEl = (e.currentTarget as HTMLElement).closest('[data-sort-idx]') as HTMLElement | null;
                      const measuredStep = rowEl ? Math.round(rowEl.getBoundingClientRect().height + 8) : 68;
                      dragRowStepRef.current = measuredStep;
                      setDragRowStep(measuredStep);
                      dragStartYRef.current = e.clientY;
                      dragClientYRef.current = e.clientY;
                      dragStartScrollTopRef.current = detailScrollRef.current?.scrollTop || 0;
                      dragOverIdxRef.current = i;
                      setDragOffsetY(0);
                      setDragFromIdx(i);
                      setDragOverIdx(i);
                    }}
                    style={{ touchAction: 'none' }}
                    className="w-9 h-9 rounded-xl bg-white/10 border border-white/18 flex items-center justify-center text-white/75 shrink-0 cursor-grab active:cursor-grabbing select-none"
                    aria-label="按住拖动排序"
                  >
                    <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                      <path strokeLinecap="round" d="M5 8h14M5 12h14M5 16h14" />
                    </svg>
                  </div>
                ) : (
                  <>
                    {isEditableUserPlaylist && (
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          removeTrackFromPlaylist(id, t.id);
                          showToast(`已从歌单移除「${t.title}」`);
                        }}
                        className="px-2.5 py-1 rounded-full bg-rose-500/15 border border-rose-400/35 text-[10.5px] font-semibold text-rose-200 hover:bg-rose-500/25 tap-spring-sm shrink-0"
                      >
                        移除
                      </button>
                    )}
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        openTrackMenu(t);
                      }}
                      className="w-7 h-8 flex items-center justify-center text-white/45 hover:text-white tap-spring-sm"
                    >
                      <svg className="w-4 h-4" viewBox="0 0 24 24" fill="currentColor">
                        <circle cx="12" cy="5" r="1.7" />
                        <circle cx="12" cy="12" r="1.7" />
                        <circle cx="12" cy="19" r="1.7" />
                      </svg>
                    </button>
                  </>
                )}
              </div>
              );
            })}

            {type === 'artist' && artistHasMore && (
              <div className="pt-2 pb-4 flex justify-center">
                <button
                  disabled={artistLoadingMore}
                  onClick={() => void loadMoreArtistTracks()}
                  className="px-4 py-2 rounded-full liquid-glass text-[11.5px] text-white/80 tap-spring-sm"
                >
                  {artistLoadingMore
                    ? '正在加载更多歌手曲目...'
                    : artistLoadError
                    ? '本页请求受限/超时 · 点击重试继续加载'
                    : '继续加载更多曲目'}
                </button>
              </div>
            )}
            {type === 'artist' && !artistHasMore && displayTracks.length > 0 && (
              <div className="text-center py-3 text-[10.5px] text-white/40">
                {artistTotal && displayTracks.length < artistTotal
                  ? `已展示全部可获取的 ${displayTracks.length} 首曲目（平台标称 ${artistTotal} 首）`
                  : `已展示该平台全部 ${displayTracks.length} 首曲目`}
              </div>
            )}
          </>
        )}
      </div>

      {/* Compact Adaptive Multi-Dimensional Filter Popup (Mutually Exclusive) */}
      {filterModalOpen && !sortMode && (
        <div
          onClick={() => setFilterModalOpen(false)}
          className="fixed inset-0 z-[70] bg-black/45 flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-[min(344px,calc(100vw-28px))] max-h-[72dvh] rounded-[24px] liquid-glass-dark border border-white/20 shadow-2xl flex flex-col overflow-hidden"
          >
            <div className="px-4 py-3 border-b border-white/10 flex items-center justify-between shrink-0">
              <span className="text-[14px] font-bold text-white">歌单内筛选</span>
              <button
                type="button"
                onClick={() => setFilterModalOpen(false)}
                className="w-6 h-6 rounded-full bg-white/10 flex items-center justify-center text-[11px] text-white/70"
                aria-label="关闭筛选"
              >
                ✕
              </button>
            </div>

            <div className="p-3.5 overflow-y-auto no-scrollbar space-y-4 flex-1">
              {filterFacets.languages.length > 0 && (
                <div>
                  <div className="text-[11px] font-semibold text-white/60 mb-2">语种（智能识别）</div>
                  <div className="flex flex-wrap gap-1.5">
                    {filterFacets.languages.map(([lang, cnt]) => {
                      const active = filterLanguage === lang;
                      return (
                        <button
                          key={lang}
                          type="button"
                          onClick={() => setFilterLanguage(active ? '' : lang)}
                          className={`px-2.5 py-1 rounded-full text-[11.5px] border tap-spring-sm ${
                            active
                              ? 'bg-emerald-500/25 border-emerald-400/60 text-emerald-200 font-semibold'
                              : 'bg-white/8 border-white/15 text-white/80'
                          }`}
                        >
                          {lang} ({cnt})
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {filterFacets.genres.length > 0 && (
                <div>
                  <div className="text-[11px] font-semibold text-white/60 mb-2">流派 / 风格（智能识别）</div>
                  <div className="flex flex-wrap gap-1.5">
                    {filterFacets.genres.map(([genre, cnt]) => {
                      const active = filterGenre === genre;
                      return (
                        <button
                          key={genre}
                          type="button"
                          onClick={() => setFilterGenre(active ? '' : genre)}
                          className={`px-2.5 py-1 rounded-full text-[11.5px] border tap-spring-sm ${
                            active
                              ? 'bg-amber-500/25 border-amber-400/60 text-amber-200 font-semibold'
                              : 'bg-white/8 border-white/15 text-white/80'
                          }`}
                        >
                          {genre} ({cnt})
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {filterFacets.artists.length > 0 && (
                <div>
                  <div className="text-[11px] font-semibold text-white/60 mb-2">歌手（按歌单曲目数排序）</div>
                  <div className="flex flex-wrap gap-1.5">
                    {filterFacets.artists.map(([artistName, cnt]) => {
                      const active = filterArtist === artistName;
                      return (
                        <button
                          key={artistName}
                          type="button"
                          onClick={() => setFilterArtist(active ? '' : artistName)}
                          className={`px-2.5 py-1 rounded-full text-[11.5px] border tap-spring-sm ${
                            active
                              ? 'bg-sky-500/25 border-sky-400/60 text-sky-200 font-semibold'
                              : 'bg-white/8 border-white/15 text-white/80'
                          }`}
                        >
                          {artistName} ({cnt})
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {filterFacets.platforms.length > 1 && (
                <div>
                  <div className="text-[11px] font-semibold text-white/60 mb-2">来源平台</div>
                  <div className="flex flex-wrap gap-1.5">
                    {filterFacets.platforms.map(([plat, cnt]) => {
                      const active = filterPlatform === plat;
                      return (
                        <button
                          key={plat}
                          type="button"
                          onClick={() => setFilterPlatform(active ? '' : plat)}
                          className={`px-2.5 py-1 rounded-full text-[11.5px] border tap-spring-sm ${
                            active
                              ? 'bg-violet-500/25 border-violet-400/60 text-violet-200 font-semibold'
                              : 'bg-white/8 border-white/15 text-white/80'
                          }`}
                        >
                          {getPlatformShortName(plat)} ({cnt})
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            <div className="px-4 py-3 border-t border-white/10 flex items-center justify-between gap-2 shrink-0">
              <button
                type="button"
                onClick={clearAllFilters}
                className="px-3.5 py-2 rounded-xl bg-white/10 text-[12px] text-white/75 tap-spring-sm"
              >
                重置全部
              </button>
              <button
                type="button"
                onClick={() => setFilterModalOpen(false)}
                className="flex-1 py-2 rounded-xl bg-sky-500/85 text-white text-[12.5px] font-semibold tap-spring-sm"
              >
                查看结果 ({visibleTracks.length} 首)
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Compact Numeric Position Insert Popup (Mutually Exclusive, positioned above soft keyboard) */}
      {moveModal && sortMode && (
        <div
          onClick={() => setMoveModal(null)}
          className="fixed inset-0 z-[72] bg-black/45"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{ left: '50%', top: '38%', transform: 'translate(-50%, -50%)' }}
            className="fixed w-[min(316px,calc(100vw-32px))] rounded-[24px] liquid-glass-dark border border-white/20 shadow-2xl p-4 space-y-3"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-[13.5px] font-bold text-white truncate">移动到指定序号</span>
              <button
                type="button"
                onClick={() => setMoveModal(null)}
                className="w-6 h-6 rounded-full bg-white/10 flex items-center justify-center text-[11px] text-white/70 shrink-0"
              >
                ✕
              </button>
            </div>
            <div className="text-[11.5px] text-white/70 truncate">
              《{moveModal.track.title}》 · 当前第 {moveModal.fromIdx + 1} / 共 {displayTracks.length} 位
            </div>
            <div className="flex items-center gap-2">
              <input
                type="number"
                inputMode="numeric"
                min={1}
                max={displayTracks.length}
                autoFocus
                value={moveTargetInput}
                onChange={(e) => setMoveTargetInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    const parsed = parseInt(moveTargetInput, 10);
                    if (!Number.isFinite(parsed)) {
                      showToast(`请输入 1 ~ ${displayTracks.length} 之间的数字`);
                      return;
                    }
                    const clamped = Math.max(1, Math.min(displayTracks.length, parsed));
                    commitReorder(moveModal.fromIdx, clamped - 1, true);
                    setMoveModal(null);
                  }
                }}
                placeholder={`输入 1 ~ ${displayTracks.length}`}
                className="flex-1 min-w-0 px-3 py-2 rounded-xl bg-black/25 border border-white/20 text-[14px] text-white outline-none"
              />
              <button
                type="button"
                onClick={() => {
                  const parsed = parseInt(moveTargetInput, 10);
                  if (!Number.isFinite(parsed)) {
                    showToast(`请输入 1 ~ ${displayTracks.length} 之间的数字`);
                    return;
                  }
                  const clamped = Math.max(1, Math.min(displayTracks.length, parsed));
                  commitReorder(moveModal.fromIdx, clamped - 1, true);
                  setMoveModal(null);
                }}
                className="px-4 py-2 rounded-xl bg-sky-500/85 text-white text-[12.5px] font-semibold shrink-0 tap-spring-sm"
              >
                确定
              </button>
            </div>
            <div className="flex items-center gap-2 pt-0.5">
              <button
                type="button"
                onClick={() => {
                  commitReorder(moveModal.fromIdx, 0, true);
                  setMoveModal(null);
                }}
                className="flex-1 py-1.5 rounded-xl bg-white/10 border border-white/15 text-[11.5px] text-white/85 tap-spring-sm"
              >
                一键置顶 (1)
              </button>
              <button
                type="button"
                onClick={() => {
                  commitReorder(moveModal.fromIdx, displayTracks.length - 1, true);
                  setMoveModal(null);
                }}
                className="flex-1 py-1.5 rounded-xl bg-white/10 border border-white/15 text-[11.5px] text-white/85 tap-spring-sm"
              >
                一键置底 ({displayTracks.length})
              </button>
            </div>
          </div>
        </div>
      )}
      {/* Interactive Draggable Playlist Cover Wall */}
      <PlaylistCoverWallModal
        open={open && coverWallOpen}
        cacheKey={type === 'liked' ? `liked:${likedTab}` : `${type}:${id}`}
        title={heroTitle}
        tracks={displayTracks}
        onClose={() => setCoverWallOpen(false)}
      />
    </section>
  );
};
