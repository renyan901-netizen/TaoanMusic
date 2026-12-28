import React, { useEffect, useState } from 'react';
import { APP_NAME, APP_VERSION } from '../../core/presets';
import { useThemeStore } from '../../store/useThemeStore';

export const LaunchSplash: React.FC = () => {
  // Freeze splash tone at mount (already synchronously hydrated via localStorage) so it never flips light↔dark mid-splash
  const [isLight] = useState(() => useThemeStore.getState().aiThemeId === 'pure_white');
  const [phase, setPhase] = useState<'enter' | 'exit' | 'done'>('enter');
  const [animReady, setAnimReady] = useState(false);

  useEffect(() => {
    let raf2 = 0;
    let exitTimer: ReturnType<typeof setTimeout> | null = null;
    let doneTimer: ReturnType<typeof setTimeout> | null = null;
    const raf1 = requestAnimationFrame(() => {
      raf2 = requestAnimationFrame(() => {
        setAnimReady(true);
        exitTimer = setTimeout(() => setPhase('exit'), 1650);
        doneTimer = setTimeout(() => setPhase('done'), 2050);
      });
    });
    return () => {
      cancelAnimationFrame(raf1);
      if (raf2) cancelAnimationFrame(raf2);
      if (exitTimer) clearTimeout(exitTimer);
      if (doneTimer) clearTimeout(doneTimer);
    };
  }, []);

  if (phase === 'done') return null;

  return (
    <div
      className={`fixed inset-0 z-[120] flex flex-col items-center justify-center overflow-hidden select-none transition-opacity duration-300 ease-out ${
        phase === 'exit' ? 'opacity-0 pointer-events-none' : 'opacity-100'
      }`}
      style={{
        willChange: 'opacity',
        background: isLight
          ? 'radial-gradient(circle at 50% 38%, #faf8f3 0%, #f3f1ec 58%, #e9e4db 100%)'
          : 'radial-gradient(circle at 50% 38%, #1a1c24 0%, #111216 62%, #0b0c10 100%)',
      }}
    >
      {/* Subtle Studio Ambient Glow */}
      <div className="splash-aurora-blob splash-blob-cyan" />
      <div className="splash-aurora-blob splash-blob-peach" />

      {/* Center Logo Stage — visible immediately on frame 0 to prevent blank-screen flash after native splash */}
      <div className="relative flex items-center justify-center">
        {/* Subtle Expanding Soundwave Ripples */}
        <div
          className={`${animReady ? 'splash-ripple splash-ripple-1' : 'hidden'} ${
            isLight ? 'border-stone-400/30' : 'border-white/20'
          }`}
        />
        <div
          className={`${animReady ? 'splash-ripple splash-ripple-2' : 'hidden'} ${
            isLight ? 'border-stone-400/18' : 'border-white/12'
          }`}
        />

        {/* Refined Studio Logo Card with Subtle Sheen */}
        <div
          className={`splash-logo-card relative w-[112px] h-[112px] rounded-[28px] overflow-hidden ${
            isLight
              ? 'border border-stone-900/10 shadow-[0_20px_48px_-16px_rgba(28,25,23,0.18)]'
              : 'border border-white/18 shadow-[0_24px_56px_-14px_rgba(0,0,0,0.65)]'
          }`}
        >
          <img
            src="/app-icon.png"
            alt={APP_NAME}
            loading="eager"
            decoding="sync"
            className="w-full h-full object-cover"
          />
          {/* Diagonal Crystal Specular Light Sweep */}
          {animReady && <div className="splash-sheen-sweep" />}
        </div>
      </div>

      {/* Brand Name & Version Reveal */}
      <div className={`${animReady ? 'splash-brand-text' : 'opacity-0'} mt-7 flex flex-col items-center text-center`}>
        <div
          className={`text-[24px] font-extrabold tracking-[0.18em] ${
            isLight ? 'text-slate-900' : 'text-white'
          }`}
        >
          {APP_NAME}
        </div>
        <div
          className={`mt-1.5 text-[10.5px] font-semibold tracking-[0.34em] uppercase ${
            isLight ? 'text-slate-400' : 'text-white/50'
          }`}
        >
          LIQUID SOUND · {APP_VERSION}
        </div>
      </div>
    </div>
  );
};
