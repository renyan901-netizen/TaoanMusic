import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import { Capacitor } from '@capacitor/core';
import { App as CapApp } from '@capacitor/app';
import { useShallow } from 'zustand/react/shallow';
import { usePlayerStore } from '../../store/usePlayerStore';
import { useSourceStore } from '../../store/useSourceStore';
import { useLibraryStore } from '../../store/useLibraryStore';
import { useThemeStore } from '../../store/useThemeStore';
import {
  DEFAULT_PROFILE_VISIBILITY,
  useLocalAuthStore,
  type ProfileLayoutMode,
  type ProfileVisibility,
} from '../../store/useLocalAuthStore';
import {
  useListenTogetherStore,
  type RoomPermissions,
} from '../../store/useListenTogetherStore';
import { generateRoomCode, listenTogether } from '../../core/listenTogether';
import {
  getCloudSyncUrl,
  loginWithCloudFallback,
  registerWithCloudCheck,
  setCustomCloudSyncUrl,
  syncCurrentAccountWithCloud,
} from '../../core/cloudSync';
import { audioEngine } from '../../core/audioEngine';
import { useRotatedScroll } from '../../core/useRotatedScroll';
import { importLxSourceFromInput } from '../../core/lxSandbox';
import { importLxSourcesFromFiles, type BatchImportProgress } from '../../core/zipSourceImporter';
import {
  checkWyQrStatus,
  createWyQrKey,
  loginWyWithCaptcha,
  sendWySmsCaptcha,
  verifyWyCookie,
} from '../../core/providers/wyProvider';
import { checkTxQrStatus, createTxQrCode, extractTxUin } from '../../core/providers/txProvider';
import { checkKgQrStatus, createKgQrKey } from '../../core/providers/kgProvider';
import { checkBdQrStatus, createBdQrKey } from '../../core/providers/bdProvider';
import { testAndSyncNavidrome } from '../../core/providers/navidromeProvider';
import { importLocalAudioFiles, scanAndroidLocalMusic } from '../../core/providers/localProvider';
import {
  loadCommentsForTrack,
  loadLyricsForTrack,
  syncBdAccountData,
  syncKgAccountData,
  syncTxAccountData,
  syncWyAccountData,
} from '../../core/providers';
import { syncWithWebDav } from '../../core/webdavSync';
import { downloadTrackOffline, listDownloadDirectoryFiles } from '../../core/downloadManager';
import { getDesktopBridge } from '../../desktop/desktopBridge';
import type { DownloadQuality } from '../../types/source';
import { AI_THEMES, DEFAULT_COMMENTS, formatRelativeTime, formatTime, WALLPAPER_PRESETS } from '../../core/presets';
import { ArtCover } from '../glass/ArtCover';
import { QueueSheetBody } from './QueueSheetBody';
import { LyricPosterSheetBody } from './LyricPosterSheetBody';

interface LiquidSheetProps {
  onTriggerStageWpUpload: () => void;
}

export const LiquidSheet: React.FC<LiquidSheetProps> = ({ onTriggerStageWpUpload }) => {
  const {
    activeSheet,
    closeSheet,
    openSheet,
    openPlatformLogin,
    openArtistDetail,
    openAddToPlaylist,
    openSettingsOverlay,
    isFullPlayerOpen,
    stageLandscape,
    setFullPlayerOpen,
    setLyricView,
    queue,
    currentIndex,
    activeLoginPlatformId,
    activeArtistId,
    activeTrackMenuTrack,
    pendingPlaylistTracks,
    insertNextInQueue,
    updateCurrentTrackMeta,
    showToast,
    sleepTimerEndAt,
    sleepTimerAfterTrack,
    setSleepTimerMinutes,
    setSleepTimerAfterTrack,
    clearSleepTimer,
  } = usePlayerStore(
    useShallow((s) => ({
      activeSheet: s.activeSheet,
      closeSheet: s.closeSheet,
      openSheet: s.openSheet,
      openPlatformLogin: s.openPlatformLogin,
      openArtistDetail: s.openArtistDetail,
      openAddToPlaylist: s.openAddToPlaylist,
      openSettingsOverlay: s.openSettingsOverlay,
      isFullPlayerOpen: s.isFullPlayerOpen,
      stageLandscape: s.stageLandscape,
      setFullPlayerOpen: s.setFullPlayerOpen,
      setLyricView: s.setLyricView,
      queue: s.queue,
      currentIndex: s.currentIndex,
      activeLoginPlatformId: s.activeLoginPlatformId,
      activeArtistId: s.activeArtistId,
      activeTrackMenuTrack: s.activeTrackMenuTrack,
      pendingPlaylistTracks: s.pendingPlaylistTracks,
      insertNextInQueue: s.insertNextInQueue,
      updateCurrentTrackMeta: s.updateCurrentTrackMeta,
      showToast: s.showToast,
      sleepTimerEndAt: s.sleepTimerEndAt,
      sleepTimerAfterTrack: s.sleepTimerAfterTrack,
      setSleepTimerMinutes: s.setSleepTimerMinutes,
      setSleepTimerAfterTrack: s.setSleepTimerAfterTrack,
      clearSleepTimer: s.clearSleepTimer,
    }))
  );

  const [customSleepMins, setCustomSleepMins] = useState('');
  const [sleepNowTick, setSleepNowTick] = useState(Date.now());
  const [creatingPlaylistInline, setCreatingPlaylistInline] = useState(false);
  const [inlineNewPlaylistName, setInlineNewPlaylistName] = useState('');
  useEffect(() => {
    if (activeSheet !== 'addToPlaylist') {
      setCreatingPlaylistInline(false);
      setInlineNewPlaylistName('');
    }
  }, [activeSheet]);
  useEffect(() => {
    if (!sleepTimerEndAt || (activeSheet !== 'sleepTimer' && activeSheet !== 'more')) return;
    setSleepNowTick(Date.now());
    const t = setInterval(() => setSleepNowTick(Date.now()), 1000);
    return () => clearInterval(t);
  }, [sleepTimerEndAt, activeSheet]);

  const {
    lxSources,
    accounts,
    activePlatform,
    setActivePlatform,
    activeSourceMode,
    activeOfficialId,
    activateLxSource,
    addLxSource,
    activateOfficialSource,
    loginPlatform,
    logoutPlatform,
    navidrome,
    setNavidromeConfig,
    webdav,
    setWebDavConfig,
    downloadQuality,
    setDownloadQuality,
    downloadDir,
    preferredQuality,
    setDownloadDir,
  } = useSourceStore();

  const {
    playlists,
    history,
    artists,
    downloads,
    clearDownloadManagerHistory,
    dismissDownloadManagerItem,
    localTracks,
    navidromeTracks,
    commentsByTrack,
    createPlaylist,
    addTracksToPlaylist,
    setLocalTracks,
    setNavidromeTracks,
    toggleFollowArtist,
    addComment,
    setTrackComments,
    setDailyArchiveDate,
    dailyArchives,
    setHomeTracks,
    findTrackById,
  } = useLibraryStore();

  const {
    aiThemeId,
    setAiThemeId,
    stageWpMode,
    stageWpPresetId,
    stageWpBlur,
    stageWpDim,
    setStageWpMode,
    setStageWpPresetId,
    setStageWpBlur,
    setStageWpDim,
    toggleVinylMode,
  } = useThemeStore();

  // Local form states
  const [srcName, setSrcName] = useState('');
  const [srcInput, setSrcInput] = useState('');
  const [importingSrc, setImportingSrc] = useState(false);
  const [importProgress, setImportProgress] = useState<BatchImportProgress | null>(null);

  const [cookieInput, setCookieInput] = useState('');
  const [loggingIn, setLoggingIn] = useState(false);
  const [qrImageUrl, setQrImageUrl] = useState('');
  const [qrRawUrl, setQrRawUrl] = useState('');
  const [qrStatusText, setQrStatusText] = useState('');
  const [phoneInput, setPhoneInput] = useState('');
  const [captchaInput, setCaptchaInput] = useState('');
  const [sendingSms, setSendingSms] = useState(false);
  const [showCookieGuide, setShowCookieGuide] = useState(false);
  const [reloginExpanded, setReloginExpanded] = useState(false);
  const [syncingAcc, setSyncingAcc] = useState(false);
  const qrTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const activeQrRef = useRef<{ platform: 'wy' | 'tx' | 'kg' | 'bd'; key: string } | null>(null);

  const [newPlName, setNewPlName] = useState('');
  const [commentText, setCommentText] = useState('');

  const [naviUrl, setNaviUrl] = useState(navidrome.serverUrl);
  const [naviUser, setNaviUser] = useState(navidrome.username);
  const [naviPass, setNaviPass] = useState(navidrome.password);
  const [naviTesting, setNaviTesting] = useState(false);

  const [davUrl, setDavUrl] = useState(webdav.url);
  const [davUser, setDavUser] = useState(webdav.username);
  const [davPass, setDavPass] = useState(webdav.password);
  const [davPath, setDavPath] = useState(webdav.remotePath || '/TAMusic/sync.json');
  const [davSyncing, setDavSyncing] = useState(false);

  const [editingDlDir, setEditingDlDir] = useState(false);
  const [dlDirInput, setDlDirInput] = useState(downloadDir || 'TAMusic');
  const [dirFilesOpen, setDirFilesOpen] = useState(false);
  const [dirFilesLoading, setDirFilesLoading] = useState(false);
  const [dirFiles, setDirFiles] = useState<Array<{ name: string; sizeText: string; uri?: string }>>([]);
  const [dlQualityOpen, setDlQualityOpen] = useState(false);
  const [confirmClearDlHistory, setConfirmClearDlHistory] = useState(false);
  const [floatingVisible, setFloatingVisible] = useState(false);
  const [floatingClosing, setFloatingClosing] = useState(false);
  const floatingCloseTimerRef = useRef<number | null>(null);
  const lastTapPosRef = useRef<{ x: number; y: number } | null>(null);
  const [trackMenuAnchor, setTrackMenuAnchor] = useState<{ x: number; y: number } | null>(null);
  const trackPopupRef = useRef<HTMLDivElement | null>(null);
  const morePopupRef = useRef<HTMLDivElement | null>(null);
  const addPlaylistPopupRef = useRef<HTMLDivElement | null>(null);
  const rotatedSheetBodyRef = useRef<HTMLDivElement | null>(null);
  const isLandscapeRotatedSheet =
    Boolean(isFullPlayerOpen && stageLandscape && activeSheet) &&
    typeof window !== 'undefined' &&
    window.innerHeight > window.innerWidth;
  const rotatedSheetScrollHandlers = useRotatedScroll(isLandscapeRotatedSheet, rotatedSheetBodyRef);
  const [trackPopupPos, setTrackPopupPos] = useState<{ left: number; top: number; flipUp: boolean }>({
    left: 16,
    top: 120,
    flipUp: false,
  });

  const dismissFloatingPopup = () => {
    if (floatingClosing) return;
    setFloatingClosing(true);
    setFloatingVisible(false);
    if (floatingCloseTimerRef.current) window.clearTimeout(floatingCloseTimerRef.current);
    floatingCloseTimerRef.current = window.setTimeout(() => {
      floatingCloseTimerRef.current = null;
      setFloatingClosing(false);
      closeSheet();
    }, 175);
  };

  useEffect(() => {
    const isFloating =
      activeSheet === 'more' ||
      activeSheet === 'addToPlaylist' ||
      (activeSheet === 'trackMenu' && Boolean(activeTrackMenuTrack));
    if (floatingCloseTimerRef.current) {
      window.clearTimeout(floatingCloseTimerRef.current);
      floatingCloseTimerRef.current = null;
    }
    setFloatingClosing(false);
    if (!isFloating) {
      setFloatingVisible(false);
      return;
    }
    setFloatingVisible(false);
    const raf = requestAnimationFrame(() => setFloatingVisible(true));
    return () => cancelAnimationFrame(raf);
  }, [activeSheet, activeTrackMenuTrack]);

  // Non-blocking outside-dismiss for floating popups (trackMenu, player more, addToPlaylist):
  // - Swiping/scrolling outside passes 100% natively to the underlying scroll container AND smoothly animates popup closed
  // - Pure tap outside smoothly closes the popup without accidentally triggering underlying song clicks
  // - Guards against Android/iOS soft-keyboard resize scroll falsely dismissing while typing a new playlist name
  useEffect(() => {
    const isFloating =
      !isLandscapeRotatedSheet &&
      (activeSheet === 'more' ||
        activeSheet === 'addToPlaylist' ||
        (activeSheet === 'trackMenu' && Boolean(activeTrackMenuTrack)));
    if (!isFloating) return;
    let startX = 0;
    let startY = 0;
    let startedOutside = false;
    let moved = false;

    const isInsidePopup = (target: EventTarget | null) => {
      if (!(target instanceof Node)) return false;
      return Boolean(
        (trackPopupRef.current && trackPopupRef.current.contains(target)) ||
          (morePopupRef.current && morePopupRef.current.contains(target)) ||
          (addPlaylistPopupRef.current && addPlaylistPopupRef.current.contains(target))
      );
    };

    const isTypingInsidePopup = () => {
      const ae = document.activeElement;
      return Boolean(
        ae &&
          (ae.tagName === 'INPUT' || ae.tagName === 'TEXTAREA') &&
          addPlaylistPopupRef.current &&
          addPlaylistPopupRef.current.contains(ae)
      );
    };

    const onTouchStart = (e: TouchEvent) => {
      if (isInsidePopup(e.target)) {
        startedOutside = false;
        return;
      }
      startedOutside = true;
      moved = false;
      const t = e.touches[0];
      if (t) {
        startX = t.clientX;
        startY = t.clientY;
      }
    };

    const onTouchMove = (e: TouchEvent) => {
      if (!startedOutside) return;
      const t = e.touches[0];
      if (!t || Math.hypot(t.clientX - startX, t.clientY - startY) > 4) {
        moved = true;
        dismissFloatingPopup();
      }
    };

    const onScroll = (e: Event) => {
      if (isInsidePopup(e.target) || isTypingInsidePopup()) return;
      moved = true;
      dismissFloatingPopup();
    };

    const onWheel = (e: WheelEvent) => {
      if (isInsidePopup(e.target)) return;
      moved = true;
      dismissFloatingPopup();
    };

    const onClickCapture = (e: MouseEvent) => {
      if (isInsidePopup(e.target)) return;
      if (!moved) {
        e.preventDefault();
        e.stopPropagation();
      }
      dismissFloatingPopup();
    };

    window.addEventListener('touchstart', onTouchStart, { capture: true, passive: true });
    window.addEventListener('touchmove', onTouchMove, { capture: true, passive: true });
    window.addEventListener('scroll', onScroll, { capture: true, passive: true });
    window.addEventListener('wheel', onWheel, { capture: true, passive: true });
    window.addEventListener('click', onClickCapture, { capture: true });
    return () => {
      window.removeEventListener('touchstart', onTouchStart, { capture: true });
      window.removeEventListener('touchmove', onTouchMove, { capture: true });
      window.removeEventListener('scroll', onScroll, { capture: true });
      window.removeEventListener('wheel', onWheel, { capture: true });
      window.removeEventListener('click', onClickCapture, { capture: true });
    };
  }, [activeSheet, activeTrackMenuTrack, floatingClosing, isLandscapeRotatedSheet]);

  // Capture last tap/click coordinates globally (passive, zero overhead) so every openTrackMenu()
  // across the entire app automatically anchors the popup right beside the tapped song button!
  useEffect(() => {
    const onPointerDown = (e: PointerEvent) => {
      if (e.clientX > 0 || e.clientY > 0) {
        lastTapPosRef.current = { x: e.clientX, y: e.clientY };
      }
    };
    window.addEventListener('pointerdown', onPointerDown, { capture: true, passive: true });
    return () => {
      window.removeEventListener('pointerdown', onPointerDown, { capture: true });
    };
  }, []);

  useEffect(() => {
    setDlQualityOpen(false);
    setConfirmClearDlHistory(false);
    if (activeSheet === 'trackMenu' && activeTrackMenuTrack) {
      setTrackMenuAnchor(lastTapPosRef.current);
    }
  }, [activeSheet, activeTrackMenuTrack]);

  // Smart anchored positioning: hugs the tapped ⋮ button, flips upward near bottom edge,
  // and clamps strictly inside the safe viewport so the popup is NEVER cut off.
  useLayoutEffect(() => {
    if (activeSheet !== 'trackMenu' || !activeTrackMenuTrack) return;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const el = trackPopupRef.current;
    const pw = el?.offsetWidth || 256;
    const ph = el?.offsetHeight || (dlQualityOpen ? 316 : 268);
    const safeTop = 58;
    const safeBottom = 28;
    const marginX = 14;

    if (!trackMenuAnchor) {
      setTrackPopupPos({
        left: Math.max(marginX, Math.round((vw - pw) / 2)),
        top: Math.max(safeTop, Math.round((vh - ph) / 2)),
        flipUp: false,
      });
      return;
    }

    const left = Math.max(marginX, Math.min(vw - pw - marginX, Math.round(trackMenuAnchor.x - pw + 18)));
    const spaceBelow = vh - trackMenuAnchor.y - safeBottom;
    const spaceAbove = trackMenuAnchor.y - safeTop;
    const flipUp = spaceBelow < ph + 10 && spaceAbove > spaceBelow;
    const rawTop = flipUp ? trackMenuAnchor.y - ph - 10 : trackMenuAnchor.y + 10;
    const top = Math.max(safeTop, Math.min(vh - ph - safeBottom, Math.round(rawTop)));
    setTrackPopupPos({ left, top, flipUp });
  }, [activeSheet, activeTrackMenuTrack, trackMenuAnchor, dlQualityOpen]);

  const {
    accounts: localAccounts,
    currentUsername: localUsername,
    register: registerLocal,
    login: loginLocal,
    logout: logoutLocal,
    updateCurrentProfile,
  } = useLocalAuthStore();
  const currentLocalUser = localUsername
    ? localAccounts.find((a) => a.username === localUsername) || null
    : null;

  // Local auth & profile edit form states
  const [authTab, setAuthTab] = useState<'login' | 'register'>('login');
  const [authUser, setAuthUser] = useState('');
  const [authPass, setAuthPass] = useState('');
  const [authPassConfirm, setAuthPassConfirm] = useState('');
  const [authNick, setAuthNick] = useState('');

  const [editName, setEditName] = useState('');
  const [editBio, setEditBio] = useState('');
  const [editAvatar, setEditAvatar] = useState<string | undefined>(undefined);
  const [editCardBg, setEditCardBg] = useState<string | undefined>(undefined);
  const [editLayout, setEditLayout] = useState<ProfileLayoutMode>('compact');
  const [editVis, setEditVis] = useState<ProfileVisibility>(DEFAULT_PROFILE_VISIBILITY);
  const avatarInputRef = useRef<HTMLInputElement | null>(null);
  const cardBgInputRef = useRef<HTMLInputElement | null>(null);

  const lt = useListenTogetherStore();
  const [ltJoinCode, setLtJoinCode] = useState('');
  const [ltChatText, setLtChatText] = useState('');
  const [ltRoomTab, setLtRoomTab] = useState<'chat' | 'members' | 'perms'>('chat');
  const [customSyncUrlInput, setCustomSyncUrlInput] = useState(() => getCloudSyncUrl());
  const [customSyncUrlSaved, setCustomSyncUrlSaved] = useState(() => getCloudSyncUrl());
  const [ltServerDraft, setLtServerDraft] = useState<string | null>(null);

  const localFileInputRef = useRef<HTMLInputElement | null>(null);
  const jsFileInputRef = useRef<HTMLInputElement | null>(null);

  const currentTrack = queue[currentIndex] || queue[0];

  const stopQrPolling = () => {
    if (qrTimerRef.current) {
      clearInterval(qrTimerRef.current);
      qrTimerRef.current = null;
    }
  };

  const checkCurrentQrOnce = async () => {
    const sess = activeQrRef.current;
    if (!sess) return;

    if (sess.platform === 'wy') {
      const status = await checkWyQrStatus(sess.key);
      if (status.code === 800) {
        stopQrPolling();
        activeQrRef.current = null;
        setQrStatusText('二维码已过期，请重新点击生成');
      } else if (status.code === 801) {
        setQrStatusText('等待网易云 App 扫码...');
      } else if (status.code === 802) {
        setQrStatusText('已扫码，请在网易云 App 点击确认登录');
      } else if (status.code === 803) {
        stopQrPolling();
        activeQrRef.current = null;
        const ck = status.cookie || '';
        setQrStatusText('扫码确认成功，正在校验并同步账号...');
        const info = ck ? await verifyWyCookie(ck) : { ok: false, nickname: '', uid: '', vip: '官方账号' };
        loginPlatform('wy', {
          nickname: info.nickname || '网易云用户',
          vip: info.vip || '官方账号',
          uid: info.uid,
          cookie: ck,
        });
        void syncWyAccountData();
        closeSheet();
        showToast(`网易云扫码登录成功：${info.nickname || '已同步'}`);
      }
    } else if (sess.platform === 'tx') {
      const st = await checkTxQrStatus(sess.key);
      setQrStatusText(st.message);
      if (st.status === 'expired') {
        stopQrPolling();
        activeQrRef.current = null;
      } else if (st.status === 'success') {
        stopQrPolling();
        activeQrRef.current = null;
        const txCookie = st.cookie || '';
        const txUid = st.uid || extractTxUin(txCookie);
        loginPlatform('tx', {
          nickname: st.nickname || 'QQ音乐用户',
          vip: 'QQ 扫码登录',
          uid: txUid || undefined,
          cookie: txCookie,
        });
        void syncTxAccountData().then((cnt) => {
          if (cnt > 0) showToast(`QQ 音乐已同步 ${cnt} 个歌单`);
        });
        closeSheet();
        showToast(`QQ 音乐扫码登录成功：${st.nickname || '已同步'}，正在拉取歌单`);
      }
    } else if (sess.platform === 'kg') {
      const st = await checkKgQrStatus(sess.key);
      setQrStatusText(st.message);
      if (st.status === 'expired') {
        stopQrPolling();
        activeQrRef.current = null;
      } else if (st.status === 'success') {
        stopQrPolling();
        activeQrRef.current = null;
        loginPlatform('kg', {
          nickname: st.nickname || '酷狗用户',
          vip: '酷狗扫码登录',
          uid: st.uid,
          cookie: st.cookie || '',
        });
        void syncKgAccountData().then((cnt) => {
          if (cnt > 0) showToast(`酷狗音乐已同步 ${cnt} 个歌单`);
        });
        closeSheet();
        showToast(`酷狗扫码登录成功：${st.nickname || '已同步'}，正在拉取歌单`);
      }
    } else if (sess.platform === 'bd') {
      const st = await checkBdQrStatus(sess.key);
      setQrStatusText(st.message);
      if (st.status === 'expired') {
        stopQrPolling();
        activeQrRef.current = null;
      } else if (st.status === 'confirmed') {
        stopQrPolling();
        activeQrRef.current = null;
        loginPlatform('bd', {
          nickname: st.nickname || '波点用户',
          vip: '波点扫码登录',
          uid: st.uid,
          cookie: st.cookie || '',
        });
        void syncBdAccountData().then((cnt) => {
          if (cnt > 0) showToast(`波点音乐已同步 ${cnt} 个歌单`);
        });
        closeSheet();
        showToast(`波点音乐扫码登录成功：${st.nickname || '已同步'}，正在拉取歌单`);
      }
    }
  };

  // Separate effect for QR lifecycle + Android foreground resume check
  useEffect(() => {
    if (activeSheet !== 'platformLogin') {
      stopQrPolling();
      activeQrRef.current = null;
      setQrImageUrl('');
      setQrRawUrl('');
      setQrStatusText('');
      setShowCookieGuide(false);
      return;
    }

    const onResume = () => {
      if (activeQrRef.current) {
        void checkCurrentQrOnce();
        if (!qrTimerRef.current) {
          qrTimerRef.current = setInterval(() => void checkCurrentQrOnce(), 2000);
        }
      }
    };

    const onVisibility = () => {
      if (document.visibilityState === 'visible') onResume();
    };
    document.addEventListener('visibilitychange', onVisibility);

    let appStateHandle: { remove: () => Promise<void> } | null = null;
    if (Capacitor.isNativePlatform()) {
      void CapApp.addListener('appStateChange', ({ isActive }) => {
        if (isActive) onResume();
      }).then((h) => {
        appStateHandle = h;
      });
    }

    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      void appStateHandle?.remove();
    };
  }, [activeSheet]);

  useEffect(() => {
    if (activeSheet === 'navidrome') {
      setNaviUrl(navidrome.serverUrl);
      setNaviUser(navidrome.username);
      setNaviPass(navidrome.password);
    } else if (activeSheet === 'webdavConfig') {
      setDavUrl(webdav.url);
      setDavUser(webdav.username);
      setDavPass(webdav.password);
      setDavPath(webdav.remotePath || '/TAMusic/sync.json');
    } else if (activeSheet === 'editProfile' && currentLocalUser) {
      setEditName(currentLocalUser.displayName);
      setEditBio(currentLocalUser.bio || '');
      setEditAvatar(currentLocalUser.avatarDataUrl);
      setEditCardBg(currentLocalUser.cardBgDataUrl);
      setEditLayout(currentLocalUser.layout || 'compact');
      setEditVis(currentLocalUser.visibility || DEFAULT_PROFILE_VISIBILITY);
    } else if (activeSheet === 'comments' && currentTrack) {
      void loadCommentsForTrack(currentTrack).then((list) => {
        if (list.length) setTrackComments(currentTrack.id, list);
      });
    }
  }, [activeSheet, currentTrack?.id, navidrome, webdav, setTrackComments]);

  const handleImportSource = async () => {
    if (!srcInput.trim()) {
      showToast('请输入音源脚本 URL 或粘贴 JS 代码');
      return;
    }
    setImportingSrc(true);
    try {
      const script = await importLxSourceFromInput({ name: srcName, urlOrCode: srcInput });
      addLxSource(script);
      setSrcName('');
      setSrcInput('');
      closeSheet();
      showToast(script.inited ? `已成功导入并激活：${script.name}` : `已导入 ${script.name}（等待解析测试）`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : '导入音源脚本失败');
    } finally {
      setImportingSrc(false);
    }
  };

  const handleLocalJsFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files?.length) return;
    const isSinglePlainJs =
      files.length === 1 && files[0].name.toLowerCase().endsWith('.js');
    if (!isSinglePlainJs) {
      setImportingSrc(true);
      setImportProgress({ stage: 'reading', done: 0, total: files.length, label: '正在读取压缩包...' });
      try {
        const res = await importLxSourcesFromFiles(files, (p) => setImportProgress(p));
        e.target.value = '';
        if (res.totalJs === 0) {
          showToast('压缩包内未找到有效的 .js 音源脚本');
          return;
        }
        closeSheet();
        const parts: string[] = [];
        if (res.imported > 0) parts.push(`新增 ${res.imported} 个`);
        if (res.updated > 0) parts.push(`更新 ${res.updated} 个`);
        if (res.failed > 0) parts.push(`跳过 ${res.failed} 个无效`);
        showToast(`音源包导入完成：${parts.join('，')} · 可点击一键测速排序`);
      } catch (err) {
        showToast(err instanceof Error ? err.message : '解压导入音源包失败');
      } finally {
        setImportingSrc(false);
        setImportProgress(null);
      }
      return;
    }
    const file = files[0];
    const text = await file.text();
    setSrcInput(text);
    if (!srcName) setSrcName(file.name.replace(/\.js$/i, ''));
    e.target.value = '';
    showToast(`已读取脚本文件：${file.name}`);
  };

  const handleCookieLogin = async () => {
    const acc = accounts.find((a) => a.id === activeLoginPlatformId);
    if (!acc) return;
    const rawCookie = cookieInput.trim();
    if (!rawCookie) {
      showToast('请粘贴有效 Cookie');
      return;
    }
    setLoggingIn(true);
    try {
      if (acc.id === 'wy') {
        const info = await verifyWyCookie(rawCookie);
        if (!info.ok) {
          showToast('网易云 Cookie 无效或已过期，请确认包含 MUSIC_U');
          return;
        }
        loginPlatform('wy', { nickname: info.nickname, vip: info.vip, uid: info.uid, cookie: rawCookie });
        void syncWyAccountData();
      } else if (acc.id === 'tx') {
        const txUid = extractTxUin(rawCookie);
        const normalizedCookie = /^\d{5,13}$/.test(rawCookie) ? `uin=o${rawCookie}` : rawCookie;
        loginPlatform('tx', {
          nickname: txUid ? `QQ_${txUid.slice(-4)}` : 'QQ音乐用户',
          vip: /^\d{5,13}$/.test(rawCookie) ? 'QQ号同步' : 'Cookie 已导入',
          uid: txUid || undefined,
          cookie: normalizedCookie,
        });
        void syncTxAccountData().then((cnt) => {
          if (cnt > 0) showToast(`已同步 QQ 音乐 ${cnt} 个歌单`);
        });
      } else {
        loginPlatform(acc.id, {
          nickname: '酷狗用户',
          vip: 'Cookie 已导入',
          cookie: rawCookie,
        });
      }
      setCookieInput('');
      closeSheet();
      showToast(`已登录「${acc.name}」，正在同步专属日推与歌单`);
    } finally {
      setLoggingIn(false);
    }
  };

  const handleStartQrLogin = async (platform: 'wy' | 'tx' | 'kg' | 'bd') => {
    stopQrPolling();
    activeQrRef.current = null;
    setQrImageUrl('');
    setQrRawUrl('');

    if (platform === 'wy') {
      setQrStatusText('正在向网易云申请登录二维码...');
      const res = await createWyQrKey();
      if (!res) {
        setQrStatusText('二维码生成失败，请检查网络或使用手机号验证码 / Cookie 登录');
        return;
      }
      const dataUrl = await QRCode.toDataURL(res.qrUrl, {
        width: 220,
        margin: 3,
        color: { dark: '#000000', light: '#ffffff' },
      });
      activeQrRef.current = { platform: 'wy', key: res.unikey };
      setQrImageUrl(dataUrl);
      setQrRawUrl(res.qrUrl);
      setQrStatusText('请使用网易云 App 扫码，切回本应用后将自动完成登录');
      qrTimerRef.current = setInterval(() => void checkCurrentQrOnce(), 2000);
    } else if (platform === 'tx') {
      setQrStatusText('正在向 QQ 申请登录二维码...');
      const res = await createTxQrCode();
      if (!res) {
        setQrStatusText('QQ 二维码获取失败，请检查网络或使用 Cookie 导入');
        return;
      }
      activeQrRef.current = { platform: 'tx', key: res.qrsig };
      setQrImageUrl(res.qrImageUrl);
      setQrStatusText('请使用手机 QQ 扫码确认，切回本应用后自动检测');
      qrTimerRef.current = setInterval(() => void checkCurrentQrOnce(), 2000);
    } else if (platform === 'bd') {
      setQrStatusText('正在向波点音乐申请桌面登录二维码...');
      const res = await createBdQrKey();
      if (!res) {
        setQrStatusText('波点二维码获取失败，请稍后重试');
        return;
      }
      const dataUrl = await QRCode.toDataURL(res.qrUrl, {
        width: 220,
        margin: 3,
        color: { dark: '#000000', light: '#ffffff' },
      });
      activeQrRef.current = { platform: 'bd', key: res.key };
      setQrImageUrl(dataUrl);
      setQrRawUrl(res.qrUrl);
      setQrStatusText('请打开「波点音乐」App 扫一扫确认登录，切回本应用将自动完成');
      qrTimerRef.current = setInterval(() => void checkCurrentQrOnce(), 2000);
    } else {
      setQrStatusText('正在向酷狗申请登录二维码...');
      const res = await createKgQrKey();
      if (!res) {
        setQrStatusText('酷狗二维码获取失败，请检查网络或使用 Cookie 导入');
        return;
      }
      const dataUrl =
        res.qrImageUrl ||
        (await QRCode.toDataURL(res.qrUrl, {
          width: 220,
          margin: 3,
          color: { dark: '#000000', light: '#ffffff' },
        }));
      activeQrRef.current = { platform: 'kg', key: res.qrcode };
      setQrImageUrl(dataUrl);
      setQrRawUrl(res.qrUrl);
      setQrStatusText('请使用酷狗音乐 App 扫码确认，切回本应用后自动检测');
      qrTimerRef.current = setInterval(() => void checkCurrentQrOnce(), 2000);
    }
  };

  const handleSendSms = async () => {
    if (!phoneInput.trim() || phoneInput.trim().length < 11) {
      showToast('请输入正确的 11 位手机号');
      return;
    }
    setSendingSms(true);
    const res = await sendWySmsCaptcha(phoneInput);
    setSendingSms(false);
    showToast(res.message);
  };

  const handleSmsLogin = async () => {
    if (!phoneInput.trim() || !captchaInput.trim()) {
      showToast('请输入手机号与短信验证码');
      return;
    }
    setLoggingIn(true);
    try {
      const res = await loginWyWithCaptcha(phoneInput, captchaInput);
      if (!res.ok) {
        showToast(res.message);
        return;
      }
      const ck = res.cookie || '';
      const info = ck ? await verifyWyCookie(ck) : { ok: false, nickname: '', uid: '', vip: '官方账号' };
      loginPlatform('wy', {
        nickname: info.nickname || `网易云_${phoneInput.slice(-4)}`,
        vip: info.vip || '官方账号',
        uid: info.uid,
        cookie: ck,
      });
      void syncWyAccountData();
      setCaptchaInput('');
      closeSheet();
      showToast(`网易云登录成功：${info.nickname || '已同步'}`);
    } finally {
      setLoggingIn(false);
    }
  };

  const handleConnectNavidrome = async () => {
    setNaviTesting(true);
    const cfg = {
      enabled: true,
      serverUrl: naviUrl.trim(),
      username: naviUser.trim(),
      password: naviPass,
      connected: false,
      trackCount: navidrome.trackCount,
    };
    const res = await testAndSyncNavidrome(cfg);
    setNaviTesting(false);
    if (res.ok) {
      setNavidromeConfig({
        ...cfg,
        connected: true,
        trackCount: res.tracks.length,
        lastSyncedAt: Date.now(),
      });
      setNavidromeTracks(res.tracks);
      showToast(`Navidrome 连接成功 · 已索引 ${res.tracks.length} 首曲目`);
    } else {
      setNavidromeConfig({ ...cfg, connected: false });
      showToast(res.error || '连接 Navidrome 失败');
    }
  };

  const handleLocalFilePick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!e.target.files?.length) return;
    const imported = await importLocalAudioFiles(e.target.files);
    if (imported.length) {
      const merged = Array.from(new Map([...imported, ...localTracks].map((t) => [t.id, t])).values());
      setLocalTracks(merged);
      showToast(`已导入 ${imported.length} 首本地曲目`);
    } else {
      showToast('未检测到支持的音频格式 (FLAC/MP3/WAV/M4A)');
    }
    e.target.value = '';
  };

  const handleScanAndroidLocal = async () => {
    const scanned = await scanAndroidLocalMusic();
    if (scanned.length) {
      const merged = Array.from(new Map([...scanned, ...localTracks].map((t) => [t.id, t])).values());
      setLocalTracks(merged);
      showToast(`已扫描到 ${scanned.length} 首本地音乐`);
    } else {
      localFileInputRef.current?.click();
    }
  };

  const handleWebDavSyncNow = async () => {
    if (!webdav.url || !webdav.username) {
      openSheet('webdavConfig');
      return;
    }
    setDavSyncing(true);
    const res = await syncWithWebDav();
    setDavSyncing(false);
    showToast(res.message);
  };

  const compressImageToDataUrl = (file: File, maxDim: number): Promise<string> =>
    new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('图片读取失败'));
      reader.onload = () => {
        const img = new Image();
        img.onerror = () => resolve(String(reader.result || ''));
        img.onload = () => {
          const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
          const w = Math.max(1, Math.round(img.width * scale));
          const h = Math.max(1, Math.round(img.height * scale));
          const canvas = document.createElement('canvas');
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            resolve(String(reader.result || ''));
            return;
          }
          ctx.drawImage(img, 0, 0, w, h);
          resolve(canvas.toDataURL('image/jpeg', 0.84));
        };
        img.src = String(reader.result || '');
      };
      reader.readAsDataURL(file);
    });

  const handleSaveAndSyncWebDav = async () => {
    setWebDavConfig({
      enabled: true,
      url: davUrl.trim(),
      username: davUser.trim(),
      password: davPass,
      remotePath: davPath.trim() || '/TAMusic/sync.json',
    });
    setDavSyncing(true);
    const res = await syncWithWebDav();
    setDavSyncing(false);
    showToast(res.message);
    if (res.ok) closeSheet();
  };

  if (!activeSheet) {
    return null;
  }

  let title = '';
  let body: React.ReactNode = null;

  if (activeSheet === 'quickSource') {
    title = '音源切换 · 官方直连 & LX 音源';
    const curPlayingTrack = usePlayerStore.getState().getCurrentTrack();
    body = (
      <>
        {curPlayingTrack && !curPlayingTrack.id.startsWith('demo_') && (
          <button
            type="button"
            onClick={() => {
              closeSheet();
              void audioEngine.blacklistCurrentSourceAndSwitch();
            }}
            className="w-full p-3 rounded-[20px] bg-rose-500/18 border border-rose-400/40 flex items-center justify-between gap-2 text-left tap-spring-sm"
          >
            <div className="min-w-0">
              <div className="text-[12px] font-bold text-rose-300 truncate">
                拉黑当前音源的《{curPlayingTrack.title}》并立即换源
              </div>
              <div className="text-[10px] text-white/60 truncate mt-0.5">
                遇到解错歌/非音乐时点此永久拉黑该源的这首歌，不影响其他歌曲
              </div>
            </div>
            <span className="px-2.5 py-1 rounded-full bg-rose-500/30 text-[10px] font-semibold text-rose-100 shrink-0">
              拉黑换源
            </span>
          </button>
        )}

        <div className="space-y-2">
          <div className="flex items-center justify-between px-1">
            <span className="text-[11px] font-semibold text-white/75">三大平台官方直连</span>
            <span className="text-[10px] text-sky-300/90">防失效底座</span>
          </div>
          <div className="grid grid-cols-3 gap-2">
            {accounts.map((acc) => {
              const isOffActive = activeSourceMode === 'official' && activeOfficialId === acc.id && acc.loggedIn;
              return (
                <div
                  key={acc.id}
                  onClick={() => {
                    if (!acc.loggedIn) {
                      openPlatformLogin(acc.id);
                      showToast(`请先登录「${acc.name}」以启用官方直连`);
                      return;
                    }
                    activateOfficialSource(acc.id);
                    closeSheet();
                    showToast(`正在切源至「${acc.name}」官方直连...`);
                    void audioEngine.reResolveCurrentTrack(true);
                  }}
                  className={`p-2.5 rounded-[18px] ${
                    isOffActive ? 'bg-sky-400/20 border border-sky-300/60' : 'bg-white/6 border border-white/12'
                  } flex flex-col justify-between gap-1.5 tap-spring`}
                >
                  <div className="flex items-center justify-between">
                    <span
                      className={`w-6 h-6 rounded-lg bg-gradient-to-br ${acc.color} flex items-center justify-center text-[9.5px] font-extrabold text-white shadow`}
                    >
                      {acc.code}
                    </span>
                    <span
                      className={`w-2 h-2 rounded-full ${
                        isOffActive ? 'bg-sky-300 shadow-[0_0_8px_#7dd3fc]' : acc.loggedIn ? 'bg-emerald-400' : 'bg-white/25'
                      }`}
                    />
                  </div>
                  <div>
                    <div className="text-[11.5px] font-semibold text-white truncate">{acc.name}</div>
                    <div
                      className={`text-[9.5px] truncate mt-0.5 ${
                        isOffActive ? 'text-sky-200 font-semibold' : acc.loggedIn ? 'text-emerald-200/85' : 'text-white/45'
                      }`}
                    >
                      {isOffActive ? '当前直连' : acc.loggedIn ? acc.vip : '点击登录'}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Quick Playback Quality Switcher (auto-switches source if current source lacks target quality) */}
        <div className="p-3 rounded-[20px] bg-white/8 border border-white/15 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[11.5px] font-semibold text-white/90">快捷切换音质</span>
            <span className="text-[10px] text-white/50">当前源无此音质时自动换源匹配</span>
          </div>
          <div className="grid grid-cols-4 gap-1.5">
            {(
              [
                { id: 'Hi-Res', label: 'Hi-Res', desc: '母带' },
                { id: 'FLAC', label: 'FLAC', desc: '无损' },
                { id: '320k', label: '320k', desc: '高品' },
                { id: '128k', label: '128k', desc: '标准' },
              ] as const
            ).map((q) => {
              const active = (currentTrack.quality || preferredQuality) === q.id;
              return (
                <button
                  key={q.id}
                  type="button"
                  onClick={() => {
                    closeSheet();
                    void audioEngine.switchQuality(q.id);
                  }}
                  className={`py-2 rounded-xl border text-center transition tap-spring-sm ${
                    active
                      ? 'bg-amber-400/25 border-amber-300/60 text-amber-100 font-bold'
                      : 'bg-white/5 border-white/12 text-white/75 font-medium'
                  }`}
                >
                  <div className="text-[11px] leading-tight">{q.label}</div>
                  <div className="text-[9px] opacity-70 mt-0.5">{q.desc}</div>
                </button>
              );
            })}
          </div>
          {Capacitor.getPlatform() === 'ios' && (
            <div className="text-[10px] text-amber-300/90 leading-snug pt-0.5">
              提示：iOS 播 Hi-Res / FLAC 无损可能导致歌词与唱词进度不一致，遇偏移切回 320k 即可。
            </div>
          )}
        </div>

        <div className="p-3 rounded-[20px] bg-emerald-500/12 border border-emerald-400/30 flex items-center justify-between">
          <div>
            <div className="text-xs font-semibold text-emerald-200">立即换源重解当前曲目</div>
            <div className="text-[10.5px] text-white/60 mt-0.5">自动轮换备用 LX 音源并重新解析</div>
          </div>
          <button
            onClick={() => {
              const idx = lxSources.findIndex((s) => s.active);
              const next = lxSources[(idx + 1) % lxSources.length];
              if (next) {
                activateLxSource(next.id);
                showToast(`正在无缝切源至「${next.shortName}」...`);
                void audioEngine.reResolveCurrentTrack(true);
              }
              closeSheet();
            }}
            className="px-3 py-1.5 rounded-full liquid-glass-pill text-[11px] font-semibold text-emerald-100 tap-spring-sm"
          >
            立即换源
          </button>
        </div>

        <div className="space-y-2 pt-0.5">
          <div className="text-[11px] font-semibold text-white/75 px-1">LX 自定义音源脚本</div>
          {lxSources.map((s) => {
            const isLxActive = activeSourceMode === 'lx' && s.active;
            return (
              <div
                key={s.id}
                onClick={() => {
                  activateLxSource(s.id);
                  closeSheet();
                  showToast(`正在无缝切源至「${s.shortName}」...`);
                  void audioEngine.reResolveCurrentTrack(true);
                }}
                className={`p-3 rounded-[18px] ${
                  isLxActive ? 'bg-white/15 border border-emerald-400/50' : 'bg-white/5 border border-white/10'
                } flex items-center justify-between tap-spring`}
              >
                <div className="min-w-0 pr-2">
                  <div className="text-[13px] font-semibold truncate">
                    {s.name} <span className="text-[10px] font-mono text-white/50">{s.version}</span>
                  </div>
                  <div className="text-[10.5px] text-white/55 mt-0.5">
                    支持：{s.platforms.join(' / ')} · 最高 {s.maxQuality}
                  </div>
                </div>
                <span className={`text-xs font-mono shrink-0 ${isLxActive ? 'text-emerald-300 font-bold' : 'text-white/60'}`}>
                  {s.ping}ms
                </span>
              </div>
            );
          })}
        </div>

        <button
          onClick={() => {
            closeSheet();
            openSettingsOverlay('sources');
          }}
          className="w-full py-2.5 rounded-2xl bg-white/8 border border-white/15 text-xs font-medium text-white/85 tap-spring"
        >
          前往自定义音源管理中心 →
        </button>
      </>
    );
  } else if (activeSheet === 'importSource') {
    title = '导入自定义音源（支持 .zip 压缩包）';
    body = (
      <>
        <input
          ref={jsFileInputRef}
          type="file"
          accept="*/*"
          multiple
          className="hidden"
          onChange={handleLocalJsFile}
        />
        <div className="p-3 rounded-[18px] bg-amber-400/10 border border-amber-300/25 text-[11px] text-amber-100/90 leading-relaxed">
          ✦ 本软件不内置第三方音源。支持一键上传 <b>.zip 音源压缩包</b> 批量导入，也支持单选 .js 文件、粘贴在线链接或脚本代码。
        </div>

        <button
          type="button"
          disabled={importingSrc}
          onClick={() => jsFileInputRef.current?.click()}
          className="w-full p-3.5 rounded-[20px] bg-sky-500/20 border border-sky-300/45 space-y-2 tap-spring disabled:opacity-75 text-left"
        >
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-10 h-10 rounded-2xl bg-sky-400/25 border border-sky-300/40 flex items-center justify-center text-lg shrink-0">
                📦
              </div>
              <div className="min-w-0">
                <div className="text-[13px] font-bold text-sky-100 truncate">
                  {importingSrc
                    ? importProgress?.stage === 'extracting'
                      ? `正在解压 (${importProgress.done}/${importProgress.total})...`
                      : importProgress?.stage === 'importing'
                      ? `正在导入 (${importProgress.done}/${importProgress.total})...`
                      : '正在读取压缩包...'
                    : '上传音源压缩包 (.zip)'}
                </div>
                <div className="text-[10.5px] text-sky-200/75 mt-0.5 truncate">
                  {importingSrc && importProgress?.label
                    ? importProgress.label
                    : '自动解压全部 .js 并去重（支持多选）'}
                </div>
              </div>
            </div>
            <span className="text-xs font-bold text-sky-200 shrink-0">
              {importingSrc ? '处理中' : '选择文件'}
            </span>
          </div>
          {importingSrc && importProgress && importProgress.total > 0 && (
            <div className="h-1.5 w-full rounded-full bg-white/15 overflow-hidden">
              <div
                className="h-full rounded-full bg-gradient-to-r from-sky-300 to-emerald-300 transition-all duration-150"
                style={{
                  width: `${Math.min(100, Math.round((importProgress.done / importProgress.total) * 100))}%`,
                }}
              />
            </div>
          )}
        </button>

        <div className="space-y-2.5 pt-1">
          <div>
            <label className="text-[11px] text-white/75 block mb-1">单个导入 · 音源名称（留空自动读取 @name）</label>
            <input
              type="text"
              value={srcName}
              onChange={(e) => setSrcName(e.target.value)}
              placeholder="例如：野花无损聚合源"
              style={{ color: '#ffffff', backgroundColor: 'rgba(15, 23, 42, 0.88)' }}
              className="w-full px-3.5 py-2.5 rounded-2xl border border-white/25 text-[13px] text-white placeholder-white/45 caret-sky-300 outline-none focus:border-sky-400"
            />
          </div>
          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="text-[11px] text-white/75">在线脚本 URL 或粘贴 JS 代码</label>
            </div>
            <textarea
              rows={4}
              value={srcInput}
              onChange={(e) => setSrcInput(e.target.value)}
              placeholder="https://example.com/lx-source.js 或直接粘贴完整 JS 代码..."
              style={{ color: '#ffffff', backgroundColor: 'rgba(15, 23, 42, 0.88)' }}
              className="w-full px-3.5 py-2.5 rounded-2xl border border-white/25 text-[12.5px] text-white placeholder-white/45 caret-sky-300 outline-none focus:border-sky-400 resize-none font-mono"
            />
          </div>
          <button
            disabled={importingSrc}
            onClick={handleImportSource}
            className="w-full py-3 rounded-2xl liquid-glass-pill text-xs font-bold text-emerald-200 tap-spring disabled:opacity-50"
          >
            {importingSrc ? '正在沙箱初始化验证...' : '验证并导入单个脚本'}
          </button>
        </div>
      </>
    );
  } else if (activeSheet === 'platformLogin') {
    const acc = accounts.find((a) => a.id === activeLoginPlatformId) || accounts[0];
    title = `${acc.name} · 官方账号管理`;
    body = (
      <>
        {/* 3-Platform Switcher Bar (网易云 / QQ音乐 / 酷狗音乐) */}
        <div className="p-1 rounded-full bg-white/8 border border-white/15 flex items-center gap-1">
          {accounts.map((item) => {
            const selected = item.id === acc.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  if (selected) return;
                  stopQrPolling();
                  activeQrRef.current = null;
                  setQrImageUrl('');
                  setQrRawUrl('');
                  setQrStatusText('');
                  setCookieInput('');
                  setReloginExpanded(false);
                  openPlatformLogin(item.id);
                }}
                className={`flex-1 py-1.5 px-2 rounded-full text-[11.5px] font-semibold flex items-center justify-center gap-1.5 transition tap-spring-sm ${
                  selected
                    ? 'bg-white/22 text-white shadow-sm'
                    : 'text-white/60 hover:text-white/85'
                }`}
              >
                <span
                  className={`w-1.5 h-1.5 rounded-full ${
                    item.loggedIn ? 'bg-emerald-400 shadow-[0_0_5px_#34d399]' : 'bg-white/30'
                  }`}
                />
                <span className="truncate">{item.name.replace('音乐', '')}</span>
              </button>
            );
          })}
        </div>

        <div className="p-3.5 rounded-[22px] bg-white/8 border border-white/15 flex items-center justify-between gap-2">
          <div className="flex items-center gap-3 min-w-0">
            <div
              style={{ color: '#ffffff' }}
              className={`w-11 h-11 rounded-2xl bg-gradient-to-br ${acc.color} flex items-center justify-center font-extrabold text-sm shadow-lg shrink-0`}
            >
              {acc.code}
            </div>
            <div className="min-w-0">
              <div className="text-[13.5px] font-bold flex items-center gap-1.5 flex-wrap">
                <span className="truncate">{acc.loggedIn ? `${acc.nickname} (${acc.vip})` : `${acc.name} 未登录`}</span>
                {acc.loggedIn && (
                  <span className="px-1.5 py-0.5 rounded-full bg-emerald-500/20 border border-emerald-400/35 text-[9.5px] font-semibold text-emerald-200 shrink-0">
                    已连接
                  </span>
                )}
              </div>
              <div className="text-[11px] text-white/55 mt-0.5 truncate">
                {acc.loggedIn && acc.uid ? `UID ${acc.uid} · ${acc.desc}` : acc.desc}
              </div>
            </div>
          </div>
          {acc.loggedIn && (
            <button
              onClick={() => {
                logoutPlatform(acc.id);
                setReloginExpanded(false);
                showToast(`已退出「${acc.name}」官方账号`);
              }}
              className="px-2.5 py-1 rounded-full bg-rose-500/20 border border-rose-400/35 text-[10.5px] text-rose-200 tap-spring-sm shrink-0"
            >
              退出
            </button>
          )}
        </div>

        {acc.loggedIn && (
          <div className={`space-y-2.5 ${reloginExpanded ? '' : 'pb-8'}`}>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={syncingAcc}
                onClick={async () => {
                  setSyncingAcc(true);
                  try {
                    if (acc.id === 'wy') {
                      await syncWyAccountData();
                      showToast('网易云歌单与日推同步完成');
                    } else if (acc.id === 'tx') {
                      const cnt = await syncTxAccountData();
                      showToast(cnt > 0 ? `已同步 QQ 音乐 ${cnt} 个歌单` : 'QQ 音乐账号状态已刷新');
                    } else if (acc.id === 'bd') {
                      const cnt = await syncBdAccountData();
                      showToast(cnt > 0 ? `已同步波点音乐 ${cnt} 个歌单` : '波点账号状态已刷新');
                    } else {
                      const cnt = await syncKgAccountData();
                      showToast(cnt > 0 ? `已同步酷狗音乐 ${cnt} 个歌单` : '暂未拉取到酷狗歌单 · 请尝试重新扫码登录');
                    }
                  } finally {
                    setSyncingAcc(false);
                  }
                }}
                className="p-3 rounded-[20px] liquid-glass-pill text-xs font-semibold text-white flex flex-col items-center gap-1.5 tap-spring disabled:opacity-60"
              >
                <svg className={`w-5 h-5 text-sky-300 ${syncingAcc ? 'animate-spin' : ''}`} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
                </svg>
                <span>{syncingAcc ? '正在同步...' : '立即同步歌单'}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setActivePlatform(acc.id);
                  showToast(`已将「${acc.name}」设为当前生效平台`);
                }}
                className={`p-3 rounded-[20px] text-xs font-semibold flex flex-col items-center gap-1.5 tap-spring ${
                  activePlatform === acc.id
                    ? 'bg-emerald-500/20 border border-emerald-400/40 text-emerald-100'
                    : 'liquid-glass text-white'
                }`}
              >
                <svg className="w-5 h-5 text-emerald-300" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                </svg>
                <span>{activePlatform === acc.id ? '当前生效平台' : '设为生效平台'}</span>
              </button>
            </div>

            <div className="p-3 rounded-[20px] bg-sky-400/10 border border-sky-300/25 text-[11px] text-sky-100/90 leading-relaxed">
              ✦ 当前账号凭证仅保存在本机 IndexedDB，WebDAV 同步时自动脱敏过滤，绝不上传。
            </div>

            <button
              type="button"
              onClick={() => setReloginExpanded((v) => !v)}
              className="w-full py-2.5 px-3 rounded-2xl bg-white/6 border border-white/12 text-[11.5px] font-medium text-white/70 flex items-center justify-center gap-1.5 tap-spring-sm"
            >
              <span>{reloginExpanded ? '收起重新登录选项' : 'Cookie 过期？重新登录或切换其他账号'}</span>
              <svg className={`w-3.5 h-3.5 transition-transform ${reloginExpanded ? 'rotate-180' : ''}`} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                <path strokeLinecap="round" strokeLinejoin="round" d="M6 9l6 6 6-6" />
              </svg>
            </button>
          </div>
        )}

        {(!acc.loggedIn || reloginExpanded) && (
          <>
            {!acc.loggedIn && (
              <div className="p-3 rounded-[20px] bg-sky-400/10 border border-sky-300/25 text-[11px] text-sky-100/90 leading-relaxed">
                ✦ 官方登录作为防失效底座，Cookie 仅保存在本机 IndexedDB，WebDAV 同步时自动脱敏过滤，绝不上传凭证。
              </div>
            )}

            <div className="grid grid-cols-2 gap-2 pt-1">
          <button
            onClick={() => void handleStartQrLogin(acc.id)}
            className="p-3 rounded-[20px] liquid-glass-pill text-xs font-semibold text-white flex flex-col items-center gap-1.5 tap-spring"
          >
            <svg className="w-5 h-5 text-sky-300" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <rect x="3" y="3" width="7" height="7" rx="1" />
              <rect x="14" y="3" width="7" height="7" rx="1" />
              <rect x="3" y="14" width="7" height="7" rx="1" />
              <path d="M14 14h3v3h-3zm4 4h3v3h-3z" />
            </svg>
            <span>{acc.name}扫码登录</span>
          </button>
          <button
            onClick={() => {
              const url =
                acc.id === 'wy'
                  ? 'https://music.163.com/#/login'
                  : acc.id === 'tx'
                  ? 'https://y.qq.com/'
                  : 'https://www.kugou.com/';
              window.open(url, '_blank');
              showToast('请在网页登录后查看下方 Cookie 获取教程');
            }}
            className="p-3 rounded-[20px] liquid-glass text-xs font-semibold text-white flex flex-col items-center gap-1.5 tap-spring"
          >
            <svg className="w-5 h-5 text-emerald-300" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <rect x="6" y="2" width="12" height="20" rx="2" />
              <circle cx="12" cy="18" r="1" fill="currentColor" />
            </svg>
            <span>打开官方网页</span>
          </button>
        </div>

        {qrImageUrl && (
          <div className="p-3.5 rounded-[22px] bg-white/10 border border-white/20 flex flex-col items-center gap-2.5">
            <img src={qrImageUrl} alt={`${acc.name} QR Login`} className="w-48 h-48 rounded-2xl bg-white p-2 shadow-xl" />
            <div className="text-[11px] text-sky-200 font-medium text-center leading-relaxed">{qrStatusText}</div>
            <div className="flex items-center gap-2">
              <button
                onClick={() => void checkCurrentQrOnce()}
                className="px-3.5 py-1.5 rounded-full liquid-glass-pill text-[11px] font-semibold text-emerald-200 tap-spring-sm"
              >
                我已扫码 · 立即检测
              </button>
              {qrRawUrl && (
                <button
                  onClick={() => {
                    if (navigator.clipboard) void navigator.clipboard.writeText(qrRawUrl).catch(() => {});
                    showToast('已复制二维码登录链接');
                  }}
                  className="px-3 py-1.5 rounded-full bg-white/12 border border-white/20 text-[10.5px] text-white/85 tap-spring-sm"
                >
                  复制链接
                </button>
              )}
            </div>
          </div>
        )}
        {!qrImageUrl && qrStatusText && (
          <div className="text-center text-[11px] text-amber-200 py-1">{qrStatusText}</div>
        )}

        {acc.id === 'wy' && (
          <div className="space-y-2 pt-2 border-t border-white/10">
            <label className="text-[11.5px] font-medium text-white/80 block">本机直登 · 网易云手机号验证码登录</label>
            <input
              type="tel"
              inputMode="numeric"
              value={phoneInput}
              onChange={(e) => setPhoneInput(e.target.value)}
              placeholder="请输入 11 位手机号"
              style={{ color: '#ffffff' }}
              className="w-full min-w-0 px-3.5 py-2.5 rounded-xl bg-slate-900/85 border border-white/25 text-[14px] text-white placeholder-white/45 caret-sky-300 outline-none focus:border-sky-400"
            />
            <div className="flex gap-2">
              <input
                type="text"
                inputMode="numeric"
                value={captchaInput}
                onChange={(e) => setCaptchaInput(e.target.value)}
                placeholder="输入短信验证码"
                style={{ color: '#ffffff' }}
                className="flex-1 min-w-0 px-3.5 py-2.5 rounded-xl bg-slate-900/85 border border-white/25 text-[14px] text-white placeholder-white/45 caret-sky-300 outline-none focus:border-sky-400"
              />
              <button
                disabled={sendingSms}
                onClick={handleSendSms}
                className="px-3.5 py-2.5 rounded-xl bg-white/15 border border-white/25 text-[12px] font-medium text-white tap-spring-sm shrink-0"
              >
                {sendingSms ? '发送中' : '发验证码'}
              </button>
            </div>
            <button
              disabled={loggingIn}
              onClick={handleSmsLogin}
              className="w-full py-2.5 rounded-xl liquid-glass-pill text-[12.5px] font-semibold text-sky-200 tap-spring"
            >
              {loggingIn ? '登录中...' : '验证码立即登录'}
            </button>
          </div>
        )}

        <div className="space-y-2 pt-2 border-t border-white/10 pb-16">
          <div className="flex items-center justify-between">
            <label className="text-[11.5px] text-white/75">进阶 · 手动粘贴 Cookie 导入</label>
            <button
              onClick={() => setShowCookieGuide((v) => !v)}
              className="text-[11px] text-sky-300 font-medium"
            >
              {showCookieGuide ? '收起教程' : 'Cookie 怎么获取？'}
            </button>
          </div>
          {showCookieGuide && (
            <div className="p-3 rounded-2xl bg-slate-900/85 border border-sky-400/30 text-[11px] text-white/80 space-y-1.5 leading-relaxed">
              <div className="font-semibold text-sky-200">3 步获取 {acc.name} Cookie：</div>
              <div>1. 在电脑浏览器（Chrome / Edge）打开 {acc.id === 'wy' ? 'music.163.com' : acc.id === 'tx' ? 'y.qq.com' : 'kugou.com'} 并登录账号。</div>
              <div>2. 按键盘 <span className="font-mono text-white">F12</span> 打开开发者工具 → 点顶部 <span className="text-sky-200">Application (应用)</span> → 左侧 <span className="text-sky-200">Cookies</span>。</div>
              <div>
                3. 复制关键字段粘贴到下方：
                {acc.id === 'wy'
                  ? ' MUSIC_U=你的值; __csrf=你的值'
                  : acc.id === 'tx'
                  ? ' uin=你的QQ号; qm_keyst=你的值'
                  : ' token=你的值; userid=你的ID'}
              </div>
            </div>
          )}
          <div className="flex gap-2">
            <input
              type="text"
              value={cookieInput}
              onChange={(e) => setCookieInput(e.target.value)}
              placeholder={acc.id === 'wy' ? 'MUSIC_U=...' : acc.id === 'tx' ? '直接输入QQ号，或粘贴 uin=...; qm_keyst=...' : 'token=...; userid=...'}
              style={{ color: '#ffffff' }}
              className="flex-1 min-w-0 px-3.5 py-2.5 rounded-xl bg-slate-900/85 border border-white/25 text-[12px] text-white placeholder-white/45 caret-sky-300 outline-none focus:border-sky-400"
            />
            <button
              disabled={loggingIn}
              onClick={handleCookieLogin}
              className="px-4 py-2.5 rounded-xl liquid-glass-pill text-[12px] font-semibold tap-spring-sm shrink-0 disabled:opacity-50"
            >
              {loggingIn ? '...' : '导入'}
            </button>
          </div>
        </div>
          </>
        )}
      </>
    );
  } else if (activeSheet === 'aiTheme') {
    title = '外观主题';
    body = AI_THEMES.map((th) => (
      <div
        key={th.id}
        onClick={() => {
          setAiThemeId(th.id);
          closeSheet();
          showToast(`外观主题已切换为「${th.name}」`);
        }}
        className={`p-3 rounded-[20px] ${
          aiThemeId === th.id ? 'bg-white/16 border border-white/35' : 'bg-white/6 border border-white/10'
        } flex items-center justify-between tap-spring`}
      >
        <div className="flex items-center gap-3">
          <div
            className="w-9 h-9 rounded-full border border-white/25 shrink-0"
            style={{
              background: th.colors
                ? `linear-gradient(135deg, ${th.colors[0]}, ${th.colors[1]})`
                : 'conic-gradient(from 140deg, #475569, #7c404a, #29544e, #664b36, #475569)',
            }}
          />
          <div>
            <div className="text-[13px] font-semibold">{th.name}</div>
            <div className="text-[10.5px] text-white/55">{th.desc}</div>
          </div>
        </div>
        {aiThemeId === th.id && <span className="text-[11px] font-semibold text-sky-300">使用中</span>}
      </div>
    ));
  } else if (activeSheet === 'dailyArchive') {
    title = '日推历史归档 (自动保留 15 期)';
    const savedKeys = Object.keys(dailyArchives).sort().reverse();
    body = savedKeys.length ? (
      savedKeys.map((dateKey, idx) => {
        const list = dailyArchives[dateKey] || [];
        const label = idx === 0 ? `今日日推 (${dateKey})` : `${dateKey} · 归档`;
        return (
          <div
            key={dateKey}
            onClick={() => {
              setDailyArchiveDate(idx === 0 ? '今日日推' : dateKey.slice(5));
              if (list.length) setHomeTracks(list);
              closeSheet();
              showToast(`已加载 ${label} (${list.length} 首)`);
            }}
            className="p-3 rounded-[18px] bg-white/6 border border-white/12 flex items-center justify-between tap-spring"
          >
            <span className="text-[13px] font-medium">{label}</span>
            <span className="text-[11px] text-white/50">{list.length} 首</span>
          </div>
        );
      })
    ) : (
      <div className="text-center py-8 text-xs text-white/55">
        登录网易云账号后，每日推荐将自动按日期归档保存（最多保留 15 期）
      </div>
    );
  } else if (activeSheet === 'navidrome') {
    title = 'Navidrome 自建音乐服务器';
    body = (
      <>
        <div className="p-3.5 rounded-[22px] bg-purple-500/15 border border-purple-400/30 space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="text-[13px] font-bold text-purple-200">
              {navidrome.connected ? navidrome.serverUrl : '配置 Subsonic API'}
            </span>
            <span className="text-[10px] px-2 py-0.5 rounded-full bg-emerald-400/20 text-emerald-300">
              {navidrome.connected ? `在线 · ${navidromeTracks.length} 首` : '未连接'}
            </span>
          </div>
          <input
            type="text"
            value={naviUrl}
            onChange={(e) => setNaviUrl(e.target.value)}
            placeholder="服务器地址，如 https://music.my-nas.home"
            className="w-full px-3 py-2 rounded-xl bg-white/8 border border-white/15 text-xs text-white placeholder-white/40 outline-none"
          />
          <div className="grid grid-cols-2 gap-2">
            <input
              type="text"
              value={naviUser}
              onChange={(e) => setNaviUser(e.target.value)}
              placeholder="用户名"
              className="px-3 py-2 rounded-xl bg-white/8 border border-white/15 text-xs text-white placeholder-white/40 outline-none"
            />
            <input
              type="password"
              value={naviPass}
              onChange={(e) => setNaviPass(e.target.value)}
              placeholder="密码"
              className="px-3 py-2 rounded-xl bg-white/8 border border-white/15 text-xs text-white placeholder-white/40 outline-none"
            />
          </div>
          <button
            disabled={naviTesting}
            onClick={handleConnectNavidrome}
            className="w-full py-2 rounded-xl liquid-glass-pill text-xs font-semibold text-purple-100 tap-spring disabled:opacity-50"
          >
            {naviTesting ? '正在连接并索引...' : '连接并同步 Navidrome 曲库'}
          </button>
        </div>

        <div className="space-y-2">
          {navidromeTracks.map((t) => (
            <div
              key={t.id}
              onClick={() => {
                void audioEngine.playTrack(t, navidromeTracks, true);
                closeSheet();
              }}
              className="p-3 rounded-[20px] bg-white/6 border border-white/12 flex items-center justify-between tap-spring"
            >
              <div className="min-w-0 pr-2">
                <div className="text-[13px] font-semibold truncate">{t.title}</div>
                <div className="text-[11px] text-white/55 truncate">
                  {t.artist} · {t.quality} 串流
                </div>
              </div>
              <span className="text-xs text-sky-300 shrink-0">播放</span>
            </div>
          ))}
        </div>
      </>
    );
  } else if (activeSheet === 'localLib') {
    title = '本地无损曲库 (标签优先)';
    body = (
      <>
        <input
          ref={localFileInputRef}
          type="file"
          multiple
          accept="audio/*,.flac,.lrc"
          className="hidden"
          onChange={handleLocalFilePick}
        />
        <div className="p-3.5 rounded-[22px] bg-emerald-500/12 border border-emerald-400/25 flex items-center justify-between gap-2">
          <div>
            <div className="text-[13px] font-semibold">本地无损目录 ({localTracks.length} 首)</div>
            <div className="text-[11px] text-white/55 mt-0.5">支持扫描设备 /Music 或选择本地 FLAC + .lrc</div>
          </div>
          <div className="flex gap-1.5 shrink-0">
            <button
              onClick={() => localFileInputRef.current?.click()}
              className="px-3 py-1.5 rounded-full bg-white/10 border border-white/20 text-[11px] tap-spring-sm"
            >
              选文件
            </button>
            <button
              onClick={handleScanAndroidLocal}
              className="px-3 py-1.5 rounded-full liquid-glass-pill text-[11px] tap-spring-sm"
            >
              扫描
            </button>
          </div>
        </div>
        <div className="space-y-2">
          {localTracks.map((t) => (
            <div
              key={t.id}
              onClick={() => {
                void audioEngine.playTrack(t, localTracks, true);
                closeSheet();
              }}
              className="p-3 rounded-[20px] bg-white/6 border border-white/12 flex items-center justify-between tap-spring"
            >
              <div className="min-w-0 pr-2">
                <div className="text-[13px] font-semibold truncate">{t.title}</div>
                <div className="text-[11px] text-white/55 truncate">
                  {t.artist} · {t.quality} 本地离线
                </div>
              </div>
              <span className="text-xs text-emerald-300 shrink-0">播放</span>
            </div>
          ))}
        </div>
      </>
    );
  } else if (activeSheet === 'newPlaylist') {
    title = '新建跨平台混合歌单';
    body = (
      <>
        <input
          type="text"
          value={newPlName}
          onChange={(e) => setNewPlName(e.target.value)}
          placeholder="输入歌单名称（如：通勤无损清单）"
          className="w-full px-3.5 py-2.5 rounded-2xl bg-white/8 border border-white/15 text-xs text-white placeholder-white/40 outline-none"
        />
        <button
          onClick={() => {
            if (!newPlName.trim()) {
              showToast('请输入歌单名称');
              return;
            }
            const pl = createPlaylist(newPlName.trim());
            setNewPlName('');
            closeSheet();
            showToast(`已创建混合歌单「${pl.title}」`);
          }}
          className="w-full py-2.5 rounded-2xl liquid-glass-pill text-xs font-semibold tap-spring"
        >
          创建混合歌单
        </button>
      </>
    );
  } else if (activeSheet === 'addToPlaylist') {
    title = `添加到混合歌单 (${pendingPlaylistTracks.length} 首)`;
    const handleCreateAndAdd = () => {
      const name = inlineNewPlaylistName.trim();
      if (!name) {
        showToast('请输入新歌单名称');
        return;
      }
      const created = createPlaylist(name);
      addTracksToPlaylist(created.id, pendingPlaylistTracks);
      setCreatingPlaylistInline(false);
      setInlineNewPlaylistName('');
      closeSheet();
      showToast(`已新建歌单「${created.title}」并加入 ${pendingPlaylistTracks.length} 首`);
    };
    body = (
      <>
        {creatingPlaylistInline ? (
          <div className="p-3 rounded-[18px] bg-white/10 border border-sky-400/35 space-y-2.5">
            <div className="text-[12px] font-semibold text-white/90">新建歌单并直接加入当前歌曲</div>
            <div className="flex items-center gap-2">
              <input
                type="text"
                autoFocus
                value={inlineNewPlaylistName}
                onChange={(e) => setInlineNewPlaylistName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleCreateAndAdd();
                  }
                }}
                placeholder="输入新歌单名称..."
                className="flex-1 min-w-0 px-3 py-2 rounded-xl bg-black/20 border border-white/18 text-[13px] text-white placeholder:text-white/45 outline-none"
              />
              <button
                type="button"
                onClick={handleCreateAndAdd}
                className="px-3.5 py-2 rounded-xl bg-sky-500/85 text-white text-[12px] font-semibold shrink-0 tap-spring-sm"
              >
                创建并加入
              </button>
              <button
                type="button"
                onClick={() => {
                  setCreatingPlaylistInline(false);
                  setInlineNewPlaylistName('');
                }}
                className="px-2.5 py-2 rounded-xl bg-white/10 text-white/75 text-[12px] shrink-0 tap-spring-sm"
              >
                取消
              </button>
            </div>
          </div>
        ) : (
          <div
            onClick={() => setCreatingPlaylistInline(true)}
            className="p-3 rounded-[18px] bg-sky-500/12 border border-sky-400/30 flex items-center justify-between tap-spring"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-xl bg-sky-500/20 flex items-center justify-center text-sky-300 text-lg font-bold shrink-0">
                +
              </div>
              <div className="min-w-0">
                <div className="text-[13px] font-semibold text-sky-300">新建歌单</div>
                <div className="text-[10.5px] text-white/55">创建新歌单并直接加入这 {pendingPlaylistTracks.length} 首</div>
              </div>
            </div>
            <span className="text-xs text-sky-300 font-medium shrink-0">创建</span>
          </div>
        )}
        {playlists.map((pl) => (
          <div
            key={pl.id}
            onClick={() => {
              addTracksToPlaylist(pl.id, pendingPlaylistTracks);
              closeSheet();
              showToast(`已添加 ${pendingPlaylistTracks.length} 首至「${pl.title}」`);
            }}
            className="p-3 rounded-[18px] bg-white/6 border border-white/12 flex items-center justify-between tap-spring"
          >
            <div className="min-w-0">
              <div className="text-[13px] font-semibold truncate">{pl.title}</div>
              <div className="text-[10.5px] text-white/55">{pl.trackIds.length} 首曲目</div>
            </div>
            <span className="text-xs text-sky-300">+ 加入</span>
          </div>
        ))}
      </>
    );
  } else if (activeSheet === 'queue') {
    title = `当前播放队列 (${queue.length})`;
    body = <QueueSheetBody />;
  } else if (activeSheet === 'lyricPoster') {
    title = '歌词金句海报';
    body = <LyricPosterSheetBody />;
  } else if (activeSheet === 'comments') {
    const list = commentsByTrack[currentTrack.id] || DEFAULT_COMMENTS;
    title = `精彩评论 (${list.length})`;
    body = (
      <>
        <div className="flex gap-2 mb-2">
          <input
            type="text"
            value={commentText}
            onChange={(e) => setCommentText(e.target.value)}
            placeholder="写下此刻的感受..."
            className="flex-1 px-3.5 py-2 rounded-full bg-white/10 border border-white/15 text-xs text-white placeholder-white/45 outline-none"
          />
          <button
            onClick={() => {
              if (!commentText.trim()) return;
              addComment(currentTrack.id, commentText.trim());
              setCommentText('');
              showToast('评论发送成功');
            }}
            className="px-4 py-2 rounded-full liquid-glass-pill text-xs font-semibold tap-spring-sm"
          >
            发送
          </button>
        </div>
        {list.map((c) => (
          <div key={c.id} className="p-3 rounded-[18px] bg-white/6 border border-white/10">
            <div className="flex justify-between text-[11px] text-white/55 mb-1">
              <span className="font-semibold text-white/85">{c.user}</span>
              <span>{c.time}</span>
            </div>
            <div className="text-[12px] text-white/90 leading-relaxed">{c.text}</div>
          </div>
        ))}
      </>
    );
  } else if (activeSheet === 'downloads') {
    title = '下载管理 · 音质与目录';
    const DL_QUALITIES: Array<{ id: DownloadQuality; label: string; desc: string }> = [
      { id: '128k', label: '128k', desc: 'MP3' },
      { id: '192k', label: '192k', desc: 'MP3' },
      { id: '320k', label: '320k', desc: 'MP3' },
      { id: 'FLAC', label: 'FLAC', desc: '无损' },
      { id: 'Hi-Res', label: 'Hi-Res', desc: '母带' },
    ];
    const handleOpenDirBrowser = async () => {
      if (dirFilesOpen) {
        setDirFilesOpen(false);
        return;
      }
      setDirFilesOpen(true);
      setDirFilesLoading(true);
      try {
        const res = await listDownloadDirectoryFiles();
        setDirFiles(res.files);
        if (navigator.clipboard) {
          void navigator.clipboard.writeText(`内部存储/${res.dirDisplay}`).catch(() => {});
        }
        showToast(`目录：内部存储/${res.dirDisplay}（共 ${res.files.length} 个音频，路径已复制）`);
      } finally {
        setDirFilesLoading(false);
      }
    };

    const desktopBridge = getDesktopBridge();
    const isAbsDir = /^[a-zA-Z]:[\\/]|^\//.test(downloadDir);
    const dirLabelText = desktopBridge
      ? isAbsDir
        ? downloadDir
        : `文档\\${downloadDir}`
      : `内部存储/Documents/${downloadDir}`;

    body = (
      <>
        {/* Download Directory Card */}
        <div className="p-3.5 rounded-[22px] bg-white/8 border border-white/15 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0 flex-1">
              <div className="text-[13px] font-semibold text-white">下载目录</div>
              <div className="text-[11px] text-sky-200/85 font-mono truncate mt-0.5">
                {dirLabelText}
              </div>
            </div>
            <div className="flex gap-1.5 shrink-0">
              {desktopBridge ? (
                <>
                  <button
                    onClick={async () => {
                      const chosen = await desktopBridge.chooseDir();
                      if (chosen) {
                        setDownloadDir(chosen);
                        showToast(`下载目录已切换至 ${chosen}`);
                      }
                    }}
                    className="px-2.5 py-1.5 rounded-full bg-white/10 border border-white/20 text-[11px] text-emerald-200 tap-spring-sm"
                  >
                    更改目录
                  </button>
                  <button
                    onClick={() => void desktopBridge.openDir(downloadDir)}
                    className="px-3 py-1.5 rounded-full liquid-glass-pill text-[11px] font-semibold text-white tap-spring-sm"
                  >
                    打开文件夹
                  </button>
                </>
              ) : (
                <>
                  <button
                    onClick={() => {
                      setDlDirInput(downloadDir);
                      setEditingDlDir((v) => !v);
                    }}
                    className="px-2.5 py-1.5 rounded-full bg-white/10 border border-white/20 text-[11px] text-white/85 tap-spring-sm"
                  >
                    {editingDlDir ? '收起' : '更改'}
                  </button>
                  <button
                    onClick={() => void handleOpenDirBrowser()}
                    className="px-3 py-1.5 rounded-full liquid-glass-pill text-[11px] font-semibold text-emerald-200 tap-spring-sm"
                  >
                    {dirFilesOpen ? '隐藏文件' : '下载目录'}
                  </button>
                </>
              )}
            </div>
          </div>

          {editingDlDir && (
            <div className="space-y-2 pt-2 border-t border-white/10">
              <div className="flex gap-2">
                <input
                  type="text"
                  value={dlDirInput}
                  onChange={(e) => setDlDirInput(e.target.value)}
                  placeholder="Documents 下的子目录，如 TAMusic"
                  style={{ color: '#ffffff' }}
                  className="flex-1 min-w-0 px-3 py-2 rounded-xl bg-slate-900/90 border border-white/25 text-[12px] text-white placeholder-white/45 outline-none focus:border-sky-400"
                />
                <button
                  onClick={() => {
                    setDownloadDir(dlDirInput);
                    setEditingDlDir(false);
                    showToast(`下载目录已设为 Documents/${dlDirInput.trim() || 'TAMusic'}`);
                  }}
                  className="px-3.5 py-2 rounded-xl liquid-glass-pill text-[11.5px] font-semibold text-white tap-spring-sm shrink-0"
                >
                  保存
                </button>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {['TAMusic', 'Music/TAMusic', 'Downloads/TAMusic'].map((preset) => (
                  <button
                    key={preset}
                    onClick={() => {
                      setDlDirInput(preset);
                      setDownloadDir(preset);
                      setEditingDlDir(false);
                      showToast(`下载目录已切换至 Documents/${preset}`);
                    }}
                    className={`px-2.5 py-1 rounded-full text-[10px] border transition ${
                      downloadDir === preset
                        ? 'bg-sky-400/25 border-sky-300/50 text-sky-100 font-semibold'
                        : 'bg-white/6 border-white/15 text-white/70'
                    }`}
                  >
                    Documents/{preset}
                  </button>
                ))}
              </div>
            </div>
          )}

          {dirFilesOpen && (
            <div className="pt-2 border-t border-white/10 space-y-1.5 max-h-44 overflow-y-auto no-scrollbar">
              {dirFilesLoading ? (
                <div className="text-[11px] text-white/55 text-center py-3">正在读取目录文件...</div>
              ) : dirFiles.length === 0 ? (
                <div className="text-[11px] text-white/50 text-center py-3">
                  当前目录暂无已保存音频（下载完成后会自动出现在此处）
                </div>
              ) : (
                dirFiles.map((f, idx) => (
                  <div
                    key={`${f.name}_${idx}`}
                    className="px-2.5 py-1.5 rounded-xl bg-white/6 flex items-center justify-between gap-2 text-[11px]"
                  >
                    <span className="truncate text-white/90">{f.name}</span>
                    <span className="font-mono text-[10px] text-emerald-300 shrink-0">{f.sizeText}</span>
                  </div>
                ))
              )}
            </div>
          )}
        </div>

        {/* Download Quality Selector Card */}
        <div className="p-3.5 rounded-[22px] bg-white/8 border border-white/15 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[13px] font-semibold text-white">下载音质选择</span>
            <span className="text-[10.5px] text-white/55">
              {downloadQuality === 'FLAC' || downloadQuality === 'Hi-Res'
                ? '优先原盘无损 FLAC'
                : `输出标准 MP3 (${downloadQuality})`}
            </span>
          </div>
          <div className="grid grid-cols-5 gap-1.5">
            {DL_QUALITIES.map((q) => {
              const active = downloadQuality === q.id;
              return (
                <button
                  key={q.id}
                  onClick={() => {
                    setDownloadQuality(q.id);
                    showToast(`下载音质已设为 ${q.label} (${q.desc})`);
                  }}
                  className={`py-2 rounded-xl border text-center transition tap-spring-sm ${
                    active
                      ? 'bg-emerald-400/25 border-emerald-300/60 text-emerald-100 font-bold'
                      : 'bg-white/5 border-white/12 text-white/70 font-medium'
                  }`}
                >
                  <div className="text-[11px] leading-tight">{q.label}</div>
                  <div className="text-[9px] opacity-70 mt-0.5">{q.desc}</div>
                </button>
              );
            })}
          </div>
        </div>

        {/* WebDAV Sync Card */}
        <div className="p-3.5 rounded-[22px] bg-white/8 border border-white/15 flex items-center justify-between gap-2">
          <div>
            <div className="text-[13px] font-semibold">WebDAV 全量脱敏同步</div>
            <div className="text-[11px] text-white/55 mt-0.5">
              {webdav.url ? `已配置 · 自动过滤 Cookie` : '混合歌单 · 播放历史 · 音源配置'}
            </div>
          </div>
          <div className="flex gap-1.5 shrink-0">
            <button
              onClick={() => openSheet('webdavConfig')}
              className="px-2.5 py-1.5 rounded-full bg-white/10 border border-white/20 text-[11px] tap-spring-sm"
            >
              配置
            </button>
            <button
              disabled={davSyncing}
              onClick={handleWebDavSyncNow}
              className="px-3 py-1.5 rounded-full liquid-glass-pill text-[11px] font-semibold tap-spring-sm disabled:opacity-50"
            >
              {davSyncing ? '同步中' : '同步'}
            </button>
          </div>
        </div>

        {/* Download History Header + Clear Records Action */}
        {(() => {
          const managerDownloads = downloads.filter((d) => !d.hiddenInManager);
          const clearableCount = managerDownloads.filter(
            (d) => d.status === 'done' || d.status === 'error'
          ).length;
          return (
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2 px-0.5 pt-0.5">
                <div className="flex items-center gap-1.5 min-w-0">
                  <span className="text-[12.5px] font-semibold text-white/90">
                    下载任务与记录
                  </span>
                  <span className="text-[10.5px] font-mono text-white/45">
                    ({managerDownloads.length})
                  </span>
                </div>
                {clearableCount > 0 && !confirmClearDlHistory && (
                  <button
                    type="button"
                    onClick={() => setConfirmClearDlHistory(true)}
                    className="px-2.5 py-1 rounded-full bg-white/8 border border-white/15 text-[11px] font-medium text-white/75 hover:text-white tap-spring-sm shrink-0"
                  >
                    清除记录
                  </button>
                )}
              </div>

              {confirmClearDlHistory && clearableCount > 0 && (
                <div className="p-3 rounded-[18px] bg-amber-500/12 border border-amber-300/30 space-y-2">
                  <div className="text-[11px] text-amber-100/95 leading-relaxed">
                    将清除 {clearableCount} 条已完成/失败的下载记录，
                    <span className="font-semibold text-emerald-200">不会删除已下载到本地的歌曲与离线曲库</span>。
                  </div>
                  <div className="flex items-center justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setConfirmClearDlHistory(false)}
                      className="px-3 py-1 rounded-full bg-white/10 border border-white/15 text-[11px] text-white/80 tap-spring-sm"
                    >
                      取消
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const n = clearDownloadManagerHistory();
                        setConfirmClearDlHistory(false);
                        showToast(`已清除 ${n} 条下载记录（已下载歌曲保留完好）`);
                      }}
                      className="px-3 py-1 rounded-full bg-amber-400/25 border border-amber-300/50 text-[11px] font-semibold text-amber-100 tap-spring-sm"
                    >
                      确认清除
                    </button>
                  </div>
                </div>
              )}

              {managerDownloads.length === 0 ? (
                <div className="text-center py-6 text-xs text-white/50">
                  暂无下载记录 · 可在单曲「···」菜单中离线保存音频与 .lrc 歌词
                </div>
              ) : (
                managerDownloads.map((d) => (
                  <div key={d.id} className="p-3 rounded-[20px] bg-white/6 border border-white/10 space-y-1.5">
                    <div className="flex items-center justify-between text-xs gap-2">
                      <span className="font-medium truncate min-w-0 flex-1">
                        {d.title} ({d.quality})
                      </span>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <span
                          className={`font-mono text-[11px] ${
                            d.status === 'done'
                              ? 'text-emerald-300'
                              : d.status === 'error'
                              ? 'text-rose-300'
                              : 'text-sky-300'
                          }`}
                        >
                          {d.status === 'done'
                            ? d.sizeText
                            : d.status === 'error'
                            ? '失败'
                            : `${d.progress}%`}
                        </span>
                        {d.status !== 'downloading' && (
                          <button
                            type="button"
                            onClick={() => {
                              dismissDownloadManagerItem(d.id);
                              showToast(
                                d.status === 'done'
                                  ? '已移除该条记录（本地歌曲保留完好）'
                                  : '已移除失败记录'
                              );
                            }}
                            title="仅移除记录，不删除本地歌曲"
                            className="w-5 h-5 rounded-full bg-white/8 hover:bg-white/15 flex items-center justify-center text-white/55 hover:text-white text-[11px] tap-spring-sm"
                          >
                            ×
                          </button>
                        )}
                      </div>
                    </div>
                    {d.status === 'downloading' && d.sizeText && (
                      <div className="text-[10.5px] text-sky-200/80 truncate">{d.sizeText}</div>
                    )}
                    {d.status === 'error' && d.error && (
                      <div className="text-[10.5px] text-rose-200/80 truncate">{d.error}</div>
                    )}
                    <div className="h-1.5 rounded-full bg-white/10 overflow-hidden">
                      <div
                        className={`h-full transition-[width] duration-300 ease-out ${
                          d.status === 'error'
                            ? 'bg-rose-400/70'
                            : d.status === 'done'
                            ? 'bg-gradient-to-r from-emerald-400 to-teal-300'
                            : 'bg-gradient-to-r from-sky-400 via-cyan-300 to-emerald-300'
                        }`}
                        style={{ width: `${d.status === 'error' ? 100 : d.progress}%` }}
                      />
                    </div>
                  </div>
                ))
              )}

              {clearableCount > 0 && !confirmClearDlHistory && (
                <div className="text-[10px] text-white/40 text-center pt-0.5">
                  提示：清除记录仅整理下载列表，不会删除已下载到本地的歌曲文件
                </div>
              )}
            </div>
          );
        })()}
      </>
    );
  } else if (activeSheet === 'sleepTimer') {
    title = '定时关闭';
    const remainSec = sleepTimerEndAt ? Math.max(0, Math.ceil((sleepTimerEndAt - sleepNowTick) / 1000)) : 0;
    const remainMin = Math.floor(remainSec / 60);
    const remainRemSec = remainSec % 60;
    const PRESETS = [15, 30, 45, 60, 90];
    body = (
      <div className="space-y-3">
        <div className="p-3.5 rounded-[20px] bg-white/6 border border-white/12 flex items-center justify-between gap-2">
          <div>
            <div className="text-[13px] font-semibold text-white">
              {sleepTimerAfterTrack
                ? '已开启 · 播完当前歌曲后停止'
                : remainSec > 0
                ? `倒计时 ${String(remainMin).padStart(2, '0')}:${String(remainRemSec).padStart(2, '0')} 后暂停`
                : '未开启定时关闭'}
            </div>
            <div className="text-[11px] text-white/50 mt-0.5">
              到点后自动暂停播放，睡前听歌更省电
            </div>
          </div>
          {(sleepTimerAfterTrack || remainSec > 0) && (
            <button
              type="button"
              onClick={() => {
                clearSleepTimer();
                showToast('已取消定时关闭');
              }}
              className="px-3 py-1.5 rounded-full bg-rose-500/20 border border-rose-400/40 text-[11px] font-semibold text-rose-200 tap-spring-sm shrink-0"
            >
              关闭
            </button>
          )}
        </div>

        <div className="grid grid-cols-3 gap-2">
          {PRESETS.map((mins) => (
            <button
              key={mins}
              type="button"
              onClick={() => {
                setSleepTimerMinutes(mins);
                showToast(`已设置 ${mins} 分钟后定时关闭`);
                closeSheet();
              }}
              className="py-2.5 rounded-2xl bg-white/8 border border-white/15 hover:bg-white/14 text-[12.5px] font-semibold text-white tap-spring-sm"
            >
              {mins} 分钟
            </button>
          ))}
          <button
            type="button"
            onClick={() => {
              setSleepTimerAfterTrack(true);
              showToast('已设置播完当前歌曲后暂停');
              closeSheet();
            }}
            className={`py-2.5 rounded-2xl border text-[12px] font-semibold tap-spring-sm ${
              sleepTimerAfterTrack
                ? 'bg-amber-400/25 border-amber-300/55 text-amber-100'
                : 'bg-white/8 border-white/15 text-white hover:bg-white/14'
            }`}
          >
            播完本首
          </button>
        </div>

        <div className="flex items-center gap-2 pt-1">
          <input
            type="number"
            min={1}
            max={480}
            value={customSleepMins}
            onChange={(e) => setCustomSleepMins(e.target.value)}
            placeholder="自定义分钟（如 20）"
            className="flex-1 px-3.5 py-2.5 rounded-xl bg-white/8 border border-white/15 text-xs text-white placeholder-white/40 outline-none focus:border-sky-400"
          />
          <button
            type="button"
            onClick={() => {
              const n = Math.round(Number(customSleepMins));
              if (!Number.isFinite(n) || n < 1 || n > 480) {
                showToast('请输入 1 ~ 480 之间的分钟数');
                return;
              }
              setSleepTimerMinutes(n);
              setCustomSleepMins('');
              showToast(`已设置 ${n} 分钟后定时关闭`);
              closeSheet();
            }}
            className="px-4 py-2.5 rounded-xl liquid-glass-pill text-xs font-semibold text-white tap-spring-sm shrink-0"
          >
            确定
          </button>
        </div>
      </div>
    );
  } else if (activeSheet === 'webdavConfig') {
    title = 'WebDAV 脱敏同步配置';
    body = (
      <div className="space-y-2.5">
        <div className="p-3 rounded-[18px] bg-sky-400/10 border border-sky-300/25 text-[11px] text-sky-100/90">
          ✦ 仅同步混合歌单、最近播放与 LX 音源脚本列表，强制过滤平台 Cookie 与账号密码。
        </div>
        <input
          type="text"
          value={davUrl}
          onChange={(e) => setDavUrl(e.target.value)}
          placeholder="WebDAV 地址（如 https://dav.jianguoyun.com/dav）"
          className="w-full px-3.5 py-2.5 rounded-2xl bg-white/8 border border-white/15 text-xs text-white placeholder-white/40 outline-none"
        />
        <div className="grid grid-cols-2 gap-2">
          <input
            type="text"
            value={davUser}
            onChange={(e) => setDavUser(e.target.value)}
            placeholder="账号"
            className="px-3.5 py-2.5 rounded-2xl bg-white/8 border border-white/15 text-xs text-white placeholder-white/40 outline-none"
          />
          <input
            type="password"
            value={davPass}
            onChange={(e) => setDavPass(e.target.value)}
            placeholder="应用密码"
            className="px-3.5 py-2.5 rounded-2xl bg-white/8 border border-white/15 text-xs text-white placeholder-white/40 outline-none"
          />
        </div>
        <input
          type="text"
          value={davPath}
          onChange={(e) => setDavPath(e.target.value)}
          placeholder="远程同步路径（默认 /TAMusic/sync.json）"
          className="w-full px-3.5 py-2.5 rounded-2xl bg-white/8 border border-white/15 text-xs text-white placeholder-white/40 outline-none"
        />
        <button
          disabled={davSyncing}
          onClick={handleSaveAndSyncWebDav}
          className="w-full py-3 rounded-2xl liquid-glass-pill text-xs font-semibold text-sky-200 tap-spring disabled:opacity-50"
        >
          {davSyncing ? '正在双向合并同步...' : '保存并立即脱敏同步'}
        </button>
      </div>
    );
  } else if (activeSheet === 'more') {
    const isBiliCurrent = currentTrack.platform === 'BL';
    const dlQualities: DownloadQuality[] = ['128k', '320k', 'FLAC', 'Hi-Res'];
    title = currentTrack.title;
    body = (
      <div className="divide-y divide-white/10">
        <button
          onClick={() => openSheet('quickSource')}
          className="w-full px-3.5 py-2.5 flex items-center gap-2.5 text-[12.5px] font-semibold text-emerald-300 hover:bg-white/8 transition text-left tap-spring-sm"
        >
          <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <path strokeLinecap="round" strokeLinejoin="round" d="M13 2L3 14h7l-1 8 10-12h-7l1-8z" />
          </svg>
          <span>切换解析音源</span>
        </button>
        <div>
          <button
            onClick={async () => {
              if (isBiliCurrent) {
                closeSheet();
                showToast(`开始下载「${currentTrack.title}」(320k)`, {
                  label: '查看进度',
                  onClick: () => openSheet('downloads'),
                });
                const res = await downloadTrackOffline(currentTrack, '320k');
                showToast(
                  res.message,
                  res.ok ? { label: '下载管理', onClick: () => openSheet('downloads') } : null
                );
                return;
              }
              setDlQualityOpen((v) => !v);
            }}
            className="w-full px-3.5 py-2.5 flex items-center justify-between gap-2 text-[12.5px] font-medium text-white/90 hover:bg-white/8 transition text-left tap-spring-sm"
          >
            <span className="flex items-center gap-2.5 min-w-0">
              <svg className="w-4 h-4 shrink-0 text-white/70" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <path strokeLinecap="round" strokeLinejoin="round" d="M12 4v11m0 0l-4-4m4 4l4-4M5 19h14" />
              </svg>
              <span className="truncate">
                {isBiliCurrent ? '离线下载 (320k)' : `离线下载 (${downloadQuality})`}
              </span>
            </span>
            {!isBiliCurrent && (
              <span className="text-[10px] text-sky-300 shrink-0">{dlQualityOpen ? '收起' : '选音质'}</span>
            )}
          </button>
          {!isBiliCurrent && dlQualityOpen && (
            <div className="px-3 pb-2.5 pt-0.5 grid grid-cols-2 gap-1.5">
              {dlQualities.map((q) => (
                <button
                  key={q}
                  type="button"
                  onClick={async () => {
                    setDownloadQuality(q);
                    closeSheet();
                    showToast(`开始下载「${currentTrack.title}」(${q})`, {
                      label: '查看进度',
                      onClick: () => openSheet('downloads'),
                    });
                    const res = await downloadTrackOffline(currentTrack, q);
                    showToast(
                      res.message,
                      res.ok ? { label: '下载管理', onClick: () => openSheet('downloads') } : null
                    );
                  }}
                  className={`py-1.5 px-2 rounded-xl text-[11px] font-semibold border tap-spring-sm ${
                    downloadQuality === q
                      ? 'bg-sky-500/25 border-sky-400/55 text-sky-200'
                      : 'bg-white/6 border-white/15 text-white/80'
                  }`}
                >
                  {q}
                </button>
              ))}
            </div>
          )}
        </div>
        <button
          onClick={async () => {
            closeSheet();
            const lyrics = await loadLyricsForTrack({ ...currentTrack, lyrics: undefined });
            if (lyrics.length) {
              updateCurrentTrackMeta({ lyrics });
              showToast(`已重新匹配 ${lyrics.length} 行同步歌词`);
            } else {
              showToast('当前曲目暂无更多在线歌词');
            }
          }}
          className="w-full px-3.5 py-2.5 flex items-center gap-2.5 text-[12.5px] font-medium text-white/90 hover:bg-white/8 transition text-left tap-spring-sm"
        >
          <svg className="w-4 h-4 shrink-0 text-white/70" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <path strokeLinecap="round" strokeLinejoin="round" d="M4 6h16M4 12h10M4 18h14" />
          </svg>
          <span>重新匹配歌词</span>
        </button>
        <button
          onClick={() => openSheet('lyricPoster')}
          className="w-full px-3.5 py-2.5 flex items-center gap-2.5 text-[12.5px] font-medium text-sky-200 hover:bg-white/8 transition text-left tap-spring-sm"
        >
          <svg className="w-4 h-4 shrink-0 text-sky-300" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <rect x="4" y="3" width="16" height="18" rx="2.5" />
            <path strokeLinecap="round" strokeLinejoin="round" d="M8 8h8M8 12h6M8 16h4" />
          </svg>
          <span>生成歌词海报</span>
        </button>
        <button
          onClick={() => {
            toggleVinylMode();
            closeSheet();
            showToast('已切换封面 / 黑胶唱盘形态');
          }}
          className="w-full px-3.5 py-2.5 flex items-center gap-2.5 text-[12.5px] font-medium text-white/90 hover:bg-white/8 transition text-left tap-spring-sm"
        >
          <svg className="w-4 h-4 shrink-0 text-white/70" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <circle cx="12" cy="12" r="9" />
            <circle cx="12" cy="12" r="2.5" />
          </svg>
          <span>切换黑胶 / 封面</span>
        </button>
        <button
          onClick={() => openAddToPlaylist([currentTrack])}
          className="w-full px-3.5 py-2.5 flex items-center gap-2.5 text-[12.5px] font-medium text-white/90 hover:bg-white/8 transition text-left tap-spring-sm"
        >
          <svg className="w-4 h-4 shrink-0 text-white/70" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <path strokeLinecap="round" strokeLinejoin="round" d="M12 5v14M5 12h14" />
          </svg>
          <span>添加到歌单</span>
        </button>
        <button
          onClick={() => openSheet('sleepTimer')}
          className="w-full px-3.5 py-2.5 flex items-center justify-between gap-2.5 text-[12.5px] font-medium text-white/90 hover:bg-white/8 transition text-left tap-spring-sm"
        >
          <span className="flex items-center gap-2.5">
            <svg className="w-4 h-4 shrink-0 text-amber-300/90" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <circle cx="12" cy="12" r="9" />
              <path strokeLinecap="round" strokeLinejoin="round" d="M12 7v5l3 2" />
            </svg>
            <span>定时关闭</span>
          </span>
          {(sleepTimerAfterTrack || (sleepTimerEndAt && sleepTimerEndAt > sleepNowTick)) && (
            <span className="text-[10.5px] font-mono text-amber-300">
              {sleepTimerAfterTrack
                ? '播完本首'
                : `${Math.max(1, Math.ceil(((sleepTimerEndAt || 0) - sleepNowTick) / 60000))}m`}
            </span>
          )}
        </button>
        <button
          onClick={() => openSheet('stageWallpaper')}
          className="w-full px-3.5 py-2.5 flex items-center gap-2.5 text-[12.5px] font-medium text-white/90 hover:bg-white/8 transition text-left tap-spring-sm"
        >
          <svg className="w-4 h-4 shrink-0 text-white/70" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <rect x="3" y="4" width="18" height="16" rx="2" />
            <circle cx="8.5" cy="9.5" r="1.5" />
            <path strokeLinecap="round" strokeLinejoin="round" d="M21 15l-5-5L5 20" />
          </svg>
          <span>舞台独立壁纸</span>
        </button>
      </div>
    );
  } else if (activeSheet === 'fullHistory') {
    const historyTracks = history
      .slice(0, 300)
      .map((item) => item.trackSnapshot || findTrackById(item.trackId))
      .filter((x): x is NonNullable<typeof x> => Boolean(x));
    title = `全部最近播放 (${Math.min(history.length, 300)} / 300)`;
    body = history.slice(0, 300).map((item, idx) => {
      const t = item.trackSnapshot || findTrackById(item.trackId);
      if (!t) return null;
      return (
        <div
          key={`${item.trackId}_${idx}`}
          onClick={() => {
            void audioEngine.playTrack(t, historyTracks.length ? historyTracks : queue, true);
            closeSheet();
          }}
          className="p-2.5 rounded-[18px] bg-white/6 border border-white/10 flex items-center gap-3 tap-spring"
        >
          <div className="w-10 h-10 rounded-xl overflow-hidden shrink-0">
            <ArtCover colors={t.colors} coverUrl={t.coverUrl} seed={idx + 1} />
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-[13px] font-semibold truncate">{t.title}</div>
            <div className="text-[10.5px] text-white/55 truncate">
              {t.artist} · {t.platform}
            </div>
          </div>
          <div className="text-right shrink-0">
            <div className="text-[10.5px] text-white/75">{formatRelativeTime(item.playedAt)}</div>
            <div className="text-[9px] text-emerald-300">
              {item.scrobbled ? `已打点 ${item.progressPct}%` : '播放中'}
            </div>
          </div>
        </div>
      );
    });
  } else if (activeSheet === 'stageWallpaper') {
    title = '舞台歌词壁纸自定义';
    const modes: Array<{ id: 'aurora' | 'coverBlur' | 'syncGlobal' | 'custom'; name: string; desc: string }> = [
      { id: 'aurora', name: '动态极光', desc: '随当前歌曲主色流动' },
      { id: 'coverBlur', name: '专辑封面虚化', desc: '全屏通透封面光晕' },
      { id: 'syncGlobal', name: '跟随软件壁纸', desc: '与全局背景保持统一' },
      { id: 'custom', name: '独立自定义图片', desc: '上传本地专属舞台图' },
    ];
    body = (
      <>
        <div className="grid grid-cols-2 gap-2">
          {modes.map((m) => (
            <button
              key={m.id}
              onClick={() => {
                if (m.id === 'custom') {
                  onTriggerStageWpUpload();
                } else {
                  setStageWpMode(m.id);
                  showToast(`歌词舞台壁纸已切至「${m.name}」`);
                }
              }}
              className={`p-3 rounded-[20px] text-left ${
                stageWpMode === m.id ? 'bg-fuchsia-500/20 border border-fuchsia-300/55' : 'bg-white/6 border border-white/12'
              } tap-spring`}
            >
              <div className="text-[12.5px] font-semibold text-white">{m.name}</div>
              <div className="text-[10px] text-white/55 mt-0.5">{m.desc}</div>
            </button>
          ))}
        </div>

        <div className="space-y-1.5 pt-1">
          <div className="text-[11px] text-white/60 px-1">或选择精选舞台壁纸</div>
          <div className="flex gap-2 overflow-x-auto no-scrollbar pb-1">
            {WALLPAPER_PRESETS.filter((p) => p.id !== 'aurora').map((p) => (
              <button
                key={p.id}
                onClick={() => {
                  setStageWpPresetId(p.id);
                  showToast(`歌词舞台壁纸：${p.name}`);
                }}
                className={`shrink-0 w-20 h-14 rounded-2xl border ${
                  stageWpMode === 'preset' && stageWpPresetId === p.id
                    ? 'border-fuchsia-300 ring-2 ring-fuchsia-400/40'
                    : 'border-white/20'
                } relative overflow-hidden tap-spring-sm`}
                style={{ background: p.css }}
              >
                <span className="absolute bottom-1 left-1.5 text-[9.5px] font-semibold text-white drop-shadow">
                  {p.name}
                </span>
              </button>
            ))}
          </div>
        </div>

        <div className="p-3 rounded-[20px] bg-white/6 border border-white/12 space-y-2.5">
          <div className="space-y-1">
            <div className="flex justify-between text-[11px] text-white/75">
              <span>舞台壁纸虚化</span>
              <span className="font-mono text-white">{stageWpBlur}px</span>
            </div>
            <input
              type="range"
              min="0"
              max="36"
              value={stageWpBlur}
              onChange={(e) => setStageWpBlur(Number(e.target.value))}
              className="w-full liquid-slider"
            />
          </div>
          <div className="space-y-1">
            <div className="flex justify-between text-[11px] text-white/75">
              <span>舞台压暗度 (突出逐字歌词)</span>
              <span className="font-mono text-white">{stageWpDim}%</span>
            </div>
            <input
              type="range"
              min="0"
              max="80"
              value={stageWpDim}
              onChange={(e) => setStageWpDim(Number(e.target.value))}
              className="w-full liquid-slider"
            />
          </div>
        </div>
      </>
    );
  } else if (activeSheet === 'trackMenu' && activeTrackMenuTrack) {
    const t = activeTrackMenuTrack;
    title = `${t.title} · ${t.artist}`;
    body = (
      <div className="divide-y divide-white/10">
        <button
          onClick={() => {
            insertNextInQueue(t);
            closeSheet();
            showToast(`已将「${t.title}」设为下一首播放`);
          }}
          className="w-full px-3.5 py-2.5 flex items-center gap-2.5 text-[12.5px] font-medium text-white/90 hover:bg-white/8 transition text-left tap-spring-sm"
        >
          <svg className="w-4 h-4 shrink-0 text-white/70" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <path strokeLinecap="round" strokeLinejoin="round" d="M5 5l9 7-9 7V5zm13 0v14" />
          </svg>
          <span>下一首播放</span>
        </button>
        <button
          onClick={() => openAddToPlaylist([t])}
          className="w-full px-3.5 py-2.5 flex items-center gap-2.5 text-[12.5px] font-medium text-white/90 hover:bg-white/8 transition text-left tap-spring-sm"
        >
          <svg className="w-4 h-4 shrink-0 text-white/70" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <path strokeLinecap="round" strokeLinejoin="round" d="M12 5v14M5 12h14" />
          </svg>
          <span>添加到歌单</span>
        </button>
        <button
          onClick={() => openSheet('quickSource')}
          className="w-full px-3.5 py-2.5 flex items-center gap-2.5 text-[12.5px] font-semibold text-emerald-300 hover:bg-white/8 transition text-left tap-spring-sm"
        >
          <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <path strokeLinecap="round" strokeLinejoin="round" d="M13 2L3 14h7l-1 8 10-12h-7l1-8z" />
          </svg>
          <span>切换解析音源</span>
        </button>
        <div>
          <button
            onClick={async () => {
              if (t.platform === 'BL') {
                closeSheet();
                showToast(`开始下载「${t.title}」(320k)`, {
                  label: '查看进度',
                  onClick: () => openSheet('downloads'),
                });
                const res = await downloadTrackOffline(t, '320k');
                showToast(
                  res.message,
                  res.ok ? { label: '下载管理', onClick: () => openSheet('downloads') } : null
                );
                return;
              }
              setDlQualityOpen((v) => !v);
            }}
            className="w-full px-3.5 py-2.5 flex items-center justify-between gap-2 text-[12.5px] font-medium text-white/90 hover:bg-white/8 transition text-left tap-spring-sm"
          >
            <span className="flex items-center gap-2.5 min-w-0">
              <svg className="w-4 h-4 shrink-0 text-white/70" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <path strokeLinecap="round" strokeLinejoin="round" d="M12 4v11m0 0l-4-4m4 4l4-4M5 19h14" />
              </svg>
              <span className="truncate">
                {t.platform === 'BL' ? '离线下载 (320k · B站固定)' : `离线下载 (${downloadQuality})`}
              </span>
            </span>
            {t.platform !== 'BL' && (
              <span className="text-[10px] text-sky-300 shrink-0">{dlQualityOpen ? '收起' : '选音质'}</span>
            )}
          </button>
          {t.platform !== 'BL' && dlQualityOpen && (
            <div className="px-3.5 pb-2.5 pt-0.5 grid grid-cols-4 gap-1.5">
              {(['128k', '320k', 'FLAC', 'Hi-Res'] as DownloadQuality[]).map((q) => (
                <button
                  key={q}
                  type="button"
                  onClick={async () => {
                    setDownloadQuality(q);
                    closeSheet();
                    showToast(`开始下载「${t.title}」(${q})`, {
                      label: '查看进度',
                      onClick: () => openSheet('downloads'),
                    });
                    const res = await downloadTrackOffline(t, q);
                    showToast(
                      res.message,
                      res.ok ? { label: '下载管理', onClick: () => openSheet('downloads') } : null
                    );
                  }}
                  className={`py-1.5 px-1 rounded-xl text-[10.5px] font-semibold border tap-spring-sm ${
                    downloadQuality === q
                      ? 'bg-sky-500/25 border-sky-400/55 text-sky-200'
                      : 'bg-white/6 border-white/15 text-white/80'
                  }`}
                >
                  {q}
                </button>
              ))}
            </div>
          )}
        </div>
        <button
          onClick={() => {
            void audioEngine.playTrack(t, queue, true);
            setFullPlayerOpen(true);
            setLyricView(true);
            closeSheet();
          }}
          className="w-full px-3.5 py-2.5 flex items-center gap-2.5 text-[12.5px] font-semibold text-sky-300 hover:bg-white/8 transition text-left tap-spring-sm"
        >
          <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" fill="currentColor">
            <path d="M8 5v14l11-7z" />
          </svg>
          <span>进入歌词舞台</span>
        </button>
      </div>
    );
  } else if (activeSheet === 'localAuth') {
    title = currentLocalUser ? '本地账号管理' : '本地账号登录 · 注册';
    body = (
      <>
        {currentLocalUser && (
          <div className="p-3.5 rounded-[22px] bg-emerald-500/12 border border-emerald-400/35 space-y-2.5">
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="text-[13px] font-bold text-white truncate">
                  当前已登录：{currentLocalUser.displayName}
                </div>
                <div className="text-[10.5px] text-emerald-200/85 font-mono mt-0.5">
                  @{currentLocalUser.username} · ID {currentLocalUser.uid}
                </div>
              </div>
              <button
                onClick={() => {
                  logoutLocal();
                  showToast('已退出当前本地账号');
                }}
                className="px-3 py-1.5 rounded-full bg-rose-500/20 border border-rose-400/35 text-[11px] font-semibold text-rose-200 tap-spring-sm shrink-0"
              >
                退出登录
              </button>
            </div>
            <div className="p-2.5 rounded-xl bg-white/5 border border-white/10 space-y-2">
              <div className="flex items-center justify-between text-[11px]">
                <span className="text-white/75 font-medium">自建多端同步服务（可选）</span>
                <span className={customSyncUrlSaved ? 'text-emerald-300 text-[10px]' : 'text-white/45 text-[10px]'}>
                  {customSyncUrlSaved ? '已配置自建地址' : '纯离线模式'}
                </span>
              </div>
              <div className="flex gap-1.5">
                <input
                  type="text"
                  value={customSyncUrlInput}
                  onChange={(e) => setCustomSyncUrlInput(e.target.value)}
                  placeholder="留空为纯离线；如需同步请填自建 API 地址"
                  style={{ color: '#ffffff' }}
                  className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg bg-slate-900/90 border border-white/20 text-[11px] text-white placeholder-white/40 outline-none focus:border-sky-400"
                />
                <button
                  type="button"
                  onClick={() => {
                    const saved = setCustomCloudSyncUrl(customSyncUrlInput);
                    setCustomSyncUrlInput(saved);
                    setCustomSyncUrlSaved(saved);
                    showToast(saved ? '已保存自建同步服务器地址' : '已清空同步地址，当前为纯离线模式');
                  }}
                  className="px-2.5 py-1.5 rounded-lg bg-white/15 border border-white/20 text-[11px] font-semibold text-white shrink-0 tap-spring-sm"
                >
                  保存
                </button>
              </div>
              {customSyncUrlSaved ? (
                <button
                  type="button"
                  onClick={async () => {
                    showToast('正在同步到自建服务器...');
                    const res = await syncCurrentAccountWithCloud();
                    showToast(res.ok ? '同步完成 · 红心与歌单已更新' : res.message || '同步失败');
                  }}
                  className="w-full py-2 rounded-xl bg-sky-500/20 border border-sky-400/40 text-[11.5px] font-semibold text-sky-200 tap-spring-sm"
                >
                  立即同步到自建服务器
                </button>
              ) : (
                <div className="text-[10px] text-white/50 text-center">
                  当前为纯离线版 · 所有歌单、红心与资料仅保存在本机
                </div>
              )}
            </div>
          </div>
        )}

        <div className="p-1 rounded-full bg-white/8 border border-white/15 flex items-center gap-1">
          <button
            onClick={() => setAuthTab('login')}
            className={`flex-1 py-1.5 rounded-full text-[12px] transition ${
              authTab === 'login' ? 'bg-white/22 font-semibold text-white' : 'text-white/65 font-medium'
            }`}
          >
            登录已有账号
          </button>
          <button
            onClick={() => setAuthTab('register')}
            className={`flex-1 py-1.5 rounded-full text-[12px] transition ${
              authTab === 'register' ? 'bg-white/22 font-semibold text-white' : 'text-white/65 font-medium'
            }`}
          >
            注册新账号
          </button>
        </div>

        <div className="space-y-2.5">
          <div>
            <label className="text-[11px] text-white/65 block mb-1">本地账号（不可重复）</label>
            <input
              type="text"
              value={authUser}
              onChange={(e) => setAuthUser(e.target.value)}
              placeholder="输入 2~24 位账号名（如 3148056106）"
              style={{ color: '#ffffff' }}
              className="w-full px-3.5 py-2.5 rounded-xl bg-slate-900/90 border border-white/25 text-[13px] text-white placeholder-white/45 outline-none focus:border-sky-400"
            />
          </div>

          {authTab === 'register' && (
            <div>
              <label className="text-[11px] text-white/65 block mb-1">显示昵称（选填）</label>
              <input
                type="text"
                value={authNick}
                onChange={(e) => setAuthNick(e.target.value)}
                placeholder="留空则默认与账号相同"
                style={{ color: '#ffffff' }}
                className="w-full px-3.5 py-2.5 rounded-xl bg-slate-900/90 border border-white/25 text-[13px] text-white placeholder-white/45 outline-none focus:border-sky-400"
              />
            </div>
          )}

          <div>
            <label className="text-[11px] text-white/65 block mb-1">密码</label>
            <input
              type="password"
              value={authPass}
              onChange={(e) => setAuthPass(e.target.value)}
              placeholder={authTab === 'register' ? '设置至少 4 位密码' : '输入账号密码'}
              style={{ color: '#ffffff' }}
              className="w-full px-3.5 py-2.5 rounded-xl bg-slate-900/90 border border-white/25 text-[13px] text-white placeholder-white/45 outline-none focus:border-sky-400"
            />
          </div>

          {authTab === 'register' && (
            <div>
              <label className="text-[11px] text-white/65 block mb-1">确认密码</label>
              <input
                type="password"
                value={authPassConfirm}
                onChange={(e) => setAuthPassConfirm(e.target.value)}
                placeholder="再次输入密码"
                style={{ color: '#ffffff' }}
                className="w-full px-3.5 py-2.5 rounded-xl bg-slate-900/90 border border-white/25 text-[13px] text-white placeholder-white/45 outline-none focus:border-sky-400"
              />
            </div>
          )}

          <button
            onClick={async () => {
              if (authTab === 'register') {
                if (authPass !== authPassConfirm) {
                  showToast('两次输入的密码不一致');
                  return;
                }
                const res = await registerWithCloudCheck(authUser, authPass, authNick);
                showToast(res.message);
                if (res.ok) {
                  setAuthUser('');
                  setAuthPass('');
                  setAuthPassConfirm('');
                  setAuthNick('');
                  closeSheet();
                }
              } else {
                const res = await loginWithCloudFallback(authUser, authPass);
                showToast(res.message);
                if (res.ok) {
                  setAuthPass('');
                  closeSheet();
                }
              }
            }}
            className="w-full py-2.5 rounded-2xl liquid-glass-pill text-xs font-semibold text-white tap-spring"
          >
            {authTab === 'register' ? '完成注册并记住登录状态' : '立即登录并同步数据'}
          </button>

          <div className="text-[10.5px] text-white/45 text-center leading-relaxed">
            所有账号与资料仅缓存在本机 IndexedDB，重启自动保持登录（当前已注册 {localAccounts.length} 个本地账号）
          </div>
        </div>
      </>
    );
  } else if (activeSheet === 'editProfile') {
    title = '编辑资料';
    const LAYOUTS: Array<{ id: ProfileLayoutMode; label: string }> = [
      { id: 'compact', label: '紧凑' },
      { id: 'centered', label: '居中' },
      { id: 'minimal', label: '极简' },
      { id: 'vinyl', label: '唱片' },
    ];
    const VIS_ITEMS: Array<{ key: keyof ProfileVisibility; label: string }> = [
      { key: 'showAvatar', label: '显示头像' },
      { key: 'showName', label: '显示名字' },
      { key: 'showId', label: '显示 ID' },
      { key: 'showTitle', label: '显示听歌称号（如循环大师）' },
      { key: 'showBio', label: '显示本命歌手 / 单曲循环与签名' },
      { key: 'showQuickActions', label: '显示快捷按钮' },
      { key: 'showStats', label: '显示时长 / 天数 / 歌单' },
      { key: 'showHistory', label: '显示最近听过' },
    ];

    body = (
      <>
        <input
          ref={avatarInputRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={async (e) => {
            const f = e.target.files?.[0];
            if (!f) return;
            try {
              const url = await compressImageToDataUrl(f, 320);
              setEditAvatar(url);
              showToast('头像已选取，点击底部保存生效');
            } catch {
              showToast('头像读取失败');
            }
            e.target.value = '';
          }}
        />
        <input
          ref={cardBgInputRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={async (e) => {
            const f = e.target.files?.[0];
            if (!f) return;
            try {
              const url = await compressImageToDataUrl(f, 960);
              setEditCardBg(url);
              showToast('卡片背景已选取，点击底部保存生效');
            } catch {
              showToast('背景图读取失败');
            }
            e.target.value = '';
          }}
        />

        {/* Avatar & Name */}
        <div className="p-3.5 rounded-[22px] bg-white/8 border border-white/15 space-y-3">
          <div className="flex items-center gap-3">
            <div
              onClick={() => avatarInputRef.current?.click()}
              className="w-16 h-16 rounded-full border-2 border-white/35 overflow-hidden bg-slate-900 flex items-center justify-center shrink-0 cursor-pointer tap-spring-sm"
            >
              {editAvatar ? (
                <img src={editAvatar} alt="头像预览" className="w-full h-full object-cover" />
              ) : (
                <span className="text-sm font-bold text-white/75">{(editName || 'TA').slice(0, 2)}</span>
              )}
            </div>
            <div className="flex-1 min-w-0 space-y-1.5">
              <div className="flex gap-1.5">
                <button
                  onClick={() => avatarInputRef.current?.click()}
                  className="px-3 py-1.5 rounded-full liquid-glass-pill text-[11px] font-semibold text-white tap-spring-sm"
                >
                  更换头像照片
                </button>
                {editAvatar && (
                  <button
                    onClick={() => setEditAvatar(undefined)}
                    className="px-2.5 py-1.5 rounded-full bg-white/10 text-[10.5px] text-rose-200 tap-spring-sm"
                  >
                    清除
                  </button>
                )}
              </div>
              <div className="text-[10px] text-white/45">照片自动压缩并缓存在本机，离线永久显示</div>
            </div>
          </div>

          <div className="space-y-2">
            <input
              type="text"
              value={editName}
              onChange={(e) => setEditName(e.target.value)}
              placeholder="输入主页显示名称"
              style={{ color: '#ffffff' }}
              className="w-full px-3.5 py-2.5 rounded-xl bg-slate-900/90 border border-white/25 text-[13px] text-white placeholder-white/45 outline-none focus:border-sky-400"
            />
            <input
              type="text"
              value={editBio}
              onChange={(e) => setEditBio(e.target.value)}
              placeholder="个性签名（本命歌手与单曲循环由系统自动识别）"
              style={{ color: '#ffffff' }}
              className="w-full px-3.5 py-2.5 rounded-xl bg-slate-900/90 border border-white/25 text-[12.5px] text-white placeholder-white/45 outline-none focus:border-sky-400"
            />
          </div>
        </div>

        {/* Card Background */}
        <div className="p-3.5 rounded-[22px] bg-white/8 border border-white/15 space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="text-[12.5px] font-semibold text-white">卡片背景</span>
            {editCardBg && (
              <button
                onClick={() => setEditCardBg(undefined)}
                className="text-[11px] text-rose-300 font-medium"
              >
                恢复默认极光
              </button>
            )}
          </div>
          {editCardBg && (
            <div className="h-24 rounded-2xl overflow-hidden border border-white/20">
              <img src={editCardBg} alt="卡片背景预览" className="w-full h-full object-cover" />
            </div>
          )}
          <button
            onClick={() => cardBgInputRef.current?.click()}
            className="w-full py-2.5 rounded-xl bg-white/10 border border-white/20 text-[12px] font-medium text-rose-200 tap-spring-sm"
          >
            🖼 点击选择照片作为主页卡片背景
          </button>
        </div>

        {/* Layout & Visibility Switches */}
        <div className="p-3.5 rounded-[22px] bg-white/8 border border-white/15 space-y-3">
          <div className="text-[12.5px] font-semibold text-white">主页排版与显示</div>
          <div className="grid grid-cols-4 gap-1.5 p-1 rounded-full bg-white/6 border border-white/12">
            {LAYOUTS.map((l) => (
              <button
                key={l.id}
                onClick={() => setEditLayout(l.id)}
                className={`py-1.5 rounded-full text-[11px] transition ${
                  editLayout === l.id ? 'bg-white/22 font-semibold text-white' : 'text-white/65'
                }`}
              >
                {l.label}
              </button>
            ))}
          </div>

          <div className="divide-y divide-white/8">
            {VIS_ITEMS.map((item) => {
              const checked = editVis[item.key];
              return (
                <div key={item.key} className="py-2.5 flex items-center justify-between gap-2">
                  <span className="text-[12px] text-white/85">{item.label}</span>
                  <button
                    onClick={() => setEditVis((prev) => ({ ...prev, [item.key]: !prev[item.key] }))}
                    className={`w-10 h-[22px] rounded-full p-0.5 transition-colors border shrink-0 ${
                      checked ? 'bg-rose-500/85 border-rose-300/50' : 'bg-white/15 border-white/20'
                    }`}
                  >
                    <div
                      className="w-4 h-4 rounded-full bg-white shadow transition-transform duration-200"
                      style={{ transform: checked ? 'translateX(18px)' : 'translateX(0)' }}
                    />
                  </button>
                </div>
              );
            })}
          </div>
        </div>

        <button
          onClick={() => {
            updateCurrentProfile({
              displayName: editName.trim() || currentLocalUser?.username || 'TAMusic 乐迷',
              bio: editBio.trim(),
              avatarDataUrl: editAvatar,
              cardBgDataUrl: editCardBg,
              layout: editLayout,
              visibility: editVis,
            });
            listenTogether.syncLobbyIdentity();
            closeSheet();
            showToast('个人主页资料已保存到本地');
          }}
          className="w-full py-3 rounded-2xl liquid-glass-pill text-xs font-semibold text-white tap-spring"
        >
          保存资料
        </button>
      </>
    );
  } else if (activeSheet === 'listenTogether') {
    title = lt.connected ? `一起听 · 房间 ${lt.roomCode}` : '一起听 · 实时同步房间';
    const PERM_SWITCHES: Array<{ key: keyof RoomPermissions; label: string; group: 'host' | 'member' }> = [
      { key: 'hostCanSwitchTrack', label: '房主可切歌（关闭防误触）', group: 'host' },
      { key: 'hostCanSwitchPlaylist', label: '房主可切歌单（关闭防误触）', group: 'host' },
      { key: 'memberCanSwitchTrack', label: '成员可切歌', group: 'member' },
      { key: 'memberCanSwitchPlaylist', label: '成员可切歌单', group: 'member' },
      { key: 'memberCanControlPlayback', label: '成员可暂停与拖动进度条', group: 'member' },
    ];

    const recentPartners = Object.values(lt.coListenStats || {})
      .sort((a, b) => b.lastAt - a.lastAt)
      .slice(0, 8);

    const recentInviteBlock = recentPartners.length > 0 ? (
      <div className="p-3 rounded-[22px] bg-white/6 border border-white/12 space-y-2">
        <div className="flex items-center justify-between px-0.5">
          <span className="text-[11.5px] font-semibold text-white/85">最近一起听过的人 · 一键邀请</span>
          <span className="text-[10px] text-white/45">
            {lt.lobbyConnected ? '大厅已连通' : '大厅连接中...'}
          </span>
        </div>
        <div className="space-y-1.5 max-h-40 overflow-y-auto no-scrollbar">
          {recentPartners.map((partner) => {
            const online = listenTogether.isPartnerOnline(partner);
            const inRoom = listenTogether.isPartnerInCurrentRoom(partner);
            const displayName = lt.getPartnerDisplayName({
              key: partner.key,
              uid: partner.partnerUid,
              name: partner.partnerName,
            });
            return (
              <div
                key={partner.key}
                className="px-2.5 py-2 rounded-[16px] bg-white/6 border border-white/10 flex items-center justify-between gap-2"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <div className="relative w-8 h-8 rounded-full bg-gradient-to-br from-sky-400 to-indigo-500 flex items-center justify-center text-[11px] font-bold text-white shrink-0">
                    {displayName.slice(0, 1)}
                    <span
                      className={`absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full border border-slate-900 ${
                        inRoom || online ? 'bg-emerald-400 shadow-[0_0_6px_#34d399]' : 'bg-slate-400/70'
                      }`}
                    />
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className="text-[12px] font-semibold text-white truncate">{displayName}</span>
                      <button
                        type="button"
                        onClick={() =>
                          lt.openRemarkEditor({
                            key: partner.key,
                            uid: partner.partnerUid,
                            name: partner.partnerName,
                          })
                        }
                        aria-label="修改备注"
                        title="修改备注"
                        className="px-1.5 py-0.5 rounded-full bg-white/10 border border-white/15 text-[9.5px] text-white/70 hover:text-white tap-spring-sm shrink-0"
                      >
                        ✎
                      </button>
                    </div>
                    <div className="text-[9.5px] text-white/50">
                      {inRoom
                        ? '已在当前房间内'
                        : online
                        ? '当前在线 · 点击直邀进房'
                        : '当前离线 · 点邀请将自动建房'}
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  disabled={inRoom}
                  onClick={() => listenTogether.invitePartner(partner)}
                  className={`px-3 py-1.5 rounded-full text-[10.5px] font-semibold shrink-0 border ${
                    inRoom
                      ? 'bg-emerald-500/15 border-emerald-400/35 text-emerald-300 opacity-85 cursor-default'
                      : online
                      ? 'bg-emerald-500/25 border-emerald-400/50 text-emerald-200 tap-spring-sm'
                      : 'bg-white/10 border-white/20 text-white/80 tap-spring-sm'
                  }`}
                >
                  {inRoom ? '已在房间' : '一键邀请'}
                </button>
              </div>
            );
          })}
        </div>
      </div>
    ) : null;

    body = lt.connected ? (
      <>
        {/* Connected Room Header */}
        <div className="p-3.5 rounded-[22px] bg-emerald-500/12 border border-emerald-400/35 flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="w-2 h-2 rounded-full bg-emerald-400 shadow-[0_0_8px_#34d399]" />
              <span className="text-[14px] font-bold font-mono text-white">房间码 {lt.roomCode}</span>
              <span className="px-1.5 py-0.5 rounded bg-white/15 text-[9.5px] font-semibold text-emerald-200">
                {lt.isHost ? '你是房主' : '房间成员'}
              </span>
            </div>
            <div className="text-[10.5px] text-white/65 mt-1 truncate">
              {lt.queueOwnerName
                ? `当前歌单由「${lt.getPartnerDisplayName({ name: lt.queueOwnerName })}」接管 · 共 ${lt.sharedQueueIds.length} 首`
                : '任意一方点歌即可接管房间歌单'}
            </div>
          </div>
          <div className="flex gap-1.5 shrink-0">
            <button
              onClick={() => {
                if (navigator.clipboard) void navigator.clipboard.writeText(lt.roomCode).catch(() => {});
                showToast(`已复制 6 位房间码：${lt.roomCode}`);
              }}
              className="px-2.5 py-1.5 rounded-full bg-white/12 border border-white/20 text-[11px] text-white tap-spring-sm"
            >
              复制
            </button>
            <button
              onClick={() => listenTogether.disconnect()}
              className="px-2.5 py-1.5 rounded-full bg-rose-500/20 border border-rose-400/35 text-[11px] font-semibold text-rose-200 tap-spring-sm"
            >
              退出
            </button>
          </div>
        </div>

        {/* Segmented Tabs: Separate Chat, Members/Invite, and Permissions for effortless chatting */}
        <div className="grid grid-cols-3 gap-1 p-1 rounded-full bg-white/8 border border-white/15 text-[11.5px]">
          {(
            [
              { id: 'chat', label: '实时聊天' },
              { id: 'members', label: `成员 (${lt.members.length})` },
              { id: 'perms', label: '房间权限' },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setLtRoomTab(t.id)}
              className={`py-1.5 rounded-full transition ${
                ltRoomTab === t.id
                  ? 'bg-white/22 font-semibold text-white shadow'
                  : 'font-medium text-white/65'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {/* Tab 1: Live Room Chat & Quick Reactions */}
        {ltRoomTab === 'chat' && (
          <div className="p-3 rounded-[22px] bg-white/6 border border-white/12 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="text-[11.5px] font-semibold text-white/85">房间互动弹幕</span>
                <button
                  type="button"
                  onClick={() => {
                    lt.toggleDanmaku();
                    showToast(lt.danmakuEnabled ? '已关闭全屏弹幕飘屏' : '已开启全屏弹幕飘屏，点击弹幕可快速回复');
                  }}
                  className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border transition-colors tap-spring-sm ${
                    lt.danmakuEnabled
                      ? 'bg-sky-500/20 border-sky-400/45 text-sky-300'
                      : 'bg-white/10 border-white/20 text-white/55'
                  }`}
                >
                  飘屏: {lt.danmakuEnabled ? '开' : '关'}
                </button>
              </div>
              <div className="flex gap-1">
                {['❤️', '🔥', '😭', '✨'].map((emoji) => (
                  <button
                    key={emoji}
                    onClick={() => listenTogether.emitChat(emoji)}
                    className="w-7 h-7 rounded-full bg-white/10 text-xs flex items-center justify-center tap-spring-sm"
                  >
                    {emoji}
                  </button>
                ))}
              </div>
            </div>
            <div className="max-h-56 min-h-[120px] overflow-y-auto no-scrollbar space-y-1.5 px-0.5">
              {lt.chatMessages.length === 0 ? (
                <div className="text-[11px] text-white/45 py-8 text-center">发一句弹幕或表情给房间里的 TA 吧</div>
              ) : (
                lt.chatMessages.map((c) => {
                  const selfMember = lt.members.find((m) => m.clientId === lt.clientId);
                  const isOwnMsg = Boolean(selfMember && c.isHost === lt.isHost && c.sender === selfMember.name);
                  const senderLabel = isOwnMsg ? c.sender : lt.getPartnerDisplayName({ name: c.sender });
                  return (
                    <div key={c.id} className="text-[12px] text-white/90 leading-relaxed">
                      <span className={c.isHost ? 'text-amber-300 font-semibold' : 'text-sky-300 font-semibold'}>
                        {senderLabel}：
                      </span>
                      <span>{c.text}</span>
                    </div>
                  );
                })
              )}
            </div>
            <div className="flex gap-1.5">
              <input
                type="text"
                value={ltChatText}
                onChange={(e) => setLtChatText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && ltChatText.trim()) {
                    listenTogether.emitChat(ltChatText);
                    setLtChatText('');
                  }
                }}
                placeholder="发送实时互动消息..."
                style={{ color: '#ffffff' }}
                className="flex-1 min-w-0 px-3.5 py-2.5 rounded-full bg-slate-900/90 border border-white/25 text-xs text-white placeholder-white/45 outline-none focus:border-sky-400"
              />
              <button
                onClick={() => {
                  if (!ltChatText.trim()) return;
                  listenTogether.emitChat(ltChatText);
                  setLtChatText('');
                }}
                className="px-4 py-2.5 rounded-full liquid-glass-pill text-xs font-semibold text-white tap-spring-sm shrink-0"
              >
                发送
              </button>
            </div>
          </div>
        )}

        {/* Tab 2: Online Members & Recent Partners 1-Click Invite */}
        {ltRoomTab === 'members' && (
          <>
            <div className="p-3 rounded-[20px] bg-white/6 border border-white/12 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold text-white/75">当前房间在线成员 ({lt.members.length})</span>
                <span className="text-[9.5px] text-white/45">点击好友可设备注</span>
              </div>
              <div className="flex gap-2 overflow-x-auto no-scrollbar">
                {lt.members.map((m) => {
                  const isSelf = m.clientId === lt.clientId;
                  const memberDisplayName = isSelf
                    ? m.name
                    : lt.getPartnerDisplayName({ uid: m.uid, name: m.name });
                  return (
                    <button
                      key={m.clientId}
                      type="button"
                      disabled={isSelf}
                      onClick={() => {
                        if (!isSelf) {
                          lt.openRemarkEditor({ uid: m.uid, name: m.name });
                        }
                      }}
                      className={`shrink-0 px-2.5 py-1.5 rounded-full bg-white/10 border border-white/15 flex items-center gap-1.5 text-[11px] ${
                        isSelf ? 'cursor-default' : 'tap-spring-sm'
                      }`}
                    >
                      <span className="w-5 h-5 rounded-full bg-gradient-to-br from-indigo-400 to-fuchsia-400 flex items-center justify-center text-[9px] font-bold text-white overflow-hidden">
                        {m.avatar ? (
                          <img src={m.avatar} alt={memberDisplayName} className="w-full h-full object-cover" />
                        ) : (
                          memberDisplayName.slice(0, 1)
                        )}
                      </span>
                      <span className="text-white/90 font-medium">{memberDisplayName}</span>
                      {m.isHost && <span className="text-[9px] text-amber-300 font-bold">房主</span>}
                      {!isSelf && <span className="text-[9px] text-white/50">✎</span>}
                    </button>
                  );
                })}
              </div>
            </div>
            {recentInviteBlock}
          </>
        )}

        {/* Tab 3: 5 Independent Permission Switches */}
        {ltRoomTab === 'perms' && (
          <div className="p-3.5 rounded-[22px] bg-white/8 border border-white/15 space-y-1.5">
            <div className="flex items-center justify-between pb-1">
              <span className="text-[12.5px] font-semibold text-white">切歌与防误触权限</span>
              <span className="text-[10px] text-white/50">{lt.isHost ? '房主可实时开关' : '由房主控制'}</span>
            </div>
            <div className="divide-y divide-white/8">
              {PERM_SWITCHES.map((item) => {
                const checked = lt.permissions[item.key];
                return (
                  <div key={item.key} className="py-2.5 flex items-center justify-between gap-2">
                    <span className="text-[12px] text-white/85">{item.label}</span>
                    <button
                      disabled={!lt.isHost}
                      onClick={() => listenTogether.emitUpdatePermissions({ [item.key]: !checked })}
                      className={`w-10 h-[22px] rounded-full p-0.5 transition-colors border shrink-0 disabled:opacity-60 ${
                        checked ? 'bg-emerald-400/80 border-emerald-300/50' : 'bg-white/15 border-white/20'
                      }`}
                    >
                      <div
                        className="w-4 h-4 rounded-full bg-white shadow transition-transform duration-200"
                        style={{ transform: checked ? 'translateX(18px)' : 'translateX(0)' }}
                      />
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </>
    ) : (
      <>
        {/* Self-hosted Listen Together Server URL (Required in Open-Source Offline Edition) */}
        <div className="p-3.5 rounded-[22px] bg-white/6 border border-white/12 space-y-2">
          <div className="flex items-center justify-between">
            <label className="text-[11.5px] font-medium text-white/85">自建一起听服务器链接</label>
            <span className={lt.workerUrl ? 'text-[10px] text-emerald-300' : 'text-[10px] text-amber-300'}>
              {lt.workerUrl ? '已配置' : '未配置（纯离线）'}
            </span>
          </div>
          <div className="flex gap-2">
            <input
              type="text"
              value={ltServerDraft ?? lt.workerUrl}
              onChange={(e) => setLtServerDraft(e.target.value)}
              placeholder="填入你自建的一起听服务地址（https://...）"
              style={{ color: '#ffffff' }}
              className="flex-1 min-w-0 px-3 py-2 rounded-xl bg-slate-900/90 border border-white/25 text-[12px] text-white placeholder-white/40 outline-none focus:border-sky-400"
            />
            <button
              type="button"
              onClick={() => {
                const raw = (ltServerDraft ?? lt.workerUrl).trim();
                lt.setWorkerUrl(raw);
                setLtServerDraft(null);
                if (raw) {
                  listenTogether.connectLobby();
                  showToast('已保存一起听服务器地址');
                } else {
                  showToast('已清空服务器地址，恢复纯离线状态');
                }
              }}
              className="px-3.5 py-2 rounded-xl liquid-glass-pill text-xs font-semibold text-white tap-spring-sm shrink-0"
            >
              保存
            </button>
          </div>
          {!lt.workerUrl && (
            <div className="text-[10.5px] text-white/50">
              开源离线版默认不连接任何远程服务器；如需使用一起听，请先填写你自建的服务链接。
            </div>
          )}
        </div>

        {/* Recent Partners 1-Click Invite (auto-creates room & sends live popup) */}
        {recentInviteBlock}

        {/* Create Room */}
        <button
          disabled={lt.connecting}
          onClick={() => {
            if (!lt.workerUrl) {
              showToast('请先填写并保存你自建的一起听服务器链接');
              return;
            }
            audioEngine.unlockForUserGesture();
            const code = generateRoomCode();
            if (navigator.clipboard) void navigator.clipboard.writeText(code).catch(() => {});
            listenTogether.connect(code);
          }}
          className="w-full py-3 rounded-2xl liquid-glass-pill text-xs font-semibold text-emerald-200 tap-spring disabled:opacity-50"
        >
          {lt.connecting ? '正在连接房间...' : '✦ 创建一起听房间（自动生成 6 位口令）'}
        </button>

        {/* Join Room */}
        <div className="p-3.5 rounded-[22px] bg-white/6 border border-white/12 space-y-2">
          <label className="text-[11.5px] font-medium text-white/80 block">或输入好友的 6 位房间码加入</label>
          <div className="flex gap-2">
            <input
              type="text"
              value={ltJoinCode}
              onChange={(e) => setLtJoinCode(e.target.value.toUpperCase())}
              placeholder="输入 6 位房间码（如 728419）"
              style={{ color: '#ffffff' }}
              className="flex-1 min-w-0 px-3.5 py-2.5 rounded-xl bg-slate-900/90 border border-white/25 text-[13px] font-mono tracking-widest text-white placeholder-white/45 outline-none focus:border-sky-400"
            />
            <button
              disabled={lt.connecting}
              onClick={() => {
                if (!lt.workerUrl) {
                  showToast('请先填写并保存你自建的一起听服务器链接');
                  return;
                }
                audioEngine.unlockForUserGesture();
                listenTogether.connect(ltJoinCode);
              }}
              className="px-4 py-2.5 rounded-xl liquid-glass-pill text-xs font-semibold text-white tap-spring-sm shrink-0 disabled:opacity-50"
            >
              加入
            </button>
          </div>
        </div>
      </>
    );
  }

  const isPlayerMorePopover = activeSheet === 'more';
  const isTrackMenuPopup = activeSheet === 'trackMenu' && Boolean(activeTrackMenuTrack);
  const isAddToPlaylistPopup = activeSheet === 'addToPlaylist';

  if (isLandscapeRotatedSheet) {
    const isCompactMenu =
      activeSheet === 'more' || activeSheet === 'sleepTimer' || activeSheet === 'addToPlaylist';
    return (
      <div
        style={{
          position: 'fixed',
          left: '50%',
          top: '50%',
          width: '100dvh',
          height: '100vw',
          transform: 'translate(-50%, -50%) rotate(90deg)',
          zIndex: 78,
        }}
        className="stage-dark-scope overflow-hidden flex items-center justify-center"
      >
        <div onClick={closeSheet} className="absolute inset-0 bg-black/58 backdrop-blur-sm" />
        <div
          onClick={(e) => e.stopPropagation()}
          className={
            isCompactMenu
              ? 'relative z-10 w-[min(340px,62%)] max-h-[86%] rounded-[24px] stage-dark-scope liquid-glass-dark flex flex-col overflow-hidden'
              : 'absolute inset-x-0 bottom-0 z-10 mx-auto w-[min(540px,86%)] max-h-[88%] rounded-t-[26px] stage-dark-scope liquid-glass-dark border-b-0 flex flex-col overflow-hidden'
          }
        >
          {!isCompactMenu && (
            <div className="flex justify-center pt-2.5 pb-1 shrink-0">
              <div className="w-10 h-1 rounded-full bg-white/25" />
            </div>
          )}
          <div className={`px-4 ${isCompactMenu ? 'py-2.5' : 'pb-2.5'} flex items-center justify-between border-b border-white/12 shrink-0`}>
            <h3 className="text-[14px] font-bold text-white truncate pr-2">
              {title || currentTrack.title}
            </h3>
            <button
              type="button"
              onClick={closeSheet}
              className="px-2.5 py-1 rounded-full bg-white/10 text-[11.5px] font-medium text-white/80 hover:text-white shrink-0 tap-spring-sm"
            >
              完成
            </button>
          </div>
          <div
            ref={rotatedSheetBodyRef}
            {...rotatedSheetScrollHandlers}
            style={{ touchAction: 'none' }}
            className={`${isCompactMenu ? 'p-2' : 'p-4 space-y-2.5'} overflow-y-auto no-scrollbar flex-1`}
          >
            {body}
          </div>
        </div>
      </div>
    );
  }

  if (isAddToPlaylistPopup) {
    return (
      <div
        ref={addPlaylistPopupRef}
        style={{
          left: '50%',
          top: creatingPlaylistInline ? '36%' : '50%',
          maxHeight: 'min(62dvh, 440px)',
          transformOrigin: 'center center',
          opacity: floatingVisible ? 1 : 0,
          transform: floatingVisible
            ? 'translate(-50%, -50%) scale(1)'
            : 'translate(-50%, -46%) scale(0.92)',
          transition:
            'opacity 170ms cubic-bezier(0.22, 1, 0.36, 1), transform 170ms cubic-bezier(0.22, 1, 0.36, 1), top 180ms ease',
          pointerEvents: floatingClosing ? 'none' : 'auto',
        }}
        className="fixed z-[65] w-[min(324px,calc(100vw-32px))] rounded-[24px] liquid-glass-dark border border-white/20 shadow-2xl flex flex-col overflow-hidden"
      >
        <div className="px-4 py-3 border-b border-white/10 flex items-center justify-between gap-2 shrink-0">
          <span className="text-[13.5px] font-bold truncate">{title}</span>
          <button
            type="button"
            onClick={dismissFloatingPopup}
            className="w-6 h-6 rounded-full bg-white/10 flex items-center justify-center text-[10.5px] text-white/65 hover:text-white shrink-0 tap-spring-sm"
            aria-label="关闭"
          >
            ✕
          </button>
        </div>
        <div className="p-3 overflow-y-auto no-scrollbar space-y-2">{body}</div>
      </div>
    );
  }

  if (isPlayerMorePopover) {
    return (
      <div
        ref={morePopupRef}
        style={{
          top: 'calc(62px + var(--safe-top))',
          right: '16px',
          transformOrigin: 'top right',
          opacity: floatingVisible ? 1 : 0,
          transform: floatingVisible ? 'scale(1) translateY(0)' : 'scale(0.92) translateY(-6px)',
          transition: 'opacity 170ms cubic-bezier(0.22, 1, 0.36, 1), transform 170ms cubic-bezier(0.22, 1, 0.36, 1)',
          pointerEvents: floatingClosing ? 'none' : 'auto',
        }}
        className="stage-dark-scope fixed z-[65] w-[224px] rounded-[22px] liquid-glass-dark border border-white/20 shadow-2xl overflow-hidden"
      >
        <div className="px-3.5 py-2.5 border-b border-white/10 flex items-center justify-between gap-2">
          <span className="text-[11.5px] font-semibold text-white/75 truncate">{currentTrack.title}</span>
          <button
            type="button"
            onClick={dismissFloatingPopup}
            className="text-[11px] text-white/50 hover:text-white shrink-0"
            aria-label="关闭"
          >
            ✕
          </button>
        </div>
        <div>{body}</div>
      </div>
    );
  }

  if (isTrackMenuPopup && activeTrackMenuTrack) {
    const t = activeTrackMenuTrack;
    return (
      <div
        ref={trackPopupRef}
        style={{
          left: `${trackPopupPos.left}px`,
          top: `${trackPopupPos.top}px`,
          maxHeight: 'calc(100dvh - 96px)',
          transformOrigin: trackPopupPos.flipUp ? 'bottom right' : 'top right',
          opacity: floatingVisible ? 1 : 0,
          transform: floatingVisible
            ? 'scale(1) translateY(0)'
            : `scale(0.92) translateY(${trackPopupPos.flipUp ? '6px' : '-6px'})`,
          transition: 'opacity 170ms cubic-bezier(0.22, 1, 0.36, 1), transform 170ms cubic-bezier(0.22, 1, 0.36, 1)',
          pointerEvents: floatingClosing ? 'none' : 'auto',
        }}
        className="fixed z-[65] w-[256px] rounded-[24px] liquid-glass-dark border border-white/20 shadow-2xl overflow-y-auto no-scrollbar"
      >
        <div className="px-3.5 py-2.5 border-b border-white/10 flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-[9px] overflow-hidden border border-white/20 shrink-0">
            <ArtCover colors={t.colors} coverUrl={t.coverUrl} seed={7} />
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-[12.5px] font-bold truncate leading-tight">{t.title}</div>
            <div className="text-[10px] text-white/55 truncate mt-0.5">{t.artist}</div>
          </div>
          <button
            type="button"
            onClick={dismissFloatingPopup}
            className="w-6 h-6 rounded-full bg-white/10 flex items-center justify-center text-[10.5px] text-white/65 hover:text-white shrink-0 tap-spring-sm"
            aria-label="关闭"
          >
            ✕
          </button>
        </div>
        <div className="py-0.5">{body}</div>
      </div>
    );
  }

  return (
    <>
      <div
        onClick={closeSheet}
        className={`glass-sheet-backdrop ${activeSheet ? 'open' : ''}`}
      />
      <div className={`glass-sheet liquid-glass-dark ${activeSheet ? 'open' : ''}`}>
        <div className="flex justify-center pt-3 pb-2">
          <div className="w-10 h-1 rounded-full bg-white/25" />
        </div>
        <div className="px-5 pb-3 flex items-center justify-between border-b border-white/10">
          <h3 className="text-[15px] font-bold truncate pr-2">{title}</h3>
          <button onClick={closeSheet} className="text-xs text-white/60 hover:text-white px-2 py-1 shrink-0">
            完成
          </button>
        </div>
        <div className="p-4 overflow-y-auto no-scrollbar flex-1 space-y-2.5">{body}</div>
      </div>
    </>
  );
};
