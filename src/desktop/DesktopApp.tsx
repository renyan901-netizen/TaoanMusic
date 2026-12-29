import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { App as CapApp } from '@capacitor/app';
import { useShallow } from 'zustand/react/shallow';
import { useThemeStore } from '../store/useThemeStore';
import { useSourceStore } from '../store/useSourceStore';
import { useLibraryStore } from '../store/useLibraryStore';
import { usePlayerStore } from '../store/usePlayerStore';
import { useLocalAuthStore } from '../store/useLocalAuthStore';
import { useListenTogetherStore } from '../store/useListenTogetherStore';
import { loadLxScriptIntoSandbox } from '../core/lxSandbox';
import {
  keepAlivePlatformSessions,
  loadDiscoveryTracks,
  syncBdAccountData,
  syncKgAccountData,
  syncTxAccountData,
  syncWyAccountData,
} from '../core/providers';
import { listenTogether } from '../core/listenTogether';
import { syncCurrentAccountWithCloud } from '../core/cloudSync';
import { useUpdateStore } from '../core/appUpdater';
import { maybeStartAutoSourceProbe } from '../core/sourceProbe';
import { audioEngine } from '../core/audioEngine';
import { APP_NAME, APP_VERSION, formatTime } from '../core/presets';
import { getDesktopBridge, isTvMode } from './desktopBridge';
import { AmbientWallpaper } from '../components/glass/AmbientWallpaper';
import { ArtCover } from '../components/glass/ArtCover';
import { HomePage } from '../pages/HomePage';
import { DiscoverPage } from '../pages/DiscoverPage';
import { LibraryHubPage } from '../pages/LibraryHubPage';
import { ProfilePage } from '../pages/ProfilePage';
import { FullPlayerStage } from '../components/player/FullPlayerStage';
import { LiquidSheet } from '../components/sheets/LiquidSheet';
import { SearchOverlay } from '../components/sheets/SearchOverlay';
import { DetailOverlay } from '../components/sheets/DetailOverlay';
import { SettingsCenterOverlay } from '../components/sheets/SettingsCenterOverlay';
import { ListenTogetherDanmaku } from '../components/glass/ListenTogetherDanmaku';
import { UpdateModal } from '../components/sheets/UpdateModal';
import { ListenTogetherInviteModal } from '../components/sheets/ListenTogetherInviteModal';
import { PartnerRemarkModal } from '../components/sheets/PartnerRemarkModal';
import { PlaylistCoverWallModal } from '../components/sheets/PlaylistCoverWallModal';

export const DesktopApp: React.FC = () => {
  const desktop = getDesktopBridge();
  const tvMode = isTvMode();
  const globalWpInputRef = useRef<HTMLInputElement | null>(null);
  const stageWpInputRef = useRef<HTMLInputElement | null>(null);

  const {
    aiThemeId,
    activeGlassStyle,
    perfMode,
    hydrate: hydrateTheme,
    setGlobalWpCustomDataUrl,
    setStageWpCustomDataUrl,
  } = useThemeStore();

  const { hydrate: hydrateSources, getActiveLxSource, activeSourceMode, activeOfficialId, accounts } =
    useSourceStore();
  const {
    hydrate: hydrateLibrary,
    setHomeTracks,
    playlists,
    downloads,
    likedTrackIds,
    findTrackById,
    isLiked,
    toggleLike,
  } = useLibraryStore();
  const hydrateLocalAuth = useLocalAuthStore((s) => s.hydrate);
  const hydrateListenTogether = useListenTogetherStore((s) => s.hydrate);
  const ltConnected = useListenTogetherStore((s) => s.connected);
  const ltRoomCode = useListenTogetherStore((s) => s.roomCode);

  const {
    queue,
    currentIndex,
    isPlaying,
    isResolving,
    currentTime,
    duration,
    playMode,
    activeTab,
    setActiveTab,
    setFullPlayerOpen,
    setLyricView,
    setVinylStageOpen,
    openSheet,
    closeSheet,
    openDetailOverlay,
    closeDetailOverlay,
    openSettingsOverlay,
    closeSettingsOverlay,
    setSearchOpen,
    cyclePlayMode,
    toastMessage,
    toastAction,
    toastVisible,
    showToast,
    hideToast,
    detailOverlay,
    settingsOverlay,
    searchOpen,
    activeSheet,
  } = usePlayerStore(
    useShallow((s) => ({
      queue: s.queue,
      currentIndex: s.currentIndex,
      isPlaying: s.isPlaying,
      isResolving: s.isResolving,
      currentTime: s.currentTime,
      duration: s.duration,
      playMode: s.playMode,
      activeTab: s.activeTab,
      setActiveTab: s.setActiveTab,
      setFullPlayerOpen: s.setFullPlayerOpen,
      setLyricView: s.setLyricView,
      setVinylStageOpen: s.setVinylStageOpen,
      openSheet: s.openSheet,
      closeSheet: s.closeSheet,
      openDetailOverlay: s.openDetailOverlay,
      closeDetailOverlay: s.closeDetailOverlay,
      openSettingsOverlay: s.openSettingsOverlay,
      closeSettingsOverlay: s.closeSettingsOverlay,
      setSearchOpen: s.setSearchOpen,
      cyclePlayMode: s.cyclePlayMode,
      toastMessage: s.toastMessage,
      toastAction: s.toastAction,
      toastVisible: s.toastVisible,
      showToast: s.showToast,
      hideToast: s.hideToast,
      detailOverlay: s.detailOverlay,
      settingsOverlay: s.settingsOverlay,
      searchOpen: s.searchOpen,
      activeSheet: s.activeSheet,
    }))
  );

  const [batchMode, setBatchMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [isMaximized, setIsMaximized] = useState(false);
  const [volume, setVolume] = useState(100);
  const [lastVolume, setLastVolume] = useState(100);
  const [queueDrawerOpen, setQueueDrawerOpen] = useState(false);
  const [desktopLyricsOpen, setDesktopLyricsOpen] = useState(false);
  const [coverWallOpen, setCoverWallOpen] = useState(false);

  const desktopLikedTracks = useMemo(
    () => likedTrackIds.map((id) => findTrackById(id)).filter((t): t is NonNullable<typeof t> => Boolean(t)),
    [likedTrackIds, findTrackById]
  );

  const currentTrack = queue[currentIndex] || queue[0];
  const liked = currentTrack ? isLiked(currentTrack.id) : false;
  const activeDownloadingCount = downloads.filter((d) => d.status === 'downloading').length;

  const activeSourceLabel = useMemo(() => {
    if (activeSourceMode === 'lx') {
      const lx = getActiveLxSource();
      return lx?.name || '自定义音源';
    }
    const acc = accounts.find((a) => a.id === activeOfficialId);
    return acc?.name || '官方音源';
  }, [activeSourceMode, activeOfficialId, accounts, getActiveLxSource]);

  // Hydrate stores & initialize engines (identical core flow to Mobile)
  useEffect(() => {
    let mounted = true;
    const hydratePlayer = usePlayerStore.getState().hydrate;
    (async () => {
      await Promise.all([
        hydrateTheme(),
        hydrateSources(),
        hydrateLibrary(),
        hydratePlayer(),
        hydrateLocalAuth(),
        hydrateListenTogether(),
      ]);
      if (!mounted) return;

      const activeSrc = useSourceStore.getState().getActiveLxSource();
      if (activeSrc) void loadLxScriptIntoSandbox(activeSrc);
      void keepAlivePlatformSessions();
      listenTogether.connectLobby();

      setTimeout(() => {
        if (mounted) void useUpdateStore.getState().checkForUpdates(false);
      }, 2800);
      setTimeout(() => {
        if (mounted) void maybeStartAutoSourceProbe();
      }, 4000);
      setTimeout(() => {
        if (mounted) void syncCurrentAccountWithCloud();
      }, 4500);

      // Auto-pull latest cloud changes when returning to the Desktop window (throttled to 45s)
      let lastFocusSyncAt = Date.now();
      const onWindowFocus = () => {
        const now = Date.now();
        if (mounted && now - lastFocusSyncAt >= 45_000) {
          lastFocusSyncAt = now;
          void syncCurrentAccountWithCloud();
        }
      };
      window.addEventListener('focus', onWindowFocus);
      (window as unknown as { __taoanOffFocusSync?: () => void }).__taoanOffFocusSync = () =>
        window.removeEventListener('focus', onWindowFocus);

      void syncWyAccountData();
      void syncTxAccountData();
      void syncKgAccountData();
      void syncBdAccountData();

      void loadDiscoveryTracks().then(({ tracks: liveTracks }) => {
        if (mounted && liveTracks.length >= 1) {
          setHomeTracks(liveTracks);
          const p = usePlayerStore.getState();
          if (!p.isPlaying && p.queue[0]?.id?.startsWith('demo_')) {
            p.setQueueAndPlay(liveTracks, 0, false);
          }
        }
      });
    })();

    return () => {
      mounted = false;
    };
  }, [hydrateTheme, hydrateSources, hydrateLibrary, hydrateLocalAuth, hydrateListenTogether, setHomeTracks]);

  // Subscribe to Electron window maximize, global media shortcuts & desktop lyrics state
  useEffect(() => {
    if (!desktop) return;
    void desktop.isMaximized().then(setIsMaximized).catch(() => {});
    const offMax = desktop.onMaximizedChange(setIsMaximized);
    const offLyrics = desktop.onDesktopLyricsState((st) => {
      setDesktopLyricsOpen(Boolean(st?.open));
    });
    const offMedia = desktop.onMediaCommand((cmd) => {
      if (cmd === 'toggle') void audioEngine.togglePlay();
      else if (cmd === 'next') void audioEngine.next();
      else if (cmd === 'prev') void audioEngine.prev();
    });
    return () => {
      offMax?.();
      offLyrics?.();
      offMedia?.();
    };
  }, [desktop]);

  // Desktop keyboard shortcuts + Android TV / Projector Remote D-Pad spatial focus engine
  useEffect(() => {
    const win = window as unknown as {
      __tvNativeBridge?: { setTvMode?: (enabled: boolean) => void; showKeyboard?: () => void };
      __tvHandleKey?: (key: string) => void;
    };
    if (tvMode) {
      try {
        win.__tvNativeBridge?.setTvMode?.(true);
      } catch {
        // ignore
      }
    }

    let currentTvEl: HTMLElement | null = null;
    const setTvFocus = (el: HTMLElement | null) => {
      if (currentTvEl && currentTvEl !== el) {
        currentTvEl.classList.remove('tv-focused');
      }
      currentTvEl = el;
      if (el) {
        if (el.tabIndex < 0 && el.tagName !== 'BUTTON' && el.tagName !== 'INPUT' && el.tagName !== 'TEXTAREA') {
          el.setAttribute('tabindex', '-1');
        }
        el.classList.add('tv-focused');
        try {
          el.focus({ preventScroll: true });
        } catch {
          el.focus();
        }
        try {
          el.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' });
        } catch {
          el.scrollIntoView(false);
        }
      }
    };

    const getTvFocusables = (): HTMLElement[] => {
      const p = usePlayerStore.getState();
      let root: ParentNode = document;
      if (p.activeSheet) {
        root = document.querySelector('.sheet-panel, .liquid-sheet-panel, [data-sheet-open="true"]') || document;
      } else if (p.isFullPlayerOpen) {
        root = document.querySelector('.full-player.open') || document;
      }
      const selector = 'button:not([disabled]), input:not([type="hidden"]), textarea, [tabindex="0"], [role="button"], .cursor-pointer';
      const nodes = Array.from(root.querySelectorAll<HTMLElement>(selector));
      const pad = 260;
      const seen = new Set<HTMLElement>();
      const out: HTMLElement[] = [];
      for (const el of nodes) {
        if (seen.has(el)) continue;
        // Skip wrapper divs that already contain a direct clickable button/input unless it's a song row
        const r = el.getBoundingClientRect();
        if (r.width < 10 || r.height < 10) continue;
        if (r.bottom < -pad || r.top > window.innerHeight + pad || r.right < 0 || r.left > window.innerWidth) continue;
        const style = window.getComputedStyle(el);
        if (style.visibility === 'hidden' || style.display === 'none' || style.pointerEvents === 'none' || Number(style.opacity) === 0) continue;
        seen.add(el);
        out.push(el);
      }
      return out;
    };

    const handleTvKey = (key: string): boolean => {
      if (!tvMode) return false;
      if (key === 'MediaPlayPause') {
        void audioEngine.togglePlay();
        return true;
      }
      if (key === 'MediaNext') {
        void audioEngine.next();
        return true;
      }
      if (key === 'MediaPrev') {
        void audioEngine.prev();
        return true;
      }
      if (key === 'Enter') {
        const active = (currentTvEl && document.contains(currentTvEl) ? currentTvEl : document.activeElement) as HTMLElement | null;
        if (active && active !== document.body) {
          if (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA') {
            active.focus();
            try {
              win.__tvNativeBridge?.showKeyboard?.();
            } catch {
              // ignore
            }
          } else {
            active.click();
          }
          return true;
        }
        const focusables = getTvFocusables();
        if (focusables.length) {
          setTvFocus(focusables[0]);
          return true;
        }
        return false;
      }

      if (!['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(key)) return false;
      const focusables = getTvFocusables();
      if (!focusables.length) return false;

      const active =
        currentTvEl && document.contains(currentTvEl) && focusables.includes(currentTvEl)
          ? currentTvEl
          : (document.activeElement as HTMLElement | null);

      if (!active || !focusables.includes(active)) {
        const onScreen = focusables.find((el) => {
          const r = el.getBoundingClientRect();
          return r.top >= 0 && r.bottom <= window.innerHeight;
        });
        setTvFocus(onScreen || focusables[0]);
        return true;
      }

      const cur = active.getBoundingClientRect();
      const cx = cur.left + cur.width / 2;
      const cy = cur.top + cur.height / 2;
      let best: HTMLElement | null = null;
      let bestScore = Infinity;

      for (const el of focusables) {
        if (el === active) continue;
        const r = el.getBoundingClientRect();
        const tx = r.left + r.width / 2;
        const ty = r.top + r.height / 2;
        const dx = tx - cx;
        const dy = ty - cy;
        const valid =
          (key === 'ArrowRight' && dx > 10) ||
          (key === 'ArrowLeft' && dx < -10) ||
          (key === 'ArrowDown' && dy > 10) ||
          (key === 'ArrowUp' && dy < -10);
        if (!valid) continue;
        const primary = key === 'ArrowLeft' || key === 'ArrowRight' ? Math.abs(dx) : Math.abs(dy);
        const secondary = key === 'ArrowLeft' || key === 'ArrowRight' ? Math.abs(dy) : Math.abs(dx);
        const score = primary + secondary * 2.2;
        if (score < bestScore) {
          bestScore = score;
          best = el;
        }
      }
      if (best) {
        setTvFocus(best);
        return true;
      }
      return false;
    };

    if (tvMode) {
      win.__tvHandleKey = handleTvKey;
      // Auto-focus first visible nav item shortly after mount so user sees the TV cursor immediately
      const initTimer = window.setTimeout(() => {
        const focusables = getTvFocusables();
        if (focusables.length && !currentTvEl) {
          const firstVisible = focusables.find((el) => {
            const r = el.getBoundingClientRect();
            return r.top >= 40 && r.bottom <= window.innerHeight;
          });
          setTvFocus(firstVisible || focusables[0]);
        }
      }, 650);

      const onKeyDown = (e: KeyboardEvent) => {
        const target = e.target as HTMLElement | null;
        const isInput =
          target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable);
        if (e.key === 'Escape') {
          const p = usePlayerStore.getState();
          if (p.activeSheet) p.closeSheet();
          else if (p.isFullPlayerOpen) p.setFullPlayerOpen(false);
          else if (p.searchOpen) p.setSearchOpen(false);
          else if (p.settingsOverlay) p.closeSettingsOverlay();
          else if (p.detailOverlay.open) p.closeDetailOverlay();
          else if (queueDrawerOpen) setQueueDrawerOpen(false);
          return;
        }
        if (!isInput && ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Enter'].includes(e.key)) {
          if (handleTvKey(e.key)) {
            e.preventDefault();
          }
        }
      };
      window.addEventListener('keydown', onKeyDown);
      return () => {
        window.clearTimeout(initTimer);
        window.removeEventListener('keydown', onKeyDown);
        if (win.__tvHandleKey === handleTvKey) delete win.__tvHandleKey;
      };
    }

    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isInput =
        target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable);

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen(true);
        return;
      }
      if (e.key === 'Escape') {
        const p = usePlayerStore.getState();
        if (p.activeSheet) p.closeSheet();
        else if (p.isFullPlayerOpen) p.setFullPlayerOpen(false);
        else if (p.searchOpen) p.setSearchOpen(false);
        else if (p.settingsOverlay) p.closeSettingsOverlay();
        else if (p.detailOverlay.open) p.closeDetailOverlay();
        else if (queueDrawerOpen) setQueueDrawerOpen(false);
        return;
      }
      if (!isInput && e.code === 'Space') {
        e.preventDefault();
        void audioEngine.togglePlay();
        return;
      }
      if (!isInput && !e.ctrlKey && !e.metaKey && !e.altKey && (e.key === 'ArrowRight' || e.key === 'ArrowLeft')) {
        const p = usePlayerStore.getState();
        if (p.duration > 0) {
          e.preventDefault();
          const delta = e.key === 'ArrowRight' ? 5 : -5;
          audioEngine.seek(Math.max(0, Math.min(p.duration, p.currentTime + delta)));
        }
        return;
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [setSearchOpen, queueDrawerOpen, tvMode]);

  // Android TV / Projector hardware Back button support
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    let handle: { remove: () => Promise<void> } | null = null;
    void CapApp.addListener('backButton', () => {
      const p = usePlayerStore.getState();
      if (p.activeSheet) p.closeSheet();
      else if (p.isFullPlayerOpen) {
        if (p.stageZen) p.setStageZen(false);
        else p.setFullPlayerOpen(false);
      } else if (p.settingsOverlay) p.closeSettingsOverlay();
      else if (p.detailOverlay.open) p.closeDetailOverlay();
      else if (p.searchOpen) p.setSearchOpen(false);
      else if (queueDrawerOpen) setQueueDrawerOpen(false);
      else if (p.activeTab !== 0) p.setActiveTab(0);
      else void CapApp.minimizeApp();
    }).then((h) => {
      handle = h;
    });
    return () => {
      void handle?.remove();
    };
  }, [queueDrawerOpen]);

  // Push live lyrics line to Electron Floating Desktop Lyrics window
  useEffect(() => {
    if (!desktop || !desktopLyricsOpen || !currentTrack) return;
    const lines = currentTrack.lyrics || [];
    let activeIdx = -1;
    for (let i = 0; i < lines.length; i += 1) {
      if (currentTime >= lines[i].t) activeIdx = i;
      else break;
    }
    const curText = activeIdx >= 0 ? lines[activeIdx].text : currentTrack.title;
    const nextText = activeIdx >= 0 && lines[activeIdx + 1] ? lines[activeIdx + 1].text : currentTrack.artist;
    desktop.updateDesktopLyrics({
      current: curText,
      next: nextText,
      title: currentTrack.title,
      artist: currentTrack.artist,
    });
  }, [desktop, desktopLyricsOpen, currentTrack, Math.floor(currentTime * 4)]);

  const handleWallpaperUpload = async (target: 'global' | 'stage', e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async () => {
      const dataUrl = String(reader.result || '');
      if (!dataUrl) return;
      if (target === 'global') {
        await setGlobalWpCustomDataUrl(dataUrl);
        showToast('已更新全局背景壁纸');
      } else {
        await setStageWpCustomDataUrl(dataUrl);
        closeSheet();
        showToast('已更新歌词舞台壁纸');
      }
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleVolumeChange = (val: number) => {
    const clamped = Math.max(0, Math.min(100, Math.round(val)));
    setVolume(clamped);
    if (clamped > 0) setLastVolume(clamped);
    audioEngine.setVolume(clamped / 100);
  };

  const toggleMute = () => {
    if (volume > 0) {
      setLastVolume(volume);
      handleVolumeChange(0);
    } else {
      handleVolumeChange(lastVolume || 80);
    }
  };

  const handleSeek = (e: React.ChangeEvent<HTMLInputElement>) => {
    const nextTime = Number(e.target.value);
    audioEngine.seek(nextTime);
  };

  const handleBackNav = () => {
    if (activeSheet) closeSheet();
    else if (searchOpen) setSearchOpen(false);
    else if (settingsOverlay) closeSettingsOverlay();
    else if (detailOverlay.open) closeDetailOverlay();
  };

  const hasBackTarget = Boolean(activeSheet || searchOpen || settingsOverlay || detailOverlay.open);
  const progressPct = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;

  return (
    <div
      className={`desktop-shell fixed inset-0 w-screen h-screen overflow-clip flex flex-col ${
        tvMode ? 'perf-mode tv-mode' : activeGlassStyle === 'liquid' ? 'true-liquid-glass' : ''
      } ${perfMode ? 'perf-mode' : ''} ${aiThemeId === 'pure_white' ? 'theme-pure-white' : ''} ${
        aiThemeId === 'pure_black' ? 'theme-pure-black' : ''
      }`}
    >
      {/* Shared Ambient Wallpaper Layer */}
      <AmbientWallpaper />

      {/* Hidden Wallpaper Upload Inputs */}
      <input
        ref={globalWpInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => void handleWallpaperUpload('global', e)}
      />
      <input
        ref={stageWpInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => void handleWallpaperUpload('stage', e)}
      />

      {/* Floating Toast */}
      <div className={`liquid-toast ${toastVisible ? 'show' : ''} ${toastAction ? 'has-action' : ''}`}>
        <div className="px-4 py-2 rounded-full liquid-glass-pill flex items-center gap-2 text-[12px] font-medium text-white shadow-xl whitespace-nowrap max-w-full overflow-hidden">
          <span className="w-1.5 h-1.5 rounded-full bg-rose-400 shrink-0" />
          <span className="truncate">{toastMessage}</span>
          {toastAction && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                hideToast();
                toastAction.onClick();
              }}
              className="ml-0.5 px-2.5 py-0.5 rounded-full bg-sky-400/25 border border-sky-300/50 text-[11px] font-semibold text-sky-200 shrink-0 tap-spring-sm"
            >
              {toastAction.label}
            </button>
          )}
        </div>
      </div>

      {/* 1. Custom Frameless Desktop Starlight Titlebar */}
      <header className="desktop-titlebar relative z-40 h-13 px-4 py-2 flex items-center justify-between gap-4 border-b border-white/[0.08] bg-[#0b111f]/45 backdrop-blur-xl shrink-0">
        {/* Left: Taoan Starlight Brand + Back Button */}
        <div className="flex items-center gap-3 desktop-no-drag shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-7 h-7 rounded-[9px] bg-gradient-to-br from-[#1d2d48] to-[#0b111f] border border-white/15 shadow-sm flex items-center justify-center">
              <svg className="w-4 h-4" viewBox="0 0 32 32" fill="none">
                <defs>
                  <linearGradient id="desktopBrandWave" x1="3" y1="6" x2="29" y2="25" gradientUnits="userSpaceOnUse">
                    <stop offset="0%" stopColor="#ffc4a8" />
                    <stop offset="100%" stopColor="#ec6654" />
                  </linearGradient>
                </defs>
                <path d="M3 18V8L9 13V22" stroke="url(#desktopBrandWave)" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" />
                <path d="M16 25V6" stroke="url(#desktopBrandWave)" strokeWidth="2.8" strokeLinecap="round" />
                <path d="M23 22V13L29 8V18" stroke="url(#desktopBrandWave)" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </div>
            <span className="text-[15px] font-bold tracking-tight text-white">{APP_NAME}</span>
            <span className="text-[10px] font-mono text-[#ffb699]/90 px-2 py-0.5 rounded-full bg-[#ff8c72]/14 border border-[#ff9b7d]/25">
              {tvMode ? 'TV 投影版' : `Desktop ${APP_VERSION}`}
            </span>
          </div>
          <button
            type="button"
            disabled={!hasBackTarget}
            onClick={handleBackNav}
            title="返回上一层"
            className="w-7 h-7 rounded-full bg-white/8 hover:bg-white/14 disabled:opacity-30 flex items-center justify-center text-white transition"
          >
            <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
              <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
            </svg>
          </button>
        </div>

        {/* Center: Global Search Trigger */}
        <button
          type="button"
          onClick={() => setSearchOpen(true)}
          className="desktop-no-drag flex-1 max-w-[460px] h-8.5 px-3.5 rounded-full bg-white/[0.08] hover:bg-white/[0.13] border border-white/[0.11] flex items-center justify-between gap-2 text-[12px] text-white/60 transition"
        >
          <span className="flex items-center gap-2 truncate">
            <svg className="w-3.5 h-3.5 shrink-0 opacity-75" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
              <circle cx="11" cy="11" r="7" />
              <path strokeLinecap="round" d="M20 20l-3.5-3.5" />
            </svg>
            <span className="truncate">搜索歌曲、歌手、B站多P合集...</span>
          </span>
          <kbd className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-white/10 text-white/55 shrink-0">
            Ctrl K
          </kbd>
        </button>

        {/* Right: Appearance + Quick Source + Listen Together + Window Controls */}
        <div className="flex items-center gap-2 desktop-no-drag shrink-0">
          <button
            type="button"
            onClick={() => openSettingsOverlay('lab')}
            title="外观与主题实验室"
            className="w-7 h-7 rounded-full bg-white/8 hover:bg-white/15 border border-white/10 flex items-center justify-center text-white/80 hover:text-white transition"
          >
            <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <circle cx="12" cy="12" r="4" />
              <path strokeLinecap="round" d="M12 2v2m0 16v2M4.93 4.93l1.41 1.41m11.32 11.32l1.41 1.41M2 12h2m16 0h2M4.93 19.07l1.41-1.41m11.32-11.32l1.41-1.41" />
            </svg>
          </button>
          <button
            type="button"
            onClick={() => openSheet('quickSource')}
            className="h-7 px-2.5 rounded-full bg-white/8 hover:bg-white/14 border border-white/10 flex items-center gap-1.5 text-[11px] font-medium text-white/85 transition"
          >
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
            <span className="max-w-[96px] truncate">{activeSourceLabel}</span>
          </button>

          <button
            type="button"
            onClick={() => openSheet('listenTogether')}
            className={`h-7 px-2.5 rounded-full border flex items-center gap-1.5 text-[11px] font-medium transition ${
              ltConnected
                ? 'bg-emerald-500/20 border-emerald-400/40 text-emerald-200'
                : 'bg-white/8 hover:bg-white/14 border-white/10 text-white/80'
            }`}
          >
            <span className={`w-1.5 h-1.5 rounded-full ${ltConnected ? 'bg-emerald-400 animate-pulse' : 'bg-white/40'}`} />
            <span>{ltConnected ? `一起听 ${ltRoomCode}` : '一起听'}</span>
          </button>

          {desktop && (
            <div className="flex items-center ml-2 pl-2 border-l border-white/10 gap-1">
              <button
                type="button"
                onClick={() => void desktop.minimize()}
                title="最小化"
                className="w-8 h-7 rounded-lg hover:bg-white/12 flex items-center justify-center text-white/75 hover:text-white transition"
              >
                <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <path d="M5 12h14" />
                </svg>
              </button>
              <button
                type="button"
                onClick={() => void desktop.toggleMaximize()}
                title={isMaximized ? '还原' : '最大化'}
                className="w-8 h-7 rounded-lg hover:bg-white/12 flex items-center justify-center text-white/75 hover:text-white transition"
              >
                <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9">
                  <rect x="5" y="5" width="14" height="14" rx="2" />
                </svg>
              </button>
              <button
                type="button"
                onClick={() => void desktop.closeToTray()}
                title="最小化到系统托盘（右键托盘可退出）"
                className="w-8 h-7 rounded-lg hover:bg-rose-500/80 flex items-center justify-center text-white/75 hover:text-white transition"
              >
                <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <path strokeLinecap="round" d="M6 6l12 12M18 6L6 18" />
                </svg>
              </button>
            </div>
          )}
        </div>
      </header>

      {/* 2. Main 2-Pane Workspace (Left Sidebar + Center Scroll Stage) */}
      <div className="relative z-10 flex-1 min-h-0 flex overflow-hidden">
        {/* Left Starlight Glass Navigation Sidebar */}
        <aside className="w-[240px] shrink-0 border-r border-white/[0.08] flex flex-col justify-between p-3.5 overflow-y-auto no-scrollbar bg-[#0b111f]/32 backdrop-blur-xl">
          <div className="space-y-5">
            {/* Primary Nav */}
            <div className="space-y-1">
              <div className="px-2.5 pb-1 text-[10.5px] font-semibold tracking-wider text-white/40 uppercase">
                浏览音乐
              </div>
              {[
                { id: 0, label: '现在就听', icon: 'M3 10.5L12 3l9 7.5V20a1 1 0 01-1 1h-5v-6H9v6H4a1 1 0 01-1-1v-9.5z' },
                { id: 1, label: '发现音乐', icon: 'M4 4h7v7H4V4zm9 0h7v7h-7V4zM4 13h7v7H4v-7zm9 0h7v7h-7v-7z' },
                { id: 2, label: '资料库', icon: 'M9 18V6l11-2v12M6.5 18a2.5 2.5 0 110-5 2.5 2.5 0 010 5zm11-2a2.5 2.5 0 110-5 2.5 2.5 0 010 5z' },
                { id: 3, label: '我的主页', icon: 'M12 12a4 4 0 100-8 4 4 0 000 8zm-7 9a7 7 0 0114 0' },
              ].map((nav) => {
                const active = activeTab === nav.id && !detailOverlay.open && !settingsOverlay;
                return (
                  <button
                    key={nav.id}
                    type="button"
                    onClick={() => {
                      closeDetailOverlay();
                      closeSettingsOverlay();
                      setActiveTab(nav.id);
                    }}
                    className={`w-full px-3 py-2 rounded-xl flex items-center gap-2.5 text-[13px] transition ${
                      active
                        ? 'bg-[#ff8c72]/18 text-[#ffe2d7] font-semibold border border-[#ff9b7d]/35 shadow-[0_4px_16px_rgba(255,127,102,0.14)]'
                        : 'text-white/70 hover:text-white hover:bg-white/[0.06] border border-transparent font-medium'
                    }`}
                  >
                    <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9">
                      <path strokeLinecap="round" strokeLinejoin="round" d={nav.icon} />
                    </svg>
                    <span>{nav.label}</span>
                  </button>
                );
              })}
            </div>

            {/* Desktop Exclusive Signature Experiences */}
            <div className="space-y-1">
              <div className="px-2.5 pb-1 text-[10.5px] font-semibold tracking-wider text-white/40 uppercase">
                沉浸舞台
              </div>
              <button
                type="button"
                onClick={() => {
                  setVinylStageOpen(true);
                  setLyricView(false);
                  setFullPlayerOpen(true);
                }}
                className="w-full px-3 py-2 rounded-xl flex items-center justify-between gap-2 text-[12.5px] text-white/80 hover:text-white hover:bg-white/[0.07] transition"
              >
                <span className="flex items-center gap-2.5">
                  <span className="w-4 h-4 rounded-full border border-[#ffb699]/75 flex items-center justify-center">
                    <span className="w-1.5 h-1.5 rounded-full bg-[#ff8c72]" />
                  </span>
                  <span>彩胶唱片机</span>
                </span>
                <span className="text-[9.5px] font-mono text-[#ffb699]/80">LP</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setVinylStageOpen(false);
                  setLyricView(true);
                  setFullPlayerOpen(true);
                }}
                className="w-full px-3 py-2 rounded-xl flex items-center gap-2.5 text-[12.5px] text-white/80 hover:text-white hover:bg-white/[0.07] transition"
              >
                <svg className="w-4 h-4 text-sky-300/80" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M4 6h16M4 12h10M4 18h14" />
                </svg>
                <span>全屏歌词舞台</span>
              </button>
              <button
                type="button"
                onClick={() => setCoverWallOpen(true)}
                className="w-full px-3 py-2 rounded-xl flex items-center gap-2.5 text-[12.5px] text-white/80 hover:text-white hover:bg-white/[0.07] transition"
              >
                <svg className="w-4 h-4 text-amber-300/80" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9">
                  <rect x="3" y="3" width="7" height="7" rx="1.5" />
                  <rect x="14" y="3" width="7" height="7" rx="1.5" />
                  <rect x="3" y="14" width="7" height="7" rx="1.5" />
                  <rect x="14" y="14" width="7" height="7" rx="1.5" />
                </svg>
                <span>沉浸封面墙</span>
              </button>
            </div>

            {/* Quick Shortcuts */}
            <div className="space-y-1">
              <div className="px-2.5 pb-1 text-[10.5px] font-semibold tracking-wider text-white/40 uppercase">
                快捷直达
              </div>
              <button
                type="button"
                onClick={() => openDetailOverlay('liked', 'liked:ALL', '我喜欢的音乐')}
                className="w-full px-3 py-2 rounded-xl flex items-center gap-2.5 text-[12.5px] text-white/75 hover:text-white hover:bg-white/6 transition"
              >
                <span className="text-rose-400">♥</span>
                <span>我喜欢的音乐</span>
              </button>
              <button
                type="button"
                onClick={() => openSheet('downloads')}
                className="w-full px-3 py-2 rounded-xl flex items-center justify-between gap-2 text-[12.5px] text-white/75 hover:text-white hover:bg-white/6 transition"
              >
                <span className="flex items-center gap-2.5">
                  <svg className="w-4 h-4 text-white/65" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M12 4v11m0 0l-4-4m4 4l4-4M5 19h14" />
                  </svg>
                  <span>下载管理</span>
                </span>
                {activeDownloadingCount > 0 && (
                  <span className="px-1.5 py-0.5 rounded-full bg-sky-500/25 text-[10px] font-mono text-sky-200">
                    {activeDownloadingCount}
                  </span>
                )}
              </button>
              <button
                type="button"
                onClick={() => openSheet('fullHistory')}
                className="w-full px-3 py-2 rounded-xl flex items-center gap-2.5 text-[12.5px] text-white/75 hover:text-white hover:bg-white/6 transition"
              >
                <svg className="w-4 h-4 text-white/65" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <circle cx="12" cy="12" r="9" />
                  <path strokeLinecap="round" d="M12 7v5l3 2" />
                </svg>
                <span>最近播放</span>
              </button>
            </div>

            {/* User Playlists */}
            <div className="space-y-1">
              <div className="px-2.5 pb-1 flex items-center justify-between">
                <span className="text-[10.5px] font-semibold tracking-wider text-white/40 uppercase">
                  自建歌单
                </span>
                <button
                  type="button"
                  onClick={() => openSheet('newPlaylist')}
                  title="新建歌单"
                  className="w-5 h-5 rounded-md hover:bg-white/10 flex items-center justify-center text-white/60 hover:text-white text-sm"
                >
                  +
                </button>
              </div>
              {playlists.length === 0 ? (
                <div className="px-3 py-1.5 text-[11px] text-white/40">暂无自建歌单</div>
              ) : (
                <div className="space-y-0.5 max-h-[180px] overflow-y-auto no-scrollbar">
                  {playlists.map((pl) => (
                    <button
                      key={pl.id}
                      type="button"
                      onClick={() => openDetailOverlay('playlist', pl.id, pl.title)}
                      className="w-full px-3 py-1.5 rounded-lg text-left text-[12px] text-white/70 hover:text-white hover:bg-white/6 truncate transition"
                    >
                      {pl.title}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Sidebar Footer: Settings & About */}
          <div className="pt-3 mt-3 border-t border-white/8 space-y-1">
            <button
              type="button"
              onClick={() => openSettingsOverlay('sources')}
              className="w-full px-3 py-1.5 rounded-lg text-left text-[12px] text-white/70 hover:text-white hover:bg-white/6 transition"
            >
              音源中心
            </button>
            <button
              type="button"
              onClick={() => openSettingsOverlay('lab')}
              className="w-full px-3 py-1.5 rounded-lg text-left text-[12px] text-white/70 hover:text-white hover:bg-white/6 transition"
            >
              外观设置
            </button>
            <button
              type="button"
              onClick={() => openSettingsOverlay('about')}
              className="w-full px-3 py-1.5 rounded-lg text-left text-[12px] text-white/70 hover:text-white hover:bg-white/6 flex items-center justify-between transition"
            >
              <span>关于软件</span>
              <span className="text-[10px] font-mono text-white/35">{APP_VERSION}</span>
            </button>
          </div>
        </aside>

        {/* Center Widescreen Scroll Area */}
        <main className="relative flex-1 min-w-0 overflow-y-auto no-scrollbar smooth-scroll">
          <div className="max-w-[1140px] mx-auto px-8 pt-6 pb-28">
            {activeTab === 0 && (
              <HomePage
                batchMode={batchMode}
                setBatchMode={setBatchMode}
                selectedIds={selectedIds}
                setSelectedIds={setSelectedIds}
              />
            )}
            {activeTab === 1 && <DiscoverPage />}
            {activeTab === 2 && <LibraryHubPage />}
            {activeTab === 3 && <ProfilePage />}
          </div>
        </main>

        {/* Optional Right Slide-Over Queue Drawer */}
        {queueDrawerOpen && (
          <aside className="w-[320px] shrink-0 border-l border-white/10 bg-black/35 backdrop-blur-xl flex flex-col z-20">
            <div className="px-4 py-3 border-b border-white/10 flex items-center justify-between">
              <div className="text-[13.5px] font-semibold text-white">
                播放队列 <span className="text-[11px] font-mono text-white/50">({queue.length})</span>
              </div>
              <button
                type="button"
                onClick={() => setQueueDrawerOpen(false)}
                className="w-7 h-7 rounded-full hover:bg-white/10 flex items-center justify-center text-white/65 hover:text-white"
              >
                ×
              </button>
            </div>
            <div className="flex-1 overflow-y-auto no-scrollbar p-2 space-y-1">
              {queue.map((t, idx) => {
                const isCur = idx === currentIndex;
                return (
                  <button
                    key={`${t.id}_${idx}`}
                    type="button"
                    onClick={() => void audioEngine.playTrack(t, queue, false)}
                    className={`w-full p-2 rounded-xl flex items-center gap-2.5 text-left transition ${
                      isCur ? 'bg-rose-500/20 border border-rose-400/30' : 'hover:bg-white/6 border border-transparent'
                    }`}
                  >
                    <div className="w-9 h-9 rounded-lg overflow-hidden shrink-0">
                      <ArtCover colors={t.colors} coverUrl={t.coverUrl} seed={idx + 1} />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className={`text-[12.5px] truncate ${isCur ? 'font-semibold text-rose-200' : 'text-white/90'}`}>
                        {t.title}
                      </div>
                      <div className="text-[10.5px] text-white/50 truncate">{t.artist}</div>
                    </div>
                  </button>
                );
              })}
            </div>
          </aside>
        )}
      </div>

      {/* 3. Bottom Floating Starlight Liquid Glass Desktop Player Bar */}
      <footer
        style={{ position: 'fixed' }}
        className="fixed left-[256px] right-5 bottom-4 z-30 h-[78px] px-4 rounded-[24px] liquid-glass-pill border border-white/[0.14] select-none flex items-center justify-between gap-3"
      >
        {/* Left: Track Artwork & Info */}
        <div className="flex items-center gap-2.5 w-[220px] xl:w-[260px] min-w-0 shrink-0">
          <button
            type="button"
            onClick={() => {
              setFullPlayerOpen(true);
              setLyricView(false);
            }}
            className="w-12 h-12 rounded-xl overflow-hidden shrink-0 border border-white/15 shadow-md cursor-pointer active:scale-95 transition"
            title="打开全屏播放舞台"
          >
            {currentTrack && <ArtCover colors={currentTrack.colors} coverUrl={currentTrack.coverUrl} seed={1} />}
          </button>
          <div className="min-w-0 flex-1">
            <div className="text-[13.5px] font-semibold text-white truncate">
              {currentTrack?.title || '未在播放'}
            </div>
            <div className="text-[11px] text-white/60 truncate mt-0.5">
              {isResolving ? '正在解析音源...' : currentTrack?.artist || APP_NAME}
            </div>
          </div>
          {currentTrack && (
            <button
              type="button"
              onClick={() => toggleLike(currentTrack.id, currentTrack)}
              className={`w-8 h-8 rounded-full flex items-center justify-center cursor-pointer active:scale-90 transition shrink-0 ${
                liked ? 'text-rose-400 hover:bg-rose-500/15' : 'text-white/55 hover:text-white hover:bg-white/10'
              }`}
              title="红心收藏"
            >
              <svg className="w-4 h-4" viewBox="0 0 24 24" fill={liked ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="2">
                <path d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z" />
              </svg>
            </button>
          )}
        </div>

        {/* Center: Playback Controls + Seek Bar */}
        <div className="flex-1 min-w-[240px] max-w-[480px] flex flex-col items-center gap-1.5">
          <div className="relative z-10 flex items-center gap-3">
            <button
              type="button"
              onClick={() => {
                const next = cyclePlayMode();
                showToast(next === 0 ? '列表循环' : next === 1 ? '单曲循环' : '随机播放');
              }}
              className="px-2 py-1 rounded-lg text-white/65 hover:text-white hover:bg-white/10 cursor-pointer active:scale-95 transition text-[11px] font-medium"
              title="切换播放模式"
            >
              {playMode === 0 ? '循环' : playMode === 1 ? '单曲' : '随机'}
            </button>
            <button
              type="button"
              onClick={() => void audioEngine.prev()}
              className="w-8 h-8 rounded-full hover:bg-white/12 flex items-center justify-center text-white cursor-pointer active:scale-90 transition"
              title="上一首 (Ctrl+Alt+←)"
            >
              <svg className="w-4 h-4" viewBox="0 0 24 24" fill="currentColor">
                <path d="M6 6h2v12H6zm3.5 6l8.5 6V6z" />
              </svg>
            </button>
            <button
              type="button"
              onClick={() => void audioEngine.togglePlay()}
              className="w-9 h-9 rounded-full bg-white text-stone-900 flex items-center justify-center shadow-lg cursor-pointer active:scale-90 transition"
              title="播放 / 暂停 (Space)"
            >
              {isPlaying ? (
                <svg className="w-4 h-4" viewBox="0 0 24 24" fill="currentColor">
                  <path d="M6 5h4v14H6zm8 0h4v14h-4z" />
                </svg>
              ) : (
                <svg className="w-4 h-4 translate-x-[1px]" viewBox="0 0 24 24" fill="currentColor">
                  <path d="M8 5v14l11-7z" />
                </svg>
              )}
            </button>
            <button
              type="button"
              onClick={() => void audioEngine.next()}
              className="w-8 h-8 rounded-full hover:bg-white/12 flex items-center justify-center text-white cursor-pointer active:scale-90 transition"
              title="下一首 (Ctrl+Alt+→)"
            >
              <svg className="w-4 h-4" viewBox="0 0 24 24" fill="currentColor">
                <path d="M16 6h2v12h-2zM6 18l8.5-6L6 6z" />
              </svg>
            </button>
            {desktop && (
              <button
                type="button"
                onClick={async () => {
                  const res = await desktop.toggleDesktopLyrics();
                  setDesktopLyricsOpen(res.open);
                }}
                className={`px-2 py-1 rounded-lg text-[11px] font-semibold border cursor-pointer active:scale-95 transition ${
                  desktopLyricsOpen
                    ? 'bg-sky-400/25 border-sky-300/50 text-sky-200'
                    : 'bg-white/8 border-white/15 text-white/75 hover:text-white hover:bg-white/12'
                }`}
                title="开关独立桌面悬浮歌词"
              >
                词
              </button>
            )}
          </div>

          <div className="w-full flex items-center gap-2">
            <span className="text-[10px] font-mono text-white/55 w-9 text-right shrink-0">
              {formatTime(currentTime)}
            </span>
            <div className="relative flex-1 h-3 flex items-center">
              <div className="w-full h-1 rounded-full bg-white/15 overflow-hidden">
                <div
                  className="h-full rounded-full"
                  style={{
                    width: `${progressPct}%`,
                    background: 'linear-gradient(90deg, #ffb699 0%, #ff7f66 100%)',
                  }}
                />
              </div>
              <input
                type="range"
                min={0}
                max={Math.max(1, duration || 1)}
                step={0.5}
                value={Math.min(currentTime, duration || 1)}
                onChange={handleSeek}
                className="absolute inset-0 w-full opacity-0 cursor-pointer"
              />
            </div>
            <span className="text-[10px] font-mono text-white/55 w-9 shrink-0">
              {formatTime(duration)}
            </span>
          </div>
        </div>

        {/* Right: Volume Slider + Sleep Timer + Queue + Fullscreen Stage */}
        <div
          className="flex items-center justify-end gap-2 shrink-0"
          onWheel={(e) => {
            e.preventDefault();
            handleVolumeChange(volume + (e.deltaY < 0 ? 5 : -5));
          }}
        >
          <button
            type="button"
            onClick={toggleMute}
            className="w-7 h-7 rounded-full hover:bg-white/10 flex items-center justify-center text-white/75 hover:text-white cursor-pointer active:scale-90 transition"
            title="静音 / 取消静音（滚轮可调音量）"
          >
            <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              {volume === 0 ? (
                <path strokeLinecap="round" strokeLinejoin="round" d="M11 5L6 9H2v6h4l5 4V5zm11 4l-6 6m0-6l6 6" />
              ) : (
                <path strokeLinecap="round" strokeLinejoin="round" d="M11 5L6 9H2v6h4l5 4V5zm4.5 3.5a5 5 0 010 7m3-10a9 9 0 010 13" />
              )}
            </svg>
          </button>
          <input
            type="range"
            min={0}
            max={100}
            value={volume}
            onChange={(e) => handleVolumeChange(Number(e.target.value))}
            className="w-16 liquid-slider"
          />
          <button
            type="button"
            onClick={() => openSheet('sleepTimer')}
            className="px-2.5 py-1.5 rounded-full text-[11px] font-medium border bg-white/8 border-white/15 text-white/80 hover:text-white hover:bg-white/14 cursor-pointer active:scale-95 transition whitespace-nowrap"
            title="定时关闭"
          >
            定时
          </button>
          <button
            type="button"
            onClick={() => {
              setVinylStageOpen(true);
              setLyricView(false);
              setFullPlayerOpen(true);
            }}
            className="px-2.5 py-1.5 rounded-full text-[11px] font-semibold border bg-[#ff8c72]/16 border-[#ff9b7d]/35 text-[#ffd9cc] hover:bg-[#ff8c72]/28 cursor-pointer active:scale-95 transition whitespace-nowrap"
            title="打开彩胶唱片机"
          >
            彩胶
          </button>
          <button
            type="button"
            onClick={() => setQueueDrawerOpen((v) => !v)}
            className={`px-2.5 py-1.5 rounded-full text-[11px] font-medium border cursor-pointer active:scale-95 transition whitespace-nowrap ${
              queueDrawerOpen
                ? 'bg-white/22 border-white/40 text-white'
                : 'bg-white/8 border-white/15 text-white/80 hover:text-white hover:bg-white/14'
            }`}
            title="播放队列"
          >
            队列
          </button>
          <button
            type="button"
            onClick={() => {
              setVinylStageOpen(false);
              setFullPlayerOpen(true);
              setLyricView(true);
            }}
            className="w-8 h-8 rounded-full hover:bg-white/12 flex items-center justify-center text-white/80 hover:text-white cursor-pointer active:scale-90 transition shrink-0"
            title="全屏歌词舞台"
          >
            <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <path strokeLinecap="round" strokeLinejoin="round" d="M4 8V4h4M20 8V4h-4M4 16v4h4M20 16v4h-4" />
            </svg>
          </button>
        </div>
      </footer>

      {/* Shared Overlays & Modals (reused cleanly inside Desktop full viewport) */}
      <SearchOverlay />
      <DetailOverlay />
      <SettingsCenterOverlay onTriggerGlobalWpUpload={() => globalWpInputRef.current?.click()} />
      <FullPlayerStage />
      <LiquidSheet onTriggerStageWpUpload={() => stageWpInputRef.current?.click()} />
      <ListenTogetherDanmaku />
      <UpdateModal />
      <ListenTogetherInviteModal />
      <PartnerRemarkModal />
      <PlaylistCoverWallModal
        open={coverWallOpen}
        cacheKey={desktopLikedTracks.length > 0 ? 'liked:ALL' : 'desktop:queue'}
        title={desktopLikedTracks.length > 0 ? '我喜欢的音乐 · 封面墙' : '当前队列 · 封面墙'}
        tracks={desktopLikedTracks.length > 0 ? desktopLikedTracks : queue}
        onClose={() => setCoverWallOpen(false)}
      />
    </div>
  );
};
