import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { audioEngine } from '../../core/audioEngine';
import {
  getFastWallThumbUrl,
  getSavedWallLayoutMode,
  getWallCamera,
  saveWallCamera,
  saveWallLayoutMode,
  warmCoverWallThumbnails,
} from '../../core/coverWallCache';
import { usePlayerStore } from '../../store/usePlayerStore';
import { ArtCover } from '../glass/ArtCover';
import { PlatformBadge } from '../glass/PlatformBadge';
import type { UnifiedTrack } from '../../types/music';

interface PlaylistCoverWallModalProps {
  open: boolean;
  cacheKey?: string;
  title: string;
  tracks: UnifiedTrack[];
  onClose: () => void;
}

type WallLayoutMode = 'grid' | 'stagger' | 'magazine' | 'polaroid' | 'spiral';

interface LayoutOption {
  id: WallLayoutMode;
  label: string;
  hint: string;
}

const LAYOUT_OPTIONS: LayoutOption[] = [
  { id: 'grid', label: '矩阵', hint: '经典专辑矩阵墙' },
  { id: 'stagger', label: '错落', hint: '蜂巢砖墙错位排列' },
  { id: 'magazine', label: '杂志', hint: '大小错拼画报墙' },
  { id: 'polaroid', label: '拍立得', hint: '倾角唱片相片墙' },
  { id: 'spiral', label: '星环', hint: '黄金螺旋星轨排列' },
];

interface TilePlacement {
  x: number;
  y: number;
  w: number;
  h: number;
  rotate: number;
  polaroid?: boolean;
  hero?: boolean;
}

interface SelectedPosterAnchor {
  idx: number;
  row: number;
  col: number;
}

function getModeCellMetrics(mode: WallLayoutMode): { stepX: number; stepY: number } {
  if (mode === 'magazine') return { stepX: 118, stepY: 118 };
  if (mode === 'polaroid') return { stepX: 130, stepY: 152 };
  return { stepX: 122, stepY: 122 };
}

const MIN_SCALE = 0.42;
const MAX_SCALE = 2.25;

// Deterministic lightweight hash for subtle organic Polaroid angles & jitter
function seededUnit(i: number, salt: number): number {
  const n = Math.sin((i + 1) * 12.9898 + salt * 78.233) * 43758.5453;
  return n - Math.floor(n);
}

/**
 * Tight zero-gap Bento wall layout engine.
 * When `anchor` is set, reserves an exact multi-cell poster slot anchored at the tile's
 * ACTUAL current visual (row, col) — never `idx % cols` — so right-edge or magazine tiles
 * always expand right in place and never teleport to the left!
 */
function buildWallLayout(
  count: number,
  mode: WallLayoutMode,
  anchor: SelectedPosterAnchor | null
): {
  items: TilePlacement[];
  wallW: number;
  wallH: number;
} {
  const safeCount = Math.max(0, count);
  if (safeCount === 0) {
    return { items: [], wallW: 0, wallH: 0 };
  }

  const selectedIdx = anchor && anchor.idx >= 0 && anchor.idx < safeCount ? anchor.idx : null;
  const hasSel = selectedIdx !== null;

  // Helper: pack N items into a grid with an optional reserved (spanCols x spanRows) poster rectangle
  const packGridWithPoster = (
    unitW: number,
    unitH: number,
    gap: number,
    cols: number,
    spanC: number,
    spanR: number,
    opts?: { staggerRows?: boolean; magazineHeroes?: boolean; polaroidStyle?: boolean }
  ): TilePlacement[] => {
    const stepX = unitW + gap;
    const stepY = unitH + gap;
    const result: TilePlacement[] = new Array(safeCount);
    const occupied = new Set<string>();
    const mark = (r: number, c: number) => occupied.add(`${r},${c}`);
    const isFree = (r: number, c: number) => c >= 0 && c < cols && !occupied.has(`${r},${c}`);
    const canPlace = (r: number, c: number, wCells: number, hCells: number) => {
      for (let rr = r; rr < r + hCells; rr++) {
        for (let cc = c; cc < c + wCells; cc++) {
          if (!isFree(rr, cc)) return false;
        }
      }
      return true;
    };
    const fillRect = (r: number, c: number, wCells: number, hCells: number) => {
      for (let rr = r; rr < r + hCells; rr++) {
        for (let cc = c; cc < c + wCells; cc++) {
          mark(rr, cc);
        }
      }
    };

    let posterR = -1;
    let posterC = -1;

    // 1. Reserve the exact poster cell rectangle anchored at the tile's LIVE visual (row, col)!
    if (hasSel && selectedIdx !== null && anchor) {
      posterC = Math.max(0, Math.min(cols - spanC, anchor.col));
      posterR = Math.max(0, anchor.row);
      fillRect(posterR, posterC, spanC, spanR);
      result[selectedIdx] = {
        x: posterC * stepX,
        y: posterR * stepY,
        w: unitW * spanC + gap * (spanC - 1),
        h: unitH * spanR + gap * (spanR - 1),
        rotate: 0,
        hero: true,
        polaroid: opts?.polaroidStyle,
      };
    }

    // 2. Tightly pack all remaining tiles around the reserved poster with zero empty gaps
    let cursorR = 0;
    let cursorC = 0;
    const advanceToFree = () => {
      while (!isFree(cursorR, cursorC)) {
        cursorC++;
        if (cursorC >= cols) {
          cursorC = 0;
          cursorR++;
        }
      }
    };

    for (let i = 0; i < safeCount; i++) {
      if (i === selectedIdx) continue;
      advanceToFree();

      if (opts?.magazineHeroes) {
        const wantHero = (i === 0 || i % 6 === 0) && canPlace(cursorR, cursorC, 2, 2);
        if (wantHero) {
          fillRect(cursorR, cursorC, 2, 2);
          result[i] = {
            x: cursorC * stepX,
            y: cursorR * stepY,
            w: unitW * 2 + gap,
            h: unitH * 2 + gap,
            rotate: 0,
            hero: true,
          };
          continue;
        }
      }

      mark(cursorR, cursorC);
      let x = cursorC * stepX;
      let y = cursorR * stepY;
      let rot = 0;

      // In stagger mode, keep brick offset on rows that don't intersect the poster (rows next to poster lock flush!)
      if (opts?.staggerRows) {
        const intersectsPoster = hasSel && cursorR >= posterR && cursorR < posterR + spanR;
        if (!intersectsPoster && cursorR % 2 === 1) {
          x += stepX * 0.48;
        }
      }

      if (opts?.polaroidStyle) {
        const nearPoster =
          hasSel &&
          cursorR >= posterR - 1 &&
          cursorR <= posterR + spanR &&
          cursorC >= posterC - 1 &&
          cursorC <= posterC + spanC;
        const jitterScale = nearPoster ? 4 : 10;
        x += (seededUnit(i, 1) - 0.5) * jitterScale;
        y += (seededUnit(i, 2) - 0.5) * jitterScale;
        rot = (seededUnit(i, 3) - 0.5) * (nearPoster ? 5 : 9.5);
      }

      result[i] = {
        x,
        y,
        w: unitW,
        h: unitH,
        rotate: rot,
        polaroid: opts?.polaroidStyle,
      };
    }

    return result;
  };

  let items: TilePlacement[];

  if (mode === 'grid') {
    const cols = Math.max(4, Math.min(20, Math.ceil(Math.sqrt(safeCount * 1.35))));
    items = packGridWithPoster(112, 112, 10, cols, 2, 3);
  } else if (mode === 'stagger') {
    const cols = Math.max(4, Math.min(18, Math.ceil(Math.sqrt(safeCount * 1.35))));
    items = packGridWithPoster(112, 112, 10, cols, 2, 3, { staggerRows: true });
  } else if (mode === 'magazine') {
    const cols = Math.max(4, Math.min(16, Math.ceil(Math.sqrt(safeCount * 1.65))));
    items = packGridWithPoster(108, 108, 10, cols, 2, 3, { magazineHeroes: true });
  } else if (mode === 'polaroid') {
    const cols = Math.max(4, Math.min(16, Math.ceil(Math.sqrt(safeCount * 1.25))));
    items = packGridWithPoster(118, 140, 12, cols, 2, 2, { polaroidStyle: true });
  } else {
    // Golden-angle concentric galaxy spiral with snug zero-gap radial hugging around expanded poster
    const size = 108;
    const goldenAngle = 2.39996323;
    const spread = 80;
    const base: TilePlacement[] = [];
    for (let i = 0; i < safeCount; i++) {
      if (i === 0) {
        base.push({ x: -64, y: -64, w: 128, h: 128, rotate: 0, hero: true });
      } else {
        const radius = spread * Math.sqrt(i + 1.15);
        const angle = i * goldenAngle;
        base.push({
          x: Math.cos(angle) * radius - size / 2,
          y: Math.sin(angle) * radius - size / 2,
          w: size,
          h: size,
          rotate: (seededUnit(i, 4) - 0.5) * 4,
        });
      }
    }

    if (hasSel && selectedIdx !== null && base[selectedIdx]) {
      const sel = base[selectedIdx];
      const scx = sel.x + sel.w / 2;
      const scy = sel.y + sel.h / 2;
      const pw = 224;
      const ph = 320;
      const snugGap = 8;

      items = base.map((it, idx) => {
        if (idx === selectedIdx) {
          return { x: scx - pw / 2, y: scy - ph / 2, w: pw, h: ph, rotate: 0, hero: true };
        }
        const cx = it.x + it.w / 2;
        const cy = it.y + it.h / 2;
        const vx = cx - scx;
        const vy = cy - scy;
        const dist = Math.max(1, Math.hypot(vx, vy));
        const ux = vx / dist;
        const uy = vy / dist;
        const a = pw / 2 + snugGap;
        const b = ph / 2 + snugGap;
        const oa = sel.w / 2;
        const ob = sel.h / 2;
        const rExp = (a * b) / Math.max(1, Math.hypot(b * ux, a * uy));
        const rOrig = (oa * ob) / Math.max(1, Math.hypot(ob * ux, oa * uy));
        const push = Math.max(0, rExp - rOrig);
        return { ...it, x: it.x + ux * push, y: it.y + uy * push };
      });
    } else {
      items = base;
    }
  }

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const it of items) {
    if (it.x < minX) minX = it.x;
    if (it.y < minY) minY = it.y;
    if (it.x + it.w > maxX) maxX = it.x + it.w;
    if (it.y + it.h > maxY) maxY = it.y + it.h;
  }

  for (const it of items) {
    it.x -= minX;
    it.y -= minY;
  }
  return {
    items,
    wallW: Math.max(0, maxX - minX),
    wallH: Math.max(0, maxY - minY),
  };
}

interface WallTileProps {
  track: UnifiedTrack;
  index: number;
  placement: TilePlacement;
  rippleDelayMs: number;
  isSelected: boolean;
  isCurrentTrack: boolean;
  isPlayingThis: boolean;
  onSelectTile: (idx: number) => void;
  onPlayTile: (track: UnifiedTrack, idx: number) => void;
}

const WallTile: React.FC<WallTileProps> = memo(
  ({
    track,
    index,
    placement,
    rippleDelayMs,
    isSelected,
    isCurrentTrack,
    isPlayingThis,
    onSelectTile,
    onPlayTile,
  }) => {
    const { x, y, w, h, rotate, polaroid, hero } = placement;
    const effectiveRotate = isSelected ? 0 : rotate;
    const thumbUrl = getFastWallThumbUrl(track.coverUrl);

    return (
      <div
        data-wall-tile={index}
        style={{
          position: 'absolute',
          left: 0,
          top: 0,
          width: w,
          height: h,
          transform: `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) rotate(${effectiveRotate}deg)`,
          zIndex: isSelected ? 22 : isCurrentTrack ? 12 : hero ? 4 : 1,
          // Pure GPU compositor-only transform transition (zero width/height/shadow layout thrash!)
          transition: isSelected
            ? 'transform 380ms cubic-bezier(0.16, 1, 0.3, 1)'
            : `transform 460ms cubic-bezier(0.16, 1, 0.3, 1) ${rippleDelayMs}ms`,
          willChange: 'transform',
          contain: 'layout style paint',
        }}
        onClick={(e) => {
          e.stopPropagation();
          if (!isSelected) {
            onSelectTile(index);
          }
        }}
        className="select-none cursor-pointer"
      >
        {/* Inner GPU visual shell — blooms with pure GPU spring scale(0.54 -> 1.018 -> 1) when selected */}
        <div
          className={`w-full h-full flex flex-col relative overflow-hidden ${
            isSelected
              ? 'wall-poster-bloom rounded-[20px] bg-[#10131e] ring-1 ring-white/40 shadow-[0_20px_48px_rgba(0,0,0,0.75)]'
              : polaroid
              ? `p-1.5 pb-6 rounded-[10px] bg-white/92 text-slate-900 ${
                  isCurrentTrack
                    ? 'ring-2 ring-rose-400 shadow-[0_14px_30px_rgba(244,63,94,0.42)]'
                    : 'shadow-[0_12px_28px_rgba(0,0,0,0.58)]'
                }`
              : `rounded-[16px] ${
                  isCurrentTrack
                    ? 'ring-2 ring-rose-400/90 shadow-[0_12px_30px_rgba(244,63,94,0.42)]'
                    : 'ring-1 ring-white/15 shadow-[0_10px_24px_rgba(0,0,0,0.52)]'
                }`
          }`}
        >
          {/* Cover-tinted subtle gradient behind poster footer */}
          {isSelected && (
            <div
              className="absolute inset-0 opacity-45 pointer-events-none"
              style={{
                background: `linear-gradient(180deg, transparent 52%, ${track.colors?.[0] || '#312e81'}88 82%, #0b0d15 100%)`,
              }}
            />
          )}

          {/* Persistent Cover Image Box: full tile when compact, crisp 1:1 top artwork when expanded into poster */}
          <div
            className={`relative w-full overflow-hidden shrink-0 ${
              isSelected
                ? 'aspect-square'
                : polaroid
                ? 'aspect-square rounded-[6px]'
                : 'h-full'
            }`}
          >
            {/* Always-mounted pre-warmed thumbnail base (0ms instant paint, zero dark flash) */}
            <div className="w-full h-full pointer-events-none">
              <ArtCover colors={track.colors || ['#6366f1', '#06b6d4']} coverUrl={thumbUrl} seed={index + 1} />
            </div>

            {/* Subtle full-res enhancement layer when expanded as poster */}
            {isSelected && track.coverUrl && track.coverUrl !== thumbUrl && (
              <img
                src={track.coverUrl}
                alt={track.title}
                referrerPolicy="no-referrer"
                decoding="async"
                className="absolute inset-0 w-full h-full object-cover pointer-events-none"
              />
            )}

            {/* Selected Poster Corner Badges & Top-Right Jewel Play Button (GPU-safe matte translucent, zero backdrop-blur frame drop) */}
            {isSelected && (
              <>
                <div className="absolute inset-x-0 top-0 h-14 bg-gradient-to-b from-black/50 to-transparent pointer-events-none" />
                <div className="absolute inset-x-0 bottom-0 h-12 bg-gradient-to-t from-[#0f121d] via-[#0f121d]/40 to-transparent pointer-events-none" />

                <div className="absolute top-2.5 left-2.5 flex items-center gap-1 pointer-events-none">
                  <span className="px-1.5 py-0.5 rounded-full bg-black/58 border border-white/22 text-[9px] font-mono font-bold text-white/95">
                    #{String(index + 1).padStart(2, '0')}
                  </span>
                  {track.quality && (
                    <span className="px-1.5 py-0.5 rounded-full bg-black/58 border border-white/22 text-[8.5px] font-bold text-amber-200">
                      {track.quality}
                    </span>
                  )}
                </div>

                <button
                  type="button"
                  data-wall-play="1"
                  onClick={(e) => {
                    e.stopPropagation();
                    onPlayTile(track, index);
                  }}
                  aria-label={isPlayingThis ? `暂停 ${track.title}` : `播放 ${track.title}`}
                  className={`absolute top-2.5 right-2.5 w-9 h-9 rounded-full border flex items-center justify-center shadow-[0_6px_20px_rgba(0,0,0,0.55)] active:scale-90 transition-transform ${
                    isPlayingThis
                      ? 'bg-white text-slate-950 border-white/95'
                      : 'bg-black/60 hover:bg-black/75 text-white border-white/40'
                  }`}
                >
                  {isPlayingThis ? (
                    <svg className="w-4 h-4" viewBox="0 0 24 24" fill="currentColor">
                      <rect x="6.5" y="5" width="3.8" height="14" rx="1.1" />
                      <rect x="13.7" y="5" width="3.8" height="14" rx="1.1" />
                    </svg>
                  ) : (
                    <svg className="w-4 h-4 translate-x-[1px]" viewBox="0 0 24 24" fill="currentColor">
                      <path d="M8 5.2v13.6c0 .8.9 1.3 1.6.8l10.2-6.8c.6-.4.6-1.2 0-1.6L9.6 4.4C8.9 3.9 8 4.4 8 5.2z" />
                    </svg>
                  )}
                </button>
              </>
            )}

            {/* Compact Unselected Tile Overlays */}
            {!isSelected && !polaroid && (
              <div className="absolute inset-x-0 bottom-0 pt-6 pb-1.5 px-2 bg-gradient-to-t from-black/75 via-black/30 to-transparent pointer-events-none">
                <div className={`${hero ? 'text-[12px]' : 'text-[10px]'} font-semibold text-white/95 truncate leading-tight`}>
                  {track.title}
                </div>
                {hero && (
                  <div className="text-[10px] text-white/70 truncate mt-0.5">{track.artist}</div>
                )}
              </div>
            )}

            {!isSelected && isCurrentTrack && (
              <div className="absolute top-2 right-2 px-1.5 py-0.5 rounded-full bg-rose-500/90 text-[9px] font-bold text-white flex items-center gap-1 shadow pointer-events-none">
                <span className={`w-1.5 h-1.5 rounded-full bg-white ${isPlayingThis ? 'animate-pulse' : ''}`} />
                <span>{isPlayingThis ? '播放中' : '已暂停'}</span>
              </div>
            )}
          </div>

          {/* Unselected Polaroid Bottom Caption */}
          {!isSelected && polaroid && (
            <div className="absolute inset-x-1.5 bottom-1 text-center pointer-events-none">
              <div className="text-[9.5px] font-bold text-slate-800 truncate leading-tight">{track.title}</div>
            </div>
          )}

          {/* Expanded Poster Editorial Footer (pure GPU fade + 10px slide-in) */}
          {isSelected && (
            <div className="wall-poster-footer-in relative z-10 flex-1 px-3.5 pt-1.5 pb-3 flex flex-col justify-between min-h-0">
              <div className="min-w-0">
                <div className="text-[15px] font-bold text-white leading-snug line-clamp-2 tracking-tight">
                  {track.title}
                </div>
                <div className="text-[11px] text-white/68 truncate mt-1">
                  {track.artist}
                  {track.album ? ` · ${track.album}` : ''}
                </div>
              </div>

              <div className="pt-2 border-t border-white/12 flex items-center justify-between gap-1.5">
                <div className="flex items-center gap-1.5 min-w-0">
                  <PlatformBadge platform={track.platform} trackId={track.id} />
                  <span className="text-[8.5px] tracking-[0.14em] uppercase text-white/40 font-mono truncate">
                    POSTER
                  </span>
                </div>
                {isCurrentTrack ? (
                  <span className="text-[10px] font-semibold text-rose-300 flex items-center gap-1 shrink-0">
                    <span className={`w-1.5 h-1.5 rounded-full bg-rose-400 ${isPlayingThis ? 'animate-pulse' : ''}`} />
                    {isPlayingThis ? '正在播放' : '已暂停'}
                  </span>
                ) : (
                  <span className="text-[9.5px] text-white/45 shrink-0">点右上角播放</span>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    );
  }
);

export const PlaylistCoverWallModal: React.FC<PlaylistCoverWallModalProps> = ({
  open,
  cacheKey = 'default',
  title,
  tracks,
  onClose,
}) => {
  const { currentTrackId, isPlaying, setFullPlayerOpen, showToast } = usePlayerStore(
    useShallow((s) => ({
      currentTrackId: s.queue[s.currentIndex]?.id || '',
      isPlaying: s.isPlaying,
      setFullPlayerOpen: s.setFullPlayerOpen,
      showToast: s.showToast,
    }))
  );

  const [layoutMode, setLayoutMode] = useState<WallLayoutMode>(() => {
    const saved = getSavedWallLayoutMode();
    if (saved === 'grid' || saved === 'stagger' || saved === 'magazine' || saved === 'polaroid' || saved === 'spiral') {
      return saved;
    }
    return 'grid';
  });
  const [selectedAnchor, setSelectedAnchor] = useState<SelectedPosterAnchor | null>(null);
  const selectedIdx = selectedAnchor ? selectedAnchor.idx : null;
  const [chromeVisible, setChromeVisible] = useState(true);
  const [zoomPct, setZoomPct] = useState(100);
  const [viewport, setViewport] = useState(() => ({
    w: typeof window !== 'undefined' ? window.innerWidth : 390,
    h: typeof window !== 'undefined' ? window.innerHeight : 844,
  }));

  const canvasRef = useRef<HTMLDivElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const posRef = useRef({ x: 0, y: 0, scale: 1 });
  const velRef = useRef({ vx: 0, vy: 0 });
  const animRafRef = useRef<number | null>(null);
  const lastGestureEndAtRef = useRef<number>(0);

  // Multi-pointer tracking for silky 1-finger pan + true 2-finger pinch-to-zoom!
  const pointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const dragRef = useRef({
    active: false,
    pointerId: -1,
    startX: 0,
    startY: 0,
    lastX: 0,
    lastY: 0,
    lastTime: 0,
    originX: 0,
    originY: 0,
    moved: false,
  });
  const pinchRef = useRef({
    active: false,
    startDist: 1,
    startScale: 1,
    worldAnchorX: 0,
    worldAnchorY: 0,
  });

  // Zero-gap tight reflow layout anchored at the tapped tile's LIVE visual (row, col)!
  const layout = useMemo(
    () => buildWallLayout(tracks.length, layoutMode, selectedAnchor),
    [tracks.length, layoutMode, selectedAnchor]
  );
  const layoutRef = useRef(layout);
  layoutRef.current = layout;

  const selectTileInPlace = useCallback(
    (idx: number) => {
      const curItem = layoutRef.current.items[idx];
      const { stepX, stepY } = getModeCellMetrics(layoutMode);
      const row = curItem ? Math.max(0, Math.round(curItem.y / stepY)) : 0;
      const col = curItem ? Math.max(0, Math.round(curItem.x / stepX)) : 0;
      setSelectedAnchor({ idx, row, col });
    },
    [layoutMode]
  );

  // Zoom-aware 2D viewport culling (keeps 60fps even with 500+ songs at 0.45x zoom-out!)
  const [visRect, setVisRect] = useState({ l: -300, r: 900, t: -300, b: 1200 });
  const visRectRef = useRef(visRect);
  const lastZoomBadgeRef = useRef(100);

  const syncVisRect = useCallback(
    (ox: number, oy: number, s: number) => {
      const safeS = Math.max(MIN_SCALE, s);
      const overscan = 280 / safeS;
      const quant = 90;
      const l = Math.floor((-ox / safeS - overscan) / quant) * quant;
      const r = Math.ceil(((viewport.w - ox) / safeS + overscan) / quant) * quant;
      const t = Math.floor((-oy / safeS - overscan) / quant) * quant;
      const b = Math.ceil(((viewport.h - oy) / safeS + overscan) / quant) * quant;
      const prev = visRectRef.current;
      if (prev.l !== l || prev.r !== r || prev.t !== t || prev.b !== b) {
        const next = { l, r, t, b };
        visRectRef.current = next;
        setVisRect(next);
      }
      const nextPct = Math.round(safeS * 100);
      if (Math.abs(nextPct - lastZoomBadgeRef.current) >= 2) {
        lastZoomBadgeRef.current = nextPct;
        setZoomPct(nextPct);
      }
    },
    [viewport.w, viewport.h]
  );

  const getBounds = useCallback(
    (scale: number) => {
      const sw = layout.wallW * scale;
      const sh = layout.wallH * scale;
      const padX = Math.max(56, Math.round(viewport.w * 0.42));
      const padY = Math.max(112, Math.round(viewport.h * 0.36));
      const minX = viewport.w - sw - padX;
      const maxX = padX;
      const minY = viewport.h - sh - padY;
      const maxY = padY;
      return {
        minX: Math.min(minX, (viewport.w - sw) / 2),
        maxX: Math.max(maxX, (viewport.w - sw) / 2),
        minY: Math.min(minY, (viewport.h - sh) / 2),
        maxY: Math.max(maxY, (viewport.h - sh) / 2),
      };
    },
    [layout.wallW, layout.wallH, viewport.w, viewport.h]
  );

  const applyTransform = useCallback(
    (x: number, y: number, scale: number) => {
      const clampedS = Math.max(MIN_SCALE, Math.min(MAX_SCALE, scale));
      posRef.current.x = x;
      posRef.current.y = y;
      posRef.current.scale = clampedS;
      if (stageRef.current) {
        stageRef.current.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) scale(${clampedS.toFixed(4)})`;
      }
      syncVisRect(x, y, clampedS);
    },
    [syncVisRect]
  );

  const stopAnimation = useCallback(() => {
    if (animRafRef.current !== null) {
      cancelAnimationFrame(animRafRef.current);
      animRafRef.current = null;
    }
  }, []);

  const animateTo = useCallback(
    (targetX: number, targetY: number, targetScale?: number) => {
      stopAnimation();
      const ts = Math.max(MIN_SCALE, Math.min(MAX_SCALE, targetScale ?? posRef.current.scale));
      const b = getBounds(ts);
      const tx = Math.max(b.minX, Math.min(b.maxX, targetX));
      const ty = Math.max(b.minY, Math.min(b.maxY, targetY));

      const tick = () => {
        const cur = posRef.current;
        const dx = tx - cur.x;
        const dy = ty - cur.y;
        const ds = ts - cur.scale;
        if (Math.hypot(dx, dy) < 0.8 && Math.abs(ds) < 0.004) {
          applyTransform(tx, ty, ts);
          animRafRef.current = null;
          return;
        }
        applyTransform(cur.x + dx * 0.14, cur.y + dy * 0.14, cur.scale + ds * 0.14);
        animRafRef.current = requestAnimationFrame(tick);
      };
      animRafRef.current = requestAnimationFrame(tick);
    },
    [applyTransform, getBounds, stopAnimation]
  );

  const focusItemRect = useCallback(
    (item: TilePlacement | undefined, smooth = true, targetScale?: number) => {
      if (!item) return;
      const s = Math.max(MIN_SCALE, Math.min(MAX_SCALE, targetScale ?? posRef.current.scale));
      const cx = item.x + item.w / 2;
      const cy = item.y + item.h / 2;
      const tx = viewport.w / 2 - cx * s;
      const ty = viewport.h * 0.5 - cy * s;
      if (smooth) {
        animateTo(tx, ty, s);
      } else {
        const b = getBounds(s);
        applyTransform(
          Math.max(b.minX, Math.min(b.maxX, tx)),
          Math.max(b.minY, Math.min(b.maxY, ty)),
          s
        );
      }
    },
    [animateTo, applyTransform, getBounds, viewport.h, viewport.w]
  );

  const focusTileIndex = useCallback(
    (idx: number, smooth = true, targetScale?: number) => {
      focusItemRect(layout.items[idx], smooth, targetScale);
    },
    [focusItemRect, layout.items]
  );

  useEffect(() => {
    if (!open) return;
    const measure = () => {
      const rect = canvasRef.current?.getBoundingClientRect();
      setViewport({
        w: rect?.width || window.innerWidth,
        h: rect?.height || window.innerHeight,
      });
    };
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, [open]);

  // Center wall (or restore cached camera / playing tile / spiral core) on open or layout mode switch
  useEffect(() => {
    if (!open) {
      if (tracks.length > 0) {
        saveWallCamera(`${cacheKey}:${layoutMode}`, { ...posRef.current });
      }
      stopAnimation();
      pointersRef.current.clear();
      pinchRef.current.active = false;
      dragRef.current.active = false;
      dragRef.current.moved = false;
      setSelectedAnchor(null);
      setChromeVisible(true);
      return;
    }
    setChromeVisible(true);
    warmCoverWallThumbnails(tracks, { maxCount: 110, concurrency: 4 });

    const savedCam = getWallCamera(`${cacheKey}:${layoutMode}`);
    if (savedCam) {
      const b = getBounds(savedCam.scale);
      applyTransform(
        Math.max(b.minX, Math.min(b.maxX, savedCam.x)),
        Math.max(b.minY, Math.min(b.maxY, savedCam.y)),
        savedCam.scale
      );
      return () => stopAnimation();
    }

    const defaultScale = layoutMode === 'spiral' ? 0.92 : 1;
    const playingIdx = currentTrackId ? tracks.findIndex((t) => t.id === currentTrackId) : -1;
    if (playingIdx >= 0) {
      focusTileIndex(playingIdx, false, defaultScale);
    } else if (layoutMode === 'spiral' && layout.items[0]) {
      focusTileIndex(0, false, defaultScale);
    } else {
      const cx = (viewport.w - layout.wallW * defaultScale) / 2;
      const cy = Math.min(138, (viewport.h - layout.wallH * defaultScale) / 2);
      const b = getBounds(defaultScale);
      applyTransform(
        Math.max(b.minX, Math.min(b.maxX, cx)),
        Math.max(b.minY, Math.min(b.maxY, cy)),
        defaultScale
      );
    }
    return () => stopAnimation();
  }, [open, cacheKey, layoutMode, tracks.length, viewport.w, viewport.h]); // eslint-disable-line react-hooks/exhaustive-deps

  // Clear stale anchor safely if tracks list shrinks while Cover Wall is open
  useEffect(() => {
    if (selectedAnchor && selectedAnchor.idx >= tracks.length) {
      setSelectedAnchor(null);
    }
  }, [selectedAnchor, tracks.length]);

  // Smoothly frame the newly expanded poster whenever selectedIdx changes
  useEffect(() => {
    if (!open || selectedIdx === null) return;
    const item = layout.items[selectedIdx];
    if (!item) return;
    const cur = posRef.current;
    const comfortScale = cur.scale < 0.85 ? 0.98 : cur.scale > 1.35 ? 1.15 : cur.scale;
    const sx = cur.x + (item.x + item.w / 2) * cur.scale;
    const sy = cur.y + (item.y + item.h / 2) * cur.scale;
    const halfPW = (item.w * comfortScale) / 2 + 16;
    const halfPH = (item.h * comfortScale) / 2 + 20;
    const needGlide =
      Math.abs(comfortScale - cur.scale) > 0.02 ||
      sx - halfPW < 8 ||
      sx + halfPW > viewport.w - 8 ||
      sy - halfPH < 110 ||
      sy + halfPH > viewport.h - 80;
    if (needGlide) {
      focusItemRect(item, true, comfortScale);
    }
  }, [open, selectedIdx, layout, focusItemRect, viewport.w, viewport.h]);

  const startInertia = useCallback(() => {
    stopAnimation();
    const tick = () => {
      const s = posRef.current.scale;
      const b = getBounds(s);
      let { x, y } = posRef.current;
      let { vx, vy } = velRef.current;

      x += vx;
      y += vy;
      vx *= 0.92;
      vy *= 0.92;

      if (x < b.minX) {
        x += (b.minX - x) * 0.22;
        vx *= 0.55;
      } else if (x > b.maxX) {
        x += (b.maxX - x) * 0.22;
        vx *= 0.55;
      }
      if (y < b.minY) {
        y += (b.minY - y) * 0.22;
        vy *= 0.55;
      } else if (y > b.maxY) {
        y += (b.maxY - y) * 0.22;
        vy *= 0.55;
      }

      velRef.current = { vx, vy };
      applyTransform(x, y, s);

      const inBounds = x >= b.minX - 0.5 && x <= b.maxX + 0.5 && y >= b.minY - 0.5 && y <= b.maxY + 0.5;
      if (inBounds && Math.hypot(vx, vy) < 0.35) {
        applyTransform(Math.max(b.minX, Math.min(b.maxX, x)), Math.max(b.minY, Math.min(b.maxY, y)), s);
        animRafRef.current = null;
        return;
      }
      animRafRef.current = requestAnimationFrame(tick);
    };
    animRafRef.current = requestAnimationFrame(tick);
  }, [applyTransform, getBounds, stopAnimation]);

  const beginPinchFromCurrentPointers = () => {
    const pts = Array.from(pointersRef.current.values());
    if (pts.length < 2) return;
    const [p1, p2] = pts;
    const dist = Math.max(12, Math.hypot(p2.x - p1.x, p2.y - p1.y));
    const midX = (p1.x + p2.x) / 2;
    const midY = (p1.y + p2.y) / 2;
    const cur = posRef.current;
    pinchRef.current = {
      active: true,
      startDist: dist,
      startScale: cur.scale,
      worldAnchorX: (midX - cur.x) / cur.scale,
      worldAnchorY: (midY - cur.y) / cur.scale,
    };
    dragRef.current.active = false;
    dragRef.current.moved = true;
    velRef.current = { vx: 0, vy: 0 };
    setChromeVisible(false);
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement)?.closest('[data-wall-play="1"]')) {
      dragRef.current.moved = false;
      return;
    }
    stopAnimation();
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (pointersRef.current.size >= 2) {
      try {
        canvasRef.current?.setPointerCapture?.(e.pointerId);
      } catch {
        // ignore
      }
      beginPinchFromCurrentPointers();
      return;
    }

    const now = performance.now();
    dragRef.current = {
      active: true,
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      lastX: e.clientX,
      lastY: e.clientY,
      lastTime: now,
      originX: posRef.current.x,
      originY: posRef.current.y,
      moved: false,
    };
    velRef.current = { vx: 0, vy: 0 };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!pointersRef.current.has(e.pointerId)) return;
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (pinchRef.current.active && pointersRef.current.size >= 2) {
      const pts = Array.from(pointersRef.current.values());
      const [p1, p2] = pts;
      const dist = Math.max(12, Math.hypot(p2.x - p1.x, p2.y - p1.y));
      const midX = (p1.x + p2.x) / 2;
      const midY = (p1.y + p2.y) / 2;
      const p = pinchRef.current;
      const nextScale = Math.max(MIN_SCALE, Math.min(MAX_SCALE, p.startScale * (dist / p.startDist)));
      const nextX = midX - p.worldAnchorX * nextScale;
      const nextY = midY - p.worldAnchorY * nextScale;
      applyTransform(nextX, nextY, nextScale);
      return;
    }

    const d = dragRef.current;
    if (!d.active || d.pointerId !== e.pointerId) return;
    const dxTotal = e.clientX - d.startX;
    const dyTotal = e.clientY - d.startY;
    if (!d.moved && Math.hypot(dxTotal, dyTotal) > 8) {
      d.moved = true;
      setChromeVisible(false);
      try {
        canvasRef.current?.setPointerCapture?.(e.pointerId);
      } catch {
        // ignore
      }
    }
    if (!d.moved) return;

    const now = performance.now();
    const dt = Math.max(8, now - d.lastTime);
    const instVx = ((e.clientX - d.lastX) / dt) * 16;
    const instVy = ((e.clientY - d.lastY) / dt) * 16;
    velRef.current = {
      vx: velRef.current.vx * 0.4 + instVx * 0.6,
      vy: velRef.current.vy * 0.4 + instVy * 0.6,
    };
    d.lastX = e.clientX;
    d.lastY = e.clientY;
    d.lastTime = now;

    const s = posRef.current.scale;
    const b = getBounds(s);
    let nx = d.originX + dxTotal;
    let ny = d.originY + dyTotal;
    if (nx < b.minX) nx = b.minX + (nx - b.minX) * 0.28;
    else if (nx > b.maxX) nx = b.maxX + (nx - b.maxX) * 0.28;
    if (ny < b.minY) ny = b.minY + (ny - b.minY) * 0.28;
    else if (ny > b.maxY) ny = b.maxY + (ny - b.maxY) * 0.28;

    applyTransform(nx, ny, s);
  };

  const handlePointerEnd = (e: React.PointerEvent<HTMLDivElement>) => {
    pointersRef.current.delete(e.pointerId);
    try {
      canvasRef.current?.releasePointerCapture?.(e.pointerId);
    } catch {
      // ignore
    }

    if (pinchRef.current.active) {
      lastGestureEndAtRef.current = performance.now();
      if (pointersRef.current.size < 2) {
        pinchRef.current.active = false;
        const rem = Array.from(pointersRef.current.entries())[0];
        if (rem) {
          const [remId, remPt] = rem;
          dragRef.current = {
            active: true,
            pointerId: remId,
            startX: remPt.x,
            startY: remPt.y,
            lastX: remPt.x,
            lastY: remPt.y,
            lastTime: performance.now(),
            originX: posRef.current.x,
            originY: posRef.current.y,
            moved: true,
          };
        } else {
          animateTo(posRef.current.x, posRef.current.y, posRef.current.scale);
        }
      }
      return;
    }

    const d = dragRef.current;
    if (!d.active || d.pointerId !== e.pointerId) return;
    d.active = false;
    if (d.moved) {
      lastGestureEndAtRef.current = performance.now();
      startInertia();
    }
  };

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    stopAnimation();
    const cur = posRef.current;
    const factor = e.deltaY < 0 ? 1.1 : 0.91;
    const nextScale = Math.max(MIN_SCALE, Math.min(MAX_SCALE, cur.scale * factor));
    const rect = canvasRef.current?.getBoundingClientRect();
    const mx = e.clientX - (rect?.left || 0);
    const my = e.clientY - (rect?.top || 0);
    const wx = (mx - cur.x) / cur.scale;
    const wy = (my - cur.y) / cur.scale;
    const nx = mx - wx * nextScale;
    const ny = my - wy * nextScale;
    const b = getBounds(nextScale);
    applyTransform(
      Math.max(b.minX, Math.min(b.maxX, nx)),
      Math.max(b.minY, Math.min(b.maxY, ny)),
      nextScale
    );
  };

  const handleSelectTile = useCallback(
    (idx: number) => {
      if (dragRef.current.moved || performance.now() - lastGestureEndAtRef.current < 260) return;
      setChromeVisible(true);
      selectTileInPlace(idx);
    },
    [selectTileInPlace]
  );

  const handlePlayTile = useCallback(
    (track: UnifiedTrack, idx: number) => {
      if (track.id === currentTrackId) {
        audioEngine.togglePlay();
        return;
      }
      selectTileInPlace(idx);
      void audioEngine.playTrack(track, tracks, false);
      showToast(`正在播放《${track.title}》`);
    },
    [currentTrackId, selectTileInPlace, showToast, tracks]
  );

  const selectedTrack = selectedIdx !== null ? tracks[selectedIdx] : null;
  const playingIndexInWall = useMemo(
    () => (currentTrackId ? tracks.findIndex((t) => t.id === currentTrackId) : -1),
    [currentTrackId, tracks]
  );

  const visibleIndices = useMemo(() => {
    const out: number[] = [];
    const { l, r, t, b } = visRect;
    for (let i = 0; i < layout.items.length; i++) {
      const it = layout.items[i];
      if (i === selectedIdx || (it.x + it.w >= l && it.x <= r && it.y + it.h >= t && it.y <= b)) {
        out.push(i);
      }
    }
    return out;
  }, [layout.items, selectedIdx, visRect]);

  if (!open) return null;

  const ambientTrack = selectedTrack || tracks[playingIndexInWall >= 0 ? playingIndexInWall : 0];
  const c1 = ambientTrack?.colors?.[0] || '#312e81';
  const c2 = ambientTrack?.colors?.[1] || '#0f172a';

  return (
    <div className="absolute inset-0 z-[85] stage-dark-scope bg-[#090b12] text-white overflow-hidden select-none">
      {/* Pure GPU Multi-Orb Ambient Wash (ZERO blur(48px) texture re-allocation = ZERO black flicker on tile click!) */}
      <div
        className="absolute inset-0 pointer-events-none"
        style={{
          background: `radial-gradient(circle at 26% 24%, ${c1}52 0%, transparent 56%), radial-gradient(circle at 78% 76%, ${c2}48 0%, transparent 58%), #090b12`,
        }}
      />

      {/* Interactive 2D Draggable + Pinch-to-Zoom Tight-Hugging Mosaic Canvas */}
      <div
        ref={canvasRef}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerEnd}
        onPointerCancel={handlePointerEnd}
        onDragStart={(e) => e.preventDefault()}
        onWheel={handleWheel}
        onClick={() => {
          if (dragRef.current.moved || performance.now() - lastGestureEndAtRef.current < 260) return;
          if (!chromeVisible) {
            setChromeVisible(true);
            return;
          }
          if (selectedIdx !== null) {
            setSelectedAnchor(null);
          } else {
            setChromeVisible(false);
          }
        }}
        style={{ touchAction: 'none' }}
        className="absolute inset-0 overflow-hidden cursor-grab active:cursor-grabbing"
      >
        <div
          ref={stageRef}
          style={{
            position: 'absolute',
            left: 0,
            top: 0,
            width: layout.wallW,
            height: layout.wallH,
            transformOrigin: '0 0',
            willChange: 'transform',
          }}
        >
          {visibleIndices.map((idx) => {
            const t = tracks[idx];
            const placement = layout.items[idx];
            if (!t || !placement) return null;
            const isCurrent = Boolean(currentTrackId && t.id === currentTrackId);
            // Subtle physical ripple delay radiating outward from the blooming poster (0..68ms)
            let rippleDelayMs = 0;
            if (selectedIdx !== null && idx !== selectedIdx && layout.items[selectedIdx]) {
              const sel = layout.items[selectedIdx];
              const d = Math.hypot(
                placement.x + placement.w / 2 - (sel.x + sel.w / 2),
                placement.y + placement.h / 2 - (sel.y + sel.h / 2)
              );
              rippleDelayMs = Math.min(68, Math.round(d * 0.1));
            }
            return (
              <WallTile
                key={`${layoutMode}_${t.id}_${idx}`}
                track={t}
                index={idx}
                placement={placement}
                rippleDelayMs={rippleDelayMs}
                isSelected={selectedIdx === idx}
                isCurrentTrack={isCurrent}
                isPlayingThis={isCurrent && isPlaying}
                onSelectTile={handleSelectTile}
                onPlayTile={handlePlayTile}
              />
            );
          })}
        </div>
      </div>

      {/* Floating Top Header + 5 Arrangement Modes Selector (auto-hides during drag/pinch; tap screen to reveal) */}
      <div
        style={{ paddingTop: 'calc(14px + var(--safe-top))' }}
        className={`absolute inset-x-0 top-0 z-30 px-4 pb-3 bg-gradient-to-b from-[#090b12]/92 via-[#090b12]/65 to-transparent pointer-events-none space-y-2.5 transition-all duration-250 ease-out ${
          chromeVisible ? 'opacity-100 translate-y-0' : 'opacity-0 -translate-y-4'
        }`}
      >
        <div className={`flex items-center justify-between gap-2 ${chromeVisible ? 'pointer-events-auto' : 'pointer-events-none'}`}>
          <button
            type="button"
            onClick={onClose}
            className="w-10 h-10 rounded-full bg-black/45 backdrop-blur-xl border border-white/20 flex items-center justify-center text-white tap-spring-sm shrink-0"
            aria-label="退出封面墙"
          >
            <svg className="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
              <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
            </svg>
          </button>

          <div className="min-w-0 flex-1 text-center px-1">
            <div className="text-[14px] font-bold text-white truncate">{title} · 封面墙</div>
            <div className="text-[10.5px] text-white/60 truncate">
              共 {tracks.length} 张 · 拖动隐藏顶栏 · 双指缩放 · 点封面展开海报
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {zoomPct !== 100 && (
              <button
                type="button"
                onClick={() => {
                  const cur = posRef.current;
                  const cx = (viewport.w / 2 - cur.x) / cur.scale;
                  const cy = (viewport.h / 2 - cur.y) / cur.scale;
                  animateTo(viewport.w / 2 - cx, viewport.h / 2 - cy, 1);
                }}
                className="px-2.5 h-9 rounded-full bg-sky-500/25 backdrop-blur-xl border border-sky-300/45 text-[10.5px] font-mono font-semibold text-sky-100 tap-spring-sm"
                title="点击复位 100% 缩放"
              >
                {zoomPct}%
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                if (!tracks.length) return;
                const rand = Math.floor(Math.random() * tracks.length);
                selectTileInPlace(rand);
              }}
              className="w-9 h-9 rounded-full bg-black/45 backdrop-blur-xl border border-white/20 flex items-center justify-center text-sky-200 tap-spring-sm"
              aria-label="随机挑一首"
              title="随机挑一首"
            >
              <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <path strokeLinecap="round" strokeLinejoin="round" d="M16 3h5v5M4 20L21 3M21 16v5h-5M15 15l6 6M4 4l5 5" />
              </svg>
            </button>
            {playingIndexInWall >= 0 && (
              <button
                type="button"
                onClick={() => {
                  selectTileInPlace(playingIndexInWall);
                }}
                className="px-2.5 h-9 rounded-full bg-rose-500/25 backdrop-blur-xl border border-rose-400/45 text-[11px] font-semibold text-rose-100 tap-spring-sm"
                title="定位正在播放的封面"
              >
                定位
              </button>
            )}
          </div>
        </div>

        {/* 5 Arrangement Mode Switcher Strip */}
        <div className={`flex items-center justify-center ${chromeVisible ? 'pointer-events-auto' : 'pointer-events-none'}`}>
          <div className="p-1 rounded-full bg-black/45 backdrop-blur-xl border border-white/18 flex items-center gap-0.5 overflow-x-auto no-scrollbar max-w-full">
            {LAYOUT_OPTIONS.map((opt) => {
              const active = layoutMode === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => {
                    if (opt.id !== layoutMode) {
                      saveWallCamera(`${cacheKey}:${layoutMode}`, { ...posRef.current });
                      saveWallLayoutMode(opt.id);
                      setSelectedAnchor(null);
                      setLayoutMode(opt.id);
                      showToast(`封面墙排列：${opt.hint}`);
                    }
                  }}
                  className={`px-3 py-1 rounded-full text-[11px] whitespace-nowrap transition tap-spring-sm ${
                    active
                      ? 'bg-white/22 text-white font-bold shadow-sm'
                      : 'text-white/65 hover:text-white/90 font-medium'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Floating Bottom Action Pill (minimal when Cover Poster is expanded; auto-hides on drag/pinch) */}
      <div
        style={{ paddingBottom: 'calc(18px + var(--safe-bottom))' }}
        className={`absolute inset-x-0 bottom-0 z-30 px-4 pt-6 bg-gradient-to-t from-[#090b12]/88 via-[#090b12]/40 to-transparent pointer-events-none transition-all duration-250 ease-out ${
          chromeVisible ? 'opacity-100 translate-y-0' : 'opacity-0 translate-y-4'
        }`}
      >
        {selectedTrack ? (
          <div className="flex items-center justify-center gap-2">
            <button
              type="button"
              onClick={() => setSelectedAnchor(null)}
              className={`px-3.5 py-2 rounded-full bg-black/50 backdrop-blur-xl border border-white/18 text-[11.5px] font-medium text-white/85 tap-spring-sm ${
                chromeVisible ? 'pointer-events-auto' : 'pointer-events-none'
              }`}
            >
              收起海报
            </button>
            {selectedTrack.id === currentTrackId && (
              <button
                type="button"
                onClick={() => setFullPlayerOpen(true)}
                className={`px-4 py-2 rounded-full bg-white/18 backdrop-blur-xl border border-white/30 text-[11.5px] font-semibold text-white flex items-center gap-1.5 tap-spring-sm ${
                  chromeVisible ? 'pointer-events-auto' : 'pointer-events-none'
                }`}
              >
                <span className={`w-1.5 h-1.5 rounded-full bg-rose-400 ${isPlaying ? 'animate-pulse' : ''}`} />
                <span>进入全屏播放页 →</span>
              </button>
            )}
          </div>
        ) : (
          <div className="flex justify-center">
            <div className={`px-4 py-2 rounded-full bg-black/45 backdrop-blur-xl border border-white/15 text-[11.5px] text-white/75 ${chromeVisible ? 'pointer-events-auto' : 'pointer-events-none'}`}>
              拖动自动隐藏导航栏 · 双指缩放 · 点封面展开海报
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
