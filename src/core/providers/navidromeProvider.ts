import type { UnifiedTrack } from '../../types/music';
import type { NavidromeConfig } from '../../types/source';
import { unifiedHttp } from '../httpClient';
import { simpleMd5 } from '../lxSandbox';
import { pickColorPalette } from '../presets';

function buildSubsonicAuthParams(cfg: NavidromeConfig): string {
  const salt = Math.random().toString(36).slice(2, 10);
  const token = simpleMd5(cfg.password + salt);
  const params = new URLSearchParams({
    u: cfg.username,
    t: token,
    s: salt,
    v: '1.16.1',
    c: 'TAMusic',
    f: 'json',
  });
  return params.toString();
}

function normalizeServer(url: string): string {
  return url.trim().replace(/\/+$/, '');
}

export function buildNavidromeStreamUrl(cfg: NavidromeConfig, songId: string): string {
  const base = normalizeServer(cfg.serverUrl);
  return `${base}/rest/stream?id=${encodeURIComponent(songId)}&${buildSubsonicAuthParams(cfg)}`;
}

export function buildNavidromeCoverUrl(cfg: NavidromeConfig, coverArtId?: string): string | undefined {
  if (!coverArtId) return undefined;
  const base = normalizeServer(cfg.serverUrl);
  return `${base}/rest/getCoverArt?id=${encodeURIComponent(coverArtId)}&size=400&${buildSubsonicAuthParams(cfg)}`;
}

export async function testAndSyncNavidrome(cfg: NavidromeConfig): Promise<{ ok: boolean; tracks: UnifiedTrack[]; error?: string }> {
  if (!cfg.serverUrl || !cfg.username) {
    return { ok: false, tracks: [], error: '请填写服务器地址和用户名' };
  }
  const base = normalizeServer(cfg.serverUrl);
  try {
    const pingUrl = `${base}/rest/ping?${buildSubsonicAuthParams(cfg)}`;
    const pingRes = await unifiedHttp({ url: pingUrl, method: 'GET', timeout: 8000 });
    const pingBody = pingRes.data as { 'subsonic-response'?: { status?: string; error?: { message?: string } } };
    if (pingBody?.['subsonic-response']?.status !== 'ok') {
      return {
        ok: false,
        tracks: [],
        error: pingBody?.['subsonic-response']?.error?.message || 'Subsonic 认证失败',
      };
    }

    const songsUrl = `${base}/rest/getRandomSongs?size=60&${buildSubsonicAuthParams(cfg)}`;
    const songsRes = await unifiedHttp({ url: songsUrl, method: 'GET', timeout: 12000 });
    const songsBody = songsRes.data as {
      'subsonic-response'?: { randomSongs?: { song?: Array<Record<string, unknown>> } };
    };
    const rawSongs = songsBody?.['subsonic-response']?.randomSongs?.song || [];

    const tracks: UnifiedTrack[] = rawSongs.map((s) => {
      const sid = String(s.id || '');
      const title = String(s.title || '未知曲目');
      const artist = String(s.artist || '未知歌手');
      const suffix = String(s.suffix || '').toLowerCase();
      return {
        id: `navi_${sid}`,
        platformId: sid,
        title,
        artist,
        album: String(s.album || 'Navidrome'),
        platform: 'Navidrome',
        quality: suffix === 'flac' || suffix === 'wav' ? 'Hi-Res' : '320k',
        duration: Number(s.duration || 210),
        coverUrl: buildNavidromeCoverUrl(cfg, s.coverArt ? String(s.coverArt) : undefined),
        streamUrl: buildNavidromeStreamUrl(cfg, sid),
        colors: pickColorPalette(title + artist),
      };
    });

    return { ok: true, tracks };
  } catch (err) {
    return {
      ok: false,
      tracks: [],
      error: err instanceof Error ? err.message : '连接 Navidrome 失败',
    };
  }
}
