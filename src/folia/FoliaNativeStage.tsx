import React, { Component, useEffect, useMemo } from 'react';
import { motionValue } from 'framer-motion';
// Initialize folia-major i18n with Chinese locale before any visualizer mounts
import '@folia-runtime/i18n/config';
import VisualizerRenderer from '@folia-runtime/components/visualizer/VisualizerRenderer';
import {
  audioBands,
  audioPower,
  currentTime as foliaCurrentTime,
  lyricCurrentTime as foliaLyricTime,
} from '@folia-runtime/stores/motionSignals';
import type { LyricLine, LyricStyle } from '../types/music';
import { audioEngine } from '../core/audioEngine';

export interface NativeFoliaModeInfo {
  id: string;
  label: string;
  subtitle: string;
}

export const NATIVE_FOLIA_MODES: NativeFoliaModeInfo[] = [
  { id: 'hanabi', label: '花火', subtitle: 'Pixi 霓虹烟火' },
  { id: 'classic', label: '流光', subtitle: '经典逐字柔光' },
  { id: 'cadenza', label: '心象', subtitle: '华彩错落星韵' },
  { id: 'fume', label: '浮名', subtitle: '烟霭巨幅排印' },
  { id: 'monet', label: '莫奈', subtitle: '印象派景深扫光' },
  { id: 'lumiere', label: '绘光', subtitle: 'Pixi 体积光绘' },
  { id: 'diorama', label: '镜台', subtitle: '3D 景箱折射方阵' },
  { id: 'partita', label: '云阶', subtitle: '组曲素纸晕染' },
  { id: 'cappella', label: '群唱', subtitle: '气泡对话舞台' },
  { id: 'pendolo', label: '时计', subtitle: 'WebGL 天文机芯' },
  { id: 'sonnet', label: '商籁', subtitle: '十四行诗集剧幕' },
  { id: 'nebbia', label: '雾笺', subtitle: '雨雾玻璃凝露' },
  { id: 'machi', label: '町景', subtitle: '霓虹街景大屏' },
  { id: 'metaphor', label: '隐喻', subtitle: '意象引力对撞' },
  { id: 'claddagh', label: '回环', subtitle: '圆环韵律轨迹' },
  { id: 'tempera', label: '凝彩', subtitle: '蛋彩画层叠影' },
  { id: 'tilt', label: '倾诉', subtitle: '轻倾极简长句' },
  { id: 'tune', label: '调谐', subtitle: '声波频谱调音' },
  { id: 'still', label: '静止', subtitle: '极简省电纯享' },
];

/** Maps legacy TAMusic LyricStyle keys seamlessly to native folia-major VisualizerMode IDs */
export function resolveNativeFoliaMode(style: LyricStyle | string): string {
  switch (style) {
    case 'floating':
      return 'monet';
    case 'prism':
      return 'lumiere';
    case 'mindscape':
      return 'diorama';
    case 'chrono':
      return 'pendolo';
    default:
      return NATIVE_FOLIA_MODES.some((m) => m.id === style) ? style : 'monet';
  }
}

interface FoliaLine {
  words: Array<{ text: string; startTime: number; endTime: number }>;
  startTime: number;
  endTime: number;
  fullText: string;
  translation?: string;
}

function convertToFoliaLines(lyrics: LyricLine[], totalDuration: number): FoliaLine[] {
  const safeDur = Math.max(10, totalDuration || 240);
  if (!lyrics || lyrics.length === 0) {
    return [
      {
        startTime: 0,
        endTime: safeDur,
        fullText: '正在聆听无损声场',
        words: [{ text: '正在聆听无损声场', startTime: 0, endTime: safeDur }],
      },
    ];
  }

  return lyrics.map((line, i) => {
    const startTime = Math.max(0, Number(line.t) || 0);
    const nextStart = lyrics[i + 1]?.t;
    const endTime =
      typeof nextStart === 'number' && nextStart > startTime
        ? Math.min(nextStart, startTime + 14)
        : Math.max(startTime + 3.5, Math.min(safeDur, startTime + 8));

    if (line.words && line.words.length > 0) {
      return {
        startTime,
        endTime,
        fullText: line.text,
        translation: line.translation,
        words: line.words.map((w) => ({
          text: w.text,
          startTime: w.t,
          endTime: w.t + Math.max(0.08, w.d || 0.3),
        })),
      };
    }

    // Synthesize smooth word-level timing for standard LRC lines so every native Folia visualizer animates per-word
    const rawParts = line.text.match(/[A-Za-z0-9']+\s*|\s+|./gu) || [line.text];
    const nonEmpty = rawParts.filter((p) => p.length > 0);
    const step = Math.max(0.08, (endTime - startTime) / Math.max(1, nonEmpty.length));
    let cur = startTime;
    const words = nonEmpty.map((part) => {
      const s = cur;
      const e = Math.min(endTime, cur + step);
      cur = e;
      return { text: part, startTime: s, endTime: Math.max(s + 0.05, e) };
    });

    return {
      startTime,
      endTime,
      fullText: line.text,
      translation: line.translation,
      words,
    };
  });
}

class FoliaErrorBoundary extends Component<
  { mode: string; children: React.ReactNode },
  { hasError: boolean; errMsg: string }
> {
  constructor(props: { mode: string; children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, errMsg: '' };
  }
  static getDerivedStateFromError(error: unknown) {
    return { hasError: true, errMsg: error instanceof Error ? error.message : String(error) };
  }
  componentDidUpdate(prevProps: { mode: string }) {
    if (prevProps.mode !== this.props.mode && this.state.hasError) {
      this.setState({ hasError: false, errMsg: '' });
    }
  }
  render() {
    if (this.state.hasError) {
      return (
        <div className="flex-1 flex flex-col items-center justify-center px-6 text-center text-white/75 space-y-2">
          <div className="text-[14px] font-semibold">当前设备暂不支持此 WebGL 特效</div>
          <div className="text-[11px] text-white/50">请点击上方「✦ 歌词效果」切换其他 Folia 舞台模式</div>
        </div>
      );
    }
    return this.props.children;
  }
}

export interface FoliaNativeStageProps {
  lyrics: LyricLine[];
  liveTime: number;
  lyricOffsetSec?: number;
  duration: number;
  isPlaying: boolean;
  lyricStyle: LyricStyle;
  lyricFontSize: number;
  isFullPlayerOpen: boolean;
  isLyricView: boolean;
  trackId: string;
  trackTitle: string;
  trackArtist: string;
  trackAlbum: string;
  trackCoverUrl?: string;
  trackColors?: [string, string, string?];
  showSubtitle?: boolean;
  isChromeHidden?: boolean;
  onSeekLine: (sec: number) => void;
}

const staticMotionZero = motionValue(0);

export const FoliaNativeStage: React.FC<FoliaNativeStageProps> = ({
  lyrics,
  liveTime,
  lyricOffsetSec = 0,
  duration,
  isPlaying,
  lyricStyle,
  lyricFontSize,
  isFullPlayerOpen,
  isLyricView,
  trackId,
  trackTitle,
  trackArtist,
  trackAlbum,
  trackCoverUrl,
  trackColors = ['#6366f1', '#ec4899', '#06b6d4'],
  showSubtitle = true,
  isChromeHidden = false,
  onSeekLine,
}) => {
  const nativeMode = resolveNativeFoliaMode(lyricStyle);

  const foliaLines = useMemo(() => convertToFoliaLines(lyrics, duration), [lyrics, duration]);

  const effectiveTime = Math.max(0, liveTime + lyricOffsetSec);

  let currentLineIndex = 0;
  for (let i = 0; i < foliaLines.length; i++) {
    if (effectiveTime >= foliaLines[i].startTime) currentLineIndex = i;
  }

  // Drive native folia-major 60fps MotionValue signals directly from audioEngine
  useEffect(() => {
    foliaCurrentTime.set(effectiveTime);
    foliaLyricTime.set(effectiveTime);
  }, [effectiveTime]);

  useEffect(() => {
    if (!isFullPlayerOpen || !isLyricView) return;
    if (!isPlaying) {
      // Idle state (paused or Effect Picker open): set calm audio bands ONCE and stop 60fps RAF to free GPU/CPU for smooth modal scrolling!
      audioPower.set(0.06);
      audioBands.bass.set(0.05);
      audioBands.lowMid.set(0.05);
      audioBands.mid.set(0.05);
      audioBands.vocal.set(0.05);
      audioBands.treble.set(0.04);
      return;
    }
    let rafId = 0;
    const tick = (nowMs: number) => {
      const t = Math.max(0, audioEngine.getPreciseCurrentTime() + lyricOffsetSec);
      foliaCurrentTime.set(t);
      foliaLyricTime.set(t);

      const p = nowMs * 0.004;
      const bassVal = 0.32 + 0.24 * Math.sin(p * 1.9) ** 2;
      const midVal = 0.28 + 0.2 * Math.sin(p * 2.7 + 1.1) ** 2;
      const vocalVal = 0.36 + 0.22 * Math.sin(p * 3.3 + 2.2) ** 2;
      const trebleVal = 0.22 + 0.18 * Math.sin(p * 4.1 + 0.7) ** 2;
      audioPower.set((bassVal + vocalVal) * 0.5);
      audioBands.bass.set(bassVal);
      audioBands.lowMid.set((bassVal + midVal) * 0.5);
      audioBands.mid.set(midVal);
      audioBands.vocal.set(vocalVal);
      audioBands.treble.set(trebleVal);
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [isFullPlayerOpen, isLyricView, isPlaying, lyricOffsetSec]);

  const accentCol = trackColors[0] || '#38bdf8';
  const secondaryCol = trackColors[1] || '#f472b6';
  const theme = useMemo(
    () => ({
      name: 'TaoanMusic Dynamic',
      backgroundColor: '#0e111a',
      primaryColor: '#ffffff',
      accentColor: accentCol,
      secondaryColor: secondaryCol,
      fontStyle: 'sans' as const,
      animationIntensity: 'normal' as const,
    }),
    [accentCol, secondaryCol]
  );

  const fontScale = Math.max(0.75, Math.min(1.5, lyricFontSize / 20));

  const modeBackground = useMemo(() => {
    if (nativeMode === 'classic' || nativeMode === 'tilt') {
      return { mode: 'sora' as const };
    }
    if (nativeMode === 'cadenza' || nativeMode === 'metaphor') {
      return { mode: 'latent' as const };
    }
    if (nativeMode === 'partita') {
      return { mode: 'nomand' as const };
    }
    return { mode: 'monet' as const };
  }, [nativeMode]);

  const classicTuning = useMemo(
    () => ({
      enableWordRotation: false,
      breathingFloatMultiplier: 0.65,
      useLegacyLayout: false,
      wordSpacing: 0.72,
      avoidOverlap: true,
      handwriting: false,
    }),
    []
  );

  const cadenzaTuning = useMemo(
    () => ({
      render: { scale: 'global' as const, antialias: 'global' as const },
      fontScale: 1.16,
      widthRatio: 0.86,
      motionAmount: 1.55,
      glowIntensity: 1.45,
      beamIntensity: 0.92,
      handwriting: false,
    }),
    []
  );

  if (!isFullPlayerOpen || !isLyricView) {
    return null;
  }

  return (
    <div className="relative w-full h-full overflow-hidden">
      <FoliaErrorBoundary mode={nativeMode}>
        <VisualizerRenderer
          mode={nativeMode as any}
          animateStyleSwitch={true}
          currentTime={foliaLyricTime}
          duration={duration || 240}
          currentLineIndex={currentLineIndex}
          lines={foliaLines as any}
          theme={theme}
          subtitleTheme={theme}
          background={modeBackground as any}
          classicTuning={classicTuning}
          cadenzaTuning={cadenzaTuning}
          isDaylight={false}
          audioPower={isPlaying ? audioPower : staticMotionZero}
          audioBands={audioBands}
          showText={true}
          songTitle={trackTitle}
          songArtist={trackArtist}
          songAlbum={trackAlbum}
          coverUrl={trackCoverUrl || null}
          seed={trackId || trackTitle || 'tananmusic'}
          paused={!isPlaying}
          lyricsFontScale={fontScale}
          subtitleFontScale={1}
          hideTranslationSubtitle={!showSubtitle}
          showSubtitleTranslation={showSubtitle}
          onLyricLineSeek={onSeekLine}
          isPlayerChromeHidden={isChromeHidden}
        />
      </FoliaErrorBoundary>
    </div>
  );
};
