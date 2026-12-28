import React from 'react';
import { usePlayerStore } from '../../store/usePlayerStore';

/**
 * Isolated component so 120ms spectrum updates NEVER re-render FullPlayerStage or any other page.
 */
export const SpectrumBars: React.FC = () => {
  const spectrum = usePlayerStore((s) => s.spectrum);
  return (
    <div className="flex items-end justify-center gap-1.5 h-6 mt-5">
      {spectrum.map((h, i) => (
        <div key={i} className="spec-bar" style={{ height: `${h}px` }} />
      ))}
    </div>
  );
};
