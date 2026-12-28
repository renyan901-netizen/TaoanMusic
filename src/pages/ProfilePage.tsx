import React, { useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useLibraryStore } from '../store/useLibraryStore';
import { useSourceStore } from '../store/useSourceStore';
import { usePlayerStore } from '../store/usePlayerStore';
import { DEFAULT_PROFILE_VISIBILITY, useLocalAuthStore } from '../store/useLocalAuthStore';
import { useListenTogetherStore } from '../store/useListenTogetherStore';
import { listenTogether } from '../core/listenTogether';
import { audioEngine } from '../core/audioEngine';
import { fetchLikedDetailTracks, type LikedPlatformTab } from '../core/providers';
import { formatRelativeTime } from '../core/presets';
import { ArtCover } from '../components/glass/ArtCover';
import { PlatformBadge } from '../components/glass/PlatformBadge';

function getListeningTitle(hours: number): string {
  if (hours >= 100) return 'Hi-Res 鉴赏大师';
  if (hours >= 30) return '循环大师';
  if (hours >= 5) return '声境常客';
  return '听歌萌新';
}

export const ProfilePage: React.FC = () => {
  const {
    likedTrackIds,
    history,
    trackPlayCounts,
    playlists,
    platformPlaylists,
    playlistTracksMap,
    listeningSeconds,
    tracks,
    findTrackById,
  } = useLibraryStore();
  const { accounts: platformAccounts } = useSourceStore();
  const [profileLikedTab, setProfileLikedTab] = useState<'ALL' | 'WY' | 'TX' | 'KG' | 'BD'>('ALL');
  const { accounts: localAccounts, currentUsername } = useLocalAuthStore(
    useShallow((s) => ({
      accounts: s.accounts,
      currentUsername: s.currentUsername,
    }))
  );
  const {
    openSettingsOverlay,
    openSheet,
    openPlatformLogin,
    openArtistDetail,
    openDetailOverlay,
    setPlayMode,
    showToast,
  } = usePlayerStore(
    useShallow((s) => ({
      openSettingsOverlay: s.openSettingsOverlay,
      openSheet: s.openSheet,
      openPlatformLogin: s.openPlatformLogin,
      openArtistDetail: s.openArtistDetail,
      openDetailOverlay: s.openDetailOverlay,
      setPlayMode: s.setPlayMode,
      showToast: s.showToast,
    }))
  );

  const localUser = currentUsername ? localAccounts.find((a) => a.username === currentUsername) || null : null;
  const activePlatformAccs = platformAccounts.filter((a) => a.loggedIn);

  const [coListenExpanded, setCoListenExpanded] = useState(false);

  const coListenStats = useListenTogetherStore((s) => s.coListenStats);
  // Subscribe to partnerRemarks, onlineUsers & room members so remarks, online dots & in-room badges re-render live
  useListenTogetherStore((s) => s.partnerRemarks);
  useListenTogetherStore((s) => s.onlineUsers);
  useListenTogetherStore((s) => s.members);
  const getPartnerDisplayName = useListenTogetherStore((s) => s.getPartnerDisplayName);
  const openRemarkEditor = useListenTogetherStore((s) => s.openRemarkEditor);

  const coListenRanking = Object.values(coListenStats)
    .filter((item) => item.seconds > 0)
    .sort((a, b) => b.seconds - a.seconds);
  const totalCoListenSec = coListenRanking.reduce((sum, x) => sum + x.seconds, 0);
  const maxCoListenSec = coListenRanking[0]?.seconds || 1;

  const formatCoDuration = (sec: number) => {
    if (sec < 60) return `${sec} 秒`;
    if (sec < 3600) return `${Math.floor(sec / 60)} 分钟`;
    return `${(sec / 3600).toFixed(1)} 小时`;
  };

  const formatLastCoTime = (ts: number) => {
    const diffMin = Math.floor((Date.now() - ts) / 60000);
    if (diffMin < 2) return '刚刚';
    if (diffMin < 60) return `${diffMin} 分钟前`;
    const diffHr = Math.floor(diffMin / 60);
    if (diffHr < 24) return `${diffHr} 小时前`;
    return `${Math.floor(diffHr / 24)} 天前`;
  };

  const displayName = localUser?.displayName || activePlatformAccs[0]?.nickname || 'TAMusic 乐迷';
  const displayUid = localUser?.uid || '本地访客';
  const displayBio = localUser?.bio || '';
  const layout = localUser?.layout || 'compact';
  const vis = localUser?.visibility || DEFAULT_PROFILE_VISIBILITY;

  const initials = displayName.slice(0, 2).toUpperCase();
  const hoursNum = listeningSeconds / 3600;
  const isUnderOneHour = listeningSeconds < 3600;
  const listenValue = isUnderOneHour ? String(Math.floor(listeningSeconds / 60)) : hoursNum.toFixed(1);
  const listenUnit = isUnderOneHour ? 'min' : 'h';
  const listenLabel = isUnderOneHour ? '听歌分钟' : '听歌小时';
  const daysActive = Math.max(
    1,
    localUser ? Math.ceil((Date.now() - localUser.createdAt) / 86400000) : 1
  );
  const titleBadge = getListeningTitle(hoursNum);

  // Auto-recognize user's #1 favorite artist ("本命歌手") & #1 most-replayed track ("单曲循环《》") from real listening stats
  const { autoFavoriteArtist, autoTopTrackTitle } = (() => {
    const songStats = new Map<string, { count: number; lastAt: number; title: string; artist: string }>();
    for (const [tid, entry] of Object.entries(trackPlayCounts || {})) {
      if (entry?.track && !tid.startsWith('demo_')) {
        songStats.set(tid, {
          count: Math.max(1, entry.count || 1),
          lastAt: entry.lastAt || 0,
          title: entry.track.title,
          artist: entry.track.artist,
        });
      }
    }
    for (const h of history) {
      const snap = h.trackSnapshot || findTrackById(h.trackId);
      if (!snap || snap.id.startsWith('demo_')) continue;
      if (!songStats.has(snap.id)) {
        songStats.set(snap.id, {
          count: 1,
          lastAt: h.playedAt || 0,
          title: snap.title,
          artist: snap.artist,
        });
      }
    }
    const ranked = Array.from(songStats.values()).sort(
      (a, b) => (b.count - a.count) || (b.lastAt - a.lastAt)
    );
    const topTrack = ranked[0]?.title || '';
    const artistCounts = new Map<string, { count: number; lastAt: number }>();
    for (const s of ranked) {
      const name = (s.artist || '').split(/\s*[/、,]\s*/)[0]?.trim();
      if (!name || name === '未知歌手' || name === 'B站音频') continue;
      const prev = artistCounts.get(name);
      if (prev) {
        prev.count += s.count;
        prev.lastAt = Math.max(prev.lastAt, s.lastAt);
      } else {
        artistCounts.set(name, { count: s.count, lastAt: s.lastAt });
      }
    }
    const topArtist = Array.from(artistCounts.entries()).sort(
      (a, b) => (b[1].count - a[1].count) || (b[1].lastAt - a[1].lastAt)
    )[0]?.[0] || '';
    return { autoFavoriteArtist: topArtist, autoTopTrackTitle: topTrack };
  })();

  const playLikedTracks = async (tab: LikedPlatformTab, tabLabel: string) => {
    showToast(`正在拉取「${tab === 'ALL' ? '全部平台' : tabLabel}」红心歌单...`);
    const list = await fetchLikedDetailTracks(tab);
    if (!list.length) {
      showToast(`「${tab === 'ALL' ? '全部平台' : tabLabel}」暂无红心歌曲，请确认账号已登录`);
      return;
    }
    setPlayMode(2);
    const startIdx = Math.floor(Math.random() * list.length);
    void audioEngine.playTrack(list[startIdx], list, true);
    showToast(`已开启心动模式 · 播放「${tab === 'ALL' ? '全部平台' : tabLabel}」红心歌单（共 ${list.length} 首）`);
  };

  const handleOpenEditProfile = () => {
    if (!localUser) {
      showToast('请先登录或注册本地账号后再编辑个人资料');
      openSheet('localAuth');
      return;
    }
    openSheet('editProfile');
  };

  return (
    <section className="page-enter space-y-4 pt-1">
      {/* Personal Profile Card (clean, understated, zero neon blobs — adapts cleanly to compact / centered / minimal / vinyl) */}
      <div
        className={`relative overflow-hidden transition-all ${
          layout === 'minimal'
            ? 'p-3.5 rounded-[22px] liquid-glass space-y-2.5'
            : layout === 'vinyl'
            ? 'p-4 rounded-[26px] liquid-glass space-y-3.5 border border-amber-200/20'
            : 'p-4 rounded-[24px] liquid-glass space-y-3.5'
        }`}
      >
        {/* Subtle vinyl record sheen background for Vinyl layout */}
        {layout === 'vinyl' && !localUser?.cardBgDataUrl && (
          <div
            className="absolute inset-0 pointer-events-none"
            style={{
              background:
                'radial-gradient(circle at 18% 35%, rgba(251, 191, 36, 0.14) 0%, rgba(15, 23, 42, 0.25) 52%, transparent 100%)',
            }}
          />
        )}
        {/* Custom Card Background Image */}
        {localUser?.cardBgDataUrl && (
          <>
            <img
              src={localUser.cardBgDataUrl}
              alt="个人卡片背景"
              className="absolute inset-0 w-full h-full object-cover pointer-events-none"
            />
            <div className="absolute inset-0 bg-gradient-to-b from-slate-950/50 via-slate-950/45 to-slate-950/78 pointer-events-none" />
          </>
        )}

        {/* Top Row: User Info + Settings Gear */}
        <div
          className={`relative z-10 flex ${
            layout === 'centered' ? 'flex-col items-center text-center gap-2.5' : 'items-start justify-between gap-3'
          }`}
        >
          {/* Settings gear stays pinned top-right in centered layout */}
          {layout === 'centered' && (
            <div className="w-full flex items-center justify-between -mb-1">
              <button
                onClick={() => openSheet('localAuth')}
                className="px-2.5 py-1 rounded-full bg-white/12 border border-white/20 text-[10.5px] font-medium text-white/90 tap-spring-sm"
              >
                {localUser ? `本地账号 · @${localUser.username}` : '本地登录 / 注册'}
              </button>
              <button
                onClick={() => openSettingsOverlay('sources')}
                className="w-9 h-9 rounded-full bg-white/12 border border-white/20 flex items-center justify-center tap-spring-sm"
                title="音源中心与视觉实验设置"
              >
                <svg className="w-[18px] h-[18px] text-white/90" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z"
                  />
                  <circle cx="12" cy="12" r="3" />
                </svg>
              </button>
            </div>
          )}

          <div
            className={`flex ${
              layout === 'centered' ? 'flex-col items-center gap-2' : 'items-center gap-3.5 min-w-0 flex-1'
            }`}
          >
            {vis.showAvatar && (
              layout === 'vinyl' ? (
                <div
                  onClick={handleOpenEditProfile}
                  className="relative w-[78px] h-[64px] shrink-0 cursor-pointer tap-spring-sm flex items-center"
                >
                  {/* Spinning Black Vinyl Disc peeking out behind the sleeve avatar */}
                  <div
                    className="absolute right-0 top-1/2 -translate-y-1/2 w-[58px] h-[58px] rounded-full vinyl-spin shadow-lg border border-white/15"
                    style={{
                      background:
                        'repeating-radial-gradient(circle at center, #11131a 0px, #11131a 3px, #1f2433 4px, #11131a 5.5px)',
                    }}
                  >
                    <div className="absolute inset-[20px] rounded-full bg-amber-400/85 border border-black/40 flex items-center justify-center">
                      <div className="w-1.5 h-1.5 rounded-full bg-slate-950" />
                    </div>
                  </div>
                  {/* Front Square Record Sleeve Avatar */}
                  <div className="relative z-10 w-[56px] h-[56px] rounded-[14px] overflow-hidden border border-white/30 bg-slate-800/80 shadow-xl">
                    {localUser?.avatarDataUrl ? (
                      <img
                        src={localUser.avatarDataUrl}
                        alt={displayName}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <div className="w-full h-full bg-slate-950/80 flex items-center justify-center font-extrabold text-sm tracking-tight text-white">
                        {initials}
                      </div>
                    )}
                  </div>
                </div>
              ) : (
                <div
                  onClick={handleOpenEditProfile}
                  className={`${
                    layout === 'minimal'
                      ? 'w-11 h-11 rounded-full border border-white/25'
                      : layout === 'centered'
                      ? 'w-16 h-16 rounded-full border border-white/25'
                      : 'w-14 h-14 rounded-full border border-white/25'
                  } bg-slate-800/80 shadow-md shrink-0 overflow-hidden cursor-pointer tap-spring-sm`}
                >
                  {localUser?.avatarDataUrl ? (
                    <img
                      src={localUser.avatarDataUrl}
                      alt={displayName}
                      className="w-full h-full rounded-full object-cover"
                    />
                  ) : (
                    <div className="w-full h-full rounded-full bg-slate-950/75 flex items-center justify-center font-extrabold text-base tracking-tight text-white">
                      {initials}
                    </div>
                  )}
                </div>
              )
            )}

            <div className={`min-w-0 ${layout === 'centered' ? 'text-center' : 'flex-1'}`}>
              {vis.showName && (
                <div className={`flex items-center gap-1.5 ${layout === 'centered' ? 'justify-center' : ''}`}>
                  <h2
                    onClick={() => openSheet('localAuth')}
                    className={`${
                      layout === 'minimal' ? 'text-[16px]' : 'text-[18px]'
                    } font-bold tracking-tight text-white truncate cursor-pointer`}
                  >
                    {displayName}
                  </h2>
                  {layout === 'vinyl' && (
                    <span className="px-1.5 py-[1px] rounded bg-amber-400/20 border border-amber-300/35 text-[8.5px] font-mono font-bold tracking-wider text-amber-200 shrink-0">
                      VINYL
                    </span>
                  )}
                </div>
              )}

              {(vis.showTitle || vis.showId) && (
                <div
                  className={`inline-flex items-center gap-1.5 mt-1 px-2.5 py-0.5 rounded-full bg-white/12 border border-white/20 text-[10px] text-white/90 ${
                    layout === 'centered' ? 'mx-auto' : ''
                  }`}
                >
                  {vis.showTitle && <span>✦ {titleBadge}</span>}
                  {vis.showTitle && vis.showId && <span className="opacity-45">·</span>}
                  {vis.showId && <span className="font-mono">ID {displayUid}</span>}
                </div>
              )}

              {layout !== 'minimal' && (
                <div className={`flex items-center flex-wrap gap-1.5 mt-1.5 ${layout === 'centered' ? 'justify-center' : ''}`}>
                  <button
                    onClick={() => openSheet('localAuth')}
                    className={`px-2 py-[1px] rounded-full text-[9px] font-semibold border tap-spring-sm ${
                      localUser
                        ? 'bg-emerald-500/20 border-emerald-400/40 text-emerald-200'
                        : 'bg-sky-500/25 border-sky-300/45 text-sky-100'
                    }`}
                  >
                    {localUser ? `本地已登录 · 切换` : '本地登录 / 注册'}
                  </button>
                  {activePlatformAccs.map((a) => (
                    <span
                      key={a.id}
                      className="px-1.5 py-[1px] rounded text-[8.5px] font-semibold bg-rose-500/25 border border-rose-400/35 text-rose-200"
                    >
                      {a.id === 'wy' ? '网易' : a.id === 'tx' ? 'QQ' : a.id === 'kg' ? '酷狗' : a.id === 'bd' ? '波点' : a.code} 已连
                    </span>
                  ))}
                  {activePlatformAccs.length === 0 && (
                    <span
                      onClick={() => openPlatformLogin('wy')}
                      className="px-1.5 py-[1px] rounded text-[8.5px] font-semibold bg-white/10 border border-white/20 text-white/75 cursor-pointer"
                    >
                      绑定音乐平台
                    </span>
                  )}
                </div>
              )}
            </div>
          </div>

          {layout !== 'centered' && (
            <button
              onClick={() => openSettingsOverlay('sources')}
              className="w-9 h-9 rounded-full bg-white/12 border border-white/20 flex items-center justify-center tap-spring-sm shrink-0"
              title="音源中心与视觉实验设置"
            >
              <svg className="w-[18px] h-[18px] text-white/90" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z"
                />
                <circle cx="12" cy="12" r="3" />
              </svg>
            </button>
          )}
        </div>

        {/* Auto-Recognized Musical Identity + Optional Custom Signature */}
        {vis.showBio && layout !== 'minimal' && (autoFavoriteArtist || autoTopTrackTitle || displayBio) && (
          <div className={`relative z-10 space-y-1.5 ${layout === 'centered' ? 'text-center' : ''}`}>
            {(autoFavoriteArtist || autoTopTrackTitle) && (
              <div className={`flex flex-wrap items-center gap-1.5 ${layout === 'centered' ? 'justify-center' : ''}`}>
                {autoFavoriteArtist && (
                  <span className="px-2.5 py-0.5 rounded-full bg-white/10 border border-white/15 text-[11px] font-medium text-white/90">
                    本命歌手 · {autoFavoriteArtist}
                  </span>
                )}
                {autoTopTrackTitle && (
                  <span className="px-2.5 py-0.5 rounded-full bg-white/10 border border-white/15 text-[11px] font-medium text-white/85 max-w-full truncate">
                    单曲循环《{autoTopTrackTitle}》
                  </span>
                )}
              </div>
            )}
            {displayBio && (
              <div className="text-[12px] text-white/75 leading-relaxed">
                {displayBio}
              </div>
            )}
          </div>
        )}

        {/* Quick Actions Row: 编辑资料 | 一起听 | 最近播放 */}
        {vis.showQuickActions && (
          <div className="relative z-10 grid grid-cols-3 gap-2">
            <button
              onClick={handleOpenEditProfile}
              className="py-2 px-2 rounded-full bg-white/12 border border-white/20 text-[11.5px] font-medium text-white flex items-center justify-center gap-1 tap-spring-sm"
            >
              <span>✎</span>
              <span>编辑资料</span>
            </button>
            <button
              onClick={() => openSheet('listenTogether')}
              className="py-2 px-2 rounded-full bg-white/12 border border-white/20 text-[11.5px] font-medium text-white flex items-center justify-center gap-1.5 tap-spring-sm"
            >
              <span className="w-2 h-2 rounded-full bg-emerald-400 shadow-[0_0_6px_#34d399]" />
              <span>一起听</span>
            </button>
            <button
              onClick={() => openSheet('fullHistory')}
              className="py-2 px-2 rounded-full bg-white/12 border border-white/20 text-[11.5px] font-medium text-white flex items-center justify-center gap-1 tap-spring-sm"
            >
              <span>◷</span>
              <span>最近播放</span>
            </button>
          </div>
        )}

        {/* Listening Stats Grid (Minimal uses sleek single-line strip; Vinyl uses warm pill strip; Compact/Centered use 3-card grid) */}
        {vis.showStats &&
          (layout === 'minimal' ? (
            <div className="relative z-10 flex items-center justify-between px-2 py-1.5 rounded-xl bg-black/15 border border-white/10 text-[11px] text-white/75">
              <span>
                <strong className="font-mono text-white">{listenValue}{listenUnit}</strong> {listenLabel}
              </span>
              <span className="opacity-35">·</span>
              <span>
                <strong className="font-mono text-sky-300">{daysActive}</strong> 天陪伴
              </span>
              <span className="opacity-35">·</span>
              <span>
                <strong className="font-mono text-fuchsia-300">{playlists.length}</strong> 自建歌单
              </span>
            </div>
          ) : (
            <div className="grid grid-cols-3 gap-2 pt-2 border-t border-white/15 relative z-10">
              <div
                className={`p-2.5 rounded-2xl border text-center ${
                  layout === 'vinyl'
                    ? 'bg-amber-950/20 border-amber-200/18'
                    : 'bg-black/20 border-white/12'
                }`}
              >
                <div className="text-[16px] font-bold font-mono text-white">
                  {listenValue}
                  <span className="text-[10px] font-normal text-white/60 ml-0.5">{listenUnit}</span>
                </div>
                <div className="text-[10px] text-white/60 mt-0.5">{listenLabel}</div>
              </div>
              <div
                className={`p-2.5 rounded-2xl border text-center ${
                  layout === 'vinyl'
                    ? 'bg-amber-950/20 border-amber-200/18'
                    : 'bg-black/20 border-white/12'
                }`}
              >
                <div className="text-[16px] font-bold font-mono text-sky-300">{daysActive}</div>
                <div className="text-[10px] text-white/60 mt-0.5">陪伴天数</div>
              </div>
              <div
                className={`p-2.5 rounded-2xl border text-center ${
                  layout === 'vinyl'
                    ? 'bg-amber-950/20 border-amber-200/18'
                    : 'bg-black/20 border-white/12'
                }`}
              >
                <div className="text-[16px] font-bold font-mono text-fuchsia-300">{playlists.length}</div>
                <div className="text-[10px] text-white/60 mt-0.5">自建歌单</div>
              </div>
            </div>
          ))}
      </div>

      {/* Liked Music + Platform Switcher + Heartbeat Mode */}
      {(() => {
        const parsePlCount = (pl?: { id: string; trackIds: string[]; tags: string[] }) => {
          if (!pl) return 0;
          const cachedLen = playlistTracksMap?.[pl.id]?.length || 0;
          const tagNum = pl.tags
            .map((tg) => {
              const m = tg.match(/(\d+)\s*首/);
              return m ? Number(m[1]) : 0;
            })
            .find((n) => n > 0) || 0;
          return Math.max(cachedLen, tagNum, pl.trackIds?.length || 0);
        };
        const wyLikedPl = (platformPlaylists?.wy || []).find((p) => /喜欢的音乐|我喜欢/i.test(p.title)) || platformPlaylists?.wy?.[0];
        const txLikedPl = (platformPlaylists?.tx || []).find(
          (p) => p.tags.includes('红心') || /我喜欢|最爱听|喜欢的音乐|红心/i.test(p.title)
        );
        const kgLikedPl =
          (platformPlaylists?.kg || []).find(
            (p) => p.tags.includes('红心') || /我喜欢|默认收藏|红心/i.test(p.title)
          ) || platformPlaylists?.kg?.[0];
        const bdLikedPl = (platformPlaylists?.bd || []).find(
          (p) => p.tags.includes('红心') || /我喜欢|喜欢的音乐|红心/i.test(p.title)
        );
        const wyAccLogged = platformAccounts.some((a) => a.id === 'wy' && a.loggedIn);
        const txAccLogged = platformAccounts.some((a) => a.id === 'tx' && a.loggedIn);
        const kgAccLogged = platformAccounts.some((a) => a.id === 'kg' && a.loggedIn);
        const bdAccLogged = platformAccounts.some((a) => a.id === 'bd' && a.loggedIn);
        const wyCount = wyAccLogged ? parsePlCount(wyLikedPl) : 0;
        const txCount = txAccLogged ? parsePlCount(txLikedPl) : 0;
        const bdCount = bdAccLogged ? parsePlCount(bdLikedPl) : 0;
        const kgCount = kgAccLogged ? parsePlCount(kgLikedPl) : 0;
        const localLikedCount = likedTrackIds.filter((id) => !id.startsWith('demo_')).length;
        const totalCount = wyCount + txCount + kgCount + bdCount + localLikedCount;
        const shownCount =
          profileLikedTab === 'WY'
            ? wyCount
            : profileLikedTab === 'TX'
            ? txCount
            : profileLikedTab === 'KG'
            ? kgCount
            : profileLikedTab === 'BD'
            ? bdCount
            : totalCount;
        const tabLabels: Array<{ id: 'ALL' | 'WY' | 'TX' | 'KG' | 'BD'; label: string }> = [
          { id: 'ALL', label: '全部' },
          { id: 'WY', label: '网易' },
          { id: 'TX', label: 'QQ' },
          { id: 'KG', label: '酷狗' },
          { id: 'BD', label: '波点' },
        ];
        const activeTabLabel = tabLabels.find((x) => x.id === profileLikedTab)?.label || profileLikedTab;
        return (
          <div className="p-3.5 rounded-[26px] liquid-glass-row space-y-2.5">
            <div className="flex items-center justify-between gap-3">
              <div
                onClick={() => openDetailOverlay('liked', `liked:${profileLikedTab}`, '我喜欢的音乐')}
                className="flex items-center gap-3 flex-1 cursor-pointer tap-spring min-w-0"
              >
                <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-rose-500/85 to-orange-400/75 border border-white/30 flex items-center justify-center shadow-lg shrink-0">
                  <svg className="w-6 h-6 text-white" viewBox="0 0 24 24" fill="currentColor">
                    <path d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z" />
                  </svg>
                </div>
                <div className="min-w-0">
                  <div className="text-[14.5px] font-bold text-white">我喜欢的音乐</div>
                  <div className="text-[11px] text-white/60 mt-0.5 truncate">
                    {profileLikedTab === 'ALL'
                      ? `${shownCount} 首红心 · 点击查看完整歌单`
                      : `${shownCount} 首 ${activeTabLabel} 红心 · 点击查看`}
                  </div>
                </div>
              </div>
              <button
                onClick={() => {
                  void playLikedTracks(profileLikedTab, activeTabLabel);
                }}
                className="px-3.5 py-2 rounded-full liquid-glass-pill flex items-center gap-1.5 text-[11.5px] font-semibold text-rose-100 tap-spring-sm shrink-0"
              >
                <svg className="w-3.5 h-3.5 text-rose-300" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M3 12h4l3-7 4 14 3-7h4" />
                </svg>
                <span>心动</span>
              </button>
            </div>

            {/* External platform switcher right on the Profile Liked card */}
            <div className="flex items-center gap-1 pt-1 border-t border-white/10">
              {tabLabels.map((t) => {
                const active = profileLikedTab === t.id;
                const isConnected =
                  t.id !== 'ALL' && platformAccounts.some((a) => a.id === t.id.toLowerCase() && a.loggedIn);
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setProfileLikedTab(t.id)}
                    className={`flex-1 py-1 rounded-full text-[10.5px] flex items-center justify-center gap-1 transition tap-spring-sm ${
                      active
                        ? 'bg-white/20 text-white font-semibold'
                        : 'text-white/55 hover:text-white/80 font-medium'
                    }`}
                  >
                    {t.id !== 'ALL' && (
                      <span className={`w-1.5 h-1.5 rounded-full ${isConnected ? 'bg-emerald-400' : 'bg-white/25'}`} />
                    )}
                    <span>{t.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        );
      })()}

      {/* Listen Together Duration Leaderboard (Collapsible — keeps Profile tidy!) */}
      <div className="p-4 rounded-[28px] liquid-glass glass-sheen space-y-3">
        <div
          onClick={() => setCoListenExpanded((v) => !v)}
          className="flex items-center justify-between gap-2 cursor-pointer tap-spring-sm"
        >
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h3 className="text-[15px] font-bold text-white/95">一起听时长排行榜</h3>
              {totalCoListenSec > 0 && (
                <span className="px-2 py-0.5 rounded-full bg-emerald-500/20 border border-emerald-300/35 text-[9.5px] font-mono font-semibold text-emerald-200">
                  共 {formatCoDuration(totalCoListenSec)}
                </span>
              )}
            </div>
            <div className="text-[10.5px] text-white/55 mt-0.5">
              {coListenRanking.length > 0
                ? `共 ${coListenRanking.length} 位好友 · 点击${coListenExpanded ? '收起' : '展开'}榜单`
                : '按双人同房实播时长从高到低排行 · 自动持久累计'}
            </div>
          </div>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setCoListenExpanded((v) => !v);
            }}
            className="px-2.5 py-1 rounded-full bg-white/10 border border-white/15 text-[10.5px] font-semibold text-white/80 flex items-center gap-1 tap-spring-sm shrink-0"
          >
            <span>{coListenExpanded ? '收起' : '展开'}</span>
            <svg
              className={`w-3.5 h-3.5 transition-transform duration-200 ${coListenExpanded ? 'rotate-180' : ''}`}
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
            >
              <path strokeLinecap="round" strokeLinejoin="round" d="M6 9l6 6 6-6" />
            </svg>
          </button>
        </div>

        {coListenExpanded && (coListenRanking.length === 0 ? (
          <div
            onClick={() => openSheet('listenTogether')}
            className="p-3.5 rounded-[20px] bg-white/6 border border-white/12 text-center space-y-1 tap-spring"
          >
            <div className="text-[12px] font-medium text-white/80">暂无一起听时长记录</div>
            <div className="text-[10px] text-white/50">
              和好友进入「一起听」房间共同播歌后，将自动记录共同听歌时长并生成排行
            </div>
          </div>
        ) : (
          <div className="space-y-2">
            {coListenRanking.slice(0, 10).map((item, idx) => {
              const pct = Math.max(8, Math.round((item.seconds / maxCoListenSec) * 100));
              const medal =
                idx === 0 ? '🥇' : idx === 1 ? '🥈' : idx === 2 ? '🥉' : `${idx + 1}`;
              const barColor =
                idx === 0
                  ? 'from-amber-400 via-rose-400 to-pink-500'
                  : idx === 1
                  ? 'from-sky-400 to-indigo-400'
                  : idx === 2
                  ? 'from-emerald-400 to-teal-400'
                  : 'from-white/45 to-white/25';

              const displayName = getPartnerDisplayName({
                key: item.key,
                uid: item.partnerUid,
                name: item.partnerName,
              });

              return (
                <div
                  key={item.key}
                  className="p-2.5 rounded-[20px] liquid-glass-row space-y-1.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="w-6 text-center text-[13px] font-bold font-mono text-white/80 shrink-0">
                        {medal}
                      </span>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className="text-[12.5px] font-semibold text-white truncate">
                            {displayName}
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              openRemarkEditor({
                                key: item.key,
                                uid: item.partnerUid,
                                name: item.partnerName,
                              })
                            }
                            aria-label="修改备注"
                            title="修改备注"
                            className="px-1.5 py-0.5 rounded-full bg-white/10 border border-white/15 text-[9.5px] text-white/70 hover:text-white tap-spring-sm shrink-0"
                          >
                            ✎
                          </button>
                          {listenTogether.isPartnerOnline(item) && (
                            <span className="w-2 h-2 rounded-full bg-emerald-400 shadow-[0_0_6px_#34d399] shrink-0" />
                          )}
                        </div>
                        <div className="text-[9.5px] text-white/50">
                          最近一起听：{formatLastCoTime(item.lastAt)}
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="text-[12px] font-bold font-mono text-emerald-300">
                        {formatCoDuration(item.seconds)}
                      </span>
                      <button
                        type="button"
                        disabled={listenTogether.isPartnerInCurrentRoom(item)}
                        onClick={() => listenTogether.invitePartner(item)}
                        className={`px-2.5 py-1 rounded-full text-[10px] font-semibold border ${
                          listenTogether.isPartnerInCurrentRoom(item)
                            ? 'bg-emerald-500/12 border-emerald-400/30 text-emerald-300/80 cursor-default'
                            : 'bg-emerald-500/20 border-emerald-400/45 text-emerald-300 tap-spring-sm'
                        }`}
                      >
                        {listenTogether.isPartnerInCurrentRoom(item) ? '已在房间' : '邀请'}
                      </button>
                    </div>
                  </div>
                  <div className="h-1.5 w-full rounded-full bg-white/10 overflow-hidden">
                    <div
                      className={`h-full rounded-full bg-gradient-to-r ${barColor} transition-all duration-500`}
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        ))}
      </div>

      {/* Top 8 Most-Listened Artists + Recent History + Top 5 Most-Played Tracks (Real Local Listening Stats, Never Empty!) */}
      {(() => {
        // Merge persisted play counts + existing play history (backfill for users upgrading from earlier versions)
        const statMap = new Map<string, { count: number; lastAt: number; track: typeof tracks[number] }>();
        for (const [tid, entry] of Object.entries(trackPlayCounts || {})) {
          if (entry?.track && !tid.startsWith('demo_')) {
            statMap.set(tid, { count: Math.max(1, entry.count || 1), lastAt: entry.lastAt || 0, track: entry.track });
          }
        }
        for (const h of history) {
          const snap = h.trackSnapshot || findTrackById(h.trackId);
          if (!snap || snap.id.startsWith('demo_')) continue;
          if (!statMap.has(snap.id)) {
            statMap.set(snap.id, { count: 1, lastAt: h.playedAt || 0, track: snap });
          }
        }
        const rankedSongs = Array.from(statMap.values()).sort(
          (a, b) => (b.count - a.count) || (b.lastAt - a.lastAt)
        );
        const top6Songs = rankedSongs.slice(0, 6);

        // Fallback pool ONLY when user has <6 played songs (so 3x2 grid NEVER looks incomplete!)
        const fallbackSongs: Array<{ count: number; lastAt: number; track: typeof tracks[number]; isFallback?: boolean }> = [];
        if (top6Songs.length < 6) {
          const usedIds = new Set(top6Songs.map((x) => x.track.id));
          const likedPool = likedTrackIds
            .map((id) => findTrackById(id))
            .filter((x): x is typeof tracks[number] => Boolean(x && !x.id.startsWith('demo_')));
          for (const t of [...likedPool, ...tracks.filter((x) => !x.id.startsWith('demo_'))]) {
            if (top6Songs.length + fallbackSongs.length >= 6) break;
            if (!usedIds.has(t.id)) {
              usedIds.add(t.id);
              fallbackSongs.push({ count: 0, lastAt: 0, track: t, isFallback: true });
            }
          }
        }
        const displayTop6 = [...top6Songs.map((x) => ({ ...x, isFallback: false })), ...fallbackSongs];

        // Aggregate Top 8 Artists by real listening counts
        const artistAgg = new Map<
          string,
          {
            name: string;
            count: number;
            lastAt: number;
            avatarUrl?: string;
            colors: [string, string];
            platform: 'WY' | 'TX' | 'KG' | 'KW' | 'MG';
            artistId?: string;
          }
        >();
        for (const item of rankedSongs) {
          const primaryName = (item.track.artist || '').split(/\s*[/、,]\s*/)[0]?.trim();
          if (!primaryName || primaryName === '未知歌手') continue;
          const prev = artistAgg.get(primaryName);
          const pf =
            item.track.platform === 'WY' ||
            item.track.platform === 'TX' ||
            item.track.platform === 'KG' ||
            item.track.platform === 'KW' ||
            item.track.platform === 'MG'
              ? item.track.platform
              : 'WY';
          if (prev) {
            prev.count += item.count;
            prev.lastAt = Math.max(prev.lastAt, item.lastAt);
            if (!prev.avatarUrl && item.track.coverUrl) prev.avatarUrl = item.track.coverUrl;
          } else {
            artistAgg.set(primaryName, {
              name: primaryName,
              count: item.count,
              lastAt: item.lastAt,
              avatarUrl: item.track.coverUrl,
              colors: [item.track.colors[0], item.track.colors[1]],
              platform: pf,
              artistId: item.track.artistId,
            });
          }
        }
        const top8Artists = Array.from(artistAgg.values())
          .sort((a, b) => (b.count - a.count) || (b.lastAt - a.lastAt))
          .slice(0, 8);

        // Backfill artists up to 8 if brand-new user hasn't listened to 8 distinct artists yet
        if (top8Artists.length < 8) {
          const seenAr = new Set(top8Artists.map((a) => a.name));
          for (const t of tracks.filter((x) => !x.id.startsWith('demo_'))) {
            if (top8Artists.length >= 8) break;
            const primaryName = (t.artist || '').split(/\s*[/、,]\s*/)[0]?.trim();
            if (!primaryName || seenAr.has(primaryName)) continue;
            seenAr.add(primaryName);
            const pf =
              t.platform === 'WY' || t.platform === 'TX' || t.platform === 'KG' || t.platform === 'KW' || t.platform === 'MG'
                ? t.platform
                : 'WY';
            top8Artists.push({
              name: primaryName,
              count: 0,
              lastAt: 0,
              avatarUrl: t.coverUrl,
              colors: [t.colors[0], t.colors[1]],
              platform: pf,
              artistId: t.artistId,
            });
          }
        }

        const top6Queue = displayTop6.map((x) => x.track);

        return (
          <>
            {/* Top 8 Most-Listened Artists */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between px-1">
                <div className="flex items-center gap-1.5">
                  <h3 className="text-[15px] font-semibold text-white/95">常听歌手</h3>
                  <span className="text-[10px] text-white/45">按实际听歌排行</span>
                </div>
                <span className="text-[10.5px] text-white/50">点击查看主页</span>
              </div>
              <div className="flex gap-3 overflow-x-auto no-scrollbar -mx-4 px-4 pb-1">
                {top8Artists.map((a, i) => (
                  <div
                    key={`${a.name}_${i}`}
                    onClick={() =>
                      openDetailOverlay('artist', a.artistId || `ar_${a.name}`, a.name, {
                        id: a.artistId || a.name,
                        name: a.name,
                        platform: a.platform,
                        avatarUrl: a.avatarUrl,
                        colors: a.colors,
                      })
                    }
                    className="shrink-0 w-[86px] p-2.5 rounded-[22px] liquid-glass-row flex flex-col items-center text-center tap-spring relative"
                  >
                    <div className="w-14 h-14 rounded-full overflow-hidden border-2 border-white/35 shadow-lg mb-2 relative">
                      <ArtCover colors={a.colors} coverUrl={a.avatarUrl} seed={i + 25} />
                    </div>
                    <div className="text-[11.5px] font-semibold text-white truncate w-full">{a.name}</div>
                    <div className="text-[9.5px] text-white/55 truncate w-full mt-0.5">
                      {a.count > 0 ? `听过 ${a.count} 次` : '待你常听'}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Recent History (Horizontal Compact Rectangular Cards, up to 10) */}
            {vis.showHistory && (
              <div className="space-y-2.5">
                <div className="flex items-center justify-between px-1">
                  <div className="flex items-center gap-2">
                    <h3 className="text-[15px] font-semibold text-white/95">最近播放</h3>
                    <span className="text-[10px] px-1.5 py-0.5 rounded bg-white/10 text-white/60">
                      近 {Math.min(history.length, 10)} 首
                    </span>
                  </div>
                  <button
                    onClick={() => openSheet('fullHistory')}
                    className="text-[11.5px] text-sky-300 font-medium tap-spring-sm"
                  >
                    全部 ({history.length}) →
                  </button>
                </div>
                {history.length === 0 ? (
                  <div className="p-3.5 rounded-[18px] liquid-glass-row text-center text-[11.5px] text-white/50">
                    暂无播放记录 · 播放任意歌曲后自动记录
                  </div>
                ) : (
                  <div className="flex gap-2.5 overflow-x-auto no-scrollbar -mx-4 px-4 pb-1">
                    {history.slice(0, 10).map((item, idx) => {
                      const t = item.trackSnapshot || findTrackById(item.trackId);
                      if (!t) return null;
                      return (
                        <div
                          key={`${item.trackId}_${idx}`}
                          onClick={() => void audioEngine.playTrack(t, tracks, false)}
                          className="shrink-0 w-[188px] p-2 rounded-[16px] liquid-glass-row flex items-center gap-2.5 tap-spring cursor-pointer"
                        >
                          <div className="w-11 h-11 rounded-[11px] overflow-hidden shrink-0 border border-white/15">
                            <ArtCover colors={t.colors} coverUrl={t.coverUrl} seed={idx + 1} />
                          </div>
                          <div className="min-w-0 flex-1">
                            <div className="text-[12.5px] font-semibold text-white truncate leading-tight">
                              {t.title}
                            </div>
                            <div className="flex items-center gap-1 mt-1">
                              <PlatformBadge platform={t.platform} trackId={t.id} />
                              <span className="text-[10px] text-white/55 truncate">{t.artist}</span>
                            </div>
                            <div className="text-[9px] text-white/40 mt-0.5 truncate">
                              {formatRelativeTime(item.playedAt)}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {/* Single-Track Loop 3x2 Cover Grid (Top 6 Most-Played Songs) */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between px-1">
                <div className="flex items-center gap-1.5">
                  <h3 className="text-[15px] font-semibold text-white/95">单曲循环</h3>
                  <span className="text-[10px] text-white/45">最常播放的 6 首</span>
                </div>
                {top6Queue.length > 0 && (
                  <button
                    type="button"
                    onClick={() => void audioEngine.playTrack(top6Queue[0], top6Queue, true)}
                    className="text-[11px] text-sky-300 font-medium tap-spring-sm"
                  >
                    播放全部 →
                  </button>
                )}
              </div>
              <div className="grid grid-cols-3 gap-2.5">
                {displayTop6.map((item, idx) => {
                  const t = item.track;
                  return (
                    <div
                      key={`${t.id}_${idx}`}
                      onClick={() => void audioEngine.playTrack(t, top6Queue, true)}
                      className="space-y-1.5 tap-spring cursor-pointer"
                    >
                      <div className="relative aspect-square w-full rounded-[18px] overflow-hidden border border-white/18 shadow-md">
                        <ArtCover colors={t.colors} coverUrl={t.coverUrl} seed={idx + 33} />
                        <span className="stage-dark-scope absolute top-1.5 right-1.5 px-1.5 py-[2px] rounded-full bg-black/62 backdrop-blur-md border border-white/20 text-[9.5px] font-mono font-bold text-white leading-none shadow">
                          {item.count > 0 ? `${item.count}次` : '待播'}
                        </span>
                      </div>
                      <div className="px-0.5">
                        <div className="text-[11.5px] font-semibold text-white truncate leading-tight">
                          {t.title}
                        </div>
                        <div className="text-[9.5px] text-white/50 truncate mt-0.5">{t.artist}</div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </>
        );
      })()}
    </section>
  );
};
