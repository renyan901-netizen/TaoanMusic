import React, { useRef, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useLibraryStore } from '../store/useLibraryStore';
import { useSourceStore } from '../store/useSourceStore';
import { usePlayerStore } from '../store/usePlayerStore';
import { syncWithWebDav } from '../core/webdavSync';
import { audioEngine } from '../core/audioEngine';
import { ArtCover } from '../components/glass/ArtCover';
import { PlatformBadge } from '../components/glass/PlatformBadge';

export const LibraryPage: React.FC = () => {
  const {
    localTracks,
    navidromeTracks,
    downloads,
    playlists,
    exportPlaylistsJson,
    exportPlaylistsM3u8,
    importPlaylistsJson,
    deletePlaylist,
  } = useLibraryStore();
  const { webdav, navidrome } = useSourceStore();
  const { openSheet, openDetailOverlay, setActiveTab, showToast } = usePlayerStore(
    useShallow((s) => ({
      openSheet: s.openSheet,
      openDetailOverlay: s.openDetailOverlay,
      setActiveTab: s.setActiveTab,
      showToast: s.showToast,
    }))
  );
  const [syncing, setSyncing] = useState(false);
  const importInputRef = useRef<HTMLInputElement | null>(null);

  const doneDownloads = downloads.filter((d) => d.status === 'done');

  const handleSync = async () => {
    if (!webdav.url || !webdav.username) {
      openSheet('webdavConfig');
      return;
    }
    setSyncing(true);
    const res = await syncWithWebDav();
    setSyncing(false);
    showToast(res.message);
  };

  const handleExport = () => {
    if (!playlists.length) {
      showToast('暂无自建混合歌单可导出');
      return;
    }
    try {
      const json = exportPlaylistsJson();
      const blob = new Blob([json], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `TAMusic_playlists_${Date.now()}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      if (navigator.clipboard) {
        void navigator.clipboard.writeText(exportPlaylistsM3u8()).catch(() => {});
      }
      showToast('已导出自建歌单 JSON（M3U8 已复制）');
    } catch {
      showToast('导出歌单失败');
    }
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const count = importPlaylistsJson(text);
      showToast(count ? `已成功导入 ${count} 个混合歌单` : '文件中未找到有效歌单');
    } catch {
      showToast('导入失败，请选择有效的 TAMusic JSON 备份文件');
    }
    e.target.value = '';
  };

  return (
    <section className="page-enter space-y-4 pt-1">
      <input
        ref={importInputRef}
        type="file"
        accept=".json,application/json"
        className="hidden"
        onChange={(e) => void handleImportFile(e)}
      />

      {/* Top Vault Summary Card */}
      <div className="p-4 rounded-[28px] liquid-glass glass-sheen flex items-center justify-between">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-indigo-400 via-fuchsia-500 to-cyan-400 p-[1.5px] shadow-lg shrink-0">
            <div className="w-full h-full rounded-[14px] bg-slate-950/65 backdrop-blur-md flex items-center justify-center font-bold text-sm">
              藏阁
            </div>
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <span className="text-[15px] font-bold truncate">离线与自建曲库中心</span>
              <span className="px-1.5 py-0.5 rounded text-[9px] font-bold badge-lx shrink-0">跨源归档</span>
            </div>
            <div className="text-[11px] text-white/60 mt-0.5 truncate">
              本地 {localTracks.length} · 离线 {doneDownloads.length} · Navidrome {navidromeTracks.length}
            </div>
          </div>
        </div>
        <button
          disabled={syncing}
          onClick={handleSync}
          className="px-3 py-1.5 rounded-full bg-white/10 border border-white/20 text-[11px] font-medium tap-spring-sm shrink-0"
        >
          {syncing ? '同步中...' : '同步'}
        </button>
      </div>

      {/* Multi-Source Quick Access Grid with Live Counts */}
      <div className="grid grid-cols-4 gap-2">
        <button
          onClick={() => openSheet('localLib')}
          className="p-2.5 rounded-[22px] liquid-glass flex flex-col items-center gap-1 tap-spring"
        >
          <svg className="w-5 h-5 text-emerald-300" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9">
            <path strokeLinecap="round" strokeLinejoin="round" d="M3 7v10a2 2 0 002 2h14a2 2 0 002-2V9a2 2 0 00-2-2h-6l-2-2H5a2 2 0 00-2 2z" />
          </svg>
          <span className="text-[10.5px] font-medium text-white/90">本地曲库</span>
          <span className="text-[9px] text-emerald-300/85 font-mono">{localTracks.length} 首</span>
        </button>

        <button
          onClick={() => openSheet('navidrome')}
          className="p-2.5 rounded-[22px] liquid-glass flex flex-col items-center gap-1 tap-spring"
        >
          <svg className="w-5 h-5 text-purple-300" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9">
            <rect x="3" y="4" width="18" height="6" rx="2" />
            <rect x="3" y="14" width="18" height="6" rx="2" />
            <circle cx="7" cy="7" r="1" fill="currentColor" />
            <circle cx="7" cy="17" r="1" fill="currentColor" />
          </svg>
          <span className="text-[10.5px] font-medium text-white/90">Navidrome</span>
          <span className="text-[9px] text-purple-300/85 font-mono">
            {navidrome.connected ? `${navidromeTracks.length} 首` : '未连接'}
          </span>
        </button>

        <button
          onClick={() => openSheet('webdavConfig')}
          className="p-2.5 rounded-[22px] liquid-glass flex flex-col items-center gap-1 tap-spring"
        >
          <svg className="w-5 h-5 text-sky-300" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9">
            <path strokeLinecap="round" strokeLinejoin="round" d="M3 15a4 4 0 004 4h9a5 5 0 10-.1-9.999 5.002 5.002 0 10-9.78 2.096A4.001 4.001 0 003 15z" />
          </svg>
          <span className="text-[10.5px] font-medium text-white/90">WebDAV</span>
          <span className="text-[9px] text-sky-300/85">{webdav.url ? '已配置' : '脱敏备份'}</span>
        </button>

        <button
          onClick={() => openSheet('downloads')}
          className="p-2.5 rounded-[22px] liquid-glass flex flex-col items-center gap-1 tap-spring"
        >
          <svg className="w-5 h-5 text-amber-300" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9">
            <path strokeLinecap="round" strokeLinejoin="round" d="M4 16v2a2 2 0 002 2h12a2 2 0 002-2v-2M7 10l5 5 5-5M12 15V3" />
          </svg>
          <span className="text-[10.5px] font-medium text-white/90">离线下载</span>
          <span className="text-[9px] text-amber-300/85 font-mono">{doneDownloads.length} 首</span>
        </button>
      </div>

      {/* Cross-Platform Custom Mixed Playlists */}
      <div className="space-y-3">
        <div className="flex items-center justify-between px-1 gap-2">
          <div className="min-w-0">
            <h3 className="text-[15px] font-semibold">自建跨平台混合歌单</h3>
            <div className="text-[10.5px] text-white/50 truncate">自由混排本地 FLAC / Navidrome / 多平台单曲</div>
          </div>
          <div className="flex gap-1.5 shrink-0">
            <button
              onClick={() => importInputRef.current?.click()}
              className="px-2.5 py-1 rounded-full liquid-glass text-[10.5px] font-medium tap-spring-sm"
            >
              导入
            </button>
            <button
              onClick={handleExport}
              className="px-2.5 py-1 rounded-full liquid-glass text-[10.5px] font-medium tap-spring-sm"
            >
              导出
            </button>
            <button
              onClick={() => openSheet('newPlaylist')}
              className="px-2.5 py-1 rounded-full liquid-glass-pill text-[10.5px] font-semibold tap-spring-sm"
            >
              + 新建
            </button>
          </div>
        </div>

        {playlists.length > 0 ? (
          <div className="grid grid-cols-2 gap-3">
            {playlists.map((p, i) => (
              <div
                key={p.id}
                onClick={() => openDetailOverlay('playlist', p.id, p.title)}
                className="p-3 rounded-[26px] liquid-glass-row tap-spring relative"
              >
                <div className="w-full aspect-square rounded-[18px] overflow-hidden mb-2.5 border border-white/20 relative">
                  <ArtCover colors={p.colors} coverUrl={p.coverUrl} seed={i + 12} />
                  <div className="absolute bottom-2 left-2 flex gap-1">
                    {p.tags.slice(0, 2).map((tg) => (
                      <span
                        key={tg}
                        className="px-1.5 py-0.5 rounded-md bg-black/50 backdrop-blur-md text-[8.5px] font-semibold text-white/90 border border-white/15"
                      >
                        {tg}
                      </span>
                    ))}
                  </div>
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      deletePlaylist(p.id);
                      showToast(`已删除歌单「${p.title}」`);
                    }}
                    className="absolute top-2 right-2 w-6 h-6 rounded-full bg-black/50 text-white/75 text-[10px] flex items-center justify-center"
                    title="删除歌单"
                  >
                    ✕
                  </button>
                </div>
                <div className="text-[12.5px] font-semibold truncate">{p.title}</div>
                <div className="text-[10.5px] text-white/55 mt-0.5">{p.trackIds.length} 首混合曲目</div>
              </div>
            ))}
          </div>
        ) : (
          <div
            onClick={() => openSheet('newPlaylist')}
            className="p-4 rounded-[24px] liquid-glass-row text-center space-y-1.5 tap-spring"
          >
            <div className="text-[13px] font-semibold text-white/90">+ 创建你的第一个跨平台混合歌单</div>
            <div className="text-[11px] text-white/55 leading-relaxed">
              首页「我的歌单」按单一登录平台独立同步；在藏阁中可自由新建歌单，把网易云、QQ、酷狗、本地 FLAC 与 Navidrome 混排收藏，并支持 WebDAV 脱敏备份。
            </div>
          </div>
        )}
      </div>

      {/* Directly Playable Local & Navidrome Quick List */}
      {(localTracks.length > 0 || navidromeTracks.length > 0) && (
        <div className="space-y-2">
          <div className="flex items-center justify-between px-1">
            <h3 className="text-[14.5px] font-semibold text-white/95">本地与自建服直播</h3>
            <span className="text-[10.5px] text-white/50">免音源直出</span>
          </div>
          {[...localTracks, ...navidromeTracks].slice(0, 6).map((t, idx) => (
            <div
              key={t.id}
              onClick={() => void audioEngine.playTrack(t, [...localTracks, ...navidromeTracks], true)}
              className="p-2.5 rounded-[20px] liquid-glass-row flex items-center gap-3 tap-spring"
            >
              <div className="w-10 h-10 rounded-[12px] overflow-hidden shrink-0 border border-white/20">
                <ArtCover colors={t.colors} coverUrl={t.coverUrl} seed={idx + 1} />
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-[13px] font-semibold text-white truncate">{t.title}</div>
                <div className="flex items-center gap-1.5 mt-0.5">
                  <PlatformBadge platform={t.platform} />
                  <span className="text-[10.5px] text-white/60 truncate">{t.artist}</span>
                </div>
              </div>
              <span className="text-[11px] text-sky-300 shrink-0">播放</span>
            </div>
          ))}
        </div>
      )}

      {/* Shortcut to Profile History */}
      <div
        onClick={() => setActiveTab(3)}
        className="p-3.5 rounded-[24px] liquid-glass-row flex items-center justify-between tap-spring"
      >
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-white/10 border border-white/15 flex items-center justify-center">
            <svg className="w-5 h-5 text-indigo-300" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <circle cx="12" cy="12" r="9" />
              <path strokeLinecap="round" d="M12 7v5l3 2" />
            </svg>
          </div>
          <div>
            <div className="text-[13px] font-semibold">播放历史与个人听歌画像</div>
            <div className="text-[11px] text-white/55">前往「我的」查看最近播放与红心收藏</div>
          </div>
        </div>
        <svg className="w-4 h-4 text-white/45" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
          <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
        </svg>
      </div>
    </section>
  );
};
