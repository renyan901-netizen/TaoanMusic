import React, { useEffect, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { useShallow } from 'zustand/react/shallow';
import { usePlayerStore } from '../../store/usePlayerStore';
import { useThemeStore } from '../../store/useThemeStore';
import { useSourceStore } from '../../store/useSourceStore';
import { useLibraryStore } from '../../store/useLibraryStore';
import { useListenTogetherStore } from '../../store/useListenTogetherStore';
import { audioEngine } from '../../core/audioEngine';
import { useRotatedScroll } from '../../core/useRotatedScroll';
import { DEFAULT_TRACKS, formatTime, WALLPAPER_PRESETS } from '../../core/presets';
import { ArtCover } from '../glass/ArtCover';
import { SpectrumBars } from './SpectrumBars';
import { FoliaNativeStage, resolveNativeFoliaMode } from '../../folia/FoliaNativeStage';
import { FOLIA_STYLE_LIST, FoliaEffectPickerModal, MiniPreviewCard } from './FoliaEffectPickerModal';
import { LyricMatchModal } from './LyricMatchModal';
import { ColoredVinylStage } from './ColoredVinylStage';
import {
  cleanTitleForLyricSearch,
  getCustomLyricBinding,
  saveCustomLyricBinding,
  saveCustomLyricOffset,
} from '../../core/customLyrics';
import { aggregateSearch, loadLyricsForTrack } from '../../core/providers';
import type { LyricLine } from '../../types/music';

export const FullPlayerStage: React.FC<{ visualOpen?: boolean }> = ({ visualOpen }) => {
  const {
    queue,
    currentIndex,
    isPlaying,
    isResolving,
    currentTime,
    duration,
    playMode,
    isFullPlayerOpen,
    isLyricView,
    vinylStageOpen,
    lyricStyle,
    lyricFontSize,
    stageZen,
    stageLandscape,
    setFullPlayerOpen,
    setLyricView,
    setVinylStageOpen,
    setLyricStyle,
    adjustLyricFontSize,
    setStageZen,
    setStageLandscape,
    cyclePlayMode,
    openSheet,
    showToast,
  } = usePlayerStore(
    useShallow((s) => ({
      queue: s.queue,
      currentIndex: s.currentIndex,
      isPlaying: s.isPlaying,
      isResolving: s.isResolving,
      currentTime: s.currentTime,
      duration: s.duration,
      playMode: s.playMode,
      isFullPlayerOpen: s.isFullPlayerOpen,
      isLyricView: s.isLyricView,
      vinylStageOpen: s.vinylStageOpen,
      lyricStyle: s.lyricStyle,
      lyricFontSize: s.lyricFontSize,
      stageZen: s.stageZen,
      stageLandscape: s.stageLandscape,
      setFullPlayerOpen: s.setFullPlayerOpen,
      setLyricView: s.setLyricView,
      setVinylStageOpen: s.setVinylStageOpen,
      setLyricStyle: s.setLyricStyle,
      adjustLyricFontSize: s.adjustLyricFontSize,
      setStageZen: s.setStageZen,
      setStageLandscape: s.setStageLandscape,
      cyclePlayMode: s.cyclePlayMode,
      openSheet: s.openSheet,
      showToast: s.showToast,
    }))
  );

  const {
    vinylMode,
    stageSubtitleEnabled,
    toggleStageSubtitle,
    globalWpId,
    globalWpCustomUrl,
    stageWpMode,
    stageWpPresetId,
    stageWpCustomUrl,
  } = useThemeStore(
    useShallow((s) => ({
      vinylMode: s.vinylMode,
      stageSubtitleEnabled: s.stageSubtitleEnabled,
      toggleStageSubtitle: s.toggleStageSubtitle,
      globalWpId: s.globalWpId,
      globalWpCustomUrl: s.globalWpCustomUrl,
      stageWpMode: s.stageWpMode,
      stageWpPresetId: s.stageWpPresetId,
      stageWpCustomUrl: s.stageWpCustomUrl,
    }))
  );

  const { preferredQuality, getActiveChannelInfo } = useSourceStore();
  const channelInfo = getActiveChannelInfo();
  const {
    connected: ltConnected,
    roomCode: ltRoomCode,
    members: ltMembers,
  } = useListenTogetherStore(
    useShallow((s) => ({
      connected: s.connected,
      roomCode: s.roomCode,
      members: s.members,
    }))
  );
  const { isLiked, toggleLike, commentsByTrack } = useLibraryStore(
    useShallow((s) => ({
      isLiked: s.isLiked,
      toggleLike: s.toggleLike,
      commentsByTrack: s.commentsByTrack,
    }))
  );

  // 60fps precise time for silky Folia karaoke word-by-word progression
  const [smoothTime, setSmoothTime] = useState(currentTime);
  const [effectPickerOpen, setEffectPickerOpen] = useState(false);
  const [lyricMatchOpen, setLyricMatchOpen] = useState(false);
  const [lyricMatchInitialTab, setLyricMatchInitialTab] = useState<'match' | 'align' | undefined>(undefined);
  const [autoMatchPrompt, setAutoMatchPrompt] = useState<{ trackId: string; label: string } | null>(null);
  const [offsetPopoverOpen, setOffsetPopoverOpen] = useState(false);
  const [qualityPopoverOpen, setQualityPopoverOpen] = useState(false);
  const [hostSize, setHostSize] = useState(() => ({
    w: typeof window !== 'undefined' ? window.innerWidth : 390,
    h: typeof window !== 'undefined' ? window.innerHeight : 844,
  }));
  const [morphPhase, setMorphPhase] = useState<'idle' | 'pre-rotate' | 'rotating'>('idle');
  const morphFromDegRef = useRef(0);
  const morphOpIdRef = useRef(0);
  const morphRafsRef = useRef<number[]>([]);
  const stageSectionRef = useRef<HTMLElement | null>(null);
  const morphTimersRef = useRef<Array<ReturnType<typeof setTimeout>>>([]);
  const [landscapeManualScrolling, setLandscapeManualScrolling] = useState(false);
  const landscapeLyricListRef = useRef<HTMLDivElement | null>(null);
  const landscapeLineRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const landscapeScrollTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const stagePointerDownRef = useRef<{ x: number; y: number } | null>(null);

  const isLandscapeViewport = hostSize.w > hostSize.h && hostSize.w >= 520;
  // Pure GPU CSS 90deg landscape when toggled on a portrait screen (ZERO Android Activity rotation = ZERO black flash!)
  const isCssRotatedLandscape = stageLandscape && !isLandscapeViewport;
  const isLandscapeActive = stageLandscape || isLandscapeViewport;
  // True logical landscape stage dimensions (NEVER use CSS vh/vw inside a 90deg rotated portrait viewport!)
  const stageW = isCssRotatedLandscape ? hostSize.h : hostSize.w;
  const stageH = isCssRotatedLandscape ? hostSize.w : hostSize.h;
  const isDesktopWide = isLandscapeActive && stageW >= 900 && stageH >= 560;
  const landscapeCoverPx = isDesktopWide
    ? Math.max(236, Math.min(340, Math.floor(stageH - 250), Math.floor(stageW * 0.25)))
    : Math.max(116, Math.min(268, Math.floor(stageH - 182), Math.floor(stageW * 0.25)));
  const landscapeLeftColW = isDesktopWide
    ? Math.max(300, Math.min(388, Math.floor(stageW * 0.32)))
    : Math.max(228, Math.min(308, Math.floor(stageW * 0.36)));
  const landscapeLyricPadY = Math.max(96, Math.round(stageH * 0.36));
  const landscapeActiveFontPx = isDesktopWide
    ? Math.max(28, Math.min(38, Math.round(stageW * 0.028)))
    : Math.max(22, Math.min(32, Math.round(stageW * 0.031)));
  const landscapeIdleFontPx = isDesktopWide
    ? Math.max(20, Math.min(27, Math.round(stageW * 0.02)))
    : Math.max(18, Math.min(25, Math.round(stageW * 0.025)));

  const clearMorphTimers = () => {
    morphOpIdRef.current += 1;
    for (const id of morphTimersRef.current) clearTimeout(id);
    morphTimersRef.current = [];
    for (const raf of morphRafsRef.current) cancelAnimationFrame(raf);
    morphRafsRef.current = [];
  };

  const applyImmersiveSystemBars = (hideBars: boolean) => {
    try {
      const bridge = (window as unknown as { __tvNativeBridge?: { setLandscape?: (v: boolean) => void } })
        .__tvNativeBridge;
      bridge?.setLandscape?.(hideBars);
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    const updateSize = () => {
      const el = stageSectionRef.current;
      const w = el?.clientWidth || window.innerWidth;
      const h = el?.clientHeight || window.innerHeight;
      setHostSize((prev) => (prev.w === w && prev.h === h ? prev : { w, h }));
    };
    updateSize();
    window.addEventListener('resize', updateSize);
    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined' && stageSectionRef.current) {
      ro = new ResizeObserver(updateSize);
      ro.observe(stageSectionRef.current);
    }
    return () => {
      window.removeEventListener('resize', updateSize);
      ro?.disconnect();
    };
  }, [isFullPlayerOpen]);

  useEffect(() => {
    const onVis = () => {
      if (document.hidden) {
        // Cancel any in-flight orientation animation immediately when backgrounding so stale RAFs never resurrect!
        clearMorphTimers();
        setMorphPhase('idle');
      }
    };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      document.removeEventListener('visibilitychange', onVis);
      clearMorphTimers();
    };
  }, []);

  useEffect(() => {
    if (!isFullPlayerOpen) {
      clearMorphTimers();
      setMorphPhase('idle');
      applyImmersiveSystemBars(false);
    }
  }, [isFullPlayerOpen]);

  const toggleStageLandscape = () => {
    const next = !stageLandscape;
    const prevDeg = isCssRotatedLandscape ? 90 : 0;
    clearMorphTimers();
    const opId = morphOpIdRef.current;
    morphFromDegRef.current = prevDeg;

    // Single unbroken GPU rotation (0deg <-> 90deg), 100% VISIBLE (ZERO opacity dimming flash, ZERO 45deg layout jump!):
    // 1. Commit target layout immediately while visually starting at prevDeg with gentle 0.92 depth scale
    setStageLandscape(next);
    setMorphPhase('pre-rotate');

    // 2. On next frame (with cancellable RAF handle + opId guard), smoothly rotate directly to final angle & scale 1
    const r1 = requestAnimationFrame(() => {
      if (morphOpIdRef.current !== opId) return;
      const r2 = requestAnimationFrame(() => {
        if (morphOpIdRef.current !== opId) return;
        setMorphPhase('rotating');
      });
      morphRafsRef.current.push(r2);
    });
    morphRafsRef.current.push(r1);

    // 3. Safety settle timer & deferred system bars update AFTER rotation completes
    const tDone = setTimeout(() => {
      if (morphOpIdRef.current !== opId) return;
      setMorphPhase('idle');
      applyImmersiveSystemBars(next);
    }, 430);
    morphTimersRef.current.push(tDone);
    showToast(next ? '已切换横屏双栏舞台' : '已恢复竖屏模式');
  };
  const [lyricOffsetSec, setLyricOffsetSec] = useState(0);
  const autoHideTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const autoMatchDismissRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const scheduleAutoHide = () => {
    if (autoHideTimerRef.current) clearTimeout(autoHideTimerRef.current);
    if (!isFullPlayerOpen || !isLyricView || effectPickerOpen || offsetPopoverOpen || lyricMatchOpen) return;
    autoHideTimerRef.current = setTimeout(() => {
      setStageZen(true);
    }, 4500);
  };

  // Load persisted per-track lyric offset & auto-match lyrics for BL tracks (with non-intrusive rhythm confirm pill)
  const activeTrackObj = queue[currentIndex] || queue[0];
  const activeTrackId = activeTrackObj?.id || '';
  const activeTrackPlatform = activeTrackObj?.platform;
  const activeTrackTitle = activeTrackObj?.title || '';
  const activeTrackArtist = activeTrackObj?.artist || '';
  const activeTrackDuration = activeTrackObj?.duration || 0;
  useEffect(() => {
    let cancelled = false;
    setLyricOffsetSec(0);
    setAutoMatchPrompt(null);
    if (autoMatchDismissRef.current) {
      clearTimeout(autoMatchDismissRef.current);
      autoMatchDismissRef.current = null;
    }
    if (!activeTrackId) return;

    void (async () => {
      const existing = await getCustomLyricBinding(activeTrackId);
      if (cancelled) return;
      if (existing && typeof existing.offsetSec === 'number') {
        setLyricOffsetSec(existing.offsetSec);
      }
      if (existing?.lyrics && existing.lyrics.length > 0) {
        usePlayerStore.getState().updateTrackMetaById(activeTrackId, { lyrics: existing.lyrics });
        // Already confirmed by user -> never re-prompt
        if (existing.confirmed) return;
        if (activeTrackPlatform === 'BL') {
          setAutoMatchPrompt({ trackId: activeTrackId, label: existing.matchedLabel || activeTrackTitle });
          autoMatchDismissRef.current = setTimeout(() => setAutoMatchPrompt(null), 60000);
        }
        return;
      }

      // Auto-match online lyrics for Bilibili tracks (single or multi-P) that have no lyrics yet
      if (activeTrackPlatform !== 'BL') return;
      const cleaned = cleanTitleForLyricSearch(activeTrackTitle, activeTrackArtist);
      if (!cleaned || cleaned.length < 2) return;
      try {
        const results = await aggregateSearch(cleaned, 'ALL', 1);
        if (cancelled) return;
        const donors = results.filter(
          (item) => item.platform !== 'BL' && item.platform !== '本地' && item.platform !== 'Navidrome'
        );
        if (!donors.length) return;
        const normClean = cleaned.toLowerCase();
        donors.sort((a, b) => {
          const score = (x: typeof a) => {
            let s = 0;
            const t = (x.title || '').toLowerCase();
            if (t === normClean || normClean.includes(t) || t.includes(normClean)) s += 40;
            if (activeTrackDuration > 20 && x.duration > 20) {
              const diff = Math.abs(x.duration - activeTrackDuration);
              if (diff <= 6) s += 35;
              else if (diff <= 15) s += 20;
              else if (diff > 60) s -= 15;
            }
            if (x.platform === 'WY' || x.platform === 'TX') s += 10;
            return s;
          };
          return score(b) - score(a);
        });
        for (const cand of donors.slice(0, 3)) {
          if (cancelled) return;
          const fetched = await loadLyricsForTrack(cand, true);
          if (cancelled) return;
          if (fetched.length >= 4) {
            const matchedLabel = `${cand.title} · ${cand.artist}`;
            usePlayerStore.getState().updateTrackMetaById(activeTrackId, { lyrics: fetched });
            await saveCustomLyricBinding(activeTrackId, {
              lyrics: fetched,
              offsetSec: 0,
              matchedLabel,
              confirmed: false,
            });
            if (cancelled) return;
            setAutoMatchPrompt({ trackId: activeTrackId, label: matchedLabel });
            autoMatchDismissRef.current = setTimeout(() => setAutoMatchPrompt(null), 60000);
            break;
          }
        }
      } catch {
        // silent fallback — manual match button remains available
      }
    })();

    return () => {
      cancelled = true;
      if (autoMatchDismissRef.current) {
        clearTimeout(autoMatchDismissRef.current);
        autoMatchDismissRef.current = null;
      }
    };
  }, [activeTrackId, activeTrackPlatform, activeTrackTitle, activeTrackArtist, activeTrackDuration]);

  // Auto-hide top bar & playback controls 4.5s after entering Lyric Stage (Listen Together pill NEVER hides!)
  useEffect(() => {
    if (autoHideTimerRef.current) clearTimeout(autoHideTimerRef.current);
    if (!isFullPlayerOpen || !isLyricView) {
      if (stageZen) setStageZen(false);
      setOffsetPopoverOpen(false);
      return;
    }
    if (effectPickerOpen || offsetPopoverOpen || lyricMatchOpen || stageZen) return;
    autoHideTimerRef.current = setTimeout(() => {
      setStageZen(true);
    }, 4500);
    return () => {
      if (autoHideTimerRef.current) clearTimeout(autoHideTimerRef.current);
    };
  }, [isFullPlayerOpen, isLyricView, stageZen, effectPickerOpen, offsetPopoverOpen, lyricMatchOpen, setStageZen]);
  const userScrollingRef = useRef(false);
  const userScrollTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    setSmoothTime(currentTime);
  }, [currentTime]);

  useEffect(() => {
    // Pause 60fps React smoothTime re-renders while Effect Picker / Lyric Matcher / Colored Vinyl Stage is open
    if (
      !isFullPlayerOpen ||
      vinylStageOpen ||
      (!isLyricView && !isLandscapeActive) ||
      !isPlaying ||
      effectPickerOpen ||
      lyricMatchOpen
    ) {
      return;
    }
    let rafId = 0;
    const tick = () => {
      setSmoothTime(audioEngine.getPreciseCurrentTime());
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [isFullPlayerOpen, vinylStageOpen, isLyricView, isLandscapeActive, isPlaying, effectPickerOpen, lyricMatchOpen]);

  const track = queue[currentIndex] || queue[0] || DEFAULT_TRACKS[0];
  const liked = isLiked(track.id);
  const hasRealLyrics = Boolean(track.lyrics && track.lyrics.length > 0);
  const lyrics: LyricLine[] = hasRealLyrics
    ? track.lyrics!
    : [{ t: 0, text: '暂无同步歌词 · 正在聆听无损声场' }];

  const lyricContainerRef = useRef<HTMLDivElement | null>(null);
  const lineRefs = useRef<Array<HTMLDivElement | null>>([]);

  const liveTime = isLyricView || isLandscapeActive ? smoothTime : currentTime;
  const effectiveLiveTime = Math.max(0, liveTime + lyricOffsetSec);

  let activeLyricIdx = 0;
  for (let i = 0; i < lyrics.length; i++) {
    if (effectiveLiveTime >= lyrics[i].t) activeLyricIdx = i;
  }

  // Smooth auto-center ONLY inside lyricContainerRef, respecting user manual scroll
  useEffect(() => {
    if (!isFullPlayerOpen || !isLyricView || userScrollingRef.current) return;
    const container = lyricContainerRef.current;
    const activeEl = lineRefs.current[activeLyricIdx];
    if (!container || !activeEl) return;
    const targetTop = activeEl.offsetTop - container.clientHeight * 0.42 + activeEl.clientHeight / 2;
    container.scrollTo({ top: Math.max(0, targetTop), behavior: 'smooth' });
  }, [activeLyricIdx, isFullPlayerOpen, isLyricView, lyricStyle]);

  // Smooth auto-center for Coda-style Landscape right-pane lyrics (respecting manual browsing)
  useEffect(() => {
    if (!isFullPlayerOpen || isLyricView || !isLandscapeActive || landscapeManualScrolling) return;
    const box = landscapeLyricListRef.current;
    const activeEl = landscapeLineRefs.current[activeLyricIdx];
    if (!box || !activeEl) return;
    const targetTop = activeEl.offsetTop - box.clientHeight * 0.4 + activeEl.clientHeight * 0.5;
    box.scrollTo({ top: Math.max(0, targetTop), behavior: 'smooth' });
  }, [activeLyricIdx, isFullPlayerOpen, isLyricView, isLandscapeActive, landscapeManualScrolling, track.id]);

  const handleLandscapeLyricScroll = () => {
    setLandscapeManualScrolling(true);
    if (landscapeScrollTimerRef.current) clearTimeout(landscapeScrollTimerRef.current);
    landscapeScrollTimerRef.current = setTimeout(() => {
      setLandscapeManualScrolling(false);
    }, 3200);
  };

  const rotatedLyricScrollHandlers = useRotatedScroll(
    isFullPlayerOpen && !isLyricView && isCssRotatedLandscape,
    landscapeLyricListRef,
    handleLandscapeLyricScroll
  );

  useEffect(() => {
    return () => {
      if (landscapeScrollTimerRef.current) clearTimeout(landscapeScrollTimerRef.current);
    };
  }, []);

  const handleManualLyricTouch = () => {
    userScrollingRef.current = true;
    if (userScrollTimerRef.current) clearTimeout(userScrollTimerRef.current);
    userScrollTimerRef.current = setTimeout(() => {
      userScrollingRef.current = false;
    }, 3000);
  };

  const pct = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;
  const currentLine = lyrics[activeLyricIdx]?.text || '';
  const nextLine = lyrics[activeLyricIdx + 1]?.text || '♪ · · ·';
  const commentCount = commentsByTrack[track.id]?.length;

  const renderStageWallpaper = () => {
    if (stageWpMode === 'aurora') {
      return { active: false, node: null, bgCss: undefined as string | undefined, breathe: false };
    }
    if (stageWpMode === 'coverBlur') {
      return {
        active: true,
        node: <ArtCover colors={track.colors} coverUrl={track.coverUrl} seed={currentIndex + 1} smoothTransition />,
        bgCss: undefined,
        breathe: true,
      };
    }
    if (stageWpMode === 'syncGlobal') {
      if (globalWpId === 'aurora') return { active: false, node: null, bgCss: undefined, breathe: false };
      if (globalWpId === 'custom' && globalWpCustomUrl) {
        return { active: true, node: <img src={globalWpCustomUrl} alt="stage wallpaper" />, bgCss: undefined, breathe: false };
      }
      const p = WALLPAPER_PRESETS.find((x) => x.id === globalWpId);
      return { active: Boolean(p), node: null, bgCss: p?.css, breathe: false };
    }
    if (stageWpMode === 'preset') {
      const p = WALLPAPER_PRESETS.find((x) => x.id === stageWpPresetId);
      return { active: Boolean(p), node: null, bgCss: p?.css, breathe: false };
    }
    if (stageWpMode === 'custom' && stageWpCustomUrl) {
      return { active: true, node: <img src={stageWpCustomUrl} alt="stage custom" />, bgCss: undefined, breathe: false };
    }
    return { active: false, node: null, bgCss: undefined, breathe: false };
  };

  const stageWp = renderStageWallpaper();

  // Folia 60fps Karaoke Word-by-Word & Interpolated Sweep Renderer
  const renderLineContent = (line: LyricLine, idx: number, isActive: boolean) => {
    if (!isActive || lyricStyle === 'prism') {
      return <span>{line.text}</span>;
    }

    // 1. Real word-by-word timestamps (YRC / KRC / Enhanced LRC)
    if (line.words && line.words.length > 0) {
      return (
        <span className="inline">
          {line.words.map((w, wi) => {
            const dur = Math.max(0.08, w.d || 0.35);
            const progress = Math.max(0, Math.min(1, (liveTime - w.t) / dur));
            const fillPct = Math.round(progress * 100);
            const isSinging = progress > 0 && progress < 1;
            return (
              <span
                key={wi}
                className="folia-word"
                style={{
                  backgroundImage: `linear-gradient(90deg, #ffffff ${fillPct}%, rgba(255,255,255,0.34) ${Math.min(
                    100,
                    fillPct + 14
                  )}%)`,
                  transform: isSinging ? 'translateY(-1.5px)' : 'translateY(0)',
                  filter: isSinging ? 'drop-shadow(0 0 12px rgba(255,255,255,0.65))' : undefined,
                }}
              >
                {w.text}
              </span>
            );
          })}
        </span>
      );
    }

    // 2. Standard LRC line: smooth Folia karaoke gradient sweep across line duration
    const nextT = lyrics[idx + 1]?.t ?? duration;
    const lineDur = Math.max(1.5, Math.min(10, nextT - line.t));
    const linePct = Math.max(0, Math.min(100, ((liveTime - line.t) / lineDur) * 100));
    return (
      <span
        className="folia-word"
        style={{
          backgroundImage: `linear-gradient(90deg, #ffffff ${linePct.toFixed(1)}%, rgba(255,255,255,0.42) ${Math.min(
            100,
            linePct + 14
          ).toFixed(1)}%)`,
        }}
      >
        {line.text}
      </span>
    );
  };

  // Coda-style Multi-Line Word-by-Word Glowing Karaoke Renderer for Landscape Lyrics
  const renderCodaLandscapeLine = (line: LyricLine, idx: number, isActive: boolean) => {
    if (!isActive) {
      return <span>{line.text}</span>;
    }

    // 1. Real word-by-word timestamps (YRC / KRC / Enhanced LRC)
    if (line.words && line.words.length > 0) {
      return (
        <span className="inline">
          {line.words.map((w, wi) => {
            const dur = Math.max(0.08, w.d || 0.35);
            const progress = Math.max(0, Math.min(1, (effectiveLiveTime - w.t) / dur));
            const fillPct = Math.round(progress * 100);
            const isSinging = progress > 0 && progress < 1;
            const isDone = progress >= 1;
            return (
              <span
                key={wi}
                style={{
                  display: 'inline',
                  backgroundImage: `linear-gradient(90deg, #ffffff ${fillPct}%, rgba(255,255,255,0.36) ${Math.min(
                    100,
                    fillPct + 16
                  )}%)`,
                  WebkitBackgroundClip: 'text',
                  backgroundClip: 'text',
                  color: 'transparent',
                  textShadow: isSinging || isDone ? '0 0 18px rgba(255,255,255,0.28)' : 'none',
                }}
              >
                {w.text}
              </span>
            );
          })}
        </span>
      );
    }

    // 2. Standard LRC line: per-token sweep so multi-line wrapped lyrics sweep cleanly line-1 -> line-2 like Coda
    const nextT = lyrics[idx + 1]?.t ?? duration;
    const lineDur = Math.max(1.4, Math.min(11, nextT - line.t));
    const tokens = line.text.match(/[A-Za-z0-9']+\s*|\s+|./gu) || [line.text];
    const tokenCount = Math.max(1, tokens.length);
    const lineProgress = Math.max(0, Math.min(1, (effectiveLiveTime - line.t) / lineDur));
    const exactCursor = lineProgress * tokenCount;

    return (
      <span className="inline">
        {tokens.map((tok, ti) => {
          const p = Math.max(0, Math.min(1, exactCursor - ti));
          if (p >= 1) {
            return (
              <span
                key={ti}
                className="text-white"
                style={{ textShadow: '0 0 18px rgba(255,255,255,0.32)' }}
              >
                {tok}
              </span>
            );
          }
          if (p <= 0) {
            return (
              <span key={ti} className="text-white/38">
                {tok}
              </span>
            );
          }
          const fillPct = Math.round(p * 100);
          return (
            <span
              key={ti}
              style={{
                backgroundImage: `linear-gradient(90deg, #ffffff ${fillPct}%, rgba(255,255,255,0.38) ${Math.min(
                  100,
                  fillPct + 22
                )}%)`,
                WebkitBackgroundClip: 'text',
                backgroundClip: 'text',
                color: 'transparent',
                textShadow: '0 0 16px rgba(255,255,255,0.35)',
              }}
            >
              {tok}
            </span>
          );
        })}
      </span>
    );
  };

  // Shared Lyric Time Offset Floating Popover (used in Portrait Lyric Stage & Landscape Header)
  const renderOffsetPopover = (alignClass = 'right-0 top-12') => (
    <div
      onClick={(e) => e.stopPropagation()}
      className={`absolute ${alignClass} w-56 p-3.5 rounded-[22px] bg-slate-900/92 backdrop-blur-2xl border border-white/25 shadow-2xl text-center space-y-2.5 z-50`}
    >
      <div className="text-[12.5px] font-bold text-white">歌词偏移</div>
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => {
            const next = Number((lyricOffsetSec - 0.1).toFixed(1));
            setLyricOffsetSec(next);
            if (track?.id) void saveCustomLyricOffset(track.id, next);
          }}
          className="px-3 py-1.5 rounded-full bg-white/15 border border-white/20 text-[12px] font-semibold text-sky-200 tap-spring-sm"
        >
          -0.1s
        </button>
        <span className="text-[14px] font-mono font-bold text-white">
          {lyricOffsetSec > 0 ? `+${lyricOffsetSec.toFixed(1)}s` : `${lyricOffsetSec.toFixed(1)}s`}
        </span>
        <button
          type="button"
          onClick={() => {
            const next = Number((lyricOffsetSec + 0.1).toFixed(1));
            setLyricOffsetSec(next);
            if (track?.id) void saveCustomLyricOffset(track.id, next);
          }}
          className="px-3 py-1.5 rounded-full bg-white/15 border border-white/20 text-[12px] font-semibold text-sky-200 tap-spring-sm"
        >
          +0.1s
        </button>
      </div>
      <button
        type="button"
        onClick={() => {
          setLyricOffsetSec(0);
          if (track?.id) void saveCustomLyricOffset(track.id, 0);
        }}
        className="text-[11.5px] text-white/65 hover:text-white transition"
      >
        {lyricOffsetSec === 0 ? '未调整' : '点击复位'}
      </button>
      <button
        type="button"
        onClick={() => {
          setOffsetPopoverOpen(false);
          setLyricMatchOpen(true);
        }}
        className="w-full py-1.5 rounded-full bg-sky-500/25 border border-sky-400/45 text-[11.5px] font-semibold text-sky-100 tap-spring-sm"
      >
        在线匹配歌词 / 片段对齐
      </button>
      <div className="pt-2.5 border-t border-white/15 flex items-center justify-between gap-2">
        <span className="text-[11.5px] font-medium text-white/85">底部副字幕</span>
        <button
          type="button"
          onClick={() => {
            toggleStageSubtitle();
            showToast(stageSubtitleEnabled ? '已隐藏舞台底部字幕' : '已开启舞台底部字幕');
          }}
          className={`px-2.5 py-1 rounded-full text-[10.5px] font-semibold border transition tap-spring-sm ${
            stageSubtitleEnabled
              ? 'bg-emerald-500/22 border-emerald-400/45 text-emerald-200'
              : 'bg-white/10 border-white/20 text-white/60'
          }`}
        >
          {stageSubtitleEnabled ? '开启' : '关闭'}
        </button>
      </div>
    </div>
  );

  // Shared Quality Switcher Popover (used in Portrait & Landscape)
  const renderQualityPopover = (positionClass = 'left-0 bottom-7') => (
    <>
      <div
        onClick={(e) => {
          e.stopPropagation();
          setQualityPopoverOpen(false);
        }}
        className="fixed inset-0 z-30"
      />
      <div
        onClick={(e) => e.stopPropagation()}
        className={`absolute ${positionClass} z-50 w-[196px] p-2 rounded-[20px] bg-slate-900/95 backdrop-blur-xl border border-white/20 shadow-2xl space-y-1`}
      >
        <div className="px-2 py-1 text-[10px] font-semibold text-white/55 flex items-center justify-between">
          <span>切换播放音质</span>
          <span className="text-[9px] text-emerald-300/80">自动配源</span>
        </div>
        {Capacitor.getPlatform() === 'ios' && (
          <div className="px-2 py-1 rounded-lg bg-amber-500/15 border border-amber-400/30 text-[9.5px] text-amber-200/95 leading-snug">
            提示：iOS 切换无损可能导致歌词与唱词进度不一致
          </div>
        )}
        {(
          [
            { id: 'Hi-Res', label: 'Hi-Res 母带', desc: '超清无损' },
            { id: 'FLAC', label: 'FLAC 无损', desc: '原盘无损' },
            { id: '320k', label: '320k 高品', desc: '极速稳定' },
            { id: '128k', label: '128k 标准', desc: '省流流畅' },
          ] as const
        ).map((opt) => {
          const active = (track.quality || preferredQuality) === opt.id;
          return (
            <button
              key={opt.id}
              type="button"
              onClick={() => {
                setQualityPopoverOpen(false);
                void audioEngine.switchQuality(opt.id);
              }}
              className={`w-full px-2.5 py-1.5 rounded-xl text-left flex items-center justify-between transition tap-spring-sm ${
                active
                  ? 'bg-amber-400/22 border border-amber-300/45 text-amber-100'
                  : 'bg-white/5 border border-transparent text-white/85 hover:bg-white/10'
              }`}
            >
              <span className="text-[11.5px] font-semibold">{opt.label}</span>
              <span className="text-[9.5px] text-white/55">{active ? '✓ 当前' : opt.desc}</span>
            </button>
          );
        })}
      </div>
    </>
  );

  const activeNativeMode = resolveNativeFoliaMode(lyricStyle);
  const activeStyleMeta = FOLIA_STYLE_LIST.find((x) => x.id === activeNativeMode) || FOLIA_STYLE_LIST[4];
  const isCodaLandscapeSplit = !vinylStageOpen && !isLyricView && isLandscapeActive;
  const isLandscapeLyricStage = !vinylStageOpen && isLyricView && isLandscapeActive;

  const effectiveOpen = visualOpen !== undefined ? visualOpen : isFullPlayerOpen;

  return (
    <section
      ref={stageSectionRef}
      className={`full-player stage-dark-scope overflow-hidden ${effectiveOpen ? 'open' : ''} ${
        stageZen ? 'stage-zen-mode' : ''
      }`}
    >
      {/* Continuous Unrotated Ambient Backdrop Mounted Directly on <section>
          (NEVER unmounts, NEVER rotates corners, NEVER flashes black/white during Portrait <-> Landscape switch!) */}
      <div className={`absolute inset-0 z-0 overflow-hidden pointer-events-none transition-opacity duration-300 ${isLyricView ? 'opacity-25' : 'opacity-100'}`}>
        {/* Standard Aurora + Stage Wallpaper Layer (stays mounted continuously) */}
        <div
          className="absolute -top-32 -left-32 w-[460px] h-[460px] rounded-full opacity-55 pointer-events-none"
          style={{ background: 'radial-gradient(circle, var(--orb-1) 0%, transparent 68%)' }}
        />
        <div
          className="absolute bottom-0 -right-32 w-[460px] h-[460px] rounded-full opacity-45 pointer-events-none"
          style={{ background: 'radial-gradient(circle, var(--orb-2) 0%, transparent 68%)' }}
        />
        <div
          className={`wallpaper-layer stage-wp-layer ${stageWp.active ? 'active' : ''}`}
          style={{
            ...(stageWp.bgCss ? { background: stageWp.bgCss } : {}),
            ...(stageWp.breathe ? { transform: 'scale(1.12) translateZ(0)' } : {}),
            ...(isCodaLandscapeSplit && stageWp.breathe
              ? { filter: 'blur(46px) saturate(1.85) brightness(0.78)' }
              : isLyricView && stageWp.breathe
              ? { filter: 'blur(26px) saturate(1.75)' }
              : {}),
          }}
        >
          {stageWp.node}
        </div>
        <div className={`wallpaper-dim stage-wp-dim ${stageWp.active ? 'active' : ''}`} />

        {/* Coda Fluid Cover Glow Layer (mounted ONLY when Coda Split is active -> zero hidden 48px blur GPU waste in Vinyl mode!) */}
        {isCodaLandscapeSplit && !stageWp.active && (
          <div className="absolute inset-0">
            <div
              className="absolute -inset-12 stage-cover-breathe"
              style={{ filter: 'blur(48px) saturate(1.85) brightness(0.76)' }}
            >
              <ArtCover colors={track.colors} coverUrl={track.coverUrl} seed={currentIndex + 1} smoothTransition />
            </div>
            <div
              className="absolute inset-0"
              style={{
                background:
                  'radial-gradient(ellipse at 32% 48%, rgba(0,0,0,0.12) 0%, rgba(5,7,14,0.46) 62%, rgba(4,6,12,0.72) 100%)',
              }}
            />
          </div>
        )}

        {/* Colored Vinyl Mode Continuous Unrotated Backdrop (stays 100% solid during Portrait <-> Landscape morph -> ZERO flash!) */}
        <div
          className={`absolute inset-0 transition-opacity duration-300 ${
            vinylStageOpen ? 'opacity-100' : 'opacity-0'
          }`}
        >
          <div
            className="absolute inset-0 transition-[background] duration-700"
            style={{
              background: `radial-gradient(ellipse at 26% 30%, ${track.colors?.[0] || '#6366f1'}e0 0%, ${
                track.colors?.[1] || '#4338ca'
              }cc 44%, ${track.colors?.[2] || '#1e1b4b'}f4 100%)`,
            }}
          />
          <div
            className="absolute inset-0"
            style={{
              background:
                'radial-gradient(circle at 62% 48%, rgba(255,255,255,0.11) 0%, rgba(4,6,14,0.24) 56%, rgba(4,6,14,0.58) 100%)',
            }}
          />
        </div>

        {/* Per-Style Immersive Atmospheric Layer (active in Lyric Stage) */}
        {isLyricView && lyricStyle === 'prism' && <div className="folia-prism-beam" />}
        {isLyricView && lyricStyle === 'machi' && <div className="folia-machi-grid" />}
        {isLyricView && lyricStyle === 'hanabi' && (
          <>
            <div className="folia-hanabi-spark w-20 h-20 bg-amber-300/60 left-[18%] bottom-[22%]" style={{ animationDelay: '0s' }} />
            <div className="folia-hanabi-spark w-16 h-16 bg-rose-400/60 right-[20%] bottom-[30%]" style={{ animationDelay: '1.3s' }} />
            <div className="folia-hanabi-spark w-24 h-24 bg-fuchsia-400/45 left-[48%] bottom-[16%]" style={{ animationDelay: '2.4s' }} />
          </>
        )}
        {isLyricView && lyricStyle === 'nebbia' && (
          <>
            <div className="folia-rain-streak left-[16%]" style={{ animationDelay: '0s' }} />
            <div className="folia-rain-streak left-[38%]" style={{ animationDelay: '0.7s' }} />
            <div className="folia-rain-streak left-[62%]" style={{ animationDelay: '1.4s' }} />
            <div className="folia-rain-streak left-[84%]" style={{ animationDelay: '0.4s' }} />
          </>
        )}
        {isLyricView && lyricStyle === 'fume' && (
          <div className="absolute inset-0 bg-[radial-gradient(circle_at_50%_45%,transparent_15%,rgba(2,4,10,0.72)_100%)]" />
        )}
      </div>

      {/* Pure GPU-Rotated Foreground Stage Canvas (2-phase silky dissolve -> settle -> bloom, zero center-cover flicker!) */}
      <div
        onPointerDown={(e) => {
          stagePointerDownRef.current = { x: e.clientX, y: e.clientY };
        }}
        onClick={(e) => {
          if (offsetPopoverOpen) {
            setOffsetPopoverOpen(false);
            if (isLyricView) scheduleAutoHide();
            return;
          }
          if (!isLyricView) return;
          const down = stagePointerDownRef.current;
          stagePointerDownRef.current = null;
          // Ignore drag gestures (e.g. rotating / zooming the 3D Machi model) so chrome doesn't flicker
          if (down && Math.hypot(e.clientX - down.x, e.clientY - down.y) > 8) {
            return;
          }
          if (stageZen) {
            setStageZen(false);
            scheduleAutoHide();
          } else {
            setStageZen(true);
          }
        }}
        style={{
          position: 'absolute',
          zIndex: 10,
          left: '50%',
          top: '50%',
          width: isCssRotatedLandscape ? `${hostSize.h}px` : '100%',
          height: isCssRotatedLandscape ? `${hostSize.w}px` : '100%',
          opacity: 1,
          transform: (() => {
            const deg =
              morphPhase === 'pre-rotate'
                ? morphFromDegRef.current
                : isCssRotatedLandscape
                ? 90
                : 0;
            const sc = morphPhase === 'pre-rotate' ? 0.92 : 1;
            return `translate(-50%, -50%) rotate(${deg}deg) scale(${sc})`;
          })(),
          transition:
            morphPhase === 'rotating'
              ? 'transform 390ms cubic-bezier(0.22, 1, 0.36, 1)'
              : 'none',
          willChange: 'transform, opacity',
          ...(vinylStageOpen
            ? {
                padding: 0,
              }
            : isCodaLandscapeSplit
            ? {
                paddingTop: '10px',
                paddingBottom: '10px',
                paddingLeft: isCssRotatedLandscape
                  ? 'calc(18px + var(--safe-top))'
                  : 'max(22px, env(safe-area-inset-left))',
                paddingRight: isCssRotatedLandscape
                  ? 'calc(18px + var(--safe-bottom))'
                  : 'max(22px, env(safe-area-inset-right))',
              }
            : isLandscapeLyricStage
            ? {
                paddingTop: '10px',
                paddingBottom: '10px',
                paddingLeft: isCssRotatedLandscape
                  ? 'calc(16px + var(--safe-top))'
                  : 'max(20px, env(safe-area-inset-left))',
                paddingRight: isCssRotatedLandscape
                  ? 'calc(16px + var(--safe-bottom))'
                  : 'max(20px, env(safe-area-inset-right))',
              }
            : {
                paddingTop: 'calc(18px + var(--safe-top))',
                paddingBottom: 'calc(24px + var(--safe-bottom))',
              }),
        }}
        className={`flex flex-col justify-between overflow-hidden ${isLandscapeActive || vinylStageOpen ? '' : 'px-6'}`}
      >
      {/* Full-Screen Edge-to-Edge Native Folia Lyric Stage Layer (100% viewport when in Lyric View) */}
      {!vinylStageOpen && isLyricView && isFullPlayerOpen && (
        <div className="absolute inset-0 z-0 overflow-hidden">
          <FoliaNativeStage
            lyrics={lyrics}
            liveTime={liveTime}
            lyricOffsetSec={lyricOffsetSec}
            duration={duration}
            isPlaying={isPlaying && !effectPickerOpen}
            lyricStyle={lyricStyle}
            lyricFontSize={lyricFontSize}
            isFullPlayerOpen={isFullPlayerOpen}
            isLyricView={isLyricView}
            trackId={track.id}
            trackTitle={track.title}
            trackArtist={track.artist}
            trackAlbum={track.album}
            trackCoverUrl={track.coverUrl}
            trackColors={track.colors}
            showSubtitle={stageSubtitleEnabled}
            isChromeHidden={stageZen}
            onSeekLine={(sec) => {
              audioEngine.seek(sec);
              if (!isPlaying) audioEngine.resume();
              showToast(`已跳转至 ${formatTime(sec)}`);
            }}
          />
        </div>
      )}

      {/* =====================================================================
          MODE 0: COLORED VINYL TURNTABLE STAGE (彩胶唱机 · 3D唱片架 · 曲目)
         ===================================================================== */}
      {vinylStageOpen ? (
        <ColoredVinylStage
          track={track}
          queue={queue}
          currentIndex={currentIndex}
          isPlaying={isPlaying}
          isResolving={isResolving}
          isPlayerVisible={isFullPlayerOpen}
          currentTime={currentTime}
          duration={duration}
          prevLyricLine={lyrics[activeLyricIdx - 1]?.text || ''}
          currentLyricLine={currentLine}
          nextLyricLine={lyrics[activeLyricIdx + 1]?.text || ''}
          stageW={stageW}
          stageH={stageH}
          isLandscape={isLandscapeActive}
          isCssRotated={isCssRotatedLandscape}
          onCollapse={() => setFullPlayerOpen(false)}
          onExitVinylStage={() => setVinylStageOpen(false)}
          onToggleLandscape={toggleStageLandscape}
          onShowToast={showToast}
        />
      ) : isCodaLandscapeSplit ? (
        <div className="relative z-20 w-full h-full flex flex-col min-h-0">
          {/* Coda Top-Center Minimal Collapse Pill */}
          <button
            type="button"
            onClick={() => setFullPlayerOpen(false)}
            aria-label="收起播放页"
            title="收起播放页"
            className="absolute top-0.5 left-1/2 -translate-x-1/2 z-30 px-6 py-1.5 flex items-center justify-center group"
          >
            <span className="w-11 h-1 rounded-full bg-white/35 group-hover:bg-white/65 transition" />
          </button>

          {/* Top-Right Unobtrusive Floating Utility Capsule (Listen Together · Folia Stage · Offset · Portrait) */}
          <div
            onClick={(e) => e.stopPropagation()}
            className="absolute top-0.5 right-0 z-30 flex items-center gap-1.5"
          >
            <button
              type="button"
              onClick={() => openSheet('listenTogether')}
              className={`h-8 rounded-full backdrop-blur-xl border flex items-center gap-1.5 transition tap-spring-sm ${
                ltConnected
                  ? 'px-2.5 bg-emerald-500/20 border-emerald-400/45 text-emerald-100'
                  : 'px-2.5 bg-black/25 border-white/15 text-white/70 hover:text-white hover:bg-black/40'
              }`}
              title="一起听"
            >
              <span
                className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                  ltConnected ? 'bg-emerald-400 animate-pulse' : 'bg-emerald-400/80'
                }`}
              />
              <span className="text-[11px] font-medium whitespace-nowrap">
                {ltConnected ? `一起听 · ${ltMembers.length}人` : '一起听'}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setVinylStageOpen(true)}
              className="h-8 px-3 rounded-full bg-white/14 hover:bg-white/22 backdrop-blur-xl border border-white/20 text-[11px] font-semibold text-white/95 flex items-center gap-1.5 transition tap-spring-sm"
              title="进入彩胶唱机模式"
            >
              <svg className="w-3.5 h-3.5 text-fuchsia-200" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <circle cx="12" cy="12" r="9" />
                <circle cx="12" cy="12" r="2.5" />
              </svg>
              <span>彩胶</span>
            </button>

            <button
              type="button"
              onClick={() => setLyricView(true)}
              className="h-8 px-3 rounded-full bg-white/14 hover:bg-white/22 backdrop-blur-xl border border-white/20 text-[11px] font-semibold text-white/95 flex items-center gap-1.5 transition tap-spring-sm"
              title="进入全屏动效歌词舞台"
            >
              <svg className="w-3.5 h-3.5 text-sky-200" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <path strokeLinecap="round" strokeLinejoin="round" d="M12 3l1.9 4.8L19 9.5l-4.2 3.1 1.4 5-4.2-2.9-4.2 2.9 1.4-5L5 9.5l5.1-1.7L12 3z" />
              </svg>
              <span>歌词舞台</span>
            </button>

            <div className="relative">
              <button
                type="button"
                onClick={() => setOffsetPopoverOpen((v) => !v)}
                className={`w-8 h-8 rounded-full backdrop-blur-xl border flex items-center justify-center transition tap-spring-sm ${
                  lyricOffsetSec !== 0 || offsetPopoverOpen
                    ? 'bg-sky-500/25 border-sky-300/55 text-sky-200'
                    : 'bg-black/25 border-white/15 text-white/75 hover:text-white hover:bg-black/40'
                }`}
                aria-label="歌词偏移与匹配"
                title="歌词偏移 / 在线匹配"
              >
                <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <circle cx="12" cy="12" r="9" />
                  <path strokeLinecap="round" d="M12 7v5l3 2" />
                </svg>
              </button>
              {offsetPopoverOpen && renderOffsetPopover('right-0 top-10')}
            </div>

            <button
              type="button"
              onClick={toggleStageLandscape}
              className="w-8 h-8 rounded-full bg-black/25 hover:bg-black/40 backdrop-blur-xl border border-white/18 text-white/85 flex items-center justify-center transition tap-spring-sm"
              aria-label="切换竖屏"
              title="切换竖屏"
            >
              <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <rect x="6" y="3" width="12" height="18" rx="2.5" />
                <path strokeLinecap="round" strokeLinejoin="round" d="M12 17h.01" />
              </svg>
            </button>
          </div>

          {/* Two-Column Full-Height Coda Split Composition (100% driven by logical stageW/stageH — zero vh/vw mismatch!) */}
          <div className="flex-1 min-h-0 flex items-center gap-5 pt-2">
            {/* LEFT COLUMN: Hero Cover + Coda Metadata & 3-Icon Row + Sleek Progress + Compact Transport */}
            <div
              style={{ width: `${landscapeLeftColW}px` }}
              className="h-full flex items-center justify-center shrink-0"
            >
              <div className="w-full flex flex-col items-center">
                {/* 1. Hero Album Cover / Spinning Vinyl */}
                <div
                  onClick={() => setLyricView(true)}
                  className="relative cursor-pointer group shrink-0"
                  title="点击进入全屏动效舞台"
                >
                  <div
                    className="absolute -inset-5 rounded-full opacity-35 pointer-events-none"
                    style={{ background: 'radial-gradient(circle, var(--orb-1) 0%, transparent 68%)' }}
                  />
                  <div
                    style={{
                      width: `${landscapeCoverPx}px`,
                      height: `${landscapeCoverPx}px`,
                    }}
                    className={`relative overflow-hidden shadow-[0_20px_48px_-12px_rgba(0,0,0,0.72)] transition-all duration-500 ${
                      vinylMode
                        ? `rounded-full border-[5px] border-white/20 vinyl-spinning ${isPlaying ? '' : 'vinyl-paused'}`
                        : 'rounded-[16px] ring-1 ring-white/15'
                    }`}
                  >
                    <ArtCover colors={track.colors} coverUrl={track.coverUrl} seed={currentIndex + 1} smoothTransition />
                  </div>
                </div>

                {/* 2. Coda Metadata + Signature 3-Icon Cluster (Queue · Like · More) */}
                <div className="w-full flex items-center justify-between gap-2 mt-2.5">
                  <div className="min-w-0 flex-1">
                    <h2 className="text-[15.5px] font-bold text-white truncate tracking-tight leading-tight">
                      {track.title}
                    </h2>
                    <div className="text-[12px] text-white/60 truncate mt-0.5">
                      {track.artist}
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => openSheet('queue')}
                      className="w-8 h-8 rounded-full flex items-center justify-center text-white/80 hover:text-white hover:bg-white/10 transition tap-spring-sm"
                      aria-label="播放队列"
                      title="播放队列"
                    >
                      <svg className="w-[18px] h-[18px]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                        <path strokeLinecap="round" d="M4 6h12M4 12h12M4 18h8" />
                        <path strokeLinecap="round" d="M18 14v6M15 17h6" />
                      </svg>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const nowLiked = toggleLike(track.id, track);
                        showToast(nowLiked ? '已收藏至融合红心库' : '已取消收藏');
                      }}
                      className="w-8 h-8 rounded-full flex items-center justify-center hover:bg-white/10 transition tap-spring-sm"
                      aria-label="喜欢"
                      title="喜欢"
                    >
                      <svg
                        className={`w-[19px] h-[19px] transition ${
                          liked ? 'text-[#ff3b5c] fill-[#ff3b5c] scale-105' : 'text-white/80'
                        }`}
                        viewBox="0 0 24 24"
                        fill={liked ? 'currentColor' : 'none'}
                        stroke="currentColor"
                        strokeWidth="2"
                      >
                        <path d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z" />
                      </svg>
                    </button>
                    <button
                      type="button"
                      onClick={() => openSheet('more')}
                      className="w-8 h-8 rounded-full flex items-center justify-center text-white/80 hover:text-white hover:bg-white/10 transition tap-spring-sm"
                      aria-label="更多"
                      title="更多操作（海报/定时/下载）"
                    >
                      <svg className="w-[18px] h-[18px]" viewBox="0 0 24 24" fill="currentColor">
                        <circle cx="5" cy="12" r="1.8" />
                        <circle cx="12" cy="12" r="1.8" />
                        <circle cx="19" cy="12" r="1.8" />
                      </svg>
                    </button>
                  </div>
                </div>

                {/* 3. Coda Ultra-Clean Thin Progress Bar + Centered Quality & Source Micro-Pills */}
                <div className="w-full mt-2.5">
                  <div className="relative h-4 flex items-center group">
                    <div className="w-full h-[3.5px] rounded-full bg-white/20 overflow-hidden">
                      <div
                        className="h-full rounded-full bg-white/90 transition-[width] duration-150"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                    <input
                      type="range"
                      min="0"
                      max="100"
                      step="0.2"
                      value={pct}
                      onChange={(e) => audioEngine.seekPercent(Number(e.target.value))}
                      aria-label="播放进度"
                      className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
                    />
                  </div>
                  <div className="flex items-center justify-between gap-1 mt-0.5">
                    <span className="text-[10px] font-mono text-white/50 tabular-nums">
                      {formatTime(currentTime)}
                    </span>
                    <div className="flex items-center gap-1 min-w-0">
                      <div className="relative">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setQualityPopoverOpen((v) => !v);
                          }}
                          className="px-1.5 py-[2px] rounded-md bg-white/10 hover:bg-white/18 border border-white/15 text-[9px] font-semibold text-white/85 flex items-center gap-0.5 tap-spring-sm"
                        >
                          <span>{track.quality || preferredQuality}</span>
                        </button>
                        {qualityPopoverOpen && renderQualityPopover('left-1/2 -translate-x-1/2 bottom-6')}
                      </div>
                      <button
                        type="button"
                        onClick={() => openSheet('quickSource')}
                        className="px-1.5 py-[2px] rounded-md bg-white/10 hover:bg-white/18 border border-white/15 text-[9px] font-medium text-emerald-200/95 flex items-center gap-1 max-w-[92px] tap-spring-sm"
                      >
                        {isResolving && (
                          <span className="w-1.5 h-1.5 rounded-full bg-amber-300 animate-ping shrink-0" />
                        )}
                        <span className="truncate">
                          {isResolving
                            ? '解析中'
                            : track.platform === 'BL'
                            ? 'B站纯音频'
                            : track.resolvedBy || channelInfo.shortName}
                        </span>
                      </button>
                    </div>
                    <span className="text-[10px] font-mono text-white/50 tabular-nums">
                      -{formatTime(Math.max(0, duration - currentTime))}
                    </span>
                  </div>
                </div>

                {/* 4. Clean Compact Coda-Style Transport Row */}
                <div className="w-full flex items-center justify-between px-0.5 mt-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      const next = cyclePlayMode();
                      showToast(`播放模式：${['列表循环', '单曲循环', '心动随机'][next]}`);
                    }}
                    className="w-9 h-9 rounded-full flex items-center justify-center text-white/65 hover:text-white transition tap-spring-sm relative"
                    title="切换播放模式"
                  >
                    <svg className="w-[18px] h-[18px]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                      <path strokeLinecap="round" strokeLinejoin="round" d="M17 2l4 4-4 4" />
                      <path strokeLinecap="round" strokeLinejoin="round" d="M3 11v-1a4 4 0 014-4h14M7 22l-4-4 4-4" />
                      <path strokeLinecap="round" strokeLinejoin="round" d="M21 13v1a4 4 0 01-4 4H3" />
                    </svg>
                    {playMode === 1 && <span className="absolute text-[7.5px] font-bold text-sky-300 bottom-1">1</span>}
                    {playMode === 2 && <span className="absolute w-1.5 h-1.5 rounded-full bg-rose-400 top-1.5 right-1.5" />}
                  </button>

                  <button
                    type="button"
                    onClick={() => audioEngine.prev()}
                    className="w-10 h-10 rounded-full flex items-center justify-center text-white/90 hover:text-white transition tap-spring-sm"
                    aria-label="上一首"
                  >
                    <svg className="w-6 h-6" viewBox="0 0 24 24" fill="currentColor">
                      <path d="M6 6h2v12H6zm3.5 6l8.5 6V6z" />
                    </svg>
                  </button>

                  <button
                    type="button"
                    onClick={() => audioEngine.togglePlay()}
                    className="w-11 h-11 rounded-full flex items-center justify-center text-white hover:bg-white/10 transition tap-spring"
                    aria-label="播放/暂停"
                  >
                    {isPlaying ? (
                      <svg className="w-8 h-8 text-white" viewBox="0 0 24 24" fill="currentColor">
                        <rect x="6" y="4.5" width="4.2" height="15" rx="1.2" />
                        <rect x="13.8" y="4.5" width="4.2" height="15" rx="1.2" />
                      </svg>
                    ) : (
                      <svg className="w-8 h-8 text-white translate-x-[1.5px]" viewBox="0 0 24 24" fill="currentColor">
                        <path d="M7.5 4.8v14.4c0 .9 1 1.4 1.7.9l10.8-7.2c.6-.4.6-1.4 0-1.8L9.2 3.9c-.7-.5-1.7 0-1.7.9z" />
                      </svg>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => audioEngine.next()}
                    className="w-10 h-10 rounded-full flex items-center justify-center text-white/90 hover:text-white transition tap-spring-sm"
                    aria-label="下一首"
                  >
                    <svg className="w-6 h-6" viewBox="0 0 24 24" fill="currentColor">
                      <path d="M6 18l8.5-6L6 6v12zM16 6v12h2V6h-2z" />
                    </svg>
                  </button>

                  <button
                    type="button"
                    onClick={() => openSheet('comments')}
                    className="w-9 h-9 rounded-full flex items-center justify-center text-white/65 hover:text-white transition relative tap-spring-sm"
                    aria-label="评论"
                    title="热评"
                  >
                    <svg className="w-[18px] h-[18px]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                      <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        d="M8 10h.01M12 10h.01M16 10h.01M21 12c0 4.418-4.03 8-9 8a9.863 9.863 0 01-4.255-.949L3 20l1.395-3.72C3.512 15.042 3 13.574 3 12c0-4.418 4.03-8 9-8s9 3.582 9 8z"
                      />
                    </svg>
                    <span className="absolute top-0.5 right-0 px-1 rounded-full bg-white/18 text-[8px] font-semibold text-white/90 leading-tight">
                      {commentCount ? commentCount : '99+'}
                    </span>
                  </button>
                </div>
              </div>
            </div>

            {/* RIGHT COLUMN: Full-Height Coda Editorial Word-by-Word Glowing Lyrics with Optical Depth Blur */}
            <div className="flex-1 min-w-0 h-full relative">
              {hasRealLyrics ? (
                <div
                  ref={landscapeLyricListRef}
                  {...rotatedLyricScrollHandlers}
                  onTouchStart={handleLandscapeLyricScroll}
                  onWheel={handleLandscapeLyricScroll}
                  className="w-full h-full overflow-y-auto no-scrollbar pl-4 pr-3 space-y-4"
                  style={{
                    touchAction: isCssRotatedLandscape ? 'none' : 'pan-y',
                    paddingTop: `${landscapeLyricPadY}px`,
                    paddingBottom: `${landscapeLyricPadY}px`,
                    maskImage: 'linear-gradient(180deg, transparent 0%, #000 18%, #000 82%, transparent 100%)',
                    WebkitMaskImage: 'linear-gradient(180deg, transparent 0%, #000 18%, #000 82%, transparent 100%)',
                  }}
                >
                  {lyrics.map((line, i) => {
                    const isActive = i === activeLyricIdx;
                    const dist = Math.abs(i - activeLyricIdx);
                    const blurPx =
                      isActive || landscapeManualScrolling
                        ? 0
                        : dist === 1
                        ? 0.55
                        : dist === 2
                        ? 1.25
                        : 2.0;
                    const opacityVal = isActive
                      ? 1
                      : landscapeManualScrolling
                      ? 0.62
                      : dist === 1
                      ? 0.42
                      : dist === 2
                      ? 0.28
                      : 0.18;
                    return (
                      <button
                        key={`${line.t}_${i}`}
                        type="button"
                        ref={(el) => {
                          landscapeLineRefs.current[i] = el;
                        }}
                        onClick={() => {
                          setLandscapeManualScrolling(false);
                          audioEngine.seek(Math.max(0, line.t - lyricOffsetSec));
                          if (!isPlaying) audioEngine.resume();
                        }}
                        style={{
                          fontSize: `${isActive ? landscapeActiveFontPx : landscapeIdleFontPx}px`,
                          opacity: opacityVal,
                          filter: blurPx > 0 ? `blur(${blurPx}px)` : 'none',
                          transform: isActive ? 'scale(1.015)' : 'scale(1)',
                          transformOrigin: 'left center',
                        }}
                        className="block w-full text-left font-bold leading-[1.34] tracking-[-0.015em] text-white transition-[opacity,filter,transform] duration-500 ease-out cursor-pointer"
                      >
                        <div>{renderCodaLandscapeLine(line, i, isActive)}</div>
                        {line.translation && (
                          <div
                            className={`mt-1 font-medium leading-snug ${
                              isActive ? 'text-[14px] text-white/75' : 'text-[12.5px] text-white/55'
                            }`}
                          >
                            {line.translation}
                          </div>
                        )}
                      </button>
                    );
                  })}
                </div>
              ) : (
                <div className="w-full h-full flex flex-col items-center justify-center text-center px-6 space-y-3">
                  <div className="text-[20px] font-bold text-white/75">暂无同步歌词</div>
                  <div className="text-[12.5px] text-white/45">可在线检索匹配歌词，或切换全屏动效舞台沉浸欣赏</div>
                  <div className="flex items-center gap-2.5 pt-1">
                    <button
                      type="button"
                      onClick={() => setLyricMatchOpen(true)}
                      className="px-4 py-2 rounded-full bg-white/15 hover:bg-white/22 border border-white/25 text-[12px] font-semibold text-white tap-spring-sm"
                    >
                      在线匹配歌词
                    </button>
                    <button
                      type="button"
                      onClick={() => setLyricView(true)}
                      className="px-4 py-2 rounded-full bg-sky-500/25 hover:bg-sky-500/35 border border-sky-300/40 text-[12px] font-semibold text-sky-100 tap-spring-sm"
                    >
                      进入动效舞台
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      ) : (
        <>
          {/* Top Stage Header (Portrait Cover / Portrait & Landscape Folia Lyric Stage) */}
          <div
            onClick={(e) => {
              e.stopPropagation();
              scheduleAutoHide();
            }}
            className="stage-chrome relative z-20 flex items-center justify-between"
          >
            <button
              onClick={() => setFullPlayerOpen(false)}
              className="w-10 h-10 rounded-full liquid-glass flex items-center justify-center tap-spring-sm"
              aria-label="收起播放页"
            >
              <svg className="w-5 h-5 text-white" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
              </svg>
            </button>

            <div className="p-1 rounded-full liquid-glass flex items-center gap-0.5 text-[11px]">
              <button
                onClick={() => {
                  setVinylStageOpen(false);
                  setLyricView(false);
                }}
                className={`px-2.5 py-1 rounded-full transition ${
                  !isLyricView && !vinylStageOpen ? 'bg-white/20 font-semibold text-white' : 'font-medium text-white/65'
                }`}
              >
                封面
              </button>
              <button
                onClick={() => setVinylStageOpen(true)}
                className={`px-2.5 py-1 rounded-full transition ${
                  vinylStageOpen ? 'bg-white/20 font-semibold text-white' : 'font-medium text-white/65'
                }`}
              >
                彩胶
              </button>
              <button
                onClick={() => setLyricView(true)}
                className={`px-2.5 py-1 rounded-full transition ${
                  isLyricView ? 'bg-white/20 font-semibold text-white' : 'font-medium text-white/65'
                }`}
              >
                歌词舞台
              </button>
            </div>

            <div className="flex items-center gap-1.5 relative">
              <button
                type="button"
                onClick={toggleStageLandscape}
                className={`w-10 h-10 rounded-full liquid-glass flex items-center justify-center tap-spring-sm ${
                  isLandscapeActive ? 'ring-1 ring-sky-300/70 text-sky-200' : 'text-white'
                }`}
                aria-label={isLandscapeActive ? '退出横屏' : '切换横屏'}
                title={isLandscapeActive ? '切换竖屏' : '切换横屏'}
              >
                <svg className="w-[18px] h-[18px]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  {isLandscapeActive ? (
                    <rect x="6" y="3" width="12" height="18" rx="2.5" />
                  ) : (
                    <rect x="3" y="6" width="18" height="12" rx="2.5" />
                  )}
                  <path strokeLinecap="round" strokeLinejoin="round" d="M12 15h.01" />
                </svg>
              </button>
              {isLyricView && (
                <button
                  type="button"
                  onClick={() => setOffsetPopoverOpen((v) => !v)}
                  className={`w-10 h-10 rounded-full liquid-glass flex items-center justify-center tap-spring-sm ${
                    lyricOffsetSec !== 0 ? 'ring-1 ring-sky-300/70 text-sky-200' : 'text-white'
                  }`}
                  aria-label="歌词偏移"
                  title="歌词时间偏移"
                >
                  <svg className="w-[18px] h-[18px]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                    <circle cx="12" cy="12" r="9" />
                    <path strokeLinecap="round" d="M12 7v5l3 2" />
                  </svg>
                </button>
              )}
              <button
                onClick={() => openSheet('more')}
                className="w-10 h-10 rounded-full liquid-glass flex items-center justify-center tap-spring-sm"
                aria-label="更多"
              >
                <svg className="w-5 h-5 text-white" viewBox="0 0 24 24" fill="currentColor">
                  <circle cx="5" cy="12" r="1.8" />
                  <circle cx="12" cy="12" r="1.8" />
                  <circle cx="19" cy="12" r="1.8" />
                </svg>
              </button>

              {/* Lyric Time Offset Floating Popover */}
              {isLyricView && offsetPopoverOpen && renderOffsetPopover('right-0 top-12')}
            </div>
          </div>

          {/* Listen Together Live Banner — ALWAYS stays visible in Lyric Stage even when top/bottom chrome auto-hides! */}
          {ltConnected ? (
            <div className="relative z-20 flex justify-center mt-2">
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  openSheet('listenTogether');
                }}
                className="px-3 py-1.5 rounded-full liquid-glass border border-emerald-400/35 flex items-center gap-2 max-w-[92%] tap-spring-sm"
              >
                <div className="flex -space-x-1.5 shrink-0">
                  {ltMembers.slice(0, 2).map((m) => (
                    <span
                      key={m.clientId}
                      className="w-5 h-5 rounded-full border border-white/40 bg-gradient-to-br from-indigo-400 to-fuchsia-400 flex items-center justify-center text-[9px] font-bold text-white overflow-hidden"
                    >
                      {m.avatar ? <img src={m.avatar} alt={m.name} className="w-full h-full object-cover" /> : m.name.slice(0, 1)}
                    </span>
                  ))}
                </div>
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse shrink-0" />
                <span className="text-[11px] font-medium text-white/95 truncate">
                  {ltMembers.length >= 2
                    ? ltMembers.length === 2
                      ? `${ltMembers[0].name} 和 ${ltMembers[1].name} 正在一起听歌`
                      : `${ltMembers[0].name}、${ltMembers[1].name} 等 ${ltMembers.length} 人正在一起听歌`
                    : `${ltMembers[0]?.name || '你'} 正在房间 ${ltRoomCode} 等待好友一起听`}
                </span>
                <svg className="w-3 h-3 text-white/60 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
                </svg>
              </button>
            </div>
          ) : !isLyricView ? (
            <div className="stage-chrome flex justify-center mt-2">
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  openSheet('listenTogether');
                }}
                className="px-3.5 py-1.5 rounded-full liquid-glass border border-white/25 flex items-center gap-1.5 tap-spring-sm"
              >
                <span className="w-2 h-2 rounded-full bg-emerald-400 shadow-[0_0_6px_#34d399]" />
                <span className="text-[11px] font-medium text-white/90">一起听 · 邀请好友同步听歌</span>
                <svg className="w-3 h-3 text-white/60" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
                </svg>
              </button>
            </div>
          ) : null}

          {/* Center Stage Area — pointer-events-none in Lyric View so 3D Machi OrbitControls receives drag & pinch-zoom! */}
          <div
            className={`relative flex-1 flex flex-col justify-center my-2 overflow-hidden ${
              isLyricView ? 'pointer-events-none' : ''
            }`}
          >
            <div
              className={`flex flex-col items-center justify-center transition-all duration-500 ${
                isLyricView ? 'opacity-0 scale-90 pointer-events-none' : ''
              }`}
              style={{ transitionTimingFunction: 'var(--spring-smooth)' }}
            >
              <div onClick={() => setLyricView(true)} className="relative cursor-pointer group">
                <div
                  className="absolute -inset-7 rounded-full opacity-45 pointer-events-none"
                  style={{ background: 'radial-gradient(circle, var(--orb-1) 0%, transparent 68%)' }}
                />
                <div
                  className={`relative w-[244px] h-[244px] overflow-hidden shadow-[0_28px_60px_-15px_rgba(0,0,0,0.82)] transition-all duration-500 ${
                    vinylMode
                      ? `rounded-full border-[6px] border-white/25 vinyl-spinning ${isPlaying ? '' : 'vinyl-paused'}`
                      : 'rounded-[34px] border border-white/30'
                  }`}
                >
                  <ArtCover colors={track.colors} coverUrl={track.coverUrl} seed={currentIndex + 1} smoothTransition />
                </div>
              </div>

              <SpectrumBars />

              <div onClick={() => setLyricView(true)} className="mt-3 text-center px-3 cursor-pointer tap-spring">
                <div className="text-[14.5px] font-semibold text-white/95 tracking-wide line-clamp-1">{currentLine}</div>
                <div className="text-[12px] text-white/45 mt-1 truncate">{nextLine}</div>
              </div>
            </div>
          </div>

          {/* Bottom Controls: Compact Widescreen Dock in Landscape Lyric Stage vs Full Portrait Bars */}
          {isLyricView ? (
            isLandscapeLyricStage ? (
              <div
                onClick={(e) => {
                  e.stopPropagation();
                  scheduleAutoHide();
                }}
                className="stage-chrome relative z-20 px-3 py-2 rounded-2xl bg-black/35 backdrop-blur-2xl border border-white/15 flex items-center gap-3"
              >
                {/* Track Info */}
                <div className="min-w-0 w-[26%] flex items-center gap-2 shrink-0">
                  <div className="w-8 h-8 rounded-lg overflow-hidden border border-white/25 shrink-0">
                    <ArtCover colors={track.colors} coverUrl={track.coverUrl} seed={currentIndex + 1} />
                  </div>
                  <div className="min-w-0">
                    <div className="text-[12px] font-bold text-white truncate leading-tight">{track.title}</div>
                    <div className="text-[10px] text-white/60 truncate">{track.artist}</div>
                  </div>
                </div>

                {/* Transport + Inline Progress */}
                <div className="flex-1 min-w-0 flex items-center gap-2">
                  <div className="flex items-center gap-0.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => audioEngine.prev()}
                      className="w-8 h-8 rounded-full flex items-center justify-center text-white/85 tap-spring-sm"
                    >
                      <svg className="w-4 h-4" viewBox="0 0 24 24" fill="currentColor">
                        <path d="M6 6h2v12H6zm3.5 6l8.5 6V6z" />
                      </svg>
                    </button>
                    <button
                      type="button"
                      onClick={() => audioEngine.togglePlay()}
                      className="w-9 h-9 rounded-full liquid-glass-pill flex items-center justify-center tap-spring-sm"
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
                      type="button"
                      onClick={() => audioEngine.next()}
                      className="w-8 h-8 rounded-full flex items-center justify-center text-white/85 tap-spring-sm"
                    >
                      <svg className="w-4 h-4" viewBox="0 0 24 24" fill="currentColor">
                        <path d="M6 18l8.5-6L6 6v12zM16 6v12h2V6h-2z" />
                      </svg>
                    </button>
                  </div>
                  <span className="text-[10px] font-mono text-white/50 shrink-0">{formatTime(currentTime)}</span>
                  <input
                    type="range"
                    min="0"
                    max="100"
                    step="0.2"
                    value={pct}
                    onClick={(e) => e.stopPropagation()}
                    onChange={(e) => audioEngine.seekPercent(Number(e.target.value))}
                    className="flex-1 liquid-slider"
                  />
                  <span className="text-[10px] font-mono text-white/50 shrink-0">{formatTime(duration)}</span>
                </div>

                {/* Effect Picker + Subtitle + Match */}
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => setEffectPickerOpen(true)}
                    className="pl-1 pr-2.5 py-1 rounded-full bg-white/18 border border-white/25 flex items-center gap-1.5 tap-spring-sm"
                  >
                    <span className="w-5 h-5 rounded-md overflow-hidden border border-white/30 shrink-0 pointer-events-none">
                      <MiniPreviewCard id={activeNativeMode as typeof lyricStyle} />
                    </span>
                    <span className="text-[11px] font-bold text-white whitespace-nowrap">{activeStyleMeta.label}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      toggleStageSubtitle();
                      showToast(stageSubtitleEnabled ? '已隐藏舞台底部字幕' : '已开启舞台底部字幕');
                    }}
                    className={`px-2.5 py-1.5 rounded-full border text-[10.5px] font-semibold tap-spring-sm ${
                      stageSubtitleEnabled
                        ? 'bg-white/18 border-white/25 text-white'
                        : 'bg-black/35 border-white/15 text-white/60'
                    }`}
                  >
                    字幕
                  </button>
                  {(track.platform === 'BL' || !track.lyrics?.length) && (
                    <button
                      type="button"
                      onClick={() => setLyricMatchOpen(true)}
                      className="px-2.5 py-1.5 rounded-full bg-sky-500/25 border border-sky-300/45 text-[10.5px] font-semibold text-sky-100 tap-spring-sm"
                    >
                      匹配
                    </button>
                  )}
                </div>
              </div>
            ) : (
              <div
                onClick={(e) => {
                  e.stopPropagation();
                  scheduleAutoHide();
                }}
                className="stage-chrome relative z-20 space-y-3 pt-1"
              >
                {/* Collapsed Floating Effect Selector Pill + Quick Bottom Subtitle Toggle */}
                <div className="flex items-center justify-center gap-2">
                  <button
                    type="button"
                    onClick={() => setEffectPickerOpen(true)}
                    className="pl-1.5 pr-3.5 py-1.5 rounded-full bg-white/18 backdrop-blur-xl border border-white/30 shadow-[0_8px_24px_rgba(0,0,0,0.38)] flex items-center gap-2 tap-spring-sm"
                  >
                    <span className="w-6 h-6 rounded-lg overflow-hidden border border-white/30 shrink-0 pointer-events-none">
                      <MiniPreviewCard id={activeNativeMode as typeof lyricStyle} />
                    </span>
                    <span className="text-[12.5px] font-bold text-white tracking-wide">{activeStyleMeta.label}</span>
                    <svg className="w-3.5 h-3.5 text-white/80" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4">
                      <path strokeLinecap="round" strokeLinejoin="round" d="M5 15l7-7 7 7" />
                    </svg>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      toggleStageSubtitle();
                      showToast(stageSubtitleEnabled ? '已隐藏舞台底部字幕' : '已开启舞台底部字幕');
                    }}
                    className={`px-3 py-2 rounded-full backdrop-blur-xl border text-[11px] font-semibold shadow-[0_8px_24px_rgba(0,0,0,0.32)] tap-spring-sm ${
                      stageSubtitleEnabled
                        ? 'bg-white/18 border-white/30 text-white'
                        : 'bg-black/35 border-white/20 text-white/60'
                    }`}
                  >
                    字幕 {stageSubtitleEnabled ? '开' : '关'}
                  </button>
                  {(track.platform === 'BL' || !track.lyrics?.length) && (
                    <button
                      type="button"
                      onClick={() => setLyricMatchOpen(true)}
                      className="px-3 py-2 rounded-full backdrop-blur-xl bg-sky-500/25 border border-sky-300/45 text-[11px] font-semibold text-sky-100 shadow-[0_8px_24px_rgba(0,0,0,0.32)] tap-spring-sm"
                    >
                      匹配歌词
                    </button>
                  )}
                </div>
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0 flex-1 flex items-center gap-2">
                    <div className="w-8 h-8 rounded-xl overflow-hidden border border-white/25 shrink-0">
                      <ArtCover colors={track.colors} coverUrl={track.coverUrl} seed={currentIndex + 1} />
                    </div>
                    <div className="min-w-0">
                      <div className="text-[13px] font-bold text-white truncate leading-tight">{track.title}</div>
                      <div className="text-[10.5px] text-white/60 truncate flex items-center gap-1.5">
                        <span className="truncate">{track.artist}</span>
                        <span className="text-[9px] text-emerald-300/90 shrink-0">
                          {isResolving
                            ? track.platform === 'BL'
                              ? '· 加载B站音频...'
                              : '· 切源中...'
                            : `· ${track.platform === 'BL' ? 'B站纯音频' : track.resolvedBy || channelInfo.shortName}`}
                        </span>
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        audioEngine.prev();
                      }}
                      className="w-9 h-9 rounded-full flex items-center justify-center text-white/85 tap-spring-sm"
                    >
                      <svg className="w-5 h-5" viewBox="0 0 24 24" fill="currentColor">
                        <path d="M6 6h2v12H6zm3.5 6l8.5 6V6z" />
                      </svg>
                    </button>
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        audioEngine.togglePlay();
                      }}
                      className="w-11 h-11 rounded-full liquid-glass-pill flex items-center justify-center tap-spring-sm"
                    >
                      {isPlaying ? (
                        <svg className="w-5 h-5 text-white" viewBox="0 0 24 24" fill="currentColor">
                          <path d="M6 5h4v14H6zm8 0h4v14h-4z" />
                        </svg>
                      ) : (
                        <svg className="w-5 h-5 text-white translate-x-[1px]" viewBox="0 0 24 24" fill="currentColor">
                          <path d="M8 5v14l11-7z" />
                        </svg>
                      )}
                    </button>
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        audioEngine.next();
                      }}
                      className="w-9 h-9 rounded-full flex items-center justify-center text-white/85 tap-spring-sm"
                    >
                      <svg className="w-5 h-5" viewBox="0 0 24 24" fill="currentColor">
                        <path d="M6 18l8.5-6L6 6v12zM16 6v12h2V6h-2z" />
                      </svg>
                    </button>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-[10px] font-mono text-white/50 w-9">{formatTime(currentTime)}</span>
                  <input
                    type="range"
                    min="0"
                    max="100"
                    step="0.2"
                    value={pct}
                    onClick={(e) => e.stopPropagation()}
                    onChange={(e) => audioEngine.seekPercent(Number(e.target.value))}
                    className="flex-1 liquid-slider"
                  />
                  <span className="text-[10px] font-mono text-white/50 w-9 text-right">{formatTime(duration)}</span>
                </div>
              </div>
            )
          ) : (
            <div className="stage-chrome space-y-3.5">
              <div className="flex items-center justify-between gap-2.5">
                <div className="min-w-0 flex-1">
                  <h2 className="text-[20px] font-bold text-white truncate tracking-tight">{track.title}</h2>
                  <div className="flex items-center flex-wrap gap-1.5 mt-1">
                    <span className="text-[12.5px] text-white/70 truncate">{track.artist}</span>
                    {/* Interactive Quality Switcher Pill (supports auto-switching to a source that provides Hi-Res/FLAC) */}
                    <div className="relative">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setQualityPopoverOpen((v) => !v);
                        }}
                        className="px-2 py-0.5 rounded-full bg-amber-500/20 border border-amber-400/45 text-[9.5px] font-bold text-amber-200 flex items-center gap-0.5 tap-spring-sm"
                      >
                        <span>{track.quality || preferredQuality}</span>
                        <svg className="w-2.5 h-2.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
                          <path d="M7 10l5 5 5-5" />
                        </svg>
                      </button>
                      {qualityPopoverOpen && renderQualityPopover('left-0 bottom-7')}
                    </div>
                    <button
                      onClick={() => openSheet('quickSource')}
                      className="px-2 py-0.5 rounded-full bg-emerald-500/20 border border-emerald-400/40 text-[9.5px] font-semibold text-emerald-200 flex items-center gap-1 tap-spring-sm"
                    >
                      {isResolving && (
                        <span className="w-1.5 h-1.5 rounded-full bg-amber-300 animate-ping shrink-0" />
                      )}
                      <span>
                        {isResolving
                          ? track.platform === 'BL'
                            ? '加载B站音频...'
                            : '正在解析切源...'
                          : `${track.platform === 'BL' ? 'B站纯音频' : track.resolvedBy || channelInfo.shortName}`}
                      </span>
                      <svg className="w-2.5 h-2.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
                        <path d="M7 10l5 5 5-5" />
                      </svg>
                    </button>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    onClick={() => {
                      const nowLiked = toggleLike(track.id, track);
                      showToast(nowLiked ? '已收藏至融合红心库' : '已取消收藏');
                    }}
                    className="w-10 h-10 rounded-full liquid-glass flex items-center justify-center tap-spring-sm"
                    aria-label="喜欢"
                  >
                    <svg
                      className={`w-5 h-5 ${liked ? 'text-rose-400 fill-rose-400' : 'text-white/80'}`}
                      viewBox="0 0 24 24"
                      fill={liked ? 'currentColor' : 'none'}
                      stroke="currentColor"
                      strokeWidth="2"
                    >
                      <path d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z" />
                    </svg>
                  </button>
                  <button
                    onClick={() => openSheet('comments')}
                    className="w-10 h-10 rounded-full liquid-glass flex items-center justify-center relative tap-spring-sm"
                    aria-label="评论"
                  >
                    <svg className="w-[18px] h-[18px] text-white/85" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                      <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        d="M8 10h.01M12 10h.01M16 10h.01M21 12c0 4.418-4.03 8-9 8a9.863 9.863 0 01-4.255-.949L3 20l1.395-3.72C3.512 15.042 3 13.574 3 12c0-4.418 4.03-8 9-8s9 3.582 9 8z"
                      />
                    </svg>
                    <span className="absolute -top-1 -right-1 px-1 rounded-full bg-white/20 backdrop-blur text-[9px] font-semibold">
                      {commentCount ? commentCount : '99+'}
                    </span>
                  </button>
                </div>
              </div>

              {/* Progress Slider */}
              <div className="space-y-1.5">
                <input
                  type="range"
                  min="0"
                  max="100"
                  step="0.2"
                  value={pct}
                  onChange={(e) => audioEngine.seekPercent(Number(e.target.value))}
                  className="w-full liquid-slider"
                />
                <div className="flex justify-between text-[11px] font-mono text-white/55">
                  <span>{formatTime(currentTime)}</span>
                  <span>{formatTime(duration)}</span>
                </div>
              </div>

              {/* Playback Controls */}
              <div className="flex items-center justify-between px-1 pt-0.5">
                <button
                  onClick={() => {
                    const next = cyclePlayMode();
                    showToast(`播放模式：${['列表循环', '单曲循环', '心动随机'][next]}`);
                  }}
                  className="w-10 h-10 rounded-full flex items-center justify-center text-white/75 hover:text-white tap-spring-sm relative"
                  title="切换播放模式"
                >
                  <svg className="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M17 2l4 4-4 4" />
                    <path strokeLinecap="round" strokeLinejoin="round" d="M3 11v-1a4 4 0 014-4h14M7 22l-4-4 4-4" />
                    <path strokeLinecap="round" strokeLinejoin="round" d="M21 13v1a4 4 0 01-4 4H3" />
                  </svg>
                  {playMode === 1 && <span className="absolute text-[8px] font-bold text-sky-300 bottom-1.5">1</span>}
                  {playMode === 2 && <span className="absolute w-1.5 h-1.5 rounded-full bg-rose-400 top-1.5 right-1.5" />}
                </button>

                <button
                  onClick={() => audioEngine.prev()}
                  className="w-12 h-12 rounded-full flex items-center justify-center text-white tap-spring-sm"
                  aria-label="上一首"
                >
                  <svg className="w-7 h-7" viewBox="0 0 24 24" fill="currentColor">
                    <path d="M6 6h2v12H6zm3.5 6l8.5 6V6z" />
                  </svg>
                </button>

                <button
                  onClick={() => audioEngine.togglePlay()}
                  className="w-[66px] h-[66px] rounded-full liquid-glass-pill flex items-center justify-center shadow-[0_12px_36px_rgba(255,255,255,0.22)] tap-spring"
                  aria-label="播放/暂停"
                >
                  {isPlaying ? (
                    <svg className="w-7 h-7 text-white" viewBox="0 0 24 24" fill="currentColor">
                      <path d="M6 5h4v14H6zm8 0h4v14h-4z" />
                    </svg>
                  ) : (
                    <svg className="w-7 h-7 text-white translate-x-[2px]" viewBox="0 0 24 24" fill="currentColor">
                      <path d="M8 5v14l11-7z" />
                    </svg>
                  )}
                </button>

                <button
                  onClick={() => audioEngine.next()}
                  className="w-12 h-12 rounded-full flex items-center justify-center text-white tap-spring-sm"
                  aria-label="下一首"
                >
                  <svg className="w-7 h-7" viewBox="0 0 24 24" fill="currentColor">
                    <path d="M6 18l8.5-6L6 6v12zM16 6v12h2V6h-2z" />
                  </svg>
                </button>

                <button
                  onClick={() => openSheet('queue')}
                  className="w-10 h-10 rounded-full flex items-center justify-center text-white/75 hover:text-white tap-spring-sm"
                  title="播放队列"
                >
                  <svg className="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                    <path strokeLinecap="round" d="M4 7h12M4 12h16M4 17h10" />
                  </svg>
                </button>
              </div>
            </div>
          )}
        </>
      )}

      {/* Top-level Effect Gallery Sheet (mounted outside overflow-hidden center stage to prevent partial white clipping) */}
      <FoliaEffectPickerModal
        open={effectPickerOpen}
        isLandscape={isLandscapeActive}
        isCssRotated={isCssRotatedLandscape}
        activeStyle={activeNativeMode as typeof lyricStyle}
        lyricFontSize={lyricFontSize}
        onSelect={(st, toast) => {
          setLyricStyle(st);
          showToast(`歌词舞台：${toast}`);
        }}
        onAdjustFontSize={(delta) => {
          const next = adjustLyricFontSize(delta);
          showToast(`歌词字号：${next}px`);
        }}
        onOpenStageWallpaper={() => openSheet('stageWallpaper')}
        onClose={() => {
          setEffectPickerOpen(false);
          scheduleAutoHide();
        }}
      />
      {/* Auto-Matched BL Lyric Rhythm Confirmation Pill (non-blocking, one-tap confirm or align) */}
      {isFullPlayerOpen && autoMatchPrompt && autoMatchPrompt.trackId === track.id && (
        <div
          onClick={(e) => e.stopPropagation()}
          style={{ top: isLandscapeActive ? '12px' : 'calc(68px + var(--safe-top))' }}
          className="absolute left-4 right-4 z-[75] flex justify-center pointer-events-none"
        >
          <div className="pointer-events-auto max-w-[380px] w-full px-3 py-2 rounded-2xl bg-slate-900/88 backdrop-blur-xl border border-sky-300/35 shadow-[0_12px_32px_rgba(0,0,0,0.48)] flex items-center justify-between gap-2">
            <div className="min-w-0 flex-1">
              <div className="text-[11px] font-semibold text-sky-200 truncate">
                已自动匹配歌词 · 节奏能对上吗？
              </div>
              <div className="text-[10px] text-white/60 truncate mt-0.5">{autoMatchPrompt.label}</div>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={async () => {
                  await saveCustomLyricBinding(track.id, { confirmed: true });
                  setAutoMatchPrompt(null);
                  showToast('已确认歌词匹配，下次播放将自动生效');
                }}
                className="px-2.5 py-1.5 rounded-full bg-emerald-500/25 border border-emerald-400/45 text-[11px] font-bold text-emerald-100 tap-spring-sm"
                title="节奏没问题"
              >
                ✓ 对得上
              </button>
              <button
                type="button"
                onClick={() => {
                  setAutoMatchPrompt(null);
                  setLyricMatchInitialTab('align');
                  setLyricMatchOpen(true);
                }}
                className="px-2.5 py-1.5 rounded-full bg-amber-500/25 border border-amber-300/45 text-[11px] font-bold text-amber-100 tap-spring-sm"
              >
                手动对齐
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Online Lyric Matcher & One-Tap Clip Alignment Modal */}
      <LyricMatchModal
        open={lyricMatchOpen}
        track={track}
        lyricOffsetSec={lyricOffsetSec}
        initialTab={lyricMatchInitialTab}
        onChangeOffset={setLyricOffsetSec}
        onClose={() => {
          setLyricMatchOpen(false);
          setLyricMatchInitialTab(undefined);
          scheduleAutoHide();
        }}
      />
      </div>
    </section>
  );
};
