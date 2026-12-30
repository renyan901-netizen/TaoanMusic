import React, { useEffect, useState } from 'react';
import { APP_VERSION } from '../../core/presets';
import { useThemeStore } from '../../store/useThemeStore';

export const LaunchSplash: React.FC = () => {
  // Freeze splash tone at mount (already synchronously hydrated via localStorage) so it never flips light↔dark mid-splash
  const [isLight] = useState(() => useThemeStore.getState().aiThemeId === 'pure_white');
  const [phase, setPhase] = useState<'enter' | 'exit' | 'done'>('enter');
  const [animReady, setAnimReady] = useState(false);

  useEffect(() => {
    let raf2 = 0;
    let exitTimer: ReturnType<typeof setTimeout> | null = null;
    let fallbackDoneTimer: ReturnType<typeof setTimeout> | null = null;
    const raf1 = requestAnimationFrame(() => {
      raf2 = requestAnimationFrame(() => {
        setAnimReady(true);
        exitTimer = setTimeout(() => setPhase('exit'), 1650);
        // Safety fallback in case transitionend doesn't fire (e.g. reduced motion / backgrounded tab)
        fallbackDoneTimer = setTimeout(() => setPhase('done'), 2250);
      });
    });
    return () => {
      cancelAnimationFrame(raf1);
      if (raf2) cancelAnimationFrame(raf2);
      if (exitTimer) clearTimeout(exitTimer);
      if (fallbackDoneTimer) clearTimeout(fallbackDoneTimer);
    };
  }, []);

  if (phase === 'done') return null;

  return (
    <div
      onTransitionEnd={(e) => {
        if (phase === 'exit' && e.target === e.currentTarget && e.propertyName === 'opacity') {
          setPhase('done');
        }
      }}
      className={`fixed inset-0 z-[120] flex flex-col items-center justify-center overflow-hidden select-none transition-opacity duration-300 ease-out ${
        phase === 'exit' ? 'opacity-0 pointer-events-none' : 'opacity-100'
      }`}
      style={{
        willChange: 'opacity',
        background: isLight
          ? 'radial-gradient(ellipse at 50% 38%, #fffdf8 0%, #f8f5ef 58%, #ede6da 100%)'
          : 'radial-gradient(ellipse at 72% 32%, rgba(86, 46, 53, 0.34) 0%, transparent 46%), radial-gradient(ellipse at 24% 38%, rgba(28, 64, 106, 0.48) 0%, transparent 58%), linear-gradient(145deg, #131f32 0%, #0c1220 55%, #070b14 100%)',
      }}
    >
      {/* Subtle Studio Ambient Glow */}
      <div className="splash-aurora-blob splash-blob-cyan" />
      <div className="splash-aurora-blob splash-blob-peach" />

      {/* Center Taoan Waveform Logo + Starlight Orbit Stage */}
      <div className="relative flex items-center justify-center">
        {/* Expanding Soundwave Ripples */}
        <div
          className={`${animReady ? 'splash-ripple splash-ripple-1' : 'hidden'} ${
            isLight ? 'border-amber-900/15' : 'border-white/16'
          }`}
        />
        <div
          className={`${animReady ? 'splash-ripple splash-ripple-2' : 'hidden'} ${
            isLight ? 'border-amber-900/10' : 'border-white/10'
          }`}
        />

        {/* Rotating Starlight Orbital Ring with Luminous Coral Star Dot */}
        <div
          className={`absolute w-[144px] h-[144px] rounded-full border pointer-events-none ${
            isLight ? 'border-amber-900/12' : 'border-white/12'
          } ${animReady ? 'taoan-splash-orbit' : ''}`}
        >
          <span
            className="absolute -top-[3.5px] left-1/2 -translate-x-1/2 w-[7px] h-[7px] rounded-full"
            style={{
              background: isLight ? '#c94832' : '#ff886e',
              boxShadow: isLight
                ? '0 0 10px rgba(201, 72, 50, 0.65)'
                : '0 0 14px rgba(255, 136, 110, 0.95)',
            }}
          />
        </div>

        {/* Brand Squircle with Animated Taoan Waveform SVG */}
        <div
          className={`splash-logo-card relative w-[108px] h-[108px] rounded-[30px] overflow-hidden flex items-center justify-center ${
            isLight
              ? 'bg-[#fffcf6] border border-stone-900/10 shadow-[0_22px_50px_-16px_rgba(39,35,32,0.2)]'
              : 'bg-gradient-to-br from-[#1d2b44] via-[#131d30] to-[#0c1220] border border-white/18 shadow-[0_26px_60px_-14px_rgba(0,0,0,0.72)]'
          }`}
        >
          {/* Soft internal warm-coral glow behind waveform */}
          <div
            className="absolute inset-0 pointer-events-none"
            style={{
              background: isLight
                ? 'radial-gradient(circle at 50% 52%, rgba(201,72,50,0.12) 0%, transparent 68%)'
                : 'radial-gradient(circle at 50% 52%, rgba(255,136,110,0.24) 0%, transparent 68%)',
            }}
          />

          <svg
            width="58"
            height="58"
            viewBox="0 0 32 32"
            fill="none"
            className="relative z-10 overflow-visible"
            aria-label="Taoan"
          >
            <defs>
              <linearGradient id="taoanSplashWaveGrad" x1="0" y1="0" x2="32" y2="32" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stopColor={isLight ? '#e05a3e' : '#ffcaa8'} />
                <stop offset="52%" stopColor={isLight ? '#c94832' : '#ff886e'} />
                <stop offset="100%" stopColor={isLight ? '#9a2f1e' : '#f45d48'} />
              </linearGradient>
            </defs>
            {/* Left Wave (strokeDasharray/offset set from frame 0 so it NEVER flashes fully drawn before animReady!) */}
            <path
              d="M3 18V8L9 13V22"
              stroke="url(#taoanSplashWaveGrad)"
              strokeWidth="3.2"
              strokeLinejoin="round"
              strokeLinecap="round"
              strokeDasharray={48}
              strokeDashoffset={48}
              className={animReady ? 'taoan-wave-stroke taoan-wave-1' : ''}
            />
            {/* Center Spine */}
            <path
              d="M15.5 25V6"
              stroke="url(#taoanSplashWaveGrad)"
              strokeWidth="3.4"
              strokeLinecap="round"
              strokeDasharray={48}
              strokeDashoffset={48}
              className={animReady ? 'taoan-wave-stroke taoan-wave-2' : ''}
            />
            {/* Right Wave */}
            <path
              d="M22 22V13L29 8V18"
              stroke="url(#taoanSplashWaveGrad)"
              strokeWidth="3.2"
              strokeLinejoin="round"
              strokeLinecap="round"
              strokeDasharray={48}
              strokeDashoffset={48}
              className={animReady ? 'taoan-wave-stroke taoan-wave-3' : ''}
            />
          </svg>

          {/* Diagonal Crystal Specular Light Sweep */}
          {animReady && <div className="splash-sheen-sweep" />}
        </div>
      </div>

      {/* Brand Wordmark & Starlight Subtitle Reveal */}
      <div className={`${animReady ? 'splash-brand-text' : 'opacity-0'} mt-8 flex flex-col items-center text-center`}>
        <div
          className={`text-[30px] font-extrabold italic tracking-[0.12em] leading-none ${
            isLight ? 'text-[#272320]' : 'text-white'
          }`}
        >
          Taoan
        </div>
        <div
          className={`mt-2.5 text-[10px] font-semibold tracking-[0.34em] uppercase ${
            isLight ? 'text-stone-500' : 'text-white/48'
          }`}
        >
          STARLIGHT SOUND · {APP_VERSION}
        </div>
      </div>
    </div>
  );
};
