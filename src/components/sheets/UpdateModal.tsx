import React from 'react';
import {
  copyTextToClipboard,
  openExternalDownloadUrl,
  useUpdateStore,
} from '../../core/appUpdater';
import { APP_NAME } from '../../core/presets';
import { usePlayerStore } from '../../store/usePlayerStore';

export const UpdateModal: React.FC = () => {
  const open = useUpdateStore((s) => s.open);
  const info = useUpdateStore((s) => s.info);
  const closeModal = useUpdateStore((s) => s.closeModal);
  const ignoreCurrentUpdate = useUpdateStore((s) => s.ignoreCurrentUpdate);
  const showToast = usePlayerStore((s) => s.showToast);

  if (!open || !info) return null;

  const isIos = info.platform === 'ios';
  const isWindows = info.platform === 'windows';
  const channelLabel = info.channel === 'official' ? '正式版' : '测试版';
  const platformLabel = isWindows ? 'Windows 电脑版' : isIos ? 'iOS IPA' : 'Android APK';

  const handleDownload = () => {
    openExternalDownloadUrl(info.url);
    showToast(
      isWindows
        ? '已唤起浏览器下载 Windows 安装包，下载完成后运行即可升级'
        : isIos
        ? '已唤起浏览器下载 IPA，下载后可用巨魔 / SideStore 安装'
        : '已唤起浏览器下载 APK，下载完成后点击即可覆盖安装'
    );
  };

  const handleCopy = async () => {
    const ok = await copyTextToClipboard(info.url);
    showToast(ok ? '已复制下载链接，可粘贴到浏览器下载安装' : '复制失败，请长按或直接点击下载');
  };

  return (
    <div
      onClick={() => {
        if (!info.force) closeModal();
      }}
      className="fixed inset-0 z-[96] bg-black/45 backdrop-blur-sm flex items-center justify-center px-5"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-[360px] rounded-[30px] liquid-glass-dark border border-white/25 p-5 shadow-2xl space-y-4"
      >
        {/* Header */}
        <div className="flex items-start gap-3">
          <div className="w-12 h-12 rounded-[16px] overflow-hidden border border-white/25 shadow-md shrink-0 bg-white/10">
            <img src="./app-icon.png" alt={APP_NAME} className="w-full h-full object-cover" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="text-[16px] font-bold text-white leading-tight">发现新版本</span>
              <span className="px-2 py-0.5 rounded-full bg-sky-500/20 border border-sky-400/40 text-[9.5px] font-semibold text-sky-400">
                {channelLabel}
              </span>
              <span className="px-2 py-0.5 rounded-full bg-white/12 border border-white/20 text-[9.5px] font-medium text-white/75">
                {platformLabel}
              </span>
            </div>
            <div className="text-[11.5px] text-white/65 mt-1 font-mono">
              {info.currentVersion} → <span className="text-emerald-400 font-bold">{info.version}</span>
              {info.size ? <span className="text-white/50"> · {info.size}</span> : null}
            </div>
          </div>
        </div>

        {/* Release Notes */}
        <div className="p-3.5 rounded-[20px] bg-white/8 border border-white/15 max-h-[180px] overflow-y-auto no-scrollbar">
          <div className="text-[11px] font-semibold text-white/70 mb-1.5">更新内容</div>
          <div className="text-[12px] text-white/88 leading-relaxed whitespace-pre-line">
            {info.notes?.trim() || '优化播放稳定性、修复已知问题并提升整体交互流畅度。'}
          </div>
        </div>

        {/* Actions */}
        <div className="space-y-2">
          <button
            type="button"
            onClick={handleDownload}
            className="stage-dark-scope w-full py-3 rounded-2xl bg-gradient-to-r from-sky-500 to-indigo-500 text-[13px] font-bold text-white shadow-lg tap-spring"
          >
            前往浏览器下载安装
          </button>

          <button
            type="button"
            onClick={() => void handleCopy()}
            className="w-full py-2.5 rounded-2xl liquid-glass border border-white/20 text-[12px] font-semibold text-white/90 tap-spring-sm"
          >
            复制下载链接到剪贴板
          </button>

          {!info.force && (
            <div className="flex items-center justify-between pt-1 px-1">
              <button
                type="button"
                onClick={ignoreCurrentUpdate}
                className="text-[11px] text-white/50 hover:text-white/80 tap-spring-sm"
              >
                忽略此版本
              </button>
              <button
                type="button"
                onClick={closeModal}
                className="text-[11px] text-white/65 hover:text-white tap-spring-sm"
              >
                稍后再说
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
