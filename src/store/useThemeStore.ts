import { create } from 'zustand';
import { get as idbGet, set as idbSet } from 'idb-keyval';

export type GlassTone = 'clear' | 'obsidian';
export type GlassStyle = 'liquid' | 'frosted';
export type StageWpMode = 'aurora' | 'coverBlur' | 'syncGlobal' | 'preset' | 'custom';

const GLASS_STYLE_LS_KEY = 'tamusic_glass_style_v1';
const AI_THEME_LS_KEY = 'tamusic_ai_theme_v1';

function readInitialGlassStyle(): GlassStyle {
  try {
    const v = typeof localStorage !== 'undefined' ? localStorage.getItem(GLASS_STYLE_LS_KEY) : null;
    if (v === 'frosted' || v === 'liquid') return v;
  } catch {
    // ignore
  }
  return 'liquid';
}

const LEGACY_THEME_MAP: Record<string, string> = {
  aurora: 'studio_dark',
  emerald: 'studio_dark',
  sunset: 'studio_dark',
  midnight: 'studio_dark',
  kyoto_dusk: 'studio_dark',
  nordic_pine: 'studio_dark',
  sandstone: 'studio_dark',
};

function normalizeThemeId(id: string | null | undefined): string {
  if (!id) return 'studio_dark';
  return LEGACY_THEME_MAP[id] || id;
}

function readInitialAiThemeId(): string {
  try {
    const v = typeof localStorage !== 'undefined' ? localStorage.getItem(AI_THEME_LS_KEY) : null;
    if (v && typeof v === 'string') return normalizeThemeId(v);
  } catch {
    // ignore
  }
  return 'studio_dark';
}

const BOOT_GLASS_STYLE: GlassStyle = readInitialGlassStyle();
const BOOT_AI_THEME_ID: string = readInitialAiThemeId();

interface ThemeState {
  aiThemeId: string;
  glassStyle: GlassStyle;
  activeGlassStyle: GlassStyle;
  glassTone: GlassTone;
  glassBlur: number;
  glassRim: number;
  dockOpacity: number; // 0..80 (default 18 = ultra-transparent floating liquid glass)
  orbSpeed: number; // slider 6..30 (CSS duration = 36 - orbSpeed)
  globalWpId: string; // 'aurora' | presetId | 'custom'
  globalWpCustomUrl: string; // persisted DataURL in IDB
  globalWpBlur: number;
  globalWpDim: number;
  stageWpMode: StageWpMode;
  stageWpPresetId: string;
  stageWpCustomUrl: string; // persisted DataURL in IDB
  stageWpBlur: number;
  stageWpDim: number;
  vinylMode: boolean;
  perfMode: boolean; // lowers backdrop-filter blur radius for 60fps on Android
  synthEnabled: boolean;
  stageSubtitleEnabled: boolean;
  hydrated: boolean;

  hydrate: () => Promise<void>;
  setAiThemeId: (id: string) => void;
  setGlassStyle: (style: GlassStyle) => void;
  setGlassTone: (tone: GlassTone) => void;
  setGlassBlur: (val: number) => void;
  setGlassRim: (val: number) => void;
  setDockOpacity: (val: number) => void;
  setOrbSpeed: (val: number) => void;
  setGlobalWpId: (id: string) => void;
  setGlobalWpCustomDataUrl: (dataUrl: string) => Promise<void>;
  setGlobalWpBlur: (val: number) => void;
  setGlobalWpDim: (val: number) => void;
  setStageWpMode: (mode: StageWpMode) => void;
  setStageWpPresetId: (id: string) => void;
  setStageWpCustomDataUrl: (dataUrl: string) => Promise<void>;
  setStageWpBlur: (val: number) => void;
  setStageWpDim: (val: number) => void;
  toggleVinylMode: () => void;
  togglePerfMode: () => void;
  toggleSynthEnabled: () => void;
  toggleStageSubtitle: () => void;
}

const THEME_STORAGE_KEY = 'tamusic_theme_v1';
const GLOBAL_WP_BLOB_KEY = 'tamusic_global_wp_dataurl';
const STAGE_WP_BLOB_KEY = 'tamusic_stage_wp_dataurl';

function persistThemeConfig(state: ThemeState) {
  const payload = {
    aiThemeId: state.aiThemeId,
    glassStyle: state.glassStyle,
    glassTone: state.glassTone,
    glassBlur: state.glassBlur,
    glassRim: state.glassRim,
    dockOpacity: state.dockOpacity,
    orbSpeed: state.orbSpeed,
    globalWpId: state.globalWpId,
    globalWpBlur: state.globalWpBlur,
    globalWpDim: state.globalWpDim,
    stageWpMode: state.stageWpMode,
    stageWpPresetId: state.stageWpPresetId,
    stageWpBlur: state.stageWpBlur,
    stageWpDim: state.stageWpDim,
    vinylMode: state.vinylMode,
    perfMode: state.perfMode,
    synthEnabled: state.synthEnabled,
    stageSubtitleEnabled: state.stageSubtitleEnabled,
  };
  void idbSet(THEME_STORAGE_KEY, payload).catch(() => {});
}

export const useThemeStore = create<ThemeState>((set, get) => ({
  aiThemeId: BOOT_AI_THEME_ID,
  glassStyle: BOOT_GLASS_STYLE,
  activeGlassStyle: BOOT_GLASS_STYLE,
  glassTone: 'clear',
  glassBlur: 28,
  glassRim: 36,
  dockOpacity: 18,
  orbSpeed: 18,
  globalWpId: 'aurora',
  globalWpCustomUrl: '',
  globalWpBlur: 6,
  globalWpDim: 38,
  stageWpMode: 'coverBlur',
  stageWpPresetId: 'kyoto',
  stageWpCustomUrl: '',
  stageWpBlur: 14,
  stageWpDim: 42,
  vinylMode: false,
  perfMode: false,
  synthEnabled: true,
  stageSubtitleEnabled: true,
  hydrated: false,

  hydrate: async () => {
    try {
      const [saved, globalWpUrl, stageWpUrl] = await Promise.all([
        idbGet<Partial<ThemeState>>(THEME_STORAGE_KEY),
        idbGet<string>(GLOBAL_WP_BLOB_KEY),
        idbGet<string>(STAGE_WP_BLOB_KEY),
      ]);
      const persistedStyle =
        saved?.glassStyle === 'frosted' || saved?.glassStyle === 'liquid'
          ? saved.glassStyle
          : BOOT_GLASS_STYLE;
      const persistedThemeId =
        typeof saved?.aiThemeId === 'string' && saved.aiThemeId
          ? normalizeThemeId(saved.aiThemeId)
          : BOOT_AI_THEME_ID;
      try {
        localStorage.setItem(GLASS_STYLE_LS_KEY, persistedStyle);
        localStorage.setItem(AI_THEME_LS_KEY, persistedThemeId);
      } catch {
        // ignore
      }
      set((s) => ({
        ...s,
        ...(saved || {}),
        aiThemeId: persistedThemeId,
        glassStyle: persistedStyle,
        activeGlassStyle: BOOT_GLASS_STYLE,
        globalWpCustomUrl: globalWpUrl || '',
        stageWpCustomUrl: stageWpUrl || '',
        hydrated: true,
      }));
    } catch {
      set({ hydrated: true });
    }
  },

  setAiThemeId: (aiThemeId) => {
    try {
      localStorage.setItem(AI_THEME_LS_KEY, aiThemeId);
    } catch {
      // ignore
    }
    set({ aiThemeId });
    persistThemeConfig(get());
  },
  setGlassStyle: (glassStyle) => {
    try {
      localStorage.setItem(GLASS_STYLE_LS_KEY, glassStyle);
    } catch {
      // ignore
    }
    set({ glassStyle });
    persistThemeConfig(get());
  },
  setGlassTone: (glassTone) => {
    set({ glassTone });
    persistThemeConfig(get());
  },
  setGlassBlur: (glassBlur) => {
    set({ glassBlur });
    persistThemeConfig(get());
  },
  setGlassRim: (glassRim) => {
    set({ glassRim });
    persistThemeConfig(get());
  },
  setDockOpacity: (dockOpacity) => {
    set({ dockOpacity: Math.max(0, Math.min(80, dockOpacity)) });
    persistThemeConfig(get());
  },
  setOrbSpeed: (orbSpeed) => {
    set({ orbSpeed });
    persistThemeConfig(get());
  },
  setGlobalWpId: (globalWpId) => {
    set({ globalWpId });
    persistThemeConfig(get());
  },
  setGlobalWpCustomDataUrl: async (dataUrl) => {
    set({ globalWpCustomUrl: dataUrl, globalWpId: 'custom' });
    persistThemeConfig(get());
    await idbSet(GLOBAL_WP_BLOB_KEY, dataUrl).catch(() => {});
  },
  setGlobalWpBlur: (globalWpBlur) => {
    set({ globalWpBlur });
    persistThemeConfig(get());
  },
  setGlobalWpDim: (globalWpDim) => {
    set({ globalWpDim });
    persistThemeConfig(get());
  },
  setStageWpMode: (stageWpMode) => {
    set({ stageWpMode });
    persistThemeConfig(get());
  },
  setStageWpPresetId: (stageWpPresetId) => {
    set({ stageWpMode: 'preset', stageWpPresetId });
    persistThemeConfig(get());
  },
  setStageWpCustomDataUrl: async (dataUrl) => {
    set({ stageWpCustomUrl: dataUrl, stageWpMode: 'custom' });
    persistThemeConfig(get());
    await idbSet(STAGE_WP_BLOB_KEY, dataUrl).catch(() => {});
  },
  setStageWpBlur: (stageWpBlur) => {
    set({ stageWpBlur });
    persistThemeConfig(get());
  },
  setStageWpDim: (stageWpDim) => {
    set({ stageWpDim });
    persistThemeConfig(get());
  },
  toggleVinylMode: () => {
    set((s) => ({ vinylMode: !s.vinylMode }));
    persistThemeConfig(get());
  },
  togglePerfMode: () => {
    set((s) => ({ perfMode: !s.perfMode }));
    persistThemeConfig(get());
  },
  toggleSynthEnabled: () => {
    set((s) => ({ synthEnabled: !s.synthEnabled }));
    persistThemeConfig(get());
  },
  toggleStageSubtitle: () => {
    set((s) => ({ stageSubtitleEnabled: !s.stageSubtitleEnabled }));
    persistThemeConfig(get());
  },
}));
