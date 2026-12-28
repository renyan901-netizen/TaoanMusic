import { Capacitor } from '@capacitor/core';
import { Directory, Filesystem } from '@capacitor/filesystem';
import type { UnifiedTrack } from '../../types/music';
import { pickColorPalette } from '../presets';
import { parseLrc } from '../lrcParser';

const AUDIO_EXTS = /\.(mp3|flac|wav|m4a|ogg|aac|opus)$/i;

/**
 * Converts user-selected local FileList (Web or Android file picker) into UnifiedTrack items
 */
export async function importLocalAudioFiles(fileList: FileList): Promise<UnifiedTrack[]> {
  const files = Array.from(fileList);
  const lrcMap = new Map<string, string>();

  // Read any selected .lrc sidecar files first
  for (const f of files) {
    if (/\.lrc$/i.test(f.name)) {
      const base = f.name.replace(/\.lrc$/i, '').toLowerCase();
      try {
        lrcMap.set(base, await f.text());
      } catch {
        // ignore
      }
    }
  }

  const tracks: UnifiedTrack[] = [];
  for (const f of files) {
    if (!AUDIO_EXTS.test(f.name)) continue;
    const baseName = f.name.replace(AUDIO_EXTS, '');
    const parts = baseName.split(/\s*-\s*/);
    const artist = parts.length > 1 ? parts[0].trim() : '本地音乐';
    const title = parts.length > 1 ? parts.slice(1).join(' - ').trim() : baseName.trim();
    const isFlac = /\.(flac|wav)$/i.test(f.name);
    const objectUrl = URL.createObjectURL(f);
    const rawLrc = lrcMap.get(baseName.toLowerCase());

    tracks.push({
      id: `local_${f.name}_${f.size}`,
      title,
      artist,
      album: '本地无损目录',
      platform: '本地',
      quality: isFlac ? 'FLAC' : '320k',
      duration: 210,
      localUri: objectUrl,
      streamUrl: objectUrl,
      lyrics: rawLrc ? parseLrc(rawLrc) : undefined,
      colors: pickColorPalette(title + artist),
    });
  }

  return tracks;
}

/**
 * Scans Music/TAMusic and Music directories on native Android using Capacitor Filesystem
 */
export async function scanAndroidLocalMusic(): Promise<UnifiedTrack[]> {
  if (!Capacitor.isNativePlatform()) return [];
  const tracks: UnifiedTrack[] = [];
  const dirs = ['Music', 'Music/TAMusic', 'Download'];

  for (const dir of dirs) {
    try {
      const res = await Filesystem.readdir({
        path: dir,
        directory: Directory.ExternalStorage,
      });
      for (const entry of res.files) {
        if (entry.type === 'file' && AUDIO_EXTS.test(entry.name)) {
          const baseName = entry.name.replace(AUDIO_EXTS, '');
          const parts = baseName.split(/\s*-\s*/);
          const artist = parts.length > 1 ? parts[0].trim() : '本地音乐';
          const title = parts.length > 1 ? parts.slice(1).join(' - ').trim() : baseName.trim();
          const uri = Capacitor.convertFileSrc(entry.uri);
          tracks.push({
            id: `local_fs_${entry.name}`,
            title,
            artist,
            album: dir,
            platform: '本地',
            quality: /\.(flac|wav)$/i.test(entry.name) ? 'FLAC' : '320k',
            duration: 210,
            localUri: uri,
            streamUrl: uri,
            colors: pickColorPalette(title + artist),
          });
        }
      }
    } catch {
      // Directory may not exist or permission not yet granted
    }
  }
  return tracks;
}
