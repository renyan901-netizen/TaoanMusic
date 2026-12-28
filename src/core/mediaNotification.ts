import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';

interface MediaNotificationPlugin {
  update(options: {
    title: string;
    artist: string;
    album?: string;
    coverUrl?: string;
    isPlaying: boolean;
    position: number;
    duration: number;
  }): Promise<void>;
  addListener(
    eventName: 'mediaAction',
    listenerFunc: (data: { action: string; position?: number }) => void
  ): Promise<PluginListenerHandle>;
}

const MediaNotification = registerPlugin<MediaNotificationPlugin>('MediaNotification');

let lastPushAt = 0;
let lastKey = '';

export function initNativeMediaActionListener(
  handler: (action: string, position?: number) => void
): void {
  if (Capacitor.getPlatform() !== 'android') return;
  try {
    void MediaNotification.addListener('mediaAction', (data) => {
      if (data?.action) {
        handler(data.action, typeof data.position === 'number' ? data.position : undefined);
      }
    });
  } catch {
    // ignore on non-native environments
  }
}

export function syncNativeMediaNotification(
  payload: {
    title: string;
    artist: string;
    album?: string;
    coverUrl?: string;
    isPlaying: boolean;
    position: number;
    duration: number;
  },
  force = false
): void {
  const safeDur = Number.isFinite(payload.duration) && payload.duration > 0 ? payload.duration : 210;
  const safePos = Number.isFinite(payload.position)
    ? Math.max(0, Math.min(payload.position, safeDur))
    : 0;

  // 1. Standard Web/iOS MediaSession position state (drives iPhone Lock Screen / Control Center / Dynamic Island)
  if (typeof navigator !== 'undefined' && 'mediaSession' in navigator) {
    try {
      navigator.mediaSession.playbackState = payload.isPlaying ? 'playing' : 'paused';
      if (typeof navigator.mediaSession.setPositionState === 'function') {
        navigator.mediaSession.setPositionState({
          duration: safeDur,
          playbackRate: payload.isPlaying ? 1 : 0,
          position: safePos,
        });
      }
    } catch {
      // ignore
    }
  }

  // 2. Android Native MediaSession + MediaStyle Foreground Notification
  if (Capacitor.getPlatform() !== 'android') return;
  const now = Date.now();
  const key = `${payload.title}|${payload.artist}|${payload.coverUrl || ''}|${payload.isPlaying}`;
  if (!force && key === lastKey && now - lastPushAt < 4500) {
    return;
  }
  lastKey = key;
  lastPushAt = now;

  try {
    void MediaNotification.update({
      title: payload.title || 'TaoanMusic',
      artist: payload.artist || '',
      album: payload.album || '',
      coverUrl: payload.coverUrl || '',
      isPlaying: payload.isPlaying,
      position: safePos,
      duration: safeDur,
    }).catch(() => {});
  } catch {
    // ignore
  }
}
