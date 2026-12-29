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
  const [heroIdx, setHeroIdx] = useState(0);
  const [platformMenuOpen, setPlatformMenuOpen] = useState(false);
  const platformMenuRef = useRef<HTMLDivElement | null>(null);
  const heroSwipeRef = useRef<{ active: boolean; x: number; moved: boolean }>({ active: false, x: 0, moved: false });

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

  const openVinylStage = () => {
    setFullPlayerOpen(true);
    usePlayerStore.getState().setVinylStageOpen(true);
  };

  const rotateRecommendations = () => {
    if (tracks.length <= 3) return;
    setHomeTracks([...tracks.slice(3), ...tracks.slice(0, 3)]);
    showToast('已为你换一批推荐曲目');
  };

  const heroTrack = tracks[heroIdx % Math.max(1, tracks.length)] || currentTrack;
  const heroSlides = [
    {
      kicker: activePlatformLoggedIn ? 'DAILY MIX' : 'HOT TRENDING',
      title: activePlatformLoggedIn ? '每日推荐' : '全网热歌飙升',
      caption: activePlatformLoggedIn
        ? `${activeAcc?.name || '网易云'} · 今天的旋律，刚好适合你`
        : '免登录直接畅听 · 登录账号同步专属日推',
      ctaLabel: '播放全部',
      onTitleClick: () =>
        activePlatformLoggedIn
          ? openDetailOverlay('daily', 'daily', `${dailyArchiveDate} · 每日推荐`)
          : openPlatformLogin(activePlatform),
      onPlay: () => {
        if (tracks[0]) void audioEngine.playTrack(tracks[0], tracks, true);
      },
      onShuffle: () => {
        if (!tracks.length) return;
        setPlayMode(2);
        void audioEngine.playTrack(tracks[Math.floor(Math.random() * tracks.length)], tracks, true);
      },
    },
    {
      kicker: 'HEARTBEAT RADAR',
      title: '私人雷达',
      caption: '循着红心喜好，邂逅相似好歌',
      ctaLabel: '开启心动',
      onTitleClick: () => void triggerHeartbeat(),
      onPlay: () => void triggerHeartbeat(),
      onShuffle: () => void triggerHeartbeat(),
    },
    {
      kicker: 'VINYL & FOLIA STAGE',
      title: '沉浸声境舞台',
      caption: '物理彩胶唱机 · 20+ 动效歌词舞台',
      ctaLabel: '彩胶唱机',
      onTitleClick: openVinylStage,
      onPlay: openVinylStage,
      onShuffle: openLyricStage,
    },
  ];
  const activeHero = heroSlides[heroIdx] || heroSlides[0];

  return (
    <section className="page-enter space-y-5 pt-0.5">
      {/* Xinggui Editorial Full-Bleed Hero Carousel (Swipable Daily Mix / Radar / Vinyl Stage) */}
      <div
        onPointerDown={(e) => {
          if ((e.target as HTMLElement)?.closest('button')) return;
          heroSwipeRef.current = { active: true, x: e.clientX, moved: false };
        }}
        onPointerUp={(e) => {
          if (!heroSwipeRef.current.active) return;
          heroSwipeRef.current.active = false;
          const dx = e.clientX - heroSwipeRef.current.x;
          if (Math.abs(dx) > 36) {
            heroSwipeRef.current.moved = true;
            setHeroIdx((prev) => (prev + (dx < 0 ? 1 : -1) + heroSlides.length) % heroSlides.length);
          }
        }}
        onPointerCancel={() => {
          heroSwipeRef.current.active = false;
        }}
        className="stage-dark-scope relative rounded-[26px] overflow-hidden min-h-[208px] p-5 flex flex-col justify-between shadow-[0_18px_44px_-16px_rgba(3,8,22,0.72)] border border-white/14 select-none"
      >
        {/* Atmospheric Real-Cover Backdrop + Fog + Subtle Shooting Star */}
        <div className="absolute inset-0 -z-10 overflow-hidden pointer-events-none">
          {heroTrack?.coverUrl ? (
            <img
              src={heroTrack.coverUrl}
              alt=""
              aria-hidden="true"
              className="w-full h-full object-cover scale-110 transition-opacity duration-500"
            />
          ) : (
            <div
              className="w-full h-full"
              style={{
                background:
                  'radial-gradient(ellipse at 78% 34%, rgba(255,136,110,0.42) 0%, transparent 55%), linear-gradient(135deg, #1b3152 0%, #0d1628 100%)',
              }}
            />
          )}
          <div
            className="absolute inset-0"
            style={{
              background:
                'linear-gradient(180deg, rgba(6,12,26,0.32) 0%, rgba(8,14,28,0.45) 45%, rgba(8,13,24,0.88) 100%), linear-gradient(90deg, rgba(8,13,26,0.84) 0%, rgba(8,13,26,0.28) 72%, transparent 100%)',
            }}
          />
          <div className="xinggui-comet" />
        </div>

        {/* Top Row: Kicker + Daily Archive / Login quick pill */}
        <div className="flex items-center justify-between gap-2 relative z-10">
          <span
            className="text-[10px] font-bold tracking-[0.2em] uppercase"
            style={{ color: '#ffbc91' }}
          >
            ✦ {activeHero.kicker}
          </span>
          {heroIdx === 0 && activePlatformLoggedIn ? (
            <button
              type="button"
              onClick={() => openSheet('dailyArchive')}
              className="px-2.5 py-1 rounded-full bg-black/32 backdrop-blur-md border border-white/18 text-[10.5px] font-medium text-white/90 flex items-center gap-1 tap-spring-sm"
            >
              <span>{dailyArchiveDate}</span>
              <svg className="w-3 h-3 opacity-75" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                <path d="M6 9l6 6 6-6" />
              </svg>
            </button>
          ) : heroIdx === 0 && !activePlatformLoggedIn ? (
            <button
              type="button"
              onClick={() => openPlatformLogin(activePlatform)}
              className="px-2.5 py-1 rounded-full bg-black/32 backdrop-blur-md border border-white/18 text-[10.5px] font-semibold text-amber-200 tap-spring-sm"
            >
              {loggedIn ? `登录${activeAcc?.name || ''}` : '去登录同步 →'}
            </button>
          ) : (
            <button
              type="button"
              onClick={() => openSheet('aiTheme')}
              className="px-2.5 py-1 rounded-full bg-black/32 backdrop-blur-md border border-white/18 text-[10.5px] font-medium text-white/85 tap-spring-sm"
            >
              {aiTheme?.name || '星夜蓝'}
            </button>
          )}
        </div>

        {/* Bottom Editorial Title + CTA Row */}
        <div className="relative z-10 mt-6 space-y-2.5">
          <div onClick={activeHero.onTitleClick} className="cursor-pointer">
            <h1 className="text-[28px] font-extrabold tracking-tight text-white leading-tight drop-shadow-sm">
              {activeHero.title}
            </h1>
            <p className="text-[12px] text-white/78 mt-1 tracking-wide">{activeHero.caption}</p>
          </div>

          <div className="flex items-center justify-between gap-3 pt-1">
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={activeHero.onPlay}
                className="px-4 py-2 rounded-full bg-white text-slate-900 text-[12.5px] font-bold flex items-center gap-1.5 shadow-[0_8px_22px_rgba(0,0,0,0.35)] tap-spring-sm"
              >
                <svg className="w-3.5 h-3.5 translate-x-[0.5px]" viewBox="0 0 24 24" fill="currentColor">
                  <path d="M8 5v14l11-7z" />
                </svg>
                <span>{activeHero.ctaLabel}</span>
              </button>
              <button
                type="button"
                onClick={activeHero.onShuffle}
                aria-label={heroIdx === 2 ? '进入歌词舞台' : '随机播放'}
                title={heroIdx === 2 ? '进入全屏歌词舞台' : '随机播放'}
                className="w-9 h-9 rounded-full bg-black/32 backdrop-blur-md border border-white/22 text-white flex items-center justify-center tap-spring-sm"
              >
                {heroIdx === 2 ? (
                  <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M12 3l1.9 4.8L19 9.5l-4.2 3.1 1.4 5-4.2-2.9-4.2 2.9 1.4-5L5 9.5l5.1-1.7L12 3z" />
                  </svg>
                ) : (
                  <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M18 14l4 4-4 4M18 2l4 4-4 4M2 18h2a4 4 0 003.3-1.7l5.4-8.6A4 4 0 0116 6h6M2 6h2a4 4 0 013.6 2.2M22 18h-6a4 4 0 01-3.3-1.8l-.4-.4" />
                  </svg>
                )}
              </button>
            </div>

            {/* Slide Indicator Dots */}
            <div className="flex items-center gap-1.5">
              {heroSlides.map((sl, idx) => (
                <button
                  key={sl.kicker}
                  type="button"
                  onClick={() => setHeroIdx(idx)}
                  aria-label={sl.title}
                  className="py-1.5 px-0.5 flex items-center"
                >
                  <span
                    className={`h-[5px] rounded-full transition-all duration-300 ${
                      idx === heroIdx ? 'w-5 bg-white' : 'w-[5px] bg-white/45'
                    }`}
                  />
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* 我的歌单（星轨横向磁吸封面轨 · 单平台独立生效） */}
      <div className="space-y-2.5">
        <div className="flex items-center justify-between px-1 gap-2">
          <div className="flex items-center gap-1.5 min-w-0">
            <h3 className="text-[17px] font-bold tracking-tight text-white/95 shrink-0">我的歌单</h3>
            <span className="text-[10.5px] text-white/45 truncate">单平台独立同步</span>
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
            <div
              style={{ scrollSnapType: 'x proximity' }}
              className="flex gap-3 overflow-x-auto no-scrollbar -mx-4 px-4 pb-1"
            >
              {activePlatformPlaylists.map((pl, idx) => (
                <div
                  key={pl.id}
                  onClick={() => openDetailOverlay('playlist', pl.id, pl.title)}
                  style={{ scrollSnapAlign: 'start' }}
                  className="shrink-0 w-[108px] tap-spring cursor-pointer"
                >
                  <div className="w-full aspect-square rounded-[15px] overflow-hidden border border-white/14 shadow-[0_10px_22px_-10px_rgba(0,0,0,0.6)] mb-2 relative">
                    <ArtCover colors={pl.colors} coverUrl={pl.coverUrl} seed={idx + 7} />
                    <span className="absolute bottom-1.5 right-1.5 px-1.5 py-0.5 rounded-full bg-black/55 backdrop-blur-md text-[9px] font-semibold text-white/95">
                      {pl.tags[1] || pl.tags[0]}
                    </span>
                  </div>
                  <div className="text-[12px] font-semibold text-white/92 truncate px-0.5">{pl.title}</div>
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

      {/* Tracks Header: Xinggui Clean Section Header + Shuffle + List/Hex + Batch */}
      <div className="space-y-2.5">
        <div className="flex items-center justify-between gap-2 px-1">
          <div className="flex items-center gap-1.5 min-w-0">
            <h3 className="text-[17px] font-bold tracking-tight text-white/95 truncate">
              {loggedIn ? '为你推荐' : '全网热歌广场'}
            </h3>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={rotateRecommendations}
              className="w-7 h-7 rounded-full bg-white/8 hover:bg-white/14 border border-white/12 text-white/75 flex items-center justify-center tap-spring-sm"
              aria-label="换一批"
              title="换一批"
            >
              <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1">
                <path strokeLinecap="round" strokeLinejoin="round" d="M3 12a9 9 0 019-9 9.75 9.75 0 016.74 2.74L21 8M21 3v5h-5M21 12a9 9 0 01-9 9 9.75 9.75 0 01-6.74-2.74L3 16M8 16H3v5" />
              </svg>
            </button>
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
