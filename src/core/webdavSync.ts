import { useLibraryStore } from '../store/useLibraryStore';
import { useSourceStore } from '../store/useSourceStore';
import { unifiedHttp } from './httpClient';
import { utf8ToBase64 } from './lxSandbox';
import type { MixedPlaylist, PlayHistoryItem } from '../types/music';
import type { LxSourceScript } from '../types/source';

interface DesensitizedSyncPayload {
  app: 'TAMusic';
  version: 't_V0.0.1';
  syncedAt: number;
  playlists: MixedPlaylist[];
  history: PlayHistoryItem[];
  lxSources: LxSourceScript[];
  // NOTE: Platform Cookies, Navidrome passwords, and WebDAV credentials are NEVER included!
}

function buildAuthHeader(username: string, password: string): string {
  return `Basic ${utf8ToBase64(`${username}:${password}`)}`;
}

function resolveRemoteUrl(baseUrl: string, remotePath: string): string {
  const cleanBase = baseUrl.trim().replace(/\/+$/, '');
  const cleanPath = remotePath.startsWith('/') ? remotePath : `/${remotePath}`;
  return `${cleanBase}${cleanPath}`;
}

export async function syncWithWebDav(): Promise<{ ok: boolean; message: string }> {
  const srcStore = useSourceStore.getState();
  const libStore = useLibraryStore.getState();
  const cfg = srcStore.webdav;

  if (!cfg.url || !cfg.username) {
    return { ok: false, message: '请先配置 WebDAV 服务器地址与账号' };
  }

  const targetUrl = resolveRemoteUrl(cfg.url, cfg.remotePath || '/TAMusic/sync.json');
  const headers: Record<string, string> = {
    Authorization: buildAuthHeader(cfg.username, cfg.password),
  };

  try {
    // 1. Try pulling remote state first to merge
    const pullRes = await unifiedHttp({
      url: targetUrl,
      method: 'GET',
      headers,
      timeout: 10000,
    });

    if (pullRes.status >= 200 && pullRes.status < 300 && pullRes.data && typeof pullRes.data === 'object') {
      const remote = pullRes.data as Partial<DesensitizedSyncPayload>;
      libStore.mergeSyncedData({
        playlists: remote.playlists,
        history: remote.history,
      });
      if (remote.lxSources?.length) {
        srcStore.importSanitizedSources(remote.lxSources);
      }
    }

    // 2. Push merged desensitized payload (zero cookies / credentials)
    const freshLib = useLibraryStore.getState();
    const freshSrc = useSourceStore.getState();
    const payload: DesensitizedSyncPayload = {
      app: 'TAMusic',
      version: 't_V0.0.1',
      syncedAt: Date.now(),
      playlists: freshLib.playlists,
      history: freshLib.history.slice(0, 50),
      lxSources: freshSrc.lxSources.map((s) => ({ ...s })),
    };

    const putRes = await unifiedHttp({
      url: targetUrl,
      method: 'PUT',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify(payload, null, 2),
      timeout: 12000,
    });

    if (putRes.status >= 200 && putRes.status < 300) {
      srcStore.setWebDavConfig({ enabled: true, lastSyncedAt: Date.now() });
      return { ok: true, message: 'WebDAV 脱敏同步完成（已过滤 Cookie）' };
    }
    return { ok: false, message: `WebDAV 上传返回 HTTP ${putRes.status}` };
  } catch (err) {
    return {
      ok: false,
      message: err instanceof Error ? err.message : 'WebDAV 连接失败',
    };
  }
}
