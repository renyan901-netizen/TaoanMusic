import React, { useEffect, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { App as CapApp } from '@capacitor/app';
import { StatusBar, Style } from '@capacitor/status-bar';
import { useShallow } from 'zustand/react/shallow';
import { useThemeStore } from './store/useThemeStore';
import { useSourceStore } from './store/useSourceStore';
import { useLibraryStore } from './store/useLibraryStore';
import { usePlayerStore } from './store/usePlayerStore';
import { useLocalAuthStore } from './store/useLocalAuthStore';
import { useListenTogetherStore } from './store/useListenTogetherStore';
import { loadLxScriptIntoSandbox } from './core/lxSandbox';
import { maybeStartAutoSourceProbe } from './core/sourceProbe';
import { keepAlivePlatformSessions, loadDiscoveryTracks, syncBdAccountData, syncKgAccountData, syncTxAccountData, syncWyAccountData } from './core/providers';
import { AmbientWallpaper } from './components/glass/AmbientWallpaper';
import { ScrollCollapsibleDock } from './components/dock/ScrollCollapsibleDock';
import { FullPlayerStage } from './components/player/FullPlayerStage';
import { SearchOverlay } from './components/sheets/SearchOverlay';
import { DetailOverlay } from './components/sheets/DetailOverlay';
import { LiquidSheet } from './components/sheets/LiquidSheet';
import { SettingsCenterOverlay } from './components/sheets/SettingsCenterOverlay';
import { WelcomeAuthGate } from './components/sheets/WelcomeAuthGate';
import { LaunchSplash } from './components/glass/LaunchSplash';
import { ListenTogetherDanmaku } from './components/glass/ListenTogetherDanmaku';
import { UpdateModal } from './components/sheets/UpdateModal';
import { ListenTogetherInviteModal } from './components/sheets/ListenTogetherInviteModal';
import { PartnerRemarkModal } from './components/sheets/PartnerRemarkModal';
import { useUpdateStore } from './core/appUpdater';
import { initPromoBridge, isPromoEmbedMode } from './core/promoBridge';
import { listenTogether } from './core/listenTogether';
import { syncCurrentAccountWithCloud } from './core/cloudSync';
import { HomePage } from './pages/HomePage';
import { DiscoverPage } from './pages/DiscoverPage';
import { LibraryHubPage } from './pages/LibraryHubPage';
import { ProfilePage } from './pages/ProfilePage';

function readFileRawDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('读取图片失败'));
    reader.readAsDataURL(file);
  });
}

async function fileToDataUrl(file: File): Promise<string> {
  // Compress large mobile photos to max 1600px JPEG (~200KB) so IndexedDB & WebView apply them instantly
  if (file.size <= 360 * 1024) {
    return readFileRawDataUrl(file);
  }
  try {
    const objectUrl = URL.createObjectURL(file);
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error('图片解码失败'));
        el.src = objectUrl;
      });
      const maxEdge = 1600;
      const scale = Math.min(1, maxEdge / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
      const w = Math.max(1, Math.round((img.naturalWidth || 1) * scale));
      const h = Math.max(1, Math.round((img.naturalHeight || 1) * scale));
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) return readFileRawDataUrl(file);
      ctx.drawImage(img, 0, 0, w, h);
      const compressed = canvas.toDataURL('image/jpeg', 0.86);
      if (compressed && compressed.startsWith('data:image/')) {
        return compressed;
      }
    } finally {
      URL.revokeObjectURL(objectUrl);
    }
  } catch {
    // fallback to raw reader
  }
  return readFileRawDataUrl(file);
}

export default function App() {
  const promoMode = isPromoEmbedMode();

  useEffect(() => {
    if (!promoMode) return;
    return initPromoBridge();
  }, [promoMode]);

  const {
    aiThemeId,
    activeGlassStyle,
    glassTone,
    perfMode,
    hydrate: hydrateTheme,
    setGlobalWpCustomDataUrl,
    setStageWpCustomDataUrl,
  } = useThemeStore(
    useShallow((s) => ({
      aiThemeId: s.aiThemeId,
      activeGlassStyle: s.activeGlassStyle,
      glassTone: s.glassTone,
      perfMode: s.perfMode,
      hydrate: s.hydrate,
      setGlobalWpCustomDataUrl: s.setGlobalWpCustomDataUrl,
      setStageWpCustomDataUrl: s.setStageWpCustomDataUrl,
    }))
  );
  const { hydrate: hydrateSources, getActiveChannelInfo } = useSourceStore(
    useShallow((s) => ({
      hydrate: s.hydrate,
      getActiveChannelInfo: s.getActiveChannelInfo,
      activeSourceMode: s.activeSourceMode,
      activeOfficialId: s.activeOfficialId,
      lxSourcesLen: s.lxSources.length,
    }))
  );
  const { hydrate: hydrateLibrary, setHomeTracks } = useLibraryStore(
    useShallow((s) => ({
      hydrate: s.hydrate,
      setHomeTracks: s.setHomeTracks,
    }))
  );
  const hydratePlayer = usePlayerStore((s) => s.hydrate);
  const hydrateLocalAuth = useLocalAuthStore((s) => s.hydrate);
  const hydrateListenTogether = useListenTogetherStore((s) => s.hydrate);
  const ltConnected = useListenTogetherStore((s) => s.connected);
  const ltRoomCode = useListenTogetherStore((s) => s.roomCode);

  const {
    activeTab,
    isFullPlayerOpen,
    stageLandscape,
    setDockCollapsed,
    openSheet,
    closeSheet,
    toastMessage,
    toastAction,
    toastVisible,
    showToast,
    hideToast,
  } = usePlayerStore(
    useShallow((s) => ({
      activeTab: s.activeTab,
      isFullPlayerOpen: s.isFullPlayerOpen,
      stageLandscape: s.stageLandscape,
      setDockCollapsed: s.setDockCollapsed,
      openSheet: s.openSheet,
      closeSheet: s.closeSheet,
      toastMessage: s.toastMessage,
      toastAction: s.toastAction,
      toastVisible: s.toastVisible,
      showToast: s.showToast,
      hideToast: s.hideToast,
    }))
  );

  const [batchMode, setBatchMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [visitedTabs, setVisitedTabs] = useState<Set<number>>(() => new Set([0]));
  const [pullDist, setPullDist] = useState(0);
  const [homeRefreshing, setHomeRefreshing] = useState(false);
  const [topBarHidden, setTopBarHidden] = useState(false);
  const [homeOccluded, setHomeOccluded] = useState(false);
  const [playerVisualOpen, setPlayerVisualOpen] = useState(false);
  const topBarHiddenRef = useRef(false);

  // Orchestrate FullPlayer open/close with 1-frame Home pre-warm:
  // - Opening: FullPlayer slides up smoothly, then hides underlying Home after 460ms (ZERO background bleed-through!)
  // - Closing: Reveal Home FIRST while opaque FullPlayer still covers screen -> 1 RAF later start silky slide-down (ZERO stutter!)
  useEffect(() => {
    if (isFullPlayerOpen) {
      setPlayerVisualOpen(true);
      const timer = setTimeout(() => {
        setHomeOccluded(true);
      }, 460);
      return () => clearTimeout(timer);
    }
    setHomeOccluded(false);
    let raf2 = 0;
    const raf1 = requestAnimationFrame(() => {
      raf2 = requestAnimationFrame(() => {
        setPlayerVisualOpen(false);
      });
    });
    return () => {
      cancelAnimationFrame(raf1);
      if (raf2) cancelAnimationFrame(raf2);
    };
  }, [isFullPlayerOpen]);
  const pullStartYRef = useRef<number | null>(null);
  const pullDistRef = useRef(0);
  const prevTabRef = useRef<number>(0);
  const scrollPosByTabRef = useRef<Record<number, number>>({});
  const batchModeRef = useRef(false);
  batchModeRef.current = batchMode;

  useEffect(() => {
    setVisitedTabs((prev) => {
      if (prev.has(activeTab)) return prev;
      const next = new Set(prev);
      next.add(activeTab);
      return next;
    });
    // Preserve & restore per-tab scroll position so switching tabs never inherits another tab's scroll offset
    const el = scrollAreaRef.current;
    if (el && prevTabRef.current !== activeTab) {
      scrollPosByTabRef.current[prevTabRef.current] = el.scrollTop;
      const restoredTop = scrollPosByTabRef.current[activeTab] || 0;
      el.scrollTop = restoredTop;
      lastScrollTopRef.current = restoredTop;
      prevTabRef.current = activeTab;
      const shouldHideTop = restoredTop > 24;
      if (topBarHiddenRef.current !== shouldHideTop) {
        topBarHiddenRef.current = shouldHideTop;
        setTopBarHidden(shouldHideTop);
      }
    }
    if (activeTab !== 0 && batchModeRef.current) {
      setBatchMode(false);
      setSelectedIds(new Set());
    }
  }, [activeTab]);

  const scrollAreaRef = useRef<HTMLDivElement | null>(null);
  const lastScrollTopRef = useRef(0);
  const scrollAccumRef = useRef(0);
  const lastDockToggleAtRef = useRef(0);
  const globalWpInputRef = useRef<HTMLInputElement | null>(null);
  const stageWpInputRef = useRef<HTMLInputElement | null>(null);

  const channelInfo = getActiveChannelInfo();
  const isNative = Capacitor.isNativePlatform();

  // Sync Android StatusBar icon brightness with Pure White vs Dark themes
  useEffect(() => {
    if (!isNative) return;
    void StatusBar.setStyle({ style: aiThemeId === 'pure_white' ? Style.Light : Style.Dark }).catch(() => {});
  }, [isNative, aiThemeId]);

  // Bootstrap stores, LX sandbox, StatusBar, and Android Back button
  useEffect(() => {
    let mounted = true;
    const bootTimers: Array<ReturnType<typeof setTimeout>> = [];
    const schedule = (fn: () => void, ms: number) => {
      const id = setTimeout(() => {
        if (mounted) fn();
      }, ms);
      bootTimers.push(id);
    };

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

      // Pre-load active LX source script into sandbox (lightweight, needed for immediate play)
      const activeSrc = useSourceStore.getState().getActiveLxSource();
      if (activeSrc) {
        void loadLxScriptIntoSandbox(activeSrc);
      }

      // Defer heavy network syncs until AFTER LaunchSplash finishes (~1.95s) so splash SVG runs at locked 60fps!
      schedule(() => {
        void keepAlivePlatformSessions();
        listenTogether.connectLobby();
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
      }, 1950);

      // Silent online update check after launch settles (non-blocking)
      schedule(() => {
        void useUpdateStore.getState().checkForUpdates(false);
      }, 2800);

      // Silent source health auto-probe (runs automatically on launch when >6h expired or new sources added)
      schedule(() => {
        void maybeStartAutoSourceProbe();
      }, 3900);

      // Silent non-destructive cloud account sync (mobile <-> desktop roaming)
      schedule(() => {
        void syncCurrentAccountWithCloud();
      }, 4600);
    })();

    if (isNative) {
      void StatusBar.setOverlaysWebView({ overlay: true }).catch(() => {});
      void StatusBar.setBackgroundColor({ color: '#00000000' }).catch(() => {});
    }

    let backHandle: { remove: () => Promise<void> } | null = null;
    if (isNative) {
      void CapApp.addListener('backButton', () => {
        const p = usePlayerStore.getState();
        if (p.activeSheet) {
          p.closeSheet();
        } else if (p.isFullPlayerOpen) {
          if (p.stageZen) p.setStageZen(false);
          else p.setFullPlayerOpen(false);
        } else if (p.settingsOverlay) {
          p.closeSettingsOverlay();
        } else if (p.detailOverlay.open) {
          p.closeDetailOverlay();
        } else if (p.searchOpen) {
          p.setSearchOpen(false);
        } else if (batchModeRef.current) {
          setBatchMode(false);
          setSelectedIds(new Set());
        } else if (p.activeTab !== 0) {
          p.setActiveTab(0);
        } else {
          void CapApp.minimizeApp();
        }
      }).then((h) => {
        if (!mounted) {
          void h.remove();
        } else {
          backHandle = h;
        }
      });
    }

    const onVisSave = () => {
      if (document.visibilityState === 'hidden') {
        usePlayerStore.getState().persistSessionNow();
      } else if (document.visibilityState === 'visible') {
        void keepAlivePlatformSessions();
      }
    };
    document.addEventListener('visibilitychange', onVisSave);
    return () => {
      mounted = false;
      for (const id of bootTimers) clearTimeout(id);
      document.removeEventListener('visibilitychange', onVisSave);
      void backHandle?.remove();
    };
  }, [hydrateTheme, hydrateSources, hydrateLibrary, setHomeTracks, isNative]);

  const handleMainScroll = () => {
    if (batchMode) return;
    const el = scrollAreaRef.current;
    if (!el) return;
    const st = Math.max(0, el.scrollTop);
    const delta = st - lastScrollTopRef.current;
    lastScrollTopRef.current = st;

    // Top bar: smoothly dissolve on scroll down (>24px), only pop back when scrolled back to the top (<=14px)
    if (st <= 14 && topBarHiddenRef.current) {
      topBarHiddenRef.current = false;
      setTopBarHidden(false);
    } else if (st > 24 && !topBarHiddenRef.current) {
      topBarHiddenRef.current = true;
      setTopBarHidden(true);
    }

    // Ignore bottom overscroll bounce near the end of the scroll area
    const nearBottom = el.scrollHeight > el.clientHeight + 40 && st + el.clientHeight >= el.scrollHeight - 24;
    if (st <= 12) {
      scrollAccumRef.current = 0;
      if (usePlayerStore.getState().dockCollapsed) {
        lastDockToggleAtRef.current = Date.now();
        setDockCollapsed(false);
      }
      return;
    }
    if (nearBottom) return;

    // Accumulate directional scroll distance so micro-jitter never flips the dock mid-animation
    if ((delta > 0 && scrollAccumRef.current < 0) || (delta < 0 && scrollAccumRef.current > 0)) {
      scrollAccumRef.current = delta;
    } else {
      scrollAccumRef.current += delta;
    }

    const now = Date.now();
    if (now - lastDockToggleAtRef.current < 460) return;

    if (scrollAccumRef.current > 24 && st > 36) {
      scrollAccumRef.current = 0;
      if (!usePlayerStore.getState().dockCollapsed) {
        lastDockToggleAtRef.current = now;
        setDockCollapsed(true);
      }
    } else if (scrollAccumRef.current < -20) {
      scrollAccumRef.current = 0;
      if (usePlayerStore.getState().dockCollapsed) {
        lastDockToggleAtRef.current = now;
        setDockCollapsed(false);
      }
    }
  };

  const handleWallpaperUpload = async (target: 'global' | 'stage', e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const dataUrl = await fileToDataUrl(file);
      if (target === 'global') {
        await setGlobalWpCustomDataUrl(dataUrl);
        showToast('全局壁纸已生效，返回主页即可全屏查看');
      } else {
        await setStageWpCustomDataUrl(dataUrl);
        closeSheet();
        showToast('已应用并保存本地图片为歌词舞台壁纸');
      }
    } catch {
      showToast('壁纸图片读取失败');
    }
    e.target.value = '';
  };

  const handleHomePullRefresh = async () => {
    if (homeRefreshing) return;
    setHomeRefreshing(true);
    try {
      const [discRes] = await Promise.allSettled([
        loadDiscoveryTracks(),
        syncWyAccountData(),
        syncTxAccountData(),
      ]);
      if (discRes.status === 'fulfilled' && discRes.value.tracks.length > 0) {
        const prevTracks = useLibraryStore.getState().tracks;
        const prevCoverMap = new Map(prevTracks.filter((t) => t.coverUrl).map((t) => [t.id, t.coverUrl!]));
        const merged = discRes.value.tracks.map((t) =>
          t.coverUrl ? t : { ...t, coverUrl: prevCoverMap.get(t.id) }
        );
        setHomeTracks(merged);
      }
      // Retry ONLY failed/unloaded covers without unmounting already-loaded images
      window.dispatchEvent(new Event('tamusic:retry-covers'));
      showToast('已刷新首页推荐歌曲与封面图片');
    } catch {
      window.dispatchEvent(new Event('tamusic:retry-covers'));
      showToast('已重新拉取封面图片');
    } finally {
      setHomeRefreshing(false);
      setPullDist(0);
      pullDistRef.current = 0;
    }
  };

  const handleMainTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (activeTab !== 0 || homeRefreshing) {
      pullStartYRef.current = null;
      return;
    }
    const el = scrollAreaRef.current;
    if (el && el.scrollTop <= 2) {
      pullStartYRef.current = e.touches[0]?.clientY ?? null;
    } else {
      pullStartYRef.current = null;
    }
  };

  const handleMainTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    if (pullStartYRef.current === null || activeTab !== 0 || homeRefreshing) return;
    const el = scrollAreaRef.current;
    if (!el || el.scrollTop > 2) {
      pullStartYRef.current = null;
      if (pullDistRef.current !== 0) {
        pullDistRef.current = 0;
        setPullDist(0);
      }
      return;
    }
    const dy = (e.touches[0]?.clientY ?? 0) - pullStartYRef.current;
    if (dy > 8) {
      const damped = Math.min(84, (dy - 8) * 0.48);
      pullDistRef.current = damped;
      setPullDist(damped);
    } else if (pullDistRef.current !== 0) {
      pullDistRef.current = 0;
      setPullDist(0);
    }
  };

  const handleMainTouchEnd = () => {
    if (pullStartYRef.current === null) return;
    pullStartYRef.current = null;
    if (pullDistRef.current >= 48) {
      setPullDist(52);
      pullDistRef.current = 52;
      void handleHomePullRefresh();
    } else {
      pullDistRef.current = 0;
      setPullDist(0);
    }
  };

  return (
    <div
      className={`app-viewport ${isNative ? 'capacitor-native' : ''} ${
        activeGlassStyle === 'liquid' ? 'true-liquid-glass' : ''
      }`}
    >
      <main
        className={`phone-frame flex flex-col ${glassTone === 'obsidian' ? 'obsidian-glass' : ''} ${
          perfMode ? 'perf-mode' : ''
        } ${aiThemeId === 'pure_white' ? 'theme-pure-white' : ''} ${
          aiThemeId === 'pure_black' ? 'theme-pure-black' : ''
        } ${aiThemeId === 'starlight_blue' ? 'theme-starlight-blue' : ''}`}
      >
        {/* L1 Dynamic Aurora + Global Custom Wallpaper */}
        <AmbientWallpaper />

        {/* Hidden Image File Inputs for Dual Wallpaper Persistence */}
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

        {/* Floating Toast (high-contrast dark glass across all themes + upright rotated in landscape stage) */}
        <div
          className={`stage-dark-scope liquid-toast ${toastVisible ? 'show' : ''} ${toastAction ? 'has-action' : ''} ${
            isFullPlayerOpen && stageLandscape && typeof window !== 'undefined' && window.innerHeight > window.innerWidth
              ? 'toast-landscape'
              : ''
          }`}
        >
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

        {/* Underlying Home Shell (hidden from Chromium compositor while FullPlayer covers the screen -> ZERO bleed-through!
            Stays 100% static without scale/opacity re-compositing during player open/close for locked 60fps!) */}
        <div
          style={homeOccluded ? { visibility: 'hidden', pointerEvents: 'none' } : undefined}
          className="relative flex-1 min-h-0 flex flex-col"
        >
        {/* Sleek Floating Liquid Glass Top Bar (Xinggui brand mark + live source pill + downloads + theme) */}
        <div
          style={{
            paddingTop: 'calc(12px + var(--safe-top))',
            opacity: topBarHidden ? 0 : 1,
            transform: topBarHidden ? 'translate3d(0, -22px, 0) scale(0.96)' : 'translate3d(0, 0, 0) scale(1)',
            transition: 'opacity 0.52s ease, transform 0.62s cubic-bezier(0.22, 1, 0.36, 1)',
          }}
          className="absolute top-0 left-0 right-0 z-30 pointer-events-none px-4 pb-1.5 flex items-center justify-between gap-2"
        >
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={() => usePlayerStore.getState().setActiveTab(0)}
              className={`${
                topBarHidden ? 'pointer-events-none' : 'pointer-events-auto'
              } flex items-center gap-1.5 shrink-0 tap-spring-sm`}
              aria-label="Taoan 首页"
            >
              <svg className="w-[22px] h-[22px] shrink-0" style={{ color: 'var(--accent-xinggui)' }} viewBox="0 0 32 32" fill="none">
                <path
                  d="M3 18V8L9 13V22M15 24V6M21 22V13L28 8V18"
                  stroke="currentColor"
                  strokeWidth="3.4"
                  strokeLinejoin="round"
                  strokeLinecap="round"
                />
              </svg>
              <span className="text-[19px] font-extrabold italic tracking-tight text-white leading-none">
                Taoan
              </span>
            </button>

            {ltConnected && (
              <button
                onClick={() => openSheet('listenTogether')}
                className={`${
                  topBarHidden ? 'pointer-events-none' : 'pointer-events-auto'
                } h-8 px-2.5 rounded-full liquid-glass-pill flex items-center gap-1.5 shrink-0 tap-spring-sm`}
                title="一起听房间"
              >
                <span className="w-1.5 h-1.5 rounded-full bg-rose-400 animate-pulse shrink-0" />
                <span className="text-[11px] font-mono font-semibold text-white/95">{ltRoomCode}</span>
              </button>
            )}
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              onClick={() => openSheet('quickSource')}
              className={`${
                topBarHidden ? 'pointer-events-none' : 'pointer-events-auto'
              } h-8 px-2.5 rounded-full liquid-glass-pill flex items-center gap-1.5 shrink-0 tap-spring-sm`}
              title="当前音源状态"
            >
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 shadow-[0_0_6px_rgba(52,211,153,0.7)] shrink-0" />
              <span className="text-[11px] font-semibold text-white/95 whitespace-nowrap max-w-[78px] truncate">
                {channelInfo.shortName}
              </span>
            </button>

            <button
              onClick={() => openSheet('downloads')}
              className={`${
                topBarHidden ? 'pointer-events-none' : 'pointer-events-auto'
              } w-8 h-8 rounded-full liquid-glass-pill flex items-center justify-center shrink-0 tap-spring-sm`}
              aria-label="下载管理"
              title="下载管理"
            >
              <svg className="w-[15px] h-[15px] text-white/88" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1">
                <path strokeLinecap="round" strokeLinejoin="round" d="M12 3v12m0 0l-4-4m4 4l4-4M4 17v2a2 2 0 002 2h12a2 2 0 002-2v-2" />
              </svg>
            </button>

            <button
              onClick={() => openSheet('aiTheme')}
              className={`${
                topBarHidden ? 'pointer-events-none' : 'pointer-events-auto'
              } w-8 h-8 rounded-full liquid-glass-pill flex items-center justify-center shrink-0 tap-spring-sm`}
              aria-label="外观与壁纸"
              title="外观与壁纸"
            >
              <svg className="w-[15px] h-[15px] text-white/88" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <circle cx="13.5" cy="6.5" r=".7" fill="currentColor" />
                <circle cx="17.5" cy="10.5" r=".7" fill="currentColor" />
                <circle cx="8.5" cy="7.5" r=".7" fill="currentColor" />
                <circle cx="6.5" cy="12.5" r=".7" fill="currentColor" />
                <path d="M12 2C6.5 2 2 6.5 2 12s4.5 10 10 10c.93 0 1.65-.75 1.65-1.69 0-.44-.18-.84-.44-1.12-.29-.29-.44-.65-.44-1.13a1.64 1.64 0 011.67-1.67h2c3.05 0 5.56-2.5 5.56-5.55C22 6.01 17.46 2 12 2z" />
              </svg>
            </button>
          </div>
        </div>

        {/* Main Scrollable Content Area (Full-height under both floating top & bottom Liquid Glass bars!) */}
        <div
          ref={scrollAreaRef}
          onScroll={handleMainScroll}
          onTouchStart={handleMainTouchStart}
          onTouchMove={handleMainTouchMove}
          onTouchEnd={handleMainTouchEnd}
          onTouchCancel={handleMainTouchEnd}
          style={{ paddingTop: 'calc(66px + var(--safe-top))' }}
          className="relative z-10 flex-1 min-h-0 overflow-y-auto no-scrollbar smooth-scroll px-4 pb-36"
        >
          {/* Pull-to-Refresh Indicator (Home tab) */}
          {activeTab === 0 && (pullDist > 0 || homeRefreshing) && (
            <div
              style={{
                height: `${homeRefreshing ? 48 : Math.round(pullDist)}px`,
                transition: pullStartYRef.current === null ? 'height 0.28s cubic-bezier(0.22,1,0.36,1)' : 'none',
              }}
              className="flex items-center justify-center overflow-hidden"
            >
              <div className="px-3.5 py-1.5 rounded-full liquid-glass flex items-center gap-2 text-[11px] font-medium text-white/85">
                <svg
                  className={`w-3.5 h-3.5 text-sky-300 ${homeRefreshing ? 'animate-spin' : ''}`}
                  style={
                    !homeRefreshing
                      ? { transform: `rotate(${Math.min(180, pullDist * 3.5)}deg)`, transition: 'transform 60ms linear' }
                      : undefined
                  }
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.4"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15"
                  />
                </svg>
                <span>
                  {homeRefreshing
                    ? '正在刷新封面与推荐歌曲...'
                    : pullDist >= 48
                    ? '松手立即刷新'
                    : '下拉刷新封面与推荐'}
                </span>
              </div>
            </div>
          )}

          {visitedTabs.has(0) && (
            <div className={activeTab === 0 ? 'block' : 'hidden'}>
              <HomePage
                batchMode={batchMode}
                setBatchMode={setBatchMode}
                selectedIds={selectedIds}
                setSelectedIds={setSelectedIds}
              />
            </div>
          )}
          {visitedTabs.has(1) && (
            <div className={activeTab === 1 ? 'block' : 'hidden'}>
              <DiscoverPage />
            </div>
          )}
          {visitedTabs.has(2) && (
            <div className={activeTab === 2 ? 'block' : 'hidden'}>
              <LibraryHubPage />
            </div>
          )}
          {visitedTabs.has(3) && (
            <div className={activeTab === 3 ? 'block' : 'hidden'}>
              <ProfilePage />
            </div>
          )}
        </div>

        {/* Floating Collapsible Bottom Dock (truly floating over full-height scrollable content — zero bottom chin!) */}
        <ScrollCollapsibleDock hiddenByBatch={batchMode} />
        </div>

        {/* Global Search Overlay */}
        <SearchOverlay />

        {/* Secondary Playlist / Album Detail Overlay */}
        <DetailOverlay />

        {/* Settings Center Overlay (音源中心 + 视觉实验, opened from Profile gear button) */}
        <SettingsCenterOverlay onTriggerGlobalWpUpload={() => globalWpInputRef.current?.click()} />

        {/* Fullscreen Immersive Player Stage (above Search/Detail/Settings overlays so opening player from anywhere is always visible) */}
        <FullPlayerStage visualOpen={playerVisualOpen} />

        {/* Universal Liquid Glass Bottom Sheet (highest interactive modal layer) */}
        <LiquidSheet onTriggerStageWpUpload={() => stageWpInputRef.current?.click()} />

        {/* Listen Together Flying Danmaku & Quick Reply Bar */}
        <ListenTogetherDanmaku />

        {!promoMode && (
          <>
            {/* Online Update Modal (only active when user configures VITE_UPDATE_MANIFEST_URL) */}
            <UpdateModal />

            {/* Listen Together 1-Click Invite Popup */}
            <ListenTogetherInviteModal />

            {/* Listen Together Partner Remark Editor Modal */}
            <PartnerRemarkModal />

            {/* First-Launch Local Auth Gate (shown only when not logged in; never prompts again once remembered) */}
            <WelcomeAuthGate />

            {/* Liquid Glass Logo Launch Animation */}
            <LaunchSplash />
          </>
        )}
      </main>
    </div>
  );
}
