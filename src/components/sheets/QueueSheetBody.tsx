import React, { useEffect, useRef, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { usePlayerStore } from '../../store/usePlayerStore';
import { useListenTogetherStore } from '../../store/useListenTogetherStore';
import { audioEngine } from '../../core/audioEngine';
import { formatTime } from '../../core/presets';
import { ArtCover } from '../glass/ArtCover';

export const QueueSheetBody: React.FC = () => {
  const { queue, currentIndex, closeSheet, reorderQueue, removeFromQueue, showToast } = usePlayerStore(
    useShallow((s) => ({
      queue: s.queue,
      currentIndex: s.currentIndex,
      closeSheet: s.closeSheet,
      reorderQueue: s.reorderQueue,
      removeFromQueue: s.removeFromQueue,
      showToast: s.showToast,
    }))
  );

  const { ltConnected, ltIsHost } = useListenTogetherStore(
    useShallow((s) => ({
      ltConnected: s.connected,
      ltIsHost: s.isHost,
    }))
  );

  const dragLockedByRoom = ltConnected && !ltIsHost;

  const [dragFromIdx, setDragFromIdx] = useState<number | null>(null);
  const [dragOverIdx, setDragOverIdx] = useState<number | null>(null);
  const [dragDeltaY, setDragDeltaY] = useState(0);
  const [dragRowHeight, setDragRowHeight] = useState(66);

  const dragOverIdxRef = useRef<number | null>(null);
  const dragStartYRef = useRef(0);
  const dragRowHeightRef = useRef(66);
  const dragPointerIdRef = useRef<number | null>(null);
  const dragCaptureElRef = useRef<HTMLElement | null>(null);
  const queueLenRef = useRef(queue.length);
  queueLenRef.current = queue.length;
  const reorderRef = useRef(reorderQueue);
  reorderRef.current = reorderQueue;
  const rowRefs = useRef<Map<number, HTMLDivElement>>(new Map());

  useEffect(() => {
    if (dragFromIdx === null) return;
    const fromIdx = dragFromIdx;
    dragOverIdxRef.current = fromIdx;

    const handleMove = (ev: PointerEvent) => {
      if (dragPointerIdRef.current !== null && ev.pointerId !== dragPointerIdRef.current) return;
      ev.preventDefault();
      const deltaY = ev.clientY - dragStartYRef.current;
      setDragDeltaY(deltaY);
      const step = Math.max(48, dragRowHeightRef.current);
      const offset = Math.round(deltaY / step);
      const nextTarget = Math.max(0, Math.min(queueLenRef.current - 1, fromIdx + offset));
      if (nextTarget !== dragOverIdxRef.current) {
        dragOverIdxRef.current = nextTarget;
        setDragOverIdx(nextTarget);
      }
    };

    const finishDrag = (ev?: PointerEvent) => {
      if (ev && dragPointerIdRef.current !== null && ev.pointerId !== dragPointerIdRef.current) return;
      const toIdx = dragOverIdxRef.current;
      if (dragCaptureElRef.current && dragPointerIdRef.current !== null) {
        try {
          dragCaptureElRef.current.releasePointerCapture(dragPointerIdRef.current);
        } catch {
          // ignore
        }
      }
      dragCaptureElRef.current = null;
      dragPointerIdRef.current = null;
      setDragFromIdx(null);
      setDragOverIdx(null);
      setDragDeltaY(0);
      dragOverIdxRef.current = null;
      if (toIdx !== null && toIdx !== fromIdx) {
        reorderRef.current(fromIdx, toIdx);
      }
    };

    window.addEventListener('pointermove', handleMove, { passive: false });
    window.addEventListener('pointerup', finishDrag);
    window.addEventListener('pointercancel', finishDrag);
    return () => {
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', finishDrag);
      window.removeEventListener('pointercancel', finishDrag);
    };
  }, [dragFromIdx]);

  const scrollToCurrent = () => {
    const el = rowRefs.current.get(currentIndex);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  };

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2 px-1 pb-1">
        <span className="text-[11px] text-white/55 truncate">
          {dragLockedByRoom
            ? '一起听中，播放队列由房主控制'
            : '按住右侧 ≡ 可拖动调整下一首顺序'}
        </span>
        {queue.length > 5 && (
          <button
            type="button"
            onClick={scrollToCurrent}
            className="px-2.5 py-1 rounded-full bg-white/10 border border-white/15 text-[10.5px] font-medium text-sky-200 shrink-0 tap-spring-sm"
          >
            定位当前
          </button>
        )}
      </div>

      {queue.map((t, idx) => {
        const isCurrent = idx === currentIndex;
        const isDragging = dragFromIdx === idx;
        let shiftY = 0;
        if (dragFromIdx !== null && dragOverIdx !== null && !isDragging) {
          if (dragFromIdx < dragOverIdx && idx > dragFromIdx && idx <= dragOverIdx) {
            shiftY = -dragRowHeight;
          } else if (dragFromIdx > dragOverIdx && idx >= dragOverIdx && idx < dragFromIdx) {
            shiftY = dragRowHeight;
          }
        }

        const rowStyle: React.CSSProperties = isDragging
          ? {
              transform: `translate3d(0, ${dragDeltaY}px, 0) scale(1.02)`,
              zIndex: 40,
              position: 'relative',
              boxShadow: '0 14px 32px rgba(0,0,0,0.48)',
              transition: 'none',
            }
          : dragFromIdx !== null
          ? {
              transform: `translate3d(0, ${shiftY}px, 0)`,
              transition: 'transform 180ms cubic-bezier(0.22, 1, 0.36, 1)',
            }
          : {};

        return (
          <div
            key={`${t.id}_${idx}`}
            ref={(el) => {
              if (el) rowRefs.current.set(idx, el);
              else rowRefs.current.delete(idx);
            }}
            style={rowStyle}
            onClick={() => {
              if (dragFromIdx !== null) return;
              void audioEngine.playTrack(t, queue, false);
              closeSheet();
            }}
            className={`p-2.5 rounded-[18px] ${
              isDragging
                ? 'bg-sky-500/24 border border-sky-300/65'
                : isCurrent
                ? 'bg-white/16 border border-white/28'
                : 'bg-white/5 border border-white/10'
            } flex items-center gap-2.5 select-none`}
          >
            <div className="w-10 h-10 rounded-xl overflow-hidden shrink-0">
              <ArtCover colors={t.colors} coverUrl={t.coverUrl} seed={idx + 1} />
            </div>
            <div className="min-w-0 flex-1">
              <div className={`text-[13px] font-semibold truncate ${isCurrent ? 'text-sky-300' : 'text-white'}`}>
                {t.title}
              </div>
              <div className="text-[10.5px] text-white/55 truncate">
                {t.artist} · {t.platform} · {formatTime(t.duration)}
              </div>
            </div>

            {!dragLockedByRoom && !isCurrent && queue.length > 1 && (
              <button
                type="button"
                aria-label="移出队列"
                onClick={(e) => {
                  e.stopPropagation();
                  removeFromQueue(idx);
                  showToast(`已从队列移出「${t.title}」`);
                }}
                className="w-7 h-7 rounded-full bg-white/8 hover:bg-white/16 flex items-center justify-center text-[11px] text-white/55 hover:text-white shrink-0 tap-spring-sm"
              >
                ✕
              </button>
            )}

            {!dragLockedByRoom && queue.length > 1 && (
              <div
                role="button"
                aria-label="拖动调序"
                style={{ touchAction: 'none' }}
                onClick={(e) => e.stopPropagation()}
                onPointerDown={(e) => {
                  e.stopPropagation();
                  e.preventDefault();
                  const rowEl = rowRefs.current.get(idx);
                  const h = rowEl ? Math.round(rowEl.getBoundingClientRect().height) + 8 : 66;
                  dragRowHeightRef.current = h;
                  setDragRowHeight(h);
                  dragStartYRef.current = e.clientY;
                  dragPointerIdRef.current = e.pointerId;
                  dragCaptureElRef.current = e.currentTarget;
                  try {
                    e.currentTarget.setPointerCapture(e.pointerId);
                  } catch {
                    // ignore
                  }
                  dragOverIdxRef.current = idx;
                  setDragFromIdx(idx);
                  setDragOverIdx(idx);
                  setDragDeltaY(0);
                }}
                className="w-8 h-9 rounded-xl bg-white/8 hover:bg-white/15 flex items-center justify-center text-white/65 shrink-0 cursor-grab active:cursor-grabbing"
              >
                <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1">
                  <path strokeLinecap="round" d="M5 8h14M5 12h14M5 16h14" />
                </svg>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
};
