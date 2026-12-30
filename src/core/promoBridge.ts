import { usePlayerStore } from '../store/usePlayerStore';
import { useThemeStore } from '../store/useThemeStore';
import { useLibraryStore } from '../store/useLibraryStore';
import { useSourceStore } from '../store/useSourceStore';

export function isPromoEmbedMode(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return new URLSearchParams(window.location.search).get('promo') === '1';
  } catch {
    return false;
  }
}

export function initPromoBridge(): () => void {
  if (!isPromoEmbedMode()) return () => {};

  let tickTimer: ReturnType<typeof setInterval> | null = null;
  let phase = 0;

  const ensurePromoDataSeeded = () => {
    const lib = useLibraryStore.getState();
    const ps = usePlayerStore.getState();
    if (lib.likedTrackIds.length < 4 && ps.queue.length > 0) {
      ps.queue.slice(0, 6).forEach((t) => {
        if (!lib.likedTrackIds.includes(t.id)) {
          lib.toggleLike(t.id, t);
        }
      });
    }
    // Seed realistic probe reports on sources if not probed yet so Sources Center shows live 5-platform speed rankings
    const ss = useSourceStore.getState();
    const hasProbe = Object.keys(ss.sourceProbes || {}).length > 0;
    if (!hasProbe && ss.lxSources.length > 0) {
      const sampleMs = [18, 26, 34, 49, 68, 92];
      const allPlats = ['WY', 'TX', 'KG', 'KW', 'MG'] as const;
      ss.lxSources.slice(0, 6).forEach((src, i) => {
        const ms = sampleMs[i] || 45 + i * 12;
        const okCount = i < 3 ? 5 : i < 5 ? 4 : 3;
        const platforms: Record<string, { ok: boolean; latencyMs: number; quality?: 'Hi-Res' | 'FLAC' | '320k' }> = {};
        allPlats.forEach((p, pi) => {
          platforms[p] = {
            ok: pi < okCount,
            latencyMs: ms + pi * 3,
            quality: pi < okCount ? (i < 2 ? 'Hi-Res' : 'FLAC') : undefined,
          };
        });
        ss.setSourceProbeReport(
          {
            sourceId: src.id,
            checkedAt: Date.now(),
            availableCount: okCount,
            totalCount: 5,
            avgLatencyMs: ms,
            platforms,
          },
          true
        );
      });
      ss.sortSourcesByProbe(true, true);
    }
  };

  tickTimer = setInterval(() => {
    const ps = usePlayerStore.getState();
    if (!ps.isPlaying) return;
    phase += 0.35;
    const bars = Array.from({ length: 16 }, (_, i) => {
      const wave = Math.sin(phase + i * 0.52) * 0.5 + 0.5;
      const harmonic = Math.cos(phase * 1.4 - i * 0.31) * 0.35 + 0.5;
      return Math.round(16 + wave * harmonic * 78);
    });
    ps.setSpectrum(bars);
    const nextT = (ps.currentTime + 0.25) % Math.max(60, ps.duration || 210);
    ps.setTime(nextT, ps.duration || 210);
  }, 140);

  const resetAllOverlays = () => {
    const ps = usePlayerStore.getState();
    ps.closeSheet();
    ps.closeDetailOverlay();
    ps.closeSettingsOverlay();
    ps.setFullPlayerOpen(false);
    ps.setSearchOpen(false);
  };

  const handleMessage = (ev: MessageEvent) => {
    const data = ev.data;
    if (!data || data.type !== 'TAOAN_PROMO_SCENE') return;
    const scene = String(data.scene || '');
    const ps = usePlayerStore.getState();
    const ts = useThemeStore.getState();

    ensurePromoDataSeeded();

    if (scene === 'dock_home') {
      resetAllOverlays();
      ps.setActiveTab(0);
      ps.setIsPlaying(true);
    } else if (scene === 'dock_discover') {
      resetAllOverlays();
      ps.setActiveTab(1);
    } else if (scene === 'dock_library') {
      resetAllOverlays();
      ps.setActiveTab(2);
    } else if (scene === 'dock_profile') {
      resetAllOverlays();
      ps.setActiveTab(3);
    } else if (scene === 'search_multi') {
      resetAllOverlays();
      ps.setSearchOpen(true);
    } else if (scene === 'sources_probe') {
      resetAllOverlays();
      ps.openSettingsOverlay('sources');
    } else if (scene === 'import_source') {
      ps.setFullPlayerOpen(false);
      ps.openSettingsOverlay('sources');
      ps.openSheet('importSource');
    } else if (scene === 'platform_login') {
      resetAllOverlays();
      ps.setActiveTab(2);
      ps.openPlatformLogin('wy');
    } else if (scene === 'player_cover') {
      resetAllOverlays();
      if (ts.vinylMode) ts.toggleVinylMode();
      ps.setFullPlayerOpen(true);
      ps.setLyricView(false);
      ps.setIsPlaying(true);
    } else if (scene === 'player_vinyl') {
      ps.closeSheet();
      if (!ts.vinylMode) ts.toggleVinylMode();
      ps.setFullPlayerOpen(true);
      ps.setLyricView(false);
      ps.setIsPlaying(true);
    } else if (scene === 'player_lyrics') {
      ps.closeSheet();
      ps.setFullPlayerOpen(true);
      ps.setLyricView(true);
      ps.setIsPlaying(true);
    } else if (scene === 'listen_together') {
      resetAllOverlays();
      ps.setFullPlayerOpen(true);
      ps.openSheet('listenTogether');
    } else if (scene === 'lyric_poster') {
      resetAllOverlays();
      ps.setFullPlayerOpen(true);
      ps.openSheet('lyricPoster');
    } else if (scene === 'cache_settings') {
      resetAllOverlays();
      ps.openSettingsOverlay('lab');
      setTimeout(() => {
        const scroller = document.querySelector('.full-player.open .overflow-y-auto');
        if (scroller) {
          scroller.scrollTo({ top: scroller.scrollHeight, behavior: 'smooth' });
        }
      }, 280);
    } else if (scene === 'about_credits') {
      resetAllOverlays();
      ps.openSettingsOverlay('about');
    }
  };

  window.addEventListener('message', handleMessage);
  return () => {
    window.removeEventListener('message', handleMessage);
    if (tickTimer) clearInterval(tickTimer);
  };
}
