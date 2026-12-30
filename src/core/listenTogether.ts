import type { UnifiedTrack } from '../types/music';
import {
  useListenTogetherStore,
  type CoListenPartnerStat,
  type IncomingRoomInvite,
  type LobbyOnlineUser,
  type RoomChatMessage,
  type RoomMember,
  type RoomPermissions,
} from '../store/useListenTogetherStore';
import { copyTextToClipboard } from './appUpdater';
import { useLocalAuthStore } from '../store/useLocalAuthStore';
import { usePlayerStore } from '../store/usePlayerStore';
import { pickColorPalette } from './presets';

export interface RemoteRoomPlaybackEvent {
  reason: string;
  actorName?: string;
  track: UnifiedTrack | null;
  sharedStreamUrl?: string;
  barrierId?: string;
  queue: UnifiedTrack[];
  currentIndex: number;
  isPlaying: boolean;
  targetPositionSec: number;
}

export interface BarrierGoEvent {
  barrierId: string;
  delayMs: number;
  serverTs: number;
  positionSec: number;
  isPlaying: boolean;
}

type RemoteHandler = (evt: RemoteRoomPlaybackEvent) => void;
type BarrierGoHandler = (evt: BarrierGoEvent) => void;

function toSlimTrack(t: UnifiedTrack) {
  return {
    id: t.id,
    platform: t.platform,
    platformId: t.platformId,
    songmid: t.songmid,
    copyrightId: t.copyrightId,
    lrcUrl: t.lrcUrl,
    hash: t.hash,
    title: t.title,
    artist: t.artist,
    album: t.album,
    quality: t.quality,
    duration: t.duration || 210,
    coverUrl: t.coverUrl,
    colors: t.colors,
  };
}

function hydrateSlimTrack(raw: Record<string, unknown>): UnifiedTrack {
  const title = String(raw.title || '未知歌曲');
  const artist = String(raw.artist || '未知歌手');
  const colors = Array.isArray(raw.colors) && raw.colors.length === 3
    ? (raw.colors as [string, string, string])
    : pickColorPalette(title + artist);
  return {
    id: String(raw.id || `lt_${title}`),
    platform: (raw.platform as UnifiedTrack['platform']) || 'WY',
    platformId: raw.platformId ? String(raw.platformId) : undefined,
    songmid: raw.songmid ? String(raw.songmid) : undefined,
    copyrightId: raw.copyrightId ? String(raw.copyrightId) : undefined,
    lrcUrl: raw.lrcUrl ? String(raw.lrcUrl) : undefined,
    hash: raw.hash ? String(raw.hash) : undefined,
    title,
    artist,
    album: String(raw.album || '一起听'),
    quality: (raw.quality as UnifiedTrack['quality']) || '320k',
    duration: Number(raw.duration || 210),
    coverUrl: raw.coverUrl ? String(raw.coverUrl) : undefined,
    streamUrl: isPublicShareableUrl(raw.streamUrl) ? raw.streamUrl : undefined,
    colors,
  };
}

function normalizeWsUrl(workerUrl: string, roomCode: string): string {
  const cleaned = workerUrl.trim().replace(/\/+$/, '');
  const wsBase = cleaned
    .replace(/^https:\/\//i, 'wss://')
    .replace(/^http:\/\//i, 'ws://');
  const withProto = /^wss?:\/\//i.test(wsBase) ? wsBase : `wss://${wsBase}`;
  return `${withProto}/ws/${encodeURIComponent(roomCode.toUpperCase())}`;
}

function isPublicShareableUrl(url?: unknown): url is string {
  if (typeof url !== 'string') return false;
  if (!/^https?:\/\//i.test(url)) return false;
  // NEVER share Capacitor local file proxy URLs (https://localhost/_capacitor_file_/...) across devices!
  if (/^https?:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?\//i.test(url) || url.includes('_capacitor_file_')) {
    return false;
  }
  return true;
}

export function generateRoomCode(): string {
  return String(100000 + Math.floor(Math.random() * 900000));
}

class ListenTogetherClient {
  private ws: WebSocket | null = null;
  private pingTimer: ReturnType<typeof setInterval> | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private intendedRoomCode: string | null = null;
  private intendedWorkerUrl: string | null = null;
  private reconnectAttempt = 0;
  private remoteHandler: RemoteHandler | null = null;
  private barrierGoHandler: BarrierGoHandler | null = null;
  private lastAppliedSeq = 0;
  private lastRttMs = 60;

  // Global lightweight online lobby for 1-click partner invites
  private lobbyWs: WebSocket | null = null;
  private lobbyPingTimer: ReturnType<typeof setInterval> | null = null;
  private lobbyReconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private inviteCooldownMap = new Map<string, number>();

  constructor() {
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') {
          if (this.intendedRoomCode && (!this.ws || this.ws.readyState !== WebSocket.OPEN)) {
            this.connect(this.intendedRoomCode, this.intendedWorkerUrl || undefined, true);
          }
          if (!this.lobbyWs || this.lobbyWs.readyState !== WebSocket.OPEN) {
            this.connectLobby();
          }
        }
      });
    }
  }

  public registerRemoteHandler(handler: RemoteHandler) {
    this.remoteHandler = handler;
  }

  public registerBarrierGoHandler(handler: BarrierGoHandler) {
    this.barrierGoHandler = handler;
  }

  public getLastRttMs(): number {
    return this.lastRttMs;
  }

  public isMultiMemberRoom(): boolean {
    const s = useListenTogetherStore.getState();
    return s.connected && s.members.length >= 2;
  }

  public isInRoom(): boolean {
    return useListenTogetherStore.getState().connected;
  }

  public isHost(): boolean {
    const s = useListenTogetherStore.getState();
    return s.connected && s.isHost;
  }

  public checkCanSwitchTrack(): { allowed: boolean; reason?: string } {
    const s = useListenTogetherStore.getState();
    if (!s.connected) return { allowed: true };
    if (s.isHost) {
      return s.permissions.hostCanSwitchTrack
        ? { allowed: true }
        : { allowed: false, reason: '已开启房主切歌防误触锁 · 可在「一起听」中解锁' };
    }
    return s.permissions.memberCanSwitchTrack
      ? { allowed: true }
      : { allowed: false, reason: '房主暂未开放成员切歌权限' };
  }

  public checkCanSwitchPlaylist(): { allowed: boolean; reason?: string } {
    const s = useListenTogetherStore.getState();
    if (!s.connected) return { allowed: true };
    if (s.isHost) {
      return s.permissions.hostCanSwitchPlaylist
        ? { allowed: true }
        : { allowed: false, reason: '已开启房主切歌单防误触锁 · 可在「一起听」中解锁' };
    }
    return s.permissions.memberCanSwitchPlaylist
      ? { allowed: true }
      : { allowed: false, reason: '房主暂未开放成员切歌单权限' };
  }

  public checkCanControlPlayback(): { allowed: boolean; reason?: string } {
    const s = useListenTogetherStore.getState();
    if (!s.connected) return { allowed: true };
    if (s.isHost) return { allowed: true };
    return s.permissions.memberCanControlPlayback
      ? { allowed: true }
      : { allowed: false, reason: '房主暂未开放成员暂停与拖动进度条权限' };
  }

  public isSameSharedQueue(queue?: UnifiedTrack[]): boolean {
    const s = useListenTogetherStore.getState();
    if (!s.connected || !queue?.length || !s.sharedQueueIds.length) return false;
    if (queue.length !== s.sharedQueueIds.length) return false;
    return queue[0]?.id === s.sharedQueueIds[0] && queue[queue.length - 1]?.id === s.sharedQueueIds[s.sharedQueueIds.length - 1];
  }

  public getExpectedPositionSec(): number {
    const s = useListenTogetherStore.getState();
    if (!s.connected || !s.lastServerTs) return 0;
    if (!s.lastServerPlaying) return s.lastServerPositionSec;
    const estServerNow = Date.now() + s.clockOffsetMs;
    const elapsed = Math.max(0, (estServerNow - s.lastServerTs) / 1000);
    const dur = s.lastRoomTrack?.duration || 9999;
    return Math.min(dur, s.lastServerPositionSec + elapsed);
  }

  public connect(roomCode: string, customWorkerUrl?: string, isSilentReconnect = false) {
    const store = useListenTogetherStore.getState();
    const baseUrl = (customWorkerUrl ?? store.workerUrl).trim();
    if (!baseUrl) {
      usePlayerStore.getState().showToast('请先填写 Cloudflare Worker 同步服务器地址');
      return;
    }
    if (customWorkerUrl) store.setWorkerUrl(baseUrl);

    const code = roomCode.trim().toUpperCase();
    if (!/^[A-Z0-9_-]{4,16}$/.test(code)) {
      usePlayerStore.getState().showToast('房间码需为 4~16 位数字或字母');
      return;
    }

    if (isSilentReconnect) {
      // Preserve room chat & state during silent network handoff (Wi-Fi <-> 5G)
      this.cleanupTimers();
      const old = this.ws;
      this.ws = null;
      if (old) {
        try {
          old.close();
        } catch {
          // ignore
        }
      }
    } else {
      this.reconnectAttempt = 0;
      this.disconnect(true);
    }
    this.intendedRoomCode = code;
    this.intendedWorkerUrl = baseUrl;
    this.lastAppliedSeq = 0;
    store.setConnectionState({ connecting: true, roomCode: code });

    const wsUrl = normalizeWsUrl(baseUrl, code);
    let socket: WebSocket;
    try {
      socket = new WebSocket(wsUrl);
    } catch {
      store.resetRoom();
      usePlayerStore.getState().showToast('服务器地址格式有误，请检查 Worker URL');
      return;
    }

    this.ws = socket;

    socket.onopen = () => {
      if (this.ws !== socket) return;
      const localUser = useLocalAuthStore.getState().getCurrentAccount();
      const pState = usePlayerStore.getState();
      const curTrack = pState.getCurrentTrack();
      const windowStart = Math.max(0, pState.currentIndex - 10);
      const initialQueue = pState.queue.slice(windowStart, windowStart + 50).map(toSlimTrack);

      const slimInitialTrack =
        curTrack && !curTrack.id.startsWith('demo_')
          ? {
              ...toSlimTrack(curTrack),
              ...(isPublicShareableUrl(curTrack.streamUrl) ? { streamUrl: curTrack.streamUrl } : {}),
            }
          : undefined;

      this.send({
        type: 'hello',
        clientId: useListenTogetherStore.getState().clientId,
        name: localUser?.displayName || 'TAMusic 乐迷',
        uid: localUser?.uid,
        avatar: localUser?.avatarDataUrl && localUser.avatarDataUrl.length < 36000 ? localUser.avatarDataUrl : undefined,
        initialTrack: slimInitialTrack,
        initialQueue: curTrack && !curTrack.id.startsWith('demo_') ? initialQueue : undefined,
        initialPlaying: pState.isPlaying,
        initialPositionSec: pState.currentTime,
      });

      this.send({ type: 'ping', clientTs: Date.now() });
      if (this.pingTimer) clearInterval(this.pingTimer);
      this.pingTimer = setInterval(() => {
        if (this.ws?.readyState === WebSocket.OPEN) {
          this.send({ type: 'ping', clientTs: Date.now() });
        }
      }, 10000);

      this.reconnectAttempt = 0;
      useListenTogetherStore.getState().setConnectionState({
        connected: true,
        connecting: false,
        roomCode: code,
      });
      if (!isSilentReconnect) {
        usePlayerStore.getState().showToast(`已进入一起听房间 ${code}`);
      }
    };

    socket.onmessage = (event) => {
      if (this.ws !== socket) return;
      try {
        const msg = JSON.parse(String(event.data || '{}')) as Record<string, unknown>;
        this.handleIncoming(msg);
      } catch {
        // ignore
      }
    };

    socket.onerror = () => {
      if (this.ws !== socket) return;
      // Suppress transient first-attempt handshake hiccup (common on iOS VPN/proxy) and let fast retry recover first
      if (this.reconnectAttempt >= 1 && this.reconnectAttempt <= 2) {
        usePlayerStore
          .getState()
          .showToast('一起听连接受阻 · 若已开启 VPN/代理请切换节点或关闭后重试');
      }
    };

    socket.onclose = () => {
      if (this.ws !== socket) return;
      this.cleanupTimers();
      this.ws = null;
      if (this.intendedRoomCode) {
        useListenTogetherStore.getState().setConnectionState({ connected: false, connecting: true });
        // Fast 800ms first retry (recovers iOS VPN WebSocket drops silently), then exponential backoff 2s -> 4s -> 8s -> 15s
        const backoffMs =
          this.reconnectAttempt === 0
            ? 800
            : Math.min(15000, 2000 * Math.pow(2, Math.min(3, this.reconnectAttempt - 1)));
        this.reconnectAttempt += 1;
        this.reconnectTimer = setTimeout(() => {
          if (this.intendedRoomCode && (!this.ws || this.ws.readyState !== WebSocket.OPEN)) {
            this.connect(this.intendedRoomCode, this.intendedWorkerUrl || undefined, true);
          }
        }, backoffMs);
        return;
      }
      const wasConnected = useListenTogetherStore.getState().connected;
      useListenTogetherStore.getState().resetRoom();
      if (wasConnected) {
        usePlayerStore.getState().showToast('已断开一起听房间连接');
      }
    };
  }

  public disconnect(silent = false) {
    if (!silent) {
      this.intendedRoomCode = null;
      this.intendedWorkerUrl = null;
    }
    this.cleanupTimers();
    const old = this.ws;
    this.ws = null;
    if (old) {
      try {
        old.close();
      } catch {
        // ignore
      }
    }
    const wasConnected = useListenTogetherStore.getState().connected;
    useListenTogetherStore.getState().resetRoom();
    if (!silent && wasConnected) {
      usePlayerStore.getState().showToast('已退出一起听房间');
    }
  }

  private cleanupTimers() {
    if (this.pingTimer) {
      clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }

  private send(payload: unknown) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(payload));
    }
  }

  private handleIncoming(msg: Record<string, unknown>) {
    const type = String(msg.type || '');

    if (type === 'pong') {
      const clientTs = Number(msg.clientTs || 0);
      const serverTs = Number(msg.serverTs || 0);
      if (clientTs > 0 && serverTs > 0) {
        const rtt = Math.max(0, Date.now() - clientTs);
        this.lastRttMs = Math.min(600, rtt);
        const offset = serverTs - (clientTs + rtt / 2);
        useListenTogetherStore.getState().setConnectionState({ clockOffsetMs: offset });
      }
      return;
    }

    if (type === 'barrier_go') {
      const barrierId = String(msg.barrierId || '');
      if (!barrierId) return;
      const delayMs = Math.max(0, Math.min(1000, Number(msg.delayMs ?? 220)));
      const serverTs = Number(msg.serverTs || Date.now());
      const positionSec = Number(msg.positionSec || 0);
      const isPlaying = msg.isPlaying !== false;
      // Anchor server timeline right at the scheduled launch moment
      useListenTogetherStore.getState().setConnectionState({
        lastServerPlaying: isPlaying,
        lastServerPositionSec: positionSec,
        lastServerTs: serverTs + delayMs,
      });
      this.barrierGoHandler?.({ barrierId, delayMs, serverTs, positionSec, isPlaying });
      return;
    }

    if (type === 'denied') {
      usePlayerStore.getState().showToast(String(msg.message || '当前无权执行该操作'));
      return;
    }

    if (type === 'chat') {
      const chat: RoomChatMessage = {
        id: String(msg.id || Date.now()),
        sender: String(msg.sender || '乐迷'),
        isHost: Boolean(msg.isHost),
        text: String(msg.text || ''),
        ts: Number(msg.ts || Date.now()),
      };
      useListenTogetherStore.getState().appendChat(chat);
      return;
    }

    if (type === 'room_state' && msg.state && typeof msg.state === 'object') {
      const st = msg.state as {
        roomCode: string;
        hostClientId: string;
        seq: number;
        track: Record<string, unknown> | null;
        sharedQueue: Array<Record<string, unknown>>;
        currentIndex: number;
        queueOwnerName: string;
        isPlaying: boolean;
        positionSec: number;
        serverTs: number;
        permissions: RoomPermissions;
        members: RoomMember[];
      };

      const reason = String(msg.reason || '');
      const actorName = msg.actorName ? String(msg.actorName) : undefined;
      const store = useListenTogetherStore.getState();
      const isHost = st.hostClientId === store.clientId;
      const hydratedQueue = (st.sharedQueue || []).map(hydrateSlimTrack);
      const hydratedTrack = st.track ? hydrateSlimTrack(st.track) : null;

      store.setConnectionState({
        connected: true,
        connecting: false,
        roomCode: st.roomCode || store.roomCode,
        hostClientId: st.hostClientId,
        isHost,
        seq: st.seq,
        queueOwnerName: st.queueOwnerName || '',
        sharedQueueIds: hydratedQueue.map((t) => t.id),
        permissions: st.permissions || store.permissions,
        members: st.members || [],
        lastRoomTrack: hydratedTrack,
        lastServerPlaying: st.isPlaying,
        lastServerPositionSec: st.positionSec,
        lastServerTs: st.serverTs,
      });

      if (reason === 'queue_takeover' && actorName) {
        const displayActor = store.getPartnerDisplayName({ name: actorName });
        usePlayerStore.getState().showToast(`「${displayActor}」切换了房间歌单`);
      } else if (reason === 'permissions_updated') {
        usePlayerStore.getState().showToast('房主更新了房间控制权限');
      }

      const isPlaybackEvent =
        reason === 'member_joined' ||
        reason === 'queue_takeover' ||
        reason === 'track_switched' ||
        reason.startsWith('playback_');

      if (isPlaybackEvent && hydratedTrack && st.seq >= this.lastAppliedSeq) {
        this.lastAppliedSeq = st.seq;
        const estServerNow = Date.now() + useListenTogetherStore.getState().clockOffsetMs;
        const targetPos = st.isPlaying
          ? Math.min(hydratedTrack.duration || 9999, st.positionSec + Math.max(0, (estServerNow - st.serverTs) / 1000))
          : st.positionSec;

        this.remoteHandler?.({
          reason,
          actorName,
          track: hydratedTrack,
          sharedStreamUrl: isPublicShareableUrl(msg.sharedStreamUrl)
            ? msg.sharedStreamUrl
            : isPublicShareableUrl((st as Record<string, unknown>).sharedStreamUrl)
            ? String((st as Record<string, unknown>).sharedStreamUrl)
            : isPublicShareableUrl(hydratedTrack.streamUrl)
            ? hydratedTrack.streamUrl
            : undefined,
          barrierId: typeof msg.barrierId === 'string'
            ? msg.barrierId
            : typeof (st as Record<string, unknown>).barrierId === 'string'
            ? String((st as Record<string, unknown>).barrierId)
            : undefined,
          queue: hydratedQueue.length ? hydratedQueue : [hydratedTrack],
          currentIndex: st.currentIndex || 0,
          isPlaying: st.isPlaying,
          targetPositionSec: targetPos,
        });
      }
    }
  }

  public emitTakeoverQueue(
    track: UnifiedTrack,
    queue: UnifiedTrack[],
    sharedStreamUrl?: string,
    barrierId?: string
  ) {
    if (!this.isInRoom()) return;
    const idx = Math.max(0, queue.findIndex((t) => t.id === track.id));
    const start = Math.max(0, idx - 15);
    const slice = queue.slice(start, start + 50);
    if (!slice.some((t) => t.id === track.id)) slice.unshift(track);
    const safeSharedUrl = isPublicShareableUrl(sharedStreamUrl) ? sharedStreamUrl : undefined;
    useListenTogetherStore.getState().setConnectionState({ lastServerPlaying: true });
    this.send({
      type: 'takeover_queue',
      track: toSlimTrack(track),
      queue: slice.map(toSlimTrack),
      sharedStreamUrl: safeSharedUrl,
      barrierId,
    });
  }

  public emitSwitchTrack(
    track: UnifiedTrack,
    index: number,
    autoNext = false,
    sharedStreamUrl?: string,
    barrierId?: string
  ) {
    if (!this.isInRoom()) return;
    const safeSharedUrl = isPublicShareableUrl(sharedStreamUrl) ? sharedStreamUrl : undefined;
    useListenTogetherStore.getState().setConnectionState({ lastServerPlaying: true });
    this.send({
      type: 'switch_track',
      track: toSlimTrack(track),
      index,
      autoNext,
      sharedStreamUrl: safeSharedUrl,
      barrierId,
    });
  }

  public emitTrackReady(barrierId: string) {
    if (!this.isInRoom() || !barrierId) return;
    this.send({
      type: 'track_ready',
      barrierId,
    });
  }

  public emitPlaybackControl(action: 'play' | 'pause' | 'seek', positionSec: number) {
    if (!this.isInRoom()) return;
    if (action === 'play') {
      useListenTogetherStore.getState().setConnectionState({ lastServerPlaying: true });
    } else if (action === 'pause') {
      useListenTogetherStore.getState().setConnectionState({ lastServerPlaying: false });
    }
    this.send({
      type: 'playback_control',
      action,
      positionSec,
    });
  }

  public emitUpdatePermissions(patch: Partial<RoomPermissions>) {
    if (!this.isInRoom()) return;
    this.send({
      type: 'update_permissions',
      permissions: patch,
    });
  }

  public emitChat(text: string) {
    if (!this.isInRoom() || !text.trim()) return;
    this.send({ type: 'chat', text: text.trim() });
  }

  /* ============================================================================
     Global Lightweight Lobby (/ws/lobby) — Online Presence & 1-Click Invite
     ============================================================================ */
  private getSelfIdentity() {
    const lt = useListenTogetherStore.getState();
    const user = useLocalAuthStore.getState().getCurrentAccount();
    const name = (user?.displayName || user?.username || '乐迷').trim();
    const uid = user?.uid || user?.username || '';
    const rawAvatar = user?.avatarDataUrl || '';
    const avatar = rawAvatar.length <= 16000 ? rawAvatar : '';
    return { clientId: lt.clientId, uid, name, avatar };
  }

  private sendLobby(payload: Record<string, unknown>): boolean {
    if (this.lobbyWs && this.lobbyWs.readyState === WebSocket.OPEN) {
      try {
        this.lobbyWs.send(JSON.stringify(payload));
        return true;
      } catch {
        return false;
      }
    }
    return false;
  }

  public connectLobby() {
    const store = useListenTogetherStore.getState();
    const baseUrl = store.workerUrl;
    if (!baseUrl) return;
    if (this.lobbyWs && (this.lobbyWs.readyState === WebSocket.OPEN || this.lobbyWs.readyState === WebSocket.CONNECTING)) {
      return;
    }
    if (this.lobbyReconnectTimer) {
      clearTimeout(this.lobbyReconnectTimer);
      this.lobbyReconnectTimer = null;
    }

    const wsUrl = normalizeWsUrl(baseUrl, 'lobby').replace(/\/ws\/LOBBY$/i, '/ws/lobby');
    try {
      const ws = new WebSocket(wsUrl);
      this.lobbyWs = ws;

      ws.onopen = () => {
        if (this.lobbyWs !== ws) return;
        useListenTogetherStore.getState().setLobbyState({ lobbyConnected: true });
        this.syncLobbyIdentity();
        if (this.lobbyPingTimer) clearInterval(this.lobbyPingTimer);
        this.lobbyPingTimer = setInterval(() => {
          this.sendLobby({ type: 'ping', ts: Date.now() });
        }, 25000);
      };

      ws.onmessage = (ev) => {
        if (this.lobbyWs !== ws) return;
        try {
          const msg = JSON.parse(String(ev.data)) as Record<string, unknown>;
          this.handleLobbyMessage(msg);
        } catch {
          // ignore malformed frames
        }
      };

      ws.onerror = () => {
        // handled by onclose
      };

      ws.onclose = () => {
        if (this.lobbyWs !== ws) return;
        this.lobbyWs = null;
        if (this.lobbyPingTimer) {
          clearInterval(this.lobbyPingTimer);
          this.lobbyPingTimer = null;
        }
        useListenTogetherStore.getState().setLobbyState({ lobbyConnected: false, onlineUsers: [] });
        this.lobbyReconnectTimer = setTimeout(() => {
          this.connectLobby();
        }, 5000);
      };
    } catch {
      // silent fail when offline
    }
  }

  public syncLobbyIdentity() {
    const id = this.getSelfIdentity();
    this.sendLobby({
      type: 'register',
      clientId: id.clientId,
      uid: id.uid,
      name: id.name,
      avatar: id.avatar,
    });
  }

  private handleLobbyMessage(msg: Record<string, unknown>) {
    const type = String(msg.type || '');
    const store = useListenTogetherStore.getState();

    if (type === 'online_users' && Array.isArray(msg.users)) {
      const users = (msg.users as LobbyOnlineUser[]).filter(
        (u) => u && u.clientId && u.clientId !== store.clientId
      );
      store.setLobbyState({ onlineUsers: users });
      return;
    }

    if (type === 'invite') {
      const roomCode = String(msg.roomCode || '').trim().toUpperCase();
      const fromClientId = String(msg.fromClientId || '');
      if (!roomCode || fromClientId === store.clientId) return;
      // Ignore if already in that exact room
      if (store.connected && store.roomCode === roomCode) return;
      const invite: IncomingRoomInvite = {
        inviteId: String(msg.inviteId || `inv_${Date.now()}`),
        fromClientId,
        fromName: String(msg.fromName || '好友'),
        fromAvatar: msg.fromAvatar ? String(msg.fromAvatar) : undefined,
        roomCode,
        trackTitle: msg.trackTitle ? String(msg.trackTitle) : undefined,
        trackArtist: msg.trackArtist ? String(msg.trackArtist) : undefined,
        ts: Number(msg.ts || Date.now()),
      };
      store.setIncomingInvite(invite);
      return;
    }

    if (type === 'invite_ack') {
      const delivered = Boolean(msg.delivered);
      const rawTargetName = String(msg.targetName || '好友');
      const targetName = store.getPartnerDisplayName({ name: rawTargetName });
      const roomCode = String(msg.roomCode || store.roomCode || '');
      if (delivered) {
        usePlayerStore.getState().showToast(`已向「${targetName}」发送一起听邀请，等待对方接受...`);
      } else {
        if (roomCode) void copyTextToClipboard(roomCode);
        usePlayerStore
          .getState()
          .showToast(`「${targetName}」当前未打开 App，已自动建房并复制房间码 ${roomCode}`);
      }
      return;
    }

    if (type === 'invite_reply') {
      const accepted = Boolean(msg.accepted);
      const rawFromName = String(msg.fromName || '好友');
      const fromName = store.getPartnerDisplayName({ name: rawFromName });
      usePlayerStore
        .getState()
        .showToast(accepted ? `「${fromName}」已接受邀请，正在进入房间...` : `「${fromName}」暂时婉拒了一起听邀请`);
    }
  }

  public isPartnerOnline(partner: Pick<CoListenPartnerStat, 'partnerUid' | 'partnerName'>): boolean {
    const users = useListenTogetherStore.getState().onlineUsers;
    if (!users.length) return false;
    const normName = partner.partnerName.trim().toLowerCase();
    return users.some(
      (u) =>
        (partner.partnerUid && u.uid && u.uid === partner.partnerUid) ||
        (normName && u.name.trim().toLowerCase() === normName)
    );
  }

  public isPartnerInCurrentRoom(partner: Pick<CoListenPartnerStat, 'partnerUid' | 'partnerName'>): boolean {
    const lt = useListenTogetherStore.getState();
    if (!lt.connected || !lt.members.length) return false;
    const normName = partner.partnerName.trim().toLowerCase();
    return lt.members.some(
      (m) =>
        m.clientId !== lt.clientId &&
        ((partner.partnerUid && m.uid && m.uid === partner.partnerUid) ||
          (normName && m.name.trim().toLowerCase() === normName))
    );
  }

  public invitePartner(partner: Pick<CoListenPartnerStat, 'key' | 'partnerUid' | 'partnerName'>) {
    const displayPartnerName = useListenTogetherStore.getState().getPartnerDisplayName({
      key: partner.key,
      uid: partner.partnerUid,
      name: partner.partnerName,
    });
    if (this.isPartnerInCurrentRoom(partner)) {
      usePlayerStore.getState().showToast(`「${displayPartnerName}」已在当前房间内`);
      return;
    }
    const now = Date.now();
    const lastSent = this.inviteCooldownMap.get(partner.key) || 0;
    if (now - lastSent < 8000) {
      usePlayerStore.getState().showToast('刚刚已发送过邀请，请稍候...');
      return;
    }
    this.inviteCooldownMap.set(partner.key, now);

    const lt = useListenTogetherStore.getState();
    const roomCode = lt.connected && lt.roomCode ? lt.roomCode : generateRoomCode();
    if (!lt.connected || !lt.roomCode) {
      this.connect(roomCode);
    }

    const me = this.getSelfIdentity();
    const curTrack = usePlayerStore.getState().getCurrentTrack();
    const sent = this.sendLobby({
      type: 'invite',
      inviteId: `inv_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      targetUid: partner.partnerUid || '',
      targetName: partner.partnerName,
      fromClientId: me.clientId,
      fromName: me.name,
      fromAvatar: me.avatar,
      roomCode,
      trackTitle: curTrack?.title || '',
      trackArtist: curTrack?.artist || '',
      ts: now,
    });

    if (!sent) {
      this.connectLobby();
      void copyTextToClipboard(roomCode);
      usePlayerStore
        .getState()
        .showToast(`已自动创建房间 ${roomCode} 并复制口令（大厅重连中，可直接发给 ${displayPartnerName}）`);
    }
  }

  public replyToInvite(invite: IncomingRoomInvite, accepted: boolean) {
    useListenTogetherStore.getState().setIncomingInvite(null);
    const me = this.getSelfIdentity();
    this.sendLobby({
      type: 'invite_reply',
      inviteId: invite.inviteId,
      targetClientId: invite.fromClientId,
      accepted,
      fromName: me.name,
      roomCode: invite.roomCode,
    });
    if (accepted) {
      const lt = useListenTogetherStore.getState();
      if (lt.connected && lt.roomCode !== invite.roomCode) {
        this.disconnect();
      }
      this.connect(invite.roomCode);
      usePlayerStore.getState().showToast(`正在进入「${invite.fromName}」的房间 ${invite.roomCode}...`);
    }
  }
}

export const listenTogether = new ListenTogetherClient();
