import React, { useCallback, useEffect, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useThemeStore } from '../store/useThemeStore';
import { usePlayerStore } from '../store/usePlayerStore';
import { audioEngine } from '../core/audioEngine';
import { AI_THEMES, WALLPAPER_PRESETS } from '../core/presets';
import { getRuntimeAppIdentity } from '../core/appUpdater';
import {
  CACHE_LIMIT_PRESETS_MB,
  clearAudioCache,
  enforceAudioCacheLimit,
  formatCacheBytes,
  getAudioCacheLimitMb,
  getAudioCacheStats,
  getProtectedBiliFileKeyFromTrack,
  setAudioCacheLimitMb,
  type AudioCacheStats,
} from '../core/cacheManager';

interface SettingsLabPageProps {
  onTriggerGlobalWpUpload: () => void;
}

export const SettingsLabPage: React.FC<SettingsLabPageProps> = ({ onTriggerGlobalWpUpload }) => {
  const {
    aiThemeId,
    dockOpacity,
    globalWpId,
    globalWpCustomUrl,
    stageWpMode,
    stageWpPresetId,
    vinylMode,
    perfMode,
    synthEnabled,
    stageSubtitleEnabled,
    setAiThemeId,
    setDockOpacity,
    setGlobalWpId,
    toggleVinylMode,
    togglePerfMode,
    toggleSynthEnabled,
    toggleStageSubtitle,
  } = useThemeStore();

  const { openSheet, showToast, currentTrack } = usePlayerStore(
    useShallow((s) => ({
      openSheet: s.openSheet,
      showToast: s.showToast,
      currentTrack: s.queue[s.currentIndex] || null,
    }))
  );

  const [cacheStats, setCacheStats] = useState<AudioCacheStats>({
    totalBytes: 0,
    fileCount: 0,
    limitMb: getAudioCacheLimitMb(),
    nativeSupported: false,
  });
  const [cacheBusy, setCacheBusy] = useState(false);

  const refreshCacheStats = useCallback(async () => {
    const st = await getAudioCacheStats();
    setCacheStats(st);
  }, []);

  useEffect(() => {
    void refreshCacheStats();
  }, [refreshCacheStats]);

  const handleSelectCacheLimit = async (mb: number) => {
    setAudioCacheLimitMb(mb);
    setCacheStats((prev) => ({ ...prev, limitMb: mb }));
    const protectedKey = getProtectedBiliFileKeyFromTrack(currentTrack);
    if (mb > 0) {
      setCacheBusy(true);
      try {
        const res = await enforceAudioCacheLimit(protectedKey);
        await refreshCacheStats();
        if (res.deletedCount > 0) {
          showToast(`缓存上限已设为 ${mb >= 1024 ? `${mb / 1024}GB` : `${mb}MB`}，已自动释放 ${formatCacheBytes(res.freedBytes)}`);
          return;
        }
      } finally {
        setCacheBusy(false);
      }
    }
    showToast(mb === 0 ? '音频缓存上限已设为不限' : `音频缓存上限已设为 ${mb >= 1024 ? `${mb / 1024}GB` : `${mb}MB`}`);
  };

  const handleClearCache = async () => {
    if (cacheBusy) return;
    setCacheBusy(true);
    try {
      const protectedKey = getProtectedBiliFileKeyFromTrack(currentTrack);
      const res = await clearAudioCache(protectedKey);
      await refreshCacheStats();
      if (res.deletedCount > 0) {
        showToast(`已清理 ${res.deletedCount} 个缓存文件，释放 ${formatCacheBytes(res.freedBytes)}`);
      } else {
        showToast('当前暂无可清理的音频缓存');
      }
    } finally {
      setCacheBusy(false);
    }
  };

  const stageSummary = () => {
    if (stageWpMode === 'aurora') return '柔和漫射光晕';
    if (stageWpMode === 'coverBlur') return '专辑封面虚化';
    if (stageWpMode === 'syncGlobal') return '跟随全局壁纸';
    if (stageWpMode === 'custom') return '自定义图片';
    const preset = WALLPAPER_PRESETS.find((p) => p.id === stageWpPresetId);
    return preset?.name || '精选壁纸';
  };

  return (
    <section className="page-enter space-y-4 pt-1">
      <div className="px-1">
        <h2 className="text-[26px] font-bold tracking-tight leading-none">外观设置</h2>
        <p className="text-[11px] text-white/50 mt-1.5">
          内容纯净呈现，悬浮操控层采用液态玻璃材质
        </p>
      </div>

      {/* 1. Curated 4-Theme Selector (2x2 Grid) */}
      <div className="p-4 rounded-[22px] liquid-glass space-y-3">
        <div>
          <div className="text-[13.5px] font-semibold text-white/95">主题外观</div>
          <div className="text-[10.5px] text-white/50 mt-0.5">精选 4 套高定配色，开箱即舒适</div>
        </div>
        <div className="grid grid-cols-2 gap-2.5">
          {AI_THEMES.map((item) => {
            const active = aiThemeId === item.id;
            const swatchBg = item.colors
              ? `linear-gradient(135deg, ${item.colors[0]} 0%, ${item.colors[1]} 100%)`
              : 'conic-gradient(from 140deg, #475569, #7c404a, #29544e, #664b36, #475569)';
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setAiThemeId(item.id);
                  showToast(`已切换为「${item.name}」`);
                }}
                className={`p-3 rounded-[18px] border text-left transition tap-spring-sm flex items-center gap-2.5 ${
                  active
                    ? 'bg-white/14 border-white/35'
                    : 'bg-white/5 border-white/10'
                }`}
              >
                <span
                  className="w-8 h-8 rounded-full border border-white/25 shrink-0 shadow-inner"
                  style={{ background: swatchBg }}
                />
                <div className="min-w-0 flex-1">
                  <div className="text-[12.5px] font-semibold text-white truncate">{item.name}</div>
                  <div className="text-[9.5px] text-white/50 truncate mt-0.5">
                    {active ? '当前使用' : item.desc.split('·')[0].trim()}
                  </div>
                </div>
              </button>
            );
          })}
        </div>

        {/* Single Floating Glass Opacity Slider */}
        <div className="pt-3 border-t border-white/8 space-y-1.5">
          <div className="flex items-center justify-between text-[12px]">
            <span className="font-medium text-white/85">悬浮液态玻璃透明度</span>
            <span className="font-mono text-[11px] text-white/65">{dockOpacity}%</span>
          </div>
          <input
            type="range"
            min="4"
            max="68"
            value={dockOpacity}
            onChange={(e) => setDockOpacity(Number(e.target.value))}
            className="w-full liquid-slider"
          />
          <div className="flex justify-between text-[9.5px] text-white/40">
            <span>极简通透</span>
            <span>默认 18%</span>
            <span>浓郁烟熏</span>
          </div>
        </div>
      </div>

      {/* 2. Simple Global Wallpaper Card (No messy sliders) */}
      <div className="p-4 rounded-[22px] liquid-glass space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="text-[13.5px] font-semibold text-white/95">自定义背景壁纸</div>
            <div className="text-[10.5px] text-white/50 mt-0.5">
              {globalWpId === 'custom' && globalWpCustomUrl
                ? '当前：已启用自定义本地图片'
                : '当前：使用主题默认纯净背景'}
            </div>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            {globalWpId !== 'aurora' && (
              <button
                type="button"
                onClick={() => {
                  setGlobalWpId('aurora');
                  showToast('已恢复主题默认纯净背景');
                }}
                className="px-3 py-1.5 rounded-full bg-white/10 border border-white/15 text-[11px] font-medium text-white/80 tap-spring-sm"
              >
                恢复默认
              </button>
            )}
            <button
              type="button"
              onClick={onTriggerGlobalWpUpload}
              className="px-3.5 py-1.5 rounded-full liquid-glass-pill text-[11px] font-semibold text-white tap-spring-sm"
            >
              上传图片
            </button>
          </div>
        </div>
      </div>

      {/* 3. Player Stage & Playback Appearance */}
      <div className="p-4 rounded-[22px] liquid-glass divide-y divide-white/8">
        <div
          onClick={() => openSheet('stageWallpaper')}
          className="pb-3 flex items-center justify-between gap-3 tap-spring-sm"
        >
          <div className="min-w-0">
            <div className="text-[13px] font-semibold text-white/95">歌词舞台背景</div>
            <div className="text-[10.5px] text-white/50 mt-0.5">当前：{stageSummary()}</div>
          </div>
          <span className="text-[11.5px] text-white/55 shrink-0">选择 ›</span>
        </div>

        <div className="py-3 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="text-[13px] font-semibold text-white/95">播放页黑胶唱盘形态</div>
            <div className="text-[10.5px] text-white/50 mt-0.5">开启后封面以旋转黑胶唱片呈现</div>
          </div>
          <button
            type="button"
            onClick={() => {
              toggleVinylMode();
              showToast(!vinylMode ? '已切换为黑胶唱盘形态' : '已切换为经典专辑封面');
            }}
            className={`w-11 h-6 rounded-full ${
              vinylMode ? 'bg-rose-500/85 border-white/25' : 'bg-white/15 border-white/15'
            } border p-0.5 transition-colors relative shrink-0`}
          >
            <div
              className="w-[18px] h-[18px] rounded-full bg-white shadow transition-transform duration-300"
              style={{ transform: vinylMode ? 'translateX(20px)' : 'translateX(0)' }}
            />
          </button>
        </div>

        <div className="pt-3 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="text-[13px] font-semibold text-white/95">歌词舞台底部字幕</div>
            <div className="text-[10.5px] text-white/50 mt-0.5">封面视图下同步显示当前歌词</div>
          </div>
          <button
            type="button"
            onClick={() => {
              toggleStageSubtitle();
              showToast(!stageSubtitleEnabled ? '已开启舞台字幕' : '已关闭舞台字幕');
            }}
            className={`w-11 h-6 rounded-full ${
              stageSubtitleEnabled ? 'bg-rose-500/85 border-white/25' : 'bg-white/15 border-white/15'
            } border p-0.5 transition-colors relative shrink-0`}
          >
            <div
              className="w-[18px] h-[18px] rounded-full bg-white shadow transition-transform duration-300"
              style={{ transform: stageSubtitleEnabled ? 'translateX(20px)' : 'translateX(0)' }}
            />
          </button>
        </div>
      </div>

      {/* 4. Performance & Audio */}
      <div className="p-4 rounded-[22px] liquid-glass divide-y divide-white/8">
        <div className="pb-3 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="text-[13px] font-semibold text-white/95">流畅省电模式</div>
            <div className="text-[10.5px] text-white/50 mt-0.5">降低悬浮玻璃模糊开销，中低端机更顺滑</div>
          </div>
          <button
            type="button"
            onClick={() => {
              togglePerfMode();
              showToast(!perfMode ? '已开启流畅省电模式' : '已恢复标准视觉效果');
            }}
            className={`w-11 h-6 rounded-full ${
              perfMode ? 'bg-emerald-500/85 border-white/25' : 'bg-white/15 border-white/15'
            } border p-0.5 transition-colors relative shrink-0`}
          >
            <div
              className="w-[18px] h-[18px] rounded-full bg-white shadow transition-transform duration-300"
              style={{ transform: perfMode ? 'translateX(20px)' : 'translateX(0)' }}
            />
          </button>
        </div>

        <div className="pt-3 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="text-[13px] font-semibold text-white/95">柔和环境声场试听</div>
            <div className="text-[10.5px] text-white/50 mt-0.5">演示曲目无外链时提供柔和合成器氛围</div>
          </div>
          <button
            type="button"
            onClick={() => {
              const next = !synthEnabled;
              toggleSynthEnabled();
              audioEngine.syncSynthToggle(next);
              showToast(next ? '已开启柔和环境声场试听' : '已静音环境音频');
            }}
            className={`w-11 h-6 rounded-full ${
              synthEnabled ? 'bg-emerald-500/85 border-white/25' : 'bg-white/15 border-white/15'
            } border p-0.5 transition-colors relative shrink-0`}
          >
            <div
              className="w-[18px] h-[18px] rounded-full bg-white shadow transition-transform duration-300"
              style={{ transform: synthEnabled ? 'translateX(20px)' : 'translateX(0)' }}
            />
          </button>
        </div>
      </div>

      {/* 5. Smart Audio Cache Limit Management */}
      <div className="p-4 rounded-[22px] liquid-glass space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="text-[13px] font-semibold text-white/95">智能音频缓存管理</div>
            <div className="text-[10.5px] text-white/50 mt-0.5">
              超出上限自动淘汰最旧缓存，不影响已下载歌曲
            </div>
          </div>
          <button
            type="button"
            disabled={cacheBusy}
            onClick={handleClearCache}
            className="px-3 py-1.5 rounded-full bg-rose-500/20 border border-rose-300/30 text-[11px] font-semibold text-rose-200 tap-spring-sm shrink-0 disabled:opacity-50"
          >
            {cacheBusy ? '清理中...' : '清理缓存'}
          </button>
        </div>

        <div className="px-3 py-2.5 rounded-2xl bg-white/6 border border-white/10 space-y-2">
          <div className="flex items-center justify-between text-[11px]">
            <span className="text-white/65">
              当前已用：{formatCacheBytes(cacheStats.totalBytes)}
              {cacheStats.fileCount > 0 ? ` · ${cacheStats.fileCount} 首` : ''}
            </span>
            <span className="font-mono text-sky-300">
              上限：{cacheStats.limitMb === 0 ? '不限' : cacheStats.limitMb >= 1024 ? `${cacheStats.limitMb / 1024} GB` : `${cacheStats.limitMb} MB`}
            </span>
          </div>
          {cacheStats.limitMb > 0 && (
            <div className="h-1.5 w-full rounded-full bg-white/10 overflow-hidden">
              <div
                className="h-full rounded-full bg-gradient-to-r from-sky-400 to-emerald-400 transition-all duration-300"
                style={{
                  width: `${Math.min(100, Math.round((cacheStats.totalBytes / (cacheStats.limitMb * 1024 * 1024)) * 100))}%`,
                }}
              />
            </div>
          )}
        </div>

        <div className="grid grid-cols-5 gap-1.5">
          {CACHE_LIMIT_PRESETS_MB.map((mb) => {
            const active = cacheStats.limitMb === mb;
            const label = mb === 0 ? '不限' : mb >= 1024 ? `${mb / 1024}GB` : `${mb}M`;
            return (
              <button
                key={mb}
                type="button"
                disabled={cacheBusy}
                onClick={() => void handleSelectCacheLimit(mb)}
                className={`py-1.5 rounded-xl text-[11px] font-semibold border transition tap-spring-sm ${
                  active
                    ? 'bg-sky-500/28 border-sky-300/60 text-sky-100'
                    : 'bg-white/6 border-white/12 text-white/70 hover:bg-white/10'
                }`}
              >
                {label}
              </button>
            );
          })}
        </div>
      </div>

      <div className="text-center text-[10.5px] text-white/40 py-1">
        {getRuntimeAppIdentity().name} · {getRuntimeAppIdentity().version}
      </div>
    </section>
  );
};
