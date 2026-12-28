import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { usePlayerStore } from '../../store/usePlayerStore';
import { useLibraryStore } from '../../store/useLibraryStore';
import { aggregateArtistSearch, aggregateSearch } from '../../core/providers';
import {
  BILI_MAX_SINGLE_PART_SEC,
  expandBiliTrackIfMultiPart,
  hasBiliLinkOrBvid,
  parseBiliLinkToTracks,
} from '../../core/providers/biliProvider';
import { formatTime } from '../../core/presets';
import { audioEngine } from '../../core/audioEngine';
import { ArtCover } from '../glass/ArtCover';
import { getPlatformShortName, PlatformBadge } from '../glass/PlatformBadge';
import type { SearchArtist, UnifiedTrack } from '../../types/music';

const PLATFORMS = [
  { id: 'ALL', label: '全网聚合' },
  { id: 'WY', label: '网易' },
  { id: 'TX', label: 'QQ' },
  { id: 'KG', label: '酷狗' },
  { id: 'KW', label: '酷我' },
  { id: 'MG', label: '咪咕' },
  { id: 'BL', label: 'B站' },
  { id: 'Navidrome', label: 'Navidrome' },
  { id: '本地', label: '本地 FLAC' },
];

export const SearchOverlay: React.FC = () => {
  const {
    searchOpen,
    isFullPlayerOpen,
    currentPlayingId,
    setSearchOpen,
    openTrackMenu,
    openDetailOverlay,
    showToast,
  } = usePlayerStore(
    useShallow((s) => ({
      searchOpen: s.searchOpen,
      isFullPlayerOpen: s.isFullPlayerOpen,
      currentPlayingId: s.queue[s.currentIndex]?.id || null,
      setSearchOpen: s.setSearchOpen,
      openTrackMenu: s.openTrackMenu,
      openDetailOverlay: s.openDetailOverlay,
      showToast: s.showToast,
    }))
  );
  const { searchHistory, addSearchHistory, removeSearchHistory, clearSearchHistory } = useLibraryStore(
    useShallow((s) => ({
      searchHistory: s.searchHistory,
      addSearchHistory: s.addSearchHistory,
      removeSearchHistory: s.removeSearchHistory,
      clearSearchHistory: s.clearSearchHistory,
    }))
  );
  const [query, setQuery] = useState('');
  const [biliLinkInput, setBiliLinkInput] = useState('');
  const [biliParsing, setBiliParsing] = useState(false);
  const [expandedFromResults, setExpandedFromResults] = useState<UnifiedTrack[] | null>(null);
  const [expandedFilterQuery, setExpandedFilterQuery] = useState('');
  const [focusedTrackId, setFocusedTrackId] = useState<string | null>(null);
  const [platform, setPlatform] = useState('ALL');
  const [results, setResults] = useState<UnifiedTrack[]>([]);
  const [artists, setArtists] = useState<SearchArtist[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const searchSeqRef = useRef(0);
  const prevQueryRef = useRef('');
  const prevFullPlayerOpenRef = useRef(isFullPlayerOpen);
  const scrollAreaRef = useRef<HTMLDivElement | null>(null);
  const rowRefs = useRef<Map<string, HTMLDivElement>>(new Map());

  // When returning from FullPlayerStage back to SearchOverlay, locate & scroll to the played song
  useEffect(() => {
    const wasFullOpen = prevFullPlayerOpenRef.current;
    prevFullPlayerOpenRef.current = isFullPlayerOpen;
    if (wasFullOpen && !isFullPlayerOpen && searchOpen) {
      const targetId = currentPlayingId || focusedTrackId;
      if (targetId) {
        setFocusedTrackId(targetId);
        requestAnimationFrame(() => {
          const el = rowRefs.current.get(targetId);
          if (el) {
            el.scrollIntoView({ behavior: 'smooth', block: 'center' });
          }
        });
      }
    }
  }, [isFullPlayerOpen, searchOpen, currentPlayingId, focusedTrackId]);

  useEffect(() => {
    if (!searchOpen) return;
    let cancelled = false;
    const seq = ++searchSeqRef.current;
    const trimmed = query.trim();
    const isQueryChange = prevQueryRef.current !== query;
    prevQueryRef.current = query;

    // Immediately reset scroll position, pagination, and stale cross-platform state on platform/query switch
    if (scrollAreaRef.current) {
      scrollAreaRef.current.scrollTop = 0;
    }
    setPage(1);
    setHasMore(false);
    setLoadingMore(false);
    setExpandedFromResults(null);
    setExpandedFilterQuery('');
    if (!isQueryChange) {
      // Platform tab switched: clear stale platform artists & songs right away so old platform never lingers
      setArtists([]);
      setResults([]);
    }

    const delay = isQueryChange && trimmed ? 280 : 0;
    const timer = setTimeout(async () => {
      setLoading(true);
      try {
        const [tracksRes, artistsRes] = await Promise.all([
          aggregateSearch(trimmed, platform, 1),
          trimmed ? aggregateArtistSearch(trimmed, platform) : Promise.resolve([] as SearchArtist[]),
        ]);
        if (cancelled || seq !== searchSeqRef.current) return;

        // Strict platform boundary guard on rendered artists & tracks
        const safeTracks =
          platform === 'ALL' ? tracksRes : tracksRes.filter((t) => t.platform === platform);
        let safeArtists =
          platform === 'ALL' ? artistsRes : artistsRes.filter((a) => a.platform === platform);

        // If online artist endpoint returned empty for this platform, synthesize safely from matched tracks
        if (trimmed && safeArtists.length === 0 && safeTracks.length > 0) {
          safeArtists = await aggregateArtistSearch(trimmed, platform, safeTracks);
          if (cancelled || seq !== searchSeqRef.current) return;
          safeArtists =
            platform === 'ALL' ? safeArtists : safeArtists.filter((a) => a.platform === platform);
        }

        setResults(safeTracks);
        setArtists(trimmed ? safeArtists : []);
        const isOnlineSearch = Boolean(trimmed) && platform !== '本地' && platform !== 'Navidrome';
        setHasMore(isOnlineSearch && safeTracks.length > 0);
      } finally {
        if (!cancelled && seq === searchSeqRef.current) setLoading(false);
      }
    }, delay);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [searchOpen, query, platform]);

  const loadNextPage = useCallback(async () => {
    const trimmed = query.trim();
    if (loading || loadingMore || !hasMore || !trimmed) return;
    const nextPage = page + 1;
    const seq = searchSeqRef.current;
    const activePlat = platform;
    setLoadingMore(true);
    try {
      const more = await aggregateSearch(trimmed, activePlat, nextPage);
      if (seq !== searchSeqRef.current) return;
      const safeMore = activePlat === 'ALL' ? more : more.filter((t) => t.platform === activePlat);
      if (!safeMore.length) {
        setHasMore(false);
        return;
      }
      setResults((prev) => {
        const seen = new Set(prev.map((x) => x.id));
        const unique = safeMore.filter((x) => !seen.has(x.id));
        if (!unique.length) {
          setHasMore(false);
          return prev;
        }
        return [...prev, ...unique];
      });
      setPage(nextPage);
    } finally {
      if (seq === searchSeqRef.current) setLoadingMore(false);
    }
  }, [loading, loadingMore, hasMore, query, platform, page]);

  const handleParseBiliLink = useCallback(
    async (rawInput?: string) => {
      const text = (rawInput ?? biliLinkInput).trim();
      if (!text) {
        showToast('请先粘贴 B站分享链接、BV号或 av号');
        return;
      }
      if (!hasBiliLinkOrBvid(text)) {
        showToast('未识别到 B站链接或 BV/av 号，请检查分享文案');
        return;
      }
      setBiliParsing(true);
      try {
        const tracks = await parseBiliLinkToTracks(text);
        if (tracks.length > 0) {
          if (tracks.length > 1) {
            setExpandedFromResults((prev) => prev ?? results);
          } else {
            setExpandedFromResults(null);
          }
          setExpandedFilterQuery('');
          setResults(tracks);
          setArtists([]);
          setHasMore(false);
          setBiliLinkInput('');
          showToast(
            tracks.length > 1
              ? `解析成功 · 已展开 ${tracks.length} 个分P纯音频`
              : `解析成功 · 点击即可播放「${tracks[0].title}」`
          );
        } else {
          showToast('未能解析该 B站链接，请确认视频未失效或为公开视频');
        }
      } catch {
        showToast('B站链接解析失败，请稍后重试');
      } finally {
        setBiliParsing(false);
      }
    },
    [biliLinkInput, showToast]
  );

  const handlePasteAndParseBili = useCallback(async () => {
    try {
      if (navigator.clipboard && typeof navigator.clipboard.readText === 'function') {
        const clip = (await navigator.clipboard.readText()).trim();
        if (clip) {
          setBiliLinkInput(clip);
          if (hasBiliLinkOrBvid(clip)) {
            void handleParseBiliLink(clip);
            return;
          }
          showToast('已粘贴剪贴板内容，但未检测到 B站链接');
          return;
        }
      }
      showToast('请长按上方输入框手动粘贴 B站分享链接');
    } catch {
      showToast('请长按上方输入框手动粘贴 B站分享链接');
    }
  }, [handleParseBiliLink, showToast]);

  const handleTrackClick = useCallback(
    async (t: UnifiedTrack) => {
      if (query.trim()) addSearchHistory(query);
      setFocusedTrackId(t.id);

      // Smart guard for long Bilibili videos (e.g. 419-min Jay Chou collection):
      // Auto-check if it's a multi-P collection and expand into individual 3~5 min songs!
      if (t.platform === 'BL' && !t.platformId?.includes('::') && (t.duration || 0) > 600) {
        setBiliParsing(true);
        try {
          const expanded = await expandBiliTrackIfMultiPart(t);
          if (expanded.length > 1) {
            setExpandedFromResults(results);
            setExpandedFilterQuery('');
            setResults(expanded);
            setHasMore(false);
            setFocusedTrackId(null);
            if (scrollAreaRef.current) {
              scrollAreaRef.current.scrollTop = 0;
            }
            showToast(`已展开 B站多P合集（共 ${expanded.length} 首），请选择想听的分段播放`);
            return;
          }
          const single = expanded[0] || t;
          if ((single.duration || 0) > BILI_MAX_SINGLE_PART_SEC) {
            const mins = Math.round((single.duration || 0) / 60);
            showToast(`该单P视频长达 ${mins} 分钟（非分P合集），超出本地缓存上限（60分钟），建议选分P合集或单曲`);
            return;
          }
          void audioEngine.playTrack(single, results, true);
          return;
        } finally {
          setBiliParsing(false);
        }
      }

      if (t.platform === 'BL' && (t.duration || 0) > BILI_MAX_SINGLE_PART_SEC) {
        const mins = Math.round((t.duration || 0) / 60);
        showToast(`该单P视频长达 ${mins} 分钟，超出本地缓存上限（60分钟）`);
        return;
      }

      // Keep SearchOverlay open underneath FullPlayerStage so returning from player lands right back on this song!
      void audioEngine.playTrack(t, results, true);
    },
    [addSearchHistory, query, results, showToast]
  );

  const handleScroll = (e: React.UIEvent<HTMLDivElement>) => {
    if (expandedFromResults) return;
    const el = e.currentTarget;
    if (el.scrollHeight - el.scrollTop - el.clientHeight < 260) {
      void loadNextPage();
    }
  };

  const trimmedExpandedFilter = expandedFilterQuery.trim().toLowerCase();
  const visibleResults =
    expandedFromResults && trimmedExpandedFilter
      ? results.filter(
          (item) =>
            item.title.toLowerCase().includes(trimmedExpandedFilter) ||
            item.artist.toLowerCase().includes(trimmedExpandedFilter)
        )
      : results;

  return (
    <section
      style={{
        paddingTop: 'calc(18px + var(--safe-top))',
        paddingBottom: 'calc(20px + var(--safe-bottom))',
      }}
      className={`full-player liquid-glass-dark flex flex-col px-4 ${searchOpen ? 'open' : ''}`}
    >
      <div className="flex items-center gap-2.5 mb-3">
        <div className="flex-1 h-11 px-4 rounded-full liquid-glass flex items-center gap-2">
          <svg className="w-4 h-4 text-white/60 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
            <circle cx="11" cy="11" r="7" />
            <path strokeLinecap="round" d="M20 20l-3.5-3.5" />
          </svg>
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && query.trim()) {
                addSearchHistory(query);
              }
            }}
            placeholder={
              platform === 'BL'
                ? '搜 B站标题，或直接粘贴 b23.tv / BV 分享链接...'
                : '搜索歌曲、歌手或跨平台来源...'
            }
            className="bg-transparent border-none outline-none text-[13px] text-white placeholder-white/45 flex-1 min-w-0"
            style={{ backgroundColor: 'transparent' }}
          />
          {query && (
            <button onClick={() => setQuery('')} className="text-white/50 text-xs px-1">
              ✕
            </button>
          )}
        </div>
        <button
          onClick={() => setSearchOpen(false)}
          className="px-2.5 py-2 text-[13px] font-medium text-white/80 tap-spring-sm"
        >
          取消
        </button>
      </div>

      <div className="flex gap-1.5 mb-3.5 overflow-x-auto no-scrollbar">
        {PLATFORMS.map((p) => (
          <button
            key={p.id}
            onClick={() => {
              if (platform !== p.id) setPlatform(p.id);
            }}
            className={`px-3 py-1 rounded-full text-[11px] shrink-0 transition ${
              platform === p.id
                ? 'bg-white/22 border border-white/35 font-semibold text-white'
                : 'bg-white/6 border border-white/15 font-medium text-white/70'
            }`}
          >
            {p.label}
          </button>
        ))}
      </div>

      {/* Dedicated Bilibili Share-Link Direct Audio Extractor when BL tab is selected */}
      {platform === 'BL' && (
        <div className="mb-3 p-2.5 rounded-[20px] liquid-glass border border-pink-400/30 space-y-2">
          <div className="flex items-center justify-between gap-2 px-0.5">
            <span className="text-[11.5px] font-semibold text-pink-200 flex items-center gap-1.5">
              <span className="px-1.5 py-[1px] rounded bg-pink-500/25 border border-pink-400/40 text-[9.5px] font-bold">
                直提音源
              </span>
              <span>B站分享链接快速解析（支持多P分集）</span>
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            <input
              type="text"
              value={biliLinkInput}
              onChange={(e) => setBiliLinkInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && biliLinkInput.trim()) {
                  void handleParseBiliLink();
                }
              }}
              placeholder="扔进整段分享文案 / b23.tv / BV号..."
              className="flex-1 min-w-0 h-9 px-3 rounded-full bg-white/8 border border-white/15 text-[12px] text-white placeholder-white/45 outline-none"
            />
            <button
              type="button"
              disabled={biliParsing}
              onClick={() => void handlePasteAndParseBili()}
              className="px-2.5 h-9 rounded-full bg-white/10 border border-white/20 text-[11px] font-semibold text-white/90 whitespace-nowrap shrink-0 tap-spring-sm"
            >
              粘贴
            </button>
            <button
              type="button"
              disabled={biliParsing}
              onClick={() => void handleParseBiliLink()}
              className="px-3 h-9 rounded-full bg-pink-500/30 border border-pink-400/50 text-[11px] font-semibold text-pink-100 whitespace-nowrap shrink-0 tap-spring-sm disabled:opacity-50"
            >
              {biliParsing ? '解析中...' : '解析'}
            </button>
          </div>
        </div>
      )}

      {/* Pinned header when viewing an expanded Bilibili multi-P collection (always visible while scrolling) */}
      {expandedFromResults && (
        <div className="mb-2.5 p-2.5 rounded-[18px] bg-pink-500/15 border border-pink-400/35 space-y-2 shrink-0">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11.5px] font-semibold text-pink-200 truncate">
              已展开 B站多P合集（{trimmedExpandedFilter ? `${visibleResults.length}/${results.length}` : `共 ${results.length}`} 首）
            </span>
            <div className="flex items-center gap-1.5 shrink-0">
              {visibleResults.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setFocusedTrackId(visibleResults[0].id);
                    void audioEngine.playTrack(visibleResults[0], results, true);
                  }}
                  className="px-2.5 py-1 rounded-full bg-pink-500/30 border border-pink-300/45 text-[10.5px] font-semibold text-white shrink-0 tap-spring-sm"
                >
                  播放全部
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setResults(expandedFromResults);
                  setExpandedFromResults(null);
                  setExpandedFilterQuery('');
                }}
                className="px-2.5 py-1 rounded-full bg-white/12 border border-white/20 text-[10.5px] font-semibold text-white shrink-0 tap-spring-sm"
              >
                返回搜索列表
              </button>
            </div>
          </div>
          <div className="relative flex items-center">
            <svg
              className="w-3.5 h-3.5 text-white/50 absolute left-3 pointer-events-none"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
            >
              <circle cx="11" cy="11" r="7" />
              <path strokeLinecap="round" d="M20 20l-3.5-3.5" />
            </svg>
            <input
              type="text"
              value={expandedFilterQuery}
              onChange={(e) => {
                setExpandedFilterQuery(e.target.value);
                if (scrollAreaRef.current) scrollAreaRef.current.scrollTop = 0;
              }}
              placeholder="在当前多P合集内搜索歌名..."
              className="w-full pl-8 pr-8 py-1.5 rounded-full bg-black/25 border border-white/18 text-[12px] text-white placeholder-white/45 outline-none focus:border-pink-300/60"
            />
            {expandedFilterQuery && (
              <button
                type="button"
                onClick={() => setExpandedFilterQuery('')}
                className="absolute right-2.5 w-5 h-5 rounded-full flex items-center justify-center text-white/55 hover:text-white text-[11px]"
                aria-label="清空合集内搜索"
              >
                ✕
              </button>
            )}
          </div>
        </div>
      )}

      <div
        ref={scrollAreaRef}
        onScroll={handleScroll}
        className="flex-1 overflow-y-auto no-scrollbar smooth-scroll space-y-2 pb-4"
      >
        {/* Persistent Deletable Search History */}
        {!query.trim() && searchHistory.length > 0 && (
          <div className="p-3 rounded-[22px] liquid-glass space-y-2 mb-2">
            <div className="flex items-center justify-between px-0.5">
              <span className="text-[11.5px] font-semibold text-white/80">搜索记录</span>
              <button
                onClick={clearSearchHistory}
                className="text-[10.5px] text-white/50 hover:text-rose-300 tap-spring-sm"
              >
                清空
              </button>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {searchHistory.map((kw) => (
                <div
                  key={kw}
                  className="inline-flex items-center gap-1 pl-2.5 pr-1.5 py-1 rounded-full bg-white/10 border border-white/18 text-[11px] text-white/90"
                >
                  <button
                    onClick={() => {
                      setQuery(kw);
                      addSearchHistory(kw);
                    }}
                    className="max-w-[140px] truncate tap-spring-sm"
                  >
                    {kw}
                  </button>
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      removeSearchHistory(kw);
                    }}
                    aria-label={`删除搜索记录 ${kw}`}
                    className="w-4 h-4 rounded-full flex items-center justify-center text-white/45 hover:text-rose-300 text-[10px] leading-none"
                  >
                    ✕
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Related Artists Row (click any artist to open their songlist in DetailOverlay) */}
        {!loading && query.trim() && artists.length > 0 && (
          <div className="pb-2">
            <div className="flex items-center justify-between px-1 mb-2">
              <span className="text-[13px] font-bold text-white/90">相关歌手</span>
              <span className="text-[10px] text-white/45">点击查看歌手歌单</span>
            </div>
            <div className="flex gap-3.5 overflow-x-auto no-scrollbar px-0.5 pb-1">
              {artists.map((ar, idx) => (
                <button
                  key={`${ar.id}_${idx}`}
                  type="button"
                  onClick={() => {
                    if (query.trim()) addSearchHistory(query);
                    openDetailOverlay('artist', ar.id, ar.name, ar);
                  }}
                  className="w-[68px] shrink-0 flex flex-col items-center gap-1.5 tap-spring"
                >
                  <div className="relative w-[60px] h-[60px]">
                    <div className="w-full h-full rounded-full overflow-hidden border border-white/25 shadow-md">
                      <ArtCover colors={ar.colors} coverUrl={ar.avatarUrl} seed={idx + 31} />
                    </div>
                    {platform === 'ALL' && (
                      <span className="stage-dark-scope absolute -bottom-0.5 -right-0.5 px-1.5 py-[1px] rounded-full bg-slate-900/85 border border-white/25 text-[8px] font-bold text-white leading-tight shadow">
                        {getPlatformShortName(ar.platform)}
                      </span>
                    )}
                  </div>
                  <span className="w-full text-[11px] font-medium text-white/90 text-center truncate">
                    {ar.name}
                  </span>
                </button>
              ))}
            </div>
          </div>
        )}

        {loading ? (
          <div className="text-center py-12 text-xs text-white/55">正在聚合检索跨平台曲库...</div>
        ) : visibleResults.length === 0 && artists.length === 0 ? (
          <div className="text-center py-12 text-xs text-white/50">
            {expandedFromResults && trimmedExpandedFilter
              ? `当前合集内未找到包含「${expandedFilterQuery.trim()}」的曲目`
              : '当前筛选源暂无匹配，可切回「全网聚合」或输入关键词搜索'}
          </div>
        ) : (
          <>
            {visibleResults.map((t, i) => {
              const isFocused = t.id === currentPlayingId || t.id === focusedTrackId;
              return (
              <div
                key={`${t.id}_${i}`}
                ref={(el) => {
                  if (el) rowRefs.current.set(t.id, el);
                  else rowRefs.current.delete(t.id);
                }}
                onClick={() => void handleTrackClick(t)}
                className={`p-2.5 rounded-[20px] liquid-glass-row flex items-center gap-3 tap-spring transition ${
                  isFocused ? 'ring-1 ring-rose-400/55 bg-white/12' : ''
                }`}
              >
                <div className="w-11 h-11 rounded-[13px] overflow-hidden border border-white/20 shrink-0">
                  <ArtCover colors={t.colors} coverUrl={t.coverUrl} seed={i + 1} />
                </div>
                <div className="min-w-0 flex-1">
                  <div className={`text-[13.5px] font-semibold truncate ${isFocused ? 'text-rose-300' : ''}`}>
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
                    <PlatformBadge platform={t.platform} trackId={t.id} />
                    {t.platform === 'BL' && t.duration > 0 && (
                      <span className="px-1.5 py-[1px] rounded bg-white/8 text-[9px] font-mono text-white/65 shrink-0">
                        {t.duration >= 3600 ? `${Math.round(t.duration / 60)}分钟` : formatTime(t.duration)}
                      </span>
                    )}
                    <span className="text-[11px] text-white/60 truncate">{t.artist}</span>
                  </div>
                </div>
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    openTrackMenu(t);
                  }}
                  className="w-7 h-8 flex items-center justify-center text-white/45 hover:text-white tap-spring-sm"
                >
                  <svg className="w-4 h-4" viewBox="0 0 24 24" fill="currentColor">
                    <circle cx="12" cy="5" r="1.7" />
                    <circle cx="12" cy="12" r="1.7" />
                    <circle cx="12" cy="19" r="1.7" />
                  </svg>
                </button>
              </div>
              );
            })}

            {hasMore && (
              <div className="pt-2 pb-4 flex justify-center">
                <button
                  disabled={loadingMore}
                  onClick={() => void loadNextPage()}
                  className="px-4 py-2 rounded-full liquid-glass text-[11.5px] text-white/75 tap-spring-sm"
                >
                  {loadingMore ? '正在加载更多曲目...' : '继续加载更多'}
                </button>
              </div>
            )}
          </>
        )}
      </div>
    </section>
  );
};
