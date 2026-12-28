export type MusicPlatform = 'WY' | 'TX' | 'KG' | 'KW' | 'MG' | 'BL' | 'Navidrome' | '本地';

export type AudioQuality = 'Hi-Res' | 'FLAC' | '320k' | '128k';

export interface LyricWord {
  t: number; // start time in seconds
  d: number; // duration in seconds
  text: string;
}

export interface LyricLine {
  t: number; // start time in seconds
  text: string;
  translation?: string;
  words?: LyricWord[];
}

export interface UnifiedTrack {
  id: string;
  title: string;
  artist: string;
  artistId?: string;
  album: string;
  albumId?: string;
  platform: MusicPlatform;
  quality: AudioQuality;
  duration: number; // seconds
  liked?: boolean;
  coverUrl?: string;
  colors: [string, string, string?];
  chords?: number[]; // fallback ambient synth chords when offline demo
  lyrics?: LyricLine[];
  rawLrc?: string;
  // Resolution metadata
  songmid?: string; // QQ music mid / Kuwo rid / Migu copyrightId
  copyrightId?: string; // Migu copyrightId
  lrcUrl?: string; // Direct lyric URL (e.g., Migu)
  hash?: string; // Kugou hash
  platformId?: string; // raw platform track id
  localUri?: string; // local file URI or blob URL
  streamUrl?: string; // direct or resolved stream URL
  resolvedBy?: string; // e.g. 'WY官方' or 'LX聚合'
}

export interface MixedPlaylist {
  id: string;
  title: string;
  tags: string[];
  colors: [string, string];
  coverUrl?: string;
  trackIds: string[];
  createdAt: number;
  updatedAt: number;
}

export interface PlayHistoryItem {
  trackId: string;
  trackSnapshot?: UnifiedTrack;
  playedAt: number; // epoch ms
  progressPct: number; // 0-100
  scrobbled: boolean; // true if >= 50% or >= 120s
}

export interface FavoriteArtist {
  id: string;
  name: string;
  genre: string;
  fans: string;
  followed: boolean;
  colors: [string, string];
  avatarUrl?: string;
  trackIds: string[];
}

export interface SearchArtist {
  id: string;
  platform: MusicPlatform;
  platformArtistId?: string;
  name: string;
  avatarUrl?: string;
  songCount?: number;
  colors: [string, string];
}

export interface CollectedAlbum {
  id: string;
  title: string;
  artist: string;
  year: string;
  colors: [string, string];
  coverUrl?: string;
  trackIds: string[];
}

export interface TrackComment {
  id: string;
  user: string;
  time: string;
  text: string;
  likes: number;
}

export interface DownloadTask {
  id: string;
  trackId: string;
  title: string;
  artist: string;
  album?: string;
  platform?: MusicPlatform;
  duration?: number;
  coverUrl?: string;
  colors?: [string, string, string?];
  quality: AudioQuality;
  sizeText: string;
  progress: number; // 0-100
  status: 'queued' | 'downloading' | 'done' | 'error';
  localUri?: string;
  localPath?: string;
  lrcUri?: string;
  error?: string;
  hiddenInManager?: boolean;
}

export type LyricStyle =
  | 'floating'
  | 'prism'
  | 'mindscape'
  | 'chrono'
  | 'nebbia'
  | 'hanabi'
  | 'sonnet'
  | 'fume'
  | 'machi'
  | 'cadenza'
  | 'cappella'
  | 'classic'
  | 'monet'
  | 'lumiere'
  | 'diorama'
  | 'partita'
  | 'pendolo'
  | 'metaphor'
  | 'claddagh'
  | 'tempera'
  | 'tilt'
  | 'tune'
  | 'still';
export type PlayMode = 0 | 1 | 2; // 0: list loop, 1: single loop, 2: heartbeat shuffle
