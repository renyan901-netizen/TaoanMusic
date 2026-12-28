import { create } from 'zustand';
import { get as idbGet, set as idbSet } from 'idb-keyval';
import { Preferences } from '@capacitor/preferences';

export type ProfileLayoutMode = 'compact' | 'centered' | 'minimal' | 'vinyl';

export interface ProfileVisibility {
  showAvatar: boolean;
  showName: boolean;
  showId: boolean;
  showTitle: boolean;
  showBio: boolean;
  showQuickActions: boolean;
  showStats: boolean;
  showHistory: boolean;
}

export interface LocalUserAccount {
  username: string; // unique locally (case-insensitive)
  passwordHash: string;
  uid: string; // 8-digit local display ID
  originalUid?: string; // preserved original ID before any admin override
  displayName: string;
  bio: string;
  avatarDataUrl?: string;
  cardBgDataUrl?: string;
  layout: ProfileLayoutMode;
  visibility: ProfileVisibility;
  createdAt: number;
}

export const DEFAULT_PROFILE_VISIBILITY: ProfileVisibility = {
  showAvatar: true,
  showName: true,
  showId: true,
  showTitle: true,
  showBio: true,
  showQuickActions: true,
  showStats: true,
  showHistory: true,
};

interface LocalAuthState {
  accounts: LocalUserAccount[];
  currentUsername: string | null;
  hydrated: boolean;

  hydrate: () => Promise<void>;
  getCurrentAccount: () => LocalUserAccount | null;
  register: (
    username: string,
    password: string,
    displayName?: string
  ) => { ok: boolean; message: string };
  login: (username: string, password: string) => { ok: boolean; message: string };
  logout: () => void;
  updateCurrentProfile: (
    patch: Partial<
      Pick<LocalUserAccount, 'displayName' | 'bio' | 'avatarDataUrl' | 'cardBgDataUrl' | 'layout' | 'visibility'>
    >
  ) => void;
  applyServerUidOverride: (newUid: string) => boolean;
  upsertCloudAccount: (account: LocalUserAccount, selectAsCurrent?: boolean) => void;
}

const STORAGE_KEY = 'tamusic_local_auth_v1';

// Deterministic salted hash for local password verification (no external deps)
export function hashLocalPassword(username: string, password: string): string {
  const input = `tamusic::${username.trim().toLowerCase()}::${password}`;
  let h1 = 0xdeadbeef ^ input.length;
  let h2 = 0x41c6ce57 ^ input.length;
  for (let i = 0; i < input.length; i += 1) {
    const ch = input.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return `${(h1 >>> 0).toString(16).padStart(8, '0')}${(h2 >>> 0).toString(16).padStart(8, '0')}`;
}

function generateLocalUid(): string {
  return String(10000000 + Math.floor(Math.random() * 89999999));
}

function persistAuth(state: LocalAuthState) {
  const payload = {
    accounts: state.accounts,
    currentUsername: state.currentUsername,
  };
  void idbSet(STORAGE_KEY, payload).catch(() => {});
  try {
    // Also persist lightweight auth backup in Android Native SharedPreferences so login state survives cache wipes
    const lightAccounts = state.accounts.map((a) => ({
      ...a,
      avatarDataUrl: a.avatarDataUrl && a.avatarDataUrl.length < 24000 ? a.avatarDataUrl : undefined,
      cardBgDataUrl: undefined,
    }));
    void Preferences.set({
      key: STORAGE_KEY,
      value: JSON.stringify({ accounts: lightAccounts, currentUsername: state.currentUsername }),
    }).catch(() => {});
  } catch {
    // ignore
  }
}

export const useLocalAuthStore = create<LocalAuthState>((set, get) => ({
  accounts: [],
  currentUsername: null,
  hydrated: false,

  hydrate: async () => {
    try {
      const [saved, prefRes] = await Promise.all([
        idbGet<{ accounts?: LocalUserAccount[]; currentUsername?: string | null }>(STORAGE_KEY),
        Preferences.get({ key: STORAGE_KEY }).catch(() => ({ value: null })),
      ]);
      let prefSaved: { accounts?: LocalUserAccount[]; currentUsername?: string | null } | null = null;
      if (prefRes?.value) {
        try {
          prefSaved = JSON.parse(prefRes.value) as { accounts?: LocalUserAccount[]; currentUsername?: string | null };
        } catch {
          prefSaved = null;
        }
      }
      const source = saved?.accounts?.length ? saved : prefSaved;
      if (source) {
        const accounts = Array.isArray(source.accounts) ? source.accounts : [];
        const rawCur = source.currentUsername || prefSaved?.currentUsername || null;
        const validCurrent = rawCur && accounts.some((a) => a.username === rawCur) ? rawCur : null;
        set({ accounts, currentUsername: validCurrent, hydrated: true });
      } else {
        set({ hydrated: true });
      }
    } catch {
      set({ hydrated: true });
    }
  },

  getCurrentAccount: () => {
    const { accounts, currentUsername } = get();
    if (!currentUsername) return null;
    return accounts.find((a) => a.username === currentUsername) || null;
  },

  register: (rawUsername, rawPassword, rawDisplayName) => {
    const username = rawUsername.trim();
    const password = rawPassword.trim();
    if (username.length < 2 || username.length > 24) {
      return { ok: false, message: '账号长度需在 2~24 个字符之间' };
    }
    if (password.length < 4) {
      return { ok: false, message: '密码至少需要 4 位字符' };
    }
    const exists = get().accounts.some((a) => a.username.toLowerCase() === username.toLowerCase());
    if (exists) {
      return { ok: false, message: `本地账号「${username}」已存在，请换一个或直接登录` };
    }

    const newAcc: LocalUserAccount = {
      username,
      passwordHash: hashLocalPassword(username, password),
      uid: generateLocalUid(),
      displayName: rawDisplayName?.trim() || username,
      bio: '',
      layout: 'compact',
      visibility: { ...DEFAULT_PROFILE_VISIBILITY },
      createdAt: Date.now(),
    };

    set((s) => ({
      accounts: [newAcc, ...s.accounts],
      currentUsername: newAcc.username,
    }));
    persistAuth(get());
    return { ok: true, message: `注册成功，已自动登录「${newAcc.displayName}」` };
  },

  login: (rawUsername, rawPassword) => {
    const username = rawUsername.trim();
    const password = rawPassword.trim();
    if (!username || !password) {
      return { ok: false, message: '请输入账号和密码' };
    }
    const found = get().accounts.find((a) => a.username.toLowerCase() === username.toLowerCase());
    if (!found) {
      return { ok: false, message: '未找到该本地账号，请先注册' };
    }
    const hash = hashLocalPassword(found.username, password);
    if (hash !== found.passwordHash) {
      return { ok: false, message: '密码不正确，请重试' };
    }
    set({ currentUsername: found.username });
    persistAuth(get());
    return { ok: true, message: `欢迎回来，${found.displayName}` };
  },

  logout: () => {
    set({ currentUsername: null });
    persistAuth(get());
  },

  updateCurrentProfile: (patch) => {
    const cur = get().currentUsername;
    if (!cur) return;
    set((s) => ({
      accounts: s.accounts.map((a) =>
        a.username === cur
          ? {
              ...a,
              ...patch,
              visibility: patch.visibility ? { ...a.visibility, ...patch.visibility } : a.visibility,
            }
          : a
      ),
    }));
    persistAuth(get());
  },

  applyServerUidOverride: (rawUid) => {
    const nextUid = String(rawUid || '').trim();
    if (!/^[0-9A-Za-z_-]{4,12}$/.test(nextUid)) return false;
    const cur = get().currentUsername;
    if (!cur) return false;
    const acc = get().accounts.find((a) => a.username === cur);
    if (!acc || acc.uid === nextUid) return false;
    set((s) => ({
      accounts: s.accounts.map((a) =>
        a.username === cur
          ? { ...a, originalUid: a.originalUid || a.uid, uid: nextUid }
          : a
      ),
    }));
    persistAuth(get());
    return true;
  },

  upsertCloudAccount: (account, selectAsCurrent = false) => {
    set((s) => {
      const lower = account.username.toLowerCase();
      const idx = s.accounts.findIndex((a) => a.username.toLowerCase() === lower);
      const nextAccounts =
        idx >= 0
          ? s.accounts.map((a, i) => (i === idx ? { ...a, ...account } : a))
          : [account, ...s.accounts];
      return {
        accounts: nextAccounts,
        currentUsername: selectAsCurrent ? account.username : s.currentUsername,
      };
    });
    persistAuth(get());
  },
}));
