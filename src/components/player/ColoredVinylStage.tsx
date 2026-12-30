import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { ArtCover } from '../glass/ArtCover';
import { audioEngine } from '../../core/audioEngine';
import { useRotatedScroll } from '../../core/useRotatedScroll';
import { usePlayerStore } from '../../store/usePlayerStore';
import { formatTime } from '../../core/presets';
import type { UnifiedTrack } from '../../types/music';

type VinylTab = 'shelf' | 'turntable' | 'tracks';
type VinylMaterialId = 'cover' | 'obsidian' | 'frost' | 'amber' | 'sapphire' | 'marble';
type ShelfMotionStyleId = 'coverflow' | 'fan' | 'crate' | 'peek' | 'prism';

interface ShelfMotionPreset {
  id: ShelfMotionStyleId;
  label: string;
}

const SHELF_STYLE_STORAGE_KEY = 'tamusic_shelf_style_v1';

const SHELF_MOTION_STYLES: ShelfMotionPreset[] = [
  { id: 'coverflow', label: '黑胶架' },
  { id: 'fan', label: '扇形轮' },
  { id: 'crate', label: '唱片箱' },
  { id: 'peek', label: '抽碟流光' },
  { id: 'prism', label: '棱镜波' },
];

function readSavedShelfStyle(): ShelfMotionStyleId {
  try {
    const raw = localStorage.getItem(SHELF_STYLE_STORAGE_KEY) as ShelfMotionStyleId | null;
    if (raw && SHELF_MOTION_STYLES.some((s) => s.id === raw)) return raw;
  } catch {
    // ignore storage errors
  }
  return 'coverflow';
}

interface VinylMaterialPreset {
  id: VinylMaterialId;
  label: string;
  swatchStyle: (c0: string, c1: string) => React.CSSProperties;
  discBodyStyle: (c0: string, c1: string, c2: string) => React.CSSProperties;
  grooveStroke: string;
  grooveOpacity: number;
  sheenOpacity: number;
  rimColor: string;
  deadWaxTint: string;
}

const VINYL_MATERIAL_STORAGE_KEY = 'tamusic_vinyl_material_v1';

const VINYL_MATERIALS: VinylMaterialPreset[] = [
  {
    id: 'cover',
    label: '随封面彩胶',
    swatchStyle: (c0, c1) => ({
      background: `linear-gradient(135deg, ${c0}, ${c1})`,
    }),
    discBodyStyle: (c0, c1, c2) => ({
      background: `radial-gradient(circle at 35% 30%, rgba(255,255,255,0.28) 0%, transparent 44%), radial-gradient(circle at 72% 74%, ${c2}aa 0%, transparent 56%), linear-gradient(140deg, ${c0}d4 0%, ${c1}c2 55%, ${c0}b8 100%)`,
    }),
    grooveStroke: 'rgba(255,255,255,0.34)',
    grooveOpacity: 0.52,
    sheenOpacity: 0.62,
    rimColor: 'rgba(255,255,255,0.44)',
    deadWaxTint: 'rgba(255,255,255,0.12)',
  },
  {
    id: 'obsidian',
    label: '曜石黑胶',
    swatchStyle: () => ({
      background: 'radial-gradient(circle at 35% 35%, #475569 0%, #090b10 72%)',
    }),
    discBodyStyle: () => ({
      background:
        'radial-gradient(circle at 34% 30%, rgba(255,255,255,0.12) 0%, rgba(18,20,26,0.94) 46%, rgba(7,9,13,0.98) 100%)',
    }),
    grooveStroke: 'rgba(255,255,255,0.26)',
    grooveOpacity: 0.58,
    sheenOpacity: 0.48,
    rimColor: 'rgba(255,255,255,0.24)',
    deadWaxTint: 'rgba(255,255,255,0.06)',
  },
  {
    id: 'frost',
    label: '冰透白胶',
    swatchStyle: () => ({
      background: 'linear-gradient(135deg, #ffffff 0%, #cbd5e1 100%)',
    }),
    discBodyStyle: () => ({
      background:
        'radial-gradient(circle at 32% 28%, rgba(255,255,255,0.94) 0%, rgba(232,238,246,0.78) 54%, rgba(192,204,220,0.72) 100%)',
    }),
    grooveStroke: 'rgba(15,23,42,0.16)',
    grooveOpacity: 0.5,
    sheenOpacity: 0.68,
    rimColor: 'rgba(255,255,255,0.72)',
    deadWaxTint: 'rgba(255,255,255,0.28)',
  },
  {
    id: 'amber',
    label: '琥珀金胶',
    swatchStyle: () => ({
      background: 'linear-gradient(135deg, #fde68a 0%, #d97706 100%)',
    }),
    discBodyStyle: () => ({
      background:
        'radial-gradient(circle at 32% 28%, rgba(254,243,199,0.65) 0%, rgba(245,158,11,0.8) 50%, rgba(146,64,14,0.86) 100%)',
    }),
    grooveStroke: 'rgba(255,251,235,0.36)',
    grooveOpacity: 0.52,
    sheenOpacity: 0.6,
    rimColor: 'rgba(253,230,138,0.58)',
    deadWaxTint: 'rgba(254,243,199,0.16)',
  },
  {
    id: 'sapphire',
    label: '宝石蓝紫',
    swatchStyle: () => ({
      background: 'linear-gradient(135deg, #a5b4fc 0%, #4f46e5 54%, #1e1b4b 100%)',
    }),
    discBodyStyle: () => ({
      background:
        'radial-gradient(circle at 30% 26%, rgba(199,210,254,0.52) 0%, rgba(99,102,241,0.78) 48%, rgba(30,27,75,0.9) 100%)',
    }),
    grooveStroke: 'rgba(224,231,255,0.34)',
    grooveOpacity: 0.54,
    sheenOpacity: 0.6,
    rimColor: 'rgba(199,210,254,0.48)',
    deadWaxTint: 'rgba(199,210,254,0.14)',
  },
  {
    id: 'marble',
    label: '流彩晕染',
    swatchStyle: (c0, c1) => ({
      background: `conic-gradient(from 40deg, ${c0}, #f472b6, #38bdf8, ${c1}, ${c0})`,
    }),
    discBodyStyle: (c0, c1, c2) => ({
      background: `radial-gradient(circle at 68% 32%, rgba(255,255,255,0.28) 0%, transparent 40%), conic-gradient(from 25deg at 50% 50%, ${c0}d4 0deg, ${c1}c4 85deg, rgba(244,114,182,0.82) 175deg, rgba(56,189,248,0.78) 255deg, ${c2}d4 315deg, ${c0}d4 360deg)`,
    }),
    grooveStroke: 'rgba(255,255,255,0.32)',
    grooveOpacity: 0.48,
    sheenOpacity: 0.64,
    rimColor: 'rgba(255,255,255,0.52)',
    deadWaxTint: 'rgba(255,255,255,0.14)',
  },
];

// Concentric LP groove radii (with authentic multi-track quiet bands between songs!)
const LP_GROOVE_RADII: number[] = (() => {
  const list: number[] = [];
  for (let r = 46; r <= 94; r += 1.65) {
    // Authentic narrow track-separator bands at r ~ 60, 74, 86
    if ((r > 59.2 && r < 61.2) || (r > 73.2 && r < 75.0) || (r > 85.4 && r < 86.9)) {
      continue;
    }
    list.push(Number(r.toFixed(2)));
  }
  return list;
})();

function readSavedMaterial(): VinylMaterialId {
  try {
    const raw = localStorage.getItem(VINYL_MATERIAL_STORAGE_KEY) as VinylMaterialId | null;
    if (raw && VINYL_MATERIALS.some((m) => m.id === raw)) return raw;
  } catch {
    // ignore storage errors
  }
  return 'cover';
}

function truncateLabelText(text: string, maxChars: number): string {
  const clean = (text || '').trim();
  if (clean.length <= maxChars) return clean;
  return `${clean.slice(0, maxChars - 1)}…`;
}

export interface ColoredVinylStageProps {
  track: UnifiedTrack;
  queue: UnifiedTrack[];
  currentIndex: number;
  isPlaying: boolean;
  isResolving: boolean;
  isPlayerVisible?: boolean;
  currentTime: number;
  duration: number;
  prevLyricLine?: string;
  currentLyricLine: string;
  nextLyricLine?: string;
  stageW: number;
  stageH: number;
  isLandscape: boolean;
  isCssRotated: boolean;
  onCollapse: () => void;
  onExitVinylStage: () => void;
  onToggleLandscape: () => void;
  onShowToast: (msg: string) => void;
}

export const ColoredVinylStage: React.FC<ColoredVinylStageProps> = ({
  track,
  queue,
  currentIndex,
  isPlaying,
  isResolving,
  isPlayerVisible = true,
  currentTime,
  duration,
  prevLyricLine = '',
  currentLyricLine,
  nextLyricLine = '',
  stageW,
  stageH,
  isLandscape,
  isCssRotated,
  onCollapse,
  onExitVinylStage,
  onToggleLandscape,
  onShowToast,
}) => {
  const uid = useId().replace(/:/g, '');
  const [activeTab, setActiveTab] = useState<VinylTab>('turntable');
  const [materialId, setMaterialId] = useState<VinylMaterialId>(readSavedMaterial);
  const [shelfMotionStyle, setShelfMotionStyle] = useState<ShelfMotionStyleId>(readSavedShelfStyle);
  const [showFloatingLyric, setShowFloatingLyric] = useState(false);
  const [pageVisible, setPageVisible] = useState(
    () => (typeof document === 'undefined' ? true : !document.hidden)
  );
  const [scrubbingPct, setScrubbingPct] = useState<number | null>(null);

  // Unified Android/iOS Foreground Resume Guard:
  // Suspend CSS spin immediately on background; on foreground return, wait for 2 clean RAF frames
  // + short settle so Chromium has painted a healthy EGL surface frame before resuming spin.
  useEffect(() => {
    let resumeTimer: ReturnType<typeof setTimeout> | null = null;
    let raf1 = 0;
    let raf2 = 0;
    const cancelPending = () => {
      if (resumeTimer) {
        clearTimeout(resumeTimer);
        resumeTimer = null;
      }
      if (raf1) {
        cancelAnimationFrame(raf1);
        raf1 = 0;
      }
      if (raf2) {
        cancelAnimationFrame(raf2);
        raf2 = 0;
      }
    };
    const scheduleResume = () => {
      cancelPending();
      raf1 = requestAnimationFrame(() => {
        raf1 = 0;
        raf2 = requestAnimationFrame(() => {
          raf2 = 0;
          resumeTimer = setTimeout(() => {
            resumeTimer = null;
            if (!document.hidden) setPageVisible(true);
          }, 80);
        });
      });
    };
    const onVisChange = () => {
      if (document.hidden) {
        cancelPending();
        setPageVisible(false);
      } else {
        scheduleResume();
      }
    };
    document.addEventListener('visibilitychange', onVisChange);
    return () => {
      document.removeEventListener('visibilitychange', onVisChange);
      cancelPending();
    };
  }, []);
  const scrubTrackRef = useRef<HTMLDivElement | null>(null);
  const scrubActiveRef = useRef(false);

  // Smooth animated drag-to-reorder state for 曲目 tab (axis-aware for 90°-rotated landscape!)
  const [queueDragState, setQueueDragState] = useState<{
    fromIdx: number;
    overIdx: number;
    offsetPx: number;
    rowStepPx: number;
  } | null>(null);
  const queueDragRef = useRef<{
    active: boolean;
    pointerId: number;
    fromIdx: number;
    overIdx: number;
    startAxis: number;
    startScrollTop: number;
    rowStepPx: number;
  }>({
    active: false,
    pointerId: -1,
    fromIdx: -1,
    overIdx: -1,
    startAxis: 0,
    startScrollTop: 0,
    rowStepPx: 56,
  });

  // 3D CoverFlow Shelf state (unified 60fps fluid physics for touch-drag, fast-flick inertia & gravity tilt!)
  const [shelfIndex, setShelfIndex] = useState(currentIndex);
  const [shelfChromeHidden, setShelfChromeHidden] = useState(false);
  const [physicsWakeTick, setPhysicsWakeTick] = useState(0);
  const shelfSuppressClickUntilRef = useRef(0);
  const shelfDragRef = useRef<{
    active: boolean;
    startAxis: number;
    lastAxis: number;
    lastTime: number;
    emaVel: number;
    moved: boolean;
    caughtFling: boolean;
    pointerId: number;
  }>({
    active: false,
    startAxis: 0,
    lastAxis: 0,
    lastTime: 0,
    emaVel: 0,
    moved: false,
    caughtFling: false,
    pointerId: -1,
  });

  // Unified Continuous Fluid Physics & Gravity Tilt state (opt-in, strictly guarded & cleaned up)
  const [gravityEnabled, setGravityEnabled] = useState(false);
  const [gravityAngle, setGravityAngle] = useState(0);
  const [gravityFracOffset, setGravityFracOffset] = useState(0);
  const [gravityFlowing, setGravityFlowing] = useState(false);
  const [returningToCurrent, setReturningToCurrent] = useState(false);
  const gravityRawAngleRef = useRef(0);
  const gravitySmoothAngleRef = useRef(0);
  const gravityFloatPosRef = useRef(currentIndex);
  const gravityVelRef = useRef(0);
  const gravityReturnTargetRef = useRef<number | null>(null);
  const gravityIndexRef = useRef(currentIndex);
  const gravityLastAngleUiAtRef = useRef(0);
  const queueRef = useRef(queue);

  // Track list scroll ref (wired to useRotatedScroll for 90deg CSS-rotated landscape!)
  const trackListRef = useRef<HTMLDivElement | null>(null);
  const rotatedTrackScrollHandlers = useRotatedScroll(
    isCssRotated && activeTab === 'tracks',
    trackListRef
  );

  useEffect(() => {
    setShelfIndex(currentIndex);
    gravityIndexRef.current = currentIndex;
    gravityFloatPosRef.current = currentIndex;
    gravityVelRef.current = 0;
    gravityReturnTargetRef.current = null;
    setReturningToCurrent(false);
    setGravityFracOffset(0);
  }, [currentIndex]);

  useEffect(() => {
    queueRef.current = queue;
  }, [queue]);

  const playQueueAtIndex = useCallback((idx: number) => {
    const q = queueRef.current;
    const target = q[idx];
    if (!target) return;
    void audioEngine.playTrack(target, q, false, { isSameQueueSwitch: true });
  }, []);

  // Turn off gravity tilt & restore chrome automatically if user leaves the shelf tab
  useEffect(() => {
    if (activeTab !== 'shelf') {
      if (shelfChromeHidden) setShelfChromeHidden(false);
      if (gravityEnabled) {
        setGravityEnabled(false);
        setGravityAngle(0);
      }
      setGravityFracOffset(0);
      setGravityFlowing(false);
      setReturningToCurrent(false);
      gravityVelRef.current = 0;
      gravityReturnTargetRef.current = null;
    }
  }, [activeTab, gravityEnabled, shelfChromeHidden]);

  const selectMaterial = useCallback(
    (id: VinylMaterialId) => {
      setMaterialId(id);
      try {
        localStorage.setItem(VINYL_MATERIAL_STORAGE_KEY, id);
      } catch {
        // ignore
      }
      const preset = VINYL_MATERIALS.find((m) => m.id === id);
      if (preset) onShowToast(`彩胶材质：${preset.label}`);
    },
    [onShowToast]
  );

  const selectShelfStyle = useCallback(
    (id: ShelfMotionStyleId) => {
      setShelfMotionStyle(id);
      try {
        localStorage.setItem(SHELF_STYLE_STORAGE_KEY, id);
      } catch {
        // ignore
      }
      const preset = SHELF_MOTION_STYLES.find((s) => s.id === id);
      if (preset) onShowToast(`唱片架动效：${preset.label}`);
    },
    [onShowToast]
  );

  const toggleGravityTilt = useCallback(async () => {
    if (gravityEnabled) {
      setGravityEnabled(false);
      setGravityAngle(0);
      onShowToast('已关闭重力翻页');
      return;
    }
    if (typeof window === 'undefined' || typeof DeviceOrientationEvent === 'undefined') {
      onShowToast('当前设备不支持重力感应');
      return;
    }
    try {
      const doe = DeviceOrientationEvent as unknown as {
        requestPermission?: () => Promise<'granted' | 'denied'>;
      };
      if (typeof doe.requestPermission === 'function') {
        const res = await doe.requestPermission();
        if (res !== 'granted') {
          onShowToast('未获得陀螺仪权限');
          return;
        }
      }
      setGravityEnabled(true);
      onShowToast('已开启重力翻页 · 左右倾斜切换唱片');
    } catch {
      onShowToast('无法开启重力感应');
    }
  }, [gravityEnabled, onShowToast]);

  // Unified 60fps Fluid Physics Engine for 唱片架 (strictly paused when player is collapsed or backgrounded!)
  useEffect(() => {
    if (!isPlayerVisible || !pageVisible || activeTab !== 'shelf') return;

    const needsGravity = gravityEnabled;
    const hasPendingMotion =
      gravityReturnTargetRef.current !== null ||
      Math.abs(gravityVelRef.current) > 0.02 ||
      Math.abs(gravityFloatPosRef.current - Math.round(gravityFloatPosRef.current)) > 0.004;

    if (!needsGravity && !hasPendingMotion) {
      return;
    }

    const onOrient = (e: DeviceOrientationEvent) => {
      const raw = isLandscape ? e.beta : e.gamma;
      if (typeof raw !== 'number' || !Number.isFinite(raw)) return;
      gravityRawAngleRef.current = Math.max(-45, Math.min(45, raw));
    };
    if (needsGravity) {
      gravitySmoothAngleRef.current = 0;
      gravityRawAngleRef.current = 0;
      window.addEventListener('deviceorientation', onOrient);
    }

    let rafId = 0;
    let lastTs = performance.now();
    let prevFlowing = true;
    setGravityFlowing(true);

    const step = (ts: number) => {
      const dt = Math.min(0.05, Math.max(0.004, (ts - lastTs) / 1000));
      lastTs = ts;

      const total = queueRef.current.length;
      const maxIdx = Math.max(0, total - 1);

      if (needsGravity) {
        gravitySmoothAngleRef.current +=
          (gravityRawAngleRef.current - gravitySmoothAngleRef.current) * Math.min(1, dt * 10);
        if (ts - gravityLastAngleUiAtRef.current >= 95) {
          gravityLastAngleUiAtRef.current = ts;
          setGravityAngle(Math.round(gravitySmoothAngleRef.current));
        }
      }

      if (shelfDragRef.current.active || total <= 1) {
        if (needsGravity) {
          rafId = requestAnimationFrame(step);
        }
        return;
      }

      let pos = gravityFloatPosRef.current;
      let vel = gravityVelRef.current;

      const smoothDeg = needsGravity ? gravitySmoothAngleRef.current : 0;
      const absDeg = Math.abs(smoothDeg);
      const deadzone = 5.5;
      const returnTarget = gravityReturnTargetRef.current;

      if (returnTarget !== null) {
        // 1st-tap "回到当前": silky high-speed glide back with smooth ease-out landing
        const clampedTarget = Math.max(0, Math.min(maxIdx, returnTarget));
        const diff = clampedTarget - pos;
        if (Math.abs(diff) <= 0.015) {
          pos = clampedTarget;
          vel = 0;
          gravityReturnTargetRef.current = null;
          setReturningToCurrent(false);
        } else {
          const glideSpeed = Math.sign(diff) * Math.min(28, Math.max(3.6, Math.abs(diff) * 6.8));
          const stepDist = glideSpeed * dt;
          if (Math.abs(stepDist) >= Math.abs(diff)) {
            pos = clampedTarget;
            vel = 0;
            gravityReturnTargetRef.current = null;
            setReturningToCurrent(false);
          } else {
            pos += stepDist;
            vel = glideSpeed;
          }
        }
      } else if (needsGravity && absDeg > deadzone) {
        const norm = Math.min(1, (absDeg - deadzone) / 30);
        const targetVel = Math.sign(smoothDeg) * (0.3 + norm * norm * 3.1) * Math.pow(norm, 0.72);
        vel += (targetVel - vel) * Math.min(1, dt * 7.5);
        pos += vel * dt;
        if (Math.abs(vel) > 0.25) {
          setShelfChromeHidden(true);
        }
      } else {
        // Silky iOS-grade exponential flick friction + soft magnetic snap to nearest album
        vel *= Math.pow(0.14, dt);
        pos += vel * dt;

        // Soft rubber-band bounce at ends
        if (pos < 0) {
          pos += (0 - pos) * Math.min(1, dt * 16);
          vel *= 0.45;
        } else if (pos > maxIdx) {
          pos += (maxIdx - pos) * Math.min(1, dt * 16);
          vel *= 0.45;
        }

        if (Math.abs(vel) < 0.36) {
          const target = Math.max(0, Math.min(maxIdx, Math.round(pos)));
          pos += (target - pos) * Math.min(1, dt * 12);
          if (Math.abs(target - pos) < 0.002 && Math.abs(vel) < 0.025) {
            pos = target;
            vel = 0;
          }
        }
      }

      // Clamp hard bounds with slight soft edge allowance during active fling
      if (pos < -0.35) {
        pos = -0.35;
        vel = 0;
      } else if (pos > maxIdx + 0.35) {
        pos = maxIdx + 0.35;
        vel = 0;
      }

      gravityFloatPosRef.current = pos;
      gravityVelRef.current = vel;

      const nearestIdx = Math.max(0, Math.min(maxIdx, Math.round(pos)));
      const frac = -(pos - nearestIdx);
      const isNowFlowing = Math.abs(vel) > 0.015 || Math.abs(frac) > 0.0025;

      if (nearestIdx !== gravityIndexRef.current) {
        gravityIndexRef.current = nearestIdx;
        setShelfIndex(nearestIdx);
      }

      if (isNowFlowing || prevFlowing) {
        setGravityFracOffset(isNowFlowing ? frac : 0);
      }
      if (isNowFlowing !== prevFlowing) {
        prevFlowing = isNowFlowing;
        setGravityFlowing(isNowFlowing);
      }

      if (needsGravity || isNowFlowing) {
        rafId = requestAnimationFrame(step);
      }
    };

    rafId = requestAnimationFrame(step);
    return () => {
      cancelAnimationFrame(rafId);
      if (needsGravity) {
        window.removeEventListener('deviceorientation', onOrient);
      }
    };
  }, [gravityEnabled, activeTab, isLandscape, physicsWakeTick, isPlayerVisible, pageVisible]);

  const colors = useMemo(() => {
    const c = track.colors && track.colors.length >= 2 ? track.colors : ['#6366f1', '#4338ca', '#1e1b4b'];
    return {
      c0: c[0] || '#6366f1',
      c1: c[1] || '#4338ca',
      c2: c[2] || '#1e1b4b',
    };
  }, [track.colors]);

  const activeMaterial = useMemo(
    () => VINYL_MATERIALS.find((m) => m.id === materialId) || VINYL_MATERIALS[0],
    [materialId]
  );

  // Pure logical pixel sizing from stageW / stageH (ZERO CSS vh/vw inside rotated landscape!)
  // Keep sleeveSize & discSize CONSTANT per orientation so toggling lyrics NEVER forces SVG re-rasterization!
  const isDesktopWide = isLandscape && stageW >= 900 && stageH >= 560;
  const isLandscapeSplitLyric = isLandscape && showFloatingLyric;
  const sleeveSize = isDesktopWide
    ? Math.max(230, Math.min(324, Math.floor(stageH * 0.44), Math.floor(stageW * 0.25)))
    : isLandscape
    ? Math.max(134, Math.min(220, Math.floor(stageH - 152), Math.floor(stageW * 0.27)))
    : Math.max(162, Math.min(220, Math.floor(stageW * 0.51), Math.floor(stageH * 0.29)));
  const landscapeLyricColW = isDesktopWide
    ? Math.max(300, Math.min(440, Math.floor(stageW * 0.34)))
    : Math.max(200, Math.min(310, Math.floor(stageW * 0.35)));
  const discSize = Math.round(sleeveSize * 0.96);
  // Fixed internal vinyl SVG raster size (220px): scaled purely on GPU via transform so switching Portrait <-> Landscape
  // NEVER re-rasterizes the 30-circle SVG or curved textPath (eliminates center record drop/blink in dark themes!)
  const VINYL_BASE_PX = 220;
  const vinylGpuScale = discSize / VINYL_BASE_PX;
  const discOverlap = isLandscape ? Math.round(discSize * 0.29) : Math.round(discSize * 0.43);
  const heroTotalW = sleeveSize + discSize - discOverlap;
  const labelSize = Math.round(VINYL_BASE_PX * 0.35);
  const tonearmLength = Math.round(discSize * 0.57);
  const classicalSerifFont = '"Songti SC", "Noto Serif SC", "STSong", "PingFang SC", "Georgia", serif';

  // 3D CoverFlow sizing (scales generously on Windows Desktop widescreen!)
  const shelfCoverSize = isDesktopWide
    ? Math.max(220, Math.min(294, Math.floor(stageH * 0.42), Math.floor(stageW * 0.23)))
    : isLandscape
    ? Math.max(128, Math.min(204, Math.floor(stageH - 162), Math.floor(stageW * 0.24)))
    : Math.max(164, Math.min(232, Math.floor(stageW * 0.55), Math.floor(stageH * 0.31)));
  const shelfStepPx = Math.round(shelfCoverSize * 0.62);

  // Visible window of tracks for 3D CoverFlow (±4 around shelfIndex for locked 60fps on large queues)
  const visibleShelfItems = useMemo(() => {
    const total = queue.length;
    if (total === 0) return [];
    const items: Array<{ index: number; offset: number; track: UnifiedTrack }> = [];
    const radius = 4;
    for (let d = -radius; d <= radius; d++) {
      const idx = shelfIndex + d;
      if (idx >= 0 && idx < total) {
        items.push({ index: idx, offset: d, track: queue[idx] });
      }
    }
    return items;
  }, [queue, shelfIndex]);

  const handleShelfPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const axis = isCssRotated ? e.clientY : e.clientX;
    const now = performance.now();
    // If shelf is flinging or returning fast, tapping immediately catches & brakes it without accidental play
    const caughtFling = Math.abs(gravityVelRef.current) > 0.45 || gravityReturnTargetRef.current !== null;
    gravityVelRef.current = 0;
    gravityReturnTargetRef.current = null;
    setReturningToCurrent(false);
    shelfDragRef.current = {
      active: true,
      startAxis: axis,
      lastAxis: axis,
      lastTime: now,
      emaVel: 0,
      moved: false,
      caughtFling,
      pointerId: e.pointerId,
    };
    // NOTE: Do NOT call setPointerCapture on pointerdown — on Desktop mouse that steals `click`
    // from child album cover <button> elements! Capture is deferred to handleShelfPointerMove once drag > 8px.
  };

  const handleShelfPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!shelfDragRef.current.active) return;
    const axis = isCssRotated ? e.clientY : e.clientX;
    const now = performance.now();
    const stepUnit = Math.max(52, shelfStepPx);
    const dx = axis - shelfDragRef.current.lastAxis;
    const totalDx = axis - shelfDragRef.current.startAxis;
    const dt = Math.max(0.004, (now - shelfDragRef.current.lastTime) / 1000);

    shelfDragRef.current.lastAxis = axis;
    shelfDragRef.current.lastTime = now;

    if (!shelfDragRef.current.moved) {
      if (Math.abs(totalDx) <= 8) return;
      shelfDragRef.current.moved = true;
      setGravityFlowing(true);
      if (!isDesktopWide) {
        setShelfChromeHidden(true);
      }
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // ignore
      }
    }

    // 1:1 continuous finger tracking across unlimited covers + EMA release velocity
    const deltaTracks = -dx / stepUnit;
    const instVel = deltaTracks / dt;
    shelfDragRef.current.emaVel = shelfDragRef.current.emaVel * 0.62 + instVel * 0.38;

    const maxIdx = Math.max(0, queueRef.current.length - 1);
    let nextPos = gravityFloatPosRef.current + deltaTracks;
    // Soft rubber-band resistance past ends
    if (nextPos < 0) nextPos = Math.max(-0.35, nextPos * 0.45);
    if (nextPos > maxIdx) nextPos = maxIdx + Math.min(0.35, (nextPos - maxIdx) * 0.45);

    gravityFloatPosRef.current = nextPos;
    const nearestIdx = Math.max(0, Math.min(maxIdx, Math.round(nextPos)));
    const frac = -(nextPos - nearestIdx);
    if (nearestIdx !== gravityIndexRef.current) {
      gravityIndexRef.current = nearestIdx;
      setShelfIndex(nearestIdx);
    }
    setGravityFracOffset(frac);
  };

  const handleShelfPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!shelfDragRef.current.active) return;
    const wasMoved = shelfDragRef.current.moved;
    const wasCaughtFling = shelfDragRef.current.caughtFling;
    shelfDragRef.current.active = false;
    shelfDragRef.current.moved = false;
    shelfDragRef.current.caughtFling = false;
    if (wasMoved || wasCaughtFling) {
      shelfSuppressClickUntilRef.current = performance.now() + 260;
    }
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // ignore
    }

    const total = queueRef.current.length;
    if (total <= 1) {
      setGravityFlowing(false);
      setGravityFracOffset(0);
      return;
    }

    // Inject smooth finger flick velocity straight into the 60fps fluid physics engine (NEVER auto-plays!)
    const releaseVel = wasMoved
      ? Math.max(-18, Math.min(18, shelfDragRef.current.emaVel * 1.15))
      : 0;
    gravityVelRef.current = Math.abs(releaseVel) > 0.35 ? releaseVel : 0;
    setPhysicsWakeTick((t) => t + 1);
  };

  const pct = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;
  const displayPct = scrubbingPct !== null ? scrubbingPct : pct;
  const displayTimeSec = scrubbingPct !== null ? (duration * scrubbingPct) / 100 : currentTime;

  const computeScrubPct = (e: React.PointerEvent<HTMLDivElement>): number => {
    const el = scrubTrackRef.current;
    if (!el) return pct;
    const rect = el.getBoundingClientRect();
    const raw = isCssRotated
      ? (e.clientY - rect.top) / Math.max(1, rect.height)
      : (e.clientX - rect.left) / Math.max(1, rect.width);
    return Math.max(0, Math.min(100, raw * 100));
  };

  const handleScrubPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    scrubActiveRef.current = true;
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // ignore
    }
    setScrubbingPct(computeScrubPct(e));
  };

  const handleScrubPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!scrubActiveRef.current) return;
    e.stopPropagation();
    setScrubbingPct(computeScrubPct(e));
  };

  const handleScrubPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!scrubActiveRef.current) return;
    e.stopPropagation();
    scrubActiveRef.current = false;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // ignore
    }
    const finalPct = computeScrubPct(e);
    setScrubbingPct(null);
    audioEngine.seekPercent(finalPct);
  };

  const handleQueueDragStart = (idx: number, e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    const rowEl = (e.currentTarget as HTMLElement).closest('[data-vinyl-queue-row]') as HTMLElement | null;
    const rect = rowEl?.getBoundingClientRect();
    // In 90deg CSS-rotated landscape, visual row height is physical rect.width
    const measuredH = rect ? (isCssRotated ? rect.width : rect.height) : 52;
    const rowStepPx = Math.max(44, Math.round(measuredH) + 4);
    const startAxis = isCssRotated ? e.clientX : e.clientY;
    const startScrollTop = trackListRef.current?.scrollTop || 0;

    queueDragRef.current = {
      active: true,
      pointerId: e.pointerId,
      fromIdx: idx,
      overIdx: idx,
      startAxis,
      startScrollTop,
      rowStepPx,
    };
    setQueueDragState({ fromIdx: idx, overIdx: idx, offsetPx: 0, rowStepPx });
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // ignore
    }
  };

  const handleQueueDragMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = queueDragRef.current;
    if (!d.active || d.pointerId !== e.pointerId) return;
    e.stopPropagation();
    const axis = isCssRotated ? e.clientX : e.clientY;
    // In 90deg clockwise rotation, visual DOWN is physical LEFT (-clientX)
    const visualDeltaY = isCssRotated ? -(axis - d.startAxis) : axis - d.startAxis;
    const scrollDelta = (trackListRef.current?.scrollTop || 0) - d.startScrollTop;
    const totalOffset = visualDeltaY + scrollDelta;
    const deltaSlots = Math.round(totalOffset / d.rowStepPx);
    const nextOver = Math.max(0, Math.min(queueRef.current.length - 1, d.fromIdx + deltaSlots));
    d.overIdx = nextOver;
    setQueueDragState({
      fromIdx: d.fromIdx,
      overIdx: nextOver,
      offsetPx: visualDeltaY,
      rowStepPx: d.rowStepPx,
    });
  };

  const handleQueueDragEnd = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = queueDragRef.current;
    if (!d.active || d.pointerId !== e.pointerId) return;
    e.stopPropagation();
    d.active = false;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // ignore
    }
    const { fromIdx, overIdx } = d;
    setQueueDragState(null);
    if (fromIdx >= 0 && overIdx >= 0 && fromIdx !== overIdx) {
      usePlayerStore.getState().reorderQueue(fromIdx, overIdx);
      onShowToast('已调整播放队列顺序');
    }
  };
  const activeShelfTrack = queue[shelfIndex] || track;
  const topArcId = `vinyl-arc-top-${uid}`;
  const bottomArcId = `vinyl-arc-bot-${uid}`;
  const qualityTag = track.quality || 'HI-RES';

  const isShelfImmersive = !isDesktopWide && activeTab === 'shelf' && shelfChromeHidden;

  return (
    <div
      onClick={(e) => {
        e.stopPropagation();
        // Tap blank area in Shelf mode to restore hidden top/bottom navigation bars on the VERY FIRST tap
        if (
          activeTab === 'shelf' &&
          shelfChromeHidden &&
          performance.now() >= shelfSuppressClickUntilRef.current
        ) {
          setShelfChromeHidden(false);
        }
      }}
      style={
        isLandscape
          ? {
              paddingTop: '12px',
              paddingBottom: '14px',
              paddingLeft: isCssRotated
                ? 'calc(18px + var(--safe-top))'
                : 'max(22px, env(safe-area-inset-left))',
              paddingRight: isCssRotated
                ? 'calc(18px + var(--safe-bottom))'
                : 'max(22px, env(safe-area-inset-right))',
            }
          : {
              paddingTop: 'calc(16px + var(--safe-top))',
              paddingBottom: 'calc(24px + var(--safe-bottom))',
              paddingLeft: '20px',
              paddingRight: '20px',
            }
      }
      className="stage-dark-scope relative z-20 w-full h-full flex flex-col justify-between overflow-hidden select-none"
    >
      {/* TOP BAR (auto-hides smoothly during Shelf swipe; tap blank area to restore) */}
      <div
        className={`relative z-30 flex items-center justify-between gap-2 shrink-0 transition-all duration-300 ease-out ${
          isShelfImmersive ? 'opacity-0 -translate-y-3 pointer-events-none' : 'opacity-100 translate-y-0'
        }`}
      >
        {/* Top-Left: Collapse chevron + Song Title */}
        <button
          type="button"
          onClick={onCollapse}
          className="flex items-center gap-1.5 min-w-0 max-w-[52%] py-1 pr-2 rounded-full text-white/95 hover:text-white tap-spring-sm"
          aria-label="收起播放页"
        >
          <svg
            className="w-4 h-4 shrink-0 text-white/80"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.4"
          >
            <path strokeLinecap="round" strokeLinejoin="round" d="M6 9l6 6 6-6" />
          </svg>
          <span className="text-[14px] font-semibold tracking-tight truncate drop-shadow-sm">
            {track.title}
          </span>
        </button>

        {/* Top-Right: Gravity Tilt (in Shelf tab) · Orientation Toggle · 经典播放页 */}
        <div className="flex items-center gap-1.5 shrink-0">
          {activeTab === 'shelf' && (
            <button
              type="button"
              onClick={() => void toggleGravityTilt()}
              className={`h-8 px-2.5 rounded-full backdrop-blur-xl border text-[11px] font-semibold flex items-center gap-1.5 transition tap-spring-sm ${
                gravityEnabled
                  ? 'bg-emerald-400/25 border-emerald-300/55 text-emerald-100'
                  : 'bg-black/24 border-white/16 text-white/80 hover:bg-black/35'
              }`}
              title="开启后左右倾斜手机切换唱片"
            >
              <span
                className={`w-1.5 h-1.5 rounded-full ${
                  gravityEnabled ? 'bg-emerald-300 animate-pulse' : 'bg-white/45'
                }`}
              />
              <span>{gravityEnabled ? `重力翻页 · ${gravityAngle}°` : '重力翻页'}</span>
            </button>
          )}

          {!isDesktopWide && (
            <button
              type="button"
              onClick={onToggleLandscape}
              className="w-8 h-8 rounded-full bg-black/24 hover:bg-black/38 backdrop-blur-xl border border-white/16 text-white/85 flex items-center justify-center transition tap-spring-sm"
              aria-label={isLandscape ? '切换竖屏' : '切换横屏'}
              title={isLandscape ? '切换竖屏' : '切换横屏'}
            >
              <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                {isLandscape ? (
                  <rect x="6" y="3" width="12" height="18" rx="2.5" />
                ) : (
                  <rect x="3" y="6" width="18" height="12" rx="2.5" />
                )}
                <path strokeLinecap="round" strokeLinejoin="round" d="M12 15h.01" />
              </svg>
            </button>
          )}

          <button
            type="button"
            onClick={onExitVinylStage}
            className="h-8 px-3 rounded-full bg-black/26 hover:bg-black/40 backdrop-blur-xl border border-white/18 text-[11.5px] font-semibold text-white/95 transition tap-spring-sm"
          >
            经典播放页
          </button>
        </div>
      </div>

      {/* CENTER STAGE */}
      <div className="relative z-20 flex-1 min-h-0 flex flex-col items-center justify-center">
        {/* ================= TAB 1: 唱机 (Hardware-Grade Colored Vinyl Turntable) ================= */}
        {activeTab === 'turntable' && (
          <div className="w-full h-full flex flex-col items-center justify-center relative">
            <div
              className={`relative w-full flex items-center justify-center ${
                isLandscape ? 'flex-row px-2' : 'flex-col'
              }`}
            >
            {/* Hero Sleeve + Translucent Colored Vinyl + Precision Gimbal Tonearm
                (Pure GPU translate3d + scale transition when lyrics reveal — ZERO width/margin/grid layout reflow!) */}
            <div
              className="relative flex items-center shrink-0"
              style={{
                width: `${heroTotalW}px`,
                height: `${sleeveSize}px`,
                transform: isLandscape
                  ? isLandscapeSplitLyric
                    ? `translate3d(${-Math.round(landscapeLyricColW * 0.44)}px, 0, 0) scale(0.9)`
                    : 'translate3d(0, 0, 0) scale(1)'
                  : showFloatingLyric
                  ? 'translate3d(0, -30px, 0) scale(0.96)'
                  : 'translate3d(0, 0, 0) scale(1)',
                transition: 'transform 460ms cubic-bezier(0.22, 1, 0.36, 1)',
                willChange: 'transform',
              }}
            >
              {/* Soft Ambient Platter Ground Shadow */}
              <div
                className="absolute rounded-full pointer-events-none"
                style={{
                  width: `${discSize}px`,
                  height: `${discSize}px`,
                  right: 0,
                  top: `${Math.round((sleeveSize - discSize) / 2) + 8}px`,
                  background: 'radial-gradient(circle, rgba(0,0,0,0.48) 46%, transparent 74%)',
                  transform: isPlaying ? 'translateX(6px)' : 'translateX(0px)',
                  transition: 'transform 650ms cubic-bezier(0.22, 1, 0.36, 1)',
                }}
              />

              {/* Translucent Colored Vinyl Disc (strictly z-10 + isolated stacking context so it NEVER pops above z-20 sleeve!) */}
              <div
                role="button"
                tabIndex={0}
                onClick={() => audioEngine.togglePlay()}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') audioEngine.togglePlay();
                }}
                aria-label={isPlaying ? '暂停播放' : '开始播放'}
                className="absolute z-10 cursor-pointer"
                style={{
                  width: `${discSize}px`,
                  height: `${discSize}px`,
                  right: 0,
                  top: `${Math.round((sleeveSize - discSize) / 2)}px`,
                  isolation: 'isolate',
                  transform: isPlaying ? 'translate3d(6px, 0, 0)' : 'translate3d(0, 0, 0)',
                  transition: 'transform 650ms cubic-bezier(0.22, 1, 0.36, 1)',
                  willChange: 'transform',
                }}
              >
                {/* Fixed-220px GPU-Scaled Outer Disc Shell (NEVER changes SVG pixel layout size -> zero texture eviction!) */}
                <div
                  className="relative rounded-full overflow-hidden shadow-[0_18px_42px_-8px_rgba(0,0,0,0.62)]"
                  style={{
                    width: `${VINYL_BASE_PX}px`,
                    height: `${VINYL_BASE_PX}px`,
                    transformOrigin: 'top left',
                    transform: `scale(${vinylGpuScale.toFixed(4)}) translateZ(0)`,
                    border: `1.5px solid ${activeMaterial.rimColor}`,
                    backfaceVisibility: 'hidden',
                  }}
                >
                  {/* LAYER A (ROTATING): Colored Vinyl Material + Multi-Zone SVG Grooves + Archival Center Paper Label */}
                  <div
                    className={`absolute inset-0 rounded-full vinyl-disc-spin ${
                      isPlaying && isPlayerVisible && pageVisible ? '' : 'vinyl-paused'
                    }`}
                    style={{ backfaceVisibility: 'hidden' }}
                  >
                    {/* Translucent Vinyl Polymer Base */}
                    <div
                      className="absolute inset-0 rounded-full"
                      style={activeMaterial.discBodyStyle(colors.c0, colors.c1, colors.c2)}
                    />

                    {/* Subtle Organic Translucent Swirl / Polymer Depth (rotates with disc) */}
                    <div
                      className="absolute inset-0 rounded-full pointer-events-none"
                      style={{
                        opacity: materialId === 'obsidian' ? 0.16 : 0.32,
                        background:
                          'conic-gradient(from 0deg at 50% 50%, rgba(255,255,255,0.16) 0deg, transparent 70deg, rgba(0,0,0,0.14) 145deg, rgba(255,255,255,0.12) 220deg, transparent 295deg, rgba(255,255,255,0.16) 360deg)',
                      }}
                    />

                    {/* Precision Vector LP Micro-Grooves + Track Separator Bands + Smooth Dead-Wax Ring */}
                    <svg
                      viewBox="0 0 200 200"
                      className="absolute inset-0 w-full h-full pointer-events-none"
                      aria-hidden="true"
                    >
                      {/* Smooth glossy dead-wax inner zone */}
                      <circle
                        cx="100"
                        cy="100"
                        r="42.5"
                        fill="none"
                        stroke={activeMaterial.deadWaxTint}
                        strokeWidth="7"
                      />
                      {/* Concentric micro-grooves with realistic track breaks */}
                      <g fill="none" stroke={activeMaterial.grooveStroke} opacity={activeMaterial.grooveOpacity}>
                        {LP_GROOVE_RADII.map((r, i) => (
                          <circle
                            key={r}
                            cx="100"
                            cy="100"
                            r={r}
                            strokeWidth={i % 4 === 0 ? '0.52' : '0.32'}
                            opacity={i % 3 === 0 ? 0.85 : 0.45}
                          />
                        ))}
                      </g>
                      {/* Outer lead-in lip highlight */}
                      <circle cx="100" cy="100" r="97.5" fill="none" stroke="rgba(255,255,255,0.28)" strokeWidth="0.9" />
                    </svg>

                    {/* Archival Matte White Paper Center Label with Curved SVG Typography & Pressing Ridge */}
                    <div
                      className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full overflow-hidden shadow-[inset_0_0_0_1px_rgba(0,0,0,0.16),0_2px_10px_rgba(0,0,0,0.26)]"
                      style={{
                        width: `${labelSize}px`,
                        height: `${labelSize}px`,
                        background:
                          'radial-gradient(circle at 35% 32%, #ffffff 0%, #f3f4f6 62%, #e5e7eb 100%)',
                      }}
                    >
                      <svg viewBox="0 0 120 120" className="w-full h-full">
                        <defs>
                          <path id={topArcId} d="M 22,60 A 38,38 0 0,1 98,60" />
                          <path id={bottomArcId} d="M 98,60 A 38,38 0 0,1 22,60" />
                        </defs>
                        {/* Authentic vinyl label outer accent ring */}
                        <circle cx="60" cy="60" r="54" fill="none" stroke={colors.c0} strokeOpacity="0.35" strokeWidth="1.2" />
                        {/* Authentic pressed inner mold ridge */}
                        <circle cx="60" cy="60" r="24" fill="none" stroke="rgba(15,23,42,0.12)" strokeWidth="1.1" />
                        <circle cx="60" cy="60" r="22.8" fill="none" stroke="rgba(255,255,255,0.85)" strokeWidth="0.8" />
                        {/* Curved Song Title along Top Arc */}
                        <text
                          fill="#1e293b"
                          fontSize="8.8"
                          fontWeight="700"
                          letterSpacing="0.4"
                        >
                          <textPath href={`#${topArcId}`} startOffset="50%" textAnchor="middle">
                            {truncateLabelText(track.title, 16)}
                          </textPath>
                        </text>
                        {/* Curved Artist Name along Bottom Arc */}
                        <text
                          fill="#64748b"
                          fontSize="7.4"
                          fontWeight="600"
                          letterSpacing="0.3"
                        >
                          <textPath href={`#${bottomArcId}`} startOffset="50%" textAnchor="middle">
                            {truncateLabelText(track.artist, 16)}
                          </textPath>
                        </text>
                        {/* Side A / 33 1/3 RPM Micro-Print */}
                        <text x="60" y="45" textAnchor="middle" fill="#94a3b8" fontSize="5.2" fontWeight="700" letterSpacing="0.8">
                          33⅓ RPM · STEREO
                        </text>
                        <text x="60" y="79" textAnchor="middle" fill="#94a3b8" fontSize="5" fontWeight="700" letterSpacing="0.6">
                          {qualityTag}
                        </text>
                        {/* Machined Metallic Spindle Rim + Dark Center Hole */}
                        <circle cx="60" cy="60" r="6.8" fill="#cbd5e1" stroke="rgba(15,23,42,0.22)" strokeWidth="0.8" />
                        <circle cx="60" cy="60" r="4.5" fill="#0f172a" />
                      </svg>
                    </div>
                  </div>

                  {/* LAYER B (FIXED IN SPACE): Realistic Studio Anisotropic Specular Sheen & Rim Glint */}
                  <div
                    className="absolute inset-0 rounded-full pointer-events-none"
                    style={{
                      opacity: activeMaterial.sheenOpacity,
                      background:
                        'conic-gradient(from 38deg at 50% 50%, rgba(255,255,255,0.52) 0deg, rgba(255,255,255,0.06) 36deg, transparent 84deg, rgba(0,0,0,0.16) 132deg, rgba(255,255,255,0.48) 182deg, rgba(255,255,255,0.05) 222deg, transparent 274deg, rgba(0,0,0,0.18) 320deg, rgba(255,255,255,0.52) 360deg)',
                    }}
                  />
                  {/* Soft Top-Left Studio Key-Light Glaze */}
                  <div
                    className="absolute inset-0 rounded-full pointer-events-none"
                    style={{
                      background:
                        'radial-gradient(circle at 26% 22%, rgba(255,255,255,0.22) 0%, transparent 46%), inset 0 1px 2px rgba(255,255,255,0.42), inset 0 -2px 4px rgba(0,0,0,0.34)',
                    }}
                  />
                </div>

                {/* Subtle Pause / Resolving Cue (non-spinning) */}
                {(!isPlaying || isResolving) && (
                  <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                    <div className="w-10 h-10 rounded-full bg-black/36 backdrop-blur-md border border-white/28 flex items-center justify-center shadow-lg">
                      {isResolving ? (
                        <span className="w-4 h-4 rounded-full border-2 border-white/85 border-t-transparent animate-spin" />
                      ) : (
                        <svg className="w-4 h-4 text-white translate-x-[1px]" viewBox="0 0 24 24" fill="currentColor">
                          <path d="M8 5v14l11-7z" />
                        </svg>
                      )}
                    </div>
                  </div>
                )}

                {/* Precision Gimbal Mechanical Tonearm (anchored at upper-right machined pivot) */}
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    audioEngine.togglePlay();
                  }}
                  aria-label={isPlaying ? '抬起唱臂暂停' : '放下唱臂播放'}
                  className="absolute z-30 p-0 bg-transparent border-0 cursor-pointer"
                  style={{
                    top: `${Math.round(discSize * 0.02)}px`,
                    right: `${Math.round(discSize * 0.015)}px`,
                    width: '30px',
                    height: '30px',
                  }}
                >
                  {/* Machined Double-Ring Gimbal Pivot Base */}
                  <div className="relative w-5 h-5 mx-auto rounded-full bg-gradient-to-br from-white via-slate-200 to-slate-400 shadow-[0_3px_10px_rgba(0,0,0,0.52),inset_0_1px_1px_rgba(255,255,255,0.9)] flex items-center justify-center">
                    <div className="w-3 h-3 rounded-full bg-slate-900/90 flex items-center justify-center">
                      <div className="w-1.5 h-1.5 rounded-full bg-white/90" />
                    </div>

                    {/* Rotating Arm Assembly: Counterweight + Metallic Tube + Cartridge Headshell + Dynamic Shadow */}
                    <div
                      className="absolute left-1/2 top-1/2 pointer-events-none"
                      style={{
                        width: '4px',
                        height: `${tonearmLength}px`,
                        marginLeft: '-2px',
                        transformOrigin: '50% 0px',
                        transform: isPlaying ? 'rotate(23deg)' : 'rotate(2deg)',
                        transition: 'transform 580ms cubic-bezier(0.22, 1, 0.36, 1)',
                        filter: isPlaying
                          ? 'drop-shadow(-2px 4px 4px rgba(0,0,0,0.42))'
                          : 'drop-shadow(-5px 10px 8px rgba(0,0,0,0.34))',
                      }}
                    >
                      {/* Rear Cylindrical Counterweight */}
                      <div
                        className="absolute left-1/2 -top-3.5 -translate-x-1/2 rounded-[2px] bg-gradient-to-r from-slate-400 via-white to-slate-500 border border-black/25"
                        style={{ width: '7px', height: '10px' }}
                      />
                      {/* Precision Brushed Aluminum Tonearm Tube */}
                      <div
                        className="w-[3px] h-full mx-auto rounded-full"
                        style={{
                          background:
                            'linear-gradient(90deg, #cbd5e1 0%, #ffffff 45%, #94a3b8 100%)',
                        }}
                      />
                      {/* Angled Matte-Black Headshell + Finger-Lift Hook + Stylus */}
                      <div
                        className="absolute left-1/2 -bottom-2.5 rounded-[2.5px] bg-gradient-to-b from-[#272a34] to-[#0f1117] border border-white/25"
                        style={{
                          width: '10px',
                          height: '22px',
                          transform: 'translateX(-50%) rotate(11deg)',
                        }}
                      >
                        {/* Metallic headshell screw & active stylus indicator */}
                        <div className="w-1.5 h-1 rounded-full bg-white/75 mx-auto mt-1" />
                        <div
                          className={`w-1 h-1 rounded-full mx-auto mt-2.5 transition-colors duration-300 ${
                            isPlaying ? 'bg-emerald-400 shadow-[0_0_5px_#34d399]' : 'bg-white/30'
                          }`}
                        />
                        {/* Finger-lift lever protruding right */}
                        <div
                          className="absolute -right-[5px] top-1.5 w-[5px] h-[2px] rounded-full bg-white/80"
                          style={{ transform: 'rotate(-16deg)' }}
                        />
                      </div>
                    </div>
                  </div>
                </button>
              </div>

              {/* Physical Cardboard Album Sleeve (z-20 + GPU-promoted layer so it ALWAYS stays strictly above z-10 vinyl!) */}
              <div
                onClick={() => setShowFloatingLyric((v) => !v)}
                className="relative z-20 shrink-0 overflow-hidden cursor-pointer tap-spring-sm"
                style={{
                  width: `${sleeveSize}px`,
                  height: `${sleeveSize}px`,
                  borderRadius: '6px',
                  transform: 'translate3d(0, 0, 1px)',
                  backfaceVisibility: 'hidden',
                  willChange: 'transform',
                  boxShadow:
                    '16px 20px 40px -8px rgba(0,0,0,0.62), 0 0 0 1px rgba(255,255,255,0.16), inset 0 1px 0 rgba(255,255,255,0.28)',
                }}
                title="点击显示/隐藏悬浮歌词"
              >
                <ArtCover colors={track.colors} coverUrl={track.coverUrl} seed={currentIndex + 1} smoothTransition />
                {/* Subtle studio paper-sheen grazing light across cardboard jacket */}
                <div
                  className="absolute inset-0 pointer-events-none"
                  style={{
                    background:
                      'linear-gradient(132deg, rgba(255,255,255,0.16) 0%, transparent 34%, transparent 72%, rgba(0,0,0,0.18) 100%)',
                  }}
                />
                {/* Authentic cardboard left spine fold crease */}
                <div
                  className="absolute inset-y-0 left-0 w-[9px] pointer-events-none"
                  style={{
                    background:
                      'linear-gradient(90deg, rgba(255,255,255,0.24) 0%, rgba(0,0,0,0.22) 48%, rgba(255,255,255,0.12) 64%, transparent 100%)',
                  }}
                />
                {/* Right-edge open sleeve pocket depth shadow where the vinyl slides out */}
                <div
                  className="absolute inset-y-0 right-0 w-[12px] pointer-events-none"
                  style={{
                    background:
                      'linear-gradient(270deg, rgba(0,0,0,0.34) 0%, rgba(0,0,0,0.08) 55%, transparent 100%)',
                  }}
                />
                {/* Subtle faint vinyl ring wear imprint on sleeve (classic LP touch) */}
                <div
                  className="absolute inset-[4%] rounded-full pointer-events-none border border-white/[0.06]"
                />
              </div>
            </div>

            {/* Landscape Right-Side Classical Editorial Liner-Notes Lyric Column
                (Fixed absolute slot + pure GPU translate3d & opacity -> ZERO width/margin layout reflow!) */}
            {isLandscape && (
              <div
                onClick={() => {
                  if (showFloatingLyric) setShowFloatingLyric(false);
                }}
                style={{
                  position: 'absolute',
                  left: '50%',
                  top: '50%',
                  width: `${landscapeLyricColW}px`,
                  opacity: showFloatingLyric ? 1 : 0,
                  transform: showFloatingLyric
                    ? `translate3d(${Math.round(heroTotalW * 0.45 - landscapeLyricColW * 0.44 + 18)}px, -50%, 0)`
                    : `translate3d(${Math.round(heroTotalW * 0.45 - landscapeLyricColW * 0.44 + 44)}px, -50%, 0)`,
                  pointerEvents: showFloatingLyric ? 'auto' : 'none',
                  transition:
                    'opacity 340ms cubic-bezier(0.22, 1, 0.36, 1), transform 460ms cubic-bezier(0.22, 1, 0.36, 1)',
                  willChange: 'opacity, transform',
                }}
                className="cursor-pointer"
                title="点击收起歌词"
              >
                <div
                  className="flex items-center gap-5"
                  style={{ width: `${landscapeLyricColW}px` }}
                >
                  {/* Delicate vertical fading hairline ornament */}
                  <div
                    className="w-[1px] shrink-0"
                    style={{
                      height: `${Math.round(sleeveSize * 0.7)}px`,
                      background:
                        'linear-gradient(180deg, transparent 0%, rgba(255,255,255,0.28) 28%, rgba(255,255,255,0.28) 72%, transparent 100%)',
                    }}
                  />
                  <div
                    className="min-w-0 flex-1 flex flex-col justify-center space-y-2.5 text-left"
                    style={{ fontFamily: classicalSerifFont }}
                  >
                    <div className="flex items-center gap-2 text-[9px] tracking-[0.26em] text-white/38 uppercase font-sans">
                      <span>◇</span>
                      <span className="truncate">{track.artist}</span>
                    </div>

                    {/* Previous lyric line (softly receding) */}
                    <div className="text-[12px] text-white/32 tracking-[0.08em] leading-relaxed line-clamp-1 min-h-[18px]">
                      {prevLyricLine || '\u00A0'}
                    </div>

                    {/* Active luminous pearl-white serif lyric line */}
                    <div
                      key={currentLyricLine}
                      className={`vinyl-lyric-rise font-medium text-white/96 tracking-[0.12em] leading-[1.6] line-clamp-2 ${
                        isDesktopWide ? 'text-[22px]' : 'text-[17px]'
                      }`}
                      style={{
                        textShadow: '0 2px 18px rgba(0,0,0,0.42), 0 0 22px rgba(255,255,255,0.18)',
                      }}
                    >
                      {currentLyricLine || '正在聆听无损声场'}
                    </div>

                    {/* Subtle poetic hairline flourish */}
                    <div
                      className="w-9 h-[1px]"
                      style={{
                        background: 'linear-gradient(90deg, rgba(255,255,255,0.58) 0%, transparent 100%)',
                      }}
                    />

                    {/* Next lyric line (whispered cadence) */}
                    <div className="text-[12.5px] text-white/46 tracking-[0.08em] leading-relaxed line-clamp-1 min-h-[18px]">
                      {nextLyricLine || '♪ · · ·'}
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* Portrait Track Meta & Pure-GPU Floating Classical 2-Line Serif Poetry Block (zero grid reflow!) */}
            {!isLandscape && (
              <div
                style={{
                  transform: showFloatingLyric ? 'translate3d(0, -24px, 0)' : 'translate3d(0, 0, 0)',
                  transition: 'transform 460ms cubic-bezier(0.22, 1, 0.36, 1)',
                }}
                className="mt-5 text-center px-6 max-w-full"
              >
                <div className="text-[16px] font-bold text-white truncate">{track.title}</div>
                <div className="text-[12px] text-white/65 truncate mt-0.5">{track.artist}</div>
              </div>
            )}

            {!isLandscape && (
              <div
                onClick={() => {
                  if (showFloatingLyric) setShowFloatingLyric(false);
                }}
                style={{
                  height: '74px',
                  marginTop: '-6px',
                  opacity: showFloatingLyric ? 1 : 0,
                  transform: showFloatingLyric ? 'translate3d(0, -6px, 0)' : 'translate3d(0, 14px, 0)',
                  pointerEvents: showFloatingLyric ? 'auto' : 'none',
                  transition:
                    'opacity 340ms cubic-bezier(0.22, 1, 0.36, 1), transform 460ms cubic-bezier(0.22, 1, 0.36, 1)',
                  willChange: 'opacity, transform',
                }}
                className="w-full max-w-[92%] cursor-pointer overflow-hidden"
                title="点击收起歌词"
              >
                <div>
                  <div
                    className="px-5 flex flex-col items-center text-center"
                    style={{ fontFamily: classicalSerifFont }}
                  >
                    {/* Minimalist diamond hairline divider */}
                    <div className="flex items-center gap-2 mb-2 opacity-65">
                      <span className="w-6 h-[1px] bg-gradient-to-r from-transparent to-white/55" />
                      <span className="text-[8px] text-white/75">◇</span>
                      <span className="w-6 h-[1px] bg-gradient-to-l from-transparent to-white/55" />
                    </div>
                    <div
                      key={currentLyricLine}
                      className="vinyl-lyric-rise text-[15px] font-medium text-white/96 tracking-[0.12em] leading-relaxed line-clamp-2"
                      style={{
                        textShadow: '0 2px 16px rgba(0,0,0,0.42), 0 0 18px rgba(255,255,255,0.16)',
                      }}
                    >
                      {currentLyricLine || '正在聆听无损声场'}
                    </div>
                    <div className="text-[11.5px] text-white/44 tracking-[0.08em] mt-1 line-clamp-1">
                      {nextLyricLine || '♪ · · ·'}
                    </div>
                  </div>
                </div>
              </div>
            )}

            </div>

            {/* Minimalist Axis-Aware Luminous Progress Scrub Bar (Works identically in Portrait & 90°-Rotated Landscape!) */}
            <div
              className={
                isDesktopWide
                  ? 'w-[58%] max-w-[540px] mt-5 flex items-center gap-3'
                  : isLandscape
                  ? 'w-[54%] max-w-[390px] mt-2.5 flex items-center gap-2.5'
                  : 'w-[80%] max-w-[310px] mt-4 flex items-center gap-2.5'
              }
            >
              <span className="text-[10px] font-mono text-white/55 tabular-nums w-8 text-right shrink-0">
                {formatTime(displayTimeSec)}
              </span>
              <div
                ref={scrubTrackRef}
                role="slider"
                aria-label="播放进度"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={Math.round(displayPct)}
                onPointerDown={handleScrubPointerDown}
                onPointerMove={handleScrubPointerMove}
                onPointerUp={handleScrubPointerUp}
                onPointerCancel={handleScrubPointerUp}
                style={{ touchAction: 'none' }}
                className="relative flex-1 h-6 flex items-center cursor-pointer group"
              >
                <div className="w-full h-[2.5px] rounded-full bg-white/18 overflow-visible relative">
                  <div
                    className="h-full rounded-full bg-white/88 shadow-[0_0_8px_rgba(255,255,255,0.45)]"
                    style={{ width: `${displayPct}%` }}
                  />
                  {/* Subtle Luminous Playhead Dot */}
                  <div
                    className={`absolute top-1/2 -translate-y-1/2 -translate-x-1/2 rounded-full bg-white shadow-[0_0_10px_rgba(255,255,255,0.85)] transition-transform duration-150 ${
                      scrubbingPct !== null ? 'w-3 h-3 scale-110' : 'w-[7px] h-[7px] opacity-85'
                    }`}
                    style={{ left: `${displayPct}%` }}
                  />
                </div>
              </div>
              <span className="text-[10px] font-mono text-white/55 tabular-nums w-8 shrink-0">
                {formatTime(duration)}
              </span>
            </div>
          </div>
        )}

        {/* ================= TAB 2: 唱片架 (5 Creative 3D Motion Styles · Browse-Only Swipe · Tap to Play) ================= */}
        {activeTab === 'shelf' && (
          <div className="w-full h-full flex flex-col items-center justify-center">
            <div
              onPointerDown={handleShelfPointerDown}
              onPointerMove={handleShelfPointerMove}
              onPointerUp={handleShelfPointerUp}
              onPointerCancel={handleShelfPointerUp}
              onDragStart={(e) => e.preventDefault()}
              onWheel={(e) => {
                if (queueRef.current.length <= 1) return;
                const delta = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
                if (Math.abs(delta) < 2) return;
                gravityReturnTargetRef.current = null;
                setReturningToCurrent(false);
                const impulse = Math.max(-9, Math.min(9, delta * 0.032));
                gravityVelRef.current = Math.max(-16, Math.min(16, gravityVelRef.current * 0.55 + impulse));
                setPhysicsWakeTick((t) => t + 1);
              }}
              className="relative w-full flex items-center justify-center overflow-hidden cursor-grab active:cursor-grabbing"
              style={{
                height: `${shelfCoverSize + 52}px`,
                perspective: '1100px',
                touchAction: 'none',
              }}
            >
              {visibleShelfItems.map(({ index, offset, track: item }) => {
                const visualOffset = offset + gravityFracOffset;
                const absOff = Math.abs(visualOffset);
                const isCenter = offset === 0;
                const isPlayingTrack = index === currentIndex;
                const isContinuousMotion = shelfDragRef.current.active || gravityFlowing;

                // Compute creative 3D motion transform per selected style
                let transformCss = '';
                let opacity = 1;
                let zIndex = 30 - Math.round(absOff * 5);
                let showReflection = false;
                let peekVinylAmount = 0;

                if (shelfMotionStyle === 'coverflow') {
                  const tx = visualOffset * shelfStepPx;
                  const ry = Math.max(-46, Math.min(46, -visualOffset * 34));
                  const sc = Math.max(0.68, 1 - absOff * 0.14);
                  opacity = Math.max(0.28, 1 - absOff * 0.24);
                  transformCss = `translate3d(${tx}px, -6px, ${-absOff * 74}px) rotateY(${ry}deg) scale(${sc})`;
                  showReflection = absOff <= 1.25;
                } else if (shelfMotionStyle === 'fan') {
                  // Arc Fan Carousel: sleeves fan out in a graceful curved vinyl arc
                  const tx = visualOffset * (shelfStepPx * 1.06);
                  const ty = Math.min(68, absOff * absOff * 16) - 8;
                  const rz = Math.max(-32, Math.min(32, visualOffset * 11.5));
                  const ry = Math.max(-24, Math.min(24, -visualOffset * 10));
                  const sc = Math.max(0.7, 1 - absOff * 0.11);
                  opacity = Math.max(0.26, 1 - absOff * 0.22);
                  transformCss = `translate3d(${tx}px, ${ty}px, ${-absOff * 55}px) rotateZ(${rz}deg) rotateY(${ry}deg) scale(${sc})`;
                } else if (shelfMotionStyle === 'crate') {
                  // Record Store Crate Flip: front record lifts & flips forward while stack surges up
                  if (visualOffset < 0) {
                    const past = Math.abs(visualOffset);
                    const tx = visualOffset * (shelfCoverSize * 1.08);
                    const ty = -past * 18;
                    const rx = Math.max(-34, -past * 24);
                    const rz = Math.max(-16, visualOffset * 10);
                    const sc = Math.max(0.74, 1 - past * 0.1);
                    opacity = Math.max(0, 1 - past * 0.85);
                    zIndex = 42 - Math.round(past * 12);
                    transformCss = `translate3d(${tx}px, ${ty}px, ${past * 45}px) rotateX(${rx}deg) rotateZ(${rz}deg) scale(${sc})`;
                  } else {
                    const tx = visualOffset * Math.round(shelfCoverSize * 0.14);
                    const ty = -visualOffset * 14 + 10;
                    const tz = -visualOffset * 76;
                    const rx = Math.min(18, visualOffset * 6);
                    const sc = Math.max(0.66, 1 - visualOffset * 0.085);
                    opacity = Math.max(0.18, 1 - visualOffset * 0.22);
                    zIndex = 36 - Math.round(visualOffset * 6);
                    transformCss = `translate3d(${tx}px, ${ty}px, ${tz}px) rotateX(${rx}deg) scale(${sc})`;
                  }
                } else if (shelfMotionStyle === 'peek') {
                  // Peek-Out Vinyl Glide: centered sleeve slides a translucent colored vinyl out its right edge
                  const tx = visualOffset * (shelfStepPx * 1.12) - (absOff < 0.8 ? (1 - absOff) * 14 : 0);
                  const ry = Math.max(-30, Math.min(30, -visualOffset * 18));
                  const sc = Math.max(0.7, 1 - absOff * 0.15);
                  opacity = Math.max(0.24, 1 - absOff * 0.26);
                  peekVinylAmount = Math.max(0, 1 - absOff * 1.35);
                  transformCss = `translate3d(${tx}px, -4px, ${-absOff * 65}px) rotateY(${ry}deg) scale(${sc})`;
                  showReflection = absOff <= 0.65;
                } else {
                  // Prism Wave: cinematic editorial wave with bold depth & harmonic vertical stagger
                  const tx = visualOffset * (shelfStepPx * 0.96);
                  const ty = Math.sin(visualOffset * 1.2) * 18 - 4;
                  const ry = Math.max(-42, Math.min(42, visualOffset * 26));
                  const rz = Math.max(-10, Math.min(10, -visualOffset * 3.5));
                  const sc = Math.max(0.64, 1.04 - absOff * 0.17);
                  opacity = Math.max(0.22, 1 - absOff * 0.25);
                  transformCss = `translate3d(${tx}px, ${ty}px, ${-absOff * 95}px) rotateY(${ry}deg) rotateZ(${rz}deg) scale(${sc})`;
                  showReflection = absOff <= 1.1;
                }

                const itemC0 = item.colors?.[0] || colors.c0;
                const itemC1 = item.colors?.[1] || colors.c1;

                return (
                  <button
                    key={`${item.id}_${index}`}
                    type="button"
                    draggable={false}
                    onDragStart={(e) => e.preventDefault()}
                    onClick={(e) => {
                      e.stopPropagation();
                      if (performance.now() < shelfSuppressClickUntilRef.current) return;
                      if (index !== shelfIndex) {
                        // Tapping a side cover smoothly brings it to center for preview
                        setShelfIndex(index);
                        gravityIndexRef.current = index;
                        gravityFloatPosRef.current = index;
                        gravityVelRef.current = 0;
                        setGravityFracOffset(0);
                        setGravityFlowing(false);
                        return;
                      }
                      // Tapping the centered cover plays it (or toggles play/pause if already playing)
                      if (index === currentIndex) {
                        audioEngine.togglePlay();
                      } else {
                        playQueueAtIndex(index);
                      }
                    }}
                    className="absolute p-0 border-0 bg-transparent cursor-pointer"
                    style={{
                      width: `${shelfCoverSize}px`,
                      height: `${shelfCoverSize}px`,
                      zIndex,
                      opacity,
                      transform: transformCss,
                      transition: isContinuousMotion
                        ? 'none'
                        : 'transform 420ms cubic-bezier(0.22, 1, 0.36, 1), opacity 320ms ease',
                      willChange: 'transform, opacity',
                    }}
                  >
                    {/* Peek-Out Colored Vinyl Disc (active in 抽碟流光 mode) */}
                    {shelfMotionStyle === 'peek' && peekVinylAmount > 0.02 && (
                      <div
                        className="absolute top-[4%] bottom-[4%] rounded-full pointer-events-none"
                        style={{
                          width: `${Math.round(shelfCoverSize * 0.92)}px`,
                          right: `${-Math.round(shelfCoverSize * 0.36 * peekVinylAmount)}px`,
                          opacity: peekVinylAmount,
                          transform: `rotate(${Math.round(peekVinylAmount * 55)}deg)`,
                          transition: isContinuousMotion
                            ? 'none'
                            : 'right 420ms cubic-bezier(0.22, 1, 0.36, 1), opacity 300ms ease, transform 420ms cubic-bezier(0.22, 1, 0.36, 1)',
                          background: `radial-gradient(circle at 35% 30%, rgba(255,255,255,0.4) 0%, transparent 45%), linear-gradient(135deg, ${itemC0}dd, ${itemC1}cc)`,
                          border: '1px solid rgba(255,255,255,0.42)',
                          boxShadow: '0 10px 24px rgba(0,0,0,0.48)',
                        }}
                      >
                        <div
                          className="absolute inset-0 rounded-full"
                          style={{
                            backgroundImage:
                              'repeating-radial-gradient(circle at 50% 50%, rgba(255,255,255,0.22) 0px, rgba(255,255,255,0.22) 0.7px, rgba(0,0,0,0.18) 0.7px, rgba(0,0,0,0.18) 2.5px)',
                          }}
                        />
                        <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-[32%] h-[32%] rounded-full bg-[#f4f5f7] border border-black/15 flex items-center justify-center">
                          <div className="w-1.5 h-1.5 rounded-full bg-slate-900" />
                        </div>
                      </div>
                    )}

                    <div
                      className={`w-full h-full rounded-[8px] overflow-hidden relative ${
                        isCenter
                          ? 'ring-1 ring-white/45 shadow-[0_24px_48px_-10px_rgba(0,0,0,0.72)]'
                          : 'ring-1 ring-white/15 shadow-[0_14px_30px_-10px_rgba(0,0,0,0.55)]'
                      }`}
                    >
                      <ArtCover colors={item.colors} coverUrl={item.coverUrl} seed={index + 1} />
                      {/* Cardboard spine crease on shelf sleeves */}
                      <div
                        className="absolute inset-y-0 left-0 w-[6px] pointer-events-none"
                        style={{
                          background:
                            'linear-gradient(90deg, rgba(255,255,255,0.22) 0%, rgba(0,0,0,0.18) 55%, transparent 100%)',
                        }}
                      />
                      {/* Status badge for currently playing track */}
                      {isPlayingTrack && (
                        <div className="absolute top-2 right-2 px-1.5 py-0.5 rounded-full bg-black/52 backdrop-blur-md border border-white/20 flex items-center gap-1">
                          <span
                            className={`w-1.5 h-1.5 rounded-full ${
                              isPlaying ? 'bg-emerald-400 animate-pulse' : 'bg-white/60'
                            }`}
                          />
                          <span className="text-[9px] font-semibold text-white">
                            {isPlaying ? '播放中' : '已暂停'}
                          </span>
                        </div>
                      )}
                      {/* Tactile Play CTA on centered non-playing cover */}
                      {isCenter && !isPlayingTrack && (
                        <div className="absolute bottom-2.5 right-2.5 w-9 h-9 rounded-full bg-black/48 backdrop-blur-md border border-white/32 shadow-lg flex items-center justify-center">
                          <svg className="w-4 h-4 text-white translate-x-[1px]" viewBox="0 0 24 24" fill="currentColor">
                            <path d="M8 5v14l11-7z" />
                          </svg>
                        </div>
                      )}
                    </div>

                    {/* Subtle Studio Floor Reflection */}
                    {showReflection && (
                      <div
                        className="absolute left-0 right-0 pointer-events-none overflow-hidden rounded-[8px]"
                        style={{
                          top: '102%',
                          height: `${Math.round(shelfCoverSize * 0.22)}px`,
                          opacity: isCenter ? 0.22 : 0.1,
                          transform: 'scaleY(-1)',
                          WebkitMaskImage:
                            'linear-gradient(to bottom, rgba(0,0,0,0.55) 0%, transparent 90%)',
                          maskImage:
                            'linear-gradient(to bottom, rgba(0,0,0,0.55) 0%, transparent 90%)',
                        }}
                      >
                        <div style={{ width: `${shelfCoverSize}px`, height: `${shelfCoverSize}px` }}>
                          <ArtCover colors={item.colors} coverUrl={item.coverUrl} seed={index + 1} />
                        </div>
                      </div>
                    )}
                  </button>
                );
              })}
            </div>

            {/* Center Info Frosted Pill + Return to Playing Track chip */}
            <div className="mt-1 flex items-center justify-center gap-1.5 max-w-[88%]">
              <button
                type="button"
                onClick={() => {
                  if (shelfIndex === currentIndex) {
                    audioEngine.togglePlay();
                  } else {
                    playQueueAtIndex(shelfIndex);
                  }
                }}
                className="px-3.5 py-1.5 rounded-full bg-black/32 hover:bg-black/45 backdrop-blur-xl border border-white/16 min-w-0 flex items-center gap-2 transition tap-spring-sm"
              >
                <span className="text-[12.5px] font-semibold text-white truncate">
                  {activeShelfTrack.title}
                </span>
                <span className="text-white/35">·</span>
                <span className="text-[11px] font-mono text-white/70 shrink-0">
                  {shelfIndex + 1} / {Math.max(1, queue.length)}
                </span>
              </button>
              {(shelfIndex !== currentIndex || returningToCurrent) && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    if (gravityReturnTargetRef.current !== null) {
                      // 2nd tap while gliding -> instant teleport to current playing track!
                      gravityReturnTargetRef.current = null;
                      gravityVelRef.current = 0;
                      gravityFloatPosRef.current = currentIndex;
                      gravityIndexRef.current = currentIndex;
                      setShelfIndex(currentIndex);
                      setGravityFracOffset(0);
                      setGravityFlowing(false);
                      setReturningToCurrent(false);
                    } else {
                      // 1st tap -> silky high-speed glide back to current playing track
                      gravityReturnTargetRef.current = currentIndex;
                      gravityVelRef.current = 0;
                      setReturningToCurrent(true);
                      setPhysicsWakeTick((t) => t + 1);
                    }
                  }}
                  className={`px-2.5 py-1.5 rounded-full backdrop-blur-xl border text-[10.5px] font-semibold shrink-0 transition tap-spring-sm ${
                    returningToCurrent
                      ? 'bg-white/28 border-white/45 text-white'
                      : 'bg-white/16 hover:bg-white/24 border-white/22 text-white/95'
                  }`}
                >
                  {returningToCurrent ? '再点瞬移' : '回到当前'}
                </button>
              )}
            </div>
            <div className="text-[11px] text-white/62 mt-1 truncate max-w-[78%]">
              {isShelfImmersive
                ? `${activeShelfTrack.artist} · 点击空白处显示菜单`
                : `${activeShelfTrack.artist} · ${
                    shelfIndex === currentIndex
                      ? isPlaying
                        ? '正在播放 · 点击封面暂停'
                        : '已暂停 · 点击封面继续播放'
                      : '快滑自由浏览 · 点击封面播放'
                  }`}
            </div>
          </div>
        )}

        {/* ================= TAB 3: 曲目 (Queue Track List) ================= */}
        {activeTab === 'tracks' && (
          <div
            className="w-full flex-1 min-h-0 my-2 flex justify-center"
            style={{ maxWidth: isLandscape ? `${Math.min(540, Math.floor(stageW * 0.68))}px` : '100%' }}
          >
            <div className="w-full h-full rounded-[22px] bg-black/26 backdrop-blur-xl border border-white/14 flex flex-col overflow-hidden">
              <div className="px-4 py-2.5 border-b border-white/10 flex items-center justify-between shrink-0">
                <div className="text-[12.5px] font-semibold text-white/95">
                  当前唱片队列 · {queue.length} 首
                </div>
                <span className="text-[10.5px] text-white/55">点击播放 · 按住右侧手柄拖拽排序</span>
              </div>
              <div
                ref={trackListRef}
                {...rotatedTrackScrollHandlers}
                style={{
                  touchAction: isCssRotated ? 'none' : 'pan-y',
                  WebkitOverflowScrolling: 'touch',
                }}
                className="flex-1 min-h-0 overflow-y-auto px-2 py-1.5 space-y-1 relative"
              >
                {queue.map((item, idx) => {
                  const isCurr = idx === currentIndex;
                  const isDraggingRow = queueDragState?.fromIdx === idx;
                  let shiftY = 0;
                  if (queueDragState && !isDraggingRow) {
                    const { fromIdx, overIdx, rowStepPx } = queueDragState;
                    if (fromIdx < overIdx && idx > fromIdx && idx <= overIdx) {
                      shiftY = -rowStepPx;
                    } else if (fromIdx > overIdx && idx >= overIdx && idx < fromIdx) {
                      shiftY = rowStepPx;
                    }
                  }

                  return (
                    <div
                      key={`${item.id}_${idx}`}
                      data-vinyl-queue-row="1"
                      onClick={() => {
                        if (queueDragRef.current.active) return;
                        if (isCurr) {
                          audioEngine.togglePlay();
                        } else {
                          playQueueAtIndex(idx);
                        }
                      }}
                      style={{
                        transform: isDraggingRow
                          ? `translate3d(0, ${queueDragState!.offsetPx}px, 0) scale(1.018)`
                          : shiftY !== 0
                          ? `translate3d(0, ${shiftY}px, 0)`
                          : 'translate3d(0, 0, 0)',
                        transition: isDraggingRow
                          ? 'none'
                          : queueDragState
                          ? 'transform 200ms cubic-bezier(0.22, 1, 0.36, 1)'
                          : undefined,
                        zIndex: isDraggingRow ? 30 : 1,
                        position: 'relative',
                        willChange: queueDragState ? 'transform' : undefined,
                      }}
                      className={`w-full px-2.5 py-2 rounded-xl flex items-center gap-2.5 text-left cursor-pointer select-none ${
                        isDraggingRow
                          ? 'bg-white/24 border border-white/40 shadow-[0_14px_30px_rgba(0,0,0,0.52)] backdrop-blur-xl'
                          : isCurr
                          ? 'bg-white/16 border border-white/22'
                          : 'bg-transparent hover:bg-white/8 border border-transparent'
                      }`}
                    >
                      <span className="w-5 text-center text-[11px] font-mono text-white/50 shrink-0">
                        {isCurr ? (
                          <span className={`inline-flex items-end gap-[2px] h-3 ${isPlaying ? '' : 'eq-paused'}`}>
                            <span className="eq-bar" />
                            <span className="eq-bar" />
                            <span className="eq-bar" />
                          </span>
                        ) : (
                          idx + 1
                        )}
                      </span>
                      <div className="w-9 h-9 rounded-lg overflow-hidden shrink-0 ring-1 ring-white/15">
                        <ArtCover colors={item.colors} coverUrl={item.coverUrl} seed={idx + 1} />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className={`text-[13px] truncate ${isCurr ? 'font-bold text-white' : 'font-medium text-white/90'}`}>
                          {item.title}
                        </div>
                        <div className="text-[11px] text-white/55 truncate">{item.artist}</div>
                      </div>
                      <span className="text-[10.5px] font-mono text-white/45 shrink-0">
                        {formatTime(item.duration || 0)}
                      </span>
                      {queue.length > 1 && (
                        <div
                          data-queue-drag="1"
                          onPointerDown={(e) => handleQueueDragStart(idx, e)}
                          onPointerMove={handleQueueDragMove}
                          onPointerUp={handleQueueDragEnd}
                          onPointerCancel={handleQueueDragEnd}
                          onClick={(e) => e.stopPropagation()}
                          style={{ touchAction: 'none' }}
                          aria-label="拖动排序"
                          title="按住拖动排序"
                          className="w-7 h-8 -mr-1 rounded-lg flex items-center justify-center text-white/45 hover:text-white/85 cursor-grab active:cursor-grabbing shrink-0"
                        >
                          <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                            <path strokeLinecap="round" d="M5 9h14M5 15h14" />
                          </svg>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* BOTTOM CHROME: Style/Material Bar + 3-Tab Center Pill (auto-hides during Shelf swipe) */}
      <div
        onClick={(e) => e.stopPropagation()}
        className={`relative z-30 shrink-0 flex transition-all duration-300 ease-out ${
          isLandscape && activeTab === 'shelf'
            ? 'flex-row items-center justify-between gap-2 w-full'
            : 'flex-col items-center gap-2.5'
        } ${isShelfImmersive ? 'opacity-0 translate-y-4 pointer-events-none' : 'opacity-100 translate-y-0'}`}
      >
        {/* 3D Shelf Motion Style Switcher (visible on Shelf tab; flex-left in landscape for zero overlap, centered in portrait) */}
        {activeTab === 'shelf' && (
          <div className="flex items-center justify-center max-w-full shrink-0">
            <div className="p-1 rounded-full bg-black/28 backdrop-blur-xl border border-white/16 flex items-center gap-0.5 overflow-x-auto no-scrollbar max-w-full">
              {SHELF_MOTION_STYLES.map((st) => {
                const selected = st.id === shelfMotionStyle;
                return (
                  <button
                    key={st.id}
                    type="button"
                    onClick={() => selectShelfStyle(st.id)}
                    className={`${
                      isLandscape ? 'px-2 py-1 text-[10px]' : 'px-2.5 py-1 text-[10.5px]'
                    } rounded-full whitespace-nowrap transition tap-spring-sm ${
                      selected
                        ? 'bg-white text-slate-900 font-bold shadow-[0_2px_10px_rgba(255,255,255,0.28)]'
                        : 'text-white/76 font-medium hover:text-white'
                    }`}
                  >
                    {st.label}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Colored Vinyl Swatches Bar (visible on Turntable tab; bottom-left in landscape, centered in portrait) */}
        {activeTab === 'turntable' && (
          <div
            className={
              isLandscape
                ? 'absolute left-0 bottom-0 flex items-center gap-1.5'
                : 'flex items-center justify-center gap-1.5'
            }
          >
            <div
              className={`py-1.5 rounded-full bg-black/26 backdrop-blur-xl border border-white/16 flex items-center ${
                isLandscape ? 'px-1.5 gap-1' : 'px-2 gap-1.5'
              }`}
            >
              {VINYL_MATERIALS.map((mat) => {
                const selected = mat.id === materialId;
                return (
                  <button
                    key={mat.id}
                    type="button"
                    onClick={() => selectMaterial(mat.id)}
                    aria-label={mat.label}
                    title={mat.label}
                    className={`${isLandscape ? 'w-[19px] h-[19px]' : 'w-[22px] h-[22px]'} rounded-full transition-transform tap-spring-sm ${
                      selected
                        ? 'ring-2 ring-white scale-110 shadow-[0_0_10px_rgba(255,255,255,0.55)]'
                        : 'ring-1 ring-white/30 opacity-85 hover:opacity-100'
                    }`}
                    style={mat.swatchStyle(colors.c0, colors.c1)}
                  />
                );
              })}
              <span className="pl-1 pr-1 text-[10.5px] font-semibold text-white/88 whitespace-nowrap">
                彩胶
              </span>
            </div>

            <button
              type="button"
              onClick={() => setShowFloatingLyric((v) => !v)}
              className={`w-8 h-8 rounded-full backdrop-blur-xl border text-[11px] font-bold flex items-center justify-center transition tap-spring-sm ${
                showFloatingLyric
                  ? 'bg-white/90 border-white text-slate-900'
                  : 'bg-black/26 border-white/16 text-white/80 hover:text-white'
              }`}
              title="显示/隐藏悬浮歌词"
            >
              词
            </button>
          </div>
        )}

        {/* Bottom-Center 3-Tab Switcher + Prev/Next */}
        <div className="flex items-center justify-center gap-3">
          <button
            type="button"
            onClick={() => audioEngine.prev()}
            className="w-9 h-9 rounded-full flex items-center justify-center text-white/85 hover:text-white hover:bg-white/10 transition tap-spring-sm"
            aria-label="上一首"
          >
            <svg className="w-5 h-5" viewBox="0 0 24 24" fill="currentColor">
              <path d="M6 6h2v12H6zm3.5 6l8.5 6V6z" />
            </svg>
          </button>

          <div className="p-1 rounded-full bg-black/28 backdrop-blur-xl border border-white/16 flex items-center gap-0.5">
            {(
              [
                { id: 'shelf', label: '唱片架' },
                { id: 'turntable', label: '唱机' },
                { id: 'tracks', label: '曲目' },
              ] as const
            ).map((tab) => {
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`px-3.5 py-1.5 rounded-full text-[12px] transition tap-spring-sm ${
                    active
                      ? 'bg-white text-slate-900 font-bold shadow-[0_4px_14px_rgba(255,255,255,0.3)]'
                      : 'text-white/78 font-medium hover:text-white'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={() => audioEngine.next()}
            className="w-9 h-9 rounded-full flex items-center justify-center text-white/85 hover:text-white hover:bg-white/10 transition tap-spring-sm"
            aria-label="下一首"
          >
            <svg className="w-5 h-5" viewBox="0 0 24 24" fill="currentColor">
              <path d="M6 18l8.5-6L6 6v12zM16 6v12h2V6h-2z" />
            </svg>
          </button>
        </div>
      </div>
    </div>
  );
};
