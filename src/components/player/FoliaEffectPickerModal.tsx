import React, { useEffect, useRef, useState } from 'react';
import { useRotatedScroll } from '../../core/useRotatedScroll';
import type { LyricStyle } from '../../types/music';

export interface FoliaStyleMeta {
  id: LyricStyle;
  label: string;
  en: string;
  toast: string;
}

export const FOLIA_STYLE_LIST: FoliaStyleMeta[] = [
  { id: 'hanabi', label: '花火', en: 'HANABI', toast: '花火 · Folia 原生 Pixi 烟火舞台' },
  { id: 'classic', label: '流光', en: 'CLASSIC', toast: '流光 · Folia 原生经典逐字柔光' },
  { id: 'cadenza', label: '心象', en: 'CADENZA', toast: '心象 · Folia 原生华彩错落星韵' },
  { id: 'fume', label: '浮名', en: 'FUME', toast: '浮名 · Folia 原生巨幅排印舞台' },
  { id: 'monet', label: '莫奈', en: 'MONET', toast: '莫奈 · Folia 原生印象派景深' },
  { id: 'lumiere', label: '绘光', en: 'LUMIÈRE', toast: '绘光 · Folia 原生体积光绘引擎' },
  { id: 'diorama', label: '镜台', en: 'DIORAMA', toast: '镜台 · Folia 原生 Three.js 景箱' },
  { id: 'partita', label: '云阶', en: 'PARTITA', toast: '云阶 · Folia 原生组曲素纸晕染' },
  { id: 'cappella', label: '群唱', en: 'CAPPELLA', toast: '群唱 · Folia 原生气泡对话舞台' },
  { id: 'pendolo', label: '时计', en: 'PENDOLO', toast: '时计 · Folia 原生 WebGL 齿轮机芯' },
  { id: 'sonnet', label: '商籁', en: 'SONNET', toast: '商籁 · Folia 原生十四行诗集' },
  { id: 'nebbia', label: '雾笺', en: 'NEBBIA', toast: '雾笺 · Folia 原生雨雾玻璃凝露' },
  { id: 'machi', label: '町景', en: 'MACHI', toast: '町景 · Folia 原生霓虹街景大屏' },
  { id: 'metaphor', label: '隐喻', en: 'METAPHOR', toast: '隐喻 · Folia 原生意象引力场' },
  { id: 'claddagh', label: '回环', en: 'CLADDAGH', toast: '回环 · Folia 原生圆环韵律轨迹' },
  { id: 'tempera', label: '凝彩', en: 'TEMPERA', toast: '凝彩 · Folia 原生蛋彩画层叠影' },
  { id: 'tilt', label: '倾诉', en: 'TILT', toast: '倾诉 · Folia 原生轻倾长句' },
  { id: 'tune', label: '调谐', en: 'TUNE', toast: '调谐 · Folia 原生声波频谱' },
  { id: 'still', label: '静止', en: 'STILL', toast: '静止 · Folia 原生极简纯享' },
];

interface FoliaEffectPickerModalProps {
  open: boolean;
  isLandscape?: boolean;
  isCssRotated?: boolean;
  activeStyle: LyricStyle;
  lyricFontSize: number;
  onSelect: (style: LyricStyle, toast: string) => void;
  onAdjustFontSize: (delta: number) => void;
  onOpenStageWallpaper: () => void;
  onClose: () => void;
}

export const MiniPreviewCard: React.FC<{ id: LyricStyle }> = React.memo(({ id }) => {
  switch (id) {
    case 'hanabi':
      return (
        <div className="w-full h-full relative overflow-hidden bg-gradient-to-b from-[#2b1038] via-[#3a1647] to-[#230c2e] flex items-center justify-center">
          {/* Filmstrip edge */}
          <div className="absolute left-0 inset-y-0 w-2 bg-violet-300/20 flex flex-col justify-around py-1">
            {[0, 1, 2, 3, 4, 5, 6].map((i) => (
              <span key={i} className="w-1.5 h-1.5 bg-[#1b0924] rounded-[1px] mx-auto" />
            ))}
          </div>
          {/* Concentric rings */}
          <div className="w-20 h-20 rounded-full border border-white/40 absolute" />
          <div className="w-14 h-14 rounded-full border border-fuchsia-300/50 absolute" />
          <div className="w-24 h-[1.5px] bg-gradient-to-r from-transparent via-pink-200 to-transparent absolute translate-y-4 shadow-[0_0_8px_#f9a8d4]" />
          {/* Colorful glowing badges */}
          <div className="relative z-10 flex items-center gap-0.5 px-1">
            {[
              { c: '雨', bg: 'from-amber-400 to-orange-500' },
              { c: '滴', bg: 'from-sky-400 to-indigo-500' },
              { c: '的', bg: 'from-fuchsia-400 to-purple-500' },
              { c: '距', bg: 'from-amber-300 to-rose-400' },
              { c: '离', bg: 'from-violet-400 to-fuchsia-500' },
            ].map((b, i) => (
              <span
                key={i}
                className={`w-[16px] h-[16px] rounded-full bg-gradient-to-br ${b.bg} text-[9px] font-black text-white flex items-center justify-center shadow-[0_0_8px_rgba(255,255,255,0.45)]`}
              >
                {b.c}
              </span>
            ))}
          </div>
        </div>
      );

    case 'classic':
      return (
        <div className="w-full h-full relative overflow-hidden bg-gradient-to-br from-[#4d382c] via-[#2b1f1a] to-[#5a4337] flex items-center justify-center">
          <div
            className="w-20 h-20 rounded-full absolute pointer-events-none"
            style={{ background: 'radial-gradient(circle, rgba(251,191,36,0.38) 0%, transparent 70%)' }}
          />
          <div className="relative z-10 flex items-baseline gap-1 text-white/75 text-[10px]">
            <span>我的</span>
            <span className="text-[18px] font-bold text-amber-100">泪</span>
            <span className="text-[8.5px] opacity-55">流</span>
          </div>
        </div>
      );

    case 'cadenza':
      return (
        <div className="w-full h-full relative overflow-hidden bg-gradient-to-br from-[#6a4835] via-[#2e201a] to-[#4a362c]">
          <span className="absolute top-6 left-4 text-[10px] text-white/80">你</span>
          <span className="absolute top-5 left-8 text-[11px] text-white/90">呼</span>
          <span
            className="absolute top-7 left-12 text-[15px] font-bold text-white"
            style={{ textShadow: '0 0 8px rgba(255,255,255,0.65)' }}
          >
            滴
          </span>
          <span className="absolute top-6 right-5 text-[10px] text-white/80">雨</span>
          <span className="absolute top-8 right-2 text-[9px] text-white/55">渗</span>
          <span className="absolute top-12 left-3 text-[9px] text-white/60">入</span>
          <span className="absolute top-11 left-7 text-[11px] text-white/85">像</span>
          <span className="absolute top-13 left-11 text-[9.5px] text-white/75">我</span>
          <span className="absolute top-12 right-6 text-[10.5px] text-amber-100">吸</span>
          <span className="absolute top-11 right-2 text-[11px] text-white/90">爱</span>
        </div>
      );

    case 'nebbia':
    case 'fume':
      return (
        <div className="w-full h-full relative overflow-hidden bg-gradient-to-b from-[#49372e] via-[#2d211b] to-[#3f2f27] flex flex-col justify-center px-1.5 leading-none select-none">
          <div className="text-[11px] font-black text-white/25 truncate">彩虹的美丽</div>
          <div className="text-[13px] font-black text-white/38 truncate mt-1">看到</div>
          <div className="text-[9.5px] font-bold text-amber-100/85 truncate mt-1.5">我爱上给我勇气的</div>
          <div className="text-[17px] font-black text-white text-right tracking-tight mt-0.5">冷冷的</div>
          <div className="text-[13px] font-bold text-white/80 truncate mt-0.5">(Rainie</div>
        </div>
      );

    case 'floating':
    case 'monet':
      return (
        <div className="w-full h-full relative overflow-hidden bg-gradient-to-br from-[#523d32] via-[#2a1f1a] to-[#473329] p-2 flex flex-col justify-between">
          <div>
            <div className="text-[9px] font-bold text-white/90 leading-none">雨爱</div>
            <div className="text-[6px] tracking-widest text-white/45 mt-0.5">MONET</div>
          </div>
          <div className="space-y-1 text-left">
            <div className="text-[6.5px] text-white/30 truncate">窗外的雨滴 一滴滴累积</div>
            <div className="text-[7px] text-white/45 truncate">屋内的湿气像储存爱你的记忆</div>
            <div className="text-[8px] font-bold text-white truncate">真希望雨能下不停</div>
            <div className="text-[6.5px] text-white/40 truncate">雨爱的秘密能一直延续</div>
          </div>
        </div>
      );

    case 'prism':
    case 'lumiere':
      return (
        <div className="w-full h-full relative overflow-hidden bg-[#17110e] flex flex-col items-center justify-center">
          <span className="absolute top-1.5 left-2 text-[9px] text-white/22">信</span>
          <span className="absolute top-2 right-2 text-[10px] text-white/22">看到</span>
          <span className="absolute bottom-2 left-3 text-[9px] text-white/18">爱</span>
          <span className="absolute bottom-2 right-3 text-[10px] text-white/18">记忆</span>
          <div className="w-full h-[2px] bg-gradient-to-r from-transparent via-amber-100/75 to-transparent absolute" />
          <div className="relative z-10 text-center leading-tight">
            <div
              className="text-[13px] font-black text-amber-50"
              style={{ textShadow: '0 0 8px rgba(255,235,200,0.85)' }}
            >
              彩虹的
            </div>
            <div
              className="text-[17px] font-black text-white"
              style={{ textShadow: '0 0 12px rgba(255,255,255,0.85)' }}
            >
              美丽
            </div>
          </div>
        </div>
      );

    case 'mindscape':
    case 'diorama':
      return (
        <div className="w-full h-full relative overflow-hidden bg-gradient-to-br from-[#3b2a22] via-[#1f1612] to-[#4a372e] flex items-center justify-center">
          {[
            'top-2 left-2 w-3.5 h-3.5 rotate-6',
            'top-3 left-9 w-3 h-3 -rotate-12',
            'top-2 right-3 w-4 h-4 rotate-12',
            'bottom-3 right-4 w-3 h-3 -rotate-6',
            'bottom-4 left-4 w-2.5 h-2.5 rotate-12',
          ].map((cls, i) => (
            <span
              key={i}
              className={`absolute ${cls} rounded-[3px] border border-white/25 bg-white/12`}
            />
          ))}
          <div className="relative z-10 text-[8px] font-semibold text-white/95 tracking-wide px-1 truncate">
            雨爱的秘密能一直延续
          </div>
        </div>
      );

    case 'partita':
    case 'tilt':
      return (
        <div className="w-full h-full relative overflow-hidden bg-gradient-to-br from-[#d9dfe6] via-[#eceff2] to-[#c7d2dc] flex flex-col items-center justify-center">
          <div
            className="w-14 h-14 rounded-full absolute translate-x-3 translate-y-2 pointer-events-none"
            style={{ background: 'radial-gradient(circle, rgba(14,165,233,0.48) 0%, transparent 72%)' }}
          />
          <div className="w-full h-[1px] bg-sky-400/45 absolute translate-y-3" />
          <div className="relative z-10 leading-tight text-slate-800">
            <div className="text-[11px] font-bold -translate-x-2">生命</div>
            <div className="text-[12px] font-black translate-x-2">
              宛如<span className="text-sky-600">静</span>
            </div>
          </div>
        </div>
      );

    case 'cappella':
      return (
        <div className="w-full h-full relative overflow-hidden bg-gradient-to-b from-[#6d5444] via-[#4a372c] to-[#7a5d4b] p-1.5 flex flex-col justify-center gap-1">
          <div className="flex items-center gap-1">
            <span className="w-2.5 h-2.5 rounded-full bg-amber-200/80 shrink-0" />
            <span className="px-1.5 py-0.5 rounded-full bg-amber-100/85 text-[6px] text-stone-800 truncate">
              我相信我将会看到
            </span>
          </div>
          <div className="flex items-center justify-end gap-1">
            <span className="px-1.5 py-0.5 rounded-full bg-amber-200/90 text-[6px] text-stone-900 font-semibold truncate">
              真希望雨能下不停
            </span>
            <span className="w-2.5 h-2.5 rounded-full bg-stone-800 shrink-0" />
          </div>
          <div className="flex items-center justify-end gap-1">
            <span className="px-1.5 py-0.5 rounded-full bg-amber-100/75 text-[6px] text-stone-800 truncate">
              彩虹的美丽
            </span>
            <span className="w-2.5 h-2.5 rounded-full bg-stone-800 shrink-0" />
          </div>
        </div>
      );

    case 'chrono':
    case 'pendolo':
    case 'claddagh':
      return (
        <div className="w-full h-full relative overflow-hidden bg-gradient-to-br from-[#d9cdb8] via-[#cbb99a] to-[#b59f7e] flex items-center justify-center">
          <div className="w-20 h-20 rounded-full border border-stone-700/35 absolute -left-5 top-1" />
          <div className="w-14 h-14 rounded-full border border-dashed border-stone-700/35 absolute -left-2 top-4" />
          <div className="relative z-10 text-right pl-6 pr-2 leading-snug text-stone-800">
            <div className="text-[9.5px] font-semibold">爱像是</div>
            <div className="text-[9.5px] font-semibold">一场小雨</div>
          </div>
        </div>
      );

    case 'sonnet':
    case 'tempera':
    case 'still':
      return (
        <div className="w-full h-full relative overflow-hidden bg-gradient-to-b from-[#4c2e1f] via-[#2c1911] to-[#3f2418] flex flex-col items-center justify-center px-2 text-center">
          <div className="text-[8px] text-amber-100/70 tracking-widest">编曲</div>
          <div className="text-[11px] font-serif italic text-amber-50 mt-0.5">Martin Tang</div>
          <div className="w-8 h-[1px] bg-amber-200/40 mt-1.5" />
        </div>
      );

    case 'machi':
    default:
      return (
        <div className="w-full h-full relative overflow-hidden bg-gradient-to-br from-[#cbb5b9] via-[#bfa7ac] to-[#a99196] flex flex-col items-end justify-center pr-2">
          <span className="absolute top-2 left-2 text-[14px] font-black text-stone-900/15 -rotate-12">又</span>
          <span className="absolute bottom-2 left-2 text-[13px] font-black text-stone-900/15 rotate-6">卡</span>
          <div className="relative z-10 text-right leading-tight text-stone-900">
            <div className="text-[11px] font-black">一遍</div>
            <div className="text-[15px] font-black tracking-tight">一遍</div>
          </div>
        </div>
      );
  }
});

export const FoliaEffectPickerModal: React.FC<FoliaEffectPickerModalProps> = React.memo(({
  open,
  isLandscape = false,
  isCssRotated = false,
  activeStyle,
  lyricFontSize,
  onSelect,
  onAdjustFontSize,
  onOpenStageWallpaper,
  onClose,
}) => {
  const [showTune, setShowTune] = useState(false);
  const scrollListRef = useRef<HTMLDivElement | null>(null);
  const selectedBtnRef = useRef<HTMLButtonElement | null>(null);
  const rotatedScrollHandlers = useRotatedScroll(open && isCssRotated, scrollListRef);

  // Smoothly scroll ONLY inside scrollListRef (never scrollIntoView which can fight rotated containers!)
  useEffect(() => {
    if (!open) return;
    const rafId = requestAnimationFrame(() => {
      const box = scrollListRef.current;
      const btn = selectedBtnRef.current;
      if (!box || !btn) return;
      const target = btn.offsetTop - box.clientHeight * 0.42 + btn.clientHeight * 0.5;
      box.scrollTop = Math.max(0, target);
    });
    return () => cancelAnimationFrame(rafId);
  }, [open, isLandscape]);

  if (!open) return null;

  return (
    <div
      onClick={(e) => {
        e.stopPropagation();
        onClose();
      }}
      className="absolute inset-0 z-[95] bg-black/58 flex items-end justify-center overflow-hidden"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          paddingBottom: isLandscape ? '10px' : 'calc(18px + var(--safe-bottom))',
        }}
        className={`${
          isLandscape
            ? 'w-[min(680px,94%)] h-[86%] max-h-[86%] rounded-t-[26px]'
            : 'w-full max-w-[430px] h-[78%] max-h-[78%] rounded-t-[32px]'
        } bg-[#f4f6f9] border-t border-white shadow-[0_-14px_40px_rgba(0,0,0,0.42)] flex flex-col overflow-hidden text-slate-900`}
      >
        {/* Drag handle */}
        <div className={`${isLandscape ? 'pt-2 pb-0.5' : 'pt-2.5 pb-1'} flex justify-center shrink-0`}>
          <div className="w-10 h-1 rounded-full bg-slate-400/45" />
        </div>

        {/* Header */}
        <div className={`px-5 ${isLandscape ? 'pt-0.5 pb-1.5' : 'pt-1 pb-3'} flex items-center justify-between shrink-0`}>
          {isLandscape ? (
            <button
              type="button"
              onClick={() => setShowTune((v) => !v)}
              className="px-3 py-1 rounded-full bg-sky-500/12 border border-sky-400/30 text-[12px] font-semibold text-sky-700 tap-spring-sm"
            >
              {showTune ? '收起调整' : '字号 / 壁纸'}
            </button>
          ) : (
            <div className="w-14" />
          )}
          <h3 className={`${isLandscape ? 'text-[14.5px]' : 'text-[16px]'} font-bold tracking-tight text-slate-900`}>
            歌词效果
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 rounded-full bg-white shadow-sm border border-slate-200/90 text-[12.5px] font-semibold text-slate-800 tap-spring-sm"
          >
            确定
          </button>
        </div>

        {/* Tune bar */}
        <div className={`px-4 ${isLandscape ? 'pb-1.5' : 'pb-2.5'} shrink-0`}>
          {!isLandscape && (
            <button
              type="button"
              onClick={() => setShowTune((v) => !v)}
              className="w-full flex items-center justify-between py-2 px-1 text-[13.5px] font-semibold text-sky-600"
            >
              <span>调整这个效果</span>
              <svg
                className={`w-4 h-4 text-slate-500 transition-transform ${showTune ? 'rotate-90' : ''}`}
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.2"
              >
                <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
              </svg>
            </button>
          )}

          {showTune && (
            <div className="mt-1 p-2.5 rounded-2xl bg-white/90 border border-slate-200/80 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <span className="text-[12px] font-medium text-slate-600">歌词字号</span>
                <button
                  type="button"
                  onClick={() => onAdjustFontSize(-2)}
                  className="w-8 h-7 rounded-full bg-slate-100 border border-slate-200 text-[11px] font-bold text-slate-800 tap-spring-sm"
                >
                  A-
                </button>
                <span className="text-[12px] font-mono font-semibold text-slate-800 w-9 text-center">
                  {lyricFontSize}px
                </span>
                <button
                  type="button"
                  onClick={() => onAdjustFontSize(2)}
                  className="w-8 h-7 rounded-full bg-slate-100 border border-slate-200 text-[11px] font-bold text-slate-800 tap-spring-sm"
                >
                  A+
                </button>
              </div>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenStageWallpaper();
                }}
                className="px-3 py-1.5 rounded-full bg-sky-500/12 border border-sky-400/35 text-[11.5px] font-semibold text-sky-700 tap-spring-sm shrink-0"
              >
                舞台壁纸
              </button>
            </div>
          )}
        </div>

        {/* Visual Effect Gallery Grid (percentage-height + rotated pointer scroll + GPU-light cards = locked 60fps!) */}
        <div
          ref={scrollListRef}
          {...rotatedScrollHandlers}
          className="flex-1 min-h-0 overflow-y-auto px-4 pb-5 overscroll-contain"
          style={{
            WebkitOverflowScrolling: 'touch',
            touchAction: isCssRotated ? 'none' : 'pan-y',
          }}
        >
          <div className={`grid ${isLandscape ? 'grid-cols-5 gap-x-2.5 gap-y-3' : 'grid-cols-3 gap-x-3 gap-y-4'}`}>
            {FOLIA_STYLE_LIST.map((item) => {
              const selected = activeStyle === item.id;
              return (
                <button
                  key={item.id}
                  ref={selected ? selectedBtnRef : null}
                  type="button"
                  onClick={() => onSelect(item.id, item.toast)}
                  className="flex flex-col items-center gap-1.5 group active:scale-95 transition-transform"
                  style={{ contain: 'layout style paint' }}
                >
                  <div
                    className={`w-full ${isLandscape ? 'aspect-[4/3]' : 'aspect-[3/4]'} rounded-[14px] overflow-hidden relative ${
                      selected
                        ? 'ring-[2.5px] ring-sky-500 shadow-[0_4px_12px_rgba(14,165,233,0.28)]'
                        : 'ring-1 ring-slate-300/80'
                    }`}
                  >
                    <MiniPreviewCard id={item.id} />
                    {selected && (
                      <span className="absolute top-1.5 right-1.5 w-5 h-5 rounded-full bg-sky-500 text-white flex items-center justify-center shadow">
                        <svg className="w-3 h-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3">
                          <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                        </svg>
                      </span>
                    )}
                  </div>
                  <span
                    className={`${isLandscape ? 'text-[11.5px]' : 'text-[12.5px]'} leading-tight ${
                      selected ? 'font-bold text-sky-600' : 'font-medium text-slate-700'
                    }`}
                  >
                    {item.label}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
});
