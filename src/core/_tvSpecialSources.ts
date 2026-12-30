import type { LxSourceScript } from '../types/source';

// Always empty in standard & open-source builds.
// Populated temporarily ONLY during private special TV builds when VITE_TV_SPECIAL_BUILTIN=1.
export const TV_SPECIAL_BUILTIN_SOURCES: LxSourceScript[] = [];