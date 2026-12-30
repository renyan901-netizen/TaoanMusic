import { unifiedHttp } from './httpClient';
import { getCurrentChannel } from './appUpdater';
import {
  DEFAULT_PROFILE_VISIBILITY,
  hashLocalPassword,
  useLocalAuthStore,
  type LocalUserAccount,
  type ProfileLayoutMode,
  type ProfileVisibility,
} from '../store/useLocalAuthStore';
import {
  registerLibraryAutoSyncHook,
  useLibraryStore,
  type LikedOpEntry,
  type TrackPlayStat,
} from '../store/useLibraryStore';
import { useListenTogetherStore, type CoListenPartnerStat } from '../store/useListenTogetherStore';
import { useSourceStore } from '../store/useSourceStore';
import type { MixedPlaylist, PlayHistoryItem, UnifiedTrack } from '../types/music';
import type { LxSourceScript } from '../types/source';

const CUSTOM_CLOUD_SYNC_KEY = 'taoan_custom_cloud_sync_url';
const ENV_CLOUD_SYNC_URL = import.meta.env.VITE_CLOUD_SYNC_URL?.trim() || '';

export function getCloudSyncUrl(): string {
  try {
    const custom = localStorage.getItem(CUSTOM_CLOUD_SYNC_KEY)?.trim();
    if (custom) return custom;
  } catch {
    // ignore
  }
  return ENV_CLOUD_SYNC_URL;
}

export function setCustomCloudSyncUrl(rawUrl: string): string {
  const cleaned = rawUrl.trim().replace(/\/+$/, '');
  try {
    if (cleaned) {
      localStorage.setItem(CUSTOM_CLOUD_SYNC_KEY, cleaned);
    } else {
      localStorage.removeItem(CUSTOM_CLOUD_SYNC_KEY);
    }
  } catch {
    // ignore
  }
  return cleaned;
}

export function isCloudSyncConfigured(): boolean {
  return Boolean(getCloudSyncUrl());
}

interface CloudSyncResponse {
  ok: boolean;
  code?: string;
  error?: string;
  created?: boolean;
  merged?: {
    username: string;
    createdAt?: number;
    profile?: {
      uid?: string;
      originalUid?: string;
      displayName?: string;
      bio?: string;
      avatarDataUrl?: string;
      layout?: ProfileLayoutMode;
      visibility?: ProfileVisibility;
      updatedAt?: number;
    };
    library?: {
      likedTrackIds?: string[];
      likedOps?: Record<string, LikedOpEntry>;
      deletedPlaylistIds?: Record<string, number>;
      playlists?: MixedPlaylist[];
      history?: PlayHistoryItem[];
      trackPlayCounts?: Record<string, TrackPlayStat>;
      syncedTracks?: UnifiedTrack[];
      listeningSeconds?: number;
    };
    partnerRemarks?: Record<string, string>;
    coListenStats?: Record<string, CoListenPartnerStat>;
    lxSources?: LxSourceScript[];
  };
}

let syncInFlight = false;
let autoSyncTimer: ReturnType<typeof setTimeout> | null = null;

/**
 * Debounced background cloud sync triggered automatically after user edits
 * (heart/un-heart, create/delete/edit playlist). Zero manual clicks required!
 */
export function scheduleAutoCloudSync(delayMs = 3000) {
  if (!getCloudSyncUrl()) return;
  if (autoSyncTimer) clearTimeout(autoSyncTimer);
  autoSyncTimer = setTimeout(() => {
    autoSyncTimer = null;
    if (getCloudSyncUrl() && useLocalAuthStore.getState().getCurrentAccount()) {
      void syncCurrentAccountWithCloud();
    }
  }, delayMs);
}

registerLibraryAutoSyncHook(() => scheduleAutoCloudSync(3000));

function compactTrackForCloud(t: Record<string, unknown>): UnifiedTrack {
  const coverUrl =
    typeof t.coverUrl === 'string' && /^https?:\/\//i.test(t.coverUrl) && t.coverUrl.length <= 320
      ? t.coverUrl
      : undefined;
  return {
    id: String(t.id || ''),
    title: String(t.title || ''),
    artist: String(t.artist || ''),
    album: String(t.album || ''),
    platform: (t.platform || 'WY') as UnifiedTrack['platform'],
    platformId: t.platformId ? String(t.platformId) : undefined,
    songmid: t.songmid ? String(t.songmid) : undefined,
    hash: t.hash ? String(t.hash) : undefined,
    copyrightId: t.copyrightId ? String(t.copyrightId) : undefined,
    albumId: t.albumId ? String(t.albumId) : undefined,
    duration: Number(t.duration) || 210,
    quality: (t.quality || '320k') as UnifiedTrack['quality'],
    colors: Array.isArray(t.colors) ? (t.colors as [string, string]) : ['#38bdf8', '#818cf8'],
    coverUrl,
  };
}

function collectReferencedTracks(): UnifiedTrack[] {
  const lib = useLibraryStore.getState();
  const knownMap = new Map<string, UnifiedTrack>();
  for (const t of lib.getAllKnownTracks()) {
    if (t?.id && !t.id.startsWith('demo_') && t.platform !== '本地') {
      knownMap.set(t.id, t);
    }
  }
  const neededIds = new Set<string>();
  for (const id of lib.likedTrackIds || []) neededIds.add(id);
  for (const pl of lib.playlists || []) {
    for (const id of pl.trackIds || []) neededIds.add(id);
  }
  const out: UnifiedTrack[] = [];
  for (const id of neededIds) {
    const t = knownMap.get(id);
    if (t) {
      out.push(compactTrackForCloud(t as unknown as Record<string, unknown>));
    }
  }
  return out.slice(0, 1500);
}

function buildLocalSnapshot(account: LocalUserAccount, replaceLiked = false) {
  const lib = useLibraryStore.getState();
  const lt = useListenTogetherStore.getState();

  const cleanLikedIds = (lib.likedTrackIds || []).filter((id) => {
    if (!id || id.startsWith('demo_')) return false;
    return replaceLiked ? Boolean(lib.findTrackById(id)) : true;
  });

  // Keep primary payload ultra-lightweight (< 48 KB) so strict Nginx client_max_body_size NEVER returns 413!
  const compactPlaylists = (lib.playlists || []).slice(0, 30).map((pl) => ({
    ...pl,
    coverUrl:
      typeof pl.coverUrl === 'string' && /^https?:\/\//i.test(pl.coverUrl) && pl.coverUrl.length <= 320
        ? pl.coverUrl
        : undefined,
    trackIds: Array.isArray(pl.trackIds) ? pl.trackIds.slice(0, 400) : [],
  }));

  const compactHistory = (lib.history || []).slice(0, 40).map((h) => ({
    trackId: h.trackId,
    playedAt: h.playedAt,
    progressPct: h.progressPct,
    scrobbled: h.scrobbled,
    trackSnapshot: h.trackSnapshot ? compactTrackForCloud(h.trackSnapshot as unknown as Record<string, unknown>) : undefined,
  }));

  const compactPlayCounts: Record<string, unknown> = {};
  const topCounts = Object.entries(lib.trackPlayCounts || {})
    .sort((a, b) => (b[1].count - a[1].count) || (b[1].lastAt - a[1].lastAt))
    .slice(0, 30);
  for (const [tid, entry] of topCounts) {
    if (entry?.track) {
      compactPlayCounts[tid] = {
        count: entry.count,
        lastAt: entry.lastAt,
        track: compactTrackForCloud(entry.track as unknown as Record<string, unknown>),
      };
    }
  }

  const snapshot = {
    profile: {
      uid: account.uid,
      originalUid: account.originalUid || '',
      displayName: account.displayName,
      bio: account.bio || '',
      avatarDataUrl:
        account.avatarDataUrl && account.avatarDataUrl.length <= 18000 ? account.avatarDataUrl : undefined,
      layout: account.layout || 'compact',
      visibility: account.visibility || DEFAULT_PROFILE_VISIBILITY,
      createdAt: account.createdAt,
      updatedAt: Date.now(),
    },
    library: {
      likedTrackIds: cleanLikedIds.slice(0, 1500),
      likedOps: Object.fromEntries(
        Object.entries(lib.likedOps || {})
          .sort((a, b) => (b[1].ts || 0) - (a[1].ts || 0))
          .slice(0, 400)
      ),
      deletedPlaylistIds: lib.deletedPlaylistIds || {},
      playlists: compactPlaylists,
      history: compactHistory,
      trackPlayCounts: compactPlayCounts,
      listeningSeconds: lib.listeningSeconds || 0,
    },
    partnerRemarks: lt.partnerRemarks || {},
    coListenStats: lt.coListenStats || {},
    lxSources: [] as LxSourceScript[],
  };

  // Hard 46 KB safety guard against strict Nginx client_max_body_size
  if (JSON.stringify(snapshot).length > 46000) {
    snapshot.profile.avatarDataUrl = undefined;
  }
  if (JSON.stringify(snapshot).length > 46000) {
    snapshot.library.history = snapshot.library.history.slice(0, 15);
  }
  if (JSON.stringify(snapshot).length > 46000) {
    snapshot.library.likedTrackIds = snapshot.library.likedTrackIds.slice(0, 400);
  }

  return snapshot;
}

/**
 * Uploads full local red-heart & custom playlist track metadata in <=32 KB chunks
 * so 1,000+ tracks NEVER hit Nginx HTTP 413!
 */
async function uploadTracksChunked(username: string, passwordHash: string) {
  const syncUrl = getCloudSyncUrl();
  if (!syncUrl) return;
  const channel = getCurrentChannel();
  const tracks = collectReferencedTracks();

  const chunks: UnifiedTrack[][] = [];
  let cur: UnifiedTrack[] = [];
  let curBytes = 0;
  for (const t of tracks) {
    const est = JSON.stringify(t).length + 2;
    if (cur.length > 0 && curBytes + est > 30000) {
      chunks.push(cur);
      cur = [];
      curBytes = 0;
    }
    cur.push(t);
    curBytes += est;
  }
  if (cur.length > 0) chunks.push(cur);

  for (let i = 0; i < chunks.length; i += 1) {
    await unifiedHttp({
      url: syncUrl,
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      timeout: 12000,
      body: {
        mode: 'sync_tracks',
        channel,
        username,
        passwordHash,
        syncedTracks: chunks[i],
      },
    }).catch(() => {});
  }
}

function applyMergedCloudData(
  merged: NonNullable<CloudSyncResponse['merged']>,
  passwordHash: string,
  selectAsCurrent = false
) {
  const auth = useLocalAuthStore.getState();
  const existing = auth.accounts.find((a) => a.username.toLowerCase() === merged.username.toLowerCase());
  const p = merged.profile || {};

  const nextAccount: LocalUserAccount = {
    username: existing?.username || merged.username,
    passwordHash: existing?.passwordHash || passwordHash,
    uid: p.uid || existing?.uid || String(10000000 + Math.floor(Math.random() * 89999999)),
    originalUid: p.originalUid || existing?.originalUid,
    displayName: p.displayName || existing?.displayName || merged.username,
    bio: p.bio ?? existing?.bio ?? '',
    avatarDataUrl: p.avatarDataUrl || existing?.avatarDataUrl,
    cardBgDataUrl: existing?.cardBgDataUrl,
    layout: p.layout || existing?.layout || 'compact',
    visibility: p.visibility || existing?.visibility || { ...DEFAULT_PROFILE_VISIBILITY },
    createdAt: merged.createdAt || existing?.createdAt || Date.now(),
  };

  auth.upsertCloudAccount(nextAccount, selectAsCurrent);

  if (merged.library) {
    useLibraryStore.getState().mergeSyncedData({
      playlists: merged.library.playlists,
      history: merged.library.history,
      likedTrackIds: merged.library.likedTrackIds,
      likedOps: merged.library.likedOps,
      deletedPlaylistIds: merged.library.deletedPlaylistIds,
      trackPlayCounts: merged.library.trackPlayCounts,
      syncedTracks: merged.library.syncedTracks,
      listeningSeconds: merged.library.listeningSeconds,
    });
  }

  if (merged.partnerRemarks && typeof merged.partnerRemarks === 'object') {
    const lt = useListenTogetherStore.getState();
    for (const [key, remark] of Object.entries(merged.partnerRemarks)) {
      if (remark && !lt.partnerRemarks[key]) {
        lt.setPartnerRemark(key, remark);
      }
    }
  }

  if (merged.coListenStats && typeof merged.coListenStats === 'object') {
    useListenTogetherStore.getState().mergeCoListenStats(merged.coListenStats);
  }

  if (Array.isArray(merged.lxSources) && merged.lxSources.length) {
    const srcStore = useSourceStore.getState();
    const existingIds = new Set(srcStore.lxSources.map((s) => s.id));
    for (const s of merged.lxSources) {
      if (s?.id && s?.code && !existingIds.has(s.id)) {
        srcStore.addLxSource({
          ...s,
          name: s.name || '云端同步音源',
          shortName: s.shortName || (s.name || '自定义').slice(0, 4),
          version: s.version || '1.0',
          author: s.author || '云端同步',
          sourceUrl: s.sourceUrl || '',
          platforms: Array.isArray(s.platforms) && s.platforms.length ? s.platforms : ['WY', 'TX', 'KG', 'KW'],
          maxQuality: s.maxQuality || 'FLAC',
          ping: typeof s.ping === 'number' ? s.ping : 0,
          active: false,
          importedAt: s.importedAt || Date.now(),
        });
      }
    }
  }
}

/**
 * Registers a new account with cloud username-uniqueness verification.
 * Blocks duplicate usernames in the same channel; gracefully falls back to local registration if offline.
 */
export async function registerWithCloudCheck(
  rawUsername: string,
  rawPassword: string,
  rawDisplayName?: string
): Promise<{ ok: boolean; message: string }> {
  const username = rawUsername.trim();
  const password = rawPassword.trim();
  if (username.length < 2 || username.length > 24) {
    return { ok: false, message: '账号长度需在 2~24 个字符之间' };
  }
  if (password.length < 4) {
    return { ok: false, message: '密码至少需要 4 位字符' };
  }

  const auth = useLocalAuthStore.getState();
  if (auth.accounts.some((a) => a.username.toLowerCase() === username.toLowerCase())) {
    return { ok: false, message: `本地账号「${username}」已存在，请换一个或直接登录` };
  }

  const syncUrl = getCloudSyncUrl();
  if (!syncUrl) {
    return useLocalAuthStore.getState().register(username, password, rawDisplayName);
  }

  const passwordHash = hashLocalPassword(username, password);
  const candidateUid = String(10000000 + Math.floor(Math.random() * 89999999));

  try {
    const res = await unifiedHttp({
      url: syncUrl,
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      timeout: 9000,
      body: {
        mode: 'register',
        channel: getCurrentChannel(),
        username,
        passwordHash,
        profile: {
          uid: candidateUid,
          displayName: rawDisplayName?.trim() || username,
          bio: '',
          layout: 'compact',
          visibility: DEFAULT_PROFILE_VISIBILITY,
          createdAt: Date.now(),
          updatedAt: Date.now(),
        },
      },
    });
    const data = res.data as CloudSyncResponse;
    if (res.status === 409 || data?.code === 'USERNAME_TAKEN') {
      return {
        ok: false,
        message: data?.error || '该账号已被注册，请更换账号名或直接登录',
      };
    }
    if (res.status >= 200 && res.status < 300 && data?.ok && data.merged) {
      applyMergedCloudData(data.merged, passwordHash, true);
      void syncCurrentAccountWithCloud();
      return { ok: true, message: `注册成功，欢迎你 ${data.merged.profile?.displayName || username}` };
    }
  } catch {
    // Offline fallback: allow local registration; future sync is still protected by server UID guard
  }

  const localRes = useLocalAuthStore.getState().register(username, password, rawDisplayName);
  if (localRes.ok) {
    void syncCurrentAccountWithCloud();
  }
  return localRes;
}

/**
 * Silent, non-destructive two-way cloud sync for the currently logged-in account.
 * Respects tombstone deletions (likedOps / deletedPlaylistIds) so removed items never resurrect.
 */
export async function syncCurrentAccountWithCloud(options?: {
  replaceLiked?: boolean;
}): Promise<{ ok: boolean; message?: string }> {
  const syncUrl = getCloudSyncUrl();
  if (!syncUrl) {
    return { ok: false, message: '当前为纯离线模式，如需多端同步请先配置自建同步服务器地址' };
  }
  if (syncInFlight) return { ok: false, message: '同步进行中' };
  const acc = useLocalAuthStore.getState().getCurrentAccount();
  if (!acc) return { ok: false, message: '未登录软件账号' };

  syncInFlight = true;
  try {
    const snapshot = buildLocalSnapshot(acc, Boolean(options?.replaceLiked));
    const res = await unifiedHttp({
      url: syncUrl,
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      timeout: 12000,
      body: {
        mode: 'sync',
        channel: getCurrentChannel(),
        username: acc.username,
        passwordHash: acc.passwordHash,
        ...(options?.replaceLiked ? { replaceLiked: true } : {}),
        ...snapshot,
      },
    });
    const data = res.data as CloudSyncResponse;
    if (res.status >= 200 && res.status < 300 && data?.ok && data.merged) {
      applyMergedCloudData(data.merged, acc.passwordHash, false);
      await uploadTracksChunked(acc.username, acc.passwordHash);
      const libAfter = useLibraryStore.getState();
      const visibleLikedCount = (libAfter.likedTrackIds || []).filter(
        (id) => !id.startsWith('demo_') && Boolean(libAfter.findTrackById(id))
      ).length;
      return {
        ok: true,
        message: options?.replaceLiked
          ? `已以本机为准覆盖云端红心（共 ${visibleLikedCount} 首）`
          : '账号、本地红心歌单与一起听数据已云端同步',
      };
    }
    return { ok: false, message: data?.error || `云端同步暂不可用 (HTTP ${res.status})` };
  } catch {
    return { ok: false, message: '网络暂不可用，已保留本地数据' };
  } finally {
    syncInFlight = false;
  }
}

/**
 * Login with seamless cloud roaming:
 * 1. Tries local login first (instant, works offline);
 * 2. If account doesn't exist on this device (e.g. brand-new PC), pulls & restores it from cloud!
 */
export async function loginWithCloudFallback(
  rawUsername: string,
  rawPassword: string
): Promise<{ ok: boolean; message: string; fromCloud?: boolean }> {
  const username = rawUsername.trim();
  const password = rawPassword.trim();
  if (!username || !password) {
    return { ok: false, message: '请输入用户名和密码' };
  }

  const localRes = useLocalAuthStore.getState().login(username, password);
  if (localRes.ok) {
    void syncCurrentAccountWithCloud();
    return { ok: true, message: localRes.message };
  }

  const syncUrl = getCloudSyncUrl();
  if (!syncUrl) {
    return localRes;
  }

  const passwordHash = hashLocalPassword(username, password);
  try {
    const res = await unifiedHttp({
      url: syncUrl,
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      timeout: 12000,
      body: {
        mode: 'login',
        channel: getCurrentChannel(),
        username,
        passwordHash,
      },
    });
    const data = res.data as CloudSyncResponse;
    if (res.status >= 200 && res.status < 300 && data?.ok && data.merged) {
      applyMergedCloudData(data.merged, passwordHash, true);
      return {
        ok: true,
        fromCloud: true,
        message: `欢迎回来，${data.merged.profile?.displayName || username}（已从云端同步全量数据）`,
      };
    }
    if (data?.code === 'WRONG_PASSWORD') {
      return { ok: false, message: '账号或密码不正确' };
    }
    if (data?.code === 'NOT_FOUND') {
      return {
        ok: false,
        message: '云端暂未找到该账号，请先在手机版「本地账号」中点一次「立即云端同步」',
      };
    }
    return { ok: false, message: data?.error || localRes.message };
  } catch {
    return { ok: false, message: '云端连接超时，请检查网络后重试' };
  }
}
