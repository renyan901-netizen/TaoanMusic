import React, { useEffect, useState } from 'react';
import {
  ensureRuntimeAppIdentity,
  getCurrentPlatform,
  getRuntimeAppIdentity,
  subscribeRuntimeAppIdentity,
  useUpdateStore,
} from '../core/appUpdater';
import { usePlayerStore } from '../store/usePlayerStore';

const OPEN_SOURCE_REFS = [
  {
    name: 'LX Music（洛雪音乐）',
    repo: 'lyswhut/lx-music-desktop',
    url: 'https://github.com/lyswhut/lx-music-desktop',
    desc: '参考其自定义音源脚本规范与多平台曲库聚合架构设计。',
    license: 'Apache-2.0',
  },
  {
    name: 'Folia Android',
    repo: 'Timingyyds/folia-android',
    url: 'https://github.com/Timingyyds/folia-android',
    desc: '参考其多平台接口适配思路、播放交互与视觉架构设计。',
    license: 'Open Source',
  },
];

const TECH_STACK = ['React 19', 'TypeScript', 'Vite', 'Capacitor 6', 'Tailwind CSS', 'Zustand', 'lamejs'];

export const AboutAppPage: React.FC = () => {
  const showToast = usePlayerStore((s) => s.showToast);
  const checking = useUpdateStore((s) => s.checking);
  const [identity, setIdentity] = useState(getRuntimeAppIdentity);
  const channel = identity.channel;
  const platform = getCurrentPlatform();

  useEffect(() => {
    const unsub = subscribeRuntimeAppIdentity(setIdentity);
    void ensureRuntimeAppIdentity().then(setIdentity);
    return unsub;
  }, []);

  const copyLink = async (url: string, label: string) => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(url);
      } else {
        const ta = document.createElement('textarea');
        ta.value = url;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
      }
      showToast(`已复制 ${label}`);
    } catch {
      showToast('复制失败，请手动查看地址');
    }
  };

  const openExternal = (url: string) => {
    try {
      window.open(url, '_blank', 'noopener,noreferrer');
    } catch {
      void copyLink(url, '项目');
    }
  };

  return (
    <section className="space-y-3.5">
      {/* App Identity & Version Card */}
      <div className="p-4 rounded-[26px] liquid-glass space-y-3.5">
        <div className="flex items-center gap-3.5">
          <div className="w-14 h-14 rounded-[18px] bg-gradient-to-br from-sky-400/35 via-indigo-500/35 to-fuchsia-500/35 border border-white/25 flex items-center justify-center shadow-lg shrink-0">
            <svg className="w-7 h-7 text-white" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9">
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="M9 18V6.75a1.5 1.5 0 011.14-1.46l8-2A1.5 1.5 0 0120 4.75V15.5"
              />
              <circle cx="6.5" cy="18" r="2.5" />
              <circle cx="17.5" cy="15.5" r="2.5" />
            </svg>
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-[18px] font-bold tracking-tight text-white leading-tight">{identity.name}</h2>
              <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-sky-400/20 border border-sky-300/35 text-sky-200">
                {channel === 'official' ? '正式版' : '测试版'}
              </span>
            </div>
            <div className="text-[11.5px] text-white/60 mt-0.5 font-mono">
              版本 {identity.version} · {platform === 'ios' ? 'iOS' : 'Android'}
            </div>
            <div className="text-[11px] text-white/50 mt-0.5">
              Liquid Glass 液态玻璃多源聚合音乐播放器
            </div>
          </div>
        </div>

        {/* Check Updates Action Row */}
        <div className="pt-3 border-t border-white/10 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="text-[13px] font-semibold text-white">在线版本更新</div>
            <div className="text-[11px] text-white/55 truncate">
              检查当前通道是否有新版本可用
            </div>
          </div>
          <button
            type="button"
            disabled={checking}
            onClick={() => void useUpdateStore.getState().checkForUpdates(true)}
            className="px-4 py-2 rounded-full liquid-glass-pill text-[11.5px] font-semibold text-white shrink-0 tap-spring-sm disabled:opacity-55"
          >
            {checking ? '检查中...' : '检查更新'}
          </button>
        </div>
      </div>

      {/* Open-Source References Card */}
      <div className="p-4 rounded-[26px] liquid-glass space-y-3">
        <div>
          <h3 className="text-[14px] font-semibold text-white">开源致谢与参考项目</h3>
          <p className="text-[11px] text-white/55 mt-0.5 leading-relaxed">
            本软件在音源协议适配与界面交互架构上学习并参考了以下优秀开源项目，特此致谢：
          </p>
        </div>

        <div className="space-y-2.5">
          {OPEN_SOURCE_REFS.map((item) => (
            <div
              key={item.repo}
              className="p-3 rounded-[20px] bg-white/6 border border-white/12 space-y-2"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="text-[13px] font-semibold text-white truncate">{item.name}</div>
                <span className="px-2 py-0.5 rounded-full bg-white/10 text-[9.5px] text-white/70 shrink-0">
                  {item.license}
                </span>
              </div>
              <div className="text-[11px] text-white/60 leading-relaxed">{item.desc}</div>
              <div className="text-[10.5px] font-mono text-sky-300/90 break-all bg-black/20 px-2.5 py-1.5 rounded-xl border border-white/8">
                {item.url}
              </div>
              <div className="flex items-center justify-end gap-2 pt-0.5">
                <button
                  type="button"
                  onClick={() => void copyLink(item.url, `${item.name} 仓库地址`)}
                  className="px-3 py-1 rounded-full bg-white/10 border border-white/15 text-[11px] text-white/85 tap-spring-sm"
                >
                  复制地址
                </button>
                <button
                  type="button"
                  onClick={() => openExternal(item.url)}
                  className="px-3 py-1 rounded-full bg-sky-500/20 border border-sky-300/40 text-[11px] font-semibold text-sky-200 tap-spring-sm"
                >
                  打开项目
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Contact / Community Card */}
      <div className="p-4 rounded-[26px] liquid-glass flex items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="text-[14px] font-semibold text-white">联系与交流</div>
          <div className="text-[11.5px] text-white/60 mt-0.5 font-mono">QQ 群：1128767687</div>
          <div className="text-[10.5px] text-white/45 mt-0.5">问题反馈、功能建议或版权通知可进群联系</div>
        </div>
        <button
          type="button"
          onClick={() => void copyLink('1128767687', 'QQ 群号')}
          className="px-3.5 py-2 rounded-full liquid-glass-pill text-[11.5px] font-semibold text-white shrink-0 tap-spring-sm"
        >
          复制群号
        </button>
      </div>

      {/* Disclaimer & Copyright Notice */}
      <div className="p-4 rounded-[26px] liquid-glass space-y-2.5">
        <div className="flex items-center gap-2">
          <span className="w-2 h-2 rounded-full bg-amber-300 shrink-0" />
          <h3 className="text-[14px] font-semibold text-white">免责声明与版权说明</h3>
        </div>
        <div className="space-y-2 text-[11.5px] text-white/70 leading-relaxed">
          <p>
            1. <span className="text-white/90 font-medium">资源来源说明</span>：本软件仅为个人学习与技术交流打造的本地音频播放工具，
            <span className="text-white/90">本身不存储、不上传、不提供任何音乐、歌词或封面资源</span>。所有在线搜索、播放及离线缓存内容均来源于公开互联网或用户自行导入的第三方音源脚本。
          </p>
          <p>
            2. <span className="text-white/90 font-medium">版权归属与正版支持</span>：软件内展示的音频、歌词、专辑封面与歌单数据版权均归原著作权人及对应音乐平台所有。请尊重知识产权，支持正版音乐服务。
          </p>
          <p>
            3. <span className="text-white/90 font-medium">使用规范</span>：本软件仅供个人非商业性质的日常学习、研究与体验使用，
            <span className="text-white/90">严禁用于任何商业用途、二次打包售卖或大规模传播</span>。离线下载的测试音频请在 24 小时内自行删除。
          </p>
          <p>
            4. <span className="text-white/90 font-medium">风险自担</span>：用户自行导入或使用的第三方脚本内容由脚本提供方与使用者自行负责，如相关内容涉及侵权，请立即停止使用并联系原平台处理。
          </p>
        </div>
      </div>

      {/* Privacy & Local-First Commitment */}
      <div className="p-4 rounded-[26px] liquid-glass space-y-2">
        <h3 className="text-[14px] font-semibold text-white">隐私与数据说明</h3>
        <div className="space-y-1.5 text-[11.5px] text-white/65 leading-relaxed">
          <p>
            • 你的音乐平台登录态（Cookie）、自建歌单、听歌记录及自定义音源脚本均仅保存在本机设备中。
          </p>
          <p>
            • 使用 WebDAV 同步功能时，软件会自动执行脱敏过滤，不会上传任何第三方平台的登录凭证或密码。
          </p>
        </div>
      </div>

      {/* Tech Stack Credits */}
      <div className="p-4 rounded-[26px] liquid-glass space-y-2.5">
        <h3 className="text-[13.5px] font-semibold text-white">核心驱动与开源组件</h3>
        <div className="flex flex-wrap gap-1.5">
          {TECH_STACK.map((lib) => (
            <span
              key={lib}
              className="px-2.5 py-1 rounded-full bg-white/8 border border-white/12 text-[10.5px] text-white/75"
            >
              {lib}
            </span>
          ))}
        </div>
      </div>

      <div className="text-center text-[10.5px] text-white/40 py-1.5">
        {identity.name} · {identity.version} · For Personal Learning &amp; Appreciation Only
      </div>
    </section>
  );
};
