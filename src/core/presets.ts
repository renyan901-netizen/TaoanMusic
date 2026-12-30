import type {
  UnifiedTrack,
  MixedPlaylist,
  FavoriteArtist,
  CollectedAlbum,
  TrackComment,
} from '../types/music';
import type { PlatformAccount, LxSourceScript } from '../types/source';
import { TV_SPECIAL_BUILTIN_SOURCES } from './_tvSpecialSources';

export const APP_NAME = (import.meta.env.VITE_APP_NAME as string) || 'Taoan';
export const APP_VERSION = (import.meta.env.VITE_APP_VERSION as string) || 't_V0.0.163';

export const WALLPAPER_PRESETS = [
  { id: 'aurora', name: '柔光漫染', css: 'radial-gradient(circle at 24% 20%, #2b2d38, #111216 74%)' },
  {
    id: 'starlight',
    name: '星轨夜空',
    css: 'radial-gradient(ellipse at 77% 32%, rgba(86, 46, 53, 0.42) 0%, transparent 48%), radial-gradient(ellipse at 18% 36%, rgba(28, 64, 106, 0.56) 0%, transparent 60%), linear-gradient(145deg, #131f32 0%, #080c16 100%)',
  },
  { id: 'glacier', name: '峡湾雾灰', css: 'linear-gradient(155deg, #0f161b 0%, #1c313a 42%, #2b4a54 76%, #4a6b73 100%)' },
  { id: 'kyoto', name: '京都暮雨', css: 'linear-gradient(160deg, #1b151e 0%, #3d2433 44%, #6e3a42 78%, #915b49 100%)' },
  {
    id: 'cyberrain',
    name: '午夜墨蓝',
    css: 'radial-gradient(circle at 80% 18%, rgba(88, 108, 152, 0.36) 0%, transparent 48%), radial-gradient(circle at 18% 82%, rgba(62, 104, 114, 0.32) 0%, transparent 52%), linear-gradient(145deg, #0d1017 0%, #171d2a 100%)',
  },
  { id: 'emerald_mist', name: '北欧松雾', css: 'linear-gradient(150deg, #0d1a19 0%, #193634 45%, #274f4c 78%, #477570 100%)' },
] as const;

export const AI_THEMES = [
  { id: 'starlight_blue', name: '星夜蓝', desc: '星轨推荐 · 深邃星夜蓝配暖珊瑚星光', colors: ['#182842', '#3d2633', '#0c1220'] as [string, string, string] },
  { id: 'studio_dark', name: '松烟深灰', desc: '温润炭灰录音室质感，克制耐看', colors: ['#282b36', '#332b29', '#1d2730'] as [string, string, string] },
  { id: 'pure_white', name: '暖白纸感', desc: '画廊米白纸色 · 柔和护眼不刺眼', colors: ['#f8f5ef', '#eee8dd', '#e3dbce'] as [string, string, string] },
  { id: 'pure_black', name: '黑胶暗夜', desc: '哑光炭黑层次 · 深邃省电不死黑', colors: ['#181a21', '#0c0d10', '#060607'] as [string, string, string] },
  { id: 'auto', name: '随封面漫染', desc: '柔和提取当前专辑封面色调', colors: null as [string, string, string] | null },
];

export const DEFAULT_TRACKS: UnifiedTrack[] = [
  {
    id: 'demo_0',
    title: '霓虹液态梦境',
    artist: 'Aether 浅屿',
    artistId: 'a0',
    album: 'LIQUID HORIZON · EP',
    platform: 'WY',
    quality: 'Hi-Res',
    duration: 242,
    liked: true,
    colors: ['#6366f1', '#ec4899', '#06b6d4'],
    chords: [261.63, 329.63, 392.0, 493.88],
    lyrics: [
      { t: 0, text: '夜色落在玻璃表面，晕开微蓝的波纹' },
      { t: 22, text: '折射的光影在液态玻璃中流淌' },
      { t: 48, text: '听见星云穿过耳畔的频率' },
      { t: 74, text: '所有的喧嚣在这一秒失重沉入海底' },
      { t: 102, text: '指尖轻触透明的边界，泛起一圈涟漪' },
      { t: 135, text: '城市霓虹化作流动的极光' },
      { t: 168, text: '在无损声场里，时间缓慢地呼吸' },
      { t: 205, text: '直到清晨第一缕微光映亮窗棂' },
    ],
  },
  {
    id: 'demo_1',
    title: '玻璃海上的微风',
    artist: 'Miro & 汐月',
    artistId: 'a1',
    album: 'TRANSPARENT TIDES',
    platform: 'TX',
    quality: 'FLAC',
    duration: 218,
    liked: true,
    colors: ['#0ea5e9', '#2dd4bf', '#3b82f6'],
    chords: [293.66, 369.99, 440.0, 554.37],
    lyrics: [
      { t: 0, text: '潮汐退去后，留下一片透明的镜面' },
      { t: 26, text: '微风吹过云层，折射出翡翠般的光' },
      { t: 54, text: '我们沿着海岸线收集遗落的旋律' },
      { t: 88, text: '每一步都像踩在柔软的云端' },
      { t: 124, text: '远方的灯塔眨着温暖的微光' },
      { t: 162, text: '把此刻的心动封存进海风里' },
    ],
  },
  {
    id: 'demo_2',
    title: '星云折射频率',
    artist: 'Kaito 星野',
    artistId: 'a2',
    album: 'SYNTHESIS 2026',
    platform: 'Navidrome',
    quality: 'Hi-Res',
    duration: 264,
    liked: false,
    colors: ['#a855f7', '#f43f5e', '#f59e0b'],
    chords: [220.0, 261.63, 329.63, 392.0],
    lyrics: [
      { t: 0, text: '脉冲信号穿越十万光年的寂静' },
      { t: 30, text: '在紫色星云的边缘发生微妙折射' },
      { t: 64, text: '合成器编织出失重的银河' },
      { t: 100, text: '闭上眼，感受低频在胸腔轻轻共振' },
      { t: 145, text: '光点坠落成雨，点亮整个午夜' },
      { t: 195, text: '我们在同一条频率里重逢' },
    ],
  },
  {
    id: 'demo_3',
    title: '凌晨三点合成器',
    artist: 'Lumina 棱镜',
    artistId: 'a4',
    album: 'MIDNIGHT GLASS',
    platform: '本地',
    quality: 'FLAC',
    duration: 196,
    liked: false,
    colors: ['#f97316', '#db2777', '#6366f1'],
    chords: [246.94, 293.66, 369.99, 440.0],
    lyrics: [
      { t: 0, text: '凌晨三点的房间只剩屏幕微弱的光' },
      { t: 28, text: '老式合成器发出温暖的电流声' },
      { t: 58, text: '窗外的雨滴滑过玻璃，像跳动的音符' },
      { t: 96, text: '不必追赶明天的太阳' },
      { t: 138, text: '此刻只需沉醉在这段慵懒的节拍' },
    ],
  },
  {
    id: 'demo_4',
    title: '翡翠极光漫游',
    artist: 'Sora 苍穹',
    artistId: 'a3',
    album: 'NORDIC AMBIENT',
    platform: 'WY',
    quality: 'Hi-Res',
    duration: 230,
    liked: true,
    colors: ['#10b981', '#06b6d4', '#6366f1'],
    chords: [196.0, 246.94, 293.66, 369.99],
    lyrics: [
      { t: 0, text: '北境的天空垂下翡翠色的丝绸' },
      { t: 34, text: '雪原安静地倒映着流转的星河' },
      { t: 72, text: '每一道光弧都在轻轻低语' },
      { t: 118, text: '世界褪去了所有锋利的棱角' },
      { t: 165, text: '只剩下清澈与宁静的回响' },
    ],
  },
  {
    id: 'demo_5',
    title: '晴空失重回响',
    artist: 'Yuki 琉璃',
    artistId: 'a4',
    album: 'PRISM STAGE',
    platform: 'TX',
    quality: 'Hi-Res',
    duration: 210,
    liked: true,
    colors: ['#38bdf8', '#818cf8', '#f472b6'],
    chords: [261.63, 329.63, 440.0, 523.25],
    lyrics: [
      { t: 0, text: '透明的风掠过云端的阶梯' },
      { t: 30, text: '音符像水晶一样在空中悬浮' },
      { t: 65, text: '抬起头，整片天空都是流动的画布' },
      { t: 110, text: '将此刻的心跳写成永不褪色的诗' },
    ],
  },
];

export const DEFAULT_PLATFORM_ACCOUNTS: PlatformAccount[] = [
  {
    id: 'wy',
    code: 'WY',
    name: '网易云音乐',
    color: 'from-rose-500/80 to-red-600/80',
    ring: 'border-rose-400/40',
    loggedIn: false,
    nickname: '',
    vip: '未登录',
    desc: '日推 · 心动 · 歌单打点',
  },
  {
    id: 'tx',
    code: 'TX',
    name: 'QQ 音乐',
    color: 'from-emerald-500/80 to-green-600/80',
    ring: 'border-emerald-400/40',
    loggedIn: false,
    nickname: '',
    vip: '未登录',
    desc: '绿钻直出 · 同步歌单',
  },
  {
    id: 'kg',
    code: 'KG',
    name: '酷狗音乐',
    color: 'from-sky-500/80 to-blue-600/80',
    ring: 'border-sky-400/40',
    loggedIn: false,
    nickname: '',
    vip: '未登录',
    desc: '蝰蛇音质 · 概念版权益',
  },
  {
    id: 'bd',
    code: 'BD',
    name: '波点音乐',
    color: 'from-violet-500/80 to-fuchsia-600/80',
    ring: 'border-violet-400/40',
    loggedIn: false,
    nickname: '',
    vip: '未登录',
    desc: '波点桌面协议 · 扫码同步歌单',
  },
];

export const DEFAULT_LX_SOURCES: LxSourceScript[] =
  import.meta.env.VITE_TV_SPECIAL_BUILTIN === '1' ? TV_SPECIAL_BUILTIN_SOURCES : [];

export const DEFAULT_MIXED_PLAYLISTS: MixedPlaylist[] = [
  {
    id: 'pl_1',
    title: '深夜写代码 · 跨源混排',
    tags: ['WY', 'TX', '本地'],
    colors: ['#6366f1', '#06b6d4'],
    trackIds: ['demo_0', 'demo_1', 'demo_3'],
    createdAt: Date.now() - 86400000 * 3,
    updatedAt: Date.now(),
  },
  {
    id: 'pl_2',
    title: 'Hi-Res 逐字舞台精选',
    tags: ['WY', 'Navidrome'],
    colors: ['#ec4899', '#f59e0b'],
    trackIds: ['demo_0', 'demo_2', 'demo_4', 'demo_5'],
    createdAt: Date.now() - 86400000 * 2,
    updatedAt: Date.now(),
  },
  {
    id: 'pl_3',
    title: '日推归档 · 精选',
    tags: ['WY', 'LX音源'],
    colors: ['#10b981', '#3b82f6'],
    trackIds: ['demo_4', 'demo_5', 'demo_1'],
    createdAt: Date.now() - 86400000,
    updatedAt: Date.now(),
  },
  {
    id: 'pl_4',
    title: '我的 Navidrome 无损库',
    tags: ['Navidrome'],
    colors: ['#a855f7', '#ec4899'],
    trackIds: ['demo_2'],
    createdAt: Date.now(),
    updatedAt: Date.now(),
  },
];

export const DEFAULT_ARTISTS: FavoriteArtist[] = [
  { id: 'a0', name: 'Aether 浅屿', genre: '液态电子 · 氛围', fans: '12.4万', followed: true, colors: ['#6366f1', '#ec4899'], trackIds: ['demo_0', 'demo_5'] },
  { id: 'a1', name: 'Miro & 汐月', genre: '海风独立流行', fans: '8.9万', followed: true, colors: ['#0ea5e9', '#2dd4bf'], trackIds: ['demo_1'] },
  { id: 'a2', name: 'Kaito 星野', genre: '合成器波 · 空间音', fans: '24.1万', followed: true, colors: ['#a855f7', '#f43f5e'], trackIds: ['demo_2'] },
  { id: 'a3', name: 'Sora 苍穹', genre: '北欧氛围无损', fans: '6.2万', followed: true, colors: ['#10b981', '#06b6d4'], trackIds: ['demo_4'] },
  { id: 'a4', name: 'Yuki 琉璃', genre: '日系清透人声', fans: '15.8万', followed: true, colors: ['#38bdf8', '#f472b6'], trackIds: ['demo_5', 'demo_3'] },
];

export const DEFAULT_ALBUMS: CollectedAlbum[] = [
  { id: 'al_0', title: 'LIQUID HORIZON · EP', artist: 'Aether 浅屿', year: '2026', colors: ['#6366f1', '#ec4899'], trackIds: ['demo_0'] },
  { id: 'al_1', title: 'TRANSPARENT TIDES', artist: 'Miro & 汐月', year: '2025', colors: ['#0ea5e9', '#2dd4bf'], trackIds: ['demo_1'] },
  { id: 'al_2', title: 'SYNTHESIS 2026', artist: 'Kaito 星野', year: '2026', colors: ['#a855f7', '#f59e0b'], trackIds: ['demo_2'] },
  { id: 'al_3', title: 'NORDIC AMBIENT', artist: 'Sora 苍穹', year: '2025', colors: ['#10b981', '#6366f1'], trackIds: ['demo_4'] },
];

export const DEFAULT_COMMENTS: TrackComment[] = [
  { id: 'c1', user: '折光少女', time: '2分钟前', text: 'Folia 的流光歌词配上 LX 无损音源，这才是梦想中的播放器！', likes: 186 },
  { id: 'c2', user: 'Kuro_Audio', time: '15分钟前', text: '蜂巢视图太惊艳了，而且无版权歌曲自动换源丝滑到没感觉。', likes: 92 },
  { id: 'c3', user: '午夜听雨', time: '1小时前', text: 'Navidrome 和本地 FLAC 终于能和在线歌单混排在一起了。', likes: 64 },
];

export function formatTime(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '00:00';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function formatRelativeTime(ts: number): string {
  const diff = Date.now() - ts;
  if (diff < 60_000) return '刚刚';
  if (diff < 3600_000) return `${Math.floor(diff / 60_000)}分钟前`;
  if (diff < 86400_000) return `${Math.floor(diff / 3600_000)}小时前`;
  const d = new Date(ts);
  return `${d.getMonth() + 1}月${d.getDate()}日`;
}

export function pickColorPalette(seedStr: string): [string, string, string] {
  const palettes: [string, string, string][] = [
    ['#6366f1', '#ec4899', '#06b6d4'],
    ['#0ea5e9', '#2dd4bf', '#3b82f6'],
    ['#a855f7', '#f43f5e', '#f59e0b'],
    ['#f97316', '#db2777', '#6366f1'],
    ['#10b981', '#06b6d4', '#6366f1'],
    ['#38bdf8', '#818cf8', '#f472b6'],
  ];
  let hash = 0;
  for (let i = 0; i < seedStr.length; i++) {
    hash = (hash * 31 + seedStr.charCodeAt(i)) | 0;
  }
  return palettes[Math.abs(hash) % palettes.length];
}
