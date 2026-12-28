import React, { useEffect, useMemo, useRef } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import type { LyricLine, LyricStyle } from '../../types/music';
import { formatTime } from '../../core/presets';
import { ArtCover } from '../glass/ArtCover';

interface FoliaLyricStageProps {
  lyrics: LyricLine[];
  liveTime: number;
  duration: number;
  lyricStyle: LyricStyle;
  lyricFontSize: number;
  isFullPlayerOpen: boolean;
  isLyricView: boolean;
  trackTitle?: string;
  trackArtist?: string;
  trackCoverUrl?: string;
  trackColors?: [string, string, string?];
  onSeekLine: (sec: number) => void;
}

const SPRING_SMOOTH = { type: 'spring' as const, stiffness: 155, damping: 28, mass: 0.78 };
const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

interface CharToken {
  text: string;
  start: number;
  end: number;
  prog: number; // 0..1
  isActive: boolean;
}

/**
 * Splits any lyric line into per-character/word timed tokens (uses real YRC/KRC timestamps when available,
 * and smoothly interpolates character timings for standard LRC so ALL 12 Folia engines animate per-word!)
 */
function buildTimedTokens(line: LyricLine | undefined, nextT: number, liveTime: number): CharToken[] {
  if (!line || !line.text) return [];
  const lineDur = Math.max(1.1, Math.min(12, nextT - line.t));

  if (line.words && line.words.length > 0) {
    return line.words.map((w) => {
      const dur = Math.max(0.08, w.d || 0.32);
      const prog = clamp01((liveTime - w.t) / dur);
      return {
        text: w.text,
        start: w.t,
        end: w.t + dur,
        prog,
        isActive: prog > 0 && prog < 1,
      };
    });
  }

  // Group English words together, split CJK characters individually
  const rawParts = line.text.match(/[A-Za-z0-9']+|\s+|./gu) || [line.text];
  const visibleCount = Math.max(1, rawParts.filter((p) => p.trim().length > 0).length);
  const step = lineDur / visibleCount;
  let cursor = line.t;

  return rawParts.map((part) => {
    if (!part.trim()) {
      return { text: part, start: cursor, end: cursor, prog: liveTime >= cursor ? 1 : 0, isActive: false };
    }
    const start = cursor;
    const end = cursor + step;
    cursor = end;
    const prog = clamp01((liveTime - start) / Math.max(0.12, step));
    return {
      text: part,
      start,
      end,
      prog,
      isActive: prog > 0 && prog < 1,
    };
  });
}

function splitIntoTwoBalancedLines(text: string): [string, string] {
  const clean = text.trim();
  if (clean.length <= 4) return [clean, ''];
  const spaceIdx = clean.indexOf(' ', Math.floor(clean.length * 0.35));
  if (spaceIdx > 0 && spaceIdx < clean.length - 1) {
    return [clean.slice(0, spaceIdx), clean.slice(spaceIdx + 1)];
  }
  const mid = Math.ceil(clean.length * 0.52);
  return [clean.slice(0, mid), clean.slice(mid)];
}

function resolveMonetTone(status: 'active' | 'waiting' | 'passed', offset: number) {
  if (status === 'active') return { alpha: 1, scale: 1, blur: 0 };
  const distance = Math.max(Math.abs(offset), 1);
  const waiting = status === 'waiting';
  return {
    alpha: waiting
      ? Math.max(0.28, 0.7 - (distance - 1) * 0.16)
      : Math.max(0.2, 0.48 - (distance - 1) * 0.12),
    scale: Math.max(0.76, 0.86 * Math.pow(0.95, distance - 1)),
    blur: waiting
      ? distance === 1
        ? 0.5
        : Math.min(3.2, 1.4 + (distance - 2) * 0.7)
      : Math.min(3.2, 1.0 + (distance - 1) * 0.6),
  };
}

const HANABI_BADGE_GRADIENTS = [
  'linear-gradient(135deg, #fbbf24 0%, #f97316 100%)',
  'linear-gradient(135deg, #38bdf8 0%, #6366f1 100%)',
  'linear-gradient(135deg, #e879f9 0%, #9333ea 100%)',
  'linear-gradient(135deg, #fb7185 0%, #f59e0b 100%)',
  'linear-gradient(135deg, #34d399 0%, #0ea5e9 100%)',
  'linear-gradient(135deg, #a78bfa 0%, #ec4899 100%)',
];

const DIORAMA_TILES = [
  { x: '8%', y: '10%', size: 40, rot: 12, delay: '0s', dur: '7.5s', blur: 0 },
  { x: '34%', y: '6%', size: 34, rot: -14, delay: '-1.5s', dur: '8.8s', blur: 0.6 },
  { x: '68%', y: '8%', size: 44, rot: 18, delay: '-3s', dur: '9.2s', blur: 0.3 },
  { x: '84%', y: '24%', size: 28, rot: -8, delay: '-2s', dur: '7s', blur: 1.2 },
  { x: '12%', y: '30%', size: 26, rot: -16, delay: '-4s', dur: '8.2s', blur: 1.4 },
  { x: '76%', y: '68%', size: 38, rot: 10, delay: '-1s', dur: '8.5s', blur: 0.4 },
  { x: '18%', y: '74%', size: 32, rot: -10, delay: '-2.6s', dur: '9s', blur: 0.8 },
  { x: '48%', y: '82%', size: 24, rot: 22, delay: '-3.4s', dur: '7.4s', blur: 1.5 },
];

export const FoliaLyricStage: React.FC<FoliaLyricStageProps> = ({
  lyrics,
  liveTime,
  duration,
  lyricStyle,
  lyricFontSize,
  isFullPlayerOpen,
  isLyricView,
  trackTitle = '',
  trackArtist = '',
  trackCoverUrl,
  trackColors = ['#6366f1', '#ec4899', '#06b6d4'],
  onSeekLine,
}) => {
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const lineRefs = useRef<Array<HTMLDivElement | null>>([]);
  const userScrollingRef = useRef(false);
  const userScrollTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  let activeIdx = 0;
  for (let i = 0; i < lyrics.length; i++) {
    if (liveTime >= lyrics[i].t) activeIdx = i;
  }

  const currLine = lyrics[activeIdx] || lyrics[0];
  const prevLine = lyrics[activeIdx - 1];
  const prevPrevLine = lyrics[activeIdx - 2];
  const nextLine = lyrics[activeIdx + 1];
  const nextNextLine = lyrics[activeIdx + 2];
  const nextT = nextLine?.t ?? duration;
  const lineDur = Math.max(1.1, nextT - (currLine?.t || 0));
  const lineProg = clamp01((liveTime - (currLine?.t || 0)) / lineDur);

  const tokens = useMemo(
    () => buildTimedTokens(currLine, nextT, liveTime),
    [currLine, nextT, liveTime]
  );

  // Scroll-based styles: Monet ('floating') & Chorus Chat ('cappella')
  const isScrollStyle = lyricStyle === 'floating' || lyricStyle === 'cappella';

  useEffect(() => {
    if (!isFullPlayerOpen || !isLyricView || !isScrollStyle || userScrollingRef.current) return;
    const container = scrollContainerRef.current;
    const activeEl = lineRefs.current[activeIdx];
    if (!container || !activeEl) return;
    const ratio = lyricStyle === 'cappella' ? 0.52 : 0.36;
    const targetTop = activeEl.offsetTop - container.clientHeight * ratio + activeEl.clientHeight / 2;
    container.scrollTo({ top: Math.max(0, targetTop), behavior: 'smooth' });
  }, [activeIdx, isFullPlayerOpen, isLyricView, lyricStyle, isScrollStyle]);

  const handleManualTouch = () => {
    userScrollingRef.current = true;
    if (userScrollTimerRef.current) clearTimeout(userScrollTimerRef.current);
    userScrollTimerRef.current = setTimeout(() => {
      userScrollingRef.current = false;
    }, 3000);
  };

  /* ==========================================================================
     1. 花火 (HANABI) — Neon Concentric Rings + Filmstrip + Colorful Glowing Character Badges
     ========================================================================== */
  if (lyricStyle === 'hanabi') {
    const visibleTokens = tokens.filter((t) => t.text.trim().length > 0);
    const badgeSize = Math.max(30, Math.min(44, Math.round(lyricFontSize * 1.85)));
    return (
      <div className="relative flex-1 rounded-[26px] overflow-hidden flex flex-col items-center justify-center select-none bg-gradient-to-b from-[#240b30]/90 via-[#321242]/85 to-[#1b0824]/92 border border-white/10">
        {/* Left cinema filmstrip sprocket edge */}
        <div className="absolute left-0 inset-y-0 w-4 bg-violet-300/18 border-r border-white/15 flex flex-col justify-around py-2 pointer-events-none">
          {Array.from({ length: 16 }).map((_, i) => (
            <span key={i} className="w-2.5 h-2 rounded-[2px] bg-[#16061d] mx-auto" />
          ))}
        </div>

        {/* Rotating concentric neon rings */}
        <div className="absolute w-[310px] h-[310px] rounded-full border border-white/25 pointer-events-none animate-[spinVinyl_38s_linear_infinite]" />
        <div className="absolute w-[245px] h-[245px] rounded-full border border-dashed border-fuchsia-300/40 pointer-events-none animate-[spinVinyl_26s_linear_infinite_reverse]" />
        <div className="absolute w-[180px] h-[180px] rounded-full border border-sky-200/35 pointer-events-none" />

        {/* Horizontal glowing neon laser horizon */}
        <div
          className="absolute inset-x-0 h-[3px] bg-gradient-to-r from-fuchsia-400/20 via-white to-sky-300/20 shadow-[0_0_22px_rgba(244,114,182,0.95)] pointer-events-none"
          style={{ top: '57%' }}
        />

        {/* Twinkling stars */}
        <span className="absolute top-[18%] right-[16%] text-amber-200 text-lg animate-pulse pointer-events-none">✦</span>
        <span className="absolute bottom-[22%] left-[18%] text-fuchsia-200 text-sm animate-pulse pointer-events-none">✧</span>
        <span className="absolute top-[28%] left-[22%] text-sky-200 text-xs animate-pulse pointer-events-none">✦</span>

        {/* Previous line hint */}
        {prevLine && (
          <div
            onClick={(e) => {
              e.stopPropagation();
              onSeekLine(prevLine.t);
            }}
            className="absolute top-7 px-8 text-[12px] text-fuchsia-100/45 text-center line-clamp-1 cursor-pointer"
          >
            {prevLine.text}
          </div>
        )}

        {/* Center bouncing colorful character orbs */}
        <AnimatePresence mode="wait">
          <motion.div
            key={`hanabi_${activeIdx}`}
            initial={{ opacity: 0, scale: 0.72 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 1.16 }}
            transition={SPRING_SMOOTH}
            className="relative z-10 flex flex-wrap items-center justify-center gap-1.5 px-6 max-w-full"
          >
            {visibleTokens.slice(0, 14).map((tk, i) => {
              const sung = tk.prog > 0.05;
              const pop = tk.isActive ? 1.18 : sung ? 1.04 : 0.92;
              const lift = tk.isActive ? -8 : 0;
              return (
                <span
                  key={i}
                  style={{
                    minWidth: `${badgeSize}px`,
                    height: `${badgeSize}px`,
                    padding: tk.text.length > 1 ? '0 10px' : '0',
                    background: HANABI_BADGE_GRADIENTS[(activeIdx + i) % HANABI_BADGE_GRADIENTS.length],
                    transform: `translate3d(0, ${lift}px, 0) scale(${pop})`,
                    opacity: sung ? 1 : 0.55,
                    boxShadow: tk.isActive
                      ? '0 0 22px rgba(255,255,255,0.88), 0 0 36px rgba(244,114,182,0.75)'
                      : '0 4px 14px rgba(0,0,0,0.4)',
                  }}
                  className="rounded-full text-white font-black flex items-center justify-center transition-all duration-200 border border-white/45"
                >
                  <span style={{ fontSize: `${Math.round(badgeSize * 0.52)}px` }}>{tk.text}</span>
                </span>
              );
            })}
          </motion.div>
        </AnimatePresence>

        {/* Next line */}
        {nextLine && (
          <div
            onClick={(e) => {
              e.stopPropagation();
              onSeekLine(nextLine.t);
            }}
            className="absolute bottom-7 px-8 text-[12.5px] text-white/55 text-center line-clamp-1 cursor-pointer"
          >
            {nextLine.text}
          </div>
        )}
      </div>
    );
  }

  /* ==========================================================================
     2. 经典 (CLASSIC) — Warm Bokeh Spotlight + Active Word 1.48× Golden Bloom
     ========================================================================== */
  if (lyricStyle === 'classic') {
    return (
      <div className="relative flex-1 flex flex-col items-center justify-center px-5 overflow-hidden select-none">
        <div
          className="absolute w-72 h-72 rounded-full blur-[90px] opacity-40 pointer-events-none"
          style={{ background: 'radial-gradient(circle, rgba(251,191,36,0.55), rgba(180,83,9,0.28), transparent 72%)' }}
        />

        {prevLine && (
          <div
            onClick={(e) => {
              e.stopPropagation();
              onSeekLine(prevLine.t);
            }}
            className="mb-10 text-[13.5px] text-white/35 text-center line-clamp-1 cursor-pointer blur-[0.6px]"
          >
            {prevLine.text}
          </div>
        )}

        <AnimatePresence mode="wait">
          <motion.div
            key={`classic_${activeIdx}`}
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -12 }}
            transition={SPRING_SMOOTH}
            className="relative z-10 flex flex-wrap items-baseline justify-center gap-x-1 gap-y-2 text-center"
          >
            {tokens.map((tk, i) => {
              const focus = tk.isActive;
              const sung = tk.prog >= 1;
              return (
                <span
                  key={i}
                  style={{
                    fontSize: `${Math.round(lyricFontSize * (focus ? 1.72 : 1.18))}px`,
                    opacity: focus ? 1 : sung ? 0.85 : 0.42,
                    color: focus ? '#fff3dc' : '#ffffff',
                    textShadow: focus
                      ? '0 0 26px rgba(251,191,36,0.92), 0 0 48px rgba(245,158,11,0.55)'
                      : 'none',
                    transform: focus ? 'translate3d(0, -4px, 0)' : 'translate3d(0, 0, 0)',
                  }}
                  className="inline-block font-bold transition-all duration-200 leading-snug"
                >
                  {tk.text}
                </span>
              );
            })}
          </motion.div>
        </AnimatePresence>

        {currLine?.translation && (
          <div className="mt-4 text-[13px] text-amber-100/65 text-center">{currLine.translation}</div>
        )}

        {nextLine && (
          <div
            onClick={(e) => {
              e.stopPropagation();
              onSeekLine(nextLine.t);
            }}
            className="mt-10 text-[13.5px] text-white/40 text-center line-clamp-1 cursor-pointer"
          >
            {nextLine.text}
          </div>
        )}
      </div>
    );
  }

  /* ==========================================================================
     3. 华彩 (CADENZA) — Scattered Constellation Floating Characters
     ========================================================================== */
  if (lyricStyle === 'cadenza') {
    const chars = tokens.filter((t) => t.text.trim().length > 0);
    return (
      <div className="relative flex-1 flex flex-col items-center justify-center px-4 overflow-hidden select-none">
        <AnimatePresence mode="wait">
          <motion.div
            key={`cadenza_${activeIdx}`}
            initial={{ opacity: 0, scale: 0.94 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 1.06 }}
            transition={SPRING_SMOOTH}
            className="relative z-10 w-full flex flex-wrap items-center justify-center gap-x-3 gap-y-5 px-2 py-8"
          >
            {chars.map((tk, i) => {
              // Deterministic organic constellation wave offsets
              const seed = (activeIdx * 17 + i * 31) % 100;
              const yOff = Math.sin(i * 1.35 + activeIdx) * 20;
              const scaleBase = 0.82 + ((seed % 7) * 0.085);
              const isFocus = tk.isActive;
              const sung = tk.prog > 0.08;
              return (
                <span
                  key={i}
                  style={{
                    fontSize: `${Math.round(lyricFontSize * 1.45 * scaleBase)}px`,
                    transform: `translate3d(0, ${(yOff + (isFocus ? -9 : 0)).toFixed(1)}px, 0) scale(${
                      isFocus ? 1.24 : 1
                    })`,
                    opacity: isFocus ? 1 : sung ? 0.88 : 0.44,
                    textShadow: isFocus
                      ? '0 0 24px rgba(255,255,255,0.92), 0 0 42px rgba(253,186,116,0.55)'
                      : '0 2px 10px rgba(0,0,0,0.35)',
                  }}
                  className="inline-block font-semibold text-white transition-all duration-300"
                >
                  {tk.text}
                </span>
              );
            })}
          </motion.div>
        </AnimatePresence>

        {nextLine && (
          <div
            onClick={(e) => {
              e.stopPropagation();
              onSeekLine(nextLine.t);
            }}
            className="absolute bottom-6 text-[12.5px] text-white/40 tracking-widest line-clamp-1 cursor-pointer"
          >
            {nextLine.text}
          </div>
        )}
      </div>
    );
  }

  /* ==========================================================================
     4. 烟霭 (NEBBIA) — Oversized Editorial Kinetic Typography Poster
     ========================================================================== */
  if (lyricStyle === 'nebbia') {
    const bigPx = Math.round(lyricFontSize * 2.05);
    return (
      <div className="relative flex-1 flex flex-col justify-center gap-2.5 px-2 overflow-hidden select-none">
        {prevPrevLine && (
          <div
            onClick={(e) => {
              e.stopPropagation();
              onSeekLine(prevPrevLine.t);
            }}
            style={{ fontSize: `${Math.round(bigPx * 0.72)}px` }}
            className="font-black text-white/15 leading-[1.06] truncate text-left cursor-pointer"
          >
            {prevPrevLine.text}
          </div>
        )}
        {prevLine && (
          <div
            onClick={(e) => {
              e.stopPropagation();
              onSeekLine(prevLine.t);
            }}
            style={{ fontSize: `${Math.round(bigPx * 0.86)}px` }}
            className="font-black text-white/35 leading-[1.08] truncate text-right cursor-pointer"
          >
            {prevLine.text}
          </div>
        )}

        <AnimatePresence mode="wait">
          <motion.div
            key={`nebbia_${activeIdx}`}
            initial={{ opacity: 0, y: 20, filter: 'blur(8px)' }}
            animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
            exit={{ opacity: 0, y: -16, filter: 'blur(8px)' }}
            transition={SPRING_SMOOTH}
            style={{ fontSize: `${bigPx}px` }}
            className={`font-black text-white leading-[1.1] tracking-tight drop-shadow-[0_6px_28px_rgba(0,0,0,0.45)] ${
              activeIdx % 2 === 0 ? 'text-left' : 'text-right'
            }`}
          >
            {currLine?.text}
          </motion.div>
        </AnimatePresence>

        {nextLine && (
          <div
            onClick={(e) => {
              e.stopPropagation();
              onSeekLine(nextLine.t);
            }}
            style={{ fontSize: `${Math.round(bigPx * 0.84)}px` }}
            className={`font-black text-white/48 leading-[1.08] truncate cursor-pointer ${
              activeIdx % 2 === 0 ? 'text-right' : 'text-left'
            }`}
          >
            {nextLine.text}
          </div>
        )}
        {nextNextLine && (
          <div
            onClick={(e) => {
              e.stopPropagation();
              onSeekLine(nextNextLine.t);
            }}
            style={{ fontSize: `${Math.round(bigPx * 0.68)}px` }}
            className="font-black text-white/18 leading-[1.06] truncate text-left cursor-pointer"
          >
            {nextNextLine.text}
          </div>
        )}
      </div>
    );
  }

  /* ==========================================================================
     5. 绘光 (PRISM / LUMIÈRE) — Luminous Center Poster + Anamorphic Flare + Floating Ghost Chars
     ========================================================================== */
  if (lyricStyle === 'prism') {
    const [topPart, botPart] = splitIntoTwoBalancedLines(currLine?.text || '');
    const ghostPool = `${prevLine?.text || ''}${nextLine?.text || ''}`.replace(/\s+/g, '').slice(0, 10).split('');
    return (
      <div className="relative flex-1 flex flex-col items-center justify-center px-4 overflow-hidden select-none">
        {/* Drifting blurred background ghost characters */}
        {ghostPool.map((ch, idx) => {
          const positions = [
            'top-[10%] left-[12%]',
            'top-[14%] right-[16%]',
            'top-[26%] left-[72%]',
            'top-[24%] left-[18%]',
            'bottom-[26%] left-[14%]',
            'bottom-[20%] right-[14%]',
            'bottom-[10%] left-[34%]',
            'bottom-[12%] right-[32%]',
            'top-[48%] left-[6%]',
            'top-[44%] right-[8%]',
          ];
          return (
            <span
              key={`${activeIdx}_g_${idx}`}
              className={`absolute ${positions[idx % positions.length]} text-[26px] font-black text-white/16 blur-[1.8px] pointer-events-none select-none`}
            >
              {ch}
            </span>
          );
        })}

        {/* Horizontal Anamorphic Volumetric Light Flare */}
        <div className="absolute inset-x-0 top-1/2 -translate-y-1/2 h-16 bg-gradient-to-r from-transparent via-amber-100/20 to-transparent blur-2xl pointer-events-none" />
        <div className="absolute inset-x-4 top-1/2 -translate-y-1/2 h-[2px] bg-gradient-to-r from-transparent via-amber-50/75 to-transparent blur-[1px] pointer-events-none" />

        <AnimatePresence mode="wait">
          <motion.div
            key={`prism_${activeIdx}`}
            initial={{ opacity: 0, scale: 0.86, filter: 'blur(12px)' }}
            animate={{ opacity: 1, scale: 1, filter: 'blur(0px)' }}
            exit={{ opacity: 0, scale: 1.12, filter: 'blur(12px)' }}
            transition={SPRING_SMOOTH}
            className="relative z-10 text-center space-y-1"
          >
            <div
              style={{
                fontSize: `${Math.round(lyricFontSize * 1.75)}px`,
                textShadow: '0 0 28px rgba(255,244,214,0.92), 0 0 60px rgba(251,191,36,0.55)',
              }}
              className="font-black text-amber-50 leading-tight tracking-wide"
            >
              {topPart}
            </div>
            {botPart && (
              <div
                style={{
                  fontSize: `${Math.round(lyricFontSize * 2.15)}px`,
                  textShadow: '0 0 34px rgba(255,255,255,0.98), 0 0 70px rgba(253,224,71,0.5)',
                }}
                className="font-black text-white leading-tight tracking-wider"
              >
                {botPart}
              </div>
            )}
          </motion.div>
        </AnimatePresence>
      </div>
    );
  }

  /* ==========================================================================
     6. 景箱 (MINDSCAPE / DIORAMA) — 3D Floating Translucent Glass Tiles + Crisp Center Lyric
     ========================================================================== */
  if (lyricStyle === 'mindscape') {
    return (
      <div className="relative flex-1 flex flex-col items-center justify-center px-5 overflow-hidden select-none">
        {DIORAMA_TILES.map((tile, idx) => (
          <div
            key={idx}
            style={{
              left: tile.x,
              top: tile.y,
              width: `${tile.size}px`,
              height: `${tile.size}px`,
              transform: `rotate(${tile.rot}deg)`,
              filter: tile.blur ? `blur(${tile.blur}px)` : undefined,
              animation: `floatOrb1 ${tile.dur} ease-in-out ${tile.delay} infinite alternate`,
            }}
            className="absolute rounded-[8px] border border-white/28 bg-gradient-to-br from-white/18 via-white/6 to-transparent shadow-[inset_0_1px_2px_rgba(255,255,255,0.45),0_8px_20px_rgba(0,0,0,0.3)] pointer-events-none"
          />
        ))}

        <AnimatePresence mode="wait">
          <motion.div
            key={`diorama_${activeIdx}`}
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -10 }}
            transition={SPRING_SMOOTH}
            className="relative z-10 text-center space-y-2.5 px-4 py-3 rounded-2xl bg-black/15 backdrop-blur-[2px] border border-white/10"
          >
            <div
              style={{ fontSize: `${Math.round(lyricFontSize * 1.18)}px` }}
              className="font-semibold text-white tracking-wider leading-relaxed"
            >
              {tokens.map((tk, i) => (
                <span
                  key={i}
                  style={{
                    opacity: tk.prog > 0.05 ? 1 : 0.42,
                    textShadow: tk.isActive ? '0 0 18px rgba(255,255,255,0.95)' : 'none',
                  }}
                  className="transition-opacity duration-150"
                >
                  {tk.text}
                </span>
              ))}
            </div>
            {currLine?.translation && (
              <div className="text-[12px] text-white/60">{currLine.translation}</div>
            )}
          </motion.div>
        </AnimatePresence>
      </div>
    );
  }

  /* ==========================================================================
     7. 组曲 (FUME / SUITE) — Bright Frosted Paper + Cyan Watercolor Ink-Bloom + Stepped Lines
     ========================================================================== */
  if (lyricStyle === 'fume') {
    const [topPart, botPart] = splitIntoTwoBalancedLines(currLine?.text || '');
    return (
      <div className="relative flex-1 rounded-[26px] overflow-hidden flex flex-col items-center justify-center px-6 select-none bg-gradient-to-br from-[#e2e8f0]/95 via-[#f1f5f9]/95 to-[#cbd5e1]/95 text-slate-900 shadow-inner">
        {/* Soft horizontal acoustic baseline */}
        <div
          className="absolute inset-x-0 h-[1.5px] bg-gradient-to-r from-transparent via-sky-500/55 to-transparent pointer-events-none"
          style={{ top: '56%' }}
        />
        {/* Dynamic cyan watercolor bloom tracking line progress */}
        <div
          className="absolute w-36 h-36 rounded-full bg-sky-500/38 blur-2xl pointer-events-none transition-transform duration-300"
          style={{ transform: `translate3d(${((lineProg - 0.5) * 110).toFixed(0)}px, 12px, 0)` }}
        />

        <AnimatePresence mode="wait">
          <motion.div
            key={`suite_${activeIdx}`}
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -14 }}
            transition={SPRING_SMOOTH}
            className="relative z-10 w-full max-w-[320px] space-y-2"
          >
            <div
              style={{ fontSize: `${Math.round(lyricFontSize * 1.48)}px` }}
              className="font-bold text-slate-800 text-left tracking-wide"
            >
              {topPart}
            </div>
            {botPart && (
              <div
                style={{ fontSize: `${Math.round(lyricFontSize * 1.65)}px` }}
                className="font-black text-slate-900 text-right tracking-wide"
              >
                <span className="text-sky-600 drop-shadow-[0_0_16px_rgba(14,165,233,0.7)]">{botPart}</span>
              </div>
            )}
            {currLine?.translation && (
              <div className="text-[12px] text-slate-500 text-center pt-2">{currLine.translation}</div>
            )}
          </motion.div>
        </AnimatePresence>

        {nextLine && (
          <div
            onClick={(e) => {
              e.stopPropagation();
              onSeekLine(nextLine.t);
            }}
            className="absolute bottom-6 text-[12px] text-slate-500/80 line-clamp-1 cursor-pointer"
          >
            {nextLine.text}
          </div>
        )}
      </div>
    );
  }

  /* ==========================================================================
     8. 群唱 (CAPPELLA / CHORUS) — Live IM Chat-Bubble Conversation Stage
     ========================================================================== */
  if (lyricStyle === 'cappella') {
    return (
      <div
        ref={scrollContainerRef}
        onTouchStart={handleManualTouch}
        onWheel={handleManualTouch}
        className="folia-lyric-mask relative flex-1 overflow-y-auto no-scrollbar smooth-scroll space-y-3 py-24 px-2"
      >
        {lyrics.map((line, i) => {
          const isAct = i === activeIdx;
          const isRight = i % 2 === 1;
          const isPast = i < activeIdx;
          return (
            <div
              key={`${line.t}_${i}`}
              ref={(el) => {
                lineRefs.current[i] = el;
              }}
              onClick={(e) => {
                e.stopPropagation();
                onSeekLine(line.t);
              }}
              className={`flex items-end gap-2 cursor-pointer transition-all duration-300 ${
                isRight ? 'justify-end' : 'justify-start'
              }`}
              style={{
                opacity: isAct ? 1 : isPast ? 0.68 : 0.34,
                transform: isAct ? 'scale(1.02)' : 'scale(0.96)',
              }}
            >
              {!isRight && (
                <div className="w-7 h-7 rounded-lg overflow-hidden border border-white/30 shrink-0 shadow">
                  <ArtCover colors={trackColors} coverUrl={trackCoverUrl} seed={i + 1} />
                </div>
              )}

              <div
                style={{ fontSize: `${Math.max(13, Math.round(lyricFontSize * 0.82))}px` }}
                className={`max-w-[78%] px-3.5 py-2 leading-snug shadow-md transition-all ${
                  isRight
                    ? isAct
                      ? 'rounded-[18px] rounded-br-[4px] bg-amber-100/95 text-stone-900 font-bold shadow-[0_6px_22px_rgba(251,191,36,0.35)]'
                      : 'rounded-[18px] rounded-br-[4px] bg-amber-100/65 text-stone-900 font-medium'
                    : isAct
                    ? 'rounded-[18px] rounded-bl-[4px] bg-white/92 text-slate-900 font-bold shadow-[0_6px_22px_rgba(255,255,255,0.3)]'
                    : 'rounded-[18px] rounded-bl-[4px] bg-white/55 text-slate-900 font-medium'
                }`}
              >
                {line.text}
              </div>

              {isRight && (
                <div className="w-7 h-7 rounded-lg overflow-hidden border border-white/30 shrink-0 shadow">
                  <ArtCover colors={trackColors} coverUrl={trackCoverUrl} seed={i + 2} />
                </div>
              )}
            </div>
          );
        })}
      </div>
    );
  }

  /* ==========================================================================
     9. 时计 (CHRONO / PENDOLO) — Vintage Astronomical Astrolabe Clockwork Dial
     ========================================================================== */
  if (lyricStyle === 'chrono') {
    const [topPart, botPart] = splitIntoTwoBalancedLines(currLine?.text || '');
    return (
      <div className="relative flex-1 rounded-[26px] overflow-hidden flex flex-col items-center justify-center px-6 select-none bg-gradient-to-br from-[#d7ccb7]/92 via-[#c7b698]/90 to-[#ae9977]/92 text-stone-900">
        {/* Rotating SVG Astrolabe Dial */}
        <svg
          className="absolute -left-24 top-1/2 -translate-y-1/2 w-[340px] h-[340px] text-stone-800/30 pointer-events-none animate-[spinVinyl_60s_linear_infinite]"
          viewBox="0 0 200 200"
          fill="none"
          stroke="currentColor"
        >
          <circle cx="100" cy="100" r="92" strokeWidth="0.7" />
          <circle cx="100" cy="100" r="76" strokeWidth="0.6" strokeDasharray="3 4" />
          <circle cx="100" cy="100" r="56" strokeWidth="0.6" />
          <circle cx="100" cy="100" r="32" strokeWidth="0.5" strokeDasharray="2 3" />
          <line x1="100" y1="4" x2="100" y2="196" strokeWidth="0.5" />
          <line x1="4" y1="100" x2="196" y2="100" strokeWidth="0.5" />
          <line x1="32" y1="32" x2="168" y2="168" strokeWidth="0.4" />
          <line x1="168" y1="32" x2="32" y2="168" strokeWidth="0.4" />
        </svg>

        <div className="relative z-10 w-full text-right pr-2 space-y-2">
          <div className="text-[11px] font-mono tracking-widest text-stone-700/75">
            {formatTime(currLine?.t || 0)} · PENDOLO
          </div>
          <AnimatePresence mode="wait">
            <motion.div
              key={`chrono_${activeIdx}`}
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -12 }}
              transition={SPRING_SMOOTH}
              className="space-y-1"
            >
              <div
                style={{ fontSize: `${Math.round(lyricFontSize * 1.4)}px` }}
                className="font-serif font-semibold text-stone-900 leading-snug"
              >
                {topPart}
              </div>
              {botPart && (
                <div
                  style={{ fontSize: `${Math.round(lyricFontSize * 1.4)}px` }}
                  className="font-serif font-semibold text-stone-800 leading-snug"
                >
                  {botPart}
                </div>
              )}
            </motion.div>
          </AnimatePresence>
        </div>
      </div>
    );
  }

  /* ==========================================================================
     10. 十四行 (SONNET) — Cinema Credits & Serif Poetry Stage
     ========================================================================== */
  if (lyricStyle === 'sonnet') {
    return (
      <div className="relative flex-1 flex flex-col items-center justify-center px-6 text-center overflow-hidden select-none">
        <div className="mb-6 space-y-1 opacity-70">
          <div className="text-[10px] tracking-[0.3em] uppercase text-amber-200/80">SONNET STAGE</div>
          <div className="text-[12.5px] font-serif italic text-amber-100/90">
            {trackTitle} — {trackArtist}
          </div>
          <div className="w-12 h-[1px] bg-amber-200/40 mx-auto mt-2" />
        </div>

        <AnimatePresence mode="wait">
          <motion.div
            key={`sonnet_${activeIdx}`}
            initial={{ opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -14 }}
            transition={SPRING_SMOOTH}
            className="space-y-3"
          >
            <div
              style={{ fontSize: `${Math.round(lyricFontSize * 1.42)}px` }}
              className="font-serif italic text-amber-50 leading-relaxed tracking-wide drop-shadow-[0_4px_20px_rgba(0,0,0,0.5)]"
            >
              {currLine?.text}
            </div>
            {currLine?.translation && (
              <div className="text-[13px] font-serif text-amber-100/65">{currLine.translation}</div>
            )}
          </motion.div>
        </AnimatePresence>
      </div>
    );
  }

  /* ==========================================================================
     11. 印记 (MACHI / STAMP) — Editorial Magazine Pop Kinetic Stamp
     ========================================================================== */
  if (lyricStyle === 'machi') {
    const [topPart, botPart] = splitIntoTwoBalancedLines(currLine?.text || '');
    return (
      <div className="relative flex-1 rounded-[26px] overflow-hidden flex flex-col items-end justify-center px-6 select-none bg-gradient-to-br from-[#cbb5b9]/94 via-[#bda4a9]/92 to-[#a68d93]/94 text-stone-950">
        {/* Subtle editorial grid */}
        <div
          className="absolute inset-0 opacity-20 pointer-events-none"
          style={{
            backgroundImage:
              'linear-gradient(to right, rgba(0,0,0,0.18) 1px, transparent 1px), linear-gradient(to bottom, rgba(0,0,0,0.18) 1px, transparent 1px)',
            backgroundSize: '32px 32px',
          }}
        />
        {/* Giant tilted background echo word */}
        <div className="absolute -top-2 -left-3 text-[74px] font-black text-stone-950/10 -rotate-12 pointer-events-none select-none leading-none">
          {(currLine?.text || '').slice(0, 2)}
        </div>
        <div className="absolute bottom-2 left-3 text-[52px] font-black text-stone-950/10 rotate-6 pointer-events-none select-none leading-none">
          {(nextLine?.text || '').slice(0, 2)}
        </div>

        <AnimatePresence mode="wait">
          <motion.div
            key={`stamp_${activeIdx}`}
            initial={{ opacity: 0, x: 24, scale: 0.92 }}
            animate={{ opacity: 1, x: 0, scale: 1 }}
            exit={{ opacity: 0, x: -24, scale: 0.94 }}
            transition={SPRING_SMOOTH}
            className="relative z-10 text-right space-y-1"
          >
            <div
              style={{ fontSize: `${Math.round(lyricFontSize * 1.55)}px` }}
              className="font-black text-stone-900 leading-none tracking-tight"
            >
              {topPart}
            </div>
            {botPart && (
              <div
                style={{ fontSize: `${Math.round(lyricFontSize * 2.1)}px` }}
                className="font-black text-stone-950 leading-none tracking-tighter"
              >
                {botPart}
              </div>
            )}
          </motion.div>
        </AnimatePresence>
      </div>
    );
  }

  /* ==========================================================================
     12. 莫奈 (FLOATING / MONET) — Impressionist Depth-of-Field Word-Sweep Stage
     ========================================================================== */
  const activePx = Math.round(lyricFontSize * 1.42);
  return (
    <div className="relative flex-1 flex flex-col overflow-hidden">
      {/* Top-left Monet Editorial Watermark */}
      {trackTitle && (
        <div className="px-2 pb-1 shrink-0 pointer-events-none">
          <div className="text-[14px] font-bold text-white/90 truncate">{trackTitle}</div>
          <div className="text-[9px] tracking-[0.26em] uppercase text-white/45 font-semibold">MONET</div>
        </div>
      )}

      <div
        ref={scrollContainerRef}
        onTouchStart={handleManualTouch}
        onWheel={handleManualTouch}
        className="folia-lyric-mask relative flex-1 overflow-y-auto no-scrollbar smooth-scroll space-y-6 py-24 px-2"
      >
        {lyrics.map((line, i) => {
          const isAct = i === activeIdx;
          const status: 'active' | 'waiting' | 'passed' =
            isAct ? 'active' : i > activeIdx ? 'waiting' : 'passed';
          const tone = resolveMonetTone(status, i - activeIdx);
          const lNextT = lyrics[i + 1]?.t ?? duration;
          const lDur = Math.max(1.2, Math.min(10, lNextT - line.t));
          const sweepPct = isAct ? clamp01((liveTime - line.t) / lDur) * 100 : 0;

          return (
            <motion.div
              key={`${line.t}_${i}`}
              ref={(el) => {
                lineRefs.current[i] = el;
              }}
              onClick={(e) => {
                e.stopPropagation();
                onSeekLine(line.t);
              }}
              animate={{ opacity: tone.alpha, scale: tone.scale }}
              transition={SPRING_SMOOTH}
              style={{
                transformOrigin: 'left center',
                filter: tone.blur > 0.05 ? `blur(${tone.blur.toFixed(2)}px)` : 'none',
                fontSize: `${isAct ? activePx : Math.round(lyricFontSize * 1.12)}px`,
              }}
              className={`cursor-pointer select-none leading-snug text-left ${
                isAct ? 'font-extrabold' : 'font-semibold text-white/80'
              }`}
            >
              {isAct ? (
                <span
                  className="folia-word"
                  style={{
                    backgroundImage: `linear-gradient(90deg, #ffffff ${sweepPct.toFixed(
                      1
                    )}%, rgba(255,255,255,0.34) ${Math.min(100, sweepPct + 16).toFixed(1)}%)`,
                    filter: 'drop-shadow(0 0 18px rgba(255,255,255,0.42))',
                  }}
                >
                  {line.text}
                </span>
              ) : (
                <span>{line.text}</span>
              )}
              {line.translation && (
                <div className={`mt-1 text-[13px] font-normal ${isAct ? 'text-white/75' : 'text-white/45'}`}>
                  {line.translation}
                </div>
              )}
            </motion.div>
          );
        })}
      </div>
    </div>
  );
};
