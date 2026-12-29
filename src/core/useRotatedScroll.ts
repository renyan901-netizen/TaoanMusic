import { useEffect, useRef } from 'react';
import type React from 'react';

/**
 * Enables silky native-feeling vertical touch scrolling + inertia inside a CSS `rotate(90deg)` container
 * on Android/iOS WebView (where physical screen X-swipes correspond to visual vertical scrolling).
 *
 * Geometry for `transform: rotate(90deg)` (phone held landscape counter-clockwise, camera on left):
 * - Visual TOP is at physical RIGHT (+clientX); visual BOTTOM is at physical LEFT (-clientX).
 * - Swiping visually UP (+clientX) scrolls content DOWN (+scrollTop).
 */
export function useRotatedScroll(
  enabled: boolean,
  elRef: React.RefObject<HTMLElement | null>,
  onUserScrollStart?: () => void
) {
  const rafRef = useRef<number | null>(null);
  const lastDragEndRef = useRef<number>(0);
  const stateRef = useRef({
    active: false,
    pointerId: -1,
    startX: 0,
    lastX: 0,
    lastTime: 0,
    startScrollTop: 0,
    vel: 0,
    moved: false,
  });

  useEffect(() => {
    if (!enabled) {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      stateRef.current.active = false;
      stateRef.current.moved = false;
      stateRef.current.vel = 0;
    }
    return () => {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, [enabled]);

  if (!enabled) {
    return {};
  }

  const stopInertia = () => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
  };

  const onPointerDown = (e: React.PointerEvent<HTMLElement>) => {
    const el = elRef.current;
    if (!el) return;
    // Allow interactive controls (sliders, inputs, drag handles) inside the container to work uninterrupted
    const target = e.target as HTMLElement | null;
    if (target?.closest('input, textarea, select, [data-no-rotated-scroll], [data-queue-drag]')) return;
    stopInertia();
    stateRef.current = {
      active: true,
      pointerId: e.pointerId,
      startX: e.clientX,
      lastX: e.clientX,
      lastTime: performance.now(),
      startScrollTop: el.scrollTop,
      vel: 0,
      moved: false,
    };
  };

  const onPointerMove = (e: React.PointerEvent<HTMLElement>) => {
    const d = stateRef.current;
    const el = elRef.current;
    if (!d.active || d.pointerId !== e.pointerId || !el) return;
    const dx = e.clientX - d.startX;
    if (!d.moved && Math.abs(dx) > 7) {
      d.moved = true;
      onUserScrollStart?.();
      try {
        el.setPointerCapture?.(e.pointerId);
      } catch {
        // ignore
      }
    }
    if (!d.moved) return;

    const now = performance.now();
    const dt = Math.max(8, now - d.lastTime);
    const instVel = ((e.clientX - d.lastX) / dt) * 16;
    d.vel = d.vel * 0.4 + instVel * 0.6;
    d.lastX = e.clientX;
    d.lastTime = now;

    el.scrollTop = d.startScrollTop + dx;
  };

  const finishDrag = (e: React.PointerEvent<HTMLElement>) => {
    const d = stateRef.current;
    const el = elRef.current;
    if (!d.active || d.pointerId !== e.pointerId) return;
    d.active = false;
    try {
      el?.releasePointerCapture?.(e.pointerId);
    } catch {
      // ignore
    }
    if (d.moved && el) {
      lastDragEndRef.current = performance.now();
      let v = d.vel;
      const tick = () => {
        if (Math.abs(v) < 0.45) {
          rafRef.current = null;
          return;
        }
        el.scrollTop += v;
        v *= 0.92;
        rafRef.current = requestAnimationFrame(tick);
      };
      if (Math.abs(v) >= 0.8) {
        rafRef.current = requestAnimationFrame(tick);
      }
    }
  };

  const onClickCapture = (e: React.MouseEvent<HTMLElement>) => {
    if (stateRef.current.moved || performance.now() - lastDragEndRef.current < 220) {
      stateRef.current.moved = false;
      e.preventDefault();
      e.stopPropagation();
    }
  };

  return {
    onPointerDown,
    onPointerMove,
    onPointerUp: finishDrag,
    onPointerCancel: finishDrag,
    onClickCapture,
  };
}
