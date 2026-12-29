import { Capacitor } from '@capacitor/core';
import type { AudioQuality, UnifiedTrack } from '../types/music';
import { usePlayerStore } from '../store/usePlayerStore';
import { useLibraryStore } from '../store/useLibraryStore';
import { useSourceStore } from '../store/useSourceStore';
import { useThemeStore } from '../store/useThemeStore';
import { useListenTogetherStore } from '../store/useListenTogetherStore';
import { resolveTrackAudio } from './audioResolver';
import { loadLyricsForTrack } from './providers';
import { scrobbleWyPlay } from './providers/wyProvider';
import { listenTogether, type BarrierGoEvent, type RemoteRoomPlaybackEvent } from './listenTogether';
import { initNativeMediaActionListener, syncNativeMediaNotification } from './mediaNotification';
import { recordSourcePenalty } from './sourceHealth';

interface CachedResolvedAudio {
  url: string;
  quality: AudioQuality;
  sourceId: string;
  sourceLabel: string;
  ts: number;
}

class AudioEngine {
  private audio: HTMLAudioElement;
  private volume = 1;
  private audioCtx: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private analyserConnected = false;

  // Optional ambient synth only for offline demo tracks
  private synthGain: GainNode | null = null;
  private synthOscs: OscillatorNode[] = [];
  private isDemoPlayback = false;
  private demoTimer: ReturnType<typeof setInterval> | null = null;
  private spectrumTimer: ReturnType<typeof setInterval> | null = null;
  private scrobbledTrackId: string | null = null;
  private playedSecondsCurrent = 0;
  private playSeq = 0;
  private isSwitching = false;
  private currentSourceId: string | undefined = undefined;
  private failedSourceIds: string[] = [];
  private isResolvingFallback = false;
  private seekBroadcastTimer: ReturnType<typeof setTimeout> | null = null;
  private lastDriftSeekAt = 0;
  private lastLocalControlAt = 0;
  private lastListenWallAt = 0;
  private listenFracSec = 0;
  private lastAutoHealAt = 0;
  private audioGestureUnlocked = false;
  private intentionalPause = true;
  private osInterruptedPause = false;
  private pausedByTransientFocus = false;
  private needsAudioRouteRebuild = false;
  private autoResumeTimer: ReturnType<typeof setTimeout> | null = null;
  private autoResumeStamps: number[] = [];

  // Two-Phase Ready Barrier (SharePlay-grade synced start) & Next-Track Pre-Resolve Cache
  private activeBarrierId: string | null = null;
  private activeBarrierSeq = 0;
  private barrierGoTimer: ReturnType<typeof setTimeout> | null = null;
  private barrierSafetyTimer: ReturnType<typeof setTimeout> | null = null;
  private postLaunchAlignTimer: ReturnType<typeof setTimeout> | null = null;
  private barrierReadySent = false;
  private firedBarrierGoMap = new Map<string, { evt: BarrierGoEvent; receivedAt: number }>();
  private nextTrackCache = new Map<string, CachedResolvedAudio>();
  private preResolveTimer: ReturnType<typeof setTimeout> | null = null;

  // Mid-stream silent stall watchdog (recovers CDN Range truncation / expired signed URL stalls)
  private stallRecoveryCount = 0;
  private stallProgressBaseline = -1;
  private stallFrozenSince = 0;

  constructor() {
    this.audio = new Audio();
    this.audio.preload = 'auto';
    this.audio.volume = 1;
    this.audio.muted = false;
    this.bindAudioEvents();
    this.bindMediaSession();
    this.bindVisibilityStateSync();
    this.startSpectrumLoop();
    listenTogether.registerRemoteHandler((evt) => void this.applyRemoteRoomEvent(evt));
    listenTogether.registerBarrierGoHandler((evt) => this.handleBarrierGo(evt));
    this.startListenTogetherDriftLoop();
    this.startSleepTimerLoop();
  }

  private startSleepTimerLoop() {
    setInterval(() => {
      const pState = usePlayerStore.getState();
      if (pState.sleepTimerEndAt && Date.now() >= pState.sleepTimerEndAt) {
        pState.clearSleepTimer();
        if (pState.isPlaying || !this.audio.paused) {
          this.pause();
        }
        pState.showToast('定时关闭时间已到，已暂停播放');
      }
      this.checkMidStreamStall(pState);
    }, 1000);
  }

  private checkMidStreamStall(pState: ReturnType<typeof usePlayerStore.getState>) {
    if (
      this.isDemoPlayback ||
      this.isSwitching ||
      this.isResolvingFallback ||
      !pState.isPlaying ||
      pState.isResolving ||
      !this.audio.src ||
      this.audio.paused ||
      this.audio.ended ||
      this.audio.seeking ||
      this.currentSourceId === 'offline' ||
      this.currentSourceId === 'local'
    ) {
      this.stallFrozenSince = 0;
      return;
    }

    const nowPos = Number.isFinite(this.audio.currentTime) ? this.audio.currentTime : 0;
    if (Math.abs(nowPos - this.stallProgressBaseline) >= 0.15) {
      this.stallProgressBaseline = nowPos;
      this.stallFrozenSince = 0;
      return;
    }

    const now = Date.now();
    if (this.stallFrozenSince === 0) {
      this.stallFrozenSince = now;
      return;
    }

    // Frozen for >= 4.5s while supposedly playing -> trigger seamless mid-stream recovery
    if (now - this.stallFrozenSince >= 4500) {
      this.stallFrozenSince = 0;
      void this.recoverMidStreamStall(nowPos);
    }
  }

  private async recoverMidStreamStall(frozenPos: number) {
    if (this.isResolvingFallback || this.isSwitching || this.isDemoPlayback) return;
    const pStore = usePlayerStore.getState();
    if (!pStore.isPlaying || pStore.isResolving) return;
    const curTrack = pStore.getCurrentTrack();
    if (!curTrack) return;

    const dur =
      Number.isFinite(this.audio.duration) && this.audio.duration > 1
        ? this.audio.duration
        : pStore.duration || curTrack.duration || 0;

    // Case 1: Truncated audio tail within 3.5s of track end where WebView never fires 'ended'
    if (frozenPos > 5 && dur > 15 && dur - frozenPos <= 3.5) {
      this.intentionalPause = true;
      this.clearAutoResumeTimer();
      this.lastListenWallAt = 0;
      this.handleTrackEnded();
      return;
    }

    // Bound automatic recoveries per track so completely offline devices never loop infinitely
    if (this.stallRecoveryCount >= 2) return;
    this.stallRecoveryCount += 1;
    const seq = this.playSeq;
    this.isResolvingFallback = true;
    pStore.showToast('检测到音频流中断，正在自动续传恢复...');

    try {
      const fresh = await resolveTrackAudio(curTrack, { forceFresh: true });
      if (seq !== this.playSeq) return;
      if (fresh?.url) {
        this.currentSourceId = fresh.sourceId;
        this.syncActiveLxSourceIfMatched(fresh.sourceId);
        usePlayerStore.getState().updateTrackMetaById(curTrack.id, {
          streamUrl: fresh.url,
          quality: fresh.quality,
          resolvedBy: fresh.sourceLabel,
        });
        const ok = await this.loadAndPlayUrl(fresh.url, frozenPos, seq);
        if (ok && seq === this.playSeq) {
          this.stallProgressBaseline = frozenPos;
          this.stallFrozenSince = 0;
          pStore.setIsPlaying(true);
          pStore.showToast('音频流已自动续传恢复');
          return;
        }
      }
      // Fresh URL on current source also failed -> seamlessly fall back to next healthy source at frozenPos
      if (seq === this.playSeq && useSourceStore.getState().autoFallback && this.failedSourceIds.length < 3) {
        if (this.currentSourceId && !this.failedSourceIds.includes(this.currentSourceId)) {
          this.failedSourceIds.push(this.currentSourceId);
        }
        this.isResolvingFallback = false;
        await this.trySeamlessFallback(curTrack, seq, frozenPos, 0);
        return;
      }
    } catch {
      // ignore — finally resets flag
    } finally {
      if (seq === this.playSeq) {
        this.isResolvingFallback = false;
      }
    }
  }

  public unlockForUserGesture() {
    if (this.audioGestureUnlocked) return;
    if (this.audio.src && !this.audio.paused) {
      this.audioGestureUnlocked = true;
      return;
    }
    try {
      // Unlock HTMLAudioElement inside the user's tap gesture for future remote Listen Together autoplay
      // on iOS WKWebView & Android — WITHOUT ever leaving a paused track playing!
      const unlockSeq = this.playSeq;
      const hadExistingSrc = Boolean(this.audio.src);
      const silentWav = 'data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA';
      if (!hadExistingSrc) {
        this.isSwitching = true;
        this.audio.src = silentWav;
      } else {
        // Keep existing paused track silent during the 1-tick gesture unlock so zero audio leaks out
        this.audio.muted = true;
      }
      const p = this.audio.play();
      if (p && typeof p.then === 'function') {
        void p
          .then(() => {
            this.audioGestureUnlocked = true;
            if (unlockSeq !== this.playSeq) {
              // A new playTrack() already took over this.audio — only restore mute & enforce pause if store is paused
              this.audio.muted = false;
              if (!usePlayerStore.getState().isPlaying) {
                this.audio.pause();
              }
              return;
            }
            if (!hadExistingSrc && this.audio.src === silentWav) {
              this.audio.pause();
              this.audio.removeAttribute('src');
              this.isSwitching = false;
            } else {
              // Always re-pause the previously paused track immediately after gesture unlock
              if (!usePlayerStore.getState().isPlaying) {
                this.audio.pause();
              }
              this.audio.muted = false;
            }
          })
          .catch(() => {
            this.audio.muted = false;
            if (unlockSeq === this.playSeq && !hadExistingSrc) {
              if (this.audio.src === silentWav) {
                this.audio.removeAttribute('src');
              }
              this.isSwitching = false;
            }
          });
      } else {
        this.audio.muted = false;
        if (unlockSeq === this.playSeq && !hadExistingSrc) {
          this.isSwitching = false;
        }
      }
    } catch {
      this.audio.muted = false;
    }
  }

  private clearBarrierTimers() {
    if (this.barrierGoTimer) {
      clearTimeout(this.barrierGoTimer);
      this.barrierGoTimer = null;
    }
    if (this.barrierSafetyTimer) {
      clearTimeout(this.barrierSafetyTimer);
      this.barrierSafetyTimer = null;
    }
    if (this.postLaunchAlignTimer) {
      clearTimeout(this.postLaunchAlignTimer);
      this.postLaunchAlignTimer = null;
    }
  }

  private scheduleNextTrackPreResolve(queue: UnifiedTrack[], currentIdx: number) {
    if (this.preResolveTimer) clearTimeout(this.preResolveTimer);
    if (!queue.length || queue.length < 2) return;
    const nextIdx = (currentIdx + 1) % queue.length;
    const nextTrack = queue[nextIdx];
    if (!nextTrack || nextTrack.id.startsWith('demo_')) return;
    const existing = this.nextTrackCache.get(nextTrack.id);
    if (existing && Date.now() - existing.ts < 8 * 60 * 1000) return;

    // Bilibili tracks download a local .m4a file (~2-4s), so start pre-resolving earlier (1.2s) than CDN links (3.5s)
    const delayMs = nextTrack.platform === 'BL' ? 1200 : 3500;
    this.preResolveTimer = setTimeout(() => {
      void resolveTrackAudio(nextTrack, { isPreResolve: true })
        .then((res) => {
          if (res?.url) {
            this.nextTrackCache.set(nextTrack.id, {
              url: res.url,
              quality: res.quality,
              sourceId: res.sourceId || 'resolved',
              sourceLabel: res.sourceLabel || '直链',
              ts: Date.now(),
            });
            // Keep cache bounded
            if (this.nextTrackCache.size > 12) {
              const oldestKey = this.nextTrackCache.keys().next().value;
              if (oldestKey) this.nextTrackCache.delete(oldestKey);
            }
          }
        })
        .catch(() => {});
    }, delayMs);
  }

  private handleBarrierGo(evt: BarrierGoEvent) {
    this.firedBarrierGoMap.set(evt.barrierId, { evt, receivedAt: Date.now() });
    if (this.firedBarrierGoMap.size > 20) {
      const oldest = this.firedBarrierGoMap.keys().next().value;
      if (oldest) this.firedBarrierGoMap.delete(oldest);
    }

    if (this.activeBarrierId !== evt.barrierId || !this.barrierReadySent) return;
    const seq = this.activeBarrierSeq;
    this.clearBarrierTimers();
    this.activeBarrierId = null;

    const rttHalf = Math.min(180, listenTogether.getLastRttMs() / 2);
    const waitMs = Math.max(0, Math.round(evt.delayMs - rttHalf));
    this.barrierGoTimer = setTimeout(() => {
      if (seq !== this.playSeq) return;
      void this.launchPreparedAudio(seq, evt.positionSec, evt.isPlaying);
      const ps = usePlayerStore.getState();
      this.scheduleNextTrackPreResolve(ps.queue, ps.currentIndex);
    }, waitMs);
  }

  /**
   * Performs a clean, decoder-safe seek on this.audio and WAITS for the native 'seeked' event
   * before play() is called. Prevents Android/iOS WebView from advancing the progress bar to 1:30
   * while the audio decoder is still playing from 0:00 or a stale byte offset!
   */
  private waitForSeeked(targetSec: number, seq: number, timeoutMs = 2200): Promise<boolean> {
    if (seq !== this.playSeq) return Promise.resolve(false);
    const dur = this.audio.duration;
    if (!Number.isFinite(dur) || dur <= 1 || targetSec <= 0.5 || targetSec >= dur - 1.2) {
      return Promise.resolve(true);
    }
    if (Math.abs(this.audio.currentTime - targetSec) <= 0.45 && !this.audio.seeking) {
      return Promise.resolve(true);
    }
    return new Promise((resolve) => {
      let settled = false;
      const done = (ok: boolean) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        this.audio.removeEventListener('seeked', onSeeked);
        this.audio.removeEventListener('error', onErr);
        resolve(ok && seq === this.playSeq);
      };
      const onSeeked = () => done(true);
      const onErr = () => done(false);
      const timer = setTimeout(() => done(true), timeoutMs);

      this.audio.addEventListener('seeked', onSeeked, { once: true });
      this.audio.addEventListener('error', onErr, { once: true });
      try {
        this.audio.currentTime = targetSec;
      } catch {
        done(false);
      }
    });
  }

  private async launchPreparedAudio(seq: number, targetPos = 0, shouldPlay = true) {
    if (seq !== this.playSeq) return;
    const pStore = usePlayerStore.getState();
    this.isSwitching = false;
    this.audio.playbackRate = 1;

    // Re-sample live room position right before seeking (accounts for buffering time) and WAIT for 'seeked'
    const liveTarget =
      targetPos > 0.5 && listenTogether.isInRoom() && !this.activeBarrierId
        ? Math.max(targetPos, listenTogether.getExpectedPositionSec())
        : targetPos;
    if (liveTarget > 0.5 && Number.isFinite(this.audio.duration) && liveTarget < this.audio.duration - 1.5) {
      await this.waitForSeeked(liveTarget, seq, 2200);
      if (seq !== this.playSeq) return;
      pStore.setTime(this.audio.currentTime || liveTarget);
    }

    pStore.setIsResolving(false);
    // Re-check live room state right before play(): if host paused while we were buffering/resolving, stay paused!
    const roomPausedMeanwhile =
      listenTogether.isInRoom() &&
      !this.activeBarrierId &&
      Date.now() - this.lastLocalControlAt > 1500 &&
      !useListenTogetherStore.getState().lastServerPlaying;
    if (!shouldPlay || roomPausedMeanwhile) {
      this.audio.pause();
      pStore.setIsPlaying(false);
      return;
    }

    try {
      await this.audio.play();
      if (seq !== this.playSeq) return;
      pStore.setIsPlaying(true);

      // ONE-TIME post-launch sanity alignment (1.8s after play): if one device had a 1~2s hardware/CDN startup stall,
      // snap cleanly ONCE to the exact room timeline and then never interrupt playback again.
      if (listenTogether.isMultiMemberRoom()) {
        if (this.postLaunchAlignTimer) clearTimeout(this.postLaunchAlignTimer);
        this.postLaunchAlignTimer = setTimeout(() => {
          if (seq !== this.playSeq || this.isSwitching || this.isDemoPlayback || this.activeBarrierId) return;
          const st = usePlayerStore.getState();
          if (!st.isPlaying || this.audio.paused || this.audio.readyState < 3) return;
          const expected = listenTogether.getExpectedPositionSec();
          const local = this.getPreciseCurrentTime();
          if (!Number.isFinite(expected) || !Number.isFinite(local)) return;
          const absDrift = Math.abs(expected - local);
          if (absDrift > 0.85 && absDrift < 12 && Number.isFinite(this.audio.duration) && expected < this.audio.duration - 2) {
            try {
              this.audio.currentTime = expected;
              st.setTime(expected);
            } catch {
              // ignore
            }
          }
        }, 1800);
      }
    } catch (err) {
      if (seq !== this.playSeq) return;
      if (!this.audio.paused && this.audio.readyState >= 2 && !this.audio.error) {
        pStore.setIsPlaying(true);
        return;
      }
      // iOS WKWebView NotAllowedError fallback: prompt cleanly instead of silent progress
      if (err instanceof DOMException && err.name === 'NotAllowedError') {
        pStore.setIsPlaying(false);
        pStore.showToast('点击播放按钮即可恢复同步声音');
        return;
      }
      pStore.setIsPlaying(false);
    }
  }

  /**
   * Preloads an audio URL into this.audio (paused) until `canplay` (readyState >= 3, future audio buffered!),
   * avoiding premature `loadeddata` 1-frame triggers that cause a 1.5~2s startup stall after barrier_go.
   */
  private preloadToCanPlay(url: string, startAt: number, seq: number, timeoutMs = 2800): Promise<boolean> {
    if (seq !== this.playSeq) return Promise.resolve(false);
    return new Promise((resolve) => {
      let settled = false;
      const finish = (ok: boolean) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        this.audio.removeEventListener('canplay', onReady);
        this.audio.removeEventListener('canplaythrough', onReady);
        this.audio.removeEventListener('loadeddata', onReady);
        this.audio.removeEventListener('error', onErr);
        resolve(ok && seq === this.playSeq);
      };
      const onReady = () => {
        if (seq !== this.playSeq) return finish(false);
        // Do NOT seek here without awaiting 'seeked' — launchPreparedAudio() awaits waitForSeeked() cleanly before play()
        finish(true);
      };
      const onErr = () => finish(false);
      const timer = setTimeout(() => {
        // Accept readyState >= 1 on iOS (WKWebView often pauses preloading before play()) or >= 2 on Android
        const minReady = Capacitor.getPlatform() === 'ios' ? 1 : 2;
        finish(this.audio.readyState >= minReady && !this.audio.error);
      }, timeoutMs);

      this.isSwitching = true;
      if (this.needsAudioRouteRebuild) {
        this.needsAudioRouteRebuild = false;
        try {
          this.audio.pause();
          this.audio.removeAttribute('src');
          this.audio.load();
        } catch {
          // ignore
        }
        const fresh = new Audio();
        fresh.preload = 'auto';
        fresh.volume = this.volume;
        fresh.muted = false;
        this.audio = fresh;
        this.bindAudioEvents();
      }
      this.audio.pause();
      this.audio.crossOrigin = null;
      this.audio.muted = false;
      this.audio.volume = this.volume;
      this.audio.playbackRate = 1;
      this.audio.addEventListener('canplay', onReady, { once: true });
      this.audio.addEventListener('canplaythrough', onReady, { once: true });
      if (Capacitor.getPlatform() === 'ios') {
        this.audio.addEventListener('loadeddata', onReady, { once: true });
      }
      this.audio.addEventListener('error', onErr, { once: true });
      this.audio.src = url;
      this.audio.load();
    });
  }

  private startListenTogetherDriftLoop() {
    setInterval(() => {
      // ALWAYS lock playbackRate to native 1.0x — NEVER nudge playbackRate on mobile WebView (eliminates resampler stutter!)
      if (this.audio.playbackRate !== 1) this.audio.playbackRate = 1;
      if (!listenTogether.isInRoom() || this.isSwitching || this.isDemoPlayback || this.activeBarrierId) {
        return;
      }
      const pState = usePlayerStore.getState();
      const lt = useListenTogetherStore.getState();
      if (pState.isResolving) return;

      // Self-healing watchdog: if B missed a room start/switch event (e.g. concurrent C join or brief reconnect),
      // automatically recover instead of staying silently stuck with no reaction!
      const curTrack = pState.getCurrentTrack();
      const now = Date.now();
      if (
        lt.lastRoomTrack &&
        lt.lastServerPlaying &&
        now - this.lastLocalControlAt > 4000 &&
        now - this.lastAutoHealAt > 6000
      ) {
        if (!curTrack || curTrack.id !== lt.lastRoomTrack.id || !this.audio.src) {
          this.lastAutoHealAt = now;
          void this.playTrack(lt.lastRoomTrack, pState.queue, false, {
            fromRemote: true,
            startAt: listenTogether.getExpectedPositionSec(),
            autoPlay: true,
          });
          return;
        }
        if (!pState.isPlaying && this.audio.paused && !this.osInterruptedPause) {
          this.lastAutoHealAt = now;
          this.resume(true);
          return;
        }
      }

      if (!pState.isPlaying || !this.audio.src || this.audio.readyState < 3) {
        return;
      }

      const expected = listenTogether.getExpectedPositionSec();
      const local = this.getPreciseCurrentTime();
      if (!Number.isFinite(expected) || !Number.isFinite(local)) return;
      const absDrift = Math.abs(expected - local);

      // Only hard-seek on massive drift (> 5.0s, e.g. waking from sleep or network drop) with 30s cooldown
      if (absDrift > 5.0 && now - this.lastDriftSeekAt > 30000) {
        if (Number.isFinite(this.audio.duration) && expected < this.audio.duration - 2) {
          this.lastDriftSeekAt = now;
          this.audio.currentTime = expected;
          pState.setTime(expected);
        }
      }
    }, 4000);
  }

  private async applyRemoteRoomEvent(evt: RemoteRoomPlaybackEvent) {
    if (!evt.track) return;
    const pStore = usePlayerStore.getState();
    const cur = pStore.getCurrentTrack();
    const isSameTrack = cur && cur.id === evt.track.id;

    // If another member (e.g. C) joins while B is already loading or waiting on barrier for this exact playing track,
    // NEVER abort B's in-progress load! (Still allow member_joined to pause/seek if room is paused.)
    if (
      evt.reason === 'member_joined' &&
      isSameTrack &&
      evt.isPlaying &&
      (pStore.isResolving || this.activeBarrierId)
    ) {
      return;
    }

    // Avoid restarting playback on the device that JUST initiated this exact track switch/takeover
    if (
      evt.barrierId &&
      (this.activeBarrierId === evt.barrierId || this.firedBarrierGoMap.has(evt.barrierId)) &&
      isSameTrack
    ) {
      return;
    }
    if (
      isSameTrack &&
      (evt.reason === 'queue_takeover' || evt.reason === 'track_switched') &&
      (pStore.isResolving || (pStore.isPlaying && this.getPreciseCurrentTime() < 4))
    ) {
      return;
    }

    if (
      !isSameTrack ||
      evt.reason === 'queue_takeover' ||
      evt.reason === 'track_switched' ||
      (evt.reason === 'member_joined' && !this.audio.src)
    ) {
      if (evt.reason === 'track_switched' && evt.actorName) {
        pStore.showToast(`同步切歌：${evt.track.title}`);
      }
      const cleanStartAt =
        (evt.reason === 'track_switched' || evt.reason === 'queue_takeover') && evt.targetPositionSec < 2.8
          ? 0
          : evt.targetPositionSec;
      await this.playTrack(evt.track, evt.queue, false, {
        fromRemote: true,
        startAt: cleanStartAt,
        autoPlay: evt.isPlaying,
        sharedStreamUrl: evt.sharedStreamUrl,
        barrierId: evt.barrierId,
      });
      return;
    }

    // Ignore our own recent play/pause/seek broadcast echo
    if (Date.now() - this.lastLocalControlAt < 1800 && evt.reason.startsWith('playback_')) {
      return;
    }

    // Same track: align position on explicit remote seek, paused join/pause mismatch, or large (> 4.0s) divergence
    const drift = Math.abs(this.getPreciseCurrentTime() - evt.targetPositionSec);
    const shouldSeek =
      evt.reason === 'playback_seek' ||
      (!evt.isPlaying && (evt.reason === 'member_joined' || evt.reason === 'playback_pause'))
        ? drift > 1.2
        : drift > 4.0;
    if (shouldSeek) {
      this.seek(evt.targetPositionSec, true);
    }
    if (evt.isPlaying && !pStore.isPlaying) {
      this.osInterruptedPause = false;
      this.resume(true);
    } else if (!evt.isPlaying && (pStore.isPlaying || !this.audio.paused)) {
      this.pause(true);
    }
  }

  private bindAudioEvents() {
    this.audio.addEventListener('timeupdate', () => {
      if (this.isDemoPlayback || this.isSwitching) return;
      if (!this.audio.src) return;
      const cur = this.audio.currentTime || 0;
      const dur = this.audio.duration || usePlayerStore.getState().duration;
      usePlayerStore.getState().setTime(cur, dur);
      this.checkScrobble(cur, dur);

      // Accumulate real listening duration while actively playing
      if (!this.audio.paused) {
        const track = usePlayerStore.getState().getCurrentTrack();
        if (track) {
          syncNativeMediaNotification(
            {
              title: track.title,
              artist: track.artist,
              album: track.album,
              coverUrl: track.coverUrl,
              isPlaying: true,
              position: cur,
              duration: dur,
            },
            false
          );
        }
        const now = Date.now();
        if (this.lastListenWallAt > 0) {
          const deltaSec = (now - this.lastListenWallAt) / 1000;
          if (deltaSec > 0 && deltaSec <= 5) {
            this.listenFracSec += deltaSec;
            if (this.listenFracSec >= 1) {
              const whole = Math.floor(this.listenFracSec);
              this.listenFracSec -= whole;
              this.playedSecondsCurrent += whole;
              useLibraryStore.getState().addListeningSecond(whole);
              const ltState = useListenTogetherStore.getState();
              if (ltState.connected && ltState.members.length >= 2) {
                ltState.recordCoListenSeconds(whole);
              }
            }
          }
        }
        this.lastListenWallAt = now;
      } else {
        this.lastListenWallAt = 0;
      }
    });

    this.audio.addEventListener('play', () => {
      if (this.isDemoPlayback || this.isSwitching) return;
      this.intentionalPause = false;
    });

    this.audio.addEventListener('playing', () => {
      if (this.isDemoPlayback || this.isSwitching) return;
      const pStore = usePlayerStore.getState();
      // Guard against stale async/OS zombie autoplay while user/room is intentionally paused
      if (this.intentionalPause && !pStore.isPlaying) {
        this.audio.pause();
        return;
      }
      this.intentionalPause = false;
      this.osInterruptedPause = false;
      this.clearAutoResumeTimer();
      if (!pStore.isPlaying) {
        pStore.setIsPlaying(true);
      }
      const track = pStore.getCurrentTrack();
      if (track) this.updateMediaSessionMetadata(track);
    });

    this.audio.addEventListener('pause', () => {
      if (this.isDemoPlayback || this.isSwitching || this.audio.ended) return;
      if (this.intentionalPause) return;
      const pStore = usePlayerStore.getState();
      if (!pStore.isPlaying || !this.audio.src) return;

      // Default mode (simultaneous playback OFF): OS/external app took AudioFocus ->
      // ALWAYS sync store to paused immediately so UI NEVER shows "playing" while audio is silent!
      if (!useSourceStore.getState().allowSimultaneousPlayback) {
        this.intentionalPause = true;
        this.osInterruptedPause = true;
        this.needsAudioRouteRebuild = true;
        this.clearAutoResumeTimer();
        pStore.setIsPlaying(false);
        this.lastListenWallAt = 0;
        const track = pStore.getCurrentTrack();
        if (track) this.updateMediaSessionMetadata(track);
        return;
      }

      // Simultaneous playback ON: tight circuit breaker for real phone calls / VoIP
      // (4 rapid forced pauses within 1.5s -> stop retrying; fast short-video swiping won't falsely trip it)
      const now = Date.now();
      this.autoResumeStamps = this.autoResumeStamps.filter((t) => now - t < 1500);
      if (this.autoResumeStamps.length >= 4) {
        this.intentionalPause = true;
        this.osInterruptedPause = true;
        this.needsAudioRouteRebuild = true;
        this.clearAutoResumeTimer();
        pStore.setIsPlaying(false);
        this.lastListenWallAt = 0;
        const track = pStore.getCurrentTrack();
        if (track) this.updateMediaSessionMetadata(track);
        return;
      }
      this.autoResumeStamps.push(now);

      this.clearAutoResumeTimer();
      const seq = this.playSeq;
      this.autoResumeTimer = setTimeout(() => {
        this.autoResumeTimer = null;
        if (seq !== this.playSeq) return;
        if (this.intentionalPause || this.isSwitching || this.audio.ended) return;
        if (!useSourceStore.getState().allowSimultaneousPlayback) return;
        if (!usePlayerStore.getState().isPlaying || !this.audio.paused) return;

        void this.audio.play().catch(() => {
          // If OS rejects resume (e.g., active phone call), sync paused state cleanly
          if (seq === this.playSeq && this.audio.paused) {
            this.intentionalPause = true;
            usePlayerStore.getState().setIsPlaying(false);
            const t = usePlayerStore.getState().getCurrentTrack();
            if (t) this.updateMediaSessionMetadata(t);
          }
        });
      }, 15);
    });

    this.audio.addEventListener('stalled', () => {
      if (this.isDemoPlayback || this.isSwitching || this.audio.paused) return;
      if (this.stallFrozenSince === 0) {
        this.stallFrozenSince = Date.now();
        this.stallProgressBaseline = Number.isFinite(this.audio.currentTime) ? this.audio.currentTime : 0;
      }
    });

    this.audio.addEventListener('playing', () => {
      this.stallFrozenSince = 0;
    });

    this.audio.addEventListener('ended', () => {
      if (this.isDemoPlayback || this.isSwitching) return;
      this.intentionalPause = true;
      this.clearAutoResumeTimer();
      this.lastListenWallAt = 0;
      this.handleTrackEnded();
    });

    this.audio.addEventListener('error', () => {
      if (this.isDemoPlayback || this.isSwitching || !this.audio.src) return;
      // Ignore MEDIA_ERR_ABORTED (code 1) and ignore spurious errors when audio is actually playing cleanly
      const errCode = this.audio.error?.code;
      if (errCode === 1) return;
      if (!this.audio.paused && this.audio.readyState >= 3 && !this.audio.error) return;
      this.lastListenWallAt = 0;
      if (this.isResolvingFallback) return;
      const pStore = usePlayerStore.getState();
      if (!pStore.isPlaying) return;
      const curTrack = pStore.getCurrentTrack();
      if (this.currentSourceId === 'offline' && curTrack) {
        useLibraryStore.getState().removeDownloadByTrackId(curTrack.id);
      }
      if (useSourceStore.getState().autoFallback && this.failedSourceIds.length < 3 && curTrack) {
        if (this.currentSourceId && !this.failedSourceIds.includes(this.currentSourceId)) {
          this.failedSourceIds.push(this.currentSourceId);
        }
        void this.trySeamlessFallback(curTrack, this.playSeq, this.getPreciseCurrentTime(), 0);
        return;
      }
      pStore.setIsPlaying(false);
      pStore.showToast('音频流播放失败 · 请切换 LX 自定义音源或登录官方账号');
    });
  }

  private bindMediaSession() {
    // Native Android MediaStyle notification buttons & MediaSession (lock screen / Bluetooth)
    initNativeMediaActionListener((action, position) => {
      if (action === 'play') this.resume();
      else if (action === 'pause') this.pause();
      else if (action === 'noisy_pause') {
        // Headphones unplugged / Bluetooth disconnected -> ALWAYS force pause (never auto-resume)
        this.intentionalPause = true;
        this.pausedByTransientFocus = false;
        this.clearAutoResumeTimer();
        this.pause(true);
      } else if (action === 'call_route_started') {
        // Passive signal: phone call / VoIP switched Bluetooth to SCO/call mode.
        // Mark WebView AudioTrack dirty so when the call ends we rebuild HTMLAudioElement on the fresh A2DP route.
        this.needsAudioRouteRebuild = true;
        if (usePlayerStore.getState().isPlaying || !this.audio.paused) {
          this.pausedByTransientFocus = true;
        }
      } else if (action === 'call_route_restored') {
        // Passive signal: phone call / VoIP ended and Android restored Bluetooth A2DP / normal audio mode.
        const wasPlayingDuringOrBeforeCall =
          this.pausedByTransientFocus || usePlayerStore.getState().isPlaying || !this.audio.paused;
        this.pausedByTransientFocus = false;
        if (this.needsAudioRouteRebuild || wasPlayingDuringOrBeforeCall) {
          void this.recreateAudioElement(wasPlayingDuringOrBeforeCall);
        }
      } else if (action === 'toggle') this.togglePlay();
      else if (action === 'prev') this.prev();
      else if (action === 'next') this.next();
      else if (action === 'seek' && typeof position === 'number') this.seek(position);
    });

    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
    const ms = navigator.mediaSession;
    try {
      ms.setActionHandler('play', () => this.resume());
      ms.setActionHandler('pause', () => this.pause());
      ms.setActionHandler('previoustrack', () => this.prev());
      ms.setActionHandler('nexttrack', () => this.next());
      ms.setActionHandler('seekto', (details) => {
        if (details.seekTime !== undefined) this.seek(details.seekTime);
      });
    } catch {
      // ignore
    }
  }

  /**
   * Reconciles UI play state with real HTMLAudioElement state when returning from background.
   * Prevents OEM Android ROMs / iOS WKWebView silent background suspension from leaving a
   * "fake playing" button state (progress frozen, silent audio, requiring 2 taps to recover).
   */
  private bindVisibilityStateSync() {
    if (typeof document === 'undefined') return;
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState !== 'visible') return;
      const pStore = usePlayerStore.getState();
      if (
        pStore.isPlaying &&
        !pStore.isResolving &&
        !this.isSwitching &&
        !this.isDemoPlayback &&
        !this.activeBarrierId &&
        this.audio.paused
      ) {
        if (useSourceStore.getState().allowSimultaneousPlayback && !this.intentionalPause && this.audio.src) {
          void this.audio.play().catch(() => {
            if (this.audio.paused) {
              this.intentionalPause = true;
              usePlayerStore.getState().setIsPlaying(false);
            }
          });
        } else {
          this.intentionalPause = true;
          pStore.setIsPlaying(false);
          this.lastListenWallAt = 0;
          const track = pStore.getCurrentTrack();
          if (track) this.updateMediaSessionMetadata(track);
        }
      }
    });
  }

  private updateMediaSessionMetadata(track: UnifiedTrack) {
    const pState = usePlayerStore.getState();
    const pos = this.getPreciseCurrentTime();
    const dur =
      Number.isFinite(this.audio.duration) && this.audio.duration > 0
        ? this.audio.duration
        : track.duration || pState.duration || 210;

    if (typeof navigator !== 'undefined' && 'mediaSession' in navigator) {
      try {
        navigator.mediaSession.metadata = new MediaMetadata({
          title: track.title,
          artist: track.artist,
          album: track.album,
          artwork: track.coverUrl ? [{ src: track.coverUrl, sizes: '400x400', type: 'image/jpeg' }] : [],
        });
      } catch {
        // ignore
      }
    }

    syncNativeMediaNotification(
      {
        title: track.title,
        artist: track.artist,
        album: track.album,
        coverUrl: track.coverUrl,
        isPlaying: pState.isPlaying,
        position: pos,
        duration: dur,
      },
      true
    );
  }

  private ensureAudioContext() {
    if (!this.audioCtx) {
      const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (Ctx) this.audioCtx = new Ctx();
    }
    if (this.audioCtx && this.audioCtx.state === 'suspended') {
      void this.audioCtx.resume().catch(() => {});
    }
  }

  private tryConnectAnalyser() {
    // Intentionally disabled: connecting HTMLAudioElement to WebAudio createMediaElementSource()
    // causes Chromium/Android WebView to silently output zeroes (progress moves with NO sound)
    // whenever a switched LX/QQ/Kugou CDN URL lacks CORS Access-Control-Allow-Origin headers
    // or when AudioContext is suspended after backgrounding.
    this.analyserConnected = false;
  }

  private startAmbientSynth(track: UnifiedTrack) {
    if (!useThemeStore.getState().synthEnabled) return;
    try {
      this.ensureAudioContext();
      if (!this.audioCtx) return;
      this.stopAmbientSynth();

      const gain = this.audioCtx.createGain();
      gain.gain.setValueAtTime(0.0001, this.audioCtx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.03, this.audioCtx.currentTime + 0.9);

      const filter = this.audioCtx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 600;
      gain.connect(filter);
      filter.connect(this.audioCtx.destination);

      const chords = track.chords || [261.63, 329.63, 392.0, 493.88];
      chords.forEach((freq, i) => {
        if (!this.audioCtx) return;
        const osc = this.audioCtx.createOscillator();
        osc.type = i % 2 === 0 ? 'sine' : 'triangle';
        osc.frequency.value = freq * 0.5;
        osc.connect(gain);
        osc.start();
        this.synthOscs.push(osc);
      });
      this.synthGain = gain;
    } catch {
      // ignore
    }
  }

  private stopAmbientSynth() {
    if (!this.audioCtx || !this.synthGain) return;
    try {
      const now = this.audioCtx.currentTime;
      this.synthGain.gain.cancelScheduledValues(now);
      this.synthGain.gain.setValueAtTime(Math.max(this.synthGain.gain.value, 0.0001), now);
      this.synthGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.3);
      const toStop = [...this.synthOscs];
      this.synthOscs = [];
      setTimeout(() => {
        toStop.forEach((o) => {
          try {
            o.stop();
            o.disconnect();
          } catch {
            // ignore
          }
        });
      }, 340);
    } catch {
      // ignore
    }
  }

  private startDemoMode(track: UnifiedTrack) {
    this.isDemoPlayback = true;
    this.audio.pause();
    this.startAmbientSynth(track);
    if (this.demoTimer) clearInterval(this.demoTimer);
    this.demoTimer = setInterval(() => {
      const pState = usePlayerStore.getState();
      if (!pState.isPlaying || !this.isDemoPlayback) return;
      const nextTime = pState.currentTime + 1;
      this.playedSecondsCurrent += 1;
      useLibraryStore.getState().addListeningSecond();
      if (nextTime >= pState.duration) {
        this.handleTrackEnded();
        return;
      }
      pState.setTime(nextTime);
      this.checkScrobble(nextTime, pState.duration);
    }, 1000);
  }

  private stopDemoMode() {
    this.isDemoPlayback = false;
    if (this.demoTimer) {
      clearInterval(this.demoTimer);
      this.demoTimer = null;
    }
    this.stopAmbientSynth();
  }

  private checkScrobble(currentTime: number, duration: number) {
    const track = usePlayerStore.getState().getCurrentTrack();
    if (!track || this.scrobbledTrackId === track.id) return;
    const pct = duration > 0 ? (currentTime / duration) * 100 : 0;
    if (pct >= 50 || currentTime >= 120 || this.playedSecondsCurrent >= 120) {
      this.scrobbledTrackId = track.id;
      useLibraryStore.getState().recordScrobble(track, Math.max(50, pct));

      // Real Netease Weblog Scrobble when logged in
      if (track.platform === 'WY' && track.platformId) {
        const wyAcc = useSourceStore.getState().accounts.find((a) => a.id === 'wy');
        if (wyAcc?.loggedIn && wyAcc.cookie) {
          void scrobbleWyPlay(track.platformId, currentTime, wyAcc.cookie);
        }
      }
    }
  }

  private startSpectrumLoop() {
    if (this.spectrumTimer) clearInterval(this.spectrumTimer);
    const freqData = new Uint8Array(32);

    this.spectrumTimer = setInterval(() => {
      const pState = usePlayerStore.getState();
      // SpectrumBars is only visible in FullPlayerStage Cover View — skip updates otherwise to save 8 renders/sec!
      if (!pState.isFullPlayerOpen || pState.isLyricView) {
        return;
      }
      if (!pState.isPlaying) {
        if (pState.spectrum.some((v) => v > 4)) {
          pState.setSpectrum(Array(16).fill(4));
        }
        return;
      }

      if (!this.isDemoPlayback && this.analyser && this.analyserConnected) {
        this.analyser.getByteFrequencyData(freqData);
        let energy = 0;
        const bars: number[] = [];
        for (let i = 0; i < 16; i++) {
          const val = freqData[i] || 0;
          energy += val;
          bars.push(Math.max(4, Math.min(22, Math.round(4 + (val / 255) * 18))));
        }
        if (energy > 16) {
          pState.setSpectrum(bars);
          return;
        }
      }

      const now = Date.now() * 0.008;
      const bars = Array.from({ length: 16 }, (_, i) => {
        const wave = Math.sin(now + i * 0.65) * 0.5 + 0.5;
        return Math.floor(5 + wave * 17 * (0.65 + Math.random() * 0.35));
      });
      pState.setSpectrum(bars);
    }, 120);
  }

  private handleTrackEnded() {
    const pState = usePlayerStore.getState();
    if (pState.sleepTimerAfterTrack) {
      pState.clearSleepTimer();
      this.pause();
      pState.showToast('当前歌曲播放完毕，定时关闭已生效');
      return;
    }
    if (listenTogether.isInRoom()) {
      // Only host auto-advances to prevent double-skip across members
      if (!listenTogether.isHost()) return;
      if (pState.playMode === 1) {
        this.seek(0);
        this.resume();
      } else {
        this.next(true);
      }
      return;
    }
    if (pState.playMode === 1) {
      this.seek(0);
      this.resume();
    } else {
      this.next();
    }
  }

  private async loadAndPlayUrl(url: string, startAt = 0, seq: number): Promise<boolean> {
    if (seq !== this.playSeq) return false;
    // When joining mid-song (startAt > 0.5), ALWAYS preload to canplay -> wait for 'seeked' -> play()!
    // Never race play() against an in-flight loadedmetadata seek on Android/iOS WebView.
    if (startAt > 0.5) {
      const preOk = await this.preloadToCanPlay(url, startAt, seq, 3200);
      if (!preOk || seq !== this.playSeq) return false;
      const liveTarget = listenTogether.isInRoom()
        ? Math.max(startAt, listenTogether.getExpectedPositionSec())
        : startAt;
      await this.waitForSeeked(liveTarget, seq, 2400);
      if (seq !== this.playSeq) return false;
      this.isSwitching = false;
      this.tryConnectAnalyser();
      // If room paused while we were preloading/seeking, stay paused instead of auto-playing
      if (
        listenTogether.isInRoom() &&
        !this.activeBarrierId &&
        Date.now() - this.lastLocalControlAt > 1500 &&
        !useListenTogetherStore.getState().lastServerPlaying
      ) {
        this.audio.pause();
        usePlayerStore.getState().setIsPlaying(false);
        usePlayerStore.getState().setTime(this.audio.currentTime || liveTarget);
        return true;
      }
      try {
        await this.audio.play();
        if (seq !== this.playSeq) return false;
        usePlayerStore.getState().setTime(this.audio.currentTime || liveTarget);
        return true;
      } catch (err) {
        if (seq !== this.playSeq) return false;
        if (!this.audio.paused && this.audio.readyState >= 2 && !this.audio.error) return true;
        if (err instanceof DOMException && err.name === 'AbortError' && !this.audio.error) return true;
        return false;
      }
    }

    this.isSwitching = true;
    this.audio.pause();
    this.audio.crossOrigin = null;
    this.audio.muted = false;
    this.audio.volume = this.volume;
    this.audio.playbackRate = 1;
    this.audio.src = url;
    this.audio.load();
    const onMeta = () => {
      if (seq !== this.playSeq) return;
      const realDur = this.audio.duration;
      if (startAt > 0.5) {
        try {
          if (Number.isFinite(realDur) && startAt < realDur - 1) {
            this.audio.currentTime = startAt;
          }
        } catch {
          // ignore
        }
      }
      // Auto-detect 30s/60s VIP trial preview clips OR abnormal wrong-song duration mismatch (4-layer guard)
      const curTrack = usePlayerStore.getState().getCurrentTrack();
      const srcCfg = useSourceStore.getState();
      const isThirdPartyLx =
        Boolean(this.currentSourceId) &&
        curTrack?.platform !== 'BL' &&
        !['local', 'offline', 'navidrome', 'bili_direct', 'official_wy', 'official_kg', 'shared_room'].includes(
          this.currentSourceId || ''
        );
      if (
        curTrack &&
        Number.isFinite(realDur) &&
        realDur > 0.5 &&
        !this.isResolvingFallback &&
        this.currentSourceId !== 'local' &&
        this.currentSourceId !== 'offline'
      ) {
        // Detect 3~15s rogue voice-error clips (e.g. "酷我登录状态已过期" 6s MP3) returned by expired LX sources
        const isErrorVoiceClip =
          isThirdPartyLx &&
          realDur <= 15 &&
          (curTrack.duration >= 30 || !curTrack.duration) &&
          srcCfg.autoFallback &&
          this.failedSourceIds.length < 4;

        const isTrialPreview =
          !isErrorVoiceClip &&
          curTrack.duration >= 120 &&
          realDur > 15 &&
          realDur <= 75 &&
          realDur < curTrack.duration * 0.55 &&
          srcCfg.autoFallback &&
          this.failedSourceIds.length < 3;

        const diffSec = Math.abs(realDur - curTrack.duration);
        const diffRatio = curTrack.duration > 0 ? diffSec / curTrack.duration : 0;
        const looksLikeWrongDuration =
          !isErrorVoiceClip &&
          !isTrialPreview &&
          isThirdPartyLx &&
          curTrack.duration >= 90 &&
          curTrack.duration !== 210 &&
          diffSec > 25 &&
          diffRatio > 0.15;

        // Always silently penalize bad source in the health router so future tracks auto-route around it
        if (isErrorVoiceClip || isTrialPreview || looksLikeWrongDuration) {
          recordSourcePenalty(this.currentSourceId, curTrack.platform);
        }

        const isWrongSongDuration =
          looksLikeWrongDuration &&
          srcCfg.smartDurationGuard &&
          this.failedSourceIds.length < 2;

        if (isErrorVoiceClip || isTrialPreview || isWrongSongDuration) {
          if (isErrorVoiceClip) {
            try {
              this.audio.pause();
            } catch {
              // ignore
            }
          }
          if (this.currentSourceId && !this.failedSourceIds.includes(this.currentSourceId)) {
            this.failedSourceIds.push(this.currentSourceId);
          }
          usePlayerStore
            .getState()
            .showToast(
              isErrorVoiceClip
                ? `检测到 ${Math.round(realDur)}s 异常提示音频 · 正在自动切换音源...`
                : isTrialPreview
                ? `检测到 ${Math.round(realDur)}s 试听片段 · 正在自动切换完整音源...`
                : `检测到疑似错歌（原 ${Math.round(curTrack.duration)}s / 实 ${Math.round(realDur)}s）· 自动换源中...`
            );
          void this.trySeamlessFallback(curTrack, seq, 0, this.failedSourceIds.length - 1, true);
        }
      }
    };
    this.audio.addEventListener('loadedmetadata', onMeta, { once: true });
    this.tryConnectAnalyser();

    try {
      await this.audio.play();
      this.isSwitching = false;
      return seq === this.playSeq;
    } catch (err) {
      this.isSwitching = false;
      if (seq !== this.playSeq) return false;
      // If audio is actually playing cleanly (e.g. harmless AbortError during concurrent play/seek), do NOT fallback!
      if (!this.audio.paused && this.audio.readyState >= 2 && !this.audio.error) {
        return true;
      }
      if (err instanceof DOMException && err.name === 'AbortError' && !this.audio.error) {
        return true;
      }
      return false;
    }
  }

  private syncActiveLxSourceIfMatched(sourceId?: string) {
    if (!sourceId) return;
    const srcStore = useSourceStore.getState();
    const matched = srcStore.lxSources.find((s) => s.id === sourceId);
    if (matched && (!matched.active || srcStore.activeSourceMode !== 'lx')) {
      srcStore.activateLxSource(matched.id);
    }
  }

  private async trySeamlessFallback(
    track: UnifiedTrack,
    seq: number,
    resumeAt = 0,
    attempt = 0,
    forceReplaceTrial = false
  ) {
    // Guard: if audio is ALREADY playing cleanly right now (and NOT replacing a detected 1-min trial clip), NEVER rip it away!
    if (
      !forceReplaceTrial &&
      !this.audio.paused &&
      this.audio.readyState >= 3 &&
      !this.audio.error &&
      this.audio.currentTime > 0.2
    ) {
      usePlayerStore.getState().setIsResolving(false);
      usePlayerStore.getState().setIsPlaying(true);
      return;
    }
    if (attempt >= 3 || seq !== this.playSeq) {
      if (seq === this.playSeq) {
        usePlayerStore.getState().setIsResolving(false);
        usePlayerStore.getState().setIsPlaying(false);
        usePlayerStore.getState().showToast('当前直链无法解码 · 请尝试切换 LX 音源');
      }
      return;
    }
    const pStore = usePlayerStore.getState();
    this.isResolvingFallback = true;
    pStore.setIsResolving(true);
    try {
      const resolved = await resolveTrackAudio(track, {
        forceFresh: true,
        excludeSourceIds: [...this.failedSourceIds],
      });
      if (seq !== this.playSeq) return;
      pStore.setIsResolving(false);

      if (resolved?.url) {
        this.currentSourceId = resolved.sourceId;
        this.syncActiveLxSourceIfMatched(resolved.sourceId);
        this.stopDemoMode();
        usePlayerStore.getState().updateTrackMetaById(track.id, {
          streamUrl: resolved.url,
          quality: resolved.quality,
          resolvedBy: resolved.sourceLabel,
          ...(resolved.sourceId !== 'offline' && resolved.sourceId !== 'local' ? { localUri: undefined } : {}),
        });
        const ok = await this.loadAndPlayUrl(resolved.url, resumeAt, seq);
        if (ok) {
          pStore.setIsPlaying(true);
          pStore.showToast(`原直链不可播 · 已自动无缝切至「${resolved.sourceLabel}」`);
          return;
        }
        if (resolved.sourceId === 'offline') {
          useLibraryStore.getState().removeDownloadByTrackId(track.id);
        }
        if (resolved.sourceId && !this.failedSourceIds.includes(resolved.sourceId)) {
          this.failedSourceIds.push(resolved.sourceId);
        }
        if (attempt + 1 < 3 && seq === this.playSeq) {
          await this.trySeamlessFallback(track, seq, resumeAt, attempt + 1);
          return;
        }
      }

      if (seq === this.playSeq) {
        pStore.setIsPlaying(false);
        pStore.showToast('当前直链无法解码 · 请尝试切换 LX 音源');
      }
    } catch {
      if (seq === this.playSeq) {
        pStore.setIsResolving(false);
        pStore.setIsPlaying(false);
      }
    } finally {
      this.isResolvingFallback = false;
    }
  }

  public async playTrack(
    track: UnifiedTrack,
    queue?: UnifiedTrack[],
    openStage = false,
    internalOptions?: {
      fromRemote?: boolean;
      startAt?: number;
      autoPlay?: boolean;
      autoNext?: boolean;
      isSameQueueSwitch?: boolean;
      sharedStreamUrl?: string;
      barrierId?: string;
    }
  ) {
    const fromRemote = Boolean(internalOptions?.fromRemote);
    const autoPlay = internalOptions?.autoPlay ?? true;
    const autoNext = Boolean(internalOptions?.autoNext);

    const pStore = usePlayerStore.getState();
    const targetQueue = queue && queue.length ? queue : pStore.queue;
    let idx = targetQueue.findIndex((t) => t.id === track.id);
    let finalQueue = targetQueue;
    if (idx === -1) {
      finalQueue = [track, ...targetQueue];
      idx = 0;
    }

    // Listen Together permission guard (checked BEFORE resolving or broadcasting)
    let roomBroadcastMode: null | 'switch' | 'takeover' = null;
    if (!fromRemote && listenTogether.isInRoom()) {
      const sameQueue = Boolean(internalOptions?.isSameQueueSwitch) || !queue || listenTogether.isSameSharedQueue(queue);
      if (sameQueue) {
        if (!autoNext) {
          const check = listenTogether.checkCanSwitchTrack();
          if (!check.allowed) {
            pStore.showToast(check.reason || '当前已锁定切歌权限');
            return;
          }
        }
        roomBroadcastMode = 'switch';
      } else {
        const check = listenTogether.checkCanSwitchPlaylist();
        if (!check.allowed) {
          pStore.showToast(check.reason || '当前已锁定切歌单权限');
          return;
        }
        roomBroadcastMode = 'takeover';
      }
    }

    const seq = ++this.playSeq;
    this.intentionalPause = !autoPlay;
    this.osInterruptedPause = false;
    this.failedSourceIds = [];
    this.currentSourceId = undefined;
    this.isResolvingFallback = false;
    this.stallRecoveryCount = 0;
    this.stallProgressBaseline = -1;
    this.stallFrozenSince = 0;
    this.lastListenWallAt = 0;
    this.listenFracSec = 0;
    this.clearBarrierTimers();
    this.activeBarrierId = null;
    this.barrierReadySent = false;

    // Determine whether to use Two-Phase Ready Barrier (multi-member room only)
    const barrierId =
      autoPlay && listenTogether.isMultiMemberRoom()
        ? fromRemote
          ? internalOptions?.barrierId || null
          : `b_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`
        : null;
    if (barrierId) {
      this.activeBarrierId = barrierId;
      this.activeBarrierSeq = seq;
    }

    // Immediately stop previous audio so the old song NEVER keeps playing while resolving the new one
    this.isSwitching = true;
    this.stopDemoMode();
    this.audio.pause();
    this.audio.removeAttribute('src');
    this.audio.load();
    this.isSwitching = false;

    pStore.setQueueAndPlay(finalQueue, idx, openStage);
    pStore.setIsResolving(true);
    pStore.setIsPlaying(autoPlay);
    this.scrobbledTrackId = null;
    this.playedSecondsCurrent = 0;
    useLibraryStore.getState().recordPlayStart(track);
    this.updateMediaSessionMetadata(track);

    // Fetch real lyrics asynchronously (YRC / KRC / LRC) — bound to track.id so switching never overwrites wrong song
    if (!track.lyrics || !track.lyrics.length) {
      void loadLyricsForTrack(track).then((lyrics) => {
        if (lyrics.length) {
          usePlayerStore.getState().updateTrackMetaById(track.id, { lyrics });
        }
      });
    }

    // Helper: complete playback either via Two-Phase Ready Barrier or immediately
    const finishPreparedPlayback = async (
      finalUrl: string,
      alreadyPreloaded: boolean,
      startAt: number
    ): Promise<boolean> => {
      if (seq !== this.playSeq) return false;
      const effectiveAutoPlay =
        autoPlay && !(fromRemote && listenTogether.isInRoom() && !barrierId && !useListenTogetherStore.getState().lastServerPlaying);
      if (!effectiveAutoPlay) {
        if (!alreadyPreloaded) {
          await this.preloadToCanPlay(finalUrl, startAt, seq, 2200);
          if (seq !== this.playSeq) return false;
        }
        this.audio.pause();
        if (startAt > 0.5 && Number.isFinite(this.audio.duration) && startAt < this.audio.duration - 1.5) {
          await this.waitForSeeked(startAt, seq, 2200);
          if (seq !== this.playSeq) return false;
          this.audio.pause();
          pStore.setTime(this.audio.currentTime || startAt);
        } else if (startAt > 0.5) {
          pStore.setTime(startAt);
        }
        this.isSwitching = false;
        pStore.setIsResolving(false);
        pStore.setIsPlaying(false);
        this.updateMediaSessionMetadata(track);
        return true;
      }

      if (barrierId && this.activeBarrierId === barrierId) {
        const preOk = alreadyPreloaded ? true : await this.preloadToCanPlay(finalUrl, startAt, seq, 2400);
        if (seq !== this.playSeq) return false;
        if (!preOk) return false;

        // Check if server already fired barrier_go while we were buffering / falling back
        const alreadyFired = this.firedBarrierGoMap.get(barrierId);
        if (alreadyFired) {
          this.activeBarrierId = null;
          const goWallTs = alreadyFired.receivedAt + alreadyFired.evt.delayMs;
          const remainBeforeGo = goWallTs - Date.now();
          if (remainBeforeGo > 20) {
            this.barrierGoTimer = setTimeout(() => {
              if (seq !== this.playSeq) return;
              void this.launchPreparedAudio(seq, alreadyFired.evt.positionSec, alreadyFired.evt.isPlaying);
              this.scheduleNextTrackPreResolve(finalQueue, idx);
            }, remainBeforeGo);
            return true;
          }
          const elapsedSinceGo = Math.max(0, (Date.now() - goWallTs) / 1000);
          const catchupPos = alreadyFired.evt.positionSec + elapsedSinceGo;
          await this.launchPreparedAudio(seq, catchupPos > 0.35 ? catchupPos : 0, alreadyFired.evt.isPlaying);
          this.scheduleNextTrackPreResolve(finalQueue, idx);
          return true;
        }

        // Report READY to server and wait for synchronized barrier_go
        // (Bilibili tracks download a local .m4a on the partner device, so allow a wider 6.8s barrier window)
        const barrierWaitMs = track.platform === 'BL' ? 6800 : 3600;
        this.barrierReadySent = true;
        listenTogether.emitTrackReady(barrierId);
        this.barrierSafetyTimer = setTimeout(() => {
          if (seq !== this.playSeq || this.activeBarrierId !== barrierId) return;
          this.activeBarrierId = null;
          void this.launchPreparedAudio(seq, startAt, true);
          this.scheduleNextTrackPreResolve(finalQueue, idx);
        }, barrierWaitMs);
        return true;
      }

      // Single-device or 1-person room: direct immediate playback
      pStore.setIsResolving(false);
      const ok = alreadyPreloaded
        ? (await this.launchPreparedAudio(seq, startAt, true), !this.audio.paused || this.audio.readyState >= 2)
        : await this.loadAndPlayUrl(finalUrl, startAt, seq);
      if (ok && seq === this.playSeq) {
        this.scheduleNextTrackPreResolve(finalQueue, idx);
      }
      return ok;
    };

    try {
      // FAST PATH (Receiver): try initiator's shared public URL first (NEVER probe localhost/_capacitor_file_ URLs!)
      // On iOS WKWebView, skip shared FLAC / Hi-Res streams because AVPlayer miscomputes seek offsets on HTTP FLAC;
      // let iOS resolve a clean 320k CBR MP3 stream instead so audio & lyrics stay 100% aligned!
      const isIosDevice = Capacitor.getPlatform() === 'ios';
      const blockIosLossless = isIosDevice && !useSourceStore.getState().iosAllowLossless;
      const rawShared = fromRemote ? internalOptions?.sharedStreamUrl : undefined;
      const isIncompatibleIosFlac =
        blockIosLossless &&
        Boolean(
          (rawShared && /\.flac(\?|$)/i.test(rawShared)) ||
            track.quality === 'Hi-Res' ||
            track.quality === 'FLAC'
        );
      const sharedUrl =
        !isIncompatibleIosFlac &&
        rawShared &&
        /^https?:\/\//i.test(rawShared) &&
        !/^https?:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?\//i.test(rawShared) &&
        !rawShared.includes('_capacitor_file_')
          ? rawShared
          : undefined;
      if (sharedUrl) {
        const rawStartAt =
          listenTogether.isInRoom() && !barrierId
            ? Math.max(0, listenTogether.getExpectedPositionSec())
            : internalOptions?.startAt || 0;
        const startAt = barrierId || rawStartAt < 3.0 ? 0 : rawStartAt;
        const preOk = await this.preloadToCanPlay(sharedUrl, startAt, seq, 4200);
        if (seq !== this.playSeq) return;
        if (preOk) {
          this.currentSourceId = 'shared_room';
          this.stopDemoMode();
          usePlayerStore.getState().updateTrackMetaById(track.id, {
            streamUrl: sharedUrl,
            resolvedBy: '房间共享直链',
          });
          const done = await finishPreparedPlayback(sharedUrl, true, startAt);
          if (done) return;
        }
        // Shared URL failed (e.g. IP-bound VIP CDN 403 or timeout) -> fall back transparently to local resolver!
      }

      // Check next-track pre-resolve cache first (valid for 8 minutes & must match preferred/iOS-safe quality)
      const cached = this.nextTrackCache.get(track.id);
      const prefQ = useSourceStore.getState().preferredQuality;
      const expectedQ = blockIosLossless && (prefQ === 'Hi-Res' || prefQ === 'FLAC') ? '320k' : prefQ;
      const trackBlacklist = useSourceStore.getState().blacklistedSourceTracks?.[track.id] || [];
      const cacheValid =
        cached &&
        Date.now() - cached.ts < 8 * 60 * 1000 &&
        (track.platform === 'BL' || cached.quality === expectedQ) &&
        !(blockIosLossless && /\.flac(\?|$)/i.test(cached.url)) &&
        !trackBlacklist.includes(cached.sourceId) &&
        !trackBlacklist.includes(cached.sourceLabel);
      const resolved = cacheValid
        ? {
            url: cached.url,
            quality: cached.quality,
            sourceId: cached.sourceId,
            sourceLabel: cached.sourceLabel,
            fallbackUsed: false,
          }
        : await resolveTrackAudio(track);
      if (seq !== this.playSeq) return;

      // Initiator broadcasts track + shared public URL + barrierId right after resolving
      // (Exclude local Capacitor cache URLs like Bilibili's https://localhost/_capacitor_file_/...)
      if (roomBroadcastMode) {
        this.lastLocalControlAt = Date.now();
        const publicSharedUrl =
          resolved?.url &&
          /^https?:\/\//i.test(resolved.url) &&
          !/^https?:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?\//i.test(resolved.url) &&
          !resolved.url.includes('_capacitor_file_')
            ? resolved.url
            : undefined;
        if (roomBroadcastMode === 'switch') {
          listenTogether.emitSwitchTrack(track, idx, autoNext, publicSharedUrl, barrierId || undefined);
        } else {
          listenTogether.emitTakeoverQueue(track, finalQueue, publicSharedUrl, barrierId || undefined);
        }
      }

      if (resolved?.url) {
        this.currentSourceId = resolved.sourceId;
        if (resolved.fallbackUsed) {
          this.syncActiveLxSourceIfMatched(resolved.sourceId);
        }
        this.stopDemoMode();
        usePlayerStore.getState().updateTrackMetaById(track.id, {
          streamUrl: resolved.url,
          quality: resolved.quality,
          resolvedBy: resolved.sourceLabel,
        });
        if (resolved.fallbackUsed && resolved.fallbackReason) {
          pStore.showToast(resolved.fallbackReason);
        }

        const rawStartAt =
          fromRemote && listenTogether.isInRoom() && !barrierId
            ? Math.max(0, listenTogether.getExpectedPositionSec())
            : internalOptions?.startAt || 0;
        const startAt = barrierId || (fromRemote && (internalOptions?.startAt === 0 || rawStartAt < 3.0)) ? 0 : rawStartAt;

        const ok = await finishPreparedPlayback(resolved.url, false, startAt);
        if (!ok && seq === this.playSeq) {
          this.activeBarrierId = null;
          this.clearBarrierTimers();
          if (resolved.sourceId === 'offline') {
            useLibraryStore.getState().removeDownloadByTrackId(track.id);
          }
          if (resolved.sourceId && !this.failedSourceIds.includes(resolved.sourceId)) {
            this.failedSourceIds.push(resolved.sourceId);
            recordSourcePenalty(resolved.sourceId, track.platform);
          }
          if (useSourceStore.getState().autoFallback && this.failedSourceIds.length < 3) {
            await this.trySeamlessFallback(track, seq, startAt, 0);
          } else {
            pStore.setIsResolving(false);
            pStore.setIsPlaying(false);
            pStore.showToast('当前直链无法解码 · 请尝试切换 LX 音源');
          }
        }
      } else if (track.id.startsWith('demo_')) {
        pStore.setIsResolving(false);
        this.activeBarrierId = null;
        this.startDemoMode(track);
      } else {
        pStore.setIsResolving(false);
        this.activeBarrierId = null;
        this.stopDemoMode();
        this.audio.pause();
        pStore.setIsPlaying(false);
        pStore.showToast(
          track.platform === 'BL'
            ? 'B站音频加载超时 · 请点播放重试或切下一首'
            : '该曲目受版权/VIP限制 · 请在「音源」切换 LX 脚本或登录官方账号'
        );
      }
    } catch {
      if (seq !== this.playSeq) return;
      this.activeBarrierId = null;
      this.clearBarrierTimers();
      pStore.setIsResolving(false);
      pStore.setIsPlaying(false);
      pStore.showToast('音源解析超时 · 请检查网络或切换 LX 音源');
    }
  }

  /**
   * Permanently blacklists the current source for the currently playing track
   * and immediately re-resolves using another healthy source.
   */
  public async blacklistCurrentSourceAndSwitch() {
    const pStore = usePlayerStore.getState();
    const track = pStore.getCurrentTrack();
    if (!track) return;
    const srcStore = useSourceStore.getState();
    const badId = this.currentSourceId || srcStore.getActiveLxSource()?.id || '';
    const badLabel = track.resolvedBy || srcStore.getActiveChannelInfo().shortName || badId;
    if (badId || badLabel) {
      srcStore.blacklistSourceForTrack(track.id, badId || badLabel, {
        trackTitle: track.title,
        trackArtist: track.artist,
        sourceId: badId || badLabel,
        sourceLabel: badLabel || badId,
        trackSnapshot: {
          id: track.id,
          title: track.title,
          artist: track.artist,
          platform: track.platform,
          platformId: track.platformId,
          songmid: track.songmid,
          copyrightId: track.copyrightId,
          lrcUrl: track.lrcUrl,
          hash: track.hash,
          duration: track.duration,
          coverUrl: track.coverUrl,
        },
      });
      if (badId) {
        recordSourcePenalty(badId, track.platform);
      }
    }
    this.nextTrackCache.delete(track.id);
    pStore.showToast(`已永久拉黑「${badLabel}」的《${track.title}》· 正在切换音源...`);
    await this.reResolveCurrentTrack(false);
  }

  /**
   * Switches playback audio quality seamlessly from the player stage.
   * Pass 1 (strictQuality: true): searches across ranked healthy sources for a source that genuinely provides targetQuality
   * (so if the current 320k source lacks Hi-Res/FLAC, it automatically switches to another healthy source that HAS it!).
   * Pass 2 (fallback): if no source has targetQuality for this song, falls back to the highest available quality gracefully.
   */
  public async switchQuality(targetQuality: AudioQuality) {
    const pStore = usePlayerStore.getState();
    const srcStore = useSourceStore.getState();
    const isIos = Capacitor.getPlatform() === 'ios';
    const isLosslessTarget = targetQuality === 'Hi-Res' || targetQuality === 'FLAC';
    if (isIos) {
      srcStore.setIosAllowLossless(isLosslessTarget);
    }
    srcStore.setPreferredQuality(targetQuality);

    const track = pStore.getCurrentTrack();
    if (!track || (!track.platformId && !track.songmid && !track.hash && !track.streamUrl)) {
      pStore.showToast(
        isIos && isLosslessTarget
          ? `已设为 ${targetQuality} · 注意：iOS 在线无损可能导致歌词与唱词进度不一致`
          : `默认播放音质已设为 ${targetQuality}`
      );
      return;
    }
    if (track.platform === 'BL') {
      pStore.showToast('B站纯音频为固定高清流，已为您保存默认音质偏好');
      return;
    }

    const seq = ++this.playSeq;
    const resumeAt = this.getPreciseCurrentTime();
    const wasPlaying = pStore.isPlaying;
    this.failedSourceIds = [];
    this.stallRecoveryCount = 0;
    this.stallProgressBaseline = -1;
    this.stallFrozenSince = 0;
    pStore.setIsResolving(true);
    pStore.showToast(`正在匹配 ${targetQuality} 音源...`);

    try {
      // Pass 1: strictly require targetQuality across the ranked multi-source pool (auto-switches source if needed!)
      let resolved = await resolveTrackAudio(track, {
        forceFresh: true,
        qualityOverride: targetQuality,
        strictQuality: true,
      });
      if (seq !== this.playSeq) return;

      let downgraded = false;
      // Pass 2: if no source has exact targetQuality for this track, fall back to best available quality
      if (!resolved?.url) {
        downgraded = true;
        resolved = await resolveTrackAudio(track, {
          forceFresh: true,
          qualityOverride: targetQuality,
          strictQuality: false,
        });
        if (seq !== this.playSeq) return;
      }

      pStore.setIsResolving(false);

      if (resolved?.url) {
        this.currentSourceId = resolved.sourceId;
        this.syncActiveLxSourceIfMatched(resolved.sourceId);
        this.stopDemoMode();
        usePlayerStore.getState().updateTrackMetaById(track.id, {
          streamUrl: resolved.url,
          quality: resolved.quality,
          resolvedBy: resolved.sourceLabel,
          ...(resolved.sourceId !== 'offline' && resolved.sourceId !== 'local' ? { localUri: undefined } : {}),
        });

        const iosLosslessWarn =
          isIos && (resolved.quality === 'Hi-Res' || resolved.quality === 'FLAC')
            ? ' · 注意：iOS 播无损可能导致歌词进度不一致'
            : '';
        const msg = downgraded
          ? `当前各源暂缺 ${targetQuality} · 已切至最高可用 ${resolved.quality}（${resolved.sourceLabel}）${iosLosslessWarn}`
          : `已切换音质至 ${resolved.quality}（${resolved.sourceLabel}）${iosLosslessWarn}`;

        if (wasPlaying) {
          const ok = await this.loadAndPlayUrl(resolved.url, resumeAt, seq);
          if (ok) {
            pStore.setIsPlaying(true);
            pStore.showToast(msg);
          } else if (seq === this.playSeq) {
            if (resolved.sourceId) this.failedSourceIds.push(resolved.sourceId);
            if (useSourceStore.getState().autoFallback) {
              await this.trySeamlessFallback(track, seq, resumeAt);
            } else {
              pStore.setIsPlaying(false);
              pStore.showToast(`「${resolved.sourceLabel}」${resolved.quality} 直链无法解码`);
            }
          }
        } else {
          this.isSwitching = true;
          this.audio.src = resolved.url;
          this.audio.load();
          this.isSwitching = false;
          pStore.showToast(msg);
        }
      } else {
        pStore.showToast(`暂未解析到 ${targetQuality} 音源，保持当前播放`);
      }
    } catch {
      if (seq === this.playSeq) {
        pStore.setIsResolving(false);
        pStore.showToast('切换音质超时，保持当前播放');
      }
    }
  }

  /**
   * Seamlessly re-resolve the currently playing track after user switches LX/Official source,
   * preserving current playback position and syncing player UI immediately.
   */
  public async reResolveCurrentTrack(preserveTime = true) {
    const pStore = usePlayerStore.getState();
    const track = pStore.getCurrentTrack();
    if (!track || (!track.platformId && !track.songmid && !track.hash && !track.streamUrl)) {
      return;
    }

    const seq = ++this.playSeq;
    const resumeAt = preserveTime ? this.getPreciseCurrentTime() : 0;
    const wasPlaying = pStore.isPlaying;
    this.failedSourceIds = [];
    this.stallRecoveryCount = 0;
    this.stallProgressBaseline = -1;
    this.stallFrozenSince = 0;
    pStore.setIsResolving(true);

    try {
      const resolved = await resolveTrackAudio(track, { forceFresh: true });
      if (seq !== this.playSeq) return;
      pStore.setIsResolving(false);

      if (resolved?.url) {
        this.currentSourceId = resolved.sourceId;
        this.syncActiveLxSourceIfMatched(resolved.sourceId);
        this.stopDemoMode();
        usePlayerStore.getState().updateTrackMetaById(track.id, {
          streamUrl: resolved.url,
          quality: resolved.quality,
          resolvedBy: resolved.sourceLabel,
          ...(resolved.sourceId !== 'offline' && resolved.sourceId !== 'local' ? { localUri: undefined } : {}),
        });

        if (wasPlaying) {
          const ok = await this.loadAndPlayUrl(resolved.url, resumeAt, seq);
          if (ok) {
            pStore.setIsPlaying(true);
            pStore.showToast(
              resolved.fallbackUsed
                ? `所选源暂不可用 · 已自动同步切至「${resolved.sourceLabel}」`
                : `已无缝切源至「${resolved.sourceLabel}」· ${resolved.quality}`
            );
          } else if (seq === this.playSeq) {
            if (resolved.sourceId) this.failedSourceIds.push(resolved.sourceId);
            if (useSourceStore.getState().autoFallback) {
              await this.trySeamlessFallback(track, seq, resumeAt);
            } else {
              pStore.setIsPlaying(false);
              pStore.showToast(`「${resolved.sourceLabel}」直链无法解码`);
            }
          }
        } else {
          // Prepare new URL without forcing autoplay if user had paused
          this.isSwitching = true;
          this.audio.src = resolved.url;
          this.audio.load();
          this.isSwitching = false;
          pStore.showToast(`音源已同步为「${resolved.sourceLabel}」· ${resolved.quality}`);
        }
      } else {
        pStore.showToast('新音源暂未解析到该曲目，保持当前播放');
      }
    } catch {
      if (seq === this.playSeq) {
        pStore.setIsResolving(false);
        pStore.showToast('切源解析超时，保持当前播放');
      }
    }
  }

  /**
   * Rebuilds the underlying HTMLAudioElement from scratch so Android WebView / Chromium
   * releases any dead AudioTrack bound to a stale Bluetooth SCO / post-call audio sink
   * and allocates a fresh AudioTrack on the active A2DP / speaker output route.
   */
  private async recreateAudioElement(autoResume: boolean) {
    const pStore = usePlayerStore.getState();
    const curTrack = pStore.getCurrentTrack();
    const oldAudio = this.audio;
    const oldSrc = oldAudio.src || curTrack?.streamUrl || '';
    const savedTime =
      Number.isFinite(oldAudio.currentTime) && oldAudio.currentTime > 0
        ? oldAudio.currentTime
        : pStore.currentTime || 0;

    this.needsAudioRouteRebuild = false;
    this.isSwitching = true;

    try {
      oldAudio.pause();
      oldAudio.removeAttribute('src');
      oldAudio.load();
    } catch {
      // ignore teardown errors
    }

    // Reset AudioContext if it was suspended during call
    if (this.audioCtx && this.audioCtx.state === 'suspended') {
      void this.audioCtx.resume().catch(() => {});
    }

    const fresh = new Audio();
    fresh.preload = 'auto';
    fresh.volume = this.volume;
    fresh.muted = false;
    this.audio = fresh;
    this.bindAudioEvents();

    if (!oldSrc || this.isDemoPlayback) {
      this.isSwitching = false;
      return;
    }

    const seq = ++this.playSeq;
    const ready = await this.preloadToCanPlay(oldSrc, savedTime, seq, 3200);
    if (seq !== this.playSeq) return;
    this.isSwitching = false;

    if (ready) {
      if (savedTime > 0.5 && Number.isFinite(this.audio.duration) && savedTime < this.audio.duration - 1.5) {
        await this.waitForSeeked(savedTime, seq, 2000);
        if (seq !== this.playSeq) return;
      }
      if (autoResume) {
        this.intentionalPause = false;
        this.osInterruptedPause = false;
        try {
          await this.audio.play();
          if (seq !== this.playSeq) return;
          pStore.setIsPlaying(true);
          if (curTrack) this.updateMediaSessionMetadata(curTrack);
        } catch {
          if (seq === this.playSeq) {
            this.intentionalPause = true;
            pStore.setIsPlaying(false);
          }
        }
      }
    } else if (autoResume && curTrack && (curTrack.platformId || curTrack.songmid || curTrack.hash)) {
      // CDN link expired during long phone call -> seamlessly re-resolve fresh URL at saved timestamp
      void this.playTrack(curTrack, pStore.queue, false, {
        fromRemote: true,
        startAt: savedTime,
        isSameQueueSwitch: true,
      });
    }
  }

  public togglePlay() {
    const pStore = usePlayerStore.getState();
    const isActuallyPlaying =
      pStore.isPlaying &&
      (this.isDemoPlayback || pStore.isResolving || this.isSwitching || !this.audio.paused);
    if (isActuallyPlaying) {
      this.pause();
    } else {
      // If UI was stuck in a desynced "fake playing" state (store=true, audio.paused=true),
      // one single tap immediately resumes playback instead of requiring pause -> play!
      this.resume();
    }
  }

  public resume(fromRemote = false) {
    const pStore = usePlayerStore.getState();
    if (!fromRemote && listenTogether.isInRoom()) {
      const check = listenTogether.checkCanControlPlayback();
      if (!check.allowed) {
        pStore.showToast(check.reason || '当前无权控制播放');
        return;
      }
      this.lastLocalControlAt = Date.now();
      listenTogether.emitPlaybackControl('play', this.getPreciseCurrentTime());
    }
    const track = pStore.getCurrentTrack();
    this.intentionalPause = false;
    this.osInterruptedPause = false;
    this.pausedByTransientFocus = false;
    this.clearAutoResumeTimer();
    pStore.setIsPlaying(true);

    // If a phone call / Bluetooth SCO switch dirtied the WebView AudioTrack, rebuild HTMLAudioElement first!
    if (this.needsAudioRouteRebuild && this.audio.src && !this.isDemoPlayback) {
      void this.recreateAudioElement(true);
      this.updateMediaSessionMetadata(track);
      return;
    }

    // If audio element has no source, is in demo mode, or has a stale/broken stream error, re-resolve fresh URL
    if (!this.audio.src || this.isDemoPlayback || this.audio.error) {
      if (track.platformId || track.songmid || track.hash || track.localUri || track.streamUrl) {
        const savedAt =
          fromRemote && listenTogether.isInRoom()
            ? Math.max(0, listenTogether.getExpectedPositionSec())
            : pStore.currentTime > 2 && pStore.currentTime < (pStore.duration || 9999) - 3
            ? pStore.currentTime
            : 0;
        void this.playTrack(track, pStore.queue, false, {
          fromRemote: true,
          startAt: savedAt,
          isSameQueueSwitch: true,
        });
        return;
      }
      this.startDemoMode(track);
    } else {
      const seq = this.playSeq;
      void this.audio.play().catch((err) => {
        if (seq !== this.playSeq) return;
        if (err instanceof DOMException && err.name === 'NotAllowedError') {
          this.intentionalPause = true;
          pStore.setIsPlaying(false);
          pStore.showToast('请点击播放按钮恢复声音');
          return;
        }
        // Expired CDN link after long pause -> seamlessly re-resolve & resume at current position
        if (track && (track.platformId || track.songmid || track.hash)) {
          void this.reResolveCurrentTrack(true);
        } else {
          this.intentionalPause = true;
          pStore.setIsPlaying(false);
        }
      });
    }
    this.updateMediaSessionMetadata(track);
  }

  /**
   * Locally pauses (outside Listen Together) or mutes (inside Listen Together) the main player
   * so the user can audition a blacklisted source without disrupting rooms or queues.
   * Returns 'muted' if muted for an active room, 'paused' if paused locally, or 'none'.
   */
  public prepareForLocalAudition(): 'muted' | 'paused' | 'none' {
    const isPlaying = usePlayerStore.getState().isPlaying || !this.audio.paused;
    if (!isPlaying) return 'none';
    if (listenTogether.isInRoom()) {
      this.audio.muted = true;
      return 'muted';
    }
    this.pause(true);
    return 'paused';
  }

  public finishLocalAudition(mode: 'muted' | 'paused' | 'none') {
    if (mode === 'muted') {
      this.audio.muted = false;
    }
  }

  private clearAutoResumeTimer() {
    if (this.autoResumeTimer) {
      clearTimeout(this.autoResumeTimer);
      this.autoResumeTimer = null;
    }
  }

  public pause(fromRemote = false) {
    const pStore = usePlayerStore.getState();
    if (!fromRemote && listenTogether.isInRoom()) {
      const check = listenTogether.checkCanControlPlayback();
      if (!check.allowed) {
        pStore.showToast(check.reason || '当前无权暂停播放');
        return;
      }
      this.lastLocalControlAt = Date.now();
      listenTogether.emitPlaybackControl('pause', this.getPreciseCurrentTime());
    }
    this.intentionalPause = true;
    this.isSwitching = false;
    this.clearAutoResumeTimer();
    if (pStore.isResolving) {
      // Cancel any in-flight resolve/preload so it can NEVER auto-play after pause!
      this.playSeq += 1;
      pStore.setIsResolving(false);
    }
    pStore.setIsPlaying(false);
    this.clearBarrierTimers();
    this.activeBarrierId = null;
    this.barrierReadySent = false;
    this.lastListenWallAt = 0;
    this.audio.pause();
    pStore.persistSessionNow();
    useListenTogetherStore.getState().flushCoListenStats();
    this.stopAmbientSynth();
    if (this.demoTimer) {
      clearInterval(this.demoTimer);
      this.demoTimer = null;
    }
    const pausedTrack = pStore.getCurrentTrack();
    if (pausedTrack) {
      this.updateMediaSessionMetadata(pausedTrack);
    }
  }

  public seek(seconds: number, fromRemote = false) {
    const pStore = usePlayerStore.getState();
    if (!fromRemote && listenTogether.isInRoom()) {
      const check = listenTogether.checkCanControlPlayback();
      if (!check.allowed) {
        pStore.showToast(check.reason || '当前无权拖动进度条');
        return;
      }
    }
    const clamped = Math.max(0, Math.min(seconds, pStore.duration || 1));
    if (!this.isDemoPlayback && this.audio.src) {
      this.audio.currentTime = clamped;
    }
    pStore.setTime(clamped);
    const seekTrack = pStore.getCurrentTrack();
    if (seekTrack) {
      this.updateMediaSessionMetadata(seekTrack);
    }
    if (!fromRemote && listenTogether.isInRoom()) {
      this.lastLocalControlAt = Date.now();
      if (this.seekBroadcastTimer) clearTimeout(this.seekBroadcastTimer);
      this.seekBroadcastTimer = setTimeout(() => {
        this.lastLocalControlAt = Date.now();
        listenTogether.emitPlaybackControl('seek', clamped);
      }, 220);
    }
  }

  public seekPercent(pct: number) {
    const dur = usePlayerStore.getState().duration || 1;
    this.seek((pct / 100) * dur);
  }

  public next(autoNext = false) {
    const pStore = usePlayerStore.getState();
    if (!pStore.queue.length) return;
    const nextIdx =
      pStore.playMode === 2
        ? Math.floor(Math.random() * pStore.queue.length)
        : (pStore.currentIndex + 1) % pStore.queue.length;
    void this.playTrack(pStore.queue[nextIdx], pStore.queue, false, { autoNext, isSameQueueSwitch: true });
  }

  public prev() {
    const pStore = usePlayerStore.getState();
    if (!pStore.queue.length) return;
    const prevIdx = (pStore.currentIndex - 1 + pStore.queue.length) % pStore.queue.length;
    void this.playTrack(pStore.queue[prevIdx], pStore.queue, false, { isSameQueueSwitch: true });
  }

  public getPreciseCurrentTime(): number {
    if (!this.isDemoPlayback && this.audio.src && Number.isFinite(this.audio.currentTime)) {
      return this.audio.currentTime;
    }
    return usePlayerStore.getState().currentTime;
  }

  public getVolume(): number {
    return this.volume;
  }

  public setVolume(v: number): number {
    const clamped = Math.max(0, Math.min(1, Number.isFinite(v) ? v : 1));
    this.volume = clamped;
    this.audio.volume = clamped;
    this.audio.muted = clamped === 0;
    return clamped;
  }

  public syncSynthToggle(enabled: boolean) {
    if (!enabled) {
      this.stopAmbientSynth();
    } else if (this.isDemoPlayback && usePlayerStore.getState().isPlaying) {
      this.startAmbientSynth(usePlayerStore.getState().getCurrentTrack());
    }
  }
}

export const audioEngine = new AudioEngine();
