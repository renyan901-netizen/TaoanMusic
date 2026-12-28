import React, { useEffect, useRef } from 'react';
import { useThemeStore } from '../../store/useThemeStore';

export type SnowIntensity = 'light' | 'normal' | 'heavy';

interface ChristmasSnowOverlayProps {
  enabled: boolean;
  intensity?: SnowIntensity;
}

interface Snowflake {
  x: number;
  y: number;
  r: number;
  vy: number;
  vx: number;
  phase: number;
  swayAmp: number;
  swaySpeed: number;
  alpha: number;
}

const FLAKE_COUNTS: Record<SnowIntensity, number> = {
  light: 26,
  normal: 46,
  heavy: 72,
};

export const ChristmasSnowOverlay: React.FC<ChristmasSnowOverlayProps> = ({
  enabled,
  intensity = 'normal',
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const isLightTheme = useThemeStore((s) => s.aiThemeId === 'pure_white');

  useEffect(() => {
    if (!enabled) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;
    let width = window.innerWidth;
    let height = window.innerHeight;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    const resize = () => {
      width = window.innerWidth;
      height = window.innerHeight;
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();

    const count = FLAKE_COUNTS[intensity] || FLAKE_COUNTS.normal;
    const spawnFlake = (randomY: boolean): Snowflake => {
      const depth = 0.4 + Math.random() * 0.9;
      return {
        x: Math.random() * width,
        y: randomY ? Math.random() * height : -10 - Math.random() * 40,
        r: 1.4 + depth * 2.5,
        vy: (0.45 + depth * 0.85) * (intensity === 'heavy' ? 1.15 : 1),
        vx: (Math.random() - 0.5) * 0.25,
        phase: Math.random() * Math.PI * 2,
        swayAmp: 0.35 + Math.random() * 0.65,
        swaySpeed: 0.008 + Math.random() * 0.014,
        alpha: 0.32 + depth * 0.45,
      };
    };

    const flakes: Snowflake[] = Array.from({ length: count }, () => spawnFlake(true));

    let running = document.visibilityState === 'visible';
    let lastTs = performance.now();

    const tick = (now: number) => {
      if (!running) return;
      const dt = Math.min(34, Math.max(8, now - lastTs)) / 16.67;
      lastTs = now;

      ctx.clearRect(0, 0, width, height);

      for (let i = 0; i < flakes.length; i++) {
        const f = flakes[i];
        f.phase += f.swaySpeed * dt;
        f.y += f.vy * dt;
        f.x += (f.vx + Math.sin(f.phase) * f.swayAmp) * dt;

        if (f.y > height + 12) {
          flakes[i] = spawnFlake(false);
          continue;
        }
        if (f.x < -12) f.x = width + 10;
        else if (f.x > width + 12) f.x = -10;

        const grad = ctx.createRadialGradient(f.x, f.y, 0, f.x, f.y, f.r * 1.9);
        if (isLightTheme) {
          // Soft ice-blue snowflakes visible on Pure White theme
          grad.addColorStop(0, `rgba(125, 195, 255, ${Math.min(0.88, f.alpha + 0.15)})`);
          grad.addColorStop(0.55, `rgba(148, 197, 255, ${(f.alpha * 0.55).toFixed(3)})`);
          grad.addColorStop(1, 'rgba(148, 197, 255, 0)');
        } else {
          grad.addColorStop(0, `rgba(255, 255, 255, ${Math.min(0.95, f.alpha + 0.1)})`);
          grad.addColorStop(0.55, `rgba(224, 242, 254, ${(f.alpha * 0.48).toFixed(3)})`);
          grad.addColorStop(1, 'rgba(255, 255, 255, 0)');
        }

        ctx.beginPath();
        ctx.fillStyle = grad;
        ctx.arc(f.x, f.y, f.r * 1.9, 0, Math.PI * 2);
        ctx.fill();
      }

      rafId = requestAnimationFrame(tick);
    };

    const onVisChange = () => {
      if (document.visibilityState === 'visible') {
        if (!running) {
          running = true;
          lastTs = performance.now();
          rafId = requestAnimationFrame(tick);
        }
      } else {
        running = false;
        if (rafId) cancelAnimationFrame(rafId);
      }
    };

    window.addEventListener('resize', resize);
    document.addEventListener('visibilitychange', onVisChange);
    if (running) {
      rafId = requestAnimationFrame(tick);
    }

    return () => {
      running = false;
      if (rafId) cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
      document.removeEventListener('visibilitychange', onVisChange);
    };
  }, [enabled, intensity, isLightTheme]);

  if (!enabled) return null;

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="fixed inset-0 z-[62] pointer-events-none"
    />
  );
};
