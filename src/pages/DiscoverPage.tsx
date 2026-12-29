import React, { useEffect, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { usePlayerStore } from '../store/usePlayerStore';
import { audioEngine } from '../core/audioEngine';
import {
  fetchWyAllCharts,
  fetchWyHotChart,
  fetchWyPublicPlaylists,
  type ChartCategory,
  type PublicChartItem,
} from '../core/providers/wyProvider';
import { fetchTxAllCharts, fetchTxHotChart } from '../core/providers/txProvider';
import { fetchKgAllCharts, fetchKgHotChart } from '../core/providers/kgProvider';
import { ArtCover } from '../components/glass/ArtCover';
import { PlatformBadge } from '../components/glass/PlatformBadge';
import { pickColorPalette } from '../core/presets';
import type { MixedPlaylist, UnifiedTrack } from '../types/music';

type DiscoverPlatform = 'wy' | 'tx' | 'kg';
type DiscoverSubTab = 'charts' | 'new' | 'playlists';
type ChartFilter = 'all' | ChartCategory;

const FALLBACK_CHARTS: Record<DiscoverPlatform, PublicChartItem[]> = {
  wy: [
    { id: 'wy_chart_19723756', boardId: '19723756', title: '飙升榜', subtitle: '刚刚更新', category: 'hot', categoryLabel: '热门官方', gradient: 'from-indigo-500 via-violet-500 to-purple-500' },
    { id: 'wy_chart_3779629', boardId: '3779629', title: '新歌榜', subtitle: '每日更新', category: 'hot', categoryLabel: '热门官方', gradient: 'from-emerald-500 via-green-500 to-teal-400' },
    { id: 'wy_chart_2884035', boardId: '2884035', title: '原创榜', subtitle: '每周四更新', category: 'hot', categoryLabel: '热门官方', gradient: 'from-sky-500 via-cyan-400 to-blue-400' },
    { id: 'wy_chart_3778678', boardId: '3778678', title: '热歌榜', subtitle: '全网热播', category: 'hot', categoryLabel: '热门官方', gradient: 'from-rose-500 via-pink-500 to-red-400' },
    { id: 'wy_chart_2809513713', boardId: '2809513713', title: '欧美热歌榜', subtitle: '国际流行', category: 'region', categoryLabel: '地区榜', gradient: 'from-red-500 via-rose-400 to-orange-400' },
    { id: 'wy_chart_5059644681', boardId: '5059644681', title: '日语榜', subtitle: '日系精选', category: 'region', categoryLabel: '地区榜', gradient: 'from-teal-500 via-emerald-400 to-cyan-400' },
    { id: 'wy_chart_745956260', boardId: '745956260', title: '韩语榜', subtitle: 'K-Pop 热门', category: 'region', categoryLabel: '地区榜', gradient: 'from-sky-500 via-indigo-400 to-purple-400' },
    { id: 'wy_chart_991319590', boardId: '991319590', title: '说唱榜', subtitle: '每周更新', category: 'genre', categoryLabel: '曲风特色', gradient: 'from-amber-500 via-orange-500 to-yellow-400' },
    { id: 'wy_chart_1978921795', boardId: '1978921795', title: '电音榜', subtitle: '节奏电音', category: 'genre', categoryLabel: '曲风特色', gradient: 'from-fuchsia-500 via-purple-500 to-pink-500' },
    { id: 'wy_chart_71385702', boardId: '71385702', title: 'ACG 音乐榜', subtitle: '二次元精选', category: 'genre', categoryLabel: '曲风特色', gradient: 'from-pink-500 via-rose-500 to-fuchsia-400' },
    { id: 'wy_chart_5059661515', boardId: '5059661515', title: '民谣榜', subtitle: '吉他民谣', category: 'genre', categoryLabel: '曲风特色', gradient: 'from-emerald-600 via-teal-500 to-sky-400' },
    { id: 'wy_chart_5059633707', boardId: '5059633707', title: '摇滚榜', subtitle: '摇滚现场', category: 'genre', categoryLabel: '曲风特色', gradient: 'from-orange-600 via-red-500 to-rose-500' },
    { id: 'wy_chart_5059642708', boardId: '5059642708', title: '国风榜', subtitle: '古风雅韵', category: 'genre', categoryLabel: '曲风特色', gradient: 'from-cyan-500 via-teal-400 to-emerald-400' },
    { id: 'wy_chart_60198', boardId: '60198', title: '美国 Billboard 榜', subtitle: '全球公告牌', category: 'global', categoryLabel: '全球榜单', gradient: 'from-blue-600 via-indigo-500 to-violet-500' },
    { id: 'wy_chart_180106', boardId: '180106', title: 'UK 排行榜周榜', subtitle: '英国单曲榜', category: 'global', categoryLabel: '全球榜单', gradient: 'from-rose-600 via-red-500 to-amber-500' },
  ],
  tx: [
    { id: 'tx_chart_62', boardId: '62', title: '飙升榜', subtitle: '实时飙升', category: 'hot', categoryLabel: '热门官方', gradient: 'from-indigo-500 via-blue-500 to-cyan-400' },
    { id: 'tx_chart_26', boardId: '26', title: '热歌榜', subtitle: '每日更新', category: 'hot', categoryLabel: '热门官方', gradient: 'from-rose-500 via-pink-500 to-orange-400' },
    { id: 'tx_chart_27', boardId: '27', title: '新歌榜', subtitle: '最新首发', category: 'hot', categoryLabel: '热门官方', gradient: 'from-emerald-500 via-teal-500 to-green-400' },
    { id: 'tx_chart_4', boardId: '4', title: '流行指数榜', subtitle: '趋势风向', category: 'hot', categoryLabel: '热门官方', gradient: 'from-amber-500 via-orange-500 to-yellow-400' },
    { id: 'tx_chart_5', boardId: '5', title: '内地榜', subtitle: '华语内地', category: 'region', categoryLabel: '地区榜', gradient: 'from-rose-500 via-red-400 to-amber-400' },
    { id: 'tx_chart_59', boardId: '59', title: '香港地区榜', subtitle: '港乐热榜', category: 'region', categoryLabel: '地区榜', gradient: 'from-sky-500 via-blue-400 to-indigo-400' },
    { id: 'tx_chart_61', boardId: '61', title: '台湾地区榜', subtitle: '台湾流行', category: 'region', categoryLabel: '地区榜', gradient: 'from-teal-500 via-emerald-400 to-cyan-400' },
    { id: 'tx_chart_3', boardId: '3', title: '欧美榜', subtitle: '欧美热单', category: 'region', categoryLabel: '地区榜', gradient: 'from-violet-500 via-purple-500 to-fuchsia-400' },
    { id: 'tx_chart_16', boardId: '16', title: '韩国榜', subtitle: 'K-Pop 热门', category: 'region', categoryLabel: '地区榜', gradient: 'from-sky-500 via-indigo-400 to-blue-400' },
    { id: 'tx_chart_17', boardId: '17', title: '日本榜', subtitle: 'J-Pop 精选', category: 'region', categoryLabel: '地区榜', gradient: 'from-pink-500 via-rose-400 to-red-400' },
    { id: 'tx_chart_58', boardId: '58', title: '说唱榜', subtitle: '嘻哈热榜', category: 'genre', categoryLabel: '曲风特色', gradient: 'from-orange-500 via-amber-500 to-red-400' },
    { id: 'tx_chart_57', boardId: '57', title: '电音榜', subtitle: '电子节拍', category: 'genre', categoryLabel: '曲风特色', gradient: 'from-cyan-500 via-teal-500 to-emerald-400' },
    { id: 'tx_chart_28', boardId: '28', title: '网络歌曲榜', subtitle: '全网洗脑', category: 'genre', categoryLabel: '曲风特色', gradient: 'from-fuchsia-500 via-pink-500 to-rose-400' },
    { id: 'tx_chart_65', boardId: '65', title: '国风热歌榜', subtitle: '古风戏腔', category: 'genre', categoryLabel: '曲风特色', gradient: 'from-emerald-500 via-green-500 to-teal-400' },
    { id: 'tx_chart_108', boardId: '108', title: '美国公告牌榜', subtitle: 'Billboard', category: 'global', categoryLabel: '全球榜单', gradient: 'from-indigo-600 via-violet-500 to-purple-500' },
  ],
  kg: [
    { id: 'kg_chart_8888', boardId: '8888', title: '酷狗 TOP500', subtitle: '每日更新', category: 'hot', categoryLabel: '热门官方', gradient: 'from-sky-500 via-blue-500 to-indigo-500' },
    { id: 'kg_chart_6666', boardId: '6666', title: '酷狗飙升榜', subtitle: '刚刚更新', category: 'hot', categoryLabel: '热门官方', gradient: 'from-indigo-500 via-violet-500 to-purple-500' },
    { id: 'kg_chart_52144', boardId: '52144', title: '抖音热歌榜', subtitle: '短视频热曲', category: 'hot', categoryLabel: '热门官方', gradient: 'from-rose-500 via-pink-500 to-fuchsia-500' },
    { id: 'kg_chart_52767', boardId: '52767', title: '快手热歌榜', subtitle: '热门趋势', category: 'hot', categoryLabel: '热门官方', gradient: 'from-amber-500 via-orange-500 to-yellow-400' },
    { id: 'kg_chart_33165', boardId: '33165', title: '粤语金曲榜', subtitle: '港乐经典', category: 'region', categoryLabel: '地区榜', gradient: 'from-red-500 via-rose-500 to-orange-400' },
    { id: 'kg_chart_4681', boardId: '4681', title: '欧美金曲榜', subtitle: '国际热单', category: 'region', categoryLabel: '地区榜', gradient: 'from-purple-500 via-fuchsia-500 to-pink-400' },
    { id: 'kg_chart_4673', boardId: '4673', title: '韩国榜', subtitle: 'K-Pop 精选', category: 'region', categoryLabel: '地区榜', gradient: 'from-sky-500 via-indigo-400 to-blue-400' },
    { id: 'kg_chart_4672', boardId: '4672', title: '日本榜', subtitle: '日系热曲', category: 'region', categoryLabel: '地区榜', gradient: 'from-pink-500 via-rose-400 to-red-400' },
    { id: 'kg_chart_33161', boardId: '33161', title: '国风热歌榜', subtitle: '古风雅韵', category: 'genre', categoryLabel: '曲风特色', gradient: 'from-emerald-500 via-teal-500 to-cyan-400' },
    { id: 'kg_chart_24971', boardId: '24971', title: 'DJ 热歌榜', subtitle: '车载动感', category: 'genre', categoryLabel: '曲风特色', gradient: 'from-cyan-500 via-sky-500 to-blue-400' },
    { id: 'kg_chart_33162', boardId: '33162', title: 'ACG 新歌榜', subtitle: '动漫热歌', category: 'genre', categoryLabel: '曲风特色', gradient: 'from-pink-500 via-rose-400 to-purple-400' },
    { id: 'kg_chart_33163', boardId: '33163', title: '影视金曲榜', subtitle: '热播 OST', category: 'genre', categoryLabel: '曲风特色', gradient: 'from-amber-500 via-orange-400 to-rose-400' },
  ],
};

const PLATFORM_LABELS: Record<DiscoverPlatform, string> = {
  wy: '网易云',
  tx: 'QQ音乐',
  kg: '酷狗',
};

const CHART_CATEGORY_TABS: Array<{ id: ChartFilter; label: string }> = [
  { id: 'all', label: '全部榜单' },
  { id: 'hot', label: '热门官方' },
  { id: 'region', label: '地区榜' },
  { id: 'genre', label: '曲风特色' },
  { id: 'global', label: '全球榜' },
];

const PLAYLIST_CATS = [
  '全部',
  '华语',
  '粤语',
  '欧美',
  '日语',
  '韩语',
  '流行',
  '摇滚',
  '民谣',
  '电子',
  '说唱',
  '古风',
  '轻音乐',
  'ACG',
  '影视原声',
];

const DISCOVER_CACHE_TTL_MS = 10 * 60 * 1000; // 10 minutes in-memory cache across tab/platform switches
const liveChartsCache: Partial<Record<DiscoverPlatform, { data: PublicChartItem[]; ts: number }>> = {};
const newSongsCache: Partial<Record<DiscoverPlatform, { data: UnifiedTrack[]; ts: number }>> = {};
const publicPlaylistsCache = new Map<string, { data: MixedPlaylist[]; ts: number }>();

export const DiscoverPage: React.FC = () => {
  const [platform, setPlatform] = useState<DiscoverPlatform>('wy');
  const [subTab, setSubTab] = useState<DiscoverSubTab>('charts');
  const [chartFilter, setChartFilter] = useState<ChartFilter>('all');
  const [playlistCat, setPlaylistCat] = useState<string>('全部');
  const [charts, setCharts] = useState<PublicChartItem[]>(FALLBACK_CHARTS.wy);
  const [chartsLoading, setChartsLoading] = useState(false);
  const [newSongs, setNewSongs] = useState<UnifiedTrack[]>([]);
  const [publicPlaylists, setPublicPlaylists] = useState<MixedPlaylist[]>([]);
  const [loading, setLoading] = useState(false);

  const { openDetailOverlay, openTrackMenu, showToast } = usePlayerStore(
    useShallow((s) => ({
      openDetailOverlay: s.openDetailOverlay,
      openTrackMenu: s.openTrackMenu,
      showToast: s.showToast,
    }))
  );

  const cyclePlatform = () => {
    const order: DiscoverPlatform[] = ['wy', 'tx', 'kg'];
    const next = order[(order.indexOf(platform) + 1) % order.length];
    setPlatform(next);
    showToast(`发现页已切换至公共源：${PLATFORM_LABELS[next]}`);
  };

  // Load FULL live chart directory for WY / TX / KG (cached 10m so switching platforms never re-fetches!)
  useEffect(() => {
    let cancelled = false;
    const cached = liveChartsCache[platform];
    if (cached && cached.data.length && Date.now() - cached.ts < DISCOVER_CACHE_TTL_MS) {
      setCharts(cached.data);
      setChartsLoading(false);
      return;
    }

    setCharts(cached?.data?.length ? cached.data : FALLBACK_CHARTS[platform]);
    setChartsLoading(true);
    const loader =
      platform === 'wy'
        ? fetchWyAllCharts()
        : platform === 'tx'
        ? fetchTxAllCharts()
        : fetchKgAllCharts();

    void loader.then((liveList) => {
      if (cancelled) return;
      if (liveList.length >= 10) {
        liveChartsCache[platform] = { data: liveList, ts: Date.now() };
        setCharts(liveList);
      }
      setChartsLoading(false);
    });

    return () => {
      cancelled = true;
    };
  }, [platform]);

  useEffect(() => {
    let cancelled = false;
    if (subTab === 'new') {
      const cached = newSongsCache[platform];
      if (cached && cached.data.length && Date.now() - cached.ts < DISCOVER_CACHE_TTL_MS) {
        setNewSongs(cached.data);
        setLoading(false);
        return;
      }
      setLoading(true);
      const loader =
        platform === 'wy'
          ? fetchWyHotChart('3779629')
          : platform === 'tx'
          ? fetchTxHotChart(27)
          : fetchKgHotChart(6666);
      void loader.then((list) => {
        if (!cancelled) {
          if (list.length) {
            newSongsCache[platform] = { data: list, ts: Date.now() };
          }
          setNewSongs(list);
          setLoading(false);
        }
      });
    } else if (subTab === 'playlists') {
      const cacheKey = `${platform}::${playlistCat}`;
      const cached = publicPlaylistsCache.get(cacheKey);
      if (cached && cached.data.length && Date.now() - cached.ts < DISCOVER_CACHE_TTL_MS) {
        setPublicPlaylists(cached.data);
        setLoading(false);
        return;
      }
      setLoading(true);
      void fetchWyPublicPlaylists(platform, playlistCat).then((list) => {
        if (!cancelled) {
          if (list.length) {
            publicPlaylistsCache.set(cacheKey, { data: list, ts: Date.now() });
          }
          setPublicPlaylists(list);
          setLoading(false);
        }
      });
    }
    return () => {
      cancelled = true;
    };
  }, [platform, subTab, playlistCat]);

  const sections: Array<{ key: ChartCategory; title: string; items: PublicChartItem[] }> = (
    [
      { key: 'hot', title: '热门官方榜' },
      { key: 'region', title: '地区榜' },
      { key: 'genre', title: '曲风与特色榜' },
      { key: 'global', title: '全球榜单' },
    ] as Array<{ key: ChartCategory; title: string }>
  )
    .map((sec) => ({
      ...sec,
      items: charts.filter((c) => c.category === sec.key),
    }))
    .filter((sec) => sec.items.length > 0);

  const visibleSections =
    chartFilter === 'all' ? sections : sections.filter((sec) => sec.key === chartFilter);

  return (
    <section className="page-enter space-y-4 pt-1">
      {/* Header: 发现 + Clean Single-Line Platform Switcher */}
      <div className="flex items-center justify-between gap-2 px-1">
        <h2 className="text-[28px] font-bold tracking-tight text-white leading-none">发现</h2>

        <div className="shrink-0 flex items-center gap-0.5 p-1 rounded-full liquid-glass">
          {(['wy', 'tx', 'kg'] as DiscoverPlatform[]).map((p) => (
            <button
              key={p}
              onClick={() => {
                setPlatform(p);
                setChartFilter('all');
                showToast(`已切换发现平台：${PLATFORM_LABELS[p]}`);
              }}
              className={`px-2.5 py-1.5 rounded-full text-[11px] leading-none whitespace-nowrap shrink-0 transition ${
                platform === p
                  ? 'bg-rose-500/30 border border-rose-300/45 font-bold text-rose-100'
                  : 'font-medium text-white/70'
              }`}
            >
              {PLATFORM_LABELS[p]}
            </button>
          ))}
        </div>
      </div>

      {/* 3-Segment Pill Switcher: 榜单 / 新歌 / 歌单 */}
      <div className="p-1 rounded-full liquid-glass flex items-center">
        {(
          [
            { id: 'charts', label: `榜单 (${charts.length})` },
            { id: 'new', label: '新歌' },
            { id: 'playlists', label: '歌单广场' },
          ] as Array<{ id: DiscoverSubTab; label: string }>
        ).map((tab) => (
          <button
            key={tab.id}
            onClick={() => setSubTab(tab.id)}
            className={`flex-1 py-2 rounded-full text-[12.5px] transition ${
              subTab === tab.id
                ? 'bg-white/22 border border-white/30 font-bold text-white shadow'
                : 'font-medium text-white/65'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Sub-tab 1: Full Live Charts Directory grouped by Hot / Region / Genre / Global */}
      {subTab === 'charts' && (
        <div className="space-y-4">
          {/* Xinggui Editorial Featured Chart Banner */}
          {charts[0] && (
            <div
              onClick={() => openDetailOverlay('playlist', charts[0].id, `${PLATFORM_LABELS[platform]} · ${charts[0].title}`)}
              className={`stage-dark-scope relative h-[146px] rounded-[22px] overflow-hidden p-5 flex flex-col justify-between cursor-pointer tap-spring shadow-[0_14px_34px_-12px_rgba(0,0,0,0.6)] border border-white/14 bg-gradient-to-br ${charts[0].gradient}`}
            >
              {charts[0].coverUrl && (
                <img
                  src={charts[0].coverUrl}
                  alt=""
                  aria-hidden="true"
                  className="absolute inset-0 w-full h-full object-cover scale-110 opacity-65 pointer-events-none"
                />
              )}
              <div
                className="absolute inset-0 pointer-events-none"
                style={{
                  background:
                    'linear-gradient(95deg, rgba(10,14,28,0.84) 0%, rgba(10,14,28,0.42) 60%, rgba(10,14,28,0.12) 100%)',
                }}
              />
              <div className="relative z-10 flex items-center justify-between">
                <span className="text-[10px] font-bold tracking-[0.18em] uppercase text-amber-200/90">
                  ✦ {PLATFORM_LABELS[platform]} · FEATURED CHART
                </span>
                <span className="px-2 py-0.5 rounded-full bg-black/35 backdrop-blur-md border border-white/15 text-[10px] text-white/85">
                  {charts[0].subtitle || '实时更新'}
                </span>
              </div>
              <div className="relative z-10 flex items-end justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-[21px] font-extrabold text-white tracking-tight leading-tight truncate">
                    {charts[0].title}
                  </div>
                  <div className="text-[11.5px] text-white/75 mt-1 truncate">
                    城市慢下来，戴上耳机听见此刻热潮
                  </div>
                </div>
                <div className="w-10 h-10 rounded-full bg-white text-slate-900 flex items-center justify-center shadow-lg shrink-0">
                  <svg className="w-4 h-4 translate-x-[1px]" viewBox="0 0 24 24" fill="currentColor">
                    <path d="M8 5v14l11-7z" />
                  </svg>
                </div>
              </div>
            </div>
          )}

          {/* Category Filter Pills */}
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
            {CHART_CATEGORY_TABS.map((t) => {
              const count = t.id === 'all' ? charts.length : charts.filter((c) => c.category === t.id).length;
              if (t.id !== 'all' && count === 0) return null;
              const active = chartFilter === t.id;
              return (
                <button
                  key={t.id}
                  onClick={() => setChartFilter(t.id)}
                  className={`px-3 py-1.5 rounded-full text-[11px] shrink-0 transition tap-spring-sm ${
                    active
                      ? 'bg-white/22 border border-white/35 font-semibold text-white'
                      : 'bg-white/6 border border-white/15 font-medium text-white/65'
                  }`}
                >
                  {t.label} ({count})
                </button>
              );
            })}
          </div>

          {chartsLoading && (
            <div className="px-1 text-[11px] text-sky-300">
              正在同步 {PLATFORM_LABELS[platform]} 全量官方榜单（热门 / 地区 / 曲风 / 全球）...
            </div>
          )}

          {visibleSections.map((sec) => (
            <div key={sec.key} className="space-y-2.5">
              <div className="flex items-center justify-between px-1">
                <h3 className="text-[15.5px] font-bold text-white/95">
                  {sec.title}
                  <span className="ml-1.5 text-[11px] font-normal text-white/50">{sec.items.length}</span>
                </h3>
                <button onClick={cyclePlatform} className="text-[10.5px] text-white/50">
                  {PLATFORM_LABELS[platform]} 公共榜单 · 切源
                </button>
              </div>

              <div className="grid grid-cols-3 gap-2.5">
                {sec.items.map((c, idx) => (
                  <div
                    key={c.id}
                    onClick={() => openDetailOverlay('playlist', c.id, `${PLATFORM_LABELS[platform]} · ${c.title}`)}
                    className="flex flex-col gap-1.5 tap-spring"
                  >
                    <div
                      className={`w-full aspect-square rounded-[20px] bg-gradient-to-br ${c.gradient} border border-white/25 shadow-lg relative overflow-hidden flex items-center justify-center text-center`}
                    >
                      {c.coverUrl ? (
                        <ArtCover
                          colors={pickColorPalette(c.title)}
                          coverUrl={c.coverUrl}
                          seed={idx + 3}
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <>
                          <div className="absolute -left-4 -bottom-4 w-20 h-20 rounded-full bg-white/15 blur-xl pointer-events-none" />
                          <div className="absolute inset-0 bg-gradient-to-t from-black/25 via-transparent to-white/15 pointer-events-none" />
                          <span className="relative z-10 px-2 text-[13px] font-extrabold text-white tracking-tight drop-shadow leading-snug">
                            {c.title}
                          </span>
                        </>
                      )}
                      {c.subtitle && (
                        <div className="absolute bottom-2 inset-x-2 flex justify-center pointer-events-none">
                          <span className="px-2 py-0.5 rounded-full bg-black/48 backdrop-blur-md border border-white/15 text-[8.5px] font-semibold text-white/95 leading-tight max-w-full truncate">
                            {c.subtitle}
                          </span>
                        </div>
                      )}
                    </div>
                    <div className="px-0.5">
                      <div className="text-[11.5px] font-semibold text-white truncate">{c.title}</div>
                      <div className="text-[9.5px] text-white/50 truncate">{c.categoryLabel}</div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Sub-tab 2: 新歌 */}
      {subTab === 'new' && (
        <div className="space-y-2">
          <div className="flex items-center justify-between px-1 mb-1">
            <h3 className="text-[15px] font-bold text-white/95">{PLATFORM_LABELS[platform]} · 最新首发</h3>
            <span className="text-[10.5px] text-white/50">免登录直接播放</span>
          </div>
          {loading ? (
            <div className="text-center py-12 text-xs text-white/55">正在加载 {PLATFORM_LABELS[platform]} 新歌...</div>
          ) : (
            <div className="music-list-group">
              {newSongs.map((t, idx) => (
                <div
                  key={`${t.id}_${idx}`}
                  onClick={() => void audioEngine.playTrack(t, newSongs, true)}
                  className="music-list-row px-3 py-2.5 flex items-center gap-3"
                >
                  <span className="w-5 text-center text-[11px] font-mono text-white/45 shrink-0">
                    {String(idx + 1).padStart(2, '0')}
                  </span>
                  <div className="w-11 h-11 rounded-[12px] overflow-hidden shrink-0 border border-white/12">
                    <ArtCover colors={t.colors} coverUrl={t.coverUrl} seed={idx + 1} />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-[13.5px] font-semibold text-white truncate">{t.title}</div>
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
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      openTrackMenu(t);
                    }}
                    className="w-7 h-8 flex items-center justify-center text-white/45 hover:text-white tap-spring-sm shrink-0"
                  >
                    <svg className="w-4 h-4" viewBox="0 0 24 24" fill="currentColor">
                      <circle cx="12" cy="5" r="1.7" />
                      <circle cx="12" cy="12" r="1.7" />
                      <circle cx="12" cy="19" r="1.7" />
                    </svg>
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Sub-tab 3: 公共精选歌单 (by Region & Genre) */}
      {subTab === 'playlists' && (
        <div className="space-y-3">
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
            {PLAYLIST_CATS.map((cat) => {
              const active = playlistCat === cat;
              return (
                <button
                  key={cat}
                  onClick={() => setPlaylistCat(cat)}
                  className={`px-3 py-1.5 rounded-full text-[11px] shrink-0 transition tap-spring-sm ${
                    active
                      ? 'bg-white/22 border border-white/35 font-semibold text-white'
                      : 'bg-white/6 border border-white/15 font-medium text-white/65'
                  }`}
                >
                  {cat}
                </button>
              );
            })}
          </div>

          <div className="flex items-center justify-between px-1">
            <h3 className="text-[15px] font-bold text-white/95">
              全网公共歌单 · {playlistCat}
            </h3>
            <span className="text-[10.5px] text-white/50">免登录广场</span>
          </div>

          {loading ? (
            <div className="text-center py-12 text-xs text-white/55">正在加载「{playlistCat}」热门歌单...</div>
          ) : (
            <div className="grid grid-cols-2 gap-3">
              {publicPlaylists.map((pl, idx) => (
                <div
                  key={pl.id}
                  onClick={() => openDetailOverlay('playlist', pl.id, pl.title)}
                  className="p-2.5 rounded-[24px] liquid-glass-row tap-spring"
                >
                  <div className="w-full aspect-square rounded-[16px] overflow-hidden border border-white/20 mb-2 relative">
                    <ArtCover colors={pl.colors} coverUrl={pl.coverUrl} seed={idx + 11} />
                    <span className="absolute bottom-2 left-2 px-1.5 py-0.5 rounded-md bg-black/55 backdrop-blur text-[8.5px] font-semibold text-white/90">
                      {pl.tags[0] || '精选'}
                    </span>
                  </div>
                  <div className="text-[12.5px] font-semibold text-white line-clamp-1">{pl.title}</div>
                  <div className="text-[10px] text-white/55 mt-0.5 truncate">{pl.tags[1] || '公共歌单'}</div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </section>
  );
};
