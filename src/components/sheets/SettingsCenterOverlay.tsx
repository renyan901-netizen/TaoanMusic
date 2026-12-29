import React from 'react';
import { useShallow } from 'zustand/react/shallow';
import { usePlayerStore } from '../../store/usePlayerStore';
import { SourcesPage } from '../../pages/SourcesPage';
import { SettingsLabPage } from '../../pages/SettingsLabPage';
import { AboutAppPage } from '../../pages/AboutAppPage';

interface SettingsCenterOverlayProps {
  onTriggerGlobalWpUpload: () => void;
}

export const SettingsCenterOverlay: React.FC<SettingsCenterOverlayProps> = ({
  onTriggerGlobalWpUpload,
}) => {
  const { settingsOverlay, openSettingsOverlay, closeSettingsOverlay } = usePlayerStore(
    useShallow((s) => ({
      settingsOverlay: s.settingsOverlay,
      openSettingsOverlay: s.openSettingsOverlay,
      closeSettingsOverlay: s.closeSettingsOverlay,
    }))
  );

  if (!settingsOverlay) return null;

  return (
    <section
      style={{
        paddingTop: 'calc(16px + var(--safe-top))',
        paddingBottom: 'calc(20px + var(--safe-bottom))',
        willChange: 'auto',
      }}
      className="full-player open liquid-glass-dark flex flex-col px-4"
    >
      {/* Top Header with Segmented Switcher: 音源中心 | 视觉实验 + 关于软件 */}
      <div className="flex items-center justify-between gap-2 mb-3 shrink-0">
        <button
          onClick={closeSettingsOverlay}
          className="w-10 h-10 rounded-full liquid-glass flex items-center justify-center tap-spring-sm shrink-0"
          aria-label="返回"
        >
          <svg className="w-5 h-5 text-white" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
            <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
          </svg>
        </button>

        <div className="p-1 rounded-full liquid-glass flex items-center gap-0.5 text-[11.5px]">
          <button
            onClick={() => openSettingsOverlay('sources')}
            className={`px-3.5 py-1.5 rounded-full transition ${
              settingsOverlay === 'sources'
                ? 'bg-white/22 font-semibold text-white shadow-sm'
                : 'font-medium text-white/65'
            }`}
          >
            音源中心
          </button>
          <button
            onClick={() => openSettingsOverlay('lab')}
            className={`px-3.5 py-1.5 rounded-full transition ${
              settingsOverlay === 'lab'
                ? 'bg-white/22 font-semibold text-white shadow-sm'
                : 'font-medium text-white/65'
            }`}
          >
            外观与壁纸
          </button>
        </div>

        <button
          type="button"
          onClick={() => openSettingsOverlay(settingsOverlay === 'about' ? 'sources' : 'about')}
          className={`px-3 h-9 rounded-full text-[11px] font-semibold tap-spring-sm shrink-0 transition border ${
            settingsOverlay === 'about'
              ? 'bg-white/24 border-white/35 text-white'
              : 'liquid-glass border-transparent text-white/90'
          }`}
        >
          关于软件
        </button>
      </div>

      {/* Scrollable Body */}
      <div className="flex-1 min-h-0 overflow-y-auto no-scrollbar smooth-scroll pb-8">
        {settingsOverlay === 'sources' ? (
          <SourcesPage />
        ) : settingsOverlay === 'about' ? (
          <AboutAppPage />
        ) : (
          <SettingsLabPage onTriggerGlobalWpUpload={onTriggerGlobalWpUpload} />
        )}
      </div>
    </section>
  );
};
