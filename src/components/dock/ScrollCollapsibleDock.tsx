import React, { useEffect, useRef, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { usePlayerStore } from '../../store/usePlayerStore';
import { useSourceStore } from '../../store/useSourceStore';
import { audioEngine } from '../../core/audioEngine';
import { ArtCover } from '../glass/ArtCover';

interface DockProps {
  hiddenByBatch?: boolean;
}

const TABS = [
  {
    label: '首页',
    icon: (
      <svg className="w-[18px] h-[18px]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
        <path strokeLinecap="round" strokeLinejoin="round" d="M3 10.5L12 3l9 7.5V20a1 1 0 01-1 1h-5.5v-6.5h-5V21H4a1 1 0 01-1-1v-9.5z" />
      </svg>
    ),
  },
  {
    label: '发现',
    icon: (
      <svg className="w-[18px] h-[18px]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
        <rect x="3" y="3" width="7" height="7" rx="1.8" />
        <rect x="14" y="3" width="7" height="7" rx="1.8" />
        <rect x="3" y="14" width="7" height="7" rx="1.8" />
        <rect x="14" y="14" width="7" height="7" rx="1.8" />
      </svg>
    ),
  },
  {
    label: '资料库',
    icon: (
      <svg className="w-[18px] h-[18px]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
        <path strokeLinecap="round" strokeLinejoin="round" d="M9 18V5l12-2v13" />
        <circle cx="6" cy="18" r="3" />
        <circle cx="18" cy="16" r="3" />
      </svg>
    ),
  },
  {
    label: '我的',
    icon: (
      <svg className="w-[18px] h-[18px]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z"
        />
      </svg>
    ),
  },
];

export const ScrollCollapsibleDock: React.FC<DockProps> = ({ hiddenByBatch }) => {
  const {
    queue,
    currentIndex,
    isPlaying,
    isResolving,
    currentTime,
    duration,
    activeTab,
    dockCollapsed,
    setActiveTab,
    setDockCollapsed,
    setFullPlayerOpen,
    setSearchOpen,
  } = usePlayerStore(
    useShallow((s) => ({
      queue: s.queue,
      currentIndex: s.currentIndex,
      isPlaying: s.isPlaying,
      isResolving: s.isResolving,
      currentTime: s.currentTime,
      duration: s.duration,
      activeTab: s.activeTab,
      dockCollapsed: s.dockCollapsed,
      setActiveTab: s.setActiveTab,
      setDockCollapsed: s.setDockCollapsed,
      setFullPlayerOpen: s.setFullPlayerOpen,
      setSearchOpen: s.setSearchOpen,
    }))
  );

  const { getActiveChannelInfo } = useSourceStore();
  const channelInfo = getActiveChannelInfo();
  const track = queue[currentIndex] || queue[0];
  const pct = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;
  const safeTabIdx = Math.max(0, Math.min(activeTab, TABS.length - 1));

  // Zero-rerender 120fps GPU tactile drag-to-switch with sleek iOS 26 horizontal liquid-glass pill physics
  const navRef = useRef<HTMLElement | null>(null);
  const indicatorRef = useRef<HTMLDivElement | null>(null);
  const navMetricsRef = useRef<{ left: number; innerWidth: number; slotWidth: number } | null>(null);
  const pointerDownRef = useRef(false);
  const hasDraggedRef = useRef(false);
  const startXRef = useRef(0);
  const lastClientXRef = useRef(0);
  const lastMoveTsRef = useRef(0);
  const settleTimerRef = useRef<number | null>(null);
  const lastHapticIdxRef = useRef(safeTabIdx);
  const dragLeftPxRef = useRef(0);
  const [isPressing, setIsPressing] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [hoverIdx, setHoverIdx] = useState(safeTabIdx);
  const isLensActive = (isPressing || isDragging) && !dockCollapsed;

  // MiniPlayer tactile swipe gesture (swipe left/right to skip track, swipe up to open full player!)
  const [miniDragX, setMiniDragX] = useState(0);
  const miniSwipeRef = useRef<{ active: boolean; pointerId: number; x: number; y: number; moved: boolean }>({
    active: false,
    pointerId: -1,
    x: 0,
    y: 0,
    moved: false,
  });

  const handleMiniPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement)?.closest('button')) return;
    miniSwipeRef.current = { active: true, pointerId: e.pointerId, x: e.clientX, y: e.clientY, moved: false };
    setMiniDragX(0);
  };

  const handleMiniPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const s = miniSwipeRef.current;
    if (!s.active || s.pointerId !== e.pointerId) return;
    const dx = e.clientX - s.x;
    const dy = e.clientY - s.y;
    if (!s.moved && (Math.abs(dx) > 10 || Math.abs(dy) > 10)) {
      s.moved = true;
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // ignore
      }
    }
    if (s.moved && Math.abs(dx) >= Math.abs(dy)) {
      const damped = Math.max(-28, Math.min(28, dx * 0.35));
      setMiniDragX(damped);
    }
  };

  const handleMiniPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const s = miniSwipeRef.current;
    if (!s.active || s.pointerId !== e.pointerId) return;
    s.active = false;
    setMiniDragX(0);
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // ignore
    }
    const dx = e.clientX - s.x;
    const dy = e.clientY - s.y;
    if (Math.abs(dx) > 36 && Math.abs(dx) > Math.abs(dy)) {
      s.moved = true;
      if (dx < 0) void audioEngine.next();
      else void audioEngine.prev();
    } else if (dy < -32 && Math.abs(dy) > Math.abs(dx)) {
      s.moved = true;
      setFullPlayerOpen(true);
    }
  };

  const handleMiniPointerCancel = () => {
    miniSwipeRef.current.active = false;
    miniSwipeRef.current.moved = false;
    setMiniDragX(0);
  };

  const ringDeg = Math.round((pct / 100) * 360);

  // Always reset drag state cleanly if dock collapses mid-interaction
  useEffect(() => {
    if (dockCollapsed) {
      pointerDownRef.current = false;
      hasDraggedRef.current = false;
      navMetricsRef.current = null;
      if (settleTimerRef.current) {
        window.clearTimeout(settleTimerRef.current);
        settleTimerRef.current = null;
      }
      setIsPressing(false);
      setIsDragging(false);
    }
  }, [dockCollapsed]);

  useEffect(() => {
    return () => {
      if (settleTimerRef.current) {
        window.clearTimeout(settleTimerRef.current);
      }
    };
  }, []);

  const measureNav = () => {
    const navEl = navRef.current;
    if (!navEl) return null;
    const rect = navEl.getBoundingClientRect();
    const pad = 5;
    const innerWidth = Math.max(1, rect.width - pad * 2);
    const slotWidth = innerWidth / TABS.length;
    const m = { left: rect.left + pad, innerWidth, slotWidth };
    navMetricsRef.current = m;
    return m;
  };

  const getTabIdxFromClientX = (clientX: number): { idx: number; clampedLeftPx: number } | null => {
    const m = navMetricsRef.current || measureNav();
    if (!m) return null;
    const relX = Math.max(0, Math.min(m.innerWidth, clientX - m.left));
    const clampedLeftPx = Math.max(0, Math.min(m.innerWidth - m.slotWidth, relX - m.slotWidth / 2));
    const idx = Math.max(0, Math.min(TABS.length - 1, Math.floor((relX / m.innerWidth) * TABS.length)));
    return { idx, clampedLeftPx };
  };

  const updateDragFromClientX = (clientX: number) => {
    const res = getTabIdxFromClientX(clientX);
    if (!res) return;
    const { idx, clampedLeftPx } = res;
    dragLeftPxRef.current = clampedLeftPx;

    // Velocity-driven elastic jelly stretch: elongates horizontally when scrubbing fast, plumps back when paused
    const now = performance.now();
    const dt = Math.max(4, now - (lastMoveTsRef.current || now - 16));
    const vx = (clientX - lastClientXRef.current) / dt; // px/ms
    lastClientXRef.current = clientX;
    lastMoveTsRef.current = now;
    const speed = Math.min(1.5, Math.abs(vx));
    const scaleX = 1.16 + speed * 0.08;
    const scaleY = 1.18 - speed * 0.05;

    // Direct GPU DOM write — ZERO React re-renders during finger movement (true 120fps on Android & iOS!)
    if (indicatorRef.current) {
      indicatorRef.current.style.transform = `translate3d(${clampedLeftPx}px, 0, 0) scale(${scaleX.toFixed(3)}, ${scaleY.toFixed(3)})`;
    }

    // Gently settle back to sleek horizontal crystal pill if finger pauses while still pressed
    if (settleTimerRef.current) window.clearTimeout(settleTimerRef.current);
    settleTimerRef.current = window.setTimeout(() => {
      if (pointerDownRef.current && indicatorRef.current) {
        indicatorRef.current.style.transform = `translate3d(${dragLeftPxRef.current}px, 0, 0) scale(1.16, 1.18)`;
      }
    }, 85);

    if (idx !== lastHapticIdxRef.current) {
      lastHapticIdxRef.current = idx;
      setHoverIdx(idx);
      if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        try {
          navigator.vibrate(8);
        } catch {
          // ignore
        }
      }
    }
  };

  const handleNavPointerDown = (e: React.PointerEvent<HTMLElement>) => {
    if (dockCollapsed) {
      setDockCollapsed(false);
      return;
    }
    pointerDownRef.current = true;
    hasDraggedRef.current = false;
    startXRef.current = e.clientX;
    lastClientXRef.current = e.clientX;
    lastMoveTsRef.current = performance.now();
    const m = measureNav();
    const hit = getTabIdxFromClientX(e.clientX);
    const initIdx = hit ? hit.idx : safeTabIdx;
    lastHapticIdxRef.current = initIdx;
    dragLeftPxRef.current = m ? initIdx * m.slotWidth : 0;
    setHoverIdx(initIdx);
    setIsPressing(true);
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // ignore
    }
  };

  const handleNavPointerMove = (e: React.PointerEvent<HTMLElement>) => {
    if (!pointerDownRef.current) return;
    if (!hasDraggedRef.current) {
      if (Math.abs(e.clientX - startXRef.current) < 5) return;
      hasDraggedRef.current = true;
      setIsDragging(true);
      setHoverIdx(lastHapticIdxRef.current);
    }
    updateDragFromClientX(e.clientX);
  };

  const handleNavPointerEnd = (e: React.PointerEvent<HTMLElement>) => {
    if (!pointerDownRef.current) return;
    pointerDownRef.current = false;
    const wasDrag = hasDraggedRef.current;
    hasDraggedRef.current = false;
    if (settleTimerRef.current) {
      window.clearTimeout(settleTimerRef.current);
      settleTimerRef.current = null;
    }
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // ignore
    }
    setIsPressing(false);
    if (wasDrag) {
      const finalIdx = lastHapticIdxRef.current;
      navMetricsRef.current = null;
      setIsDragging(false);
      if (finalIdx !== safeTabIdx) {
        setActiveTab(finalIdx);
      } else if (indicatorRef.current) {
        // Elastic spring back to snug resting pill
        indicatorRef.current.style.transform = `translate3d(${safeTabIdx * 100}%, 0, 0) scale(1, 1)`;
      }
    } else {
      // Clean single tap: glide smoothly into target tab
      const hit = getTabIdxFromClientX(e.clientX);
      navMetricsRef.current = null;
      if (hit && hit.idx !== safeTabIdx) {
        setActiveTab(hit.idx);
      } else if (indicatorRef.current) {
        indicatorRef.current.style.transform = `translate3d(${safeTabIdx * 100}%, 0, 0) scale(1, 1)`;
      }
    }
  };

  const handleNavPointerCancel = (e: React.PointerEvent<HTMLElement>) => {
    if (!pointerDownRef.current) return;
    pointerDownRef.current = false;
    hasDraggedRef.current = false;
    navMetricsRef.current = null;
    if (settleTimerRef.current) {
      window.clearTimeout(settleTimerRef.current);
      settleTimerRef.current = null;
    }
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // ignore
    }
    setIsPressing(false);
    setIsDragging(false);
    if (indicatorRef.current) {
      indicatorRef.current.style.transform = `translate3d(${safeTabIdx * 100}%, 0, 0) scale(1, 1)`;
    }
  };

  return (
    <div
      style={{
        bottom: 'calc(16px + var(--safe-bottom))',
        height: '124px',
        opacity: hiddenByBatch ? 0 : 1,
        pointerEvents: hiddenByBatch ? 'none' : undefined,
      }}
      className={`absolute left-3.5 right-3.5 z-30 pointer-events-none transition-opacity duration-300 ${
        dockCollapsed ? 'dock-collapsed' : ''
      }`}
    >
      {/* 1. Expanded Floating Liquid Glass MiniPlayer (Xinggui circular conic progress ring + tactile swipe-to-skip) */}
      <div
        onPointerDown={handleMiniPointerDown}
        onPointerMove={handleMiniPointerMove}
        onPointerUp={handleMiniPointerUp}
        onPointerCancel={handleMiniPointerCancel}
        style={{ touchAction: 'none' }}
        className="floating-mini-player-expanded liquid-glass-pill overflow-hidden flex items-center px-2.5 gap-2"
      >
        <div
          onClick={() => {
            if (miniSwipeRef.current.moved) {
              miniSwipeRef.current.moved = false;
              return;
            }
            setFullPlayerOpen(true);
          }}
          style={{
            transform: miniDragX !== 0 ? `translate3d(${miniDragX.toFixed(1)}px, 0, 0)` : 'translate3d(0, 0, 0)',
            transition: miniDragX !== 0 ? 'none' : 'transform 260ms cubic-bezier(0.22, 1, 0.36, 1)',
          }}
          className="flex items-center gap-2.5 flex-1 min-w-0 cursor-pointer"
        >
          <div
            className="xinggui-progress-ring w-[40px] h-[40px]"
            style={{
              background: `conic-gradient(var(--accent-xinggui, #ff886e) ${ringDeg}deg, rgba(255,255,255,0.16) 0deg)`,
            }}
          >
            <div
              className={`w-full h-full rounded-full overflow-hidden border-[1.5px] border-black/35 vinyl-spinning ${
                isPlaying ? '' : 'vinyl-paused'
              }`}
            >
              <ArtCover colors={track.colors} coverUrl={track.coverUrl} seed={currentIndex + 1} />
            </div>
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-[12.5px] font-semibold text-white truncate leading-tight">{track.title}</div>
            <div className="text-[10px] text-white/65 truncate mt-0.5">
              {isResolving
                ? `${track.artist} · ${channelInfo.shortName}解析中...`
                : `${track.artist} · ${track.resolvedBy || channelInfo.shortName}`}
            </div>
          </div>
        </div>

        <div className="flex items-center shrink-0">
          <button
            onClick={(e) => {
              e.stopPropagation();
              audioEngine.prev();
            }}
            className="w-[30px] h-8 rounded-full flex items-center justify-center text-white/85 tap-spring-sm"
            aria-label="上一首"
          >
            <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" fill="currentColor">
              <path d="M6 6h2v12H6zm3.5 6l8.5 6V6z" />
            </svg>
          </button>
          <button
            onClick={(e) => {
              e.stopPropagation();
              audioEngine.togglePlay();
            }}
            className="w-9 h-9 rounded-full flex items-center justify-center tap-spring-sm bg-white/15 border border-white/25"
            aria-label="播放/暂停"
          >
            {isPlaying ? (
              <svg className="w-4 h-4 text-white" viewBox="0 0 24 24" fill="currentColor">
                <path d="M6 5h4v14H6zm8 0h4v14h-4z" />
              </svg>
            ) : (
              <svg className="w-4 h-4 text-white translate-x-[1px]" viewBox="0 0 24 24" fill="currentColor">
                <path d="M8 5v14l11-7z" />
              </svg>
            )}
          </button>
          <button
            onClick={(e) => {
              e.stopPropagation();
              audioEngine.next();
            }}
            className="w-[30px] h-8 rounded-full flex items-center justify-center text-white/85 tap-spring-sm"
            aria-label="下一首"
          >
            <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" fill="currentColor">
              <path d="M6 18l8.5-6L6 6v12zM16 6v12h2V6h-2z" />
            </svg>
          </button>
        </div>
      </div>

      {/* 2. Compact Center MiniPlayer (Xinggui circular conic progress ring + swipe-to-skip) */}
      <div
        onPointerDown={handleMiniPointerDown}
        onPointerUp={handleMiniPointerUp}
        onPointerCancel={() => {
          miniSwipeRef.current.active = false;
        }}
        className="floating-mini-player-compact liquid-glass-pill overflow-hidden flex items-center px-2.5 gap-2"
      >
        <div
          onClick={() => {
            if (miniSwipeRef.current.moved) {
              miniSwipeRef.current.moved = false;
              return;
            }
            setFullPlayerOpen(true);
          }}
          className="flex items-center gap-2 flex-1 min-w-0 cursor-pointer"
        >
          <div
            className="xinggui-progress-ring w-[38px] h-[38px]"
            style={{
              background: `conic-gradient(var(--accent-xinggui, #ff886e) ${ringDeg}deg, rgba(255,255,255,0.16) 0deg)`,
            }}
          >
            <div
              className={`w-full h-full rounded-full overflow-hidden border-[1.5px] border-black/35 vinyl-spinning ${
                isPlaying ? '' : 'vinyl-paused'
              }`}
            >
              <ArtCover colors={track.colors} coverUrl={track.coverUrl} seed={currentIndex + 1} />
            </div>
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-[12.5px] font-semibold text-white truncate leading-tight">{track.title}</div>
            <div className="text-[10px] text-white/65 truncate mt-0.5">{track.artist}</div>
          </div>
        </div>

        <button
          onClick={(e) => {
            e.stopPropagation();
            audioEngine.togglePlay();
          }}
          className="w-9 h-9 rounded-full flex items-center justify-center tap-spring-sm shrink-0"
          aria-label="播放/暂停"
        >
          {isPlaying ? (
            <svg className="w-4 h-4 text-white" viewBox="0 0 24 24" fill="currentColor">
              <path d="M6 5h4v14H6zm8 0h4v14h-4z" />
            </svg>
          ) : (
            <svg className="w-4 h-4 text-white translate-x-[1px]" viewBox="0 0 24 24" fill="currentColor">
              <path d="M8 5v14l11-7z" />
            </svg>
          )}
        </button>
      </div>

      {/* 3. Bottom Row: Expanded 4-Tab Nav Pill + Collapsed 54px Nav Orb + Anchored Search Orb */}
      <div className="absolute bottom-0 left-0 right-0 h-[58px] pointer-events-none">
        <nav
          ref={navRef}
          onPointerDown={handleNavPointerDown}
          onPointerMove={handleNavPointerMove}
          onPointerUp={handleNavPointerEnd}
          onPointerCancel={handleNavPointerCancel}
          style={{ touchAction: 'none' }}
          className={`floating-nav-pill rounded-full liquid-glass-pill flex items-center select-none ${
            dockCollapsed ? 'overflow-hidden' : 'overflow-visible'
          }`}
        >
          <div
            ref={indicatorRef}
            className={`dock-indicator ${isLensActive ? 'is-lens-active' : ''} ${
              isDragging && !dockCollapsed ? 'is-dragging' : ''
            }`}
            style={
              dockCollapsed
                ? { transform: 'translate3d(0, 0, 0) scale(1, 1)' }
                : isDragging
                ? { transform: `translate3d(${dragLeftPxRef.current}px, 0, 0) scale(1.16, 1.18)` }
                : isPressing
                ? { transform: `translate3d(${hoverIdx * 100}%, 0, 0) scale(1.16, 1.18)` }
                : { transform: `translate3d(${safeTabIdx * 100}%, 0, 0) scale(1, 1)` }
            }
          />
          {TABS.map((tab, idx) => {
            const isSelected = isLensActive ? hoverIdx === idx : safeTabIdx === idx;
            const isLensMagnified = isLensActive && hoverIdx === idx;
            // Subtle, crisp optical magnification on the active tab under the crystal glass pill
            const tabScale = isLensMagnified ? 'scale(1.10)' : isSelected && !dockCollapsed ? 'scale(1.03)' : 'scale(1)';
            return (
              <button
                key={tab.label}
                type="button"
                style={{
                  transform: tabScale,
                  ...(isSelected ? { color: 'var(--accent-xinggui, #ff886e)' } : {}),
                }}
                className={`dock-tab-btn relative z-10 h-full flex flex-col items-center justify-center gap-0.5 whitespace-nowrap ${
                  isSelected ? '' : 'text-white/65'
                }`}
              >
                {tab.icon}
                <span className={`text-[9.5px] ${isSelected ? 'font-bold' : 'font-medium'}`}>{tab.label}</span>
              </button>
            );
          })}
        </nav>

        {/* Collapsed Left 54px Circular Nav Orb (tap to expand dock) */}
        <button
          type="button"
          onClick={() => setDockCollapsed(false)}
          style={{ color: 'var(--accent-xinggui, #ff886e)' }}
          className="floating-nav-orb liquid-glass-pill flex items-center justify-center tap-spring-sm"
          aria-label="展开导航栏"
        >
          {TABS[safeTabIdx].icon}
        </button>

        {/* Persistent Right: Separate Circular Liquid Glass Search Button */}
        <button
          onClick={() => setSearchOpen(true)}
          className="floating-search-orb pointer-events-auto rounded-full liquid-glass-pill shrink-0 flex items-center justify-center text-white/90 tap-spring-sm"
          aria-label="搜索歌曲"
          title="全网聚合搜索"
        >
          <svg className="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
            <circle cx="11" cy="11" r="7" />
            <path strokeLinecap="round" d="M20 20l-3.5-3.5" />
          </svg>
        </button>
      </div>
    </div>
  );
};
