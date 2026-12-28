import { create } from 'zustand';
import { get as idbGet, set as idbSet } from 'idb-keyval';
import { Preferences } from '@capacitor/preferences';
import { Capacitor } from '@capacitor/core';
import type { AudioQuality } from '../types/music';
import type {
  ActiveSourceMode,
  BlacklistedTrackEntry,
  BlacklistedTrackSnapshot,
  DownloadQuality,
  LxSourceScript,
  NavidromeConfig,
  OfficialPlatformId,
  PlatformAccount,
  ResolvePriority,
  SourceProbeReport,
  WebDavConfig,
} from '../types/source';
import { DEFAULT_LX_SOURCES, DEFAULT_PLATFORM_ACCOUNTS } from '../core/presets';
import {
  applyProbeReportToHealth,
  computeOverallProbeRank,
  hydrateHealthFromProbes,
} from '../core/sourceHealth';

interface SourceState {
  lxSources: LxSourceScript[];
  sourceProbes: Record<string, SourceProbeReport>;
  lastBatchProbeAt: number;
  accounts: PlatformAccount[];
  autoFallback: boolean;
  smartDurationGuard: boolean;
  allowSimultaneousPlayback: boolean;
  iosAllowLossless: boolean;
  blacklistedSourceTracks: Record<string, string[]>;
  blacklistedEntries: BlacklistedTrackEntry[];
  resolvePriority: ResolvePriority;
  preferredQuality: AudioQuality;
  downloadQuality: DownloadQuality;
  downloadDir: string;
  activeSourceMode: ActiveSourceMode;
  activeOfficialId: OfficialPlatformId;
  activePlatform: OfficialPlatformId; // Single active logged-in platform for Home/Playlists
  navidrome: NavidromeConfig;
  webdav: WebDavConfig;
  hydrated: boolean;

  hydrate: () => Promise<void>;
  getActiveLxSource: () => LxSourceScript | undefined;
  hasAnyPlatformLogin: () => boolean;
  getActiveChannelInfo: () => { isOfficial: boolean; name: string; shortName: string; ping: string };

  activateLxSource: (id: string) => void;
  addLxSource: (script: LxSourceScript) => void;
  updateLxSource: (id: string, patch: Partial<LxSourceScript>) => void;
  removeLxSource: (id: string) => void;
  setLxSourcesPing: (pings: Record<string, number>) => void;
  setSourceProbeReport: (report: SourceProbeReport, skipPersist?: boolean) => void;
  flushSourceProbesPersist: () => void;
  markBatchProbeCompleted: (ts?: number) => void;
  sortSourcesByProbe: (activateBest?: boolean, skipPersist?: boolean) => LxSourceScript | null;

  activateOfficialSource: (id: OfficialPlatformId) => boolean;
  setActivePlatform: (id: OfficialPlatformId) => void;
  loginPlatform: (id: OfficialPlatformId, data: { nickname: string; vip: string; cookie: string; uid?: string }) => void;
  updatePlatformCookie: (
    id: OfficialPlatformId,
    cookie: string,
    patch?: { nickname?: string; vip?: string; uid?: string }
  ) => void;
  logoutPlatform: (id: OfficialPlatformId) => void;

  toggleAutoFallback: () => void;
  toggleSmartDurationGuard: () => void;
  toggleAllowSimultaneousPlayback: () => void;
  setIosAllowLossless: (allow: boolean) => void;
  blacklistSourceForTrack: (
    trackId: string,
    sourceKey: string,
    meta?: {
      trackTitle?: string;
      trackArtist?: string;
      sourceLabel?: string;
      sourceId?: string;
      trackSnapshot?: BlacklistedTrackSnapshot;
    }
  ) => void;
  unblacklistSourceForTrack: (trackId: string, sourceId: string, sourceLabel?: string) => void;
  unblacklistAllForTrack: (trackId: string) => void;
  clearAllBlacklistedSources: () => void;
  setResolvePriority: (p: ResolvePriority) => void;
  setPreferredQuality: (q: AudioQuality) => void;
  setDownloadQuality: (q: DownloadQuality) => void;
  setDownloadDir: (dir: string) => void;

  setNavidromeConfig: (patch: Partial<NavidromeConfig>) => void;
  setWebDavConfig: (patch: Partial<WebDavConfig>) => void;
  importSanitizedSources: (sources: LxSourceScript[]) => void;
}

const SOURCE_STORAGE_KEY = 'tamusic_sources_v1';
const NATIVE_ACCOUNTS_PREF_KEY = 'tamusic_platform_accounts_v1';
const NATIVE_MIX_AUDIO_PREF_KEY = 'tamusic_mix_with_others';

function syncNativeMixAudioPreference(allow: boolean) {
  try {
    void Preferences.set({ key: NATIVE_MIX_AUDIO_PREF_KEY, value: allow ? 'true' : 'false' }).catch(() => {});
  } catch {
    // ignore
  }
}

function persistPlatformAccountsBackup(accounts: PlatformAccount[]) {
  try {
    const serialized = JSON.stringify(accounts);
    void Preferences.set({ key: NATIVE_ACCOUNTS_PREF_KEY, value: serialized }).catch(() => {});
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(NATIVE_ACCOUNTS_PREF_KEY, serialized);
    }
  } catch {
    // ignore
  }
}

async function readPlatformAccountsBackup(): Promise<PlatformAccount[] | null> {
  try {
    const pref = await Preferences.get({ key: NATIVE_ACCOUNTS_PREF_KEY });
    if (pref?.value) {
      const parsed = JSON.parse(pref.value) as PlatformAccount[];
      if (Array.isArray(parsed) && parsed.length) return parsed;
    }
  } catch {
    // ignore
  }
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(NATIVE_ACCOUNTS_PREF_KEY) : null;
    if (raw) {
      const parsed = JSON.parse(raw) as PlatformAccount[];
      if (Array.isArray(parsed) && parsed.length) return parsed;
    }
  } catch {
    // ignore
  }
  return null;
}

function isRealLoggedInAccount(acc?: PlatformAccount | null): boolean {
  if (!acc || !acc.loggedIn) return false;
  if (acc.cookie?.includes('TAMUSIC_') || acc.nickname?.startsWith('TAMusic_')) return false;
  return Boolean(acc.cookie || acc.uid || acc.nickname);
}

function persistSources(s: SourceState) {
  const payload = {
    lxSources: s.lxSources,
    sourceProbes: s.sourceProbes,
    lastBatchProbeAt: s.lastBatchProbeAt,
    accounts: s.accounts,
    autoFallback: s.autoFallback,
    smartDurationGuard: s.smartDurationGuard,
    allowSimultaneousPlayback: s.allowSimultaneousPlayback,
    iosAllowLossless: s.iosAllowLossless,
    blacklistedSourceTracks: s.blacklistedSourceTracks,
    blacklistedEntries: s.blacklistedEntries,
    resolvePriority: s.resolvePriority,
    preferredQuality: s.preferredQuality,
    downloadQuality: s.downloadQuality,
    downloadDir: s.downloadDir,
    activeSourceMode: s.activeSourceMode,
    activeOfficialId: s.activeOfficialId,
    activePlatform: s.activePlatform,
    navidrome: s.navidrome,
    webdav: s.webdav,
  };
  void idbSet(SOURCE_STORAGE_KEY, payload).catch(() => {});
  persistPlatformAccountsBackup(s.accounts);
}

export const useSourceStore = create<SourceState>((set, get) => ({
  lxSources: DEFAULT_LX_SOURCES,
  sourceProbes: {},
  lastBatchProbeAt: 0,
  accounts: DEFAULT_PLATFORM_ACCOUNTS,
  autoFallback: true,
  smartDurationGuard: false,
  allowSimultaneousPlayback: false,
  iosAllowLossless: false,
  blacklistedSourceTracks: {},
  blacklistedEntries: [],
  resolvePriority: 'official_first',
  preferredQuality: 'Hi-Res',
  downloadQuality: '320k',
  downloadDir: 'TAMusic',
  activeSourceMode: 'lx',
  activeOfficialId: 'wy',
  activePlatform: 'wy',
  navidrome: {
    enabled: false,
    serverUrl: '',
    username: '',
    password: '',
    connected: false,
    trackCount: 0,
  },
  webdav: {
    enabled: false,
    url: '',
    username: '',
    password: '',
    remotePath: '/TAMusic/sync.json',
  },
  hydrated: false,

  hydrate: async () => {
    try {
      const [saved, backupAccounts] = await Promise.all([
        idbGet<Partial<SourceState>>(SOURCE_STORAGE_KEY),
        readPlatformAccountsBackup(),
      ]);
      const baseAccounts = saved?.accounts?.length ? saved.accounts : get().accounts;
      // Merge IDB + Native SharedPreferences backup so OEM WebView cache clears NEVER wipe WY/TX/KG logins
      const mergedAccounts = DEFAULT_PLATFORM_ACCOUNTS.map((defAcc) => {
        const idbAcc = baseAccounts.find((a) => a.id === defAcc.id);
        const prefAcc = backupAccounts?.find((a) => a.id === defAcc.id);
        const chosen = isRealLoggedInAccount(idbAcc)
          ? idbAcc!
          : isRealLoggedInAccount(prefAcc)
          ? prefAcc!
          : { ...defAcc, loggedIn: false, nickname: '', vip: '未登录', cookie: undefined, uid: undefined };
        return { ...defAcc, ...chosen };
      });

      if (saved) {
        // Preserve saved order, active flag, and ping across restarts while updating built-in code/version in-place
        const builtinById = new Map(DEFAULT_LX_SOURCES.map((b) => [b.id, b]));
        const seenIds = new Set<string>();
        const restoredOrdered: LxSourceScript[] = [];

        for (const item of saved.lxSources || []) {
          if (
            !item?.id ||
            item.id === 'lx_builtin_bridge' ||
            item.id.startsWith('lx_builtin_') ||
            seenIds.has(item.id)
          ) {
            continue;
          }
          seenIds.add(item.id);
          const builtin = builtinById.get(item.id);
          if (builtin) {
            restoredOrdered.push({
              ...builtin,
              active: Boolean(item.active),
              ping: typeof item.ping === 'number' && item.ping > 0 ? item.ping : builtin.ping,
            });
          } else {
            restoredOrdered.push(item);
          }
        }
        // Append any newly shipped built-in sources not yet in saved list
        for (const b of DEFAULT_LX_SOURCES) {
          if (!seenIds.has(b.id)) {
            restoredOrdered.push({ ...b, active: false });
          }
        }
        if (restoredOrdered.length > 0 && !restoredOrdered.some((x) => x.active)) {
          restoredOrdered[0] = { ...restoredOrdered[0], active: true };
        }

        const restoredProbes =
          saved.sourceProbes && typeof saved.sourceProbes === 'object' ? saved.sourceProbes : {};
        hydrateHealthFromProbes(restoredProbes);

        set((s) => ({
          ...s,
          ...saved,
          lxSources: restoredOrdered,
          sourceProbes: restoredProbes,
          lastBatchProbeAt: typeof saved.lastBatchProbeAt === 'number' ? saved.lastBatchProbeAt : 0,
          allowSimultaneousPlayback: Boolean(saved.allowSimultaneousPlayback),
          iosAllowLossless: Boolean(saved.iosAllowLossless),
          blacklistedEntries: Array.isArray(saved.blacklistedEntries) ? saved.blacklistedEntries : [],
          accounts: mergedAccounts,
          hydrated: true,
        }));
        persistPlatformAccountsBackup(mergedAccounts);
        syncNativeMixAudioPreference(Boolean(saved.allowSimultaneousPlayback));
      } else {
        set((s) => ({
          ...s,
          accounts: mergedAccounts,
          hydrated: true,
        }));
      }
    } catch {
      set({ hydrated: true });
    }
  },

  getActiveLxSource: () => {
    const list = get().lxSources;
    return list.find((s) => s.active) || list[0];
  },

  hasAnyPlatformLogin: () => get().accounts.some((a) => a.loggedIn),

  getActiveChannelInfo: () => {
    const s = get();
    if (s.activeSourceMode === 'official') {
      const acc = s.accounts.find((a) => a.id === s.activeOfficialId && a.loggedIn);
      if (acc) {
        return {
          isOfficial: true,
          name: `${acc.name}官方直连`,
          shortName: `${acc.code}官方`,
          ping: '直连',
        };
      }
    }
    const src = s.getActiveLxSource();
    return {
      isOfficial: false,
      name: src?.name || 'LX聚合源',
      shortName: src?.shortName || 'LX聚合',
      ping: src ? `${src.ping}ms` : '--',
    };
  },

  activateLxSource: (id) => {
    set((s) => ({
      activeSourceMode: 'lx',
      resolvePriority: 'lx_first',
      lxSources: s.lxSources.map((src) => ({ ...src, active: src.id === id })),
    }));
    persistSources(get());
  },

  addLxSource: (script) => {
    set((s) => ({
      activeSourceMode: 'lx',
      lxSources: [
        { ...script, active: true },
        ...s.lxSources.filter((x) => x.id !== script.id).map((x) => ({ ...x, active: false })),
      ],
    }));
    persistSources(get());
  },

  updateLxSource: (id, patch) => {
    set((s) => ({
      lxSources: s.lxSources.map((src) => (src.id === id ? { ...src, ...patch } : src)),
    }));
    persistSources(get());
  },

  removeLxSource: (id) => {
    set((s) => {
      const next = s.lxSources.filter((src) => src.id !== id);
      if (next.length && !next.some((x) => x.active)) {
        next[0] = { ...next[0], active: true };
      }
      const nextProbes = { ...s.sourceProbes };
      delete nextProbes[id];
      return { lxSources: next, sourceProbes: nextProbes };
    });
    persistSources(get());
  },

  setLxSourcesPing: (pings) => {
    set((s) => ({
      lxSources: s.lxSources.map((src) => (pings[src.id] !== undefined ? { ...src, ping: pings[src.id] } : src)),
    }));
    persistSources(get());
  },

  setSourceProbeReport: (report, skipPersist = false) => {
    const exists = get().lxSources.some((src) => src.id === report.sourceId);
    if (!exists) return;
    applyProbeReportToHealth(report);
    set((s) => {
      if (!s.lxSources.some((src) => src.id === report.sourceId)) return s;
      return {
        sourceProbes: {
          ...s.sourceProbes,
          [report.sourceId]: report,
        },
        lxSources: s.lxSources.map((src) =>
          src.id === report.sourceId
            ? {
                ...src,
                ping: report.availableCount > 0 ? report.avgLatencyMs : 9999,
              }
            : src
        ),
      };
    });
    if (!skipPersist) {
      persistSources(get());
    }
  },

  flushSourceProbesPersist: () => {
    persistSources(get());
  },

  markBatchProbeCompleted: (ts = Date.now()) => {
    set({ lastBatchProbeAt: ts });
    persistSources(get());
  },

  sortSourcesByProbe: (activateBest = true, skipPersist = false) => {
    let best: LxSourceScript | null = null;
    set((s) => {
      const sorted = [...s.lxSources].sort((a, b) => {
        const ra = computeOverallProbeRank(s.sourceProbes[a.id]);
        const rb = computeOverallProbeRank(s.sourceProbes[b.id]);
        if (rb !== ra) return rb - ra;
        return (a.ping || 9999) - (b.ping || 9999);
      });
      const top = sorted[0] || null;
      const topReport = top ? s.sourceProbes[top.id] : undefined;
      const shouldActivateTop = Boolean(activateBest && top && topReport && topReport.availableCount > 0);
      best = shouldActivateTop ? top : null;
      const nextSources = shouldActivateTop
        ? sorted.map((src, idx) => ({ ...src, active: idx === 0 }))
        : sorted;
      return {
        lxSources: nextSources,
      };
    });
    if (!skipPersist) {
      persistSources(get());
    }
    return best;
  },

  activateOfficialSource: (id) => {
    const acc = get().accounts.find((a) => a.id === id);
    if (!acc || !acc.loggedIn) return false;
    set({ activeSourceMode: 'official', resolvePriority: 'official_first', activeOfficialId: id, activePlatform: id });
    persistSources(get());
    return true;
  },

  setActivePlatform: (activePlatform) => {
    set({ activePlatform });
    persistSources(get());
  },

  loginPlatform: (id, data) => {
    set((s) => ({
      activePlatform: id,
      accounts: s.accounts.map((a) =>
        a.id === id
          ? {
              ...a,
              loggedIn: true,
              nickname: data.nickname,
              vip: data.vip,
              cookie: data.cookie,
              uid: data.uid,
            }
          : a
      ),
    }));
    persistSources(get());
  },

  updatePlatformCookie: (id, cookie, patch) => {
    if (!cookie.trim()) return;
    set((s) => ({
      accounts: s.accounts.map((a) =>
        a.id === id && a.loggedIn
          ? {
              ...a,
              cookie,
              ...(patch?.nickname ? { nickname: patch.nickname } : {}),
              ...(patch?.vip ? { vip: patch.vip } : {}),
              ...(patch?.uid ? { uid: patch.uid } : {}),
            }
          : a
      ),
    }));
    persistSources(get());
  },

  logoutPlatform: (id) => {
    set((s) => ({
      accounts: s.accounts.map((a) =>
        a.id === id
          ? { ...a, loggedIn: false, nickname: '', vip: '未登录', cookie: undefined, uid: undefined }
          : a
      ),
      activeSourceMode: s.activeSourceMode === 'official' && s.activeOfficialId === id ? 'lx' : s.activeSourceMode,
    }));
    persistSources(get());
  },

  toggleAutoFallback: () => {
    set((s) => ({ autoFallback: !s.autoFallback }));
    persistSources(get());
  },

  toggleSmartDurationGuard: () => {
    set((s) => ({ smartDurationGuard: !s.smartDurationGuard }));
    persistSources(get());
  },

  toggleAllowSimultaneousPlayback: () => {
    const next = !get().allowSimultaneousPlayback;
    set({ allowSimultaneousPlayback: next });
    syncNativeMixAudioPreference(next);
    persistSources(get());
  },

  setIosAllowLossless: (iosAllowLossless) => {
    set({ iosAllowLossless });
    persistSources(get());
  },

  blacklistSourceForTrack: (trackId, sourceKey, meta) => {
    if (!trackId || !sourceKey) return;
    set((s) => {
      const prev = s.blacklistedSourceTracks?.[trackId] || [];
      const keysToAdd = [sourceKey, meta?.sourceLabel].filter((x): x is string => Boolean(x && x.trim()));
      const mergedKeys = Array.from(new Set([...prev, ...keysToAdd]));

      const entrySourceId = meta?.sourceId || sourceKey;
      const entrySourceLabel = meta?.sourceLabel || sourceKey;
      const entryId = `${trackId}::${entrySourceId}`;
      const prevEntries = s.blacklistedEntries || [];
      const hasEntry = prevEntries.some(
        (e) => e.id === entryId || (e.trackId === trackId && (e.sourceId === entrySourceId || e.sourceLabel === entrySourceLabel))
      );
      const nextEntries =
        meta?.trackTitle && !hasEntry
          ? [
              {
                id: entryId,
                trackId,
                trackTitle: meta.trackTitle,
                trackArtist: meta.trackArtist || '未知歌手',
                sourceId: entrySourceId,
                sourceLabel: entrySourceLabel,
                createdAt: Date.now(),
                trackSnapshot: meta.trackSnapshot,
              },
              ...prevEntries,
            ]
          : prevEntries;

      return {
        blacklistedSourceTracks: {
          ...(s.blacklistedSourceTracks || {}),
          [trackId]: mergedKeys,
        },
        blacklistedEntries: nextEntries,
      };
    });
    persistSources(get());
  },

  unblacklistSourceForTrack: (trackId, sourceId, sourceLabel) => {
    if (!trackId) return;
    set((s) => {
      const nextMap = { ...(s.blacklistedSourceTracks || {}) };
      const prev = nextMap[trackId] || [];
      const matchedSource = s.lxSources.find(
        (src) =>
          src.id === sourceId ||
          src.shortName === sourceId ||
          src.name === sourceId ||
          (sourceLabel && (src.shortName === sourceLabel || src.name === sourceLabel))
      );
      const removeSet = new Set(
        [
          sourceId,
          sourceLabel,
          matchedSource?.id,
          matchedSource?.shortName,
          matchedSource?.name,
        ].filter((x): x is string => Boolean(x))
      );
      const remaining = prev.filter((k) => !removeSet.has(k));
      if (remaining.length > 0) {
        nextMap[trackId] = remaining;
      } else {
        delete nextMap[trackId];
      }
      const nextEntries = (s.blacklistedEntries || []).filter(
        (e) =>
          !(
            e.trackId === trackId &&
            (removeSet.has(e.sourceId) || removeSet.has(e.sourceLabel))
          )
      );
      return {
        blacklistedSourceTracks: nextMap,
        blacklistedEntries: nextEntries,
      };
    });
    persistSources(get());
  },

  unblacklistAllForTrack: (trackId) => {
    if (!trackId) return;
    set((s) => {
      const nextMap = { ...(s.blacklistedSourceTracks || {}) };
      delete nextMap[trackId];
      const nextEntries = (s.blacklistedEntries || []).filter((e) => e.trackId !== trackId);
      return {
        blacklistedSourceTracks: nextMap,
        blacklistedEntries: nextEntries,
      };
    });
    persistSources(get());
  },

  clearAllBlacklistedSources: () => {
    set({
      blacklistedSourceTracks: {},
      blacklistedEntries: [],
    });
    persistSources(get());
  },

  setResolvePriority: (resolvePriority) => {
    set((s) => ({
      resolvePriority,
      activeSourceMode:
        resolvePriority === 'official_first' && s.accounts.some((a) => a.loggedIn) ? 'official' : 'lx',
    }));
    persistSources(get());
  },

  setPreferredQuality: (preferredQuality) => {
    const isIos = Capacitor.getPlatform() === 'ios';
    set((s) => ({
      preferredQuality,
      iosAllowLossless: isIos ? preferredQuality === 'Hi-Res' || preferredQuality === 'FLAC' : s.iosAllowLossless,
    }));
    persistSources(get());
  },

  setDownloadQuality: (downloadQuality) => {
    set({ downloadQuality });
    persistSources(get());
  },

  setDownloadDir: (rawDir) => {
    const trimmed = String(rawDir || '').trim();
    // Preserve Windows/Unix absolute paths chosen by Desktop native folder picker (e.g. D:\Music)
    if (/^[a-zA-Z]:[\\/]/.test(trimmed) || trimmed.startsWith('/')) {
      const cleanedAbs = trimmed.replace(/[<>\"|?*]/g, '').replace(/[\\/]+$/, '');
      set({ downloadDir: cleanedAbs || 'TAMusic' });
      persistSources(get());
      return;
    }
    const cleaned = trimmed
      .replace(/\\/g, '/')
      .replace(/^\/+|\/+$/g, '')
      .replace(/\.\./g, '')
      .replace(/[<>:"|?*]/g, '_')
      .trim();
    set({ downloadDir: cleaned || 'TAMusic' });
    persistSources(get());
  },

  setNavidromeConfig: (patch) => {
    set((s) => ({ navidrome: { ...s.navidrome, ...patch } }));
    persistSources(get());
  },

  setWebDavConfig: (patch) => {
    set((s) => ({ webdav: { ...s.webdav, ...patch } }));
    persistSources(get());
  },

  importSanitizedSources: (sources) => {
    if (!sources.length) return;
    set((s) => {
      const map = new Map(s.lxSources.map((x) => [x.id, x]));
      for (const item of sources) {
        if (!map.has(item.id)) map.set(item.id, { ...item, active: false });
      }
      return { lxSources: Array.from(map.values()) };
    });
    persistSources(get());
  },
}));
