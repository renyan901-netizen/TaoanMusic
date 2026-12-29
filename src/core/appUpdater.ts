import { Capacitor } from '@capacitor/core';
import { App as CapApp } from '@capacitor/app';
import { create } from 'zustand';
import { APP_NAME, APP_VERSION } from './presets';
import { unifiedHttp } from './httpClient';
import { usePlayerStore } from '../store/usePlayerStore';
import { isDesktopMode } from '../desktop/desktopBridge';

export interface RuntimeAppIdentity {
  name: string;
  version: string;
  buildCode: number;
  channel: 'official' | 'beta';
  packageId: string;
}

const fallbackChannel: 'official' | 'beta' =
  APP_NAME === 'Taoan' ||
  APP_NAME === 'TaoanMusic' ||
  APP_NAME === 'TananMusic' ||
  !APP_VERSION.toLowerCase().startsWith('t_')
    ? 'official'
    : 'beta';

let runtimeIdentity: RuntimeAppIdentity = {
  name: APP_NAME,
  version: APP_VERSION,
  buildCode: 0,
  channel: fallbackChannel,
  packageId: fallbackChannel === 'official' ? 'com.tananmusic.app' : 'com.tamusic.app',
};
let identityPromise: Promise<RuntimeAppIdentity> | null = null;
const identityListeners = new Set<(id: RuntimeAppIdentity) => void>();

export function getRuntimeAppIdentity(): RuntimeAppIdentity {
  return runtimeIdentity;
}

export function subscribeRuntimeAppIdentity(fn: (id: RuntimeAppIdentity) => void): () => void {
  identityListeners.add(fn);
  return () => {
    identityListeners.delete(fn);
  };
}

export function ensureRuntimeAppIdentity(): Promise<RuntimeAppIdentity> {
  if (identityPromise) return identityPromise;
  identityPromise = (async () => {
    if (Capacitor.isNativePlatform()) {
      try {
        const info = await CapApp.getInfo();
        const pkg = String(info?.id || '').trim();
        const ver = String(info?.version || '').trim();
        const buildCode = Number(info?.build) || 0;
        if (pkg === 'com.tananmusic.app') {
          runtimeIdentity = {
            name: 'Taoan',
            version: ver || APP_VERSION,
            buildCode,
            channel: 'official',
            packageId: pkg,
          };
        } else if (pkg === 'com.tamusic.app') {
          runtimeIdentity = {
            name: 'Taoan',
            version: ver || APP_VERSION,
            buildCode,
            channel: 'beta',
            packageId: pkg,
          };
        } else if (ver) {
          const isBeta = ver.toLowerCase().startsWith('t_');
          runtimeIdentity = {
            name: 'Taoan',
            version: ver,
            buildCode,
            channel: isBeta ? 'beta' : 'official',
            packageId: pkg || runtimeIdentity.packageId,
          };
        }
        identityListeners.forEach((fn) => fn(runtimeIdentity));
      } catch {
        // keep fallback
      }
    }
    return runtimeIdentity;
  })();
  return identityPromise;
}

// Kick off native identity resolution immediately on module load
void ensureRuntimeAppIdentity();

export const UPDATE_MANIFEST_URL = import.meta.env.VITE_UPDATE_MANIFEST_URL?.trim() || '';
const IGNORED_VER_KEY = 'tamusic_ignored_update_version';

export interface RemotePlatformRelease {
  version: string;
  versionCode?: number;
  size?: string;
  url: string;
  notes?: string;
  force?: boolean;
  publishedAt?: string;
}

export interface UpdateManifest {
  official?: {
    android?: RemotePlatformRelease;
    ios?: RemotePlatformRelease;
    windows?: RemotePlatformRelease;
  };
  beta?: {
    android?: RemotePlatformRelease;
    ios?: RemotePlatformRelease;
    windows?: RemotePlatformRelease;
  };
}

export interface AppUpdateInfo extends RemotePlatformRelease {
  channel: 'official' | 'beta';
  platform: 'android' | 'ios' | 'windows';
  currentVersion: string;
}

export function getCurrentChannel(): 'official' | 'beta' {
  return runtimeIdentity.channel;
}

export function getCurrentPlatform(): 'android' | 'ios' | 'windows' {
  if (isDesktopMode()) return 'windows';
  return Capacitor.getPlatform() === 'ios' ? 'ios' : 'android';
}

function parseVersionNums(ver: string): number[] {
  const m = String(ver || '').match(/\d+/g);
  return m ? m.map((n) => Number(n) || 0) : [0, 0, 0];
}

export function isRemoteNewer(
  remoteVersion: string,
  remoteCode: number | undefined,
  localVersion: string,
  localBuildCode?: number
): boolean {
  const r = parseVersionNums(remoteVersion);
  const l = parseVersionNums(localVersion);
  const len = Math.max(r.length, l.length);
  for (let i = 0; i < len; i++) {
    const rv = r[i] || 0;
    const lv = l[i] || 0;
    if (rv !== lv) return rv > lv;
  }
  // Only compare versionCode when we have the REAL native Android/iOS build number (never derive from patch digit!)
  if (
    typeof remoteCode === 'number' &&
    remoteCode > 0 &&
    typeof localBuildCode === 'number' &&
    localBuildCode > 0
  ) {
    return remoteCode > localBuildCode;
  }
  return false;
}

export async function copyTextToClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // fallback below
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

export function openExternalDownloadUrl(url: string): void {
  try {
    const opened = window.open(url, '_system');
    if (opened) return;
  } catch {
    // fallback
  }
  try {
    const a = document.createElement('a');
    a.href = url;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  } catch {
    window.location.href = url;
  }
}

interface UpdateState {
  open: boolean;
  checking: boolean;
  info: AppUpdateInfo | null;
  checkForUpdates: (manual?: boolean) => Promise<void>;
  closeModal: () => void;
  ignoreCurrentUpdate: () => void;
}

export const useUpdateStore = create<UpdateState>((set, get) => ({
  open: false,
  checking: false,
  info: null,

  checkForUpdates: async (manual = false) => {
    if (get().checking) return;
    if (!UPDATE_MANIFEST_URL) {
      if (manual) usePlayerStore.getState().showToast('当前构建未配置在线更新');
      return;
    }
    set({ checking: true });
    const showToast = usePlayerStore.getState().showToast;

    try {
      const manifestUrl = new URL(UPDATE_MANIFEST_URL);
      manifestUrl.searchParams.set('t', String(Date.now()));
      const res = await unifiedHttp({
        url: manifestUrl.toString(),
        method: 'GET',
        timeout: 8000,
      });

      await ensureRuntimeAppIdentity();
      const manifest = (res.data && typeof res.data === 'object' ? res.data : null) as UpdateManifest | null;
      const channel = runtimeIdentity.channel;
      const currentVer = runtimeIdentity.version;
      const platform = getCurrentPlatform();
      const release = manifest?.[channel]?.[platform];

      if (!release || !release.version || !release.url) {
        if (manual) showToast(`当前已是最新版本 (${currentVer})`);
        return;
      }

      const newer = isRemoteNewer(
        release.version,
        release.versionCode,
        currentVer,
        runtimeIdentity.buildCode
      );
      if (!newer) {
        if (manual) showToast(`当前已是最新版本 (${currentVer})`);
        return;
      }

      const ignoredVer =
        typeof localStorage !== 'undefined' ? localStorage.getItem(IGNORED_VER_KEY) : null;
      if (!manual && !release.force && ignoredVer === release.version) {
        return;
      }

      set({
        open: true,
        info: {
          ...release,
          channel,
          platform,
          currentVersion: currentVer,
        },
      });
    } catch {
      if (manual) {
        showToast('检查更新失败，请稍后重试');
      }
    } finally {
      set({ checking: false });
    }
  },

  closeModal: () => set({ open: false }),

  ignoreCurrentUpdate: () => {
    const info = get().info;
    if (info && !info.force && typeof localStorage !== 'undefined') {
      localStorage.setItem(IGNORED_VER_KEY, info.version);
    }
    set({ open: false });
  },
}));
