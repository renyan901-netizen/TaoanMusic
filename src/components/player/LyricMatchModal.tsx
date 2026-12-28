import React, { useCallback, useEffect, useState } from 'react';
import { aggregateSearch, loadLyricsForTrack } from '../../core/providers';
import {
  cleanTitleForLyricSearch,
  clearCustomLyricBinding,
  saveCustomLyricBinding,
  saveCustomLyricOffset,
} from '../../core/customLyrics';
import { audioEngine } from '../../core/audioEngine';
import { formatTime } from '../../core/presets';
import { usePlayerStore } from '../../store/usePlayerStore';
import { PlatformBadge } from '../glass/PlatformBadge';
import type { LyricLine, UnifiedTrack } from '../../types/music';

interface LyricMatchModalProps {
  open: boolean;
  track: UnifiedTrack;
  lyricOffsetSec: number;
  initialTab?: 'match' | 'align';
  onChangeOffset: (sec: number) => void;
  onClose: () => void;
}

export const LyricMatchModal: React.FC<LyricMatchModalProps> = ({
  open,
  track,
  lyricOffsetSec,
  initialTab,
  onChangeOffset,
  onClose,
}) => {
  const showToast = usePlayerStore((s) => s.showToast);
  const updateTrackMetaById = usePlayerStore((s) => s.updateTrackMetaById);

  const [tab, setTab] = useState<'match' | 'align'>('match');
  const [keyword, setKeyword] = useState('');
  const [searching, setSearching] = useState(false);
  const [applyingId, setApplyingId] = useState<string | null>(null);
  const [candidates, setCandidates] = useState<UnifiedTrack[]>([]);

  const lyrics: LyricLine[] = track.lyrics || [];

  const runSearch = useCallback(async (q: string) => {
    const trimmed = q.trim();
    if (!trimmed) return;
    setSearching(true);
    try {
      const list = await aggregateSearch(trimmed, 'ALL', 1);
      // Exclude BL / local tracks as lyric donors; keep WY / TX / KG / KW / MG
      const filtered = list.filter(
        (item) => item.platform !== 'BL' && item.platform !== '本地' && item.platform !== 'Navidrome'
      );
      setCandidates(filtered.slice(0, 25));
    } catch {
      setCandidates([]);
    } finally {
      setSearching(false);
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    const cleaned = cleanTitleForLyricSearch(track.title, track.artist);
    setKeyword(cleaned);
    setTab(initialTab || (lyrics.length > 0 && track.platform !== 'BL' ? 'align' : 'match'));
    void runSearch(cleaned);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, track.id, initialTab]);

  if (!open) return null;

  const handleApplyCandidate = async (cand: UnifiedTrack) => {
    setApplyingId(cand.id);
    try {
      const fetched = await loadLyricsForTrack(cand, true);
      if (!fetched.length) {
        showToast(`「${cand.title}」暂无可用时间轴歌词，换一条试试`);
        return;
      }
      updateTrackMetaById(track.id, { lyrics: fetched });
      await saveCustomLyricBinding(track.id, {
        lyrics: fetched,
        offsetSec: 0,
        matchedLabel: `${cand.title} - ${cand.artist}`,
        confirmed: true,
      });
      onChangeOffset(0);
      showToast(`已匹配歌词「${cand.title} · ${cand.artist}」`);
      if (track.platform === 'BL') {
        setTab('align');
      }
    } catch {
      showToast('拉取歌词失败，请稍后重试');
    } finally {
      setApplyingId(null);
    }
  };

  const handleAlignToLine = async (line: LyricLine) => {
    const livePos = audioEngine.getPreciseCurrentTime();
    // Folia/stage evaluates effectiveTime = livePos + offsetSec, so offsetSec = line.t - livePos
    const nextOffset = Number((line.t - livePos).toFixed(1));
    onChangeOffset(nextOffset);
    await saveCustomLyricOffset(track.id, nextOffset);
    showToast(
      `已对齐到「${line.text.slice(0, 12)}」(${nextOffset > 0 ? `+${nextOffset}` : nextOffset}s)`
    );
  };

  const handleStepOffset = async (delta: number) => {
    const nextOffset = Number((lyricOffsetSec + delta).toFixed(1));
    onChangeOffset(nextOffset);
    await saveCustomLyricOffset(track.id, nextOffset);
  };

  const handleClearLyrics = async () => {
    updateTrackMetaById(track.id, { lyrics: [] });
    await clearCustomLyricBinding(track.id);
    onChangeOffset(0);
    showToast('已清空当前曲目歌词');
  };

  return (
    <div
      onClick={(e) => {
        e.stopPropagation();
        onClose();
      }}
      className="stage-dark-scope fixed inset-0 z-50 bg-black/65 backdrop-blur-md flex items-end justify-center p-3"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{ paddingBottom: 'calc(14px + var(--safe-bottom))' }}
        className="w-full max-w-md max-h-[78vh] rounded-[28px] bg-slate-900/95 border border-white/20 shadow-2xl p-4 flex flex-col gap-3"
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="text-[15px] font-bold text-white truncate">歌词在线匹配与片段对齐</div>
            <div className="text-[11px] text-white/55 truncate mt-0.5">{track.title}</div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-full bg-white/10 border border-white/15 text-white/80 flex items-center justify-center shrink-0 tap-spring-sm"
            aria-label="关闭"
          >
            ✕
          </button>
        </div>

        {/* Mode Switch Tabs */}
        <div className="grid grid-cols-2 gap-1.5 p-1 rounded-full bg-white/8 border border-white/12">
          <button
            type="button"
            onClick={() => setTab('match')}
            className={`py-1.5 rounded-full text-[12px] font-semibold transition ${
              tab === 'match' ? 'bg-white/20 text-white' : 'text-white/60'
            }`}
          >
            在线匹配歌词
          </button>
          <button
            type="button"
            onClick={() => setTab('align')}
            className={`py-1.5 rounded-full text-[12px] font-semibold transition ${
              tab === 'align' ? 'bg-white/20 text-white' : 'text-white/60'
            }`}
          >
            片段对齐 ({lyrics.length})
          </button>
        </div>

        {tab === 'match' ? (
          <>
            <div className="flex items-center gap-1.5">
              <input
                type="text"
                value={keyword}
                onChange={(e) => setKeyword(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && keyword.trim()) void runSearch(keyword);
                }}
                placeholder="输入真歌名或歌手搜索歌词..."
                className="flex-1 min-w-0 h-9 px-3 rounded-full bg-white/10 border border-white/18 text-[12px] text-white placeholder-white/45 outline-none"
              />
              <button
                type="button"
                disabled={searching}
                onClick={() => void runSearch(keyword)}
                className="px-3.5 h-9 rounded-full bg-sky-500/30 border border-sky-400/50 text-[11.5px] font-semibold text-sky-100 shrink-0 tap-spring-sm"
              >
                {searching ? '搜索中' : '搜索'}
              </button>
              {lyrics.length > 0 && (
                <button
                  type="button"
                  onClick={() => void handleClearLyrics()}
                  className="px-2.5 h-9 rounded-full bg-rose-500/20 border border-rose-400/35 text-[11px] font-semibold text-rose-200 shrink-0 tap-spring-sm"
                >
                  清空
                </button>
              )}
            </div>

            <div className="flex-1 overflow-y-auto no-scrollbar space-y-1.5 min-h-[180px]">
              {searching ? (
                <div className="text-center py-10 text-xs text-white/55">正在跨平台搜索匹配歌词...</div>
              ) : candidates.length === 0 ? (
                <div className="text-center py-10 text-xs text-white/50">
                  未搜到候选曲目，可精简上方关键词（如只留歌名）重试
                </div>
              ) : (
                candidates.map((cand, idx) => {
                  const busy = applyingId === cand.id;
                  return (
                    <button
                      key={`${cand.id}_${idx}`}
                      type="button"
                      disabled={Boolean(applyingId)}
                      onClick={() => void handleApplyCandidate(cand)}
                      className="w-full px-3 py-2 rounded-[16px] bg-white/6 border border-white/12 flex items-center justify-between gap-2 text-left hover:bg-white/10 transition tap-spring-sm disabled:opacity-60"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="text-[12.5px] font-semibold text-white truncate">{cand.title}</div>
                        <div className="flex items-center gap-1.5 mt-0.5 text-[10.5px] text-white/55">
                          <PlatformBadge platform={cand.platform} />
                          <span className="truncate">{cand.artist}</span>
                          {cand.duration > 0 && (
                            <span className="font-mono text-[10px] text-white/45 shrink-0">
                              {formatTime(cand.duration)}
                            </span>
                          )}
                        </div>
                      </div>
                      <span className="px-2.5 py-1 rounded-full bg-emerald-500/20 border border-emerald-400/40 text-[10.5px] font-semibold text-emerald-200 shrink-0">
                        {busy ? '拉取中...' : '使用'}
                      </span>
                    </button>
                  );
                })
              )}
            </div>
          </>
        ) : (
          <>
            {/* Quick Fine-Tune Controls */}
            <div className="p-2.5 rounded-[18px] bg-white/6 border border-white/12 space-y-2">
              <div className="flex items-center justify-between text-[11px] text-white/70">
                <span>翻唱片段/前奏不齐？听到唱哪句就点右侧「对齐到此句」</span>
                <span className="font-mono font-bold text-sky-300 shrink-0 ml-2">
                  {lyricOffsetSec > 0 ? `+${lyricOffsetSec.toFixed(1)}s` : `${lyricOffsetSec.toFixed(1)}s`}
                </span>
              </div>
              <div className="flex items-center justify-between gap-1.5">
                {[-2, -0.5, 0.5, 2].map((d) => (
                  <button
                    key={d}
                    type="button"
                    onClick={() => void handleStepOffset(d)}
                    className="flex-1 py-1 rounded-full bg-white/10 border border-white/15 text-[11px] font-semibold text-white/90 tap-spring-sm"
                  >
                    {d > 0 ? `+${d}s` : `${d}s`}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => {
                    onChangeOffset(0);
                    void saveCustomLyricOffset(track.id, 0);
                  }}
                  className="px-2.5 py-1 rounded-full bg-rose-500/18 border border-rose-400/35 text-[11px] font-semibold text-rose-200 tap-spring-sm"
                >
                  复位
                </button>
              </div>
            </div>

            {/* Clickable Lyric Lines for Instant Anchor Alignment */}
            <div className="flex-1 overflow-y-auto no-scrollbar space-y-1 min-h-[180px]">
              {lyrics.length === 0 ? (
                <div className="text-center py-10 text-xs text-white/50">
                  当前曲目暂无歌词，请先切到「在线匹配歌词」搜索并应用
                </div>
              ) : (
                lyrics.map((line, idx) => (
                  <div
                    key={`${line.t}_${idx}`}
                    className="px-2.5 py-2 rounded-[14px] bg-white/5 border border-white/10 flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="text-[12px] text-white/90 truncate">{line.text}</div>
                      <div className="text-[9.5px] font-mono text-white/45 mt-0.5">{formatTime(line.t)}</div>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleAlignToLine(line)}
                      className="px-2.5 py-1 rounded-full bg-sky-500/22 border border-sky-400/45 text-[10px] font-semibold text-sky-200 shrink-0 tap-spring-sm"
                    >
                      对齐到此句
                    </button>
                  </div>
                ))
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
};
