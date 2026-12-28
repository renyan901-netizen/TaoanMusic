import { Capacitor } from '@capacitor/core';
import { isDesktopMode, isTvMode } from '../desktop/desktopBridge';
import type { AudioQuality, UnifiedTrack } from '../types/music';
import type {
  LxSourceScript,
  PlatformProbeResult,
  ProbePlatformCode,
  SourceProbeReport,
} from '../types/source';
import { resolveUrlWithLxScript } from './lxSandbox';
import { unifiedHttp } from './httpClient';
import { searchKg } from './providers/kgProvider';
import { useSourceStore } from '../store/useSourceStore';
import { usePlayerStore } from '../store/usePlayerStore';

export const AUTO_PROBE_TTL_MS = 6 * 60 * 60 * 1000; // 6 hours full-freshness window

const STATIC_PROBE_POOL: Record<ProbePlatformCode, UnifiedTrack[]> = {
  WY: [
    {
      id: 'probe_wy_186016',
      platform: 'WY',
      platformId: '186016',
      title: '晴天',
      artist: '周杰伦',
      album: '叶惠美',
      quality: '320k',
      duration: 269,
      colors: ['#38bdf8', '#6366f1', '#0f172a'],
    },
    {
      id: 'probe_wy_185809',
      platform: 'WY',
      platformId: '185809',
      title: '稻香',
      artist: '周杰伦',
      album: '魔杰座',
      quality: '320k',
      duration: 223,
      colors: ['#34d399', '#0ea5e9', '#0f172a'],
    },
    {
      id: 'probe_wy_347230',
      platform: 'WY',
      platformId: '347230',
      title: '海阔天空',
      artist: 'Beyond',
      album: '乐与怒',
      quality: '320k',
      duration: 326,
      colors: ['#f59e0b', '#ef4444', '#0f172a'],
    },
  ],
  TX: [
    {
      id: 'probe_tx_qingtian',
      platform: 'TX',
      platformId: '0039MnYb0qxYhV',
      songmid: '0039MnYb0qxYhV',
      title: '晴天',
      artist: '周杰伦',
      album: '叶惠美',
      quality: '320k',
      duration: 269,
      colors: ['#38bdf8', '#6366f1', '#0f172a'],
    },
    {
      id: 'probe_tx_daoxiang',
      platform: 'TX',
      platformId: '003aAYrm3GE0Ac',
      songmid: '003aAYrm3GE0Ac',
      title: '稻香',
      artist: '周杰伦',
      album: '魔杰座',
      quality: '320k',
      duration: 223,
      colors: ['#34d399', '#0ea5e9', '#0f172a'],
    },
    {
      id: 'probe_tx_haikuo',
      platform: 'TX',
      platformId: '0003ZpE43ypssl',
      songmid: '0003ZpE43ypssl',
      title: '海阔天空',
      artist: 'Beyond',
      album: '乐与怒',
      quality: '320k',
      duration: 326,
      colors: ['#f59e0b', '#ef4444', '#0f172a'],
    },
  ],
  KG: [
    {
      id: 'probe_kg_haikuo',
      platform: 'KG',
      platformId: 'CB7EE97F4CC11C4EA7A1FA4B516A5D97',
      hash: 'CB7EE97F4CC11C4EA7A1FA4B516A5D97',
      title: '海阔天空',
      artist: 'Beyond',
      album: '乐与怒',
      quality: '320k',
      duration: 326,
      colors: ['#f59e0b', '#ef4444', '#0f172a'],
    },
  ],
  KW: [
    {
      id: 'probe_kw_228908',
      platform: 'KW',
      platformId: '228908',
      songmid: '228908',
      title: '晴天',
      artist: '周杰伦',
      album: '叶惠美',
      quality: '320k',
      duration: 269,
      colors: ['#38bdf8', '#6366f1', '#0f172a'],
    },
    {
      id: 'probe_kw_440613',
      platform: 'KW',
      platformId: '440613',
      songmid: '440613',
      title: '稻香',
      artist: '周杰伦',
      album: '魔杰座',
      quality: '320k',
      duration: 223,
      colors: ['#34d399', '#0ea5e9', '#0f172a'],
    },
    {
      id: 'probe_kw_5886682',
      platform: 'KW',
      platformId: '5886682',
      songmid: '5886682',
      title: '海阔天空',
      artist: 'Beyond',
      album: '乐与怒',
      quality: '320k',
      duration: 324,
      colors: ['#f59e0b', '#ef4444', '#0f172a'],
    },
  ],
  MG: [
    {
      id: 'probe_mg_60054701923',
      platform: 'MG',
      platformId: '3790007',
      songmid: '60054701923',
      copyrightId: '60054701923',
      title: '晴天',
      artist: '周杰伦',
      album: '叶惠美',
      quality: '320k',
      duration: 270,
      colors: ['#38bdf8', '#6366f1', '#0f172a'],
    },
    {
      id: 'probe_mg_60054702010',
      platform: 'MG',
      platformId: '697066',
      songmid: '60054702010',
      copyrightId: '60054702010',
      title: '稻香',
      artist: '周杰伦',
      album: '魔杰座',
      quality: '320k',
      duration: 223,
      colors: ['#34d399', '#0ea5e9', '#0f172a'],
    },
    {
      id: 'probe_mg_6005751YL8P',
      platform: 'MG',
      platformId: '1135162566',
      songmid: '6005751YL8P',
      copyrightId: '6005751YL8P',
      title: '海阔天空',
      artist: 'Beyond',
      album: '乐与怒',
      quality: '320k',
      duration: 239,
      colors: ['#f59e0b', '#ef4444', '#0f172a'],
    },
  ],
};

let cachedKgProbeTracks: UnifiedTrack[] | null = null;
let cachedKgProbeAt = 0;
let kgPoolPromise: Promise<UnifiedTrack[]> | null = null;

async function getKgProbePool(): Promise<UnifiedTrack[]> {
  if (cachedKgProbeTracks && Date.now() - cachedKgProbeAt < 30 * 60 * 1000) {
    return cachedKgProbeTracks;
  }
  if (!kgPoolPromise) {
    kgPoolPromise = (async () => {
      try {
        const res = await withTimeout(searchKg('海阔天空', 1, 3), 3500);
        const valid = (res || []).filter((t) => Boolean(t.hash));
        if (valid.length > 0) {
          cachedKgProbeTracks = valid.slice(0, 3);
          cachedKgProbeAt = Date.now();
          return cachedKgProbeTracks;
        }
      } catch {
        // fallback to static hash
      } finally {
        kgPoolPromise = null;
      }
      return STATIC_PROBE_POOL.KG;
    })();
  }
  return kgPoolPromise;
}

function withTimeout<T>(promise: Promise<T>, ms: number, label = 'timeout'): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(label)), ms);
    promise.then(
      (val) => {
        clearTimeout(timer);
        resolve(val);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}

function isBadContentType(contentType: string): boolean {
  const ct = contentType.toLowerCase();
  if (!ct) return false;
  return ct.includes('text/html') || ct.includes('application/json') || ct.includes('text/plain');
}

/**
 * Stage 2 live stream verification:
 * Sends a tiny Range bytes=0-1023 GET (with HEAD fallback on 405/416) via CapacitorHttp
 * to confirm the resolved URL is genuinely playable and not a 403/404/HTML error page.
 */
async function verifyAudioUrlPlayable(url: string): Promise<{ ok: boolean; reason?: string }> {
  if (!url || !/^https?:\/\//i.test(url)) {
    return { ok: false, reason: '未返回有效链接' };
  }
  if (/^https?:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?\//i.test(url)) {
    return { ok: false, reason: '无效本地链接' };
  }

  // On non-native web preview (not Capacitor and not Electron Desktop), browsers block cross-origin Range checks via CORS
  if (!Capacitor.isNativePlatform() && !isDesktopMode()) {
    return { ok: true };
  }

  const httpTimeout = isTvMode() ? 2000 : 3500;
  const hardTimeout = isTvMode() ? 2400 : 4000;

  try {
    const res = await withTimeout(
      unifiedHttp({
        url,
        method: 'GET',
        headers: {
          Range: 'bytes=0-1023',
          'User-Agent': 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/126.0 Mobile Safari/537.36',
        },
        timeout: httpTimeout,
        responseType: 'text',
      }),
      hardTimeout,
      'probe_http_timeout'
    );

    if (res.status === 200 || res.status === 206) {
      const ct = res.headers['content-type'] || '';
      if (isBadContentType(ct)) {
        return { ok: false, reason: '返回非音频页面' };
      }
      return { ok: true };
    }

    // Some CDNs reject Range with 405/416 — retry once with HEAD
    if (res.status === 405 || res.status === 416) {
      const headRes = await withTimeout(
        unifiedHttp({
          url,
          method: 'HEAD',
          timeout: 3000,
        }),
        3500,
        'probe_head_timeout'
      );
      if (headRes.status >= 200 && headRes.status < 400 && !isBadContentType(headRes.headers['content-type'] || '')) {
        return { ok: true };
      }
    }

    return { ok: false, reason: `链接不可播 (${res.status || '超时'})` };
  } catch {
    return { ok: false, reason: '链接不可播或超时' };
  }
}

function getTargetPlatformsForScript(script: LxSourceScript): ProbePlatformCode[] {
  const supported: ProbePlatformCode[] = [];
  const raw = (script.platforms || []).map((p) => p.toUpperCase());
  const all: ProbePlatformCode[] = ['WY', 'TX', 'KG', 'KW', 'MG'];
  for (const pf of all) {
    if (raw.includes(pf)) supported.push(pf);
  }
  return supported.length > 0 ? supported : all;
}

async function probeSinglePlatform(
  script: LxSourceScript,
  platform: ProbePlatformCode,
  signal?: AbortSignal
): Promise<PlatformProbeResult> {
  if (signal?.aborted) {
    return { platform, ok: false, latencyMs: 0, reason: '已取消' };
  }

  const pool = platform === 'KG' ? await getKgProbePool() : STATIC_PROBE_POOL[platform];
  // Rotate starting song by timestamp so repeated probes don't hammer a single song ID
  const startIdx = Math.floor(Date.now() / 1000) % pool.length;
  const tv = isTvMode();
  const candidates = tv
    ? [pool[startIdx]]
    : pool.length > 1
    ? [pool[startIdx], pool[(startIdx + 1) % pool.length]]
    : [pool[0]];

  const t0 = Date.now();
  let lastReason = '未返回有效链接';

  for (let i = 0; i < candidates.length; i++) {
    if (signal?.aborted) {
      return { platform, ok: false, latencyMs: Date.now() - t0, reason: '已取消' };
    }
    const track = candidates[i];
    const tryQualities: AudioQuality[] = tv ? ['320k'] : i === 0 ? ['320k', '128k'] : ['128k'];
    const resolveTimeoutMs = tv ? 2200 : 4800;

    for (const q of tryQualities) {
      if (signal?.aborted) {
        return { platform, ok: false, latencyMs: Date.now() - t0, reason: '已取消' };
      }
      const attemptStart = Date.now();
      try {
        const resolved = await withTimeout(resolveUrlWithLxScript(script, track, q), resolveTimeoutMs, 'resolve_timeout');
        if (resolved?.url) {
          const check = await verifyAudioUrlPlayable(resolved.url);
          const elapsed = Math.max(80, Date.now() - attemptStart);
          if (check.ok) {
            return {
              platform,
              ok: true,
              quality: resolved.quality || q,
              latencyMs: elapsed,
            };
          }
          lastReason = check.reason || '链接不可播或超时';
          // If 320k returned an unplayable link, still try 128k before giving up on this track
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : '';
        lastReason = msg === 'resolve_timeout' ? '解析超时' : '未返回有效链接';
      }
    }
  }

  return {
    platform,
    ok: false,
    latencyMs: Math.max(100, Date.now() - t0),
    reason: lastReason,
  };
}

/**
 * Probes all supported platforms (WY / TX / KG / KW / MG) of a single LX source
 * with bounded concurrency (3 at a time) to avoid burst rate-limiting on mobile.
 */
export async function probeLxSource(
  script: LxSourceScript,
  signal?: AbortSignal
): Promise<SourceProbeReport> {
  const targetPlatforms = getTargetPlatformsForScript(script);
  // On low-RAM Android TV / Projector WebView 66, skip giant obfuscated scripts (>180KB) that freeze V8
  if (isTvMode() && (script.code?.length || 0) > 180_000) {
    return {
      sourceId: script.id,
      checkedAt: Date.now(),
      availableCount: 0,
      totalCount: targetPlatforms.length,
      avgLatencyMs: 9999,
      platforms: {},
    };
  }
  const results: PlatformProbeResult[] = new Array(targetPlatforms.length);
  let cursor = 0;
  // Network I/O runs on Android native OkHttp threads, so probing all platforms of a single
  // already-loaded lightweight script in parallel is fast (~1-2s) with zero WebView UI freeze
  const workerCount = isTvMode() ? Math.min(5, targetPlatforms.length) : Math.min(3, targetPlatforms.length);
  await Promise.all(
    Array.from({ length: workerCount }, async () => {
      while (cursor < targetPlatforms.length) {
        const idx = cursor++;
        results[idx] = await probeSinglePlatform(script, targetPlatforms[idx], signal);
      }
    })
  );
  if (isTvMode() && !signal?.aborted) {
    await new Promise((r) => setTimeout(r, 30));
  }

  const platformsMap: Partial<Record<ProbePlatformCode, PlatformProbeResult>> = {};
  let availableCount = 0;
  let okLatencySum = 0;
  let allLatencySum = 0;

  for (const r of results) {
    platformsMap[r.platform] = r;
    allLatencySum += r.latencyMs;
    if (r.ok) {
      availableCount += 1;
      okLatencySum += r.latencyMs;
    }
  }

  const avgLatencyMs =
    availableCount > 0
      ? Math.round(okLatencySum / availableCount)
      : Math.round(allLatencySum / Math.max(1, results.length));

  return {
    sourceId: script.id,
    checkedAt: Date.now(),
    availableCount,
    totalCount: targetPlatforms.length,
    avgLatencyMs,
    platforms: platformsMap,
  };
}

/**
 * Probes multiple LX sources with bounded concurrency (default 2 at a time)
 * to avoid network congestion, UI stutter, or upstream IP rate-limiting.
 */
export async function probeAllLxSources(
  sources: LxSourceScript[],
  options: {
    concurrency?: number;
    signal?: AbortSignal;
    onSourceStart?: (sourceId: string) => void;
    onSourceDone?: (report: SourceProbeReport, completedCount: number, totalCount: number) => void;
  } = {}
): Promise<SourceProbeReport[]> {
  const { concurrency = 2, signal, onSourceStart, onSourceDone } = options;
  const reports: SourceProbeReport[] = [];
  let cursor = 0;
  let completed = 0;
  const total = sources.length;

  const worker = async () => {
    while (cursor < total && !signal?.aborted) {
      const idx = cursor++;
      const src = sources[idx];
      if (!src) break;
      onSourceStart?.(src.id);
      const report = await probeLxSource(src, signal);
      if (signal?.aborted) break;
      reports.push(report);
      completed += 1;
      onSourceDone?.(report, completed, total);
    }
  };

  const workerCount = Math.max(1, Math.min(concurrency, total));
  await Promise.all(Array.from({ length: workerCount }, () => worker()));
  return reports;
}

let activeAutoProbeAbort: AbortController | null = null;
let autoProbeDelayTimer: ReturnType<typeof setTimeout> | null = null;
let lastAllFailedAutoProbeAt = 0;
const OFFLINE_RETRY_COOLDOWN_MS = 2 * 60 * 1000; // 2 minutes short cooldown when offline

export function abortAutoSourceProbe(): void {
  if (autoProbeDelayTimer) {
    clearTimeout(autoProbeDelayTimer);
    autoProbeDelayTimer = null;
  }
  if (activeAutoProbeAbort) {
    activeAutoProbeAbort.abort();
    activeAutoProbeAbort = null;
  }
}

function needsAutoSourceProbe(): boolean {
  const st = useSourceStore.getState();
  if (!st.hydrated || !st.lxSources.length) return false;
  if (lastAllFailedAutoProbeAt > 0 && Date.now() - lastAllFailedAutoProbeAt < OFFLINE_RETRY_COOLDOWN_MS) {
    return false;
  }
  const probeCount = Object.keys(st.sourceProbes || {}).length;
  const ageMs = st.lastBatchProbeAt > 0 ? Date.now() - st.lastBatchProbeAt : Infinity;
  const hasUnprobedBuiltins = st.lxSources.some((s) => !st.sourceProbes[s.id]);
  return !(probeCount > 0 && ageMs < AUTO_PROBE_TTL_MS && !hasUnprobedBuiltins);
}

/**
 * Debounced non-blocking hook called when a track starts resolving for playback:
 * - Immediate no-op if probe cache is still within the 6h validity window or a probe is already running.
 * - Debounces across rapid song skips (resets 1.8s delay) so user track-switching gets 100% network priority first.
 */
export interface ManualBatchProbeSnapshot {
  running: boolean;
  done: number;
  total: number;
  probingIds: Record<string, boolean>;
}

let manualBatchAbort: AbortController | null = null;
let manualBatchSnapshot: ManualBatchProbeSnapshot = {
  running: false,
  done: 0,
  total: 0,
  probingIds: {},
};
const manualBatchListeners = new Set<(snap: ManualBatchProbeSnapshot) => void>();

function emitManualBatchSnapshot(next: ManualBatchProbeSnapshot): void {
  manualBatchSnapshot = next;
  for (const fn of manualBatchListeners) {
    try {
      fn(next);
    } catch {
      // ignore
    }
  }
}

export function getManualBatchProbeSnapshot(): ManualBatchProbeSnapshot {
  return manualBatchSnapshot;
}

export function subscribeManualBatchProbe(
  listener: (snap: ManualBatchProbeSnapshot) => void
): () => void {
  manualBatchListeners.add(listener);
  listener(manualBatchSnapshot);
  return () => {
    manualBatchListeners.delete(listener);
  };
}

export function stopManualBatchProbe(): void {
  if (manualBatchAbort) {
    manualBatchAbort.abort();
    manualBatchAbort = null;
  }
  useSourceStore.getState().flushSourceProbesPersist();
  emitManualBatchSnapshot({ running: false, done: 0, total: 0, probingIds: {} });
}

/**
 * Starts a persistent background batch probe across all LX sources.
 * Runs at module scope so switching pages or closing Settings NEVER aborts the scan,
 * and uses a deduplicated Set counter so progress (done/total) is strictly monotonic.
 */
export async function startManualBatchProbe(): Promise<void> {
  if (manualBatchAbort) return;
  const st = useSourceStore.getState();
  const targets = [...st.lxSources];
  if (!targets.length) return;

  abortAutoSourceProbe();
  const controller = new AbortController();
  manualBatchAbort = controller;

  const total = targets.length;
  const completedIds = new Set<string>();
  const activeMap: Record<string, boolean> = {};
  emitManualBatchSnapshot({ running: true, done: 0, total, probingIds: {} });

  try {
    await probeAllLxSources(targets, {
      concurrency: isTvMode() ? 2 : 3,
      signal: controller.signal,
      onSourceStart: (sourceId) => {
        if (controller.signal.aborted) return;
        activeMap[sourceId] = true;
        emitManualBatchSnapshot({
          running: true,
          done: Math.min(total, completedIds.size),
          total,
          probingIds: { ...activeMap },
        });
      },
      onSourceDone: (report) => {
        delete activeMap[report.sourceId];
        if (controller.signal.aborted) return;
        completedIds.add(report.sourceId);
        const monotonicDone = Math.max(manualBatchSnapshot.done, Math.min(total, completedIds.size));
        const store = useSourceStore.getState();
        store.setSourceProbeReport(report, true);
        // Progressive live ranking: immediately bubble fastest working sources to #1 & activate
        store.sortSourcesByProbe(true, true);
        emitManualBatchSnapshot({
          running: true,
          done: monotonicDone,
          total,
          probingIds: { ...activeMap },
        });
      },
    });

    if (controller.signal.aborted) return;
    const best = useSourceStore.getState().sortSourcesByProbe(true);
    useSourceStore.getState().markBatchProbeCompleted(Date.now());
    if (best) {
      usePlayerStore.getState().showToast(`测速完成 · 已智能排序并优先启用「${best.shortName}」`);
    } else {
      usePlayerStore.getState().showToast('测速完成 · 暂未检测到可用直链，请检查网络或导入新源');
    }
  } finally {
    if (manualBatchAbort === controller) {
      manualBatchAbort = null;
      emitManualBatchSnapshot({ running: false, done: 0, total: 0, probingIds: {} });
    }
  }
}

export function scheduleAutoSourceProbeOnPlayback(delayMs = 1800): void {
  if (manualBatchAbort || activeAutoProbeAbort || !needsAutoSourceProbe()) return;
  if (autoProbeDelayTimer) {
    clearTimeout(autoProbeDelayTimer);
  }
  autoProbeDelayTimer = setTimeout(() => {
    autoProbeDelayTimer = null;
    void maybeStartAutoSourceProbe(2);
  }, delayMs);
}

/**
 * Silent startup / playback-triggered health check:
 * Automatically runs if never probed before, > 6 hours since last full probe, or newly shipped sources are unprobed.
 * - Preserves user's manual source choice if the user switched sources mid-probe.
 * - Never interrupts the currently playing song.
 * - Uses 2-minute short retry cooldown if 0 sources succeed (e.g. offline), instead of locking out for 6 hours.
 */
export async function maybeStartAutoSourceProbe(concurrency = 3): Promise<boolean> {
  if (manualBatchAbort || activeAutoProbeAbort || !needsAutoSourceProbe()) return false;
  if (autoProbeDelayTimer) {
    clearTimeout(autoProbeDelayTimer);
    autoProbeDelayTimer = null;
  }
  const st = useSourceStore.getState();
  const initialActiveId = st.getActiveLxSource()?.id;

  const probeCount = Object.keys(st.sourceProbes || {}).length;
  const ageMs = st.lastBatchProbeAt > 0 ? Date.now() - st.lastBatchProbeAt : Infinity;
  const hasUnprobedBuiltins = st.lxSources.some((s) => !st.sourceProbes[s.id]);

  const targets =
    probeCount > 0 && ageMs < AUTO_PROBE_TTL_MS && hasUnprobedBuiltins
      ? st.lxSources.filter((s) => !st.sourceProbes[s.id])
      : [...st.lxSources];
  if (!targets.length) return false;

  const controller = new AbortController();
  activeAutoProbeAbort = controller;
  let expectedActiveId = initialActiveId;

  try {
    const reports = await probeAllLxSources(targets, {
      concurrency: isTvMode() ? 2 : concurrency,
      signal: controller.signal,
      onSourceDone: (report) => {
        if (controller.signal.aborted) return;
        const store = useSourceStore.getState();
        store.setSourceProbeReport(report, true);
        // Progressive live ranking: immediately rank & activate fastest working source without waiting for slow/dead ones
        const userSwitchedManually = store.getActiveLxSource()?.id !== expectedActiveId;
        const best = store.sortSourcesByProbe(!userSwitchedManually, true);
        if (!userSwitchedManually && best) {
          expectedActiveId = best.id;
        }
      },
    });
    if (controller.signal.aborted) {
      useSourceStore.getState().flushSourceProbesPersist();
      return false;
    }

    const anyAvailable = reports.some((r) => r.availableCount > 0);
    if (!anyAvailable && probeCount === 0) {
      // Likely offline or transient network drop: retry after 2 minutes instead of locking out for 6 hours
      lastAllFailedAutoProbeAt = Date.now();
      useSourceStore.getState().flushSourceProbesPersist();
      return false;
    }

    lastAllFailedAutoProbeAt = 0;
    // Respect user's manual source switch if they changed active source while probe was running
    const userSwitchedManually = useSourceStore.getState().getActiveLxSource()?.id !== expectedActiveId;
    useSourceStore.getState().sortSourcesByProbe(!userSwitchedManually);
    useSourceStore.getState().markBatchProbeCompleted(Date.now());
    return true;
  } catch {
    return false;
  } finally {
    if (activeAutoProbeAbort === controller) {
      activeAutoProbeAbort = null;
    }
  }
}
