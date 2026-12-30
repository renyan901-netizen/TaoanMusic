import { create } from 'zustand';
import { get as idbGet, set as idbSet } from 'idb-keyval';
import { Preferences } from '@capacitor/preferences';
import type { UnifiedTrack } from '../types/music';

export interface CoListenPartnerStat {
  key: string;
  partnerName: string;
  partnerUid?: string;
  seconds: number;
  lastAt: number;
}

export interface LobbyOnlineUser {
  clientId: string;
  uid?: string;
  name: string;
}

export interface IncomingRoomInvite {
  inviteId: string;
  fromClientId: string;
  fromName: string;
  fromAvatar?: string;
  roomCode: string;
  trackTitle?: string;
  trackArtist?: string;
  ts: number;
}

export interface RoomPermissions {
  hostCanSwitchTrack: boolean;
  hostCanSwitchPlaylist: boolean;
  memberCanSwitchTrack: boolean;
  memberCanSwitchPlaylist: boolean;
  memberCanControlPlayback: boolean;
}

export interface RoomMember {
  clientId: string;
  name: string;
  uid?: string;
  avatar?: string;
  isHost: boolean;
  joinedAt: number;
}

export interface RoomChatMessage {
  id: string;
  sender: string;
  isHost: boolean;
  text: string;
  ts: number;
}

export interface RemarkEditorTarget {
  key: string;
  originalName: string;
  currentRemark: string;
}

export function getPartnerCanonicalKey(info: { key?: string; uid?: string; name?: string }): string {
  if (info.key && info.key.trim()) return info.key.trim();
  if (info.uid && info.uid.trim()) return `uid_${info.uid.trim()}`;
  const normName = (info.name || '好友').trim().toLowerCase();
  return `name_${normName || 'friend'}`;
}

export const DEFAULT_ROOM_PERMISSIONS: RoomPermissions = {
  hostCanSwitchTrack: true,
  hostCanSwitchPlaylist: true,
  memberCanSwitchTrack: true,
  memberCanSwitchPlaylist: true,
  memberCanControlPlayback: true,
};

interface ListenTogetherState {
  workerUrl: string;
  clientId: string;
  connected: boolean;
  connecting: boolean;
  roomCode: string;
  isHost: boolean;
  hostClientId: string;
  seq: number;
  queueOwnerName: string;
  sharedQueueIds: string[];
  permissions: RoomPermissions;
  members: RoomMember[];
  chatMessages: RoomChatMessage[];
  lastRoomTrack: UnifiedTrack | null;
  lastServerPlaying: boolean;
  lastServerPositionSec: number;
  lastServerTs: number;
  clockOffsetMs: number;
  coListenStats: Record<string, CoListenPartnerStat>;
  partnerRemarks: Record<string, string>;
  editingRemarkTarget: RemarkEditorTarget | null;
  danmakuEnabled: boolean;
  lobbyConnected: boolean;
  onlineUsers: LobbyOnlineUser[];
  incomingInvite: IncomingRoomInvite | null;
  hydrated: boolean;

  hydrate: () => Promise<void>;
  setWorkerUrl: (url: string) => void;
  setConnectionState: (patch: Partial<ListenTogetherState>) => void;
  setLobbyState: (patch: { lobbyConnected?: boolean; onlineUsers?: LobbyOnlineUser[] }) => void;
  setIncomingInvite: (invite: IncomingRoomInvite | null) => void;
  appendChat: (msg: RoomChatMessage) => void;
  recordCoListenSeconds: (delta: number) => void;
  flushCoListenStats: () => void;
  mergeCoListenStats: (incoming: Record<string, CoListenPartnerStat>) => void;
  setPartnerRemark: (key: string, remark: string, fallbackName?: string) => void;
  openRemarkEditor: (info: { key?: string; uid?: string; name: string }) => void;
  closeRemarkEditor: () => void;
  getPartnerDisplayName: (info: { key?: string; uid?: string; name?: string }) => string;
  toggleDanmaku: () => void;
  resetRoom: () => void;
}

const STORAGE_KEY = 'tamusic_listen_together_v1';
const COLISTEN_PREF_KEY = 'tamusic_colisten_stats_v1';
const PARTNER_REMARKS_PREF_KEY = 'tamusic_partner_remarks_v1';
export const DEFAULT_LISTEN_TOGETHER_URL = import.meta.env.VITE_LISTEN_TOGETHER_URL?.trim() || '';

let coListenUnsavedSec = 0;

function persistLtData(
  workerUrl: string,
  clientId: string,
  coListenStats: Record<string, CoListenPartnerStat>,
  partnerRemarks: Record<string, string>
) {
  void idbSet(STORAGE_KEY, { workerUrl, clientId, coListenStats, partnerRemarks }).catch(() => {});
  try {
    void Preferences.set({ key: COLISTEN_PREF_KEY, value: JSON.stringify(coListenStats) }).catch(() => {});
    void Preferences.set({ key: PARTNER_REMARKS_PREF_KEY, value: JSON.stringify(partnerRemarks) }).catch(() => {});
  } catch {
    // ignore
  }
}

function makeClientId(): string {
  return `ta_${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36).slice(-4)}`;
}

/**
 * Merges duplicate co-listen partner records belonging to the same person
 * (e.g. after remote UID override in admin dashboard or migrating from legacy `name_` key to `uid_` key),
 * summing their listening seconds, keeping the latest UID/key, and migrating any saved remark to the canonical key.
 */
function consolidateCoListenData(
  stats: Record<string, CoListenPartnerStat>,
  remarks: Record<string, string>
): { stats: Record<string, CoListenPartnerStat>; remarks: Record<string, string>; changed: boolean } {
  const entries = Object.values(stats || {}).filter((x) => x && x.key && x.seconds > 0);
  const byNormName = new Map<string, CoListenPartnerStat[]>();
  for (const item of entries) {
    const norm = (item.partnerName || '').trim().toLowerCase();
    const bucketKey = norm || item.key;
    const list = byNormName.get(bucketKey) || [];
    list.push(item);
    byNormName.set(bucketKey, list);
  }

  const nextStats: Record<string, CoListenPartnerStat> = {};
  const nextRemarks: Record<string, string> = { ...(remarks || {}) };
  let changed = false;

  for (const group of byNormName.values()) {
    if (group.length === 1) {
      const only = group[0];
      nextStats[only.key] = only;
      continue;
    }
    changed = true;
    // Prefer the most recently active entry that has a real UID; fallback to latest lastAt
    const sorted = [...group].sort((a, b) => {
      const aHasUid = a.partnerUid ? 1 : 0;
      const bHasUid = b.partnerUid ? 1 : 0;
      if (b.lastAt !== a.lastAt) return b.lastAt - a.lastAt;
      return bHasUid - aHasUid;
    });
    const canonical = sorted.find((x) => Boolean(x.partnerUid)) || sorted[0];
    const totalSeconds = group.reduce((sum, x) => sum + (x.seconds || 0), 0);
    const latestAt = Math.max(...group.map((x) => x.lastAt || 0));

    // Migrate any remark attached to older/legacy keys onto the canonical key
    let migratedRemark = nextRemarks[canonical.key];
    for (const item of group) {
      if (!migratedRemark && nextRemarks[item.key]) {
        migratedRemark = nextRemarks[item.key];
      }
      if (item.key !== canonical.key && nextRemarks[item.key]) {
        delete nextRemarks[item.key];
      }
    }
    const normNameKey = `name_${(canonical.partnerName || '').trim().toLowerCase()}`;
    if (!migratedRemark && nextRemarks[normNameKey]) {
      migratedRemark = nextRemarks[normNameKey];
    }
    if (migratedRemark) {
      nextRemarks[canonical.key] = migratedRemark;
    }

    nextStats[canonical.key] = {
      key: canonical.key,
      partnerName: canonical.partnerName,
      partnerUid: canonical.partnerUid,
      seconds: totalSeconds,
      lastAt: latestAt,
    };
  }

  return { stats: nextStats, remarks: nextRemarks, changed };
}

export const useListenTogetherStore = create<ListenTogetherState>((set, get) => ({
  workerUrl: DEFAULT_LISTEN_TOGETHER_URL,
  clientId: makeClientId(),
  connected: false,
  connecting: false,
  roomCode: '',
  isHost: false,
  hostClientId: '',
  seq: 0,
  queueOwnerName: '',
  sharedQueueIds: [],
  permissions: { ...DEFAULT_ROOM_PERMISSIONS },
  members: [],
  chatMessages: [],
  lastRoomTrack: null,
  lastServerPlaying: false,
  lastServerPositionSec: 0,
  lastServerTs: 0,
  clockOffsetMs: 0,
  coListenStats: {},
  partnerRemarks: {},
  editingRemarkTarget: null,
  danmakuEnabled: true,
  lobbyConnected: false,
  onlineUsers: [],
  incomingInvite: null,
  hydrated: false,

  hydrate: async () => {
    try {
      const [saved, prefRes, remarkPrefRes] = await Promise.all([
        idbGet<{
          workerUrl?: string;
          clientId?: string;
          coListenStats?: Record<string, CoListenPartnerStat>;
          partnerRemarks?: Record<string, string>;
        }>(STORAGE_KEY),
        Preferences.get({ key: COLISTEN_PREF_KEY }).catch(() => ({ value: null })),
        Preferences.get({ key: PARTNER_REMARKS_PREF_KEY }).catch(() => ({ value: null })),
      ]);
      let prefStats: Record<string, CoListenPartnerStat> = {};
      if (prefRes?.value) {
        try {
          prefStats = JSON.parse(prefRes.value) as Record<string, CoListenPartnerStat>;
        } catch {
          prefStats = {};
        }
      }
      let prefRemarks: Record<string, string> = {};
      if (remarkPrefRes?.value) {
        try {
          const parsed = JSON.parse(remarkPrefRes.value);
          if (parsed && typeof parsed === 'object') {
            prefRemarks = parsed as Record<string, string>;
          }
        } catch {
          prefRemarks = {};
        }
      }
      // Merge IDB and Native Preferences (keep max seconds per partner)
      const mergedStats: Record<string, CoListenPartnerStat> = { ...prefStats };
      if (saved?.coListenStats) {
        for (const [k, v] of Object.entries(saved.coListenStats)) {
          const prev = mergedStats[k];
          if (!prev || v.seconds >= prev.seconds) {
            mergedStats[k] = v;
          }
        }
      }
      const mergedRemarks: Record<string, string> = { ...prefRemarks };
      if (saved?.partnerRemarks && typeof saved.partnerRemarks === 'object') {
        for (const [k, v] of Object.entries(saved.partnerRemarks)) {
          if (typeof v === 'string' && v.trim()) {
            mergedRemarks[k] = v.trim().slice(0, 16);
          }
        }
      }

      // Automatically consolidate duplicate entries for the same partner (e.g. after remote UID override)
      const consolidated = consolidateCoListenData(mergedStats, mergedRemarks);
      const finalStats = consolidated.stats;
      const finalRemarks = consolidated.remarks;

      if (saved) {
        const savedUrl = (saved.workerUrl || '').trim();
        const migratedUrl =
          !savedUrl || savedUrl.includes('workers.dev')
            ? DEFAULT_LISTEN_TOGETHER_URL
            : savedUrl;
        const finalClientId = saved.clientId || makeClientId();
        set({
          workerUrl: migratedUrl,
          clientId: finalClientId,
          coListenStats: finalStats,
          partnerRemarks: finalRemarks,
          hydrated: true,
        });
        if (consolidated.changed) {
          persistLtData(migratedUrl, finalClientId, finalStats, finalRemarks);
        }
      } else {
        set({
          workerUrl: DEFAULT_LISTEN_TOGETHER_URL,
          coListenStats: finalStats,
          partnerRemarks: finalRemarks,
          hydrated: true,
        });
      }
    } catch {
      set({ hydrated: true });
    }
  },

  setWorkerUrl: (rawUrl) => {
    const cleaned = rawUrl.trim().replace(/\/+$/, '');
    set((s) => {
      persistLtData(cleaned, s.clientId, s.coListenStats, s.partnerRemarks);
      return { workerUrl: cleaned };
    });
  },

  setConnectionState: (patch) => set((s) => ({ ...s, ...patch })),

  setLobbyState: (patch) => set((s) => ({ ...s, ...patch })),

  setIncomingInvite: (incomingInvite) => set({ incomingInvite }),

  appendChat: (msg) =>
    set((s) => ({
      chatMessages: [...s.chatMessages.slice(-49), msg],
    })),

  recordCoListenSeconds: (delta) => {
    const inc = Math.max(0, Math.round(delta));
    if (inc <= 0) return;
    const state = get();
    if (!state.connected || state.members.length < 2) return;
    const partners = state.members.filter((m) => m.clientId !== state.clientId);
    if (!partners.length) return;

    const now = Date.now();
    const nextStats: Record<string, CoListenPartnerStat> = { ...state.coListenStats };
    const nextRemarks: Record<string, string> = { ...state.partnerRemarks };
    let remarksMigrated = false;

    for (const p of partners) {
      const displayName = (p.name || '好友').trim();
      const key = p.uid ? `uid_${p.uid}` : `name_${displayName.toLowerCase()}`;
      let existing = nextStats[key];
      // If partner's UID changed (e.g. remote UID override), seamlessly merge their previous record into the new key!
      if (!existing && displayName) {
        const normName = displayName.toLowerCase();
        const prevMatch = Object.values(nextStats).find(
          (item) => item.key !== key && item.partnerName.trim().toLowerCase() === normName
        );
        if (prevMatch) {
          existing = prevMatch;
          delete nextStats[prevMatch.key];
          if (nextRemarks[prevMatch.key] && !nextRemarks[key]) {
            nextRemarks[key] = nextRemarks[prevMatch.key];
            delete nextRemarks[prevMatch.key];
            remarksMigrated = true;
          }
        }
      }
      nextStats[key] = {
        key,
        partnerName: displayName,
        partnerUid: p.uid || existing?.partnerUid,
        seconds: (existing?.seconds || 0) + inc,
        lastAt: now,
      };
    }

    set(remarksMigrated ? { coListenStats: nextStats, partnerRemarks: nextRemarks } : { coListenStats: nextStats });
    coListenUnsavedSec += inc;
    if (coListenUnsavedSec >= 15 || remarksMigrated) {
      coListenUnsavedSec = 0;
      persistLtData(state.workerUrl, state.clientId, nextStats, nextRemarks);
    }
  },

  flushCoListenStats: () => {
    if (coListenUnsavedSec <= 0) return;
    coListenUnsavedSec = 0;
    const s = get();
    persistLtData(s.workerUrl, s.clientId, s.coListenStats, s.partnerRemarks);
  },

  mergeCoListenStats: (incoming) => {
    if (!incoming || typeof incoming !== 'object') return;
    set((s) => {
      const next: Record<string, CoListenPartnerStat> = { ...(s.coListenStats || {}) };
      for (const [k, stat] of Object.entries(incoming)) {
        if (!stat || typeof stat !== 'object') continue;
        const key = String(stat.key || k || '').trim();
        if (!key) continue;
        const prev = next[key];
        if (!prev) {
          next[key] = {
            key,
            partnerName: String(stat.partnerName || '好友').slice(0, 32),
            partnerUid: stat.partnerUid ? String(stat.partnerUid).slice(0, 24) : undefined,
            seconds: Math.max(0, Number(stat.seconds) || 0),
            lastAt: Number(stat.lastAt) || Date.now(),
          };
        } else {
          next[key] = {
            key,
            partnerName:
              (Number(stat.lastAt) || 0) >= (prev.lastAt || 0) && stat.partnerName
                ? stat.partnerName
                : prev.partnerName,
            partnerUid: prev.partnerUid || stat.partnerUid,
            seconds: Math.max(prev.seconds || 0, Number(stat.seconds) || 0),
            lastAt: Math.max(prev.lastAt || 0, Number(stat.lastAt) || 0),
          };
        }
      }
      const consolidated = consolidateCoListenData(next, s.partnerRemarks);
      persistLtData(s.workerUrl, s.clientId, consolidated.stats, consolidated.remarks);
      return { coListenStats: consolidated.stats, partnerRemarks: consolidated.remarks };
    });
  },

  setPartnerRemark: (key, remark, fallbackName) => {
    const cleanKey = key.trim();
    if (!cleanKey) return;
    const cleaned = remark.trim().slice(0, 16);
    set((s) => {
      const nextRemarks = { ...s.partnerRemarks };
      if (cleaned) {
        nextRemarks[cleanKey] = cleaned;
      } else {
        delete nextRemarks[cleanKey];
        if (fallbackName) {
          const legacyNameKey = `name_${fallbackName.trim().toLowerCase()}`;
          if (legacyNameKey !== cleanKey && nextRemarks[legacyNameKey]) {
            delete nextRemarks[legacyNameKey];
          }
        }
      }
      persistLtData(s.workerUrl, s.clientId, s.coListenStats, nextRemarks);
      return { partnerRemarks: nextRemarks };
    });
  },

  openRemarkEditor: (info) => {
    const s = get();
    const key = getPartnerCanonicalKey(info);
    const originalName = (info.name || '好友').trim() || '好友';
    const currentRemark =
      s.partnerRemarks[key] ||
      (info.uid ? s.partnerRemarks[`uid_${info.uid.trim()}`] : '') ||
      s.partnerRemarks[`name_${originalName.toLowerCase()}`] ||
      '';
    set({
      editingRemarkTarget: {
        key,
        originalName,
        currentRemark,
      },
    });
  },

  closeRemarkEditor: () => set({ editingRemarkTarget: null }),

  getPartnerDisplayName: (info) => {
    const s = get();
    const remarks = s.partnerRemarks;
    const fallback = (info.name || '').trim() || '好友';
    if (info.key && remarks[info.key]) return remarks[info.key];
    if (info.uid && remarks[`uid_${info.uid.trim()}`]) return remarks[`uid_${info.uid.trim()}`];
    const normName = (info.name || '').trim().toLowerCase();
    if (normName) {
      if (remarks[`name_${normName}`]) return remarks[`name_${normName}`];
      // Match against known coListenStats or active room members by nickname (handles chat/invite where only name is sent)
      for (const m of s.members) {
        if (m.clientId !== s.clientId && m.name.trim().toLowerCase() === normName) {
          const mk = getPartnerCanonicalKey({ uid: m.uid, name: m.name });
          if (remarks[mk]) return remarks[mk];
        }
      }
      for (const stat of Object.values(s.coListenStats)) {
        if (stat.partnerName.trim().toLowerCase() === normName && remarks[stat.key]) {
          return remarks[stat.key];
        }
      }
    }
    return fallback;
  },

  toggleDanmaku: () =>
    set((s) => ({
      danmakuEnabled: !s.danmakuEnabled,
    })),

  resetRoom: () => {
    get().flushCoListenStats();
    set({
      connected: false,
      connecting: false,
      roomCode: '',
      isHost: false,
      hostClientId: '',
      seq: 0,
      queueOwnerName: '',
      sharedQueueIds: [],
      permissions: { ...DEFAULT_ROOM_PERMISSIONS },
      members: [],
      chatMessages: [],
      lastRoomTrack: null,
      lastServerPlaying: false,
      lastServerPositionSec: 0,
      lastServerTs: 0,
    });
  },
}));
