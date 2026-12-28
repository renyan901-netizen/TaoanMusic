import type { MusicPlatform } from '../types/music';
import type { LxSourceScript, ProbePlatformCode, SourceProbeReport } from '../types/source';

interface SourceHealthRecord {
  success: number;
  fail: number;
  consecutiveFail: number;
  avgLatencyMs: number;
  penalty: number;
  circuitOpenUntil: number;
  // Active connectivity probe telemetry (persisted across app restarts)
  probeOk?: boolean;
  probeLatencyMs?: number;
  probeCheckedAt?: number;
}

const CIRCUIT_BREAKER_MS = 3 * 60 * 1000; // 3 minutes cooldown after 2 consecutive failures
const PROBE_FRESH_MS = 6 * 60 * 60 * 1000; // 6 hours full weight
const PROBE_AGING_MS = 12 * 60 * 60 * 1000; // 12 hours half weight
const healthMap = new Map<string, SourceHealthRecord>();

function makeKey(sourceId: string, platform: MusicPlatform): string {
  return `${sourceId}::${platform}`;
}

function getOrCreate(sourceId: string, platform: MusicPlatform): SourceHealthRecord {
  const key = makeKey(sourceId, platform);
  let rec = healthMap.get(key);
  if (!rec) {
    rec = {
      success: 0,
      fail: 0,
      consecutiveFail: 0,
      avgLatencyMs: 900,
      penalty: 0,
      circuitOpenUntil: 0,
    };
    healthMap.set(key, rec);
  }
  return rec;
}

export function recordSourceSuccess(sourceId: string, platform: MusicPlatform, latencyMs: number): void {
  if (!sourceId) return;
  const rec = getOrCreate(sourceId, platform);
  rec.success += 1;
  rec.consecutiveFail = 0;
  rec.circuitOpenUntil = 0;
  rec.penalty = Math.max(0, rec.penalty - 1);
  const clamped = Math.max(80, Math.min(8000, latencyMs));
  rec.avgLatencyMs = rec.success === 1 ? clamped : Math.round(rec.avgLatencyMs * 0.65 + clamped * 0.35);
  // Real playback success immediately heals a stale negative probe
  if (rec.probeOk === false) {
    rec.probeOk = true;
    rec.probeLatencyMs = clamped;
    rec.probeCheckedAt = Date.now();
  }
}

export function recordSourceFailure(sourceId: string, platform: MusicPlatform): void {
  if (!sourceId) return;
  const rec = getOrCreate(sourceId, platform);
  rec.fail += 1;
  rec.consecutiveFail += 1;
  if (rec.consecutiveFail >= 2) {
    rec.circuitOpenUntil = Date.now() + CIRCUIT_BREAKER_MS;
  }
}

export function recordSourcePenalty(sourceId: string | undefined, platform: MusicPlatform): void {
  if (!sourceId) return;
  const rec = getOrCreate(sourceId, platform);
  rec.penalty += 2;
}

export function applyProbeReportToHealth(report: SourceProbeReport): void {
  if (!report?.sourceId || !report.platforms) return;
  const platforms: ProbePlatformCode[] = ['WY', 'TX', 'KG', 'KW', 'MG'];
  for (const pf of platforms) {
    const res = report.platforms[pf];
    if (!res) continue;
    const rec = getOrCreate(report.sourceId, pf);
    rec.probeOk = res.ok;
    rec.probeLatencyMs = Math.max(80, Math.min(8000, res.latencyMs || 900));
    rec.probeCheckedAt = report.checkedAt || Date.now();
    if (res.ok) {
      // Fresh successful probe clears old circuit breaker so recovered source is usable immediately
      rec.circuitOpenUntil = 0;
      rec.consecutiveFail = 0;
      if (rec.success === 0) {
        rec.avgLatencyMs = rec.probeLatencyMs;
      }
    }
  }
}

export function hydrateHealthFromProbes(probes: Record<string, SourceProbeReport>): void {
  if (!probes || typeof probes !== 'object') return;
  for (const report of Object.values(probes)) {
    if (report && report.sourceId) {
      applyProbeReportToHealth(report);
    }
  }
}

export function isSourceCircuitOpen(sourceId: string, platform: MusicPlatform): boolean {
  const rec = healthMap.get(makeKey(sourceId, platform));
  if (!rec) return false;
  return rec.circuitOpenUntil > Date.now();
}

function computeScore(sourceId: string, platform: MusicPlatform, isActive: boolean): number {
  const rec = healthMap.get(makeKey(sourceId, platform));
  let score = isActive ? 35 : 0;
  if (!rec) return score;

  const total = rec.success + rec.fail;
  if (total > 0) {
    const successRate = rec.success / total;
    score += successRate * 60;
    score += Math.max(0, 30 - rec.avgLatencyMs / 120);
  }

  // Factor in active connectivity probe with freshness decay
  if (typeof rec.probeOk === 'boolean' && rec.probeCheckedAt) {
    const ageMs = Math.max(0, Date.now() - rec.probeCheckedAt);
    const weight = ageMs <= PROBE_FRESH_MS ? 1 : ageMs <= PROBE_AGING_MS ? 0.5 : 0.2;
    if (rec.probeOk) {
      const speedBonus = Math.max(0, 35 - (rec.probeLatencyMs || 900) / 100);
      score += (75 + speedBonus) * weight;
    } else {
      score -= 120 * weight;
    }
  }

  score -= rec.consecutiveFail * 25;
  score -= rec.penalty * 18;
  if (rec.circuitOpenUntil > Date.now()) {
    score -= 200;
  }
  return score;
}

/**
 * Computes overall UI sorting score for a source based on its latest probe report.
 * - Available sources rank highest (more available platforms -> higher; lower latency -> higher)
 * - Untested sources rank in the middle (above confirmed 0-available dead sources)
 * - Confirmed dead sources (0 available) sink to the bottom
 */
export function computeOverallProbeRank(report?: SourceProbeReport): number {
  if (!report || report.totalCount <= 0) {
    return 0; // Untested
  }
  if (report.availableCount <= 0) {
    return -10000 - Math.min(9999, report.avgLatencyMs || 5000); // Confirmed dead -> bottom
  }
  const ratioScore = Math.round((report.availableCount / report.totalCount) * 1000);
  const latencyPenalty = Math.min(9000, report.avgLatencyMs || 1500);
  return report.availableCount * 100000 + ratioScore * 10 - latencyPenalty;
}

/**
 * Orders candidate LX sources for a specific platform using active probe results,
 * real-time playback health, latency, and circuit-breaker state.
 * If all sources are circuit-broken (e.g. phone just regained network), automatically ignores circuit breakers.
 */
export function rankSourcesForPlatform(
  sources: LxSourceScript[],
  activeId: string | undefined,
  platform: MusicPlatform,
  excluded: Set<string>,
  maxCount = 8
): LxSourceScript[] {
  const eligible = sources.filter((s) => !excluded.has(s.id) && !excluded.has(s.shortName));
  if (!eligible.length) return [];

  const nonBroken = eligible.filter((s) => !isSourceCircuitOpen(s.id, platform));
  const pool = nonBroken.length > 0 ? nonBroken : eligible;

  return [...pool]
    .sort((a, b) => {
      const sa = computeScore(a.id, platform, a.id === activeId);
      const sb = computeScore(b.id, platform, b.id === activeId);
      return sb - sa;
    })
    .slice(0, maxCount);
}
