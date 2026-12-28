import React from 'react';
import type { MusicPlatform } from '../../types/music';

export function getPlatformShortName(platform?: string): string {
  switch (String(platform || '').toUpperCase()) {
    case 'WY':
      return '网易';
    case 'TX':
      return 'QQ';
    case 'KG':
      return '酷狗';
    case 'KW':
      return '酷我';
    case 'MG':
      return '咪咕';
    case 'BL':
      return 'B站';
    case 'BD':
      return '波点';
    default:
      return platform || '未知';
  }
}

export const PlatformBadge: React.FC<{ platform: MusicPlatform | 'BD'; trackId?: string }> = ({
  platform,
  trackId,
}) => {
  const isBodian = platform === 'BD' || Boolean(trackId && trackId.startsWith('bd_'));
  if (platform === 'Navidrome') {
    return <span className="px-1.5 py-[1px] rounded text-[8.5px] font-bold badge-navi shrink-0">Navidrome</span>;
  }
  if (platform === '本地') {
    return <span className="px-1.5 py-[1px] rounded text-[8.5px] font-bold badge-lx shrink-0">本地FLAC</span>;
  }
  if (isBodian) {
    return (
      <span className="px-1.5 py-[1px] rounded text-[8.5px] font-semibold bg-cyan-500/20 border border-cyan-400/40 text-cyan-300 shrink-0">
        波点
      </span>
    );
  }
  if (platform === 'WY') {
    return (
      <span className="px-1.5 py-[1px] rounded text-[8.5px] font-semibold bg-rose-500/20 border border-rose-400/40 text-rose-300 shrink-0">
        网易
      </span>
    );
  }
  if (platform === 'TX') {
    return (
      <span className="px-1.5 py-[1px] rounded text-[8.5px] font-semibold bg-emerald-500/20 border border-emerald-400/40 text-emerald-300 shrink-0">
        QQ
      </span>
    );
  }
  if (platform === 'KG') {
    return (
      <span className="px-1.5 py-[1px] rounded text-[8.5px] font-semibold bg-sky-500/20 border border-sky-400/40 text-sky-300 shrink-0">
        酷狗
      </span>
    );
  }
  if (platform === 'BL') {
    return (
      <span className="px-1.5 py-[1px] rounded text-[8.5px] font-bold bg-pink-500/25 border border-pink-400/45 text-pink-300 shrink-0">
        B站
      </span>
    );
  }
  if (platform === 'KW') {
    return (
      <span className="px-1.5 py-[1px] rounded text-[8.5px] font-semibold bg-amber-500/20 border border-amber-400/40 text-amber-300 shrink-0">
        酷我
      </span>
    );
  }
  if (platform === 'MG') {
    return (
      <span className="px-1.5 py-[1px] rounded text-[8.5px] font-semibold bg-fuchsia-500/20 border border-fuchsia-400/40 text-fuchsia-300 shrink-0">
        咪咕
      </span>
    );
  }
  return (
    <span className="px-1.5 py-[1px] rounded text-[8.5px] font-semibold badge-src shrink-0">
      {getPlatformShortName(platform)}
    </span>
  );
};
