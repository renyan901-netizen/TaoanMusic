import React, { useMemo } from 'react';
import { Music2 } from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { usePlayerStore } from '../store/usePlayerStore';
import { formatTime } from '../core/presets';
import type { UnifiedTrack } from '../types/music';

export interface TvVinylMaterial {
  id: string;
  label: string;
  discBg: (c0: string, c1: string, c2: string) => string;
  grooveStroke: string;
  rimColor: string;
}

export const TV_VINYL_MATERIALS: TvVinylMaterial[] = [
  {
    id: 'cover',
    label: '随封面彩胶',
    discBg: (c0, c1, c2) =>
      `radial-gradient(circle at 32% 28%, rgba(255,255,255,0.28) 0%, transparent 45%), radial-gradient(circle at 74% 72%, ${c2}cc 0%, transparent 58%), linear-gradient(135deg, ${c0} 0%, ${c1} 58%, ${c2} 100%)`,
    grooveStroke: 'rgba(255,255,255,0.34)',
    rimColor: 'rgba(255,255,255,0.45)',
  },
  {
    id: 'obsidian',
    label: '曜石黑胶',
    discBg: () =>
      'radial-gradient(circle at 32% 28%, rgba(255,255,255,0.14) 0%, rgba(20,23,30,0.96) 46%, rgba(8,10,15,1) 100%)',
    grooveStroke: 'rgba(255,255,255,0.26)',
    rimColor: 'rgba(255,255,255,0.26)',
  },
  {
    id: 'frost',
    label: '冰透白胶',
    discBg: () =>
      'radial-gradient(circle at 32% 26%, rgba(255,255,255,0.96) 0%, rgba(226,232,240,0.88) 54%, rgba(190,202,218,0.84) 100%)',
    grooveStroke: 'rgba(15,23,42,0.18)',
    rimColor: 'rgba(255,255,255,0.75)',
  },
  {
    id: 'amber',
    label: '琥珀金胶',
    discBg: () =>
      'radial-gradient(circle at 32% 28%, rgba(254,243,199,0.75) 0%, rgba(245,158,11,0.88) 50%, rgba(146,64,14,0.95) 100%)',
    grooveStroke: 'rgba(255,251,235,0.36)',
    rimColor: 'rgba(253,230,138,0.6)',
  },
  {
    id: 'sapphire',
    label: '宝石蓝紫',
    discBg: () =>
      'radial-gradient(circle at 30% 26%, rgba(199,210,254,0.58) 0%, rgba(99,102,241,0.85) 48%, rgba(30,27,75,0.96) 100%)',
    grooveStroke: 'rgba(224,231,255,0.34)',
    rimColor: 'rgba(199,210,254,0.5)',
  },
  {
    id: 'marble',
    label: '流彩晕染',
    discBg: (c0, c1, c2) =>
      `radial-gradient(circle at 28% 28%, rgba(244,114,182,0.75) 0%, transparent 48%), radial-gradient(circle at 74% 68%, rgba(56,189,248,0.75) 0%, transparent 52%), linear-gradient(135deg, ${c0} 0%, ${c1} 52%, ${c2} 100%)`,
    grooveStroke: 'rgba(255,255,255,0.32)',
    rimColor: 'rgba(255,255,255,0.5)',
  },
];

// Lightweight concentric LP grooves (16 vector rings = super crisp + 60fps on weak TV/projector GPUs)
const TV_GROOVE_RADII = [46, 50, 54, 58, 63, 67, 71, 76, 80, 84, 88, 92, 95];

function trimLabel(text: string, max: number): string {
  const s = (text || '').trim();
  return s.length <= max ? s : `${s.slice(0, max - 1)}…`;
}

// Isolated progress bar subscriber so the spinning turntable NEVER re-renders on timeupdate!
const TvVinylProgressBar: React.FC = React.memo(() => {
  const { currentTime, duration } = usePlayerStore(
    useShallow((s) => ({ currentTime: s.currentTime, duration: s.duration }))
  );
  const pct = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;
  return (
    <div style={{ width: '100%', maxWidth: 680, display: 'flex', alignItems: 'center', marginTop: 18 }}>
      <span style={{ fontSize: 12, fontFamily: 'monospace', color: 'rgba(255,255,255,0.62)', width: 44, textAlign: 'right', marginRight: 12 }}>
        {formatTime(currentTime)}
      </span>
      <div style={{ flex: 1, height: 4, borderRadius: 99, background: 'rgba(255,255,255,0.18)', overflow: 'hidden' }}>
        <div
          style={{
            width: `${pct}%`,
            height: '100%',
            borderRadius: 99,
            background: 'linear-gradient(90deg, #ffb699 0%, #ff7f66 100%)',
          }}
        />
      </div>
      <span style={{ fontSize: 12, fontFamily: 'monospace', color: 'rgba(255,255,255,0.62)', width: 44, marginLeft: 12 }}>
        {formatTime(duration)}
      </span>
    </div>
  );
});

// Isolated classical serif poetic lyrics pane (zero re-render cost on turntable!)
const TvVinylLyricPane: React.FC<{ lyrics: { t: number; text: string }[]; offsetSec: number; artist: string }> = React.memo(
  ({ lyrics, offsetSec, artist }) => {
    const currentTime = usePlayerStore((s) => s.currentTime);
    const activeIdx = useMemo(() => {
      const t = currentTime + offsetSec;
      let idx = -1;
      for (let i = 0; i < lyrics.length; i += 1) {
        if (t >= lyrics[i].t) idx = i;
        else break;
      }
      return idx;
    }, [lyrics, currentTime, offsetSec]);

    const serifFont = '"Songti SC", "Noto Serif SC", "STSong", "Georgia", serif';

    if (!lyrics.length) {
      return (
        <div style={{ fontFamily: serifFont, color: 'rgba(255,255,255,0.68)', fontSize: 22, letterSpacing: '0.08em' }}>
          正在聆听无损声场 · 按「搜改歌词」可手动匹配
        </div>
      );
    }

    const start = Math.max(0, activeIdx - 2);
    const end = Math.max(5, activeIdx + 4);
    return (
      <div style={{ display: 'flex', flexDirection: 'column', fontFamily: serifFont }}>
        <div
          style={{
            fontSize: 11,
            letterSpacing: '0.24em',
            color: 'rgba(255,255,255,0.42)',
            marginBottom: 18,
            fontFamily: 'sans-serif',
          }}
        >
          ◇ {artist || 'TAOAN VINYL'}
        </div>
        {lyrics.slice(start, end).map((line, i) => {
          const realIdx = start + i;
          const isAct = realIdx === activeIdx;
          const dist = Math.abs(realIdx - activeIdx);
          return (
            <div
              key={`${line.t}_${realIdx}`}
              style={{
                fontSize: isAct ? 30 : dist === 1 ? 20 : 17,
                fontWeight: isAct ? 600 : 400,
                color: isAct
                  ? 'rgba(255,255,255,0.98)'
                  : dist === 1
                  ? 'rgba(255,255,255,0.48)'
                  : 'rgba(255,255,255,0.28)',
                letterSpacing: isAct ? '0.1em' : '0.06em',
                lineHeight: 1.55,
                marginBottom: isAct ? 18 : 12,
                textShadow: isAct ? '0 3px 18px rgba(0,0,0,0.45)' : 'none',
              }}
            >
              {line.text}
            </div>
          );
        })}
      </div>
    );
  }
);

export interface TvColoredVinylViewProps {
  track: UnifiedTrack | undefined;
  isPlaying: boolean;
  lyrics: { t: number; text: string }[];
  lyricOffsetSec: number;
  materialIdx: number;
  barIdx: number;
  onPrev: () => void;
  onTogglePlay: () => void;
  onNext: () => void;
  onCycleMaterial: () => void;
  onAdjustOffset: (delta: number) => void;
  onOpenLyricSearch: () => void;
  onSwitchClassic: () => void;
}

export const TvColoredVinylView: React.FC<TvColoredVinylViewProps> = ({
  track,
  isPlaying,
  lyrics,
  lyricOffsetSec,
  materialIdx,
  barIdx,
  onPrev,
  onTogglePlay,
  onNext,
  onCycleMaterial,
  onAdjustOffset,
  onOpenLyricSearch,
  onSwitchClassic,
}) => {
  const mat = TV_VINYL_MATERIALS[materialIdx % TV_VINYL_MATERIALS.length] || TV_VINYL_MATERIALS[0];
  const c0 = track?.colors?.[0] || '#2c3e6b';
  const c1 = track?.colors?.[1] || '#1a2542';
  const c2 = track?.colors?.[2] || '#0b111f';

  const sleeveSize = 292;
  const discSize = 282;
  const discOverlap = 90;
  const heroTotalW = sleeveSize + discSize - discOverlap;
  const labelSize = 100;
  const tonearmLen = 162;

  const btnStyle = (active: boolean, accent = false): React.CSSProperties => ({
    padding: accent ? '10px 22px' : '10px 16px',
    marginRight: 10,
    borderRadius: 999,
    border: active
      ? '2.5px solid #ffb699'
      : accent
      ? '1px solid rgba(255,155,125,0.55)'
      : '1px solid rgba(255,255,255,0.2)',
    backgroundColor: active
      ? '#ff7f66'
      : accent
      ? 'rgba(255,127,102,0.28)'
      : 'rgba(15,23,42,0.48)',
    color: '#ffffff',
    fontSize: 13.5,
    fontWeight: active || accent ? 700 : 600,
    cursor: 'pointer',
    boxShadow: active ? '0 0 0 4px rgba(255,140,114,0.32), 0 8px 24px rgba(0,0,0,0.4)' : 'none',
  });

  return (
    <div
      style={{
        position: 'fixed',
        top: 0,
        right: 0,
        bottom: 0,
        left: 0,
        zIndex: 80,
        background: `radial-gradient(ellipse at 26% 32%, ${c0} 0%, ${c1} 48%, ${c2} 100%)`,
        color: '#ffffff',
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'space-between',
        padding: '30px 56px 28px',
        boxSizing: 'border-box',
        overflow: 'hidden',
      }}
    >
      {/* Subtle dark vignette overlay (pure gradient, zero blur cost) */}
      <div
        style={{
          position: 'absolute',
          top: 0,
          right: 0,
          bottom: 0,
          left: 0,
          pointerEvents: 'none',
          background:
            'radial-gradient(circle at 55% 45%, rgba(255,255,255,0.06) 0%, rgba(6,10,20,0.36) 62%, rgba(4,7,14,0.72) 100%)',
        }}
      />

      {/* Top Header: Song Title + Material Tag */}
      <div
        style={{
          position: 'relative',
          zIndex: 2,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
        }}
      >
        <div style={{ minWidth: 0, flex: 1, marginRight: 20 }}>
          <div
            style={{
              fontSize: 24,
              fontWeight: 700,
              color: '#ffffff',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
            }}
          >
            {track?.title || '暂未播放'}
          </div>
          <div style={{ fontSize: 13.5, color: 'rgba(255,255,255,0.64)', marginTop: 3 }}>
            {track?.artist || 'Taoan 彩胶唱片机'}
          </div>
        </div>
        <div
          style={{
            padding: '6px 14px',
            borderRadius: 999,
            background: 'rgba(15,23,42,0.45)',
            border: '1px solid rgba(255,255,255,0.18)',
            fontSize: 12.5,
            color: '#ffd7ca',
            fontWeight: 600,
            flexShrink: 0,
          }}
        >
          彩胶模式 · {mat.label}
        </div>
      </div>

      {/* Main Split Stage: Left Vinyl Turntable + Right Classical Serif Lyrics */}
      <div
        style={{
          position: 'relative',
          zIndex: 2,
          flex: 1,
          minHeight: 0,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        {/* Left: Physical Cardboard Sleeve + Translucent Colored LP + Mechanical Tonearm */}
        <div
          style={{
            position: 'relative',
            width: heroTotalW,
            height: sleeveSize,
            flexShrink: 0,
            marginRight: 52,
          }}
        >
          {/* Vinyl Disc (slides gently out when playing) */}
          <div
            style={{
              position: 'absolute',
              right: 0,
              top: Math.round((sleeveSize - discSize) / 2),
              width: discSize,
              height: discSize,
              transform: isPlaying ? 'translate3d(10px, 0, 0)' : 'translate3d(0, 0, 0)',
              transition: 'transform 560ms ease-out',
            }}
          >
            {/* Outer Disc Shell */}
            <div
              style={{
                position: 'relative',
                width: '100%',
                height: '100%',
                borderRadius: '50%',
                overflow: 'hidden',
                border: `1.5px solid ${mat.rimColor}`,
                boxShadow: '0 22px 48px rgba(0,0,0,0.58)',
              }}
            >
              {/* Spinning Vinyl Polymer + Lightweight SVG Grooves + Paper Center Label */}
              <div
                className={`vinyl-disc-spin ${isPlaying ? '' : 'vinyl-paused'}`}
                style={{
                  position: 'absolute',
                  top: 0,
                  right: 0,
                  bottom: 0,
                  left: 0,
                  borderRadius: '50%',
                  background: mat.discBg(c0, c1, c2),
                  willChange: 'transform',
                }}
              >
                <svg
                  viewBox="0 0 200 200"
                  style={{ position: 'absolute', top: 0, left: 0, width: '100%', height: '100%', pointerEvents: 'none' }}
                >
                  <g fill="none" stroke={mat.grooveStroke} opacity="0.56">
                    {TV_GROOVE_RADII.map((r, idx) => (
                      <circle
                        key={r}
                        cx="100"
                        cy="100"
                        r={r}
                        strokeWidth={idx % 3 === 0 ? '0.65' : '0.4'}
                      />
                    ))}
                  </g>
                  <circle cx="100" cy="100" r="97.5" fill="none" stroke="rgba(255,255,255,0.28)" strokeWidth="1" />
                </svg>

                {/* Archival Matte Center Paper Label */}
                <div
                  style={{
                    position: 'absolute',
                    left: '50%',
                    top: '50%',
                    width: labelSize,
                    height: labelSize,
                    marginLeft: -labelSize / 2,
                    marginTop: -labelSize / 2,
                    borderRadius: '50%',
                    background: 'radial-gradient(circle at 35% 32%, #ffffff 0%, #f1f5f9 65%, #e2e8f0 100%)',
                    boxShadow: 'inset 0 0 0 1px rgba(0,0,0,0.16), 0 3px 10px rgba(0,0,0,0.28)',
                    overflow: 'hidden',
                  }}
                >
                  <svg viewBox="0 0 120 120" style={{ width: '100%', height: '100%' }}>
                    <defs>
                      <path id="tv-vinyl-top-arc" d="M 22,60 A 38,38 0 0,1 98,60" />
                      <path id="tv-vinyl-bot-arc" d="M 98,60 A 38,38 0 0,1 22,60" />
                    </defs>
                    <circle cx="60" cy="60" r="54" fill="none" stroke={c0} strokeOpacity="0.38" strokeWidth="1.4" />
                    <text fill="#1e293b" fontSize="9" fontWeight="700">
                      <textPath href="#tv-vinyl-top-arc" startOffset="50%" textAnchor="middle">
                        {trimLabel(track?.title || 'Taoan', 14)}
                      </textPath>
                    </text>
                    <text fill="#64748b" fontSize="7.5" fontWeight="600">
                      <textPath href="#tv-vinyl-bot-arc" startOffset="50%" textAnchor="middle">
                        {trimLabel(track?.artist || 'LP', 14)}
                      </textPath>
                    </text>
                    <text x="60" y="45" textAnchor="middle" fill="#94a3b8" fontSize="5.4" fontWeight="700">
                      33⅓ RPM · STEREO
                    </text>
                    <circle cx="60" cy="60" r="7" fill="#cbd5e1" />
                    <circle cx="60" cy="60" r="4.5" fill="#0f172a" />
                  </svg>
                </div>
              </div>

              {/* Fixed Studio Specular Sheen (Chrome-66 safe linear + radial gradient, zero conic-gradient!) */}
              <div
                style={{
                  position: 'absolute',
                  top: 0,
                  right: 0,
                  bottom: 0,
                  left: 0,
                  borderRadius: '50%',
                  pointerEvents: 'none',
                  background:
                    'linear-gradient(128deg, rgba(255,255,255,0.34) 0%, transparent 32%, transparent 66%, rgba(255,255,255,0.22) 100%)',
                }}
              />
            </div>

            {/* Precision Mechanical Tonearm */}
            <div
              style={{
                position: 'absolute',
                top: 6,
                right: 6,
                width: 24,
                height: 24,
                borderRadius: '50%',
                background: 'linear-gradient(135deg, #ffffff 0%, #cbd5e1 60%, #94a3b8 100%)',
                boxShadow: '0 4px 12px rgba(0,0,0,0.48)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                zIndex: 4,
              }}
            >
              <div style={{ width: 10, height: 10, borderRadius: '50%', background: '#0f172a' }} />
              <div
                style={{
                  position: 'absolute',
                  left: '50%',
                  top: '50%',
                  width: 4,
                  height: tonearmLen,
                  marginLeft: -2,
                  transformOrigin: '50% 0px',
                  transform: isPlaying ? 'rotate(23deg)' : 'rotate(2deg)',
                  transition: 'transform 560ms ease-out',
                  pointerEvents: 'none',
                }}
              >
                <div
                  style={{
                    width: 3,
                    height: '100%',
                    margin: '0 auto',
                    borderRadius: 99,
                    background: 'linear-gradient(90deg, #cbd5e1 0%, #ffffff 50%, #94a3b8 100%)',
                  }}
                />
                <div
                  style={{
                    position: 'absolute',
                    left: '50%',
                    bottom: -10,
                    width: 11,
                    height: 24,
                    marginLeft: -5.5,
                    borderRadius: 3,
                    background: '#1e222d',
                    border: '1px solid rgba(255,255,255,0.28)',
                    transform: 'rotate(11deg)',
                  }}
                />
              </div>
            </div>
          </div>

          {/* Physical Cardboard Album Sleeve (Left foreground) */}
          <div
            style={{
              position: 'relative',
              zIndex: 3,
              width: sleeveSize,
              height: sleeveSize,
              borderRadius: 8,
              overflow: 'hidden',
              background: '#1e293b',
              boxShadow: '18px 22px 44px rgba(0,0,0,0.6), 0 0 0 1px rgba(255,255,255,0.18)',
            }}
          >
            {track?.coverUrl ? (
              <img
                src={track.coverUrl}
                alt=""
                style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
              />
            ) : (
              <div
                style={{
                  width: '100%',
                  height: '100%',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  background: `linear-gradient(135deg, ${c0}, ${c1})`,
                }}
              >
                <Music2 size={72} color="rgba(255,255,255,0.75)" />
              </div>
            )}
            {/* Spine crease + right sleeve opening shadow */}
            <div
              style={{
                position: 'absolute',
                top: 0,
                bottom: 0,
                left: 0,
                width: 10,
                background: 'linear-gradient(90deg, rgba(255,255,255,0.24) 0%, rgba(0,0,0,0.24) 52%, transparent 100%)',
                pointerEvents: 'none',
              }}
            />
            <div
              style={{
                position: 'absolute',
                top: 0,
                bottom: 0,
                right: 0,
                width: 14,
                background: 'linear-gradient(270deg, rgba(0,0,0,0.38) 0%, transparent 100%)',
                pointerEvents: 'none',
              }}
            />
          </div>
        </div>

        {/* Right: Delicate Hairline + Classical Serif Lyrics */}
        <div
          style={{
            width: 1,
            height: 220,
            marginRight: 36,
            flexShrink: 0,
            background:
              'linear-gradient(180deg, transparent 0%, rgba(255,255,255,0.28) 28%, rgba(255,255,255,0.28) 72%, transparent 100%)',
          }}
        />
        <div style={{ flex: 1, minWidth: 0, maxWidth: 520 }}>
          <TvVinylLyricPane lyrics={lyrics} offsetSec={lyricOffsetSec} artist={track?.artist || ''} />
        </div>
      </div>

      {/* Bottom Progress + Remote D-Pad Control Dock */}
      <div style={{ position: 'relative', zIndex: 2, display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
        <TvVinylProgressBar />

        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', flexWrap: 'wrap', marginTop: 18 }}>
          <button type="button" onClick={onPrev} style={btnStyle(barIdx === 0)}>
            上一首
          </button>
          <button type="button" onClick={onTogglePlay} style={btnStyle(barIdx === 1, true)}>
            {isPlaying ? '暂停播放' : '开始播放'}
          </button>
          <button type="button" onClick={onNext} style={btnStyle(barIdx === 2)}>
            下一首
          </button>
          <button type="button" onClick={onCycleMaterial} style={btnStyle(barIdx === 3)}>
            换彩胶 · {mat.label}
          </button>
          <button type="button" onClick={() => onAdjustOffset(-0.5)} style={btnStyle(barIdx === 4)}>
            慢 0.5s
          </button>
          <button type="button" onClick={() => onAdjustOffset(0.5)} style={btnStyle(barIdx === 5)}>
            快 0.5s
          </button>
          <button type="button" onClick={onOpenLyricSearch} style={btnStyle(barIdx === 6)}>
            搜改歌词
          </button>
          <button type="button" onClick={onSwitchClassic} style={{ ...btnStyle(barIdx === 7), marginRight: 0 }}>
            切经典歌词
          </button>
        </div>

        <div style={{ fontSize: 12, color: 'rgba(255,255,255,0.48)', marginTop: 10 }}>
          当前歌词偏移：{lyricOffsetSec > 0 ? `+${lyricOffsetSec}` : lyricOffsetSec}s · 遥控器左右选按钮 · 确认执行 · 返回退出
        </div>
      </div>
    </div>
  );
};
