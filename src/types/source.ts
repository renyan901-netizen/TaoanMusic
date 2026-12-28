import type { AudioQuality, MusicPlatform } from './music';

export type OfficialPlatformId = 'wy' | 'tx' | 'kg' | 'bd';

export interface PlatformAccount {
  id: OfficialPlatformId;
  code: 'WY' | 'TX' | 'KG' | 'BD';
  name: string;
  color: string;
  ring: string;
  loggedIn: boolean;
  nickname: string;
  vip: string;
  desc: string;
  cookie?: string; // persisted locally, ALWAYS stripped during WebDAV sync
  uid?: string;
  avatarUrl?: string;
}

export interface LxSourceScript {
  id: string;
  name: string;
  shortName: string;
  version: string;
  author: string;
  description?: string;
  sourceUrl?: string;
  code: string; // raw JS script code
  platforms: string[]; // e.g. ['WY', 'TX', 'KG', 'KW', 'MG']
  maxQuality: AudioQuality;
  ping: number; // ms
  active: boolean;
  inited?: boolean;
  error?: string;
  importedAt: number;
}

export type ResolvePriority = 'official_first' | 'lx_first';
export type ActiveSourceMode = 'lx' | 'official';
export type DownloadQuality = '128k' | '192k' | '320k' | 'FLAC' | 'Hi-Res';

export interface NavidromeConfig {
  enabled: boolean;
  serverUrl: string;
  username: string;
  password: string; // stored locally, stripped on WebDAV sync
  connected: boolean;
  trackCount: number;
  lastSyncedAt?: number;
}

export interface WebDavConfig {
  enabled: boolean;
  url: string;
  username: string;
  password: string;
  remotePath: string;
  lastSyncedAt?: number;
}

export interface ResolveResult {
  url: string;
  quality: AudioQuality;
  sourceLabel: string;
  sourceId?: string;
  fallbackUsed?: boolean;
  fallbackReason?: string;
}

export type ProbePlatformCode = 'WY' | 'TX' | 'KG' | 'KW' | 'MG';

export interface PlatformProbeResult {
  platform: ProbePlatformCode;
  ok: boolean;
  quality?: AudioQuality;
  latencyMs: number;
  reason?: string;
}

export interface SourceProbeReport {
  sourceId: string;
  checkedAt: number;
  availableCount: number;
  totalCount: number;
  avgLatencyMs: number;
  platforms: Partial<Record<ProbePlatformCode, PlatformProbeResult>>;
}

export interface BlacklistedTrackSnapshot {
  id: string;
  title: string;
  artist: string;
  platform: MusicPlatform;
  platformId?: string;
  songmid?: string;
  copyrightId?: string;
  lrcUrl?: string;
  hash?: string;
  duration?: number;
  coverUrl?: string;
}

export interface BlacklistedTrackEntry {
  id: string;
  trackId: string;
  trackTitle: string;
  trackArtist: string;
  sourceId: string;
  sourceLabel: string;
  createdAt: number;
  trackSnapshot?: BlacklistedTrackSnapshot;
}
