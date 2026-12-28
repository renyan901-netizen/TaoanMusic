import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { useShallow } from 'zustand/react/shallow';
import { useSourceStore } from '../store/useSourceStore';
import { usePlayerStore } from '../store/usePlayerStore';
import { useLibraryStore } from '../store/useLibraryStore';
import { audioEngine } from '../core/audioEngine';
import { resolveTrackAudioFromSpecificSource } from '../core/audioResolver';
import {
  getManualBatchProbeSnapshot,
  probeLxSource,
  startManualBatchProbe,
  stopManualBatchProbe,
  subscribeManualBatchProbe,
} from '../core/sourceProbe';
import type { AudioQuality, UnifiedTrack } from '../types/music';
import type {
  BlacklistedTrackEntry,
  LxSourceScript,
  ProbePlatformCode,
  SourceProbeReport,
} from '../types/source';

const PLATFORM_LABELS: Record<ProbePlatformCode, string> = {
  WY: '网易云',
  TX: 'QQ',
  KG: '酷狗',
  KW: '酷我',
  MG: '咪咕',
};

const PLATFORM_ORDER: ProbePlatformCode[] = ['WY', 'TX', 'KG', 'KW', 'MG'];

function formatProbeAge(ts: number): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return '刚刚';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}分钟前`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}小时前`;
  return `${Math.floor(diffHr / 24)}天前`;
}

function formatSecLatency(ms: number): string {
  if (!ms || ms <= 0) return '0.1s';
  return `${(ms / 1000).toFixed(1)}s`;
}

function formatPreviewTime(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '00:00';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

interface LxSourceCardProps {
  source: LxSourceScript;
  rankIndex: number;
  isActive: boolean;
  canRemove: boolean;
  report?: SourceProbeReport;
  isProbing: boolean;
  onActivate: (source: LxSourceScript) => void;
  onProbeOne: (source: LxSourceScript) => void;
  onRemove: (source: LxSourceScript) => void;
}

const LxSourceCard = memo<LxSourceCardProps>(
  ({ source, rankIndex, isActive, canRemove, report, isProbing, onActivate, onProbeOne, onRemove }) => {
    const summaryTone = !report
      ? 'text-white/50'
      : report.availableCount === report.totalCount && report.totalCount > 0
      ? 'text-emerald-300'
      : report.availableCount > 0
      ? 'text-amber-300'
      : 'text-rose-300';

    const pingDisplay =
      report && report.availableCount === 0
        ? '不可用'
        : source.ping >= 9000
        ? '超时'
        : `${source.ping}ms`;

    const pingTone =
      report && report.availableCount === 0
        ? 'text-rose-300'
        : source.ping < 600
        ? 'text-emerald-300'
        : source.ping < 1600
        ? 'text-amber-300'
        : 'text-rose-300';

    return (
      <div
        onClick={() => onActivate(source)}
        className={`p-3.5 rounded-[24px] ${
          isActive ? 'liquid-glass-pill border-emerald-400/50' : 'liquid-glass-row'
        } tap-spring`}
      >
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <span
                className={`w-2 h-2 rounded-full shrink-0 ${
                  isActive ? 'bg-emerald-400 shadow-[0_0_8px_#34d399]' : 'bg-white/25'
                }`}
              />
              <span className="text-[13.5px] font-bold text-white truncate">{source.name}</span>
              <span className="text-[10px] font-mono text-white/50 shrink-0">{source.version}</span>
            </div>
            <div className="flex items-center flex-wrap gap-1 mt-2">
              {rankIndex < 3 && report && report.availableCount > 0 && (
                <span className="px-1.5 py-[1px] rounded text-[9px] font-bold bg-emerald-500/20 border border-emerald-400/35 text-emerald-300">
                  TOP {rankIndex + 1}
                </span>
              )}
              {source.platforms.map((p) => (
                <span
                  key={p}
                  className="px-1.5 py-[1px] rounded text-[9px] font-semibold bg-white/10 border border-white/15 text-white/80"
                >
                  {p}
                </span>
              ))}
              <span className="px-1.5 py-[1px] rounded text-[9px] font-bold badge-hires">{source.maxQuality}</span>
            </div>
          </div>
          <div className="text-right shrink-0 flex flex-col items-end">
            <div className={`text-[11px] font-mono font-semibold ${pingTone}`}>{pingDisplay}</div>
            <div className={`text-[9.5px] mt-1 ${isActive ? 'text-emerald-200 font-semibold' : 'text-white/45'}`}>
              {isActive ? '当前激活' : '点击启用'}
            </div>
            {canRemove && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onRemove(source);
                }}
                className="mt-1.5 text-[9.5px] text-rose-300/75 hover:text-rose-200"
              >
                移除
              </button>
            )}
          </div>
        </div>

        {/* Connectivity Probe Result Breakdown */}
        {report && (
          <div className="mt-2.5 pt-2.5 border-t border-white/10 space-y-1">
            <div className="flex items-center justify-between gap-2">
              <span className={`text-[11px] font-semibold flex items-center gap-1.5 ${summaryTone}`}>
                <span
                  className={`w-1.5 h-1.5 rounded-full ${
                    report.availableCount === report.totalCount && report.totalCount > 0
                      ? 'bg-emerald-400'
                      : report.availableCount > 0
                      ? 'bg-amber-300'
                      : 'bg-rose-400'
                  }`}
                />
                {report.availableCount > 0
                  ? `${report.availableCount} / ${report.totalCount} 个平台可用`
                  : `0 / ${report.totalCount} 暂不可用`}
              </span>
              <span className="text-[9.5px] text-white/45">{formatProbeAge(report.checkedAt)}</span>
            </div>
            <div className="space-y-0.5 pl-1">
              {PLATFORM_ORDER.map((pf) => {
                const item = report.platforms[pf];
                if (!item) return null;
                return (
                  <div
                    key={pf}
                    className={`text-[10.5px] font-medium flex items-center gap-1.5 ${
                      item.ok ? 'text-emerald-300/95' : 'text-rose-300/85'
                    }`}
                  >
                    <span className="w-3 text-center shrink-0">{item.ok ? '✓' : '✕'}</span>
                    <span>
                      {PLATFORM_LABELS[pf]} ·{' '}
                      {item.ok
                        ? `${item.quality || '320k'} · ${formatSecLatency(item.latencyMs)}`
                        : item.reason || '不可用'}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Per-Source Availability Probe Button */}
        <div className="mt-2.5 flex items-center justify-between gap-2">
          <button
            type="button"
            disabled={isProbing}
            onClick={(e) => {
              e.stopPropagation();
              onProbeOne(source);
            }}
            className={`px-3 py-1.5 rounded-full text-[11px] font-semibold flex items-center gap-1.5 border transition tap-spring-sm ${
              isProbing
                ? 'bg-sky-500/20 border-sky-400/40 text-sky-200 cursor-wait'
                : 'bg-sky-500/14 border-sky-400/35 text-sky-300 hover:bg-sky-500/22'
            }`}
          >
            <span className={isProbing ? 'inline-block animate-spin' : ''}>{isProbing ? '◌' : '▷'}</span>
            <span>{isProbing ? '正在检测各平台...' : '测试可用性'}</span>
          </button>
          {report && report.availableCount > 0 && (
            <span className="text-[9.5px] text-white/45 font-mono">
              均耗时 {formatSecLatency(report.avgLatencyMs)}
            </span>
          )}
        </div>
      </div>
    );
  }
);
LxSourceCard.displayName = 'LxSourceCard';

export const SourcesPage: React.FC = () => {
  const {
    lxSources,
    sourceProbes,
    blacklistedSourceTracks,
    blacklistedEntries,
    accounts,
    autoFallback,
    smartDurationGuard,
    allowSimultaneousPlayback,
    resolvePriority,
    preferredQuality,
    activeSourceMode,
    activateLxSource,
    removeLxSource,
    setSourceProbeReport,
    flushSourceProbesPersist,
    markBatchProbeCompleted,
    sortSourcesByProbe,
    unblacklistSourceForTrack,
    unblacklistAllForTrack,
    clearAllBlacklistedSources,
    toggleAutoFallback,
    toggleSmartDurationGuard,
    toggleAllowSimultaneousPlayback,
    setResolvePriority,
    setPreferredQuality,
  } = useSourceStore();

  const findTrackById = useLibraryStore((s) => s.findTrackById);
  const [blacklistOpen, setBlacklistOpen] = useState(false);

  // Merge structured blacklist entries with ALL legacy trackId->sourceKey records
  // (properly separating multiple blacklisted sources for the same track so none are hidden!)
  const mergedBlacklist = useMemo(() => {
    const list: BlacklistedTrackEntry[] = [...(blacklistedEntries || [])];
    const coveredKeys = new Set<string>();
    for (const item of list) {
      coveredKeys.add(`${item.trackId}::${item.sourceId}`);
      coveredKeys.add(`${item.trackId}::${item.sourceLabel}`);
    }
    const sourceById = new Map<string, LxSourceScript>();
    const sourceByName = new Map<string, LxSourceScript>();
    for (const s of lxSources) {
      sourceById.set(s.id, s);
      sourceByName.set(s.shortName, s);
      sourceByName.set(s.name, s);
    }
    const specialLabels: Record<string, string> = {
      official_wy: 'WY官方',
      official_kg: 'KG公共直链',
      bili_direct: 'B站纯音频',
    };

    for (const [trackId, keys] of Object.entries(blacklistedSourceTracks || {})) {
      const unresolved = (keys || []).filter((k) => k && !coveredKeys.has(`${trackId}::${k}`));
      if (!unresolved.length) continue;

      const foundTrack = findTrackById(trackId);
      // Group alias keys belonging to the same source into distinct source items
      const perSource = new Map<string, { sourceId: string; sourceLabel: string }>();
      for (const rawKey of unresolved) {
        const matched = sourceById.get(rawKey) || sourceByName.get(rawKey);
        if (matched) {
          if (!perSource.has(matched.id)) {
            perSource.set(matched.id, { sourceId: matched.id, sourceLabel: matched.shortName });
          }
          coveredKeys.add(`${trackId}::${matched.id}`);
          coveredKeys.add(`${trackId}::${matched.shortName}`);
          coveredKeys.add(`${trackId}::${matched.name}`);
        } else if (specialLabels[rawKey]) {
          if (!perSource.has(rawKey)) {
            perSource.set(rawKey, { sourceId: rawKey, sourceLabel: specialLabels[rawKey] });
          }
          coveredKeys.add(`${trackId}::${rawKey}`);
          coveredKeys.add(`${trackId}::${specialLabels[rawKey]}`);
        } else if (rawKey === 'WY官方' || rawKey === 'WY公共直链') {
          if (!perSource.has('official_wy')) {
            perSource.set('official_wy', { sourceId: 'official_wy', sourceLabel: rawKey });
          }
        } else if (rawKey === 'KG公共直链') {
          if (!perSource.has('official_kg')) {
            perSource.set('official_kg', { sourceId: 'official_kg', sourceLabel: rawKey });
          }
        } else if (rawKey === 'B站纯音频') {
          if (!perSource.has('bili_direct')) {
            perSource.set('bili_direct', { sourceId: 'bili_direct', sourceLabel: rawKey });
          }
        } else if (!perSource.has(rawKey)) {
          perSource.set(rawKey, { sourceId: rawKey, sourceLabel: rawKey });
        }
      }

      for (const { sourceId, sourceLabel } of perSource.values()) {
        list.push({
          id: `${trackId}::${sourceId}`,
          trackId,
          trackTitle: foundTrack?.title || `曲目 (${trackId.slice(0, 12)})`,
          trackArtist: foundTrack?.artist || '历史拉黑记录',
          sourceId,
          sourceLabel,
          createdAt: 0,
        });
      }
    }
    return list;
  }, [blacklistedEntries, blacklistedSourceTracks, lxSources, findTrackById]);

  // Group blacklist entries by trackId so all blacklisted sources for the same song show simultaneously
  const groupedBlacklist = useMemo(() => {
    const groups = new Map<
      string,
      {
        trackId: string;
        trackTitle: string;
        trackArtist: string;
        items: BlacklistedTrackEntry[];
      }
    >();
    for (const item of mergedBlacklist) {
      let g = groups.get(item.trackId);
      if (!g) {
        g = {
          trackId: item.trackId,
          trackTitle: item.trackTitle,
          trackArtist: item.trackArtist,
          items: [],
        };
        groups.set(item.trackId, g);
      }
      g.items.push(item);
    }
    return Array.from(groups.values());
  }, [mergedBlacklist]);

  // Isolated audition player for verifying blacklisted sources without affecting queue or Listen Together
  const previewAudioRef = useRef<HTMLAudioElement | null>(null);
  const previewSeqRef = useRef(0);
  const auditionMainModeRef = useRef<'muted' | 'paused' | 'none'>('none');
  const [previewState, setPreviewState] = useState<{
    entryId: string | null;
    status: 'idle' | 'loading' | 'playing' | 'paused';
    currentTime: number;
    duration: number;
  }>({
    entryId: null,
    status: 'idle',
    currentTime: 0,
    duration: 0,
  });

  const stopPreview = useCallback(() => {
    previewSeqRef.current += 1;
    const audio = previewAudioRef.current;
    if (audio) {
      try {
        audio.pause();
        audio.removeAttribute('src');
        audio.load();
      } catch {
        // ignore
      }
    }
    if (auditionMainModeRef.current !== 'none') {
      audioEngine.finishLocalAudition(auditionMainModeRef.current);
      auditionMainModeRef.current = 'none';
    }
    setPreviewState({ entryId: null, status: 'idle', currentTime: 0, duration: 0 });
  }, []);

  useEffect(() => {
    if (!blacklistOpen) {
      stopPreview();
    }
  }, [blacklistOpen, stopPreview]);

  useEffect(() => {
    return () => {
      stopPreview();
    };
  }, [stopPreview]);

  const { openSheet, openPlatformLogin, showToast } = usePlayerStore(
    useShallow((s) => ({
      openSheet: s.openSheet,
      openPlatformLogin: s.openPlatformLogin,
      showToast: s.showToast,
    }))
  );

  const [batchSnap, setBatchSnap] = useState(() => getManualBatchProbeSnapshot());
  const [singleProbingIds, setSingleProbingIds] = useState<Record<string, boolean>>({});
  const probingIdsRef = useRef<Set<string>>(new Set());
  const mountedRef = useRef(true);

  const batchProbing = batchSnap.running;
  const batchProgress = { done: batchSnap.done, total: batchSnap.total };
  const probingIds = useMemo(
    () => ({ ...batchSnap.probingIds, ...singleProbingIds }),
    [batchSnap.probingIds, singleProbingIds]
  );

  useEffect(() => {
    mountedRef.current = true;
    const unsub = subscribeManualBatchProbe(setBatchSnap);
    return () => {
      mountedRef.current = false;
      unsub();
    };
  }, []);

  const hasAnyProbe = Object.keys(sourceProbes || {}).length > 0;

  const handleProbeOne = useCallback(
    async (source: LxSourceScript) => {
      if (probingIdsRef.current.has(source.id)) return;
      probingIdsRef.current.add(source.id);
      setSingleProbingIds((prev) => ({ ...prev, [source.id]: true }));
      try {
        const report = await probeLxSource(source);
        if (!mountedRef.current) return;
        setSourceProbeReport(report, false);
        showToast(
          report.availableCount > 0
            ? `「${source.shortName}」${report.availableCount}/${report.totalCount} 平台可用（均 ${formatSecLatency(report.avgLatencyMs)}）`
            : `「${source.shortName}」当前各平台暂不可用`
        );
      } finally {
        probingIdsRef.current.delete(source.id);
        if (mountedRef.current) {
          setSingleProbingIds((prev) => {
            const next = { ...prev };
            delete next[source.id];
            return next;
          });
        }
      }
    },
    [setSourceProbeReport, showToast]
  );

  const handleBatchProbeAndSort = async () => {
    if (batchProbing) {
      stopManualBatchProbe();
      showToast('已停止测速，保留已检测结果');
      return;
    }
    if (!lxSources.length) return;
    void startManualBatchProbe();
  };

  const handleManualSmartSort = () => {
    const best = sortSourcesByProbe(true);
    if (best) {
      showToast(`已按连通性与速度重排，主源已设为「${best.shortName}」`);
    } else {
      showToast('已按测速结果重新排序');
    }
  };

  const handlePreviewBlacklistItem = useCallback(
    async (item: BlacklistedTrackEntry) => {
      // Toggle stop if clicking the currently active preview item
      if (previewState.entryId === item.id && previewState.status !== 'idle') {
        stopPreview();
        return;
      }

      // Resolve UnifiedTrack from snapshot -> player queue -> library
      const pState = usePlayerStore.getState();
      const fromQueue =
        pState.queue.find((t) => t.id === item.trackId) ||
        (pState.getCurrentTrack()?.id === item.trackId ? pState.getCurrentTrack() : undefined);
      const fromLibrary = findTrackById(item.trackId);
      const snap = item.trackSnapshot;

      const targetTrack: UnifiedTrack | null = snap
        ? {
            id: snap.id,
            title: snap.title,
            artist: snap.artist,
            album: '',
            coverUrl: snap.coverUrl || '',
            duration: snap.duration || 0,
            platform: snap.platform,
            platformId: snap.platformId,
            songmid: snap.songmid,
            copyrightId: snap.copyrightId,
            lrcUrl: snap.lrcUrl,
            hash: snap.hash,
            quality: '320k',
            colors: ['#1e293b', '#0f172a'],
          }
        : fromQueue || fromLibrary || null;

      if (!targetTrack || (!targetTrack.platformId && !targetTrack.songmid && !targetTrack.hash)) {
        showToast('历史记录缺少曲目定位信息，无法试听（可直接移出）');
        return;
      }

      // Stop any previous preview before starting a new one
      stopPreview();
      const seq = ++previewSeqRef.current;
      setPreviewState({ entryId: item.id, status: 'loading', currentTime: 0, duration: targetTrack.duration || 0 });

      try {
        const timeoutPromise = new Promise<null>((resolve) => window.setTimeout(() => resolve(null), 8500));
        const resolved = await Promise.race([
          resolveTrackAudioFromSpecificSource(targetTrack, item.sourceId, item.sourceLabel, '320k'),
          timeoutPromise,
        ]);

        if (!mountedRef.current || seq !== previewSeqRef.current) return;

        if (!resolved?.url) {
          setPreviewState({ entryId: null, status: 'idle', currentTime: 0, duration: 0 });
          showToast(`「${item.sourceLabel}」当前无法解析该曲目或已失效`);
          return;
        }

        // Pause (or locally mute if in Listen Together room) main player to prevent dual audio
        auditionMainModeRef.current = audioEngine.prepareForLocalAudition();

        let audio = previewAudioRef.current;
        if (!audio) {
          audio = new Audio();
          audio.preload = 'auto';
          previewAudioRef.current = audio;
        }

        audio.ontimeupdate = () => {
          if (seq !== previewSeqRef.current || !mountedRef.current) return;
          setPreviewState((prev) =>
            prev.entryId === item.id
              ? {
                  ...prev,
                  currentTime: audio!.currentTime || 0,
                  duration:
                    Number.isFinite(audio!.duration) && audio!.duration > 0
                      ? audio!.duration
                      : prev.duration,
                }
              : prev
          );
        };
        audio.onended = () => {
          if (seq === previewSeqRef.current) stopPreview();
        };
        audio.onerror = () => {
          if (seq !== previewSeqRef.current) return;
          stopPreview();
          showToast(`「${item.sourceLabel}」试听链接无法播放`);
        };

        audio.src = resolved.url;
        audio.currentTime = 0;
        await audio.play();

        if (!mountedRef.current || seq !== previewSeqRef.current) {
          audio.pause();
          return;
        }

        setPreviewState((prev) => ({
          ...prev,
          entryId: item.id,
          status: 'playing',
          duration:
            Number.isFinite(audio!.duration) && audio!.duration > 0
              ? audio!.duration
              : targetTrack.duration || prev.duration,
        }));
      } catch {
        if (seq === previewSeqRef.current) {
          stopPreview();
          showToast(`「${item.sourceLabel}」试听启动失败，请重试`);
        }
      }
    },
    [findTrackById, previewState.entryId, previewState.status, showToast, stopPreview]
  );

  const handleSeekPreview = useCallback((sec: number) => {
    const audio = previewAudioRef.current;
    if (!audio || !Number.isFinite(sec)) return;
    try {
      audio.currentTime = Math.max(0, sec);
      setPreviewState((prev) => ({ ...prev, currentTime: sec }));
    } catch {
      // ignore
    }
  }, []);

  const handleActivate = useCallback(
    (s: LxSourceScript) => {
      activateLxSource(s.id);
      showToast(`正在无缝切源至「${s.shortName}」...`);
      void audioEngine.reResolveCurrentTrack(true);
    },
    [activateLxSource, showToast]
  );

  const handleRemove = useCallback(
    (s: LxSourceScript) => {
      removeLxSource(s.id);
      showToast(`已移除音源：${s.name}`);
    },
    [removeLxSource, showToast]
  );

  return (
    <section className="page-enter space-y-4 pt-1">
      {/* Header */}
      <div className="flex items-center justify-between px-1 gap-2">
        <h2 className="text-[26px] font-bold tracking-tight leading-none truncate">音源中心</h2>
        <div className="flex gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => void handleBatchProbeAndSort()}
            className={`px-3 py-1.5 rounded-full text-[11px] leading-none font-semibold whitespace-nowrap shrink-0 tap-spring-sm border ${
              batchProbing
                ? 'bg-rose-500/20 border-rose-400/40 text-rose-200'
                : 'liquid-glass border-white/20 text-white/90'
            }`}
          >
            {batchProbing ? `停止 (${batchProgress.done}/${batchProgress.total})` : '一键测速排序'}
          </button>
          <button
            type="button"
            onClick={() => openSheet('importSource')}
            className="px-3 py-1.5 rounded-full liquid-glass-pill text-[11px] leading-none font-semibold text-emerald-200 whitespace-nowrap shrink-0 tap-spring-sm"
          >
            + 导入音源
          </button>
        </div>
      </div>

      {/* Three Platform Official Accounts */}
      <div className="space-y-2">
        <div className="flex items-center justify-between px-1">
          <div className="flex items-center gap-1.5">
            <h3 className="text-[14px] font-semibold text-white/95">三大平台官方账号</h3>
            <span className="px-1.5 py-0.5 rounded text-[9px] font-semibold bg-sky-400/20 border border-sky-300/35 text-sky-200">
              防失效底座
            </span>
          </div>
          <span className="text-[10.5px] text-white/50">Cookie 持久保存</span>
        </div>

        <div className="grid grid-cols-3 gap-2">
          {accounts.map((acc) => (
            <div
              key={acc.id}
              onClick={() => openPlatformLogin(acc.id)}
              className={`p-2.5 rounded-[22px] ${
                acc.loggedIn ? `liquid-glass-pill ${acc.ring}` : 'liquid-glass'
              } flex flex-col justify-between gap-2 tap-spring relative overflow-hidden`}
            >
              <div className="flex items-center justify-between">
                <span
                  className={`w-7 h-7 rounded-xl bg-gradient-to-br ${acc.color} flex items-center justify-center text-[10px] font-extrabold text-white shadow`}
                >
                  {acc.code}
                </span>
                <span
                  className={`w-2 h-2 rounded-full ${
                    acc.loggedIn ? 'bg-emerald-400 shadow-[0_0_6px_#34d399]' : 'bg-white/25'
                  }`}
                />
              </div>
              <div>
                <div className="text-[12px] font-bold text-white truncate">{acc.name}</div>
                <div
                  className={`text-[9.5px] mt-0.5 truncate ${
                    acc.loggedIn ? 'text-emerald-200 font-medium' : 'text-white/50'
                  }`}
                >
                  {acc.loggedIn ? `${acc.nickname} · ${acc.vip}` : '点击登录/导入'}
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Dual-Insurance Resolve Strategy Card */}
      <div className="p-4 rounded-[28px] liquid-glass glass-sheen space-y-3">
        <div className="flex items-center justify-between">
          <div>
            <div className="text-[13px] font-semibold flex items-center gap-1.5">
              智能换源兜底 (Auto-Fallback)
              <span className="px-1.5 py-0.5 rounded text-[9px] badge-lx">推荐</span>
            </div>
            <div className="text-[11px] text-white/55 mt-0.5">无版权或解析超时，自动跨平台匹配同曲续播</div>
          </div>
          <button
            onClick={() => {
              toggleAutoFallback();
              showToast(!autoFallback ? '智能换源兜底已开启' : '智能换源兜底已关闭');
            }}
            className={`w-11 h-6 rounded-full ${
              autoFallback ? 'bg-emerald-400/75 border-white/30' : 'bg-white/15 border-white/20'
            } border p-0.5 transition-colors relative shrink-0`}
          >
            <div
              className="w-[18px] h-[18px] rounded-full bg-white shadow transition-transform duration-300"
              style={{ transform: autoFallback ? 'translateX(20px)' : 'translateX(0)' }}
            />
          </button>
        </div>

        <div className="pt-2.5 border-t border-white/10 flex items-center justify-between gap-3">
          <div>
            <div className="text-[13px] font-semibold">智能错歌拦截（时长偏差保护）</div>
            <div className="text-[11px] text-white/55 mt-0.5">
              仅拦截第三方 LX 源离谱错配（差 &gt;25s 且 &gt;15%），自动切源不误杀正常曲目
            </div>
          </div>
          <button
            onClick={() => {
              toggleSmartDurationGuard();
              showToast(!smartDurationGuard ? '已开启智能错歌拦截保护' : '已关闭智能错歌拦截');
            }}
            className={`w-11 h-6 rounded-full ${
              smartDurationGuard ? 'bg-sky-400/80 border-white/30' : 'bg-white/15 border-white/20'
            } border p-0.5 transition-colors relative shrink-0`}
          >
            <div
              className="w-[18px] h-[18px] rounded-full bg-white shadow transition-transform duration-300"
              style={{ transform: smartDurationGuard ? 'translateX(20px)' : 'translateX(0)' }}
            />
          </button>
        </div>

        <div className="pt-2.5 border-t border-white/10 flex items-center justify-between gap-3">
          <div>
            <div className="text-[13px] font-semibold">允许与其他应用同时播放</div>
            <div className="text-[11px] text-white/55 mt-0.5 leading-snug">
              {Capacitor.getPlatform() === 'ios'
                ? '开启后可与视频/游戏混音播放（iOS 系统机制下锁屏控制卡片会暂时隐藏，关闭即恢复）'
                : '开启后使用语音输入法 / 刷视频 / 玩游戏时音乐不被打断；配合手机系统「声音→多应用同时播放/音助手」可彻底 0 卡顿，拔耳机/来电仍自动暂停'}
            </div>
          </div>
          <button
            onClick={() => {
              const next = !allowSimultaneousPlayback;
              toggleAllowSimultaneousPlayback();
              showToast(
                next
                  ? Capacitor.getPlatform() === 'ios'
                    ? '已开启同时播放（iOS 锁屏卡片将暂时隐藏）'
                    : '已开启与其他应用同时播放'
                  : '已关闭同时播放 · 恢复独占音频模式'
              );
            }}
            className={`w-11 h-6 rounded-full ${
              allowSimultaneousPlayback ? 'bg-violet-400/80 border-white/30' : 'bg-white/15 border-white/20'
            } border p-0.5 transition-colors relative shrink-0`}
          >
            <div
              className="w-[18px] h-[18px] rounded-full bg-white shadow transition-transform duration-300"
              style={{ transform: allowSimultaneousPlayback ? 'translateX(20px)' : 'translateX(0)' }}
            />
          </button>
        </div>

        <div className="pt-2.5 border-t border-white/10 flex items-center justify-between gap-2">
          <span className="text-[12px] text-white/75 shrink-0">解析优先级</span>
          <div className="flex gap-1">
            <button
              onClick={() => {
                setResolvePriority('official_first');
                showToast('策略：官方账号 VIP 优先，无版权自动走 LX 兜底');
              }}
              className={`px-2.5 py-1 rounded-full text-[10px] transition ${
                resolvePriority === 'official_first'
                  ? 'bg-sky-400/25 border border-sky-300/45 font-bold text-sky-200'
                  : 'bg-white/5 border border-white/15 font-medium text-white/70'
              }`}
            >
              官方VIP优先
            </button>
            <button
              onClick={() => {
                setResolvePriority('lx_first');
                showToast('策略：LX 自定义音源优先，失效时自动回退官方账号');
              }}
              className={`px-2.5 py-1 rounded-full text-[10px] transition ${
                resolvePriority === 'lx_first'
                  ? 'bg-sky-400/25 border border-sky-300/45 font-bold text-sky-200'
                  : 'bg-white/5 border border-white/15 font-medium text-white/70'
              }`}
            >
              LX音源优先
            </button>
          </div>
        </div>

        <div className="pt-2.5 border-t border-white/10 flex items-center justify-between">
          <span className="text-[12px] text-white/75">优先解析音质</span>
          <div className="flex gap-1">
            {(['Hi-Res', 'FLAC', '320k', '128k'] as AudioQuality[]).map((q) => (
              <button
                key={q}
                onClick={() => {
                  setPreferredQuality(q);
                  const isIosLossless = Capacitor.getPlatform() === 'ios' && (q === 'Hi-Res' || q === 'FLAC');
                  showToast(
                    isIosLossless
                      ? `默认音质已设为 ${q} · 提示：iOS 在线播无损可能导致歌词进度不一致`
                      : `默认解析音质已设为 ${q}`
                  );
                }}
                className={`px-2 py-1 rounded-full text-[10px] transition ${
                  preferredQuality === q
                    ? 'bg-amber-400/25 border border-amber-300/45 font-bold text-amber-200'
                    : 'bg-white/5 border border-white/15 font-medium text-white/70'
                }`}
              >
                {q}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Blacklisted Track-Source Manager (allows restoring misclicked sources) */}
      <div className="p-3.5 rounded-[26px] liquid-glass space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="text-[13px] font-semibold text-white flex items-center gap-1.5">
              <span>已拉黑歌曲音源</span>
              <span className="px-1.5 py-0.5 rounded-full bg-rose-500/20 border border-rose-400/35 text-[9.5px] font-mono text-rose-300">
                {mergedBlacklist.length}
              </span>
            </div>
            <div className="text-[10.5px] text-white/55 mt-0.5">
              {mergedBlacklist.length > 0
                ? '同首歌多个拉黑源将全部列出，支持独立试听鉴真与按需移出'
                : '暂无拉黑记录 · 播放页「··· → 错歌拉黑」的音源将在此管理'}
            </div>
          </div>
          {mergedBlacklist.length > 0 && (
            <div className="flex items-center gap-1.5 shrink-0">
              {blacklistOpen && (
                <button
                  type="button"
                  onClick={() => {
                    stopPreview();
                    clearAllBlacklistedSources();
                    setBlacklistOpen(false);
                    showToast('已清空所有歌曲音源黑名单');
                  }}
                  className="px-2.5 py-1 rounded-full bg-rose-500/18 border border-rose-400/35 text-[10.5px] font-semibold text-rose-300 tap-spring-sm"
                >
                  全部清空
                </button>
              )}
              <button
                type="button"
                onClick={() => setBlacklistOpen((v) => !v)}
                className="px-2.5 py-1 rounded-full bg-white/10 border border-white/20 text-[10.5px] font-semibold text-white/85 tap-spring-sm"
              >
                {blacklistOpen ? '收起' : '管理'}
              </button>
            </div>
          )}
        </div>

        {blacklistOpen && groupedBlacklist.length > 0 && (
          <div className="space-y-2.5 pt-2 border-t border-white/10 max-h-80 overflow-y-auto no-scrollbar">
            {groupedBlacklist.map((group) => (
              <div
                key={group.trackId}
                className="p-2.5 rounded-[18px] bg-white/6 border border-white/12 space-y-2"
              >
                {/* Song Group Header */}
                <div className="flex items-center justify-between gap-2 px-0.5">
                  <div className="min-w-0 flex-1">
                    <div className="text-[12.5px] font-semibold text-white truncate">
                      {group.trackTitle}
                    </div>
                    <div className="flex items-center gap-1.5 text-[10px] text-white/55">
                      <span className="truncate">{group.trackArtist}</span>
                      <span className="shrink-0 text-rose-300/90 font-medium">
                        · {group.items.length} 个拉黑源
                      </span>
                    </div>
                  </div>
                  {group.items.length > 1 && (
                    <button
                      type="button"
                      onClick={() => {
                        if (group.items.some((i) => i.id === previewState.entryId)) {
                          stopPreview();
                        }
                        unblacklistAllForTrack(group.trackId);
                        showToast(`已恢复《${group.trackTitle}》全部 ${group.items.length} 个音源`);
                      }}
                      className="px-2 py-0.5 rounded-full bg-white/10 border border-white/15 text-[10px] font-semibold text-white/80 tap-spring-sm shrink-0"
                    >
                      恢复全部
                    </button>
                  )}
                </div>

                {/* All Blacklisted Sources for this Song */}
                <div className="space-y-1.5">
                  {group.items.map((item) => {
                    const isThisPreview = previewState.entryId === item.id;
                    const isLoading = isThisPreview && previewState.status === 'loading';
                    const isPlaying = isThisPreview && previewState.status === 'playing';
                    return (
                      <div
                        key={item.id}
                        className={`px-2.5 py-2 rounded-[14px] border transition ${
                          isThisPreview
                            ? 'bg-sky-500/12 border-sky-400/40'
                            : 'bg-black/15 border-white/10'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="min-w-0 flex items-center gap-1.5 flex-1">
                            <span className="px-1.5 py-[2px] rounded bg-rose-500/20 border border-rose-400/30 text-[10px] font-semibold text-rose-300 truncate max-w-[140px]">
                              {item.sourceLabel}
                            </span>
                            {isLoading && (
                              <span className="text-[10px] text-sky-300 animate-pulse shrink-0">
                                解析中...
                              </span>
                            )}
                            {isPlaying && (
                              <span className="text-[10px] font-mono text-sky-300 shrink-0">
                                {formatPreviewTime(previewState.currentTime)} /{' '}
                                {formatPreviewTime(previewState.duration)}
                              </span>
                            )}
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => void handlePreviewBlacklistItem(item)}
                              className={`px-2.5 py-1 rounded-full text-[10px] font-semibold tap-spring-sm border ${
                                isThisPreview
                                  ? 'bg-sky-500/25 border-sky-300/50 text-sky-200'
                                  : 'bg-white/10 border-white/20 text-white/85'
                              }`}
                            >
                              {isLoading ? '取消' : isPlaying ? '■ 停止' : '▶ 试听'}
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                if (isThisPreview) stopPreview();
                                unblacklistSourceForTrack(item.trackId, item.sourceId, item.sourceLabel);
                                showToast(`已将「${item.sourceLabel}」的《${item.trackTitle}》移出黑名单`);
                              }}
                              className="px-2.5 py-1 rounded-full bg-emerald-500/18 border border-emerald-400/35 text-[10px] font-semibold text-emerald-300 tap-spring-sm"
                            >
                              移出
                            </button>
                          </div>
                        </div>

                        {/* Inline Seekable Mini Progress Bar while Auditioning */}
                        {isPlaying && previewState.duration > 0 && (
                          <div className="mt-2 flex items-center gap-2">
                            <input
                              type="range"
                              min={0}
                              max={Math.max(1, Math.floor(previewState.duration))}
                              value={Math.min(
                                Math.floor(previewState.duration),
                                Math.floor(previewState.currentTime)
                              )}
                              onChange={(e) => handleSeekPreview(Number(e.target.value))}
                              className="flex-1 h-1 accent-sky-400 cursor-pointer"
                              aria-label="试听进度"
                            />
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Imported LX Custom Source Scripts */}
      <div className="space-y-2.5">
        <div className="flex items-center justify-between px-1 gap-2">
          <h3 className="text-[14px] font-semibold text-white/90">已导入 LX 音源脚本 ({lxSources.length})</h3>
          {hasAnyProbe && !batchProbing ? (
            <button
              type="button"
              onClick={handleManualSmartSort}
              className="px-2.5 py-0.5 rounded-full bg-emerald-500/18 border border-emerald-400/35 text-[10.5px] font-semibold text-emerald-300 tap-spring-sm"
            >
              按测速智能排序
            </button>
          ) : (
            <span className="text-[10.5px] text-white/45">点击卡片切换激活源</span>
          )}
        </div>

        <div className="space-y-2.5">
          {lxSources.length === 0 ? (
            <div className="p-5 rounded-[24px] liquid-glass text-center space-y-3">
              <div className="w-12 h-12 rounded-2xl bg-sky-500/20 border border-sky-300/35 flex items-center justify-center text-2xl mx-auto">
                📦
              </div>
              <div>
                <div className="text-[14px] font-bold text-white">当前暂无已导入音源</div>
                <div className="text-[11.5px] text-white/60 mt-1 leading-relaxed">
                  本软件为纯净播放器，不内置第三方音源。支持一键上传 <b className="text-sky-200">.zip 音源压缩包</b> 批量导入，或导入单个 .js / 在线链接。
                </div>
              </div>
              <button
                type="button"
                onClick={() => openSheet('importSource')}
                className="px-5 py-2.5 rounded-full bg-sky-500/30 border border-sky-300/55 text-[12.5px] font-bold text-white tap-spring"
              >
                + 上传压缩包 / 导入音源
              </button>
            </div>
          ) : (
            lxSources.map((s, idx) => (
              <LxSourceCard
                key={s.id}
                source={s}
                rankIndex={idx}
                isActive={activeSourceMode === 'lx' && s.active}
                canRemove={true}
                report={sourceProbes[s.id]}
                isProbing={Boolean(probingIds[s.id])}
                onActivate={handleActivate}
                onProbeOne={handleProbeOne}
                onRemove={handleRemove}
              />
            ))
          )}
        </div>
      </div>
    </section>
  );
};
