import React, { useEffect, useRef, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useLibraryStore } from '../store/useLibraryStore';
import { useSourceStore } from '../store/useSourceStore';
import { usePlayerStore } from '../store/usePlayerStore';
import { audioEngine } from '../core/audioEngine';
import { deleteDownloadTask, listDownloadDirectoryFiles, pruneMissingDownloads } from '../core/downloadManager';
import { importPlaylistFromShareLink } from '../core/playlistLinkImporter';
import { pickColorPalette } from '../core/presets';
import { getDesktopBridge } from '../desktop/desktopBridge';
import { ArtCover } from '../components/glass/ArtCover';
import type { UnifiedTrack } from '../types/music';

export const LibraryHubPage: React.FC = () => {
  const {
    downloads,
    playlists,
    history,
    localTracks,
    navidromeTracks,
    findTrackById,
    deletePlaylist,
    addImportedPlaylist,
    importPlaylistsJson,
    exportPlaylistsJson,
    exportPlaylistsM3u8,
  } = useLibraryStore();

  const { downloadDir, downloadQuality, navidrome, setDownloadDir } = useSourceStore(
    useShallow((s) => ({
      downloadDir: s.downloadDir,
      downloadQuality: s.downloadQuality,
      navidrome: s.navidrome,
      setDownloadDir: s.setDownloadDir,
    }))
  );
  const desktop = getDesktopBridge();

  const { openSheet, openDetailOverlay, showToast } = usePlayerStore(
    useShallow((s) => ({
      openSheet: s.openSheet,
      openDetailOverlay: s.openDetailOverlay,
      showToast: s.showToast,
    }))
  );

  const [downloadsExpanded, setDownloadsExpanded] = useState(false);
  const [importToolsExpanded, setImportToolsExpanded] = useState(false);
  const [scanningDir, setScanningDir] = useState(false);
  const [dirFiles, setDirFiles] = useState<Array<{ name: string; sizeText: string; uri?: string }>>([]);
  const [showPasteImport, setShowPasteImport] = useState(false);
  const [importText, setImportText] = useState('');
  const [linkImportText, setLinkImportText] = useState('');
  const [linkImporting, setLinkImporting] = useState(false);
  const [confirmDelPlId, setConfirmDelPlId] = useState<string | null>(null);
  const jsonInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    void pruneMissingDownloads();
  }, []);

  const completedDownloads = downloads.filter((d) => d.status === 'done');
  const activeDownloads = downloads.filter((d) => d.status !== 'done');
  const failedDownloads = activeDownloads.filter((d) => d.status === 'error');

  const playDownloadTask = (d: (typeof downloads)[number]) => {
    const existing = findTrackById(d.trackId);
    const track: UnifiedTrack = existing
      ? { ...existing, localUri: d.localUri || existing.localUri }
      : {
          id: d.trackId,
          title: d.title,
          artist: d.artist,
          album: d.album || '离线下载',
          platform: d.platform || '本地',
          quality: d.quality,
          duration: d.duration || 210,
          localUri: d.localUri,
          coverUrl: d.coverUrl,
          colors: d.colors || pickColorPalette(d.title + d.artist),
        };
    const allOffline: UnifiedTrack[] = completedDownloads.map((item) => {
      const f = findTrackById(item.trackId);
      return f
        ? { ...f, localUri: item.localUri || f.localUri, coverUrl: f.coverUrl || item.coverUrl }
        : {
            id: item.trackId,
            title: item.title,
            artist: item.artist,
            album: item.album || '离线下载',
            platform: item.platform || '本地',
            quality: item.quality,
            duration: item.duration || 210,
            localUri: item.localUri,
            coverUrl: item.coverUrl,
            colors: item.colors || pickColorPalette(item.title + item.artist),
          };
    });
    void audioEngine.playTrack(track, allOffline.length ? allOffline : [track], true);
  };

  const handleScanDownloadDir = async () => {
    setScanningDir(true);
    try {
      const res = await listDownloadDirectoryFiles();
      setDirFiles(res.files);
      showToast(`已扫描 Documents/${downloadDir}：发现 ${res.files.length} 个音频文件`);
    } finally {
      setScanningDir(false);
    }
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const count = importPlaylistsJson(text);
      showToast(count > 0 ? `成功导入 ${count} 个歌单` : '未识别到有效歌单 JSON 格式');
    } catch {
      showToast('歌单文件读取失败');
    }
    e.target.value = '';
  };

  const handleLinkImport = async () => {
    const raw = linkImportText.trim();
    if (!raw) {
      showToast('请先粘贴歌单分享链接或文案');
      return;
    }
    setLinkImporting(true);
    try {
      const res = await importPlaylistFromShareLink(raw);
      const pl = addImportedPlaylist(res.title, res.tracks, res.sourceLabel, res.coverUrl);
      setLinkImportText('');
      setImportToolsExpanded(false);
      showToast(`已导入「${pl.title}」(${res.tracks.length} 首 · ${res.sourceLabel})`);
      openDetailOverlay('playlist', pl.id, pl.title);
    } catch (err) {
      showToast(err instanceof Error ? err.message : '歌单链接解析失败，请稍后重试');
    } finally {
      setLinkImporting(false);
    }
  };

  const handlePasteImport = () => {
    if (!importText.trim()) {
      showToast('请先粘贴歌单 JSON 内容');
      return;
    }
    const count = importPlaylistsJson(importText);
    if (count > 0) {
      setImportText('');
      setShowPasteImport(false);
      setImportToolsExpanded(false);
      showToast(`已导入 ${count} 个歌单`);
    } else {
      showToast('未识别到有效歌单 JSON');
    }
  };

  const triggerTextExport = (content: string, filename: string, mime: string) => {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 10000);
    showToast(`已导出 ${filename}`);
  };

  return (
    <section className="page-enter space-y-4 pt-1">
      <input
        ref={jsonInputRef}
        type="file"
        accept=".json,application/json,text/plain"
        className="hidden"
        onChange={(e) => void handleImportFile(e)}
      />

      {/* Header */}
      <div className="flex items-center justify-between gap-2 px-1">
        <h2 className="text-[26px] font-bold tracking-tight text-white leading-none">资料库</h2>
        <div className="shrink-0 flex items-center gap-1.5">
          <button
            onClick={() => openSheet('newPlaylist')}
            className="px-3.5 py-1.5 rounded-full liquid-glass-pill text-[11px] leading-none font-semibold text-white whitespace-nowrap shrink-0 tap-spring-sm"
          >
            + 新建歌单
          </button>
        </div>
      </div>

      {/* Xinggui 2x2 Quick Stat Tiles (最近播放 / 已下载 / 本地无损库 / Navidrome) */}
      <div className="grid grid-cols-2 gap-2.5">
        <button
          type="button"
          onClick={() => openSheet('fullHistory')}
          className="p-3.5 rounded-[18px] liquid-glass text-left flex items-center gap-3 tap-spring-sm"
        >
          <span
            className="w-9 h-9 rounded-xl bg-white/8 border border-white/12 flex items-center justify-center shrink-0"
            style={{ color: 'var(--accent-xinggui, #ff886e)' }}
          >
            <svg className="w-[18px] h-[18px]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <path strokeLinecap="round" strokeLinejoin="round" d="M3 12a9 9 0 109-9 9.75 9.75 0 00-6.74 2.74L3 8M3 3v5h5M12 7v5l4 2" />
            </svg>
          </span>
          <div className="min-w-0">
            <div className="text-[13.5px] font-semibold text-white truncate">最近播放</div>
            <div className="text-[11px] text-white/55 mt-0.5">{history.length} 首</div>
          </div>
        </button>

        <button
          type="button"
          onClick={() => setDownloadsExpanded((v) => !v)}
          className="p-3.5 rounded-[18px] liquid-glass text-left flex items-center gap-3 tap-spring-sm"
        >
          <span
            className="w-9 h-9 rounded-xl bg-white/8 border border-white/12 flex items-center justify-center shrink-0"
            style={{ color: 'var(--accent-xinggui, #ff886e)' }}
          >
            <svg className="w-[18px] h-[18px]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <path strokeLinecap="round" strokeLinejoin="round" d="M12 4v11m0 0l-4-4m4 4l4-4M5 19h14" />
            </svg>
          </span>
          <div className="min-w-0">
            <div className="text-[13.5px] font-semibold text-white truncate">已下载</div>
            <div className="text-[11px] text-white/55 mt-0.5">{completedDownloads.length} 首</div>
          </div>
        </button>

        <button
          type="button"
          onClick={() => openSheet('localLib')}
          className="p-3.5 rounded-[18px] liquid-glass text-left flex items-center gap-3 tap-spring-sm"
        >
          <span
            className="w-9 h-9 rounded-xl bg-white/8 border border-white/12 flex items-center justify-center shrink-0"
            style={{ color: 'var(--accent-xinggui, #ff886e)' }}
          >
            <svg className="w-[18px] h-[18px]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <path strokeLinecap="round" strokeLinejoin="round" d="M3 7a2 2 0 012-2h4l2 2h8a2 2 0 012 2v8a2 2 0 01-2 2H5a2 2 0 01-2-2V7z" />
            </svg>
          </span>
          <div className="min-w-0">
            <div className="text-[13.5px] font-semibold text-white truncate">本地无损库</div>
            <div className="text-[11px] text-white/55 mt-0.5">{localTracks.length} 首</div>
          </div>
        </button>

        <button
          type="button"
          onClick={() => openSheet('navidrome')}
          className="p-3.5 rounded-[18px] liquid-glass text-left flex items-center gap-3 tap-spring-sm"
        >
          <span
            className="w-9 h-9 rounded-xl bg-white/8 border border-white/12 flex items-center justify-center shrink-0"
            style={{ color: 'var(--accent-xinggui, #ff886e)' }}
          >
            <svg className="w-[18px] h-[18px]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <path strokeLinecap="round" strokeLinejoin="round" d="M4 14.899A7 7 0 1115.71 8h1.79a4.5 4.5 0 012.5 8.242M12 12v9m0 0l-3-3m3 3l3-3" />
            </svg>
          </span>
          <div className="min-w-0">
            <div className="text-[13.5px] font-semibold text-white truncate">Navidrome</div>
            <div className="text-[11px] text-white/55 mt-0.5">
              {navidrome.connected ? `${navidromeTracks.length} 首` : '未连接'}
            </div>
          </div>
        </button>
      </div>

      {/* Organized Library Hub — Collapsible Drawers instead of Flat Clutter */}
      <div className="space-y-2.5">
        {/* 1. Collapsible Downloaded Music Drawer */}
        <div className="rounded-[24px] liquid-glass overflow-hidden">
          <div
            onClick={() => {
              setDownloadsExpanded((v) => {
                if (v) setDirFiles([]);
                return !v;
              });
            }}
            className="p-3.5 flex items-center justify-between gap-3 cursor-pointer tap-spring-sm"
          >
            <div className="flex items-center gap-3 min-w-0 flex-1">
              <div className="w-10 h-10 rounded-[14px] bg-gradient-to-br from-emerald-500/35 to-teal-500/25 border border-emerald-300/30 flex items-center justify-center shrink-0">
                <svg className="w-5 h-5 text-emerald-300" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M12 4v11m0 0l-4-4m4 4l4-4M5 19h14" />
                </svg>
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <span className="text-[14px] font-semibold text-white">已下载音乐</span>
                  <span className="px-1.5 py-[1px] rounded-full bg-white/10 text-[10px] font-mono text-white/80">
                    {completedDownloads.length} 首
                  </span>
                  {activeDownloads.length > 0 && (
                    <span className="px-1.5 py-[1px] rounded-full bg-amber-500/20 text-[9.5px] font-medium text-amber-200">
                      {failedDownloads.length > 0 ? `${failedDownloads.length} 失败` : `${activeDownloads.length} 进行中`}
                    </span>
                  )}
                </div>
                <div className="text-[10.5px] text-white/50 truncate mt-0.5">
                  {/^[a-zA-Z]:[\\/]|^\//.test(downloadDir) ? downloadDir : `Documents/${downloadDir}`} · 点击
                  {downloadsExpanded ? '收起' : '展开管理'}
                </div>
              </div>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              {completedDownloads.length > 0 && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    playDownloadTask(completedDownloads[0]);
                  }}
                  className="px-2.5 py-1 rounded-full liquid-glass-pill text-[10.5px] font-semibold text-white tap-spring-sm"
                >
                  播放
                </button>
              )}
              <svg
                className={`w-4 h-4 text-white/55 transition-transform duration-200 ${downloadsExpanded ? 'rotate-180' : ''}`}
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.2"
              >
                <path strokeLinecap="round" strokeLinejoin="round" d="M6 9l6 6 6-6" />
              </svg>
            </div>
          </div>

          {downloadsExpanded && (
            <div className="px-3.5 pb-3.5 pt-2 border-t border-white/10 space-y-2.5">
              {/* Compact Action Toolbar */}
              <div className="flex items-center justify-between gap-2">
                <span className="text-[10.5px] text-white/50 font-mono truncate">
                  {completedDownloads.length} 首离线音频
                </span>
                <div className="flex items-center gap-1.5 shrink-0">
                  {failedDownloads.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        void Promise.all(failedDownloads.map((f) => deleteDownloadTask(f))).then(() => {
                          showToast(`已清理 ${failedDownloads.length} 条失败下载记录`);
                        });
                      }}
                      className="px-2.5 py-1 rounded-full bg-rose-500/20 border border-rose-300/30 text-[10.5px] text-rose-200 tap-spring-sm"
                    >
                      清理失败
                    </button>
                  )}
                  {desktop && (
                    <>
                      <button
                        type="button"
                        onClick={async () => {
                          const chosen = await desktop.chooseDir();
                          if (chosen) {
                            setDownloadDir(chosen);
                            showToast(`下载目录已切换至 ${chosen}`);
                          }
                        }}
                        className="px-2.5 py-1 rounded-full bg-white/10 border border-white/15 text-[10.5px] text-emerald-200 tap-spring-sm"
                      >
                        更改目录
                      </button>
                      <button
                        type="button"
                        onClick={() => void desktop.openDir(downloadDir)}
                        className="px-2.5 py-1 rounded-full bg-white/10 border border-white/15 text-[10.5px] text-white/85 tap-spring-sm"
                      >
                        打开文件夹
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    disabled={scanningDir}
                    onClick={() => void handleScanDownloadDir()}
                    className="px-2.5 py-1 rounded-full bg-white/10 border border-white/15 text-[10.5px] text-white/85 tap-spring-sm"
                  >
                    {scanningDir ? '扫描中...' : '扫描目录'}
                  </button>
                  <button
                    type="button"
                    onClick={() => openSheet('downloads')}
                    className="px-2.5 py-1 rounded-full bg-white/10 border border-white/15 text-[10.5px] text-sky-200 tap-spring-sm"
                  >
                    下载管理 · {downloadQuality}
                  </button>
                </div>
              </div>

              {/* Active / Failed Downloads */}
              {activeDownloads.length > 0 && (
                <div className="space-y-1.5">
                  {activeDownloads.map((d) => (
                    <div key={d.id} className="p-2.5 rounded-[16px] bg-white/6 border border-white/10 space-y-1">
                      <div className="flex items-center justify-between text-xs gap-2">
                        <span className="font-medium text-white truncate flex-1 min-w-0">{d.title}</span>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <span className={`font-mono text-[10.5px] ${d.status === 'error' ? 'text-rose-300' : 'text-sky-300'}`}>
                            {d.status === 'error' ? '失败' : `${d.progress}%`}
                          </span>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              void deleteDownloadTask(d).then(() => {
                                showToast(`已删除记录：${d.title}`);
                              });
                            }}
                            className="px-2 py-0.5 rounded-full bg-rose-500/20 border border-rose-300/30 text-[10px] text-rose-200 tap-spring-sm"
                          >
                            删除
                          </button>
                        </div>
                      </div>
                      {d.status === 'downloading' && (
                        <>
                          {d.sizeText && (
                            <div className="text-[10px] text-sky-200/80 truncate">{d.sizeText}</div>
                          )}
                          <div className="h-1 rounded-full bg-white/10 overflow-hidden">
                            <div
                              className="h-full bg-gradient-to-r from-sky-400 via-cyan-300 to-emerald-300 transition-[width] duration-300 ease-out"
                              style={{ width: `${d.progress}%` }}
                            />
                          </div>
                        </>
                      )}
                      {d.status === 'error' && d.error && (
                        <div className="text-[10px] text-rose-200/80 truncate">{d.error}</div>
                      )}
                    </div>
                  ))}
                </div>
              )}

              {/* Completed Offline Songs */}
              {completedDownloads.length === 0 && dirFiles.length === 0 ? (
                <div
                  onClick={() => openSheet('downloads')}
                  className="p-3.5 rounded-[18px] bg-white/5 border border-white/10 text-center space-y-1 tap-spring"
                >
                  <div className="text-[12px] font-medium text-white/75">暂无已下载歌曲</div>
                  <div className="text-[10px] text-white/45">
                    在任意歌曲菜单点击「离线下载」即可保存到 Documents/{downloadDir}
                  </div>
                </div>
              ) : (
                <div className="space-y-1.5 max-h-[340px] overflow-y-auto no-scrollbar">
                  {completedDownloads.map((d, i) => {
                    const found = findTrackById(d.trackId);
                    return (
                      <div
                        key={d.id}
                        onClick={() => playDownloadTask(d)}
                        className="p-2 rounded-[16px] bg-white/6 border border-white/10 flex items-center gap-2.5 tap-spring"
                      >
                        <div className="w-10 h-10 rounded-[11px] overflow-hidden border border-white/18 shrink-0">
                          <ArtCover
                            colors={d.colors || found?.colors || pickColorPalette(d.title + d.artist)}
                            coverUrl={d.coverUrl || found?.coverUrl}
                            seed={i + 11}
                          />
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="text-[12.5px] font-semibold text-white truncate">{d.title}</div>
                          <div className="flex items-center gap-1.5 mt-0.5">
                            <span className="px-1.5 py-[1px] rounded text-[8.5px] font-bold badge-hires shrink-0">
                              离线
                            </span>
                            <span className="text-[10px] text-white/60 truncate">{d.artist}</span>
                          </div>
                        </div>
                        <span className="text-[10px] font-mono text-emerald-300 shrink-0">{d.sizeText}</span>
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            void deleteDownloadTask(d).then(() => {
                              showToast(`已删除离线缓存：${d.title}`);
                            });
                          }}
                          className="px-2 py-1 rounded-full bg-rose-500/20 border border-rose-300/30 text-[10px] text-rose-200 tap-spring-sm shrink-0"
                        >
                          删除
                        </button>
                      </div>
                    );
                  })}

                  {dirFiles.length > 0 && (
                    <div className="p-2.5 rounded-[16px] bg-white/5 border border-white/10 space-y-1.5">
                      <div className="text-[10.5px] font-semibold text-sky-200">目录扫描结果 ({dirFiles.length})</div>
                      {dirFiles.map((f, idx) => (
                        <div
                          key={`${f.name}_${idx}`}
                          onClick={() => {
                            if (!f.uri) return;
                            const cleanTitle = f.name.replace(/\.(mp3|flac|m4a|wav|ogg)$/i, '');
                            const localTrack: UnifiedTrack = {
                              id: `dir_${f.name}`,
                              title: cleanTitle,
                              artist: '本地下载',
                              album: `Documents/${downloadDir}`,
                              platform: '本地',
                              quality: f.name.endsWith('.flac') ? 'FLAC' : '320k',
                              duration: 210,
                              localUri: f.uri,
                              colors: pickColorPalette(cleanTitle),
                            };
                            void audioEngine.playTrack(localTrack, [localTrack], true);
                          }}
                          className="px-2.5 py-1.5 rounded-xl bg-white/6 flex items-center justify-between gap-2 text-[11px] tap-spring-sm"
                        >
                          <span className="truncate text-white/90">{f.name}</span>
                          <span className="font-mono text-[10px] text-emerald-300 shrink-0">{f.sizeText}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>

        {/* 2. Collapsible Playlist Import & Backup Drawer */}
        <div className="rounded-[24px] liquid-glass overflow-hidden">
          <div
            onClick={() => setImportToolsExpanded((v) => !v)}
            className="p-3.5 flex items-center justify-between gap-3 cursor-pointer tap-spring-sm"
          >
            <div className="flex items-center gap-3 min-w-0 flex-1">
              <div className="w-10 h-10 rounded-[14px] bg-gradient-to-br from-sky-500/35 to-indigo-500/25 border border-sky-300/30 flex items-center justify-center shrink-0">
                <svg className="w-5 h-5 text-sky-300" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M13.828 10.172a4 4 0 00-5.656 0l-4 4a4 4 0 105.656 5.656l1.102-1.101m-.758-4.899a4 4 0 005.656 0l4-4a4 4 0 00-5.656-5.656l-1.1 1.1" />
                </svg>
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5">
                  <span className="text-[14px] font-semibold text-white">歌单导入与备份</span>
                  <span className="px-1.5 py-[1px] rounded-full bg-sky-500/20 border border-sky-400/30 text-[9px] font-semibold text-sky-200">
                    全平台
                  </span>
                </div>
                <div className="text-[10.5px] text-white/50 truncate mt-0.5">
                  链接导入（含波点 / 酷狗）/ JSON / M3U8
                </div>
              </div>
            </div>
            <svg
              className={`w-4 h-4 text-white/55 transition-transform duration-200 shrink-0 ${importToolsExpanded ? 'rotate-180' : ''}`}
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
            >
              <path strokeLinecap="round" strokeLinejoin="round" d="M6 9l6 6 6-6" />
            </svg>
          </div>

          {importToolsExpanded && (
            <div className="px-3.5 pb-3.5 pt-2.5 border-t border-white/10 space-y-2.5">
              {/* Primary: Paste Share Link */}
              <div className="space-y-2">
                <div className="text-[11px] font-semibold text-sky-200">
                  🔗 粘贴歌单分享链接（网易 / QQ / 酷狗 / 酷我 / 波点 / 咪咕）
                </div>
                <textarea
                  rows={2}
                  value={linkImportText}
                  onChange={(e) => setLinkImportText(e.target.value)}
                  placeholder="粘贴任意平台歌单分享文案或链接..."
                  style={{ color: '#ffffff' }}
                  className="w-full p-2.5 rounded-xl bg-slate-900/90 border border-white/20 text-[12px] text-white placeholder-white/45 outline-none focus:border-sky-400"
                />
                <div className="flex justify-end">
                  <button
                    type="button"
                    disabled={linkImporting}
                    onClick={() => void handleLinkImport()}
                    className="px-4 py-1.5 rounded-full liquid-glass-pill text-[11px] font-semibold text-sky-200 tap-spring-sm disabled:opacity-50"
                  >
                    {linkImporting ? '解析中...' : '解析并导入歌单'}
                  </button>
                </div>
              </div>

              {/* Compact 4-in-1 File / JSON / M3U8 Row */}
              <div className="pt-2 border-t border-white/10 grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() => jsonInputRef.current?.click()}
                  className="px-3 py-2 rounded-xl bg-white/6 border border-white/12 text-[11px] font-medium text-sky-200 tap-spring-sm text-center"
                >
                  导入 JSON 文件
                </button>
                <button
                  type="button"
                  onClick={() => setShowPasteImport((v) => !v)}
                  className="px-3 py-2 rounded-xl bg-white/6 border border-white/12 text-[11px] font-medium text-emerald-200 tap-spring-sm text-center"
                >
                  {showPasteImport ? '收起粘贴框' : '粘贴 JSON 导入'}
                </button>
                <button
                  type="button"
                  onClick={() => triggerTextExport(exportPlaylistsJson(), 'TaoanMusic_playlists.json', 'application/json')}
                  className="px-3 py-2 rounded-xl bg-white/6 border border-white/12 text-[11px] font-medium text-white/85 tap-spring-sm text-center"
                >
                  导出 JSON 备份
                </button>
                <button
                  type="button"
                  onClick={() => triggerTextExport(exportPlaylistsM3u8(), 'TaoanMusic_playlists.m3u8', 'audio/x-mpegurl')}
                  className="px-3 py-2 rounded-xl bg-white/6 border border-white/12 text-[11px] font-medium text-white/85 tap-spring-sm text-center"
                >
                  导出 M3U8 列表
                </button>
              </div>

              {showPasteImport && (
                <div className="space-y-2 pt-1">
                  <textarea
                    rows={3}
                    value={importText}
                    onChange={(e) => setImportText(e.target.value)}
                    placeholder="在此粘贴导出的歌单 JSON..."
                    style={{ color: '#ffffff' }}
                    className="w-full p-2.5 rounded-xl bg-slate-900/90 border border-white/20 text-[11.5px] text-white placeholder-white/45 font-mono outline-none focus:border-sky-400"
                  />
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setShowPasteImport(false)}
                      className="px-3 py-1 rounded-full bg-white/10 text-[11px] text-white/75"
                    >
                      取消
                    </button>
                    <button
                      type="button"
                      onClick={handlePasteImport}
                      className="px-3.5 py-1 rounded-full liquid-glass-pill text-[11px] font-semibold text-emerald-200 tap-spring-sm"
                    >
                      确认导入
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* 3. Compact Local Lossless & Navidrome Pair */}
        <div className="grid grid-cols-2 gap-2">
          <button
            onClick={() => openSheet('localLib')}
            className="p-3 rounded-[20px] liquid-glass-row text-left flex items-center justify-between gap-2 tap-spring"
          >
            <div className="min-w-0">
              <div className="text-[12.5px] font-semibold text-white truncate">本地无损库</div>
              <div className="text-[10px] text-white/55 mt-0.5">已索引 {localTracks.length} 首</div>
            </div>
            <span className="text-white/35 text-xs shrink-0">›</span>
          </button>
          <button
            onClick={() => openSheet('navidrome')}
            className="p-3 rounded-[20px] liquid-glass-row text-left flex items-center justify-between gap-2 tap-spring"
          >
            <div className="min-w-0">
              <div className="text-[12.5px] font-semibold text-white truncate">Navidrome</div>
              <div className="text-[10px] text-white/55 mt-0.5 truncate">
                {navidrome.connected ? `已同步 ${navidromeTracks.length} 首` : '私有云配置'}
              </div>
            </div>
            <span className="text-white/35 text-xs shrink-0">›</span>
          </button>
        </div>
      </div>

      {/* Custom / Imported Playlists — Cleanly Front & Center */}
      <div className="space-y-2.5 pt-1">
        <div className="flex items-center justify-between px-1">
          <h3 className="text-[15px] font-semibold text-white/95">
            自建 / 导入歌单 {playlists.length > 0 ? `(${playlists.length})` : ''}
          </h3>
          <button
            type="button"
            onClick={() => openSheet('newPlaylist')}
            className="text-[11px] text-sky-300 font-medium tap-spring-sm"
          >
            + 新建
          </button>
        </div>

        {playlists.length === 0 ? (
          <div
            onClick={() => setImportToolsExpanded(true)}
            className="p-5 rounded-[22px] liquid-glass-row text-center space-y-1 tap-spring"
          >
            <div className="text-[12.5px] font-medium text-white/75">还没有自建或导入歌单</div>
            <div className="text-[10.5px] text-white/45">
              点击右上角「+ 新建歌单」或展开上方「歌单导入与备份」导入各大平台歌单
            </div>
          </div>
        ) : (
          <div className="space-y-2">
            {playlists.map((pl, idx) => (
              <div
                key={pl.id}
                onClick={() => openDetailOverlay('playlist', pl.id, pl.title)}
                className="p-2.5 rounded-[20px] liquid-glass-row flex items-center gap-3 tap-spring"
              >
                <div className="w-11 h-11 rounded-[13px] overflow-hidden border border-white/20 shrink-0">
                  <ArtCover colors={pl.colors} coverUrl={pl.coverUrl} seed={idx + 20} />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="text-[13px] font-semibold text-white truncate">{pl.title}</div>
                  <div className="text-[10.5px] text-white/55 mt-0.5">
                    {pl.trackIds.length} 首曲目 · {pl.tags.join(' / ')}
                  </div>
                </div>
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    if (confirmDelPlId === pl.id) {
                      deletePlaylist(pl.id);
                      setConfirmDelPlId(null);
                      showToast(`已删除歌单「${pl.title}」`);
                    } else {
                      setConfirmDelPlId(pl.id);
                      showToast('再点一次确认删除该歌单');
                      setTimeout(() => {
                        setConfirmDelPlId((cur) => (cur === pl.id ? null : cur));
                      }, 3500);
                    }
                  }}
                  className={`px-2.5 py-1 rounded-full text-[10.5px] font-medium shrink-0 tap-spring-sm border ${
                    confirmDelPlId === pl.id
                      ? 'bg-rose-500/35 border-rose-400/60 text-rose-100'
                      : 'bg-rose-500/15 border-rose-300/30 text-rose-300'
                  }`}
                >
                  {confirmDelPlId === pl.id ? '确认删除' : '删除'}
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  );
};
