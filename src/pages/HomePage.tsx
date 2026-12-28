import React, { useEffect, useRef, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useLibraryStore } from '../store/useLibraryStore';
import { useSourceStore } from '../store/useSourceStore';
import { usePlayerStore } from '../store/usePlayerStore';
import { useThemeStore } from '../store/useThemeStore';
import { audioEngine } from '../core/audioEngine';
import { downloadTracksSerial } from '../core/downloadManager';
import { loadDiscoveryTracks, loadHeartbeatTracks, syncBdAccountData, syncKgAccountData, syncTxAccountData, syncWyAccountData } from '../core/providers';
import { AI_THEMES, APP_NAME, APP_VERSION } from '../core/presets';
import { ArtCover } from '../components/glass/ArtCover';
import { PlatformBadge } from '../components/glass/PlatformBadge';
import type { OfficialPlatformId } from '../types/source';

interface HomePageProps {
  batchMode: boolean;
  setBatchMode: (v: boolean) => void;
  selectedIds: Set<string>;
  setSelectedIds: React.Dispatch<React.SetStateAction<Set<string>>>;
}

export const HomePage: React.FC<HomePageProps> = ({
  batchMode,
  setBatchMode,
  selectedIds,
  setSelectedIds,
}) => {
  const [bravaisMode, setBravaisMode] = useState(false);
  const [platformMenuOpen, setPlatformMenuOpen] = useState(false);
  const platformMenuRef = useRef<HTMLDivElement | null>(null);

  // Auto-collapse Home platform dropdown on outside tap OR any screen scroll
  useEffect(() => {
    if (!platformMenuOpen) return;
    const onPointerDown = (e: Event) => {
      if (platformMenuRef.current && !platformMenuRef.current.contains(e.target as Node)) {
        setPlatformMenuOpen(false);
      }
    };
    const onScroll = () => {
      setPlatformMenuOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('scroll', onScroll, true);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('scroll', onScroll, true);
    };
  }, [platformMenuOpen]);

  const { tracks, isLiked, toggleLike, dailyArchiveDate, platformPlaylists, setHomeTracks } = useLibraryStore();
  const { accounts, activePlatform, setActivePlatform, hasAnyPlatformLogin } = useSourceStore();
  const {
    queue,
    currentIndex,
    isPlaying,
    setPlayMode,
    setFullPlayerOpen,
    setLyricView,
    openSheet,
    openPlatformLogin,
    openTrackMenu,
    openAddToPlaylist,
    openDetailOverlay,
    showToast,
  } = usePlayerStore(
    useShallow((s) => ({
      queue: s.queue,
      currentIndex: s.currentIndex,
      isPlaying: s.isPlaying,
      setPlayMode: s.setPlayMode,
      setFullPlayerOpen: s.setFullPlayerOpen,
      setLyricView: s.setLyricView,
      openSheet: s.openSheet,
      openPlatformLogin: s.openPlatformLogin,
      openTrackMenu: s.openTrackMenu,
      openAddToPlaylist: s.openAddToPlaylist,
      openDetailOverlay: s.openDetailOverlay,
      showToast: s.showToast,
    }))
  );
  const aiThemeId = useThemeStore((s) => s.aiThemeId);

  const loggedIn = hasAnyPlatformLogin();
  const activeAcc = accounts.find((a) => a.id === activePlatform) || accounts[0];
  const activePlatformLoggedIn = Boolean(activeAcc?.loggedIn);
  const activePlatformPlaylists = platformPlaylists?.[activePlatform] || [];

  const handleSwitchPlatform = async (platId: OfficialPlatformId) => {
    const target = accounts.find((a) => a.id === platId);
    if (!target) return;
    setActivePlatform(platId);
    if (!target.loggedIn) {
      openPlatformLogin(platId);
      showToast(`请先登录「${target.name}」以同步该平台歌单`);
      return;
    }
    showToast(`已切换当前生效平台：${target.name}`);
    if (platId === 'wy') {
      void syncWyAccountData();
    } else if (platId === 'tx') {
      void syncTxAccountData().then((cnt) => {
        if (cnt > 0) showToast(`已同步 QQ 音乐 ${cnt} 个歌单`);
      });
      const { tracks: nextTracks } = await loadDiscoveryTracks();
      if (nextTracks.length) setHomeTracks(nextTracks);
    } else if (platId === 'kg') {
      void syncKgAccountData().then((cnt) => {
        if (cnt > 0) showToast(`已同步酷狗音乐 ${cnt} 个歌单`);
      });
      const { tracks: nextTracks } = await loadDiscoveryTracks();
      if (nextTracks.length) setHomeTracks(nextTracks);
    } else if (platId === 'bd') {
      void syncBdAccountData().then((cnt) => {
        if (cnt > 0) showToast(`已同步波点音乐 ${cnt} 个歌单`);
      });
      const { tracks: nextTracks } = await loadDiscoveryTracks();
      if (nextTracks.length) setHomeTracks(nextTracks);
    } else {
      const { tracks: nextTracks } = await loadDiscoveryTracks();
      if (nextTracks.length) setHomeTracks(nextTracks);
    }
  };
  const currentTrack = queue[currentIndex];
  const aiTheme = AI_THEMES.find((t) => t.id === aiThemeId);

  const toggleBravais = (isHex: boolean) => {
    setBravaisMode(isHex);
    if (isHex && batchMode) {
      setBatchMode(false);
      setSelectedIds(new Set());
    }
  };

  const toggleBatch = () => {
    if (bravaisMode) setBravaisMode(false);
    setBatchMode(!batchMode);
    setSelectedIds(new Set());
  };

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const triggerHeartbeat = async () => {
    setPlayMode(2);
    showToast('正在加载网易云真实心动模式...');
    const hbTracks = await loadHeartbeatTracks(currentTrack);
    if (hbTracks.length) {
      void audioEngine.playTrack(hbTracks[0], hbTracks, false);
      showToast(`已开启心动模式 · 已匹配 ${hbTracks.length} 首相似曲目`);
      return;
    }
    if (tracks.length) {
      const pick = tracks[Math.min(1, tracks.length - 1)];
      void audioEngine.playTrack(pick, tracks, false);
    }
    showToast('已开启心动随机播放');
  };

  const openLyricStage = () => {
    setFullPlayerOpen(true);
    setLyricView(true);
  };

  return (
    <section className="page-enter space-y-4 pt-1">
      {/* Header + AI Theme Button */}
      <div className="flex items-center justify-between gap-2 px-1">
        <h2 className="text-[28px] font-bold tracking-tight text-white leading-none">现在就听</h2>
        <button
          onClick={() => openSheet('aiTheme')}
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-full liquid-glass text-[11px] leading-none font-medium text-white/85 whitespace-nowrap shrink-0 tap-spring-sm"
        >
          <span>外观 · {aiTheme?.name || '随封面'}</span>
        </button>
      </div>

      {/* Editorial Feature Cards Row (strictly respects current selected platform login state) */}
      <div className="flex gap-3 overflow-x-auto no-scrollbar pb-1 -mx-4 px-4">
        {activePlatformLoggedIn ? (
          <>
            <div
              onClick={() => openDetailOverlay('daily', 'daily', `${dailyArchiveDate} · 每日推荐`)}
              className={`shrink-0 w-[212px] h-[136px] rounded-[22px] liquid-glass p-4 flex flex-col justify-between overflow-hidden tap-spring relative ${
                tracks[0]?.coverUrl ? 'stage-dark-scope' : ''
              }`}
            >
              {tracks[0]?.coverUrl && (
                <>
                  <img
                    src={tracks[0].coverUrl}
                    alt=""
                    aria-hidden="true"
                    className="absolute inset-0 w-full h-full object-cover scale-125 blur-xl opacity-35 pointer-events-none"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-black/35 to-black/15 pointer-events-none" />
                </>
              )}
              <div className="flex items-center justify-between relative z-10">
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    openSheet('dailyArchive');
                  }}
                  className="px-2.5 py-1 rounded-full bg-black/25 border border-white/15 text-[10.5px] font-medium text-white/90 flex items-center gap-1 backdrop-blur-md"
                >
                  <span>{dailyArchiveDate}</span>
                  <svg className="w-3 h-3 opacity-70" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                    <path d="M6 9l6 6 6-6" />
                  </svg>
                </button>
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    if (tracks[0]) void audioEngine.playTrack(tracks[0], tracks, true);
                  }}
                  className="w-8 h-8 rounded-full bg-rose-500/90 flex items-center justify-center shadow-md tap-spring-sm"
                  aria-label="立即播放日推"
                >
                  <svg className="w-3.5 h-3.5 text-white translate-x-[1px]" viewBox="0 0 24 24" fill="currentColor">
                    <path d="M8 5v14l11-7z" />
                  </svg>
                </button>
              </div>
              <div className="relative z-10 flex items-end justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-[16px] font-bold tracking-tight leading-snug text-white">每日推荐</div>
                  <div className="text-[11px] text-white/65 mt-0.5 truncate">{activeAcc?.name || '网易云'} · 口味定制</div>
                </div>
                {tracks[0]?.coverUrl && (
                  <img
                    src={tracks[0].coverUrl}
                    alt=""
                    className="w-9 h-9 rounded-lg object-cover border border-white/20 shadow-md shrink-0"
                  />
                )}
              </div>
            </div>

            <div
              onClick={triggerHeartbeat}
              className="shrink-0 w-[176px] h-[136px] rounded-[22px] liquid-glass p-4 flex flex-col justify-between overflow-hidden tap-spring relative"
            >
              {/* Subtle architectural vinyl rings */}
              <svg
                className="absolute -right-7 -bottom-7 w-32 h-32 text-rose-400/15 pointer-events-none"
                viewBox="0 0 100 100"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.2"
              >
                <circle cx="50" cy="50" r="44" />
                <circle cx="50" cy="50" r="32" />
                <circle cx="50" cy="50" r="20" />
                <circle cx="50" cy="50" r="7" fill="currentColor" />
              </svg>
              <div className="flex items-center justify-between relative z-10">
                <span className="px-2.5 py-1 rounded-full bg-rose-500/15 border border-rose-400/25 text-[10.5px] font-semibold text-rose-300">
                  心动模式
                </span>
                <svg className="w-4 h-4 text-rose-400" viewBox="0 0 24 24" fill="currentColor">
                  <path d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z" />
                </svg>
              </div>
              <div className="relative z-10">
                <div className="text-[16px] font-bold tracking-tight">私人雷达</div>
                <div className="text-[11px] text-white/60 mt-0.5">探索相似好歌</div>
              </div>
            </div>
          </>
        ) : (
          <>
            <div
              onClick={() => openPlatformLogin(activePlatform)}
              className="shrink-0 w-[208px] h-[132px] rounded-[22px] liquid-glass p-4 flex flex-col justify-between overflow-hidden tap-spring relative"
            >
              <div className="flex items-center justify-between relative z-10">
                <span className="px-2.5 py-1 rounded-full bg-white/12 border border-white/15 text-[10.5px] font-medium text-white/85">
                  {loggedIn ? `${activeAcc?.name || '当前平台'} 未登录` : '账号同步'}
                </span>
                <span className="text-[11px] font-semibold text-rose-300">去登录 →</span>
              </div>
              <div className="relative z-10">
                <div className="text-[16px] font-bold tracking-tight leading-snug">
                  {loggedIn ? `登录${activeAcc?.name || ''}` : '同步你的歌单与日推'}
                </div>
                <div className="text-[11px] text-white/60 mt-0.5">
                  {loggedIn ? '登录后获取该平台每日推荐' : '支持网易云 / QQ / 酷狗'}
                </div>
              </div>
            </div>

            <div
              onClick={() => tracks[0] && void audioEngine.playTrack(tracks[0], tracks, true)}
              className="shrink-0 w-[176px] h-[132px] rounded-[22px] liquid-glass p-4 flex flex-col justify-between overflow-hidden tap-spring relative"
            >
              <div className="flex items-center justify-between relative z-10">
                <span className="px-2.5 py-1 rounded-full bg-white/12 border border-white/15 text-[10.5px] font-medium text-white/85">
                  热门榜单
                </span>
                <div className="w-8 h-8 rounded-full bg-rose-500/90 flex items-center justify-center shadow-sm">
                  <svg className="w-3.5 h-3.5 text-white translate-x-[1px]" viewBox="0 0 24 24" fill="currentColor">
                    <path d="M8 5v14l11-7z" />
                  </svg>
                </div>
              </div>
              <div className="relative z-10">
                <div className="text-[16px] font-bold tracking-tight">全网热歌飙升</div>
                <div className="text-[11px] text-white/60 mt-0.5">免登录直接畅听</div>
              </div>
            </div>
          </>
        )}

        <div
          onClick={openLyricStage}
          className="shrink-0 w-[172px] h-[132px] rounded-[22px] liquid-glass p-4 flex flex-col justify-between overflow-hidden tap-spring relative"
        >
          <div className="flex items-center justify-between relative z-10">
            <span className="px-2.5 py-1 rounded-full bg-white/12 border border-white/15 text-[10.5px] font-medium text-white/85">
              沉浸视觉
            </span>
            <svg className="w-4 h-4 text-white/75" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9">
              <path strokeLinecap="round" strokeLinejoin="round" d="M9 19V6l12-3v13M9 19c0 1.105-1.343 2-3 2s-3-.895-3-2 1.343-2 3-2 3 .895 3 2zm12-3c0 1.105-1.343 2-3 2s-3-.895-3-2 1.343-2 3-2 3 .895 3 2z" />
            </svg>
          </div>
          <div className="relative z-10">
            <div className="text-[16px] font-bold tracking-tight">全屏歌词舞台</div>
            <div className="text-[11px] text-white/60 mt-0.5">19 款动态艺术歌词</div>
          </div>
        </div>
      </div>

      {/* 我的歌单（按当前单一登录平台隔离同步，支持在线切换，不合并） */}
      <div className="space-y-2.5">
        <div className="flex items-center justify-between px-1 gap-2">
          <div className="flex items-center gap-1.5 min-w-0">
            <h3 className="text-[15px] font-semibold text-white/95 shrink-0">我的歌单</h3>
            <span className="text-[10px] text-white/50 truncate">单平台独立生效</span>
          </div>
          <div ref={platformMenuRef} className="relative shrink-0 z-30">
            <button
              type="button"
              onClick={() => setPlatformMenuOpen((v) => !v)}
              className="px-3 py-1.5 rounded-full liquid-glass flex items-center gap-1.5 text-[11px] font-semibold text-white tap-spring-sm"
            >
              <span
                className={`w-1.5 h-1.5 rounded-full ${
                  activeAcc?.loggedIn ? 'bg-emerald-400 shadow-[0_0_5px_#34d399]' : 'bg-white/35'
                }`}
              />
              <span>{activeAcc?.name?.replace('音乐', '') || activeAcc?.code}</span>
              <svg
                className={`w-3 h-3 text-white/70 transition-transform duration-200 ${
                  platformMenuOpen ? 'rotate-180' : ''
                }`}
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.4"
              >
                <path strokeLinecap="round" strokeLinejoin="round" d="M6 9l6 6 6-6" />
              </svg>
            </button>

            {platformMenuOpen && (
              <div className="absolute right-0 mt-1.5 w-36 p-1.5 rounded-[20px] liquid-glass-dark border border-white/20 shadow-[0_14px_36px_rgba(0,0,0,0.5)] space-y-0.5 z-40">
                {accounts.map((acc) => {
                  const isAct = activePlatform === acc.id;
                  return (
                    <button
                      key={acc.id}
                      type="button"
                      onClick={() => {
                        setPlatformMenuOpen(false);
                        void handleSwitchPlatform(acc.id);
                      }}
                      className={`w-full px-2.5 py-2 rounded-[14px] text-[11.5px] flex items-center justify-between gap-2 transition tap-spring-sm ${
                        isAct
                          ? 'bg-white/20 text-white font-semibold'
                          : 'text-white/75 hover:bg-white/10 font-medium'
                      }`}
                    >
                      <span className="flex items-center gap-2 min-w-0">
                        <span
                          className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                            acc.loggedIn ? 'bg-emerald-400 shadow-[0_0_5px_#34d399]' : 'bg-white/30'
                          }`}
                        />
                        <span className="truncate">{acc.name}</span>
                      </span>
                      {isAct && (
                        <svg className="w-3.5 h-3.5 text-sky-300 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6">
                          <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                        </svg>
                      )}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {activeAcc?.loggedIn ? (
          activePlatformPlaylists.length > 0 ? (
            <div className="flex gap-2.5 overflow-x-auto no-scrollbar -mx-4 px-4 pb-1">
              {activePlatformPlaylists.map((pl, idx) => (
                <div
                  key={pl.id}
                  onClick={() => openDetailOverlay('playlist', pl.id, pl.title)}
                  className="shrink-0 w-[116px] p-2 rounded-[22px] liquid-glass-row tap-spring"
                >
                  <div className="w-full aspect-square rounded-[15px] overflow-hidden border border-white/20 mb-2 relative">
                    <ArtCover colors={pl.colors} coverUrl={pl.coverUrl} seed={idx + 7} />
                    <span className="absolute bottom-1.5 right-1.5 px-1.5 py-0.5 rounded-md bg-black/55 backdrop-blur text-[8.5px] font-semibold text-white/90">
                      {pl.tags[1] || pl.tags[0]}
                    </span>
                  </div>
                  <div className="text-[11.5px] font-semibold text-white truncate">{pl.title}</div>
                </div>
              ))}
            </div>
          ) : (
            <div
              onClick={() => {
                if (activePlatform === 'wy') {
                  void syncWyAccountData();
                } else if (activePlatform === 'tx') {
                  showToast('正在同步 QQ 音乐歌单...');
                  void syncTxAccountData().then((cnt) => {
                    showToast(
                      cnt > 0
                        ? `已同步 QQ 音乐 ${cnt} 个歌单`
                        : '暂未拉取到 QQ 歌单 · 请确认 Cookie 包含 uin/p_skey 或重新扫码'
                    );
                  });
                } else if (activePlatform === 'kg') {
                  showToast('正在同步酷狗音乐歌单...');
                  void syncKgAccountData().then((cnt) => {
                    showToast(cnt > 0 ? `已同步酷狗音乐 ${cnt} 个歌单` : '暂未拉取到酷狗歌单，请尝试重新扫码');
                  });
                } else if (activePlatform === 'bd') {
                  showToast('正在同步波点音乐歌单...');
                  void syncBdAccountData().then((cnt) => {
                    showToast(cnt > 0 ? `已同步波点音乐 ${cnt} 个歌单` : '暂未拉取到波点歌单，请尝试重新扫码');
                  });
                }
              }}
              className="p-3 rounded-[20px] liquid-glass-row flex items-center justify-between text-[11.5px] text-white/65 tap-spring"
            >
              <span>正在同步「{activeAcc.name}」歌单，点击刷新</span>
              <span className="text-sky-300 font-medium">同步</span>
            </div>
          )
        ) : (
          <div
            onClick={() => openPlatformLogin(activePlatform)}
            className="p-3 rounded-[20px] liquid-glass-row flex items-center justify-between text-[11.5px] text-white/70 tap-spring"
          >
            <span>登录「{activeAcc?.name}」同步该平台专属歌单（不与其他平台合并）</span>
            <span className="text-sky-300 font-semibold shrink-0 ml-2">去登录 →</span>
          </div>
        )}
      </div>

      {/* Tracks Header: List / Bravais Hex + Batch Mode */}
      <div className="space-y-2.5">
        <div className="flex items-center justify-between gap-2 px-1">
          <div className="flex items-center gap-1.5 min-w-0">
            <h3 className="text-[15px] font-semibold text-white/95 truncate">
              {loggedIn ? '为你推荐' : '全网热歌广场'}
            </h3>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              onClick={toggleBatch}
              className={`px-2.5 py-1 rounded-full text-[10.5px] font-medium tap-spring-sm shrink-0 transition ${
                batchMode
                  ? 'bg-sky-400/25 border border-sky-300/50 text-sky-100'
                  : 'bg-white/10 border border-white/15 text-white/80'
              }`}
            >
              {batchMode ? '退出批量' : '批量'}
            </button>
            <div className="flex items-center gap-0.5 p-0.5 rounded-full liquid-glass shrink-0">
              <button
                onClick={() => toggleBravais(false)}
                className={`px-2.5 py-1 rounded-full text-[10.5px] transition ${
                  !bravaisMode ? 'bg-white/20 font-semibold text-white' : 'font-medium text-white/65'
                }`}
              >
                列表
              </button>
              <button
                onClick={() => toggleBravais(true)}
                className={`px-2.5 py-1 rounded-full text-[10.5px] transition ${
                  bravaisMode ? 'bg-white/20 font-semibold text-white' : 'font-medium text-white/65'
                }`}
              >
                蜂巢
              </button>
            </div>
          </div>
        </div>

        {/* If user switched to an unlogged-in platform while logged into another platform, do NOT reuse other platforms' tracks */}
        {loggedIn && !activePlatformLoggedIn ? (
          <div className="p-6 rounded-[24px] liquid-glass-row text-center space-y-2.5">
            <div className="text-[13.5px] font-semibold text-white/90">
              尚未登录「{activeAcc?.name}」
            </div>
            <div className="text-[11.5px] text-white/55 leading-relaxed">
              为避免跨平台混淆，未登录时不会复用其他平台的推荐曲目。登录「{activeAcc?.name}」即可获取专属推荐。
            </div>
            <button
              type="button"
              onClick={() => openPlatformLogin(activePlatform)}
              className="mt-1 px-4 py-2 rounded-full liquid-glass-pill text-[12px] font-semibold text-sky-200 tap-spring-sm"
            >
              立即登录 {activeAcc?.name} →
            </button>
          </div>
        ) : bravaisMode ? (
          <>
            <div className="hex-grid">
              {tracks.map((t, idx) => {
                const isCurrent = currentTrack?.id === t.id;
                const isOffset = idx % 3 === 1;
                return (
                  <div
                    key={t.id}
                    onClick={() => void audioEngine.playTrack(t, tracks, true)}
                    className={`hex-card ${isOffset ? 'hex-card-offset' : ''} shadow-2xl`}
                  >
                    <div className="absolute inset-0">
                      <ArtCover colors={t.colors} coverUrl={t.coverUrl} seed={idx + 1} />
                    </div>
                    <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/25 to-transparent flex flex-col items-center justify-end p-2.5 text-center">
                      {isCurrent && (
                        <span className="w-2 h-2 rounded-full bg-emerald-400 shadow-[0_0_8px_#34d399] mb-1" />
                      )}
                      <div className="text-[11px] font-bold text-white leading-tight line-clamp-1">{t.title}</div>
                      <div className="text-[9px] text-white/75 truncate max-w-full mt-0.5">{t.artist}</div>
                    </div>
                  </div>
                );
              })}
            </div>
            <div className="text-center text-[10.5px] text-white/45 -mt-1">
              Bravais 蜂巢美学视图 · 点击任意六边形即刻进入舞台
            </div>
          </>
        ) : (
          <div className="music-list-group">
            {tracks.map((t, idx) => {
              const isCurrent = currentTrack?.id === t.id;
              const isSelected = selectedIds.has(t.id);
              const liked = isLiked(t.id);
              return (
                <div
                  key={t.id}
                  onClick={() => {
                    if (batchMode) toggleSelect(t.id);
                    else void audioEngine.playTrack(t, tracks, false);
                  }}
                  className={`music-list-row px-3 py-2.5 ${
                    isSelected ? 'bg-sky-500/15' : isCurrent && !batchMode ? 'bg-white/10' : ''
                  } flex items-center gap-3`}
                >
                  {batchMode && (
                    <div
                      className={`w-5 h-5 rounded-full border ${
                        isSelected ? 'bg-rose-500 border-rose-400' : 'border-white/35'
                      } flex items-center justify-center shrink-0 transition`}
                    >
                      {isSelected && (
                        <svg className="w-3 h-3 text-white" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.5">
                          <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                        </svg>
                      )}
                    </div>
                  )}

                  <div className="w-11 h-11 rounded-[12px] overflow-hidden shrink-0 border border-white/12 relative">
                    <ArtCover colors={t.colors} coverUrl={t.coverUrl} seed={idx + 1} />
                    {isCurrent && (
                      <div className="absolute inset-0 bg-black/40 flex items-center justify-center">
                        <div className={`flex items-end gap-[2px] h-3.5 ${isPlaying ? '' : 'eq-paused'}`}>
                          <span className="eq-bar" />
                          <span className="eq-bar" />
                          <span className="eq-bar" />
                        </div>
                      </div>
                    )}
                  </div>

                  <div className="min-w-0 flex-1">
                    <div className={`text-[14px] font-semibold truncate ${isCurrent ? 'text-rose-300' : 'text-white'}`}>
                      {t.title}
                    </div>
                    <div className="flex items-center gap-1.5 mt-0.5">
                      <span
                        className={`px-1.5 py-[1px] rounded text-[8.5px] font-bold shrink-0 ${
                          t.quality === 'Hi-Res' ? 'badge-hires' : 'badge-sq'
                        }`}
                      >
                        {t.quality}
                      </span>
                      <PlatformBadge platform={t.platform} />
                      <span className="text-[11.5px] text-white/55 truncate">{t.artist}</span>
                    </div>
                  </div>

                  {!batchMode && (
                    <div className="flex items-center gap-0.5 shrink-0">
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          const now = toggleLike(t.id, t);
                          showToast(now ? '已收藏至融合红心库' : '已取消收藏');
                        }}
                        className="w-8 h-8 rounded-full flex items-center justify-center tap-spring-sm"
                        aria-label="红心"
                      >
                        <svg
                          className={`w-[18px] h-[18px] ${liked ? 'text-rose-400 fill-rose-400' : 'text-white/40'}`}
                          viewBox="0 0 24 24"
                          fill={liked ? 'currentColor' : 'none'}
                          stroke="currentColor"
                          strokeWidth="2"
                        >
                          <path d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z" />
                        </svg>
                      </button>
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          openTrackMenu(t);
                        }}
                        className="w-7 h-8 rounded-full flex items-center justify-center text-white/45 hover:text-white tap-spring-sm"
                        title="更多操作"
                      >
                        <svg className="w-4 h-4" viewBox="0 0 24 24" fill="currentColor">
                          <circle cx="12" cy="5" r="1.7" />
                          <circle cx="12" cy="12" r="1.7" />
                          <circle cx="12" cy="19" r="1.7" />
                        </svg>
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Batch Action Bar */}
      <div className={`batch-bar ${batchMode ? 'open' : ''}`}>
        <div className="p-3 rounded-[26px] liquid-glass-pill flex items-center justify-between gap-2">
          <div className="pl-2 text-xs font-semibold text-white">
            已选 <span className="text-sky-300 font-mono">{selectedIds.size}</span> 首
          </div>
          <div className="flex items-center gap-1.5">
            <button
              onClick={async () => {
                const chosen = tracks.filter((t) => selectedIds.has(t.id));
                if (!chosen.length) {
                  showToast('请先勾选至少 1 首歌曲');
                  return;
                }
                showToast(`开始下载 ${chosen.length} 首歌曲...`, {
                  label: '查看进度',
                  onClick: () => openSheet('downloads'),
                });
                setBatchMode(false);
                setSelectedIds(new Set());
                const summary = await downloadTracksSerial(chosen);
                showToast(
                  `批量下载结束：新增 ${summary.done} 首${summary.existed ? ` · 已存在 ${summary.existed} 首` : ''}${
                    summary.failed ? ` · 失败 ${summary.failed} 首` : ''
                  }`,
                  {
                    label: '下载管理',
                    onClick: () => openSheet('downloads'),
                  }
                );
              }}
              className="px-3 py-1.5 rounded-full bg-white/15 border border-white/20 text-[11px] font-medium tap-spring-sm"
            >
              无损下载
            </button>
            <button
              onClick={() => {
                const chosen = tracks.filter((t) => selectedIds.has(t.id));
                if (!chosen.length) {
                  showToast('请先勾选至少 1 首歌曲');
                  return;
                }
                setBatchMode(false);
                setSelectedIds(new Set());
                openAddToPlaylist(chosen);
              }}
              className="px-3 py-1.5 rounded-full bg-white/15 border border-white/20 text-[11px] font-medium tap-spring-sm"
            >
              加歌单
            </button>
            <button
              onClick={() => {
                const chosen = tracks.filter((t) => selectedIds.has(t.id));
                if (!chosen.length) {
                  showToast('请先勾选至少 1 首歌曲');
                  return;
                }
                showToast(`已为 ${chosen.length} 首歌曲标记优先使用当前 LX 音源重解`);
                setBatchMode(false);
                setSelectedIds(new Set());
              }}
              className="px-3 py-1.5 rounded-full bg-emerald-400/25 border border-emerald-300/40 text-[11px] font-semibold text-emerald-200 tap-spring-sm"
            >
              批量换源
            </button>
          </div>
        </div>
      </div>
    </section>
  );
};
