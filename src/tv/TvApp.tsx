import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { App as CapApp } from '@capacitor/app';
import QRCode from 'qrcode';
import { useShallow } from 'zustand/react/shallow';
import {
  Disc3,
  Heart,
  ListMusic,
  LogIn,
  Music2,
  Pause,
  Play,
  Radio,
  Repeat,
  Repeat1,
  Search,
  Shuffle,
  SkipBack,
  SkipForward,
  User,
} from 'lucide-react';
import { usePlayerStore } from '../store/usePlayerStore';
import { useSourceStore } from '../store/useSourceStore';
import { useLibraryStore } from '../store/useLibraryStore';
import { useLocalAuthStore } from '../store/useLocalAuthStore';
import { loginWithCloudFallback, syncCurrentAccountWithCloud } from '../core/cloudSync';
import { audioEngine } from '../core/audioEngine';
import { loadLxScriptIntoSandbox } from '../core/lxSandbox';
import {
  aggregateSearch,
  keepAlivePlatformSessions,
  loadDiscoveryTracks,
  syncBdAccountData,
  syncKgAccountData,
  syncTxAccountData,
  syncWyAccountData,
} from '../core/providers';
import { createWyQrKey, checkWyQrStatus, fetchWyLyrics, fetchWyPlaylistTracks, searchWy, verifyWyCookie } from '../core/providers/wyProvider';
import { createTxQrCode, checkTxQrStatus, fetchTxPlaylistTracks } from '../core/providers/txProvider';
import { createKgQrKey, checkKgQrStatus, fetchKgLyrics, fetchKgPlaylistTracks, searchKg } from '../core/providers/kgProvider';
import { createBdQrKey, checkBdQrStatus, fetchBdPlaylistTracks } from '../core/providers/bdProvider';
import { BILI_MAX_SINGLE_PART_SEC, expandBiliTrackIfMultiPart } from '../core/providers/biliProvider';
import {
  cleanTitleForLyricSearch,
  getCustomLyricBinding,
  saveCustomLyricBinding,
  saveCustomLyricOffset,
} from '../core/customLyrics';
import {
  getManualBatchProbeSnapshot,
  maybeStartAutoSourceProbe,
  startManualBatchProbe,
  stopManualBatchProbe,
  subscribeManualBatchProbe,
  type ManualBatchProbeSnapshot,
} from '../core/sourceProbe';
import { APP_NAME, APP_VERSION, formatTime } from '../core/presets';
import { importLxSourcesFromFiles } from '../core/zipSourceImporter';
import { unifiedHttp } from '../core/httpClient';
import { TV_VINYL_MATERIALS, TvColoredVinylView } from './TvColoredVinylView';
import type { MixedPlaylist, UnifiedTrack } from '../types/music';
import type { OfficialPlatformId } from '../types/source';

type TvTab = 'discover' | 'search' | 'playlists' | 'account' | 'login' | 'sources';
type FocusZone = 'nav' | 'content' | 'player';

const NAV_ITEMS: { id: TvTab; label: string }[] = [
  { id: 'discover', label: '热歌推荐' },
  { id: 'search', label: '搜索歌曲' },
  { id: 'playlists', label: '我的歌单' },
  { id: 'account', label: '云端账号' },
  { id: 'login', label: '平台登录' },
  { id: 'sources', label: '音源切换' },
];

// Isolated progress bar: subscribes to currentTime so TvApp NEVER re-renders 4-10x/sec during playback!
const TvBottomProgress: React.FC = React.memo(() => {
  const { currentTime, duration } = usePlayerStore(
    useShallow((s) => ({ currentTime: s.currentTime, duration: s.duration }))
  );
  const pct = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;
  return (
    <div style={{ width: '100%', maxWidth: 520, display: 'flex', alignItems: 'center', gap: 10 }}>
      <span style={{ fontSize: 11, color: '#64748b', width: 38, textAlign: 'right' }}>{formatTime(currentTime)}</span>
      <div style={{ flex: 1, height: 4, borderRadius: 99, background: '#e2e8f0', overflow: 'hidden' }}>
        <div style={{ width: `${pct}%`, height: '100%', background: '#e11d48' }} />
      </div>
      <span style={{ fontSize: 11, color: '#64748b', width: 38 }}>{formatTime(duration)}</span>
    </div>
  );
});

const TvLyricsProgressBar: React.FC = React.memo(() => {
  const { currentTime, duration } = usePlayerStore(
    useShallow((s) => ({ currentTime: s.currentTime, duration: s.duration }))
  );
  const pct = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;
  return (
    <div style={{ width: '100%', marginTop: 22, display: 'flex', alignItems: 'center', gap: 10 }}>
      <span style={{ fontSize: 12, color: '#64748b' }}>{formatTime(currentTime)}</span>
      <div style={{ flex: 1, height: 5, borderRadius: 99, background: '#cbd5e1', overflow: 'hidden' }}>
        <div style={{ width: `${pct}%`, height: '100%', background: '#e11d48' }} />
      </div>
      <span style={{ fontSize: 12, color: '#64748b' }}>{formatTime(duration)}</span>
    </div>
  );
});

const TvLyricsScrollPane: React.FC<{ lyrics: { t: number; text: string }[]; offsetSec: number }> = React.memo(
  ({ lyrics, offsetSec }) => {
    const currentTime = usePlayerStore((s) => s.currentTime);
    const activeIdx = useMemo(() => {
      const effectiveTime = currentTime + offsetSec;
      let idx = -1;
      for (let i = 0; i < lyrics.length; i += 1) {
        if (effectiveTime >= lyrics[i].t) idx = i;
        else break;
      }
      return idx;
    }, [lyrics, currentTime, offsetSec]);

    if (lyrics.length === 0) {
      return <div style={{ fontSize: 24, color: '#64748b' }}>纯音乐或暂无歌词（可按「搜改歌词」手动匹配）</div>;
    }
    const start = Math.max(0, activeIdx - 3);
    const end = Math.max(7, activeIdx + 5);
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
        {lyrics.slice(start, end).map((line, i) => {
          const realIdx = start + i;
          const isAct = realIdx === activeIdx;
          return (
            <div
              key={`${line.t}_${realIdx}`}
              style={{
                fontSize: isAct ? 30 : 20,
                fontWeight: isAct ? 700 : 400,
                color: isAct ? '#0f172a' : 'rgba(15,23,42,0.36)',
                lineHeight: 1.45,
              }}
            >
              {line.text}
            </div>
          );
        })}
      </div>
    );
  }
);

function getWindowRange(total: number, focusIdx: number, windowSize = 14): { start: number; end: number } {
  if (total <= windowSize) return { start: 0, end: total };
  const half = Math.floor(windowSize / 2);
  const start = Math.max(0, Math.min(focusIdx - half, total - windowSize));
  return { start, end: Math.min(total, start + windowSize) };
}

const HOT_SEARCH_TAGS = ['周杰伦', '薛之谦', '毛不易', '陈奕迅', '林俊杰', '邓紫棋', '粤语经典', '抖音热歌'];

const SEARCH_PLATFORMS: { id: string; label: string }[] = [
  { id: 'WY', label: '网易' },
  { id: 'TX', label: 'QQ' },
  { id: 'KG', label: '酷狗' },
  { id: 'KW', label: '酷我' },
  { id: 'MG', label: '咪咕' },
  { id: 'BL', label: 'B站' },
  { id: 'ALL', label: '全部' },
];

const PLATFORMS: { id: OfficialPlatformId; name: string; color: string; desc: string }[] = [
  { id: 'wy', name: '网易云音乐', color: '#ef4444', desc: '手机网易云 App 扫码同步歌单与红心' },
  { id: 'tx', name: 'QQ 音乐', color: '#22c55e', desc: '手机 QQ 扫码同步 QQ 音乐歌单' },
  { id: 'kg', name: '酷狗音乐', color: '#3b82f6', desc: '手机酷狗 App 扫码同步红心与歌单' },
  { id: 'bd', name: '波点音乐', color: '#eab308', desc: '手机波点 App 扫码同步歌单' },
];

const PLATFORM_LABEL: Record<string, string> = {
  WY: '网易',
  TX: 'QQ',
  KG: '酷狗',
  BD: '波点',
  KW: '酷我',
  MG: '咪咕',
  BL: 'B站',
};

export const TvApp: React.FC = () => {
  const {
    queue,
    currentIndex,
    isPlaying,
    isResolving,
    playMode,
    cyclePlayMode,
    toastMessage,
    toastVisible,
    showToast,
  } = usePlayerStore(
    useShallow((s) => ({
      queue: s.queue,
      currentIndex: s.currentIndex,
      isPlaying: s.isPlaying,
      isResolving: s.isResolving,
      playMode: s.playMode,
      cyclePlayMode: s.cyclePlayMode,
      toastMessage: s.toastMessage,
      toastVisible: s.toastVisible,
      showToast: s.showToast,
    }))
  );

  const {
    lxSources,
    sourceProbes,
    accounts,
    activeSourceMode,
    activeOfficialId,
    hydrate: hydrateSources,
    getActiveLxSource,
    activateLxSource,
    loginPlatform,
    logoutPlatform,
  } = useSourceStore(
    useShallow((s) => ({
      lxSources: s.lxSources,
      sourceProbes: s.sourceProbes,
      accounts: s.accounts,
      activeSourceMode: s.activeSourceMode,
      activeOfficialId: s.activeOfficialId,
      hydrate: s.hydrate,
      getActiveLxSource: s.getActiveLxSource,
      activateLxSource: s.activateLxSource,
      loginPlatform: s.loginPlatform,
      logoutPlatform: s.logoutPlatform,
    }))
  );

  const {
    tracks: homeTracks,
    likedTrackIds,
    playlists: customPlaylists,
    platformPlaylists,
    playlistTracksMap,
    syncedTracksMap,
    searchHistory,
    hydrate: hydrateLibrary,
    setHomeTracks,
    setPlaylistTracksCache,
    addSearchHistory,
    clearSearchHistory,
  } = useLibraryStore(
    useShallow((s) => ({
      tracks: s.tracks,
      likedTrackIds: s.likedTrackIds,
      playlists: s.playlists,
      platformPlaylists: s.platformPlaylists,
      playlistTracksMap: s.playlistTracksMap,
      syncedTracksMap: s.syncedTracksMap,
      searchHistory: s.searchHistory,
      hydrate: s.hydrate,
      setHomeTracks: s.setHomeTracks,
      setPlaylistTracksCache: s.setPlaylistTracksCache,
      addSearchHistory: s.addSearchHistory,
      clearSearchHistory: s.clearSearchHistory,
    }))
  );
  const tvSearchHistory = useMemo(() => (searchHistory || []).slice(0, 8), [searchHistory]);

  const {
    currentUsername: localUsername,
    accounts: localAccounts,
    hydrate: hydrateLocalAuth,
    logout: logoutLocalAuth,
  } = useLocalAuthStore(
    useShallow((s) => ({
      currentUsername: s.currentUsername,
      accounts: s.accounts,
      hydrate: s.hydrate,
      logout: s.logout,
    }))
  );
  const currentLocalAcc = useMemo(
    () => (localUsername ? localAccounts.find((a) => a.username.toLowerCase() === localUsername.toLowerCase()) || null : null),
    [localUsername, localAccounts]
  );
  const [cloudSyncing, setCloudSyncing] = useState(false);

  // Navigation & pure state-driven focus (O(1), zero DOM scanning!)
  const [tab, setTab] = useState<TvTab>('discover');
  const [zone, setZone] = useState<FocusZone>('nav');
  const [navIdx, setNavIdx] = useState(0);
  const [contentIdx, setContentIdx] = useState(0);
  const [playerIdx, setPlayerIdx] = useState(2); // Play/Pause by default

  // Sub-views
  const [lyricsOpen, setLyricsOpen] = useState(false);
  const [tvStageStyle, setTvStageStyle] = useState<'vinyl' | 'classic'>(() => {
    try {
      const saved = localStorage.getItem('tamusic_tv_stage_style_v1');
      if (saved === 'classic' || saved === 'vinyl') return saved;
    } catch {}
    return 'vinyl';
  });
  const [vinylMaterialIdx, setVinylMaterialIdx] = useState<number>(() => {
    try {
      const n = Number(localStorage.getItem('tamusic_tv_vinyl_mat_v1') || '0');
      if (Number.isFinite(n) && n >= 0) return n % TV_VINYL_MATERIALS.length;
    } catch {}
    return 0;
  });
  const [lyricsBarIdx, setLyricsBarIdx] = useState(1); // Classic: 0..6 | Vinyl: 0..7
  const [lyricOffsetSec, setLyricOffsetSec] = useState(0);
  const [lyricModalOpen, setLyricModalOpen] = useState(false);
  const [lyricModalIdx, setLyricModalIdx] = useState(0);
  const [lyricSearchQuery, setLyricSearchQuery] = useState('');
  const [lyricCandidates, setLyricCandidates] = useState<UnifiedTrack[]>([]);
  const [lyricSearching, setLyricSearching] = useState(false);
  const lyricLastTrackIdRef = useRef<string>('');
  const lyricModalListRef = useRef<HTMLDivElement | null>(null);
  const [openPlaylist, setOpenPlaylist] = useState<MixedPlaylist | null>(null);
  const [openPlaylistTracks, setOpenPlaylistTracks] = useState<UnifiedTrack[]>([]);
  const [playlistFilter, setPlaylistFilter] = useState('');
  const [loadingPlaylist, setLoadingPlaylist] = useState(false);

  const filteredPlaylistTracks = useMemo(() => {
    const q = playlistFilter.trim().toLowerCase();
    if (!q) return openPlaylistTracks;
    return openPlaylistTracks.filter(
      (t) =>
        (t.title || '').toLowerCase().includes(q) ||
        (t.artist || '').toLowerCase().includes(q) ||
        (t.album || '').toLowerCase().includes(q)
    );
  }, [openPlaylistTracks, playlistFilter]);

  // Search state (parallel multi-platform + infinite pagination per platform)
  const [searchText, setSearchText] = useState('');
  const [searchPlatform, setSearchPlatform] = useState<string>('WY');
  const [searchByPlatform, setSearchByPlatform] = useState<Record<string, UnifiedTrack[]>>({});
  const [searchPageByPlatform, setSearchPageByPlatform] = useState<Record<string, number>>({});
  const [searchHasMoreByPlatform, setSearchHasMoreByPlatform] = useState<Record<string, boolean>>({});
  const [searching, setSearching] = useState(false);
  const [loadingMoreSearch, setLoadingMoreSearch] = useState(false);
  const searchSeqRef = useRef(0);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const searchCounts = useMemo(() => {
    const wy = (searchByPlatform.WY || []).length;
    const tx = (searchByPlatform.TX || []).length;
    const kg = (searchByPlatform.KG || []).length;
    const kw = (searchByPlatform.KW || []).length;
    const mg = (searchByPlatform.MG || []).length;
    const bl = (searchByPlatform.BL || []).length;
    return { WY: wy, TX: tx, KG: kg, KW: kw, MG: mg, BL: bl, ALL: wy + tx + kg + kw + mg + bl } as Record<string, number>;
  }, [searchByPlatform]);

  const hasMoreForPlatform = useCallback(
    (plat: string): boolean => {
      if (plat === 'ALL') {
        return ['WY', 'TX', 'KG', 'KW', 'MG', 'BL'].some((k) => Boolean(searchHasMoreByPlatform[k]));
      }
      return Boolean(searchHasMoreByPlatform[plat]);
    },
    [searchHasMoreByPlatform]
  );

  const searchResults = useMemo(() => {
    if (searchPlatform === 'ALL') {
      const groups = ['WY', 'TX', 'KG', 'KW', 'MG', 'BL'].map((k) => searchByPlatform[k] || []);
      const interleaved: UnifiedTrack[] = [];
      const maxLen = Math.max(0, ...groups.map((g) => g.length));
      for (let i = 0; i < maxLen; i += 1) {
        for (const g of groups) {
          if (g[i]) interleaved.push(g[i]);
        }
      }
      return interleaved;
    }
    return searchByPlatform[searchPlatform] || [];
  }, [searchByPlatform, searchPlatform]);

  // QR Login modal state
  const [qrPlatform, setQrPlatform] = useState<OfficialPlatformId | null>(null);
  const [qrImage, setQrImage] = useState('');
  const [qrStatus, setQrStatus] = useState('');
  const qrTimerRef = useRef<number | null>(null);

  // Batch source probe state (identical to Mobile: background-safe, zero UI jank)
  const [probeSnap, setProbeSnap] = useState<ManualBatchProbeSnapshot>(() => getManualBatchProbeSnapshot());
  const [tvImportStatus, setTvImportStatus] = useState('');
  const tvSourceFileRef = useRef<HTMLInputElement | null>(null);
  const tvUrlImportActiveRef = useRef(false);

  const importTvSourceFromUrl = useCallback(
    async (rawUrl: string) => {
      const url = String(rawUrl || '').trim();
      if (!/^https?:\/\//i.test(url)) {
        showToast('请输入以 http:// 或 https:// 开头的音源链接');
        return;
      }
      setTvImportStatus('正在下载在线音源...');
      try {
        const isZipUrl = /\.zip(\?|$)/i.test(url);
        const res = await unifiedHttp({
          url,
          method: 'GET',
          timeout: 20000,
          responseType: isZipUrl ? 'arraybuffer' : 'text',
        });
        if (isZipUrl) {
          const b64 = typeof res.data === 'string' ? res.data : '';
          if (!b64) throw new Error('压缩包下载为空');
          const bin = atob(b64);
          const bytes = new Uint8Array(bin.length);
          for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
          const file = new File([bytes], 'tv_remote_sources.zip', { type: 'application/zip' });
          const summary = await importLxSourcesFromFiles([file], (p) => {
            setTvImportStatus(`正在导入 (${p.done}/${p.total}) ${p.label || ''}`);
          });
          setTvImportStatus('');
          if (summary.imported + summary.updated > 0) {
            const activeSrc = useSourceStore.getState().getActiveLxSource();
            if (activeSrc) void loadLxScriptIntoSandbox(activeSrc);
            showToast(`成功导入 ${summary.imported} 个新音源（更新 ${summary.updated} 个）`);
          } else {
            showToast('压缩包内未找到有效 .js 音源脚本');
          }
        } else {
          const code = typeof res.data === 'string' ? res.data.trim() : '';
          if (code.length < 30) throw new Error('脚本内容过短或下载失败');
          const fallbackName = url.split('/').pop()?.split('?')[0]?.replace(/\.js$/i, '') || '在线音源';
          const file = new File([code], `${fallbackName}.js`, { type: 'text/javascript' });
          const summary = await importLxSourcesFromFiles([file]);
          setTvImportStatus('');
          if (summary.imported + summary.updated > 0) {
            const activeSrc = useSourceStore.getState().getActiveLxSource();
            if (activeSrc) void loadLxScriptIntoSandbox(activeSrc);
            showToast(`已导入在线音源：${summary.firstActivatedName || fallbackName}`);
          } else {
            showToast('音源脚本解析失败');
          }
        }
      } catch (err) {
        setTvImportStatus('');
        showToast(err instanceof Error ? `导入失败：${err.message}` : '在线音源下载失败，请检查链接');
      }
    },
    [showToast]
  );

  const handleTvLocalSourceFiles = useCallback(
    async (e: React.ChangeEvent<HTMLInputElement>) => {
      const files = e.target.files;
      if (!files || files.length === 0) return;
      setTvImportStatus('正在读取本地音源文件...');
      try {
        const summary = await importLxSourcesFromFiles(files, (p) => {
          setTvImportStatus(`正在导入 (${p.done}/${p.total}) ${p.label || ''}`);
        });
        setTvImportStatus('');
        if (summary.imported + summary.updated > 0) {
          const activeSrc = useSourceStore.getState().getActiveLxSource();
          if (activeSrc) void loadLxScriptIntoSandbox(activeSrc);
          showToast(`导入成功：新增 ${summary.imported} 个，更新 ${summary.updated} 个`);
        } else {
          showToast('未识别到有效 .js / .zip 音源脚本');
        }
      } catch (err) {
        setTvImportStatus('');
        showToast(err instanceof Error ? err.message : '导入失败，请直接选择 .js 或标准 .zip 文件');
      } finally {
        e.target.value = '';
      }
    },
    [showToast]
  );

  const triggerTvUrlImport = useCallback(() => {
    const nb = (window as unknown as { __tvNativeBridge?: { promptSearch?: (s: string) => void } }).__tvNativeBridge;
    if (nb?.promptSearch) {
      tvUrlImportActiveRef.current = true;
      nb.promptSearch('https://');
    } else {
      const typed = window.prompt('输入在线音源 .js 或 .zip 链接', 'https://');
      if (typed && typed.trim()) void importTvSourceFromUrl(typed.trim());
    }
  }, [importTvSourceFromUrl]);

  useEffect(() => {
    return subscribeManualBatchProbe(setProbeSnap);
  }, []);

  // Track active refs for native key handler
  const listScrollRef = useRef<HTMLDivElement | null>(null);

  const currentTrack = queue[currentIndex] || queue[0];

  // Sync saved per-track lyric offset when switching tracks (reset cached lyric search only when song changes)
  useEffect(() => {
    const tid = currentTrack?.id || '';
    if (!tid) return;
    if (lyricLastTrackIdRef.current !== tid) {
      lyricLastTrackIdRef.current = tid;
      setLyricSearchQuery('');
      setLyricCandidates([]);
      setLyricModalIdx(0);
    }
    let alive = true;
    void getCustomLyricBinding(tid).then((binding) => {
      if (alive) setLyricOffsetSec(binding?.offsetSec || 0);
    });
    return () => {
      alive = false;
    };
  }, [currentTrack?.id]);

  const adjustLyricOffset = useCallback(
    (delta: number) => {
      setLyricOffsetSec((prev) => {
        const next = Math.round((prev + delta) * 10) / 10;
        const clamped = Math.max(-30, Math.min(30, next));
        if (currentTrack?.id) {
          void saveCustomLyricOffset(currentTrack.id, clamped);
        }
        showToast(`歌词偏移：${clamped > 0 ? `+${clamped}` : clamped}s（${delta > 0 ? '快' : '慢'} 0.5s）`);
        return clamped;
      });
    },
    [currentTrack?.id, showToast]
  );

  const runLyricCandidateSearch = useCallback(
    async (keyword: string, saveQueryText = true) => {
      const q = keyword.trim();
      if (!q) return;
      if (saveQueryText) setLyricSearchQuery(q);
      setLyricSearching(true);
      try {
        const wyCookie = useSourceStore.getState().accounts.find((a) => a.id === 'wy')?.cookie;
        const [wyRes, kgRes] = await Promise.all([
          searchWy(q, 10, wyCookie, 1).catch(() => []),
          searchKg(q, 10, 1).catch(() => []),
        ]);
        const merged: UnifiedTrack[] = [];
        const maxLen = Math.max(wyRes.length, kgRes.length);
        for (let i = 0; i < maxLen; i += 1) {
          if (wyRes[i]) merged.push(wyRes[i]);
          if (kgRes[i]) merged.push(kgRes[i]);
        }
        setLyricCandidates(merged.slice(0, 18));
        setLyricModalIdx(merged.length > 0 ? 1 : 0);
        if (!merged.length) showToast('未找到候选歌词，请换个关键词试试');
      } catch {
        showToast('歌词搜索失败，请检查网络');
      } finally {
        setLyricSearching(false);
      }
    },
    [showToast]
  );

  const applyLyricCandidate = useCallback(
    async (cand: UnifiedTrack) => {
      if (!currentTrack?.id) return;
      showToast(`正在加载「${cand.title}」歌词...`);
      try {
        let fetched = [] as Awaited<ReturnType<typeof fetchWyLyrics>>;
        if (cand.platform === 'WY' && cand.platformId) {
          const wyCookie = useSourceStore.getState().accounts.find((a) => a.id === 'wy')?.cookie;
          fetched = await fetchWyLyrics(cand.platformId, wyCookie);
        } else {
          fetched = await fetchKgLyrics(cand.title, cand.artist, cand.hash, cand.duration || currentTrack.duration);
        }
        if (!fetched.length) {
          showToast('该条目暂无歌词，请试试其他候选');
          return;
        }
        usePlayerStore.getState().updateTrackMetaById(currentTrack.id, { lyrics: fetched });
        await saveCustomLyricBinding(currentTrack.id, {
          lyrics: fetched,
          offsetSec: lyricOffsetSec,
          matchedLabel: `${cand.title} - ${cand.artist}`,
          confirmed: true,
        });
        setLyricModalOpen(false);
        showToast(`已切换歌词：${cand.title}`);
      } catch {
        showToast('歌词加载失败，请重试');
      }
    },
    [currentTrack, lyricOffsetSec, showToast]
  );

  const openLyricSearchModal = useCallback(() => {
    setLyricModalOpen(true);
    // Preserve previous search results & keyword on second open; only auto-fetch on the very first open when empty
    if (lyricCandidates.length > 0) {
      setLyricModalIdx(0);
      return;
    }
    setLyricModalIdx(0);
    if (currentTrack?.title) {
      const cleaned = cleanTitleForLyricSearch(currentTrack.title, currentTrack.artist);
      if (cleaned) {
        // Do NOT overwrite lyricSearchQuery with the track title, so manual re-search starts clean
        void runLyricCandidateSearch(cleaned, false);
      }
    }
  }, [currentTrack, lyricCandidates.length, runLyricCandidateSearch]);

  const allPlaylists = useMemo(() => {
    const out: (MixedPlaylist & { _plat: OfficialPlatformId | 'local_liked' | 'local_custom' })[] = [];
    // 1. Cloud / Local Red-Heart Liked Songs
    if (likedTrackIds.length > 0) {
      out.push({
        id: '__tv_local_liked__',
        title: '我喜欢的音乐（云端红心收藏）',
        trackIds: likedTrackIds,
        createdAt: 0,
        _plat: 'local_liked',
      } as MixedPlaylist & { _plat: 'local_liked' });
    }
    // 2. Cloud / Local Custom Playlists
    for (const pl of customPlaylists) {
      out.push({ ...pl, _plat: 'local_custom' });
    }
    // 3. Platform Playlists (WY / TX / KG / BD)
    (['wy', 'tx', 'kg', 'bd'] as OfficialPlatformId[]).forEach((pid) => {
      const list = platformPlaylists[pid] || [];
      list.forEach((pl) => out.push({ ...pl, _plat: pid }));
    });
    return out;
  }, [likedTrackIds, customPlaylists, platformPlaylists]);

  const activeSourceLabel = useMemo(() => {
    if (activeSourceMode === 'lx') {
      return getActiveLxSource()?.name || '内置音源';
    }
    return accounts.find((a) => a.id === activeOfficialId)?.name || '官方音源';
  }, [activeSourceMode, activeOfficialId, accounts, getActiveLxSource]);

  // Boot: hydrate ONLY lightweight audio, sources & library (NO cloudSync, NO listenTogether, NO telemetry, NO WebGL)
  useEffect(() => {
    let mounted = true;
    const win = window as unknown as {
      __tvNativeBridge?: { setTvMode?: (enabled: boolean) => void };
    };
    try {
      win.__tvNativeBridge?.setTvMode?.(true);
    } catch {
      // ignore
    }

    (async () => {
      await Promise.all([
        hydrateSources(),
        hydrateLibrary(),
        hydrateLocalAuth(),
        usePlayerStore.getState().hydrate(),
      ]);
      if (!mounted) return;
      const activeSrc = useSourceStore.getState().getActiveLxSource();
      if (activeSrc) void loadLxScriptIntoSandbox(activeSrc);
      void keepAlivePlatformSessions();

      // If TaoanMusic cloud account is logged in, silently pull latest liked songs & playlists
      if (useLocalAuthStore.getState().getCurrentAccount()) {
        window.setTimeout(() => {
          if (mounted) void syncCurrentAccountWithCloud();
        }, 1200);
      }

      // Sync already logged-in platforms silently
      const accs = useSourceStore.getState().accounts;
      if (accs.find((a) => a.id === 'wy')?.loggedIn) void syncWyAccountData();
      if (accs.find((a) => a.id === 'tx')?.loggedIn) void syncTxAccountData();
      if (accs.find((a) => a.id === 'kg')?.loggedIn) void syncKgAccountData();
      if (accs.find((a) => a.id === 'bd')?.loggedIn) void syncBdAccountData();

      // Load hot discovery tracks
      const { tracks: live } = await loadDiscoveryTracks();
      if (mounted && live.length > 0) {
        setHomeTracks(live);
        const p = usePlayerStore.getState();
        if (!p.isPlaying && (!p.queue.length || p.queue[0]?.id?.startsWith('demo_'))) {
          p.setQueueAndPlay(live, 0, false);
        }
      }

      // One-time clear of stale pre-transpile probe cache from V0.0.123 so all 25+ sources re-probe cleanly
      try {
        if (!localStorage.getItem('tv_probe_reset_124')) {
          localStorage.setItem('tv_probe_reset_124', '1');
          useSourceStore.setState({ sourceProbes: {}, lastBatchProbeAt: 0 });
        }
      } catch {
        // ignore
      }

      // Silent auto source probe & ranking (low concurrency=2 for smooth projector performance)
      window.setTimeout(() => {
        if (mounted) void maybeStartAutoSourceProbe(2);
      }, 2500);
    })();

    return () => {
      mounted = false;
    };
  }, [hydrateSources, hydrateLibrary, hydrateLocalAuth, setHomeTracks]);

  const playFromList = useCallback(async (list: UnifiedTrack[], idx: number) => {
    if (!list.length) return;
    const safeIdx = Math.max(0, Math.min(idx, list.length - 1));
    const target = list[safeIdx];

    // Bilibili multi-P collection auto-expand & 60-min single-P guard (identical to Mobile)
    if (target.platform === 'BL' && !target.platformId?.includes('::') && (target.duration || 0) > 600) {
      showToast('正在解析 B站多P合集...');
      try {
        const expanded = await expandBiliTrackIfMultiPart(target);
        if (expanded.length > 1) {
          setOpenPlaylist({
            id: `bili_parts_${target.id}`,
            title: `${target.title}（B站分P合集）`,
            coverUrl: target.coverUrl,
            trackIds: expanded.map((x) => x.id),
            createdAt: Date.now(),
          } as MixedPlaylist);
          setOpenPlaylistTracks(expanded);
          setPlaylistFilter('');
          setContentIdx(1);
          setZone('content');
          showToast(`已展开 B站多P合集（共 ${expanded.length} 首），按返回回到搜索`);
          return;
        }
        const single = expanded[0] || target;
        if ((single.duration || 0) > BILI_MAX_SINGLE_PART_SEC) {
          const mins = Math.round((single.duration || 0) / 60);
          showToast(`该单P视频长达 ${mins} 分钟（非分P合集），超出 60 分钟上限，请选分P合集或单曲`);
          return;
        }
        usePlayerStore.getState().setQueueAndPlay(list, safeIdx, true);
        void audioEngine.playTrack(single);
        return;
      } catch {
        showToast('B站合集解析失败，请稍后重试');
        return;
      }
    }

    if (target.platform === 'BL' && (target.duration || 0) > BILI_MAX_SINGLE_PART_SEC) {
      const mins = Math.round((target.duration || 0) / 60);
      showToast(`该单P视频长达 ${mins} 分钟，超出 60 分钟缓存上限`);
      return;
    }

    usePlayerStore.getState().setQueueAndPlay(list, safeIdx, true);
    void audioEngine.playTrack(target);
  }, [showToast]);

  const runSearch = useCallback(async (keyword: string, platOverride?: string) => {
    const q = keyword.trim();
    if (!q) return;
    if (platOverride) setSearchPlatform(platOverride);
    const seq = ++searchSeqRef.current;
    addSearchHistory(q);
    setSearchText(q);
    setSearching(true);
    setLoadingMoreSearch(false);
    try {
      const plats = ['WY', 'TX', 'KG', 'KW', 'MG', 'BL'];
      const settled = await Promise.all(
        plats.map((p) => aggregateSearch(q, p, 1).catch(() => [] as UnifiedTrack[]))
      );
      if (seq !== searchSeqRef.current) return;
      const map: Record<string, UnifiedTrack[]> = {};
      const pageMap: Record<string, number> = {};
      const moreMap: Record<string, boolean> = {};
      let total = 0;
      plats.forEach((p, idx) => {
        const list = settled[idx] || [];
        map[p] = list;
        pageMap[p] = 1;
        moreMap[p] = list.length >= (p === 'BL' ? 15 : 20);
        total += list.length;
      });
      setSearchByPlatform(map);
      setSearchPageByPlatform(pageMap);
      setSearchHasMoreByPlatform(moreMap);
      if (total === 0) showToast('未找到相关歌曲');
    } catch {
      if (seq === searchSeqRef.current) showToast('搜索失败，请检查网络');
    } finally {
      if (seq === searchSeqRef.current) setSearching(false);
    }
  }, [addSearchHistory, showToast]);

  const loadMoreSearchResults = useCallback(async () => {
    const q = searchText.trim();
    if (!q || searching || loadingMoreSearch) return;
    const targetPlats =
      searchPlatform === 'ALL'
        ? ['WY', 'TX', 'KG', 'KW', 'MG', 'BL'].filter((p) => searchHasMoreByPlatform[p])
        : searchHasMoreByPlatform[searchPlatform]
        ? [searchPlatform]
        : [];
    if (!targetPlats.length) return;

    const seq = searchSeqRef.current;
    setLoadingMoreSearch(true);
    try {
      const settled = await Promise.all(
        targetPlats.map((p) => {
          const nextPage = (searchPageByPlatform[p] || 1) + 1;
          return aggregateSearch(q, p, nextPage)
            .then((list) => ({ p, nextPage, list }))
            .catch(() => ({ p, nextPage, list: [] as UnifiedTrack[] }));
        })
      );
      if (seq !== searchSeqRef.current) return;

      setSearchByPlatform((prev) => {
        const next = { ...prev };
        for (const { p, list } of settled) {
          const existing = next[p] || [];
          const seen = new Set(existing.map((x) => x.id));
          const unique = list.filter((x) => !seen.has(x.id));
          next[p] = [...existing, ...unique];
        }
        return next;
      });
      setSearchPageByPlatform((prev) => {
        const next = { ...prev };
        for (const { p, nextPage, list } of settled) {
          if (list.length > 0) next[p] = nextPage;
        }
        return next;
      });
      setSearchHasMoreByPlatform((prev) => {
        const next = { ...prev };
        for (const { p, list } of settled) {
          const existingIds = new Set((searchByPlatform[p] || []).map((x) => x.id));
          const uniqueCount = list.filter((x) => !existingIds.has(x.id)).length;
          next[p] = uniqueCount > 0 && list.length >= (p === 'BL' ? 10 : 15);
        }
        return next;
      });
    } finally {
      if (seq === searchSeqRef.current) setLoadingMoreSearch(false);
    }
  }, [searchText, searching, loadingMoreSearch, searchPlatform, searchHasMoreByPlatform, searchPageByPlatform, searchByPlatform]);

  const openPlaylistDetail = useCallback(async (pl: MixedPlaylist & { _plat?: OfficialPlatformId | 'local_liked' | 'local_custom' }) => {
    setOpenPlaylist(pl);
    setPlaylistFilter('');
    setContentIdx(1);
    setZone('content');
    if (pl._plat === 'local_liked' || pl._plat === 'local_custom') {
      const lib = useLibraryStore.getState();
      const ids = pl._plat === 'local_liked' ? lib.likedTrackIds : pl.trackIds || [];
      const resolved: UnifiedTrack[] = [];
      for (const id of ids) {
        const found = lib.syncedTracksMap[id] || lib.findTrackById(id);
        if (found) resolved.push(found);
      }
      setOpenPlaylistTracks(resolved);
      if (!resolved.length) showToast('该歌单暂无歌曲，可先同步云端数据');
      return;
    }
    const cached = playlistTracksMap[pl.id];
    if (cached && cached.length > 0) {
      setOpenPlaylistTracks(cached);
      return;
    }
    setOpenPlaylistTracks([]);
    setLoadingPlaylist(true);
    try {
      const plat: OfficialPlatformId =
        pl._plat ||
        (pl.id.startsWith('tx_')
          ? 'tx'
          : pl.id.startsWith('kg_')
          ? 'kg'
          : pl.id.startsWith('bd_')
          ? 'bd'
          : 'wy');
      const rawId = pl.id.replace(/^(wy|tx|kg|bd)_pl_/, '');
      const acc = useSourceStore.getState().accounts.find((a) => a.id === plat);
      let tracks: UnifiedTrack[] = [];
      if (plat === 'wy') {
        tracks = await fetchWyPlaylistTracks(rawId, acc?.cookie);
      } else if (plat === 'tx') {
        tracks = await fetchTxPlaylistTracks(rawId, acc?.cookie);
      } else if (plat === 'kg') {
        tracks = await fetchKgPlaylistTracks(rawId, acc?.cookie, acc?.uid);
      } else if (plat === 'bd') {
        tracks = await fetchBdPlaylistTracks(rawId, acc?.cookie);
      }
      setOpenPlaylistTracks(tracks);
      if (tracks.length > 0) setPlaylistTracksCache(pl.id, tracks);
    } catch {
      showToast('歌单加载失败');
    } finally {
      setLoadingPlaylist(false);
    }
  }, [playlistTracksMap, setPlaylistTracksCache, showToast]);

  const closeQrModal = useCallback(() => {
    if (qrTimerRef.current) {
      window.clearInterval(qrTimerRef.current);
      qrTimerRef.current = null;
    }
    setQrPlatform(null);
    setQrImage('');
    setQrStatus('');
  }, []);

  const startQrLogin = useCallback(async (plat: OfficialPlatformId) => {
    closeQrModal();
    setQrPlatform(plat);
    setQrStatus('正在生成登录二维码...');

    try {
      if (plat === 'wy') {
        const res = await createWyQrKey();
        if (!res) {
          setQrStatus('二维码生成失败，请按返回重试');
          return;
        }
        const dataUrl = await QRCode.toDataURL(res.qrUrl, { width: 240, margin: 2 });
        setQrImage(dataUrl);
        setQrStatus('请打开手机「网易云音乐」App 扫一扫');
        qrTimerRef.current = window.setInterval(async () => {
          const st = await checkWyQrStatus(res.unikey);
          if (st.code === 802) setQrStatus('已扫码，请在手机上点击确认登录');
          else if (st.code === 800) {
            setQrStatus('二维码已过期，请返回重试');
            if (qrTimerRef.current) window.clearInterval(qrTimerRef.current);
          } else if (st.code === 803 && st.cookie) {
            if (qrTimerRef.current) window.clearInterval(qrTimerRef.current);
            setQrStatus('登录成功，正在同步歌单...');
            const info = await verifyWyCookie(st.cookie);
            loginPlatform('wy', {
              nickname: info.nickname || '网易云用户',
              vip: info.vip || '已登录',
              cookie: st.cookie,
              uid: info.uid,
            });
            await syncWyAccountData();
            showToast('网易云音乐登录成功');
            closeQrModal();
          }
        }, 2200);
      } else if (plat === 'tx') {
        const res = await createTxQrCode();
        if (!res) {
          setQrStatus('QQ 二维码生成失败，请重试');
          return;
        }
        setQrImage(res.qrImageUrl);
        setQrStatus('请打开手机「QQ」扫一扫');
        qrTimerRef.current = window.setInterval(async () => {
          const st = await checkTxQrStatus(res.qrsig);
          if (st.status === 'scanned') setQrStatus('已扫码，请在手机上确认');
          else if (st.status === 'expired') {
            setQrStatus('二维码已过期，请返回重试');
            if (qrTimerRef.current) window.clearInterval(qrTimerRef.current);
          } else if (st.status === 'success' && st.cookie) {
            if (qrTimerRef.current) window.clearInterval(qrTimerRef.current);
            setQrStatus('登录成功，正在同步歌单...');
            loginPlatform('tx', {
              nickname: st.nickname || 'QQ音乐用户',
              vip: '已登录',
              cookie: st.cookie,
              uid: st.uid,
            });
            await syncTxAccountData();
            showToast('QQ 音乐登录成功');
            closeQrModal();
          }
        }, 2400);
      } else if (plat === 'kg') {
        const res = await createKgQrKey();
        if (!res) {
          setQrStatus('酷狗二维码生成失败，请重试');
          return;
        }
        const img = res.qrImageUrl || (await QRCode.toDataURL(res.qrUrl, { width: 240, margin: 2 }));
        setQrImage(img);
        setQrStatus('请打开手机「酷狗音乐」App 扫一扫');
        qrTimerRef.current = window.setInterval(async () => {
          const st = await checkKgQrStatus(res.qrcode);
          if (st.status === 'scanned') setQrStatus('已扫码，请在手机上确认');
          else if (st.status === 'expired') {
            setQrStatus('二维码已过期，请返回重试');
            if (qrTimerRef.current) window.clearInterval(qrTimerRef.current);
          } else if (st.status === 'success' && st.cookie) {
            if (qrTimerRef.current) window.clearInterval(qrTimerRef.current);
            setQrStatus('登录成功，正在同步歌单...');
            loginPlatform('kg', {
              nickname: st.nickname || '酷狗用户',
              vip: '已登录',
              cookie: st.cookie,
              uid: st.uid,
            });
            await syncKgAccountData();
            showToast('酷狗音乐登录成功');
            closeQrModal();
          }
        }, 2400);
      } else if (plat === 'bd') {
        const res = await createBdQrKey();
        if (!res) {
          setQrStatus('波点二维码生成失败，请重试');
          return;
        }
        const img = res.qrImageUrl || (await QRCode.toDataURL(res.qrUrl, { width: 240, margin: 2 }));
        setQrImage(img);
        setQrStatus('请打开手机「波点音乐」App 扫一扫');
        qrTimerRef.current = window.setInterval(async () => {
          const st = await checkBdQrStatus(res.key);
          if (st.status === 'scanned') setQrStatus('已扫码，请在手机上确认');
          else if (st.status === 'expired') {
            setQrStatus('二维码已过期，请返回重试');
            if (qrTimerRef.current) window.clearInterval(qrTimerRef.current);
          } else if (st.status === 'confirmed' && st.cookie) {
            if (qrTimerRef.current) window.clearInterval(qrTimerRef.current);
            setQrStatus('登录成功，正在同步歌单...');
            loginPlatform('bd', {
              nickname: st.nickname || '波点用户',
              vip: '已登录',
              cookie: st.cookie,
              uid: st.uid,
            });
            await syncBdAccountData();
            showToast('波点音乐登录成功');
            closeQrModal();
          }
        }, 2500);
      }
    } catch {
      setQrStatus('网络异常，请返回重试');
    }
  }, [closeQrModal, loginPlatform, showToast]);

  useEffect(() => () => closeQrModal(), [closeQrModal]);

  // Number of items in current content list for O(1) remote bounds
  const historySlotCount = tvSearchHistory.length > 0 ? tvSearchHistory.length + 1 : 0; // +1 for "清空" button
  const contentCount = useMemo(() => {
    if (openPlaylist) return 1 + filteredPlaylistTracks.length;
    if (tab === 'discover') return Math.min(homeTracks.length, 40);
    if (tab === 'search') return 2 + SEARCH_PLATFORMS.length + historySlotCount + HOT_SEARCH_TAGS.length + searchResults.length;
    if (tab === 'playlists') return allPlaylists.length;
    if (tab === 'account') return currentLocalAcc ? 2 : 1;
    if (tab === 'login') return PLATFORMS.length;
    if (tab === 'sources') return 3 + lxSources.length;
    return 0;
  }, [openPlaylist, filteredPlaylistTracks.length, tab, homeTracks.length, historySlotCount, searchResults.length, allPlaylists.length, currentLocalAcc, lxSources.length]);

  // Scroll focused item into view lightly (instant, zero smooth-scroll jank on WebView 66)
  useEffect(() => {
    if (zone !== 'content') return;
    const container = listScrollRef.current;
    if (!container) return;
    const target = container.querySelector<HTMLElement>(`[data-tv-idx="${contentIdx}"]`);
    if (target) {
      const top = target.offsetTop - 90;
      container.scrollTop = Math.max(0, top);
    }
  }, [zone, contentIdx, tab, openPlaylist]);

  // Scroll lyric modal focused item into view
  useEffect(() => {
    if (!lyricModalOpen) return;
    const container = lyricModalListRef.current;
    if (!container) return;
    const target = container.querySelector<HTMLElement>(`[data-lrc-idx="${lyricModalIdx}"]`);
    if (target) {
      container.scrollTop = Math.max(0, target.offsetTop - 70);
    }
  }, [lyricModalOpen, lyricModalIdx]);

  // Auto-load next search page seamlessly when remote focus approaches the bottom of current search results
  useEffect(() => {
    if (tab !== 'search' || openPlaylist || zone !== 'content') return;
    const resStart = 2 + SEARCH_PLATFORMS.length + historySlotCount + HOT_SEARCH_TAGS.length;
    const relFocus = contentIdx - resStart;
    if (
      relFocus >= 0 &&
      searchResults.length > 0 &&
      relFocus >= searchResults.length - 5 &&
      hasMoreForPlatform(searchPlatform) &&
      !loadingMoreSearch &&
      !searching
    ) {
      void loadMoreSearchResults();
    }
  }, [tab, openPlaylist, zone, contentIdx, historySlotCount, searchResults.length, searchPlatform, hasMoreForPlatform, loadingMoreSearch, searching, loadMoreSearchResults]);

  // Unified O(1) Remote Control Key Handler (called directly by MainActivity.dispatchKeyEvent & keyboard)
  const stateRef = useRef({
    tab,
    zone,
    navIdx,
    contentIdx,
    playerIdx,
    contentCount,
    lyricsOpen,
    lyricsBarIdx,
    tvStageStyle,
    vinylMaterialIdx,
    lyricModalOpen,
    lyricModalIdx,
    lyricSearchQuery,
    lyricCandidates,
    qrPlatform,
    openPlaylist,
    openPlaylistTracks,
    filteredPlaylistTracks,
    playlistFilter,
    homeTracks,
    searchResults,
    tvSearchHistory,
    hasSearched: Object.keys(searchByPlatform).length > 0,
    allPlaylists,
    lxSources,
    accounts,
  });
  stateRef.current = {
    tab,
    zone,
    navIdx,
    contentIdx,
    playerIdx,
    contentCount,
    lyricsOpen,
    lyricsBarIdx,
    tvStageStyle,
    vinylMaterialIdx,
    lyricModalOpen,
    lyricModalIdx,
    lyricSearchQuery,
    lyricCandidates,
    qrPlatform,
    openPlaylist,
    openPlaylistTracks,
    filteredPlaylistTracks,
    playlistFilter,
    homeTracks,
    searchResults,
    tvSearchHistory,
    hasSearched: Object.keys(searchByPlatform).length > 0,
    allPlaylists,
    lxSources,
    accounts,
  };

  useEffect(() => {
    const win = window as unknown as {
      __tvHandleKey?: (key: string) => void;
      __tvSubmitSearch?: (query: string) => void;
      __tvSubmitAccountLogin?: (username: string, password: string) => void;
      __tvNativeBridge?: {
        showKeyboard?: () => void;
        promptSearch?: (initial: string) => void;
        promptAccountLogin?: () => void;
        setInputFocused?: (focused: boolean) => void;
      };
    };

    win.__tvSubmitAccountLogin = (u: string, p: string) => {
      setCloudSyncing(true);
      showToast('正在登录并同步云端数据...');
      void loginWithCloudFallback(u, p)
        .then((res) => {
          showToast(res.message || (res.ok ? '登录并同步成功' : '登录失败'));
        })
        .catch(() => showToast('云端登录失败，请检查网络'))
        .finally(() => setCloudSyncing(false));
    };

    win.__tvSubmitSearch = (q: string) => {
      const trimmed = String(q || '').trim();
      if (tvUrlImportActiveRef.current) {
        tvUrlImportActiveRef.current = false;
        if (trimmed) void importTvSourceFromUrl(trimmed);
        return;
      }
      if (stateRef.current.lyricModalOpen) {
        if (trimmed) void runLyricCandidateSearch(trimmed, true);
        return;
      }
      if (stateRef.current.openPlaylist) {
        setPlaylistFilter(trimmed);
        setContentIdx(trimmed ? 1 : 0);
        return;
      }
      if (!trimmed) return;
      setSearchText(trimmed);
      void runSearch(trimmed);
    };

    const handleKey = (key: string) => {
      const st = stateRef.current;

      // Global media keys
      if (key === 'MediaPlayPause') {
        void audioEngine.togglePlay();
        return;
      }
      if (key === 'MediaNext') {
        void audioEngine.next();
        return;
      }
      if (key === 'MediaPrev') {
        void audioEngine.prev();
        return;
      }

      // QR modal open: Enter refreshes / Back closes
      if (st.qrPlatform) {
        if (key === 'Escape' || key === 'Back') closeQrModal();
        return;
      }

      // Lyric Search / Switch Modal open
      if (st.lyricModalOpen) {
        if (key === 'Escape' || key === 'Back') {
          setLyricModalOpen(false);
        } else if (key === 'ArrowUp') {
          setLyricModalIdx((i) => Math.max(0, i - 1));
        } else if (key === 'ArrowDown') {
          setLyricModalIdx((i) => Math.min(st.lyricCandidates.length, i + 1));
        } else if (key === 'Enter') {
          if (st.lyricModalIdx === 0) {
            // Preserve last manual search keyword (empty on first search so wrong Bili title is NOT auto-filled!)
            if (win.__tvNativeBridge?.promptSearch) {
              win.__tvNativeBridge.promptSearch(st.lyricSearchQuery || '');
            } else {
              const typed = window.prompt('输入歌名或歌手搜索歌词', st.lyricSearchQuery || '');
              if (typed && typed.trim()) void runLyricCandidateSearch(typed.trim(), true);
            }
          } else {
            const cand = st.lyricCandidates[st.lyricModalIdx - 1];
            if (cand) void applyLyricCandidate(cand);
          }
        }
        return;
      }

      // Fullscreen Stage open:
      // Vinyl mode:   0=Prev, 1=Play/Pause, 2=Next, 3=换彩胶, 4=慢0.5s, 5=快0.5s, 6=搜改歌词, 7=切经典歌词
      // Classic mode: 0=Prev, 1=Play/Pause, 2=Next, 3=慢0.5s, 4=快0.5s, 5=搜改歌词, 6=切彩胶模式
      if (st.lyricsOpen) {
        const isVinyl = st.tvStageStyle === 'vinyl';
        const maxBarIdx = isVinyl ? 7 : 6;
        if (key === 'ArrowLeft') setLyricsBarIdx((i) => Math.max(0, i - 1));
        else if (key === 'ArrowRight') setLyricsBarIdx((i) => Math.min(maxBarIdx, i + 1));
        else if (key === 'Enter') {
          if (st.lyricsBarIdx === 0) void audioEngine.prev();
          else if (st.lyricsBarIdx === 1) void audioEngine.togglePlay();
          else if (st.lyricsBarIdx === 2) void audioEngine.next();
          else if (isVinyl && st.lyricsBarIdx === 3) {
            const nextMat = (st.vinylMaterialIdx + 1) % TV_VINYL_MATERIALS.length;
            setVinylMaterialIdx(nextMat);
            try {
              localStorage.setItem('tamusic_tv_vinyl_mat_v1', String(nextMat));
            } catch {}
            showToast(`彩胶材质：${TV_VINYL_MATERIALS[nextMat].label}`);
          } else if ((isVinyl && st.lyricsBarIdx === 4) || (!isVinyl && st.lyricsBarIdx === 3)) {
            adjustLyricOffset(-0.5);
          } else if ((isVinyl && st.lyricsBarIdx === 5) || (!isVinyl && st.lyricsBarIdx === 4)) {
            adjustLyricOffset(0.5);
          } else if ((isVinyl && st.lyricsBarIdx === 6) || (!isVinyl && st.lyricsBarIdx === 5)) {
            openLyricSearchModal();
          } else if ((isVinyl && st.lyricsBarIdx === 7) || (!isVinyl && st.lyricsBarIdx === 6)) {
            const nextStyle = isVinyl ? 'classic' : 'vinyl';
            setTvStageStyle(nextStyle);
            setLyricsBarIdx(1);
            try {
              localStorage.setItem('tamusic_tv_stage_style_v1', nextStyle);
            } catch {}
            showToast(nextStyle === 'vinyl' ? '已切换彩胶唱片机模式' : '已切换经典歌词模式');
          }
        } else if (key === 'Escape' || key === 'Back') {
          setLyricsOpen(false);
        }
        return;
      }

      if (st.zone === 'nav') {
        if (key === 'ArrowUp') {
          const next = Math.max(0, st.navIdx - 1);
          setNavIdx(next);
          setTab(NAV_ITEMS[next].id);
          setOpenPlaylist(null);
          setContentIdx(0);
        } else if (key === 'ArrowDown') {
          if (st.navIdx < NAV_ITEMS.length - 1) {
            const next = st.navIdx + 1;
            setNavIdx(next);
            setTab(NAV_ITEMS[next].id);
            setOpenPlaylist(null);
            setContentIdx(0);
          } else {
            setZone('player');
          }
        } else if (key === 'ArrowRight' || key === 'Enter') {
          if (st.contentCount > 0) {
            setZone('content');
            setContentIdx((prev) => Math.min(prev, st.contentCount - 1));
          }
        }
        return;
      }

      if (st.zone === 'player') {
        if (key === 'ArrowUp') {
          setZone(st.contentCount > 0 ? 'content' : 'nav');
        } else if (key === 'ArrowLeft') {
          setPlayerIdx((p) => Math.max(0, p - 1));
        } else if (key === 'ArrowRight') {
          setPlayerIdx((p) => Math.min(5, p + 1));
        } else if (key === 'Enter') {
          if (st.playerIdx === 0) setLyricsOpen(true);
          else if (st.playerIdx === 1) void audioEngine.prev();
          else if (st.playerIdx === 2) void audioEngine.togglePlay();
          else if (st.playerIdx === 3) void audioEngine.next();
          else if (st.playerIdx === 4) {
            cyclePlayMode();
          } else if (st.playerIdx === 5) {
            setTvStageStyle('vinyl');
            setLyricsBarIdx(1);
            try {
              localStorage.setItem('tamusic_tv_stage_style_v1', 'vinyl');
            } catch {}
            setLyricsOpen(true);
          }
        }
        return;
      }

      // zone === 'content'
      const platStart = 2;
      const platEnd = platStart + SEARCH_PLATFORMS.length - 1;
      const histSlots = st.tvSearchHistory.length > 0 ? st.tvSearchHistory.length + 1 : 0;
      const histStart = platEnd + 1;
      const histEnd = histSlots > 0 ? histStart + histSlots - 1 : -1;
      const tagStart = histSlots > 0 ? histEnd + 1 : platEnd + 1;
      const tagEnd = tagStart + HOT_SEARCH_TAGS.length - 1;
      const resStart = tagEnd + 1;

      if (key === 'ArrowLeft') {
        if (st.tab === 'search' && st.contentIdx === 1) {
          setContentIdx(0);
        } else if (st.tab === 'search' && st.contentIdx > platStart && st.contentIdx <= platEnd) {
          setContentIdx((c) => c - 1);
        } else if (st.tab === 'search' && histSlots > 0 && st.contentIdx > histStart && st.contentIdx <= histEnd) {
          setContentIdx((c) => c - 1);
        } else if (st.tab === 'search' && st.contentIdx > tagStart && st.contentIdx <= tagEnd) {
          setContentIdx((c) => c - 1);
        } else {
          setZone('nav');
        }
        return;
      }
      if (key === 'ArrowRight') {
        if (st.tab === 'search' && st.contentIdx === 0) {
          setContentIdx(1);
        } else if (st.tab === 'search' && st.contentIdx >= platStart && st.contentIdx < platEnd) {
          setContentIdx((c) => c + 1);
        } else if (st.tab === 'search' && histSlots > 0 && st.contentIdx >= histStart && st.contentIdx < histEnd) {
          setContentIdx((c) => c + 1);
        } else if (st.tab === 'search' && st.contentIdx >= tagStart && st.contentIdx < tagEnd) {
          setContentIdx((c) => c + 1);
        }
        return;
      }
      if (key === 'ArrowUp') {
        if (st.tab === 'search' && st.contentIdx >= platStart && st.contentIdx <= platEnd) {
          setContentIdx(0);
        } else if (st.tab === 'search' && histSlots > 0 && st.contentIdx >= histStart && st.contentIdx <= histEnd) {
          setContentIdx(platStart);
        } else if (st.tab === 'search' && st.contentIdx >= tagStart && st.contentIdx <= tagEnd) {
          setContentIdx(histSlots > 0 ? histStart : platStart);
        } else if (st.tab === 'search' && st.contentIdx === resStart) {
          setContentIdx(tagStart);
        } else if (st.tab === 'search' && st.contentIdx === 1) {
          setContentIdx(0);
        } else if (st.contentIdx > 0) {
          setContentIdx((c) => c - 1);
        }
        return;
      }
      if (key === 'ArrowDown') {
        if (st.tab === 'search' && (st.contentIdx === 0 || st.contentIdx === 1)) {
          setContentIdx(platStart);
        } else if (st.tab === 'search' && st.contentIdx >= platStart && st.contentIdx <= platEnd) {
          setContentIdx(histSlots > 0 ? histStart : tagStart);
        } else if (st.tab === 'search' && histSlots > 0 && st.contentIdx >= histStart && st.contentIdx <= histEnd) {
          setContentIdx(tagStart);
        } else if (st.tab === 'search' && st.contentIdx >= tagStart && st.contentIdx <= tagEnd) {
          if (st.searchResults.length > 0) setContentIdx(resStart);
          else setZone('player');
        } else if (st.contentIdx < st.contentCount - 1) {
          setContentIdx((c) => c + 1);
        } else {
          setZone('player');
        }
        return;
      }
      if (key === 'Enter') {
        if (st.openPlaylist) {
          if (st.contentIdx === 0) {
            if (win.__tvNativeBridge?.promptSearch) {
              win.__tvNativeBridge.promptSearch(st.playlistFilter || '');
            } else {
              const typed = window.prompt('在歌单中搜索歌曲、歌手或专辑（留空清除筛选）', st.playlistFilter || '');
              if (typed !== null) {
                setPlaylistFilter(typed.trim());
                setContentIdx(typed.trim() ? 1 : 0);
              }
            }
          } else {
            const track = st.filteredPlaylistTracks[st.contentIdx - 1];
            if (track) {
              const origIdx = st.openPlaylistTracks.findIndex((x) => x.id === track.id);
              void playFromList(st.openPlaylistTracks, origIdx >= 0 ? origIdx : 0);
            }
          }
        } else if (st.tab === 'discover') {
          playFromList(st.homeTracks.slice(0, 40), st.contentIdx);
        } else if (st.tab === 'search') {
          if (st.contentIdx === 0) {
            if (win.__tvNativeBridge?.promptSearch) {
              win.__tvNativeBridge.promptSearch(searchInputRef.current?.value || '');
            } else {
              searchInputRef.current?.focus();
            }
          } else if (st.contentIdx === 1) {
            const q = (searchInputRef.current?.value || '').trim();
            if (q) {
              void runSearch(q);
            } else if (win.__tvNativeBridge?.promptSearch) {
              win.__tvNativeBridge.promptSearch('');
            } else {
              showToast('请先输入歌名或歌手');
            }
          } else if (st.contentIdx >= platStart && st.contentIdx <= platEnd) {
            const picked = SEARCH_PLATFORMS[st.contentIdx - platStart];
            if (picked) {
              setSearchPlatform(picked.id);
              const q = (searchInputRef.current?.value || '').trim();
              if (q && !st.hasSearched) void runSearch(q, picked.id);
            }
          } else if (histSlots > 0 && st.contentIdx >= histStart && st.contentIdx <= histEnd) {
            if (st.contentIdx === histEnd) {
              clearSearchHistory();
              setContentIdx(0);
              showToast('已清空搜索记录');
            } else {
              const kw = st.tvSearchHistory[st.contentIdx - histStart];
              if (kw) void runSearch(kw);
            }
          } else if (st.contentIdx >= tagStart && st.contentIdx <= tagEnd) {
            void runSearch(HOT_SEARCH_TAGS[st.contentIdx - tagStart]);
          } else {
            const trackIdx = st.contentIdx - resStart;
            playFromList(st.searchResults, trackIdx);
          }
        } else if (st.tab === 'playlists') {
          const pl = st.allPlaylists[st.contentIdx];
          if (pl) void openPlaylistDetail(pl);
        } else if (st.tab === 'account') {
          const loggedIn = Boolean(useLocalAuthStore.getState().getCurrentAccount());
          if (!loggedIn) {
            if (win.__tvNativeBridge?.promptAccountLogin) {
              win.__tvNativeBridge.promptAccountLogin();
            } else {
              const u = window.prompt('输入 TaoanMusic 账号名');
              const p = u ? window.prompt('输入密码') : null;
              if (u && p) win.__tvSubmitAccountLogin?.(u, p);
            }
          } else if (st.contentIdx === 0) {
            setCloudSyncing(true);
            showToast('正在同步云端数据...');
            void syncCurrentAccountWithCloud()
              .then((r) => showToast(r.ok ? (r.message || '云端数据同步成功') : (r.message || '同步失败')))
              .finally(() => setCloudSyncing(false));
          } else if (st.contentIdx === 1) {
            logoutLocalAuth();
            setContentIdx(0);
            showToast('已退出当前云端账号');
          }
        } else if (st.tab === 'login') {
          const p = PLATFORMS[st.contentIdx];
          if (p) {
            const acc = st.accounts.find((a) => a.id === p.id);
            if (acc?.loggedIn) {
              logoutPlatform(p.id);
              showToast(`已退出 ${p.name}`);
            } else {
              void startQrLogin(p.id);
            }
          }
        } else if (st.tab === 'sources') {
          if (st.contentIdx === 0) {
            if (getManualBatchProbeSnapshot().running) {
              stopManualBatchProbe();
              showToast('已停止测速');
            } else {
              showToast('开始全量测速排序，切换页面不会中断');
              void startManualBatchProbe();
            }
          } else if (st.contentIdx === 1) {
            tvSourceFileRef.current?.click();
          } else if (st.contentIdx === 2) {
            triggerTvUrlImport();
          } else {
            const src = st.lxSources[st.contentIdx - 3];
            if (src) {
              activateLxSource(src.id);
              void loadLxScriptIntoSandbox(src);
              showToast(`已切换音源：${src.name}`);
            }
          }
        }
      }
    };

    win.__tvHandleKey = handleKey;

    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inInput = target && target.tagName === 'INPUT';
      if (inInput) {
        if (e.key === 'Enter') {
          e.preventDefault();
          void runSearch(searchInputRef.current?.value || '');
          searchInputRef.current?.blur();
        }
        return;
      }
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Enter', 'Escape'].includes(e.key)) {
        e.preventDefault();
        handleKey(e.key);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      if (win.__tvHandleKey === handleKey) delete win.__tvHandleKey;
      delete win.__tvSubmitSearch;
      delete win.__tvSubmitAccountLogin;
    };
  }, [activateLxSource, adjustLyricOffset, applyLyricCandidate, closeQrModal, cyclePlayMode, logoutLocalAuth, logoutPlatform, openLyricSearchModal, openPlaylistDetail, playFromList, runLyricCandidateSearch, runSearch, showToast, startQrLogin]);

  // Android TV hardware Back button
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    let handle: { remove: () => Promise<void> } | null = null;
    void CapApp.addListener('backButton', () => {
      const st = stateRef.current;
      if (st.qrPlatform) closeQrModal();
      else if (st.lyricModalOpen) setLyricModalOpen(false);
      else if (st.lyricsOpen) setLyricsOpen(false);
      else if (st.openPlaylist) {
        if (st.playlistFilter) {
          setPlaylistFilter('');
          setContentIdx(1);
        } else {
          setOpenPlaylist(null);
          setContentIdx(0);
        }
      } else if (st.zone !== 'nav') {
        setZone('nav');
      } else if (st.tab !== 'discover') {
        setNavIdx(0);
        setTab('discover');
        setContentIdx(0);
      } else {
        void CapApp.minimizeApp();
      }
    }).then((h) => {
      handle = h;
    });
    return () => {
      void handle?.remove();
    };
  }, [closeQrModal]);

  const lyrics = currentTrack?.lyrics || [];

  const focusBox = (active: boolean): React.CSSProperties =>
    active
      ? {
          outline: '3px solid #e11d48',
          outlineOffset: '2px',
          backgroundColor: '#ffe4e6',
          boxShadow: '0 4px 16px rgba(225, 29, 72, 0.16)',
        }
      : {};

  return (
    <div
      style={{
        position: 'fixed',
        top: 0,
        right: 0,
        bottom: 0,
        left: 0,
        background: 'linear-gradient(145deg, #f6f5f2 0%, #eff2f6 60%, #f4f3ef 100%)',
        color: '#111827',
        display: 'flex',
        flexDirection: 'column',
        fontFamily: 'system-ui, -apple-system, "PingFang SC", "Microsoft YaHei", sans-serif',
        overflow: 'hidden',
        userSelect: 'none',
      }}
    >
      {/* Toast */}
      {toastVisible && (
        <div
          style={{
            position: 'fixed',
            top: 24,
            left: '50%',
            transform: 'translateX(-50%)',
            zIndex: 120,
            background: '#1e293b',
            borderRadius: 999,
            padding: '10px 24px',
            fontSize: 16,
            fontWeight: 600,
            color: '#ffffff',
            boxShadow: '0 10px 28px rgba(15, 23, 42, 0.22)',
          }}
        >
          {toastMessage}
        </div>
      )}

      {/* Main Middle Area: Left Nav + Right Content */}
      <div style={{ flex: 1, display: 'flex', minHeight: 0, overflow: 'hidden' }}>
        {/* Left Navigation Sidebar */}
        <aside
          style={{
            width: 224,
            flexShrink: 0,
            background: '#ffffff',
            borderRight: '1px solid #e5e7eb',
            display: 'flex',
            flexDirection: 'column',
            padding: '24px 16px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '0 8px 22px' }}>
            <img src="./app-icon.png" alt={APP_NAME} style={{ width: 34, height: 34, borderRadius: 10 }} />
            <div>
              <div style={{ fontSize: 18, fontWeight: 700, letterSpacing: 0.4, color: '#0f172a' }}>{APP_NAME}</div>
              <div style={{ fontSize: 11, color: '#64748b' }}>TV 清爽版 · {APP_VERSION}</div>
            </div>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 8, flex: 1 }}>
            {NAV_ITEMS.map((item, idx) => {
              const isSelected = tab === item.id;
              const isFocused = zone === 'nav' && navIdx === idx;
              const Icon =
                item.id === 'discover'
                  ? Disc3
                  : item.id === 'search'
                  ? Search
                  : item.id === 'playlists'
                  ? ListMusic
                  : item.id === 'account'
                  ? User
                  : item.id === 'login'
                  ? LogIn
                  : Radio;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setNavIdx(idx);
                    setTab(item.id);
                    setOpenPlaylist(null);
                    setContentIdx(0);
                    setZone('content');
                  }}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 12,
                    padding: '13px 16px',
                    borderRadius: 12,
                    border: 'none',
                    textAlign: 'left',
                    fontSize: 16,
                    fontWeight: isSelected ? 700 : 500,
                    color: isSelected || isFocused ? '#e11d48' : '#334155',
                    backgroundColor: isSelected ? '#fff1f2' : 'transparent',
                    cursor: 'pointer',
                    ...focusBox(isFocused),
                  }}
                >
                  <Icon size={20} />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </div>

          <div style={{ fontSize: 12, color: '#64748b', padding: '12px 8px 0', lineHeight: 1.6 }}>
            当前音源：{activeSourceLabel}
            <br />
            方向键选择 · 确认键播放 · 返回键退出
          </div>
        </aside>

        {/* Right Content Area */}
        <main
          ref={listScrollRef}
          style={{
            flex: 1,
            minWidth: 0,
            overflowY: 'auto',
            padding: '26px 34px 24px',
          }}
        >
          {/* 1. Playlist Detail View (Fixed sticky in-playlist search + Windowed 14-row rendering) */}
          {openPlaylist ? (
            (() => {
              const trackFocusIdx = Math.max(0, contentIdx - 1);
              const winRange = getWindowRange(filteredPlaylistTracks.length, trackFocusIdx, 13);
              const visibleTracks = filteredPlaylistTracks.slice(winRange.start, winRange.end);
              return (
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }}>
                    <div>
                      <div style={{ fontSize: 26, fontWeight: 700 }}>{openPlaylist.title}</div>
                      <div style={{ fontSize: 13, color: '#64748b', marginTop: 4 }}>
                        {loadingPlaylist
                          ? '正在加载歌曲...'
                          : playlistFilter.trim()
                          ? `筛选「${playlistFilter.trim()}」匹配 ${filteredPlaylistTracks.length} / 共 ${openPlaylistTracks.length} 首 · 按返回清空筛选`
                          : `当前第 ${Math.min(filteredPlaylistTracks.length, Math.max(1, contentIdx))} / 共 ${openPlaylistTracks.length} 首 · 按返回键回到列表`}
                      </div>
                    </div>
                  </div>

                  {/* Fixed Top In-Playlist Search Bar (Index 0, never scrolls away) */}
                  <div
                    data-tv-idx={0}
                    onClick={() => {
                      const nb = (window as unknown as { __tvNativeBridge?: { promptSearch?: (s: string) => void } }).__tvNativeBridge;
                      if (nb?.promptSearch) nb.promptSearch(playlistFilter || '');
                      else {
                        const typed = window.prompt('在歌单中搜索歌曲、歌手或专辑', playlistFilter || '');
                        if (typed !== null) setPlaylistFilter(typed.trim());
                      }
                    }}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      padding: '11px 18px',
                      marginBottom: 14,
                      borderRadius: 12,
                      backgroundColor: '#ffffff',
                      border: '1px solid #cbd5e1',
                      cursor: 'pointer',
                      ...focusBox(zone === 'content' && contentIdx === 0),
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
                      <Search size={18} color="#64748b" />
                      <span style={{ fontSize: 15, color: playlistFilter ? '#0f172a' : '#64748b', fontWeight: playlistFilter ? 600 : 400 }}>
                        {playlistFilter ? `歌单内搜索：${playlistFilter}` : '在当前歌单中搜索歌曲、歌手或专辑...'}
                      </span>
                    </div>
                    <span style={{ fontSize: 12, fontWeight: 600, color: '#e11d48', flexShrink: 0 }}>
                      {playlistFilter ? '按确认修改 / 返回清空' : '按确认搜索'}
                    </span>
                  </div>

                  {filteredPlaylistTracks.length === 0 && !loadingPlaylist ? (
                    <div style={{ padding: 28, textAlign: 'center', color: '#64748b', fontSize: 15 }}>
                      {playlistFilter ? `歌单内未找到包含「${playlistFilter}」的歌曲` : '歌单暂无歌曲'}
                    </div>
                  ) : (
                    <div style={{ display: 'block' }}>
                      {visibleTracks.map((t, i) => {
                        const listIdx = winRange.start + i;
                        const idx = listIdx + 1;
                        const isFocused = zone === 'content' && contentIdx === idx;
                        const isCur = currentTrack?.id === t.id;
                        return (
                          <div
                            key={`${t.id}_${listIdx}`}
                            data-tv-idx={idx}
                            onClick={() => {
                              const origIdx = openPlaylistTracks.findIndex((x) => x.id === t.id);
                              void playFromList(openPlaylistTracks, origIdx >= 0 ? origIdx : 0);
                            }}
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              gap: 14,
                              padding: '11px 16px',
                              marginBottom: 8,
                              borderRadius: 12,
                              backgroundColor: isCur ? '#fff1f2' : '#ffffff',
                              border: isCur ? '1px solid #fecdd3' : '1px solid #e5e7eb',
                              cursor: 'pointer',
                              ...focusBox(isFocused),
                            }}
                          >
                            <span style={{ width: 36, fontSize: 14, color: isCur ? '#e11d48' : '#64748b', textAlign: 'center', flexShrink: 0 }}>
                              {listIdx + 1}
                            </span>
                            <div style={{ flex: 1, minWidth: 0 }}>
                              <div style={{ fontSize: 16, fontWeight: 600, color: isCur ? '#e11d48' : '#0f172a', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                {t.title}
                              </div>
                              <div style={{ fontSize: 13, color: '#64748b', marginTop: 2, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                {t.artist} {t.album ? `· ${t.album}` : ''}
                              </div>
                            </div>
                            <span style={{ fontSize: 12, color: '#475569', padding: '3px 9px', borderRadius: 6, background: '#f1f5f9', flexShrink: 0 }}>
                              {PLATFORM_LABEL[t.platform] || t.platform}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })()
          ) : tab === 'discover' ? (
            /* 2. Discover / Hot Songs */
            <div>
              <div style={{ fontSize: 26, fontWeight: 700, marginBottom: 6 }}>全网热歌推荐</div>
              <div style={{ fontSize: 13, color: '#94a3b8', marginBottom: 18 }}>
                按遥控器「右」进入歌曲列表，「确认」立即播放
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                {homeTracks.slice(0, 40).map((t, idx) => {
                  const isFocused = zone === 'content' && contentIdx === idx;
                  const isCur = currentTrack?.id === t.id;
                  return (
                    <div
                      key={`${t.id}_${idx}`}
                      data-tv-idx={idx}
                      onClick={() => playFromList(homeTracks.slice(0, 40), idx)}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 14,
                        padding: '11px 16px',
                        borderRadius: 12,
                        backgroundColor: isCur ? '#fff1f2' : '#ffffff',
                        border: isCur ? '1px solid #fecdd3' : '1px solid #e5e7eb',
                        cursor: 'pointer',
                        ...focusBox(isFocused),
                      }}
                    >
                      <span style={{ width: 28, fontSize: 14, fontWeight: 600, color: isCur ? '#e11d48' : '#64748b', textAlign: 'center' }}>
                        {idx + 1}
                      </span>
                      {t.coverUrl ? (
                        <img src={t.coverUrl} alt="" style={{ width: 42, height: 42, borderRadius: 8, objectFit: 'cover', flexShrink: 0 }} />
                      ) : (
                        <div style={{ width: 42, height: 42, borderRadius: 8, background: '#f1f5f9', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                          <Music2 size={18} color="#64748b" />
                        </div>
                      )}
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ fontSize: 16, fontWeight: 600, color: isCur ? '#e11d48' : '#0f172a', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {t.title}
                        </div>
                        <div style={{ fontSize: 13, color: '#64748b', marginTop: 2, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {t.artist}
                        </div>
                      </div>
                      <span style={{ fontSize: 12, color: '#475569', padding: '3px 9px', borderRadius: 6, background: '#f1f5f9' }}>
                        {PLATFORM_LABEL[t.platform] || t.platform}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : tab === 'search' ? (
            /* 3. Big-Screen Search */
            <div>
              <div style={{ fontSize: 26, fontWeight: 700, marginBottom: 14 }}>搜索全网音乐</div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 16 }}>
                <div
                  data-tv-idx={0}
                  onClick={() => {
                    const nb = (window as unknown as { __tvNativeBridge?: { promptSearch?: (s: string) => void } }).__tvNativeBridge;
                    if (nb?.promptSearch) nb.promptSearch(searchText);
                    else searchInputRef.current?.focus();
                  }}
                  style={{
                    flex: 1,
                    display: 'flex',
                    alignItems: 'center',
                    gap: 12,
                    padding: '12px 18px',
                    borderRadius: 14,
                    backgroundColor: '#ffffff',
                    border: '1px solid #cbd5e1',
                    cursor: 'pointer',
                    ...focusBox(zone === 'content' && contentIdx === 0),
                  }}
                >
                  <Search size={20} color="#64748b" />
                  <input
                    ref={searchInputRef}
                    value={searchText}
                    onChange={(e) => setSearchText(e.target.value)}
                    onFocus={() => {
                      const nb = (window as unknown as { __tvNativeBridge?: { setInputFocused?: (b: boolean) => void } }).__tvNativeBridge;
                      nb?.setInputFocused?.(true);
                    }}
                    onBlur={() => {
                      const nb = (window as unknown as { __tvNativeBridge?: { setInputFocused?: (b: boolean) => void } }).__tvNativeBridge;
                      nb?.setInputFocused?.(false);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        void runSearch(searchText);
                        searchInputRef.current?.blur();
                      }
                    }}
                    placeholder="按确认键弹出输入法，搜索歌名或歌手..."
                    style={{
                      flex: 1,
                      background: 'transparent',
                      border: 'none',
                      outline: 'none',
                      color: '#0f172a',
                      fontSize: 17,
                    }}
                  />
                </div>
                <button
                  type="button"
                  data-tv-idx={1}
                  onClick={() => void runSearch(searchText)}
                  style={{
                    padding: '13px 26px',
                    borderRadius: 14,
                    border: 'none',
                    backgroundColor: '#e11d48',
                    color: '#ffffff',
                    fontSize: 16,
                    fontWeight: 700,
                    cursor: 'pointer',
                    flexShrink: 0,
                    ...focusBox(zone === 'content' && contentIdx === 1),
                  }}
                >
                  搜索
                </button>
              </div>

              {/* Platform Filter Row with Per-Platform Result Counts */}
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, marginBottom: 14 }}>
                {SEARCH_PLATFORMS.map((p, i) => {
                  const idx = 2 + i;
                  const active = searchPlatform === p.id;
                  const count = searchCounts[p.id] || 0;
                  const more = hasMoreForPlatform(p.id);
                  const hasSearched = Object.keys(searchByPlatform).length > 0;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      data-tv-idx={idx}
                      onClick={() => {
                        setSearchPlatform(p.id);
                        if (searchText.trim() && !hasSearched) void runSearch(searchText, p.id);
                      }}
                      style={{
                        padding: '7px 16px',
                        borderRadius: 10,
                        border: active ? 'none' : '1px solid #e2e8f0',
                        backgroundColor: active ? '#e11d48' : '#ffffff',
                        color: active ? '#ffffff' : '#334155',
                        fontSize: 14,
                        fontWeight: active ? 700 : 500,
                        cursor: 'pointer',
                        ...focusBox(zone === 'content' && contentIdx === idx),
                      }}
                    >
                      {p.label}{hasSearched ? ` (${count}${more ? '+' : ''})` : ''}
                    </button>
                  );
                })}
              </div>

              {/* Recent Search History Row (persisted across restarts) */}
              {tvSearchHistory.length > 0 && (
                <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8, marginBottom: 12 }}>
                  <span style={{ fontSize: 12, color: '#64748b', fontWeight: 600, marginRight: 2 }}>最近搜索：</span>
                  {tvSearchHistory.map((kw, i) => {
                    const idx = 2 + SEARCH_PLATFORMS.length + i;
                    return (
                      <button
                        key={`${kw}_${i}`}
                        type="button"
                        data-tv-idx={idx}
                        onClick={() => void runSearch(kw)}
                        style={{
                          padding: '6px 15px',
                          borderRadius: 999,
                          border: '1px solid #bae6fd',
                          backgroundColor: '#f0f9ff',
                          color: '#0369a1',
                          fontSize: 13,
                          fontWeight: 500,
                          cursor: 'pointer',
                          ...focusBox(zone === 'content' && contentIdx === idx),
                        }}
                      >
                        {kw}
                      </button>
                    );
                  })}
                  <button
                    type="button"
                    data-tv-idx={2 + SEARCH_PLATFORMS.length + tvSearchHistory.length}
                    onClick={() => {
                      clearSearchHistory();
                      setContentIdx(0);
                      showToast('已清空搜索记录');
                    }}
                    style={{
                      padding: '6px 13px',
                      borderRadius: 999,
                      border: '1px solid #fecdd3',
                      backgroundColor: '#fff1f2',
                      color: '#e11d48',
                      fontSize: 12,
                      fontWeight: 600,
                      cursor: 'pointer',
                      ...focusBox(zone === 'content' && contentIdx === 2 + SEARCH_PLATFORMS.length + tvSearchHistory.length),
                    }}
                  >
                    清空记录
                  </button>
                </div>
              )}

              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, marginBottom: 16 }}>
                {HOT_SEARCH_TAGS.map((tag, i) => {
                  const idx = 2 + SEARCH_PLATFORMS.length + historySlotCount + i;
                  return (
                    <button
                      key={tag}
                      type="button"
                      data-tv-idx={idx}
                      onClick={() => void runSearch(tag)}
                      style={{
                        padding: '8px 18px',
                        borderRadius: 999,
                        border: '1px solid #e2e8f0',
                        backgroundColor: '#ffffff',
                        color: '#334155',
                        fontSize: 14,
                        cursor: 'pointer',
                        ...focusBox(zone === 'content' && contentIdx === idx),
                      }}
                    >
                      {tag}
                    </button>
                  );
                })}
              </div>

              {searching ? (
                <div style={{ padding: 28, fontSize: 16, color: '#64748b' }}>正在全平台并发搜索「{searchText}」...</div>
              ) : searchResults.length === 0 ? (
                Object.keys(searchByPlatform).length > 0 ? (
                  <div style={{ padding: 24, fontSize: 15, color: '#64748b' }}>
                    当前平台暂无结果，可切换上方其他平台标签查看（总计 {searchCounts.ALL} 首）
                  </div>
                ) : null
              ) : (
                (() => {
                  const resStart = 2 + SEARCH_PLATFORMS.length + historySlotCount + HOT_SEARCH_TAGS.length;
                  const relFocus = Math.max(0, contentIdx - resStart);
                  const winRange = getWindowRange(searchResults.length, relFocus, 12);
                  const visibleSearch = searchResults.slice(winRange.start, winRange.end);
                  return (
                    <div>
                      <div style={{ fontSize: 12, color: '#64748b', marginBottom: 10 }}>
                        当前平台已加载 {searchResults.length}{hasMoreForPlatform(searchPlatform) ? '+' : ''} 条（全平台已加载 {searchCounts.ALL}{hasMoreForPlatform('ALL') ? '+' : ''} 条）
                        {contentIdx >= resStart ? ` · 第 ${Math.min(searchResults.length, relFocus + 1)} / ${searchResults.length} 条` : ''}
                        {loadingMoreSearch ? ' · 正在自动加载下一页...' : hasMoreForPlatform(searchPlatform) ? ' · 往下翻自动加载更多' : ''}
                      </div>
                      <div style={{ display: 'block' }}>
                        {visibleSearch.map((t, i) => {
                          const realIdx = winRange.start + i;
                          const idx = resStart + realIdx;
                          const isFocused = zone === 'content' && contentIdx === idx;
                          const isCur = currentTrack?.id === t.id;
                          return (
                            <div
                              key={`${t.id}_${realIdx}`}
                              data-tv-idx={idx}
                              onClick={() => void playFromList(searchResults, realIdx)}
                              style={{
                                display: 'flex',
                                alignItems: 'center',
                                gap: 14,
                                padding: '11px 16px',
                                marginBottom: 8,
                                borderRadius: 12,
                                backgroundColor: isCur ? '#fff1f2' : '#ffffff',
                                border: isCur ? '1px solid #fecdd3' : '1px solid #e5e7eb',
                                cursor: 'pointer',
                                ...focusBox(isFocused),
                              }}
                            >
                              <span style={{ width: 32, fontSize: 13, color: isCur ? '#e11d48' : '#94a3b8', textAlign: 'center', flexShrink: 0 }}>
                                {realIdx + 1}
                              </span>
                              <div style={{ flex: 1, minWidth: 0 }}>
                                <div style={{ fontSize: 16, fontWeight: 600, color: isCur ? '#e11d48' : '#0f172a', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                  {t.title}
                                </div>
                                <div style={{ fontSize: 13, color: '#64748b', marginTop: 2, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                  {t.artist} {t.album ? `· ${t.album}` : ''}
                                </div>
                              </div>
                              <span style={{ fontSize: 12, color: '#475569', padding: '3px 9px', borderRadius: 6, background: '#f1f5f9', flexShrink: 0 }}>
                                {t.platform === 'BL' && t.duration ? `${formatTime(t.duration)} · ` : ''}{PLATFORM_LABEL[t.platform] || t.platform}
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  );
                })()
              )}
            </div>
          ) : tab === 'playlists' ? (
            /* 4. My Platform Playlists */
            <div>
              <div style={{ fontSize: 26, fontWeight: 700, marginBottom: 6 }}>我的平台歌单</div>
              <div style={{ fontSize: 13, color: '#94a3b8', marginBottom: 18 }}>
                {allPlaylists.length > 0
                  ? `已同步 ${allPlaylists.length} 个歌单，按确认键查看并播放`
                  : '还没有同步歌单，请先前往左侧「平台登录」扫码登录网易云 / QQ / 酷狗 / 波点'}
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {allPlaylists.map((pl, idx) => {
                  const isFocused = zone === 'content' && contentIdx === idx;
                  return (
                    <div
                      key={pl.id}
                      data-tv-idx={idx}
                      onClick={() => void openPlaylistDetail(pl)}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 14,
                        padding: '12px 16px',
                        borderRadius: 12,
                        backgroundColor: '#ffffff',
                        border: '1px solid #e5e7eb',
                        cursor: 'pointer',
                        ...focusBox(isFocused),
                      }}
                    >
                      {pl.coverUrl ? (
                        <img src={pl.coverUrl} alt="" style={{ width: 48, height: 48, borderRadius: 10, objectFit: 'cover' }} />
                      ) : (
                        <div style={{ width: 48, height: 48, borderRadius: 10, background: '#ffe4e6', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                          <Heart size={20} color="#e11d48" />
                        </div>
                      )}
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ fontSize: 16, fontWeight: 600, color: '#0f172a', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {pl.title}
                        </div>
                        <div style={{ fontSize: 13, color: '#64748b', marginTop: 2 }}>
                          {pl.trackIds?.length ? `${pl.trackIds.length} 首 · ` : ''}
                          {pl._plat === 'local_liked'
                            ? '云端红心'
                            : pl._plat === 'local_custom'
                            ? '自建歌单'
                            : PLATFORM_LABEL[pl._plat.toUpperCase()] || pl._plat.toUpperCase()}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : tab === 'account' ? (
            /* 4b. TaoanMusic Cloud Account (Phone / PC / TV Sync) */
            <div>
              <div style={{ fontSize: 26, fontWeight: 700, marginBottom: 6 }}>云端账号同步</div>
              <div style={{ fontSize: 13, color: '#64748b', marginBottom: 20 }}>
                登录你的 TaoanMusic 账号，与手机端、电脑端实时互通「红心收藏」和「自建歌单」
              </div>

              {currentLocalAcc ? (
                <div style={{ display: 'block' }}>
                  <div
                    style={{
                      padding: '20px 24px',
                      borderRadius: 16,
                      backgroundColor: '#ffffff',
                      border: '1px solid #e5e7eb',
                      marginBottom: 14,
                    }}
                  >
                    <div style={{ fontSize: 20, fontWeight: 700, color: '#0f172a' }}>
                      {currentLocalAcc.displayName || currentLocalAcc.username}
                    </div>
                    <div style={{ fontSize: 13, color: '#64748b', marginTop: 4 }}>
                      账号：@{currentLocalAcc.username} · ID {currentLocalAcc.uid} · 已同步 {likedTrackIds.length} 首红心 / {customPlaylists.length} 个自建歌单
                    </div>
                  </div>

                  <div
                    data-tv-idx={0}
                    onClick={() => {
                      setCloudSyncing(true);
                      showToast('正在同步云端数据...');
                      void syncCurrentAccountWithCloud()
                        .then((r) => showToast(r.ok ? (r.message || '云端数据同步成功') : (r.message || '同步失败')))
                        .finally(() => setCloudSyncing(false));
                    }}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      padding: '16px 22px',
                      marginBottom: 12,
                      borderRadius: 14,
                      backgroundColor: '#e0f2fe',
                      border: '1px solid #bae6fd',
                      cursor: 'pointer',
                      ...focusBox(zone === 'content' && contentIdx === 0),
                    }}
                  >
                    <div>
                      <div style={{ fontSize: 17, fontWeight: 700, color: '#0369a1' }}>
                        {cloudSyncing ? '正在同步云端数据...' : '立即同步云端数据'}
                      </div>
                      <div style={{ fontSize: 12, color: '#475569', marginTop: 3 }}>
                        从手机/电脑端拉取最新的红心收藏与自建歌单
                      </div>
                    </div>
                    <span style={{ padding: '6px 14px', borderRadius: 999, fontSize: 13, fontWeight: 700, backgroundColor: '#0284c7', color: '#ffffff' }}>
                      同步
                    </span>
                  </div>

                  <div
                    data-tv-idx={1}
                    onClick={() => {
                      logoutLocalAuth();
                      setContentIdx(0);
                      showToast('已退出当前云端账号');
                    }}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      padding: '16px 22px',
                      borderRadius: 14,
                      backgroundColor: '#ffffff',
                      border: '1px solid #fecdd3',
                      cursor: 'pointer',
                      ...focusBox(zone === 'content' && contentIdx === 1),
                    }}
                  >
                    <div style={{ fontSize: 16, fontWeight: 600, color: '#dc2626' }}>退出当前云端账号</div>
                    <span style={{ fontSize: 13, color: '#dc2626' }}>按确认退出</span>
                  </div>
                </div>
              ) : (
                <div
                  data-tv-idx={0}
                  onClick={() => {
                    const nb = (window as unknown as { __tvNativeBridge?: { promptAccountLogin?: () => void } }).__tvNativeBridge;
                    if (nb?.promptAccountLogin) nb.promptAccountLogin();
                    else {
                      const u = window.prompt('输入 TaoanMusic 账号名');
                      const p = u ? window.prompt('输入密码') : null;
                      if (u && p) {
                        const submit = (window as unknown as { __tvSubmitAccountLogin?: (a: string, b: string) => void }).__tvSubmitAccountLogin;
                        submit?.(u, p);
                      }
                    }
                  }}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    padding: '22px 24px',
                    borderRadius: 16,
                    backgroundColor: '#ffffff',
                    border: '1px solid #e5e7eb',
                    cursor: 'pointer',
                    ...focusBox(zone === 'content' && contentIdx === 0),
                  }}
                >
                  <div>
                    <div style={{ fontSize: 18, fontWeight: 700, color: '#0f172a' }}>
                      {cloudSyncing ? '正在登录并同步...' : '登录 TaoanMusic 云端账号'}
                    </div>
                    <div style={{ fontSize: 13, color: '#64748b', marginTop: 4 }}>
                      按确认键弹出输入框，输入与手机/电脑相同的账号密码即可同步全部歌单与红心
                    </div>
                  </div>
                  <span style={{ padding: '8px 18px', borderRadius: 999, fontSize: 14, fontWeight: 700, backgroundColor: '#e11d48', color: '#ffffff', flexShrink: 0 }}>
                    立即登录
                  </span>
                </div>
              )}
            </div>
          ) : tab === 'login' ? (
            /* 5. Platform QR Login */
            <div>
              <div style={{ fontSize: 26, fontWeight: 700, marginBottom: 6 }}>音乐平台扫码登录</div>
              <div style={{ fontSize: 13, color: '#94a3b8', marginBottom: 20 }}>
                选择任意平台按「确认」弹出大屏二维码，手机扫码即可直接同步歌单（无需输入账号密码）
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                {PLATFORMS.map((p, idx) => {
                  const acc = accounts.find((a) => a.id === p.id);
                  const isFocused = zone === 'content' && contentIdx === idx;
                  return (
                    <div
                      key={p.id}
                      data-tv-idx={idx}
                      onClick={() => (acc?.loggedIn ? logoutPlatform(p.id) : void startQrLogin(p.id))}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        padding: '18px 22px',
                        borderRadius: 14,
                        backgroundColor: '#ffffff',
                        border: '1px solid #e5e7eb',
                        cursor: 'pointer',
                        ...focusBox(isFocused),
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
                        <div style={{ width: 12, height: 12, borderRadius: 99, backgroundColor: p.color }} />
                        <div>
                          <div style={{ fontSize: 18, fontWeight: 700, color: '#0f172a' }}>{p.name}</div>
                          <div style={{ fontSize: 13, color: '#64748b', marginTop: 3 }}>
                            {acc?.loggedIn ? `已登录：${acc.nickname}` : p.desc}
                          </div>
                        </div>
                      </div>
                      <span
                        style={{
                          padding: '7px 16px',
                          borderRadius: 999,
                          fontSize: 14,
                          fontWeight: 600,
                          backgroundColor: acc?.loggedIn ? '#fee2e2' : '#e0f2fe',
                          color: acc?.loggedIn ? '#dc2626' : '#0284c7',
                        }}
                      >
                        {acc?.loggedIn ? '按确认退出' : '扫码登录'}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : (
            /* 6. Audio Sources Importer + Switcher + Auto/Manual Probe Ranking */
            <div>
              <input
                ref={tvSourceFileRef}
                type="file"
                accept=".zip,.js,application/zip,text/javascript"
                multiple
                style={{ display: 'none' }}
                onChange={(e) => void handleTvLocalSourceFiles(e)}
              />
              <div style={{ fontSize: 26, fontWeight: 700, marginBottom: 6 }}>音源导入、测速与切换</div>
              <div style={{ fontSize: 13, color: '#94a3b8', marginBottom: 14 }}>
                支持 U 盘/本地 .zip 压缩包或 .js 脚本一键导入，也支持输入在线音源链接；启动自动筛选最快可用源
              </div>

              {tvImportStatus && (
                <div
                  style={{
                    padding: '10px 16px',
                    marginBottom: 12,
                    borderRadius: 10,
                    backgroundColor: '#fef3c7',
                    border: '1px solid #fcd34d',
                    color: '#92400e',
                    fontSize: 13,
                    fontWeight: 600,
                  }}
                >
                  {tvImportStatus}
                </div>
              )}

              {/* Index 0: One-click Speed Probe & Auto-Rank Button */}
              <div
                data-tv-idx={0}
                onClick={() => {
                  if (probeSnap.running) {
                    stopManualBatchProbe();
                    showToast('已停止测速');
                  } else {
                    showToast('开始全量测速排序，切换页面不会中断');
                    void startManualBatchProbe();
                  }
                }}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  padding: '14px 20px',
                  marginBottom: 10,
                  borderRadius: 14,
                  backgroundColor: probeSnap.running ? '#ffe4e6' : '#e0f2fe',
                  border: probeSnap.running ? '1px solid #fda4af' : '1px solid #bae6fd',
                  cursor: 'pointer',
                  ...focusBox(zone === 'content' && contentIdx === 0),
                }}
              >
                <div>
                  <div style={{ fontSize: 16, fontWeight: 700, color: '#0f172a' }}>
                    {probeSnap.running
                      ? `正在测速排序 (${probeSnap.done}/${probeSnap.total})...`
                      : '一键测速并自动优选排序'}
                  </div>
                  <div style={{ fontSize: 12, color: '#475569', marginTop: 2 }}>
                    {probeSnap.running
                      ? '后台持续测速中，可放心切去听歌；按确认键停止'
                      : '自动测试全部音源可用性与延迟，并把最快音源排到第 1 位'}
                  </div>
                </div>
                <span
                  style={{
                    padding: '6px 14px',
                    borderRadius: 999,
                    fontSize: 13,
                    fontWeight: 700,
                    backgroundColor: probeSnap.running ? '#e11d48' : '#0284c7',
                    color: '#ffffff',
                  }}
                >
                  {probeSnap.running ? '停止测速' : '开始测速'}
                </span>
              </div>

              {/* Index 1: Local .zip / .js File Picker Import */}
              <div
                data-tv-idx={1}
                onClick={() => tvSourceFileRef.current?.click()}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  padding: '14px 20px',
                  marginBottom: 10,
                  borderRadius: 14,
                  backgroundColor: '#ecfdf5',
                  border: '1px solid #a7f3d0',
                  cursor: 'pointer',
                  ...focusBox(zone === 'content' && contentIdx === 1),
                }}
              >
                <div>
                  <div style={{ fontSize: 16, fontWeight: 700, color: '#065f46' }}>
                    导入本地音源包 (.zip 压缩包 / .js 脚本)
                  </div>
                  <div style={{ fontSize: 12, color: '#047857', marginTop: 2 }}>
                    按确认键打开电视/U盘文件选择器，一键批量导入自定义音源
                  </div>
                </div>
                <span
                  style={{
                    padding: '6px 14px',
                    borderRadius: 999,
                    fontSize: 13,
                    fontWeight: 700,
                    backgroundColor: '#059669',
                    color: '#ffffff',
                  }}
                >
                  选择文件
                </span>
              </div>

              {/* Index 2: Online URL Import (.js / .zip URL) */}
              <div
                data-tv-idx={2}
                onClick={triggerTvUrlImport}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  padding: '14px 20px',
                  marginBottom: 14,
                  borderRadius: 14,
                  backgroundColor: '#f5f3ff',
                  border: '1px solid #ddd6fe',
                  cursor: 'pointer',
                  ...focusBox(zone === 'content' && contentIdx === 2),
                }}
              >
                <div>
                  <div style={{ fontSize: 16, fontWeight: 700, color: '#4c1d95' }}>
                    输入在线音源链接导入 (.js / .zip URL)
                  </div>
                  <div style={{ fontSize: 12, color: '#6d28d9', marginTop: 2 }}>
                    无需 U 盘，按确认键输入在线脚本或压缩包直链即可下载导入
                  </div>
                </div>
                <span
                  style={{
                    padding: '6px 14px',
                    borderRadius: 999,
                    fontSize: 13,
                    fontWeight: 700,
                    backgroundColor: '#7c3aed',
                    color: '#ffffff',
                  }}
                >
                  输入链接
                </span>
              </div>

              {lxSources.length === 0 ? (
                <div
                  style={{
                    padding: '28px 20px',
                    borderRadius: 14,
                    backgroundColor: '#ffffff',
                    border: '1px dashed #cbd5e1',
                    textAlign: 'center',
                    color: '#64748b',
                    fontSize: 14,
                  }}
                >
                  当前暂无已导入音源 · 请使用上方「导入本地音源包」或「输入在线音源链接」添加自定义音源
                </div>
              ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {lxSources.map((src, i) => {
                  const idx = i + 3;
                  const isFocused = zone === 'content' && contentIdx === idx;
                  const isActive = activeSourceMode === 'lx' && src.active;
                  const report = sourceProbes[src.id];
                  const isProbing = Boolean(probeSnap.probingIds[src.id]);
                  const latency = report?.avgLatencyMs || src.ping || 0;
                  const probeState = !report
                    ? 'idle'
                    : report.availableCount >= report.totalCount && report.totalCount > 0
                    ? 'ok'
                    : report.availableCount > 0
                    ? 'partial'
                    : 'fail';
                  const statusText = isProbing
                    ? '测速中...'
                    : probeState === 'ok'
                    ? `全通 (${report.availableCount}/${report.totalCount}) · ${latency}ms`
                    : probeState === 'partial'
                    ? `部分可用 (${report.availableCount}/${report.totalCount}) · ${latency}ms`
                    : probeState === 'fail'
                    ? '暂不可用'
                    : latency
                    ? `${latency}ms`
                    : '待测速';
                  const statusColor = isProbing
                    ? '#0284c7'
                    : probeState === 'ok'
                    ? '#059669'
                    : probeState === 'partial'
                    ? '#d97706'
                    : probeState === 'fail'
                    ? '#dc2626'
                    : '#64748b';

                  return (
                    <div
                      key={src.id}
                      data-tv-idx={idx}
                      onClick={() => {
                        activateLxSource(src.id);
                        void loadLxScriptIntoSandbox(src);
                        showToast(`已切换音源：${src.name}`);
                      }}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        padding: '13px 18px',
                        borderRadius: 12,
                        backgroundColor: isActive ? '#ecfdf5' : '#ffffff',
                        border: isActive ? '1px solid #a7f3d0' : '1px solid #e5e7eb',
                        cursor: 'pointer',
                        ...focusBox(isFocused),
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                        <span style={{ width: 26, fontSize: 14, fontWeight: 700, color: i < 3 ? '#e11d48' : '#64748b' }}>
                          #{i + 1}
                        </span>
                        <div>
                          <div style={{ fontSize: 16, fontWeight: 600, color: '#0f172a' }}>{src.name}</div>
                          <div style={{ fontSize: 12, color: statusColor, marginTop: 2 }}>
                            {statusText}
                          </div>
                        </div>
                      </div>
                      {isActive && (
                        <span style={{ fontSize: 13, fontWeight: 700, color: '#059669' }}>当前使用中</span>
                      )}
                    </div>
                  );
                })}
              </div>
              )}
            </div>
          )}
        </main>
      </div>

      {/* Bottom Persistent Player Bar */}
      <footer
        style={{
          height: 86,
          flexShrink: 0,
          background: '#ffffff',
          borderTop: '1px solid #e2e8f0',
          display: 'flex',
          alignItems: 'center',
          padding: '0 28px',
          gap: 20,
        }}
      >
        {/* Left: Cover + Title (Player Index 0 = Open Fullscreen Lyrics) */}
        <button
          type="button"
          onClick={() => setLyricsOpen(true)}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 12,
            width: 280,
            padding: '8px 10px',
            borderRadius: 12,
            border: 'none',
            backgroundColor: 'transparent',
            color: '#0f172a',
            textAlign: 'left',
            cursor: 'pointer',
            ...focusBox(zone === 'player' && playerIdx === 0),
          }}
        >
          {currentTrack?.coverUrl ? (
            <img src={currentTrack.coverUrl} alt="" style={{ width: 52, height: 52, borderRadius: 10, objectFit: 'cover', flexShrink: 0 }} />
          ) : (
            <div style={{ width: 52, height: 52, borderRadius: 10, background: '#f1f5f9', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
              <Music2 size={22} color="#64748b" />
            </div>
          )}
          <div style={{ minWidth: 0, flex: 1 }}>
            <div style={{ fontSize: 15, fontWeight: 700, color: '#0f172a', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {currentTrack?.title || '暂未播放'}
            </div>
            <div style={{ fontSize: 12, color: '#64748b', marginTop: 2, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {isResolving ? '正在解析音源...' : currentTrack?.artist || '点击进入全屏歌词'}
            </div>
          </div>
        </button>

        {/* Center: Controls + Progress */}
        <div style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
            <button
              type="button"
              onClick={() => void audioEngine.prev()}
              style={{
                width: 42,
                height: 42,
                borderRadius: 99,
                border: 'none',
                backgroundColor: '#f1f5f9',
                color: '#1e293b',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer',
                ...focusBox(zone === 'player' && playerIdx === 1),
              }}
            >
              <SkipBack size={20} />
            </button>

            <button
              type="button"
              onClick={() => void audioEngine.togglePlay()}
              style={{
                width: 48,
                height: 48,
                borderRadius: 99,
                border: 'none',
                backgroundColor: '#e11d48',
                color: '#ffffff',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer',
                ...focusBox(zone === 'player' && playerIdx === 2),
              }}
            >
              {isPlaying ? <Pause size={22} /> : <Play size={22} />}
            </button>

            <button
              type="button"
              onClick={() => void audioEngine.next()}
              style={{
                width: 42,
                height: 42,
                borderRadius: 99,
                border: 'none',
                backgroundColor: '#f1f5f9',
                color: '#1e293b',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer',
                ...focusBox(zone === 'player' && playerIdx === 3),
              }}
            >
              <SkipForward size={20} />
            </button>

            <button
              type="button"
              onClick={cyclePlayMode}
              style={{
                width: 42,
                height: 42,
                borderRadius: 99,
                border: 'none',
                backgroundColor: '#f1f5f9',
                color: '#475569',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer',
                ...focusBox(zone === 'player' && playerIdx === 4),
              }}
            >
              {playMode === 1 ? <Repeat1 size={18} /> : playMode === 2 ? <Shuffle size={18} /> : <Repeat size={18} />}
            </button>

            <button
              type="button"
              onClick={() => {
                setTvStageStyle('vinyl');
                setLyricsBarIdx(1);
                try {
                  localStorage.setItem('tamusic_tv_stage_style_v1', 'vinyl');
                } catch {}
                setLyricsOpen(true);
              }}
              style={{
                height: 40,
                padding: '0 14px',
                borderRadius: 99,
                border: '1px solid #fecdd3',
                backgroundColor: '#fff1f2',
                color: '#be123c',
                fontSize: 13,
                fontWeight: 700,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer',
                ...focusBox(zone === 'player' && playerIdx === 5),
              }}
            >
              <Disc3 size={16} style={{ marginRight: 5 }} />
              彩胶
            </button>
          </div>

          <TvBottomProgress />
        </div>

        <div style={{ width: 132, textAlign: 'right', fontSize: 12, color: '#64748b' }}>
          选中封面 / 彩胶进舞台
        </div>
      </footer>

      {/* Fullscreen Colored Vinyl Turntable View (Chrome-66 safe, 60fps on TV/Projector) */}
      {lyricsOpen && tvStageStyle === 'vinyl' && (
        <TvColoredVinylView
          track={currentTrack}
          isPlaying={isPlaying}
          lyrics={lyrics}
          lyricOffsetSec={lyricOffsetSec}
          materialIdx={vinylMaterialIdx}
          barIdx={lyricsBarIdx}
          onPrev={() => void audioEngine.prev()}
          onTogglePlay={() => void audioEngine.togglePlay()}
          onNext={() => void audioEngine.next()}
          onCycleMaterial={() => {
            const nextMat = (vinylMaterialIdx + 1) % TV_VINYL_MATERIALS.length;
            setVinylMaterialIdx(nextMat);
            try {
              localStorage.setItem('tamusic_tv_vinyl_mat_v1', String(nextMat));
            } catch {}
            showToast(`彩胶材质：${TV_VINYL_MATERIALS[nextMat].label}`);
          }}
          onAdjustOffset={adjustLyricOffset}
          onOpenLyricSearch={openLyricSearchModal}
          onSwitchClassic={() => {
            setTvStageStyle('classic');
            setLyricsBarIdx(1);
            try {
              localStorage.setItem('tamusic_tv_stage_style_v1', 'classic');
            } catch {}
            showToast('已切换经典歌词模式');
          }}
        />
      )}

      {/* Fullscreen Clean Lyrics View (Pure DOM, 60fps on WebView 66) */}
      {lyricsOpen && tvStageStyle === 'classic' && (
        <div
          style={{
            position: 'fixed',
            top: 0,
            right: 0,
            bottom: 0,
            left: 0,
            zIndex: 80,
            background: 'linear-gradient(155deg, #f8f7f4 0%, #eef1f6 100%)',
            color: '#0f172a',
            display: 'flex',
            alignItems: 'center',
            padding: '48px 64px',
            gap: 56,
          }}
        >
          {/* Left Cover */}
          <div style={{ width: 340, flexShrink: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', textAlign: 'center' }}>
            {currentTrack?.coverUrl ? (
              <img
                src={currentTrack.coverUrl}
                alt=""
                style={{ width: 280, height: 280, borderRadius: 24, objectFit: 'cover', boxShadow: '0 20px 50px rgba(15,23,42,0.18)' }}
              />
            ) : (
              <div style={{ width: 280, height: 280, borderRadius: 24, background: '#e2e8f0', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                <Music2 size={72} color="#64748b" />
              </div>
            )}
            <div style={{ fontSize: 26, fontWeight: 700, color: '#0f172a', marginTop: 22 }}>{currentTrack?.title || '暂未播放'}</div>
            <div style={{ fontSize: 16, color: '#64748b', marginTop: 6 }}>{currentTrack?.artist || ''}</div>
            <TvLyricsProgressBar />

            {/* Lyrics Stage Control Bar: Prev / Play / Next / 慢0.5s / 快0.5s / 搜改歌词 */}
            <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'center', gap: 10, marginTop: 20 }}>
              <button
                type="button"
                onClick={() => void audioEngine.prev()}
                style={{
                  padding: '8px 13px',
                  borderRadius: 10,
                  border: '1px solid #cbd5e1',
                  backgroundColor: '#ffffff',
                  color: '#0f172a',
                  fontSize: 13,
                  fontWeight: 600,
                  cursor: 'pointer',
                  ...focusBox(lyricsBarIdx === 0),
                }}
              >
                上一首
              </button>
              <button
                type="button"
                onClick={() => void audioEngine.togglePlay()}
                style={{
                  padding: '8px 16px',
                  borderRadius: 10,
                  border: 'none',
                  backgroundColor: '#e11d48',
                  color: '#ffffff',
                  fontSize: 13,
                  fontWeight: 700,
                  cursor: 'pointer',
                  ...focusBox(lyricsBarIdx === 1),
                }}
              >
                {isPlaying ? '暂停' : '播放'}
              </button>
              <button
                type="button"
                onClick={() => void audioEngine.next()}
                style={{
                  padding: '8px 13px',
                  borderRadius: 10,
                  border: '1px solid #cbd5e1',
                  backgroundColor: '#ffffff',
                  color: '#0f172a',
                  fontSize: 13,
                  fontWeight: 600,
                  cursor: 'pointer',
                  ...focusBox(lyricsBarIdx === 2),
                }}
              >
                下一首
              </button>
              <button
                type="button"
                onClick={() => adjustLyricOffset(-0.5)}
                style={{
                  padding: '8px 13px',
                  borderRadius: 10,
                  border: '1px solid #cbd5e1',
                  backgroundColor: '#ffffff',
                  color: '#0f172a',
                  fontSize: 13,
                  fontWeight: 600,
                  cursor: 'pointer',
                  ...focusBox(lyricsBarIdx === 3),
                }}
              >
                慢 0.5s
              </button>
              <button
                type="button"
                onClick={() => adjustLyricOffset(0.5)}
                style={{
                  padding: '8px 13px',
                  borderRadius: 10,
                  border: '1px solid #cbd5e1',
                  backgroundColor: '#ffffff',
                  color: '#0f172a',
                  fontSize: 13,
                  fontWeight: 600,
                  cursor: 'pointer',
                  ...focusBox(lyricsBarIdx === 4),
                }}
              >
                快 0.5s
              </button>
              <button
                type="button"
                onClick={openLyricSearchModal}
                style={{
                  padding: '8px 14px',
                  borderRadius: 10,
                  border: '1px solid #bae6fd',
                  backgroundColor: '#e0f2fe',
                  color: '#0369a1',
                  fontSize: 13,
                  fontWeight: 700,
                  cursor: 'pointer',
                  ...focusBox(lyricsBarIdx === 5),
                }}
              >
                搜改歌词
              </button>
              <button
                type="button"
                onClick={() => {
                  setTvStageStyle('vinyl');
                  setLyricsBarIdx(1);
                  try {
                    localStorage.setItem('tamusic_tv_stage_style_v1', 'vinyl');
                  } catch {}
                  showToast('已切换彩胶唱片机模式');
                }}
                style={{
                  padding: '8px 14px',
                  borderRadius: 10,
                  border: '1px solid #fecdd3',
                  backgroundColor: '#fff1f2',
                  color: '#be123c',
                  fontSize: 13,
                  fontWeight: 700,
                  cursor: 'pointer',
                  ...focusBox(lyricsBarIdx === 6),
                }}
              >
                彩胶模式
              </button>
            </div>

            <div style={{ fontSize: 12, color: '#64748b', marginTop: 12 }}>
              当前歌词偏移：{lyricOffsetSec > 0 ? `+${lyricOffsetSec}` : lyricOffsetSec}s · 左右选按钮 · 返回退出
            </div>
          </div>

          {/* Right Scrolling Lyrics (isolated currentTime subscriber) */}
          <div style={{ flex: 1, height: '78vh', overflow: 'hidden', display: 'flex', flexDirection: 'column', justifyContent: 'center' }}>
            <TvLyricsScrollPane lyrics={lyrics} offsetSec={lyricOffsetSec} />
          </div>
        </div>
      )}

      {/* Lyric Search & Replace Modal (Preserves last search keyword & results on re-open!) */}
      {lyricModalOpen && (
        <div
          style={{
            position: 'fixed',
            top: 0,
            right: 0,
            bottom: 0,
            left: 0,
            zIndex: 110,
            background: 'rgba(15, 23, 42, 0.52)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 28,
          }}
        >
          <div
            style={{
              width: 640,
              maxWidth: '92vw',
              height: '82vh',
              borderRadius: 20,
              background: '#ffffff',
              border: '1px solid #e2e8f0',
              boxShadow: '0 24px 60px rgba(15, 23, 42, 0.25)',
              display: 'flex',
              flexDirection: 'column',
              padding: '24px 26px',
              color: '#0f172a',
              boxSizing: 'border-box',
            }}
          >
            <div style={{ fontSize: 21, fontWeight: 700, marginBottom: 6, flexShrink: 0 }}>搜索并更换歌词</div>
            <div style={{ fontSize: 13, color: '#64748b', marginBottom: 14, flexShrink: 0 }}>
              按确认键可手动输入歌名搜索（不会强行覆盖为你原本的错歌名），上下选择候选按确认立即更换
            </div>

            <button
              type="button"
              data-lrc-idx={0}
              onClick={() => {
                const nb = (window as unknown as { __tvNativeBridge?: { promptSearch?: (s: string) => void } }).__tvNativeBridge;
                if (nb?.promptSearch) nb.promptSearch(lyricSearchQuery || '');
                else {
                  const typed = window.prompt('输入歌名或歌手搜索歌词', lyricSearchQuery || '');
                  if (typed && typed.trim()) void runLyricCandidateSearch(typed.trim(), true);
                }
              }}
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                padding: '13px 18px',
                borderRadius: 12,
                border: '1px solid #bae6fd',
                backgroundColor: '#e0f2fe',
                color: '#0369a1',
                fontSize: 15,
                fontWeight: 700,
                cursor: 'pointer',
                marginBottom: 14,
                flexShrink: 0,
                ...focusBox(lyricModalIdx === 0),
              }}
            >
              <span>
                {lyricSearchQuery ? `重新搜索歌词（上次：${lyricSearchQuery}）` : '点击输入歌名 / 歌手搜索歌词'}
              </span>
              <span>按确认输入</span>
            </button>

            <div
              ref={lyricModalListRef}
              style={{ flex: 1, minHeight: 0, overflowY: 'auto', display: 'block', padding: '4px 4px 8px' }}
            >
              {lyricSearching ? (
                <div style={{ padding: 24, textAlign: 'center', color: '#64748b', fontSize: 15 }}>正在搜索候选歌词...</div>
              ) : lyricCandidates.length === 0 ? (
                <div style={{ padding: 24, textAlign: 'center', color: '#64748b', fontSize: 15 }}>
                  暂无候选歌词，请按上方按钮输入歌名搜索
                </div>
              ) : (
                lyricCandidates.map((c, i) => {
                  const idx = i + 1;
                  return (
                    <div
                      key={`${c.id}_${i}`}
                      data-lrc-idx={idx}
                      onClick={() => void applyLyricCandidate(c)}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        padding: '12px 16px',
                        marginBottom: 10,
                        borderRadius: 12,
                        backgroundColor: '#f8fafc',
                        border: '1px solid #e2e8f0',
                        cursor: 'pointer',
                        boxSizing: 'border-box',
                        ...focusBox(lyricModalIdx === idx),
                      }}
                    >
                      <div style={{ minWidth: 0, flex: 1, marginRight: 12 }}>
                        <div style={{ fontSize: 15, fontWeight: 600, color: '#0f172a', lineHeight: 1.35, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {c.title}
                        </div>
                        <div style={{ fontSize: 12, color: '#64748b', lineHeight: 1.35, marginTop: 3, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {c.artist} {c.album ? `· ${c.album}` : ''}
                        </div>
                      </div>
                      <span style={{ fontSize: 12, color: '#475569', padding: '3px 9px', borderRadius: 6, background: '#e2e8f0', flexShrink: 0 }}>
                        {PLATFORM_LABEL[c.platform] || c.platform}
                      </span>
                    </div>
                  );
                })
              )}
            </div>

            <div style={{ fontSize: 12, color: '#64748b', marginTop: 10, textAlign: 'right', flexShrink: 0 }}>
              按遥控器「返回」键关闭
            </div>
          </div>
        </div>
      )}

      {/* QR Login Modal */}
      {qrPlatform && (
        <div
          style={{
            position: 'fixed',
            top: 0,
            right: 0,
            bottom: 0,
            left: 0,
            zIndex: 100,
            background: 'rgba(15, 23, 42, 0.48)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <div
            style={{
              width: 400,
              padding: '32px 28px',
              borderRadius: 20,
              background: '#ffffff',
              border: '1px solid #e2e8f0',
              boxShadow: '0 24px 60px rgba(15, 23, 42, 0.22)',
              textAlign: 'center',
              color: '#0f172a',
            }}
          >
            <div style={{ fontSize: 22, fontWeight: 700, marginBottom: 18 }}>
              {PLATFORMS.find((p) => p.id === qrPlatform)?.name} 扫码登录
            </div>
            <div
              style={{
                width: 240,
                height: 240,
                margin: '0 auto 18px',
                borderRadius: 16,
                background: '#f8fafc',
                border: '1px solid #e2e8f0',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                overflow: 'hidden',
              }}
            >
              {qrImage ? (
                <img src={qrImage} alt="QR" style={{ width: 224, height: 224, objectFit: 'contain' }} />
              ) : (
                <span style={{ color: '#475569', fontSize: 14 }}>加载二维码中...</span>
              )}
            </div>
            <div style={{ fontSize: 15, color: '#1e293b', marginBottom: 14 }}>{qrStatus}</div>
            <div style={{ fontSize: 13, color: '#64748b' }}>按遥控器「返回」键关闭</div>
          </div>
        </div>
      )}
    </div>
  );
};
