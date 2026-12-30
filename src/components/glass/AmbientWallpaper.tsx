import React, { useEffect, useState } from 'react';
import { useThemeStore } from '../../store/useThemeStore';
import { usePlayerStore } from '../../store/usePlayerStore';
import { AI_THEMES, WALLPAPER_PRESETS } from '../../core/presets';
import { extractCoverColors } from '../../core/colorExtractor';

export const AmbientWallpaper: React.FC = () => {
  const {
    aiThemeId,
    glassBlur,
    glassRim,
    dockOpacity,
    orbSpeed,
    globalWpId,
    globalWpCustomUrl,
    globalWpBlur,
    globalWpDim,
    stageWpBlur,
    stageWpDim,
  } = useThemeStore();

  const currentTrack = usePlayerStore((s) => s.queue[s.currentIndex] || s.queue[0]);
  const isFullPlayerOpen = usePlayerStore((s) => s.isFullPlayerOpen);
  const [extractedCols, setExtractedCols] = useState<[string, string, string] | null>(null);

  // Folia Major real album cover dominant color extraction (hold previous color while extracting next track to avoid flash)
  useEffect(() => {
    let cancelled = false;
    if (aiThemeId !== 'auto') {
      setExtractedCols(null);
      return;
    }
    if (!currentTrack?.coverUrl) {
      return;
    }
    void extractCoverColors(currentTrack.coverUrl).then((cols) => {
      if (!cancelled) setExtractedCols(cols);
    });
    return () => {
      cancelled = true;
    };
  }, [aiThemeId, currentTrack?.coverUrl]);

  useEffect(() => {
    const root = document.documentElement;
    const preset = AI_THEMES.find((t) => t.id === aiThemeId);
    const cols =
      preset?.colors ||
      extractedCols ||
      currentTrack?.colors ||
      ['#2b2e3a', '#3d302c', '#1e2c35'];

    root.style.setProperty('--orb-1', cols[0]);
    root.style.setProperty('--orb-2', cols[1]);
    root.style.setProperty('--orb-3', cols[2] || cols[0]);
    root.style.setProperty('--glass-blur', `${glassBlur}px`);
    root.style.setProperty('--glass-rim', (glassRim / 100).toFixed(2));
    root.style.setProperty('--dock-alpha', (dockOpacity / 100).toFixed(2));
    root.style.setProperty('--dock-alpha-low', ((dockOpacity * 0.5) / 100).toFixed(2));
    root.style.setProperty('--orb-speed', `${36 - orbSpeed}s`);
    root.style.setProperty('--wp-blur', `${globalWpBlur}px`);
    root.style.setProperty('--wp-dim', (globalWpDim / 100).toFixed(2));
    root.style.setProperty('--stage-wp-blur', `${stageWpBlur}px`);
    root.style.setProperty('--stage-wp-dim', (stageWpDim / 100).toFixed(2));
  }, [
    aiThemeId,
    extractedCols,
    currentTrack,
    glassBlur,
    glassRim,
    dockOpacity,
    orbSpeed,
    globalWpBlur,
    globalWpDim,
    stageWpBlur,
    stageWpDim,
  ]);

  const isPureBlack = aiThemeId === 'pure_black';
  const isPureWhite = aiThemeId === 'pure_white';
  const isCustom = globalWpId === 'custom' && Boolean(globalWpCustomUrl);
  const preset = WALLPAPER_PRESETS.find((p) => p.id === globalWpId);
  const showLayer = globalWpId !== 'aurora' && (isCustom || Boolean(preset));

  return (
    <div
      className="ambient-bg"
      style={
        isPureBlack
          ? { background: 'radial-gradient(ellipse at 50% 0%, #171920 0%, #0c0d10 56%, #090a0d 100%)' }
          : isPureWhite
          ? { background: 'radial-gradient(ellipse at 50% 0%, #f8f6f1 0%, #f3f1ec 58%, #ece8e0 100%)' }
          : undefined
      }
    >
      {/* Pause/unmount the 3 heavy GPU-blurred ambient orbs while FullPlayer covers the screen
          so Starlight Blue & dark themes have the exact same GPU tile headroom as Pure White! */}
      {!isFullPlayerOpen && !isPureBlack && !isPureWhite && (
        <>
          <div className="ambient-orb orb-1" />
          <div className="ambient-orb orb-2" />
          <div className="ambient-orb orb-3" />
        </>
      )}
      <div
        className={`wallpaper-layer ${showLayer ? 'active' : ''}`}
        style={!isCustom && preset ? { background: preset.css } : undefined}
      >
        {isCustom && <img src={globalWpCustomUrl} alt="Global wallpaper" />}
      </div>
      <div className={`wallpaper-dim ${showLayer ? 'active' : ''}`} />
      {!isPureBlack && !isPureWhite && <div className="ambient-noise" />}
    </div>
  );
};
