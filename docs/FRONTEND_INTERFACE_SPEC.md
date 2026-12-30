# TaoanMusic 前端架构与接口移植方案（UI 定制交付规范）

> **⚠️ 合作与交付模式硬性要求（请务必优先阅读）**
> 1. **严禁直接修改现有项目源码**：在第一阶段设计确认前，**请勿直接改动主仓库内的 `src/`、`android/`、`ios/`、`package.json` 等任何现有工程文件**，以免影响当前线上版本与多端构建流程。
> 2. **先交付独立「可交互模拟原型」**：请先使用 Mock 模拟数据，产出**可直接在浏览器双击或静态打开的独立可交互原型文件**（例如单个自包含 `.html` 文件，或独立的 `ui-prototype/` 静态目录），完整演示核心页面布局、深浅主题切换、横竖屏形态、核心点击/滑动交互与动效手感。
> 3. **定稿后再按本规范移植接入**：待可交互模拟原型的视觉与手感评审定稿后，再严格对照本文档第 2–7 节的 Store 状态与引擎接口契约，由开发侧无损移植接入真实工程。

> 本文档面向参与 **TaoanMusic** 前端重塑 / UI 深度定制的设计与前端工程师，完整界定 **「可自由定制的 UI 视图层」** 与 **「稳定复用的核心引擎 / 状态层」** 之间的接口契约、数据模型、原生桥接规范与移动端 WebView 避坑铁律，确保全新前端可**零回归**无缝接入现有全部能力。

---

## 1. 技术栈与运行环境

| 维度 | 当前选型 | 说明 |
| --- | --- | --- |
| 框架 | React `19` + TypeScript `5.7` + Vite `6.2` | 函数式组件 + Hooks，严格遵守 Hooks 调用顺序 |
| 状态管理 | Zustand `5.0`（配合 `useShallow`） | 业务状态与视图解耦，支持在组件外直接 `getState()` |
| 样式体系 | Tailwind CSS `3.4` + `src/index.css` CSS 变量 | 支持深/浅多主题与液态玻璃/磨砂玻璃切换 |
| 动效 / 图形 | Framer Motion `12` / Pixi.js `8` / Three.js (`@react-three/fiber`) / `@paper-design/shaders` | Folia 歌词舞台动效依赖上述渲染器 |
| 本地持久化 | IndexedDB (`idb-keyval` / `dexie`) + `@capacitor/preferences` | 歌单、红心、播放会话、音源脚本与账号凭据本地持久化 |
| 多端壳层 | Capacitor `6`（Android / iOS）+ Electron `45`（Windows 桌面）+ Android TV 模式 | 同一套 Web 构建产物 `dist/` 驱动多端 |

---

## 2. 分层架构与移植边界

核心原则：**「UI 全量可替换，引擎与 Store 原样复用」**。前端定制只需对接 `src/store/*` 和 `src/core/*` 的公开接口，无需关心底层音频解码、音源沙箱、协议加解密和原生前后台保活。

```mermaid
flowchart TD
    subgraph UI["可完全定制 / 替换的 UI 视图层 (src/pages & src/components)"]
        AppShell["App.tsx 根壳层 & 底部 Dock"]
        Pages["四大主页面: Home / Discover / LibraryHub / Profile"]
        PlayerUI["全屏播放舞台: FullPlayerStage / ColoredVinylStage"]
        Sheets["弹层与二级页: DetailOverlay / SearchOverlay / LiquidSheet / CoverWall"]
    end

    subgraph State["状态契约层 (src/store — 保持接口不变)"]
        S1["usePlayerStore (播放/队列/舞台状态)"]
        S2["useLibraryStore (歌单/红心/历史/下载)"]
        S3["useSourceStore (音源/账号/音质/黑名单)"]
        S4["useThemeStore (主题/壁纸/性能模式)"]
        S5["useListenTogetherStore (一起听同步)"]
    end

    subgraph Engine["核心引擎层 (src/core & src/folia — 严禁破坏)"]
        Audio["audioEngine (音频播放/切源/断流自愈/焦点恢复)"]
        Resolver["audioResolver + lxSandbox (多源解析与沙箱)"]
        Providers["providers (WY/TX/KG/KW/MG/BL/Navidrome/本地)"]
        Folia["FoliaNativeStage (20+ 动效歌词舞台引擎)"]
        Native["Capacitor / Android Native Bridge (通知栏/状态栏/沉浸式)"]
    end

    UI -->|"读取状态 (useShallow) / 派发 UI 动作"| State
    UI -->|"播放控制 / 搜索 / 下载 / 导入"| Engine
    Engine -->|"回写播放进度 / 解析结果 / 同步事件"| State
    Audio --> Native
```

### 2.1 目录边界清单

| 目录 / 文件 | 定位 | 定制建议 |
| --- | --- | --- |
| `src/pages/HomePage.tsx`, `DiscoverPage.tsx`, `LibraryHubPage.tsx`, `ProfilePage.tsx`, `SourcesPage.tsx`, `SettingsLabPage.tsx`, `AboutAppPage.tsx` | 四大主 Tab 与二级设置页 | **完全可重写 / 换皮** |
| `src/components/dock/ScrollCollapsibleDock.tsx` | 底部导航栏 + 迷你播放条 | **完全可重写** |
| `src/components/player/FullPlayerStage.tsx`, `ColoredVinylStage.tsx`, `FoliaEffectPickerModal.tsx`, `LyricMatchModal.tsx`, `SpectrumBars.tsx` | 全屏播放页、彩胶唱机、动效选择器 | **可深度重设计**（保留 `FoliaNativeStage` 挂载位） |
| `src/components/sheets/DetailOverlay.tsx`, `SearchOverlay.tsx`, `LiquidSheet.tsx`, `PlaylistCoverWallModal.tsx`, `QueueSheetBody.tsx`, `LyricPosterSheetBody.tsx`, `SettingsCenterOverlay.tsx` | 歌单详情、搜索、封面墙、底部面板、歌词海报 | **可按新设计规范重写** |
| `src/components/glass/ArtCover.tsx`, `AmbientWallpaper.tsx`, `PlatformBadge.tsx`, `LaunchSplash.tsx`, `ListenTogetherDanmaku.tsx` | 基础视觉原子组件 | 可替换样式，建议保留 `ArtCover` 懒加载与配色降级能力 |
| `src/folia/FoliaNativeStage.tsx` 及 `src/folia/*` | 20+ 全屏歌词视觉引擎 | **建议原样复用**（通过标准 Props 嵌入新播放页即可） |
| `src/store/*` | Zustand 全局状态层 | **禁止删除现有字段/方法**；可按需新增纯 UI 偏好字段 |
| `src/core/*` | 音频、解析、沙箱、下载、同步引擎 | **禁止修改核心逻辑**，统一通过公开方法调用 |
| `android/`、`ios/`、`desktop/` | 原生工程与保活服务 | **禁止改动包名、签名与 `MainActivity` 沉浸式逻辑** |

---

## 3. 核心数据模型契约 (`src/types/`)

新 UI 渲染列表、封面、播放器与数据源时，统一消费以下 TypeScript 类型（定义于 `src/types/music.ts` 与 `src/types/source.ts`）：

```ts
export type MusicPlatform = 'WY' | 'TX' | 'KG' | 'KW' | 'MG' | 'BL' | 'Navidrome' | '本地';
export type AudioQuality = 'Hi-Res' | 'FLAC' | '320k' | '128k';
export type PlayMode = 0 | 1 | 2; // 0: 列表循环, 1: 单曲循环, 2: 心动随机

export interface LyricLine {
  t: number;            // 起始时间（秒）
  text: string;         // 歌词文本
  translation?: string; // 翻译行（可选）
  words?: Array<{ t: number; d: number; text: string }>; // 逐字时间戳（YRC/KRC）
}

export interface UnifiedTrack {
  id: string;
  title: string;
  artist: string;
  artistId?: string;
  album: string;
  albumId?: string;
  platform: MusicPlatform;
  quality: AudioQuality;
  duration: number;               // 秒
  coverUrl?: string;
  colors: [string, string, string?]; // 主题取色板，用于氛围背景与彩胶取色
  lyrics?: LyricLine[];
  resolvedBy?: string;            // 当前解析成功的音源标签
  // 以下为解析元数据，UI 透传即可，不可丢弃
  platformId?: string;
  songmid?: string;
  copyrightId?: string;
  hash?: string;
  localUri?: string;
  streamUrl?: string;
}

export interface MixedPlaylist {
  id: string;
  title: string;
  tags: string[];
  colors: [string, string];
  coverUrl?: string;
  trackIds: string[];
  createdAt: number;
  updatedAt: number;
}
```

---

## 4. 状态管理层接口清单 (`src/store/`)

> **性能规范**：订阅多个字段时必须使用 `useShallow`（`import { useShallow } from 'zustand/react/shallow'`），避免无关状态更新引起整页重渲染。

### 4.1 `usePlayerStore` — 播放状态、舞台与全局路由 (`src/store/usePlayerStore.ts`)

| 字段 / 方法 | 类型 / 签名 | 用途 |
| --- | --- | --- |
| `queue` / `currentIndex` | `UnifiedTrack[]` / `number` | 当前播放队列与索引 |
| `isPlaying` / `isResolving` | `boolean` | 播放中状态 / 正在切源解析状态 |
| `currentTime` / `duration` | `number` | 当前播放时间与总时长（秒） |
| `playMode` / `cyclePlayMode()` | `0 \| 1 \| 2` | 播放模式切换 |
| `activeTab` / `setActiveTab(0..3)` | `number` | 底部 4 个主导航 Tab（首页/发现/资料库/我的） |
| `dockCollapsed` / `setDockCollapsed(bool)` | `boolean` | 滚动自动折叠底栏状态 |
| `isFullPlayerOpen` / `setFullPlayerOpen(bool)` | `boolean` | 全屏播放舞台开关（关闭时自动复位 `stageLandscape`） |
| `isLyricView` / `setLyricView(bool)` | `boolean` | Folia 动效歌词舞台开关 |
| `vinylStageOpen` / `setVinylStageOpen(bool)` | `boolean` | 彩胶唱机 / 3D 唱片架舞台开关 |
| `stageLandscape` / `setStageLandscape(bool)` | `boolean` | 纯 GPU 90° 横屏模式开关 |
| `lyricStyle` / `setLyricStyle(style)` | `LyricStyle` | 20+ 种歌词动效样式 |
| `lyricFontSize` / `adjustLyricFontSize(delta)` | `number` | 歌词字号（13–26px） |
| `reorderQueue(fromIdx, toIdx)` / `insertNextInQueue(t)` / `removeFromQueue(i)` | Actions | 队列拖拽排序、下一首播放、移除 |
| `activeSheet` / `openSheet(type)` / `closeSheet()` | `SheetType` | 统一底部弹层路由（`queue`/`more`/`quickSource`/`importSource`/`comments`/`downloads`/`sleepTimer`/`lyricPoster`/`listenTogether`/`addToPlaylist` 等） |
| `detailOverlay` / `openDetailOverlay(type, id, title?, artistMeta?)` | Overlay | 歌单/专辑/歌手/红心/日推详情页路由 |
| `searchOpen` / `setSearchOpen(bool)` | `boolean` | 全网聚合搜索浮层 |
| `settingsOverlay` / `openSettingsOverlay('sources'\|'lab'\|'about')` | Overlay | 音源管理/实验室/关于二级页 |
| `showToast(msg, action?)` | Action | 全局顶部/横屏自适应轻提示 |

### 4.2 `useLibraryStore` — 曲库、红心、歌单与下载 (`src/store/useLibraryStore.ts`)

| 能力模块 | 核心字段 | 核心方法 |
| --- | --- | --- |
| 红心收藏 | `likedTrackIds` | `toggleLike(id, track?)`, `isLiked(id)`, `reorderLikedTracks(orderedIds)` |
| 歌单管理 | `playlists`, `platformPlaylists`, `playlistTracksMap` | `createPlaylist`, `deletePlaylist`, `addTracksToPlaylist`, `removeTrackFromPlaylist`, `reorderPlaylistTracks(pid, ids)` |
| 首页与本地/NAS | `tracks`, `localTracks`, `navidromeTracks` | `setHomeTracks`, `setLocalTracks`, `setNavidromeTracks`, `upsertTrack` |
| 历史与统计 | `history`, `trackPlayCounts`, `listeningSeconds` | `recordPlayStart`, `recordScrobble`, `addListeningSecond` |
| 离线下载 | `downloads: DownloadTask[]` | `upsertDownload`, `removeDownload`, `clearDownloadManagerHistory` |
| 搜索与日推 | `searchHistory`, `dailyArchives`, `dailyArchiveDate` | `addSearchHistory`, `clearSearchHistory`, `saveDailyArchiveSnapshot` |

### 4.3 `useSourceStore` — 自定义音源、测速与多平台账号 (`src/store/useSourceStore.ts`)

> 自定义音源脚本接口参考洛雪音乐（LX Music）的脚本规范。保持 `DEFAULT_LX_SOURCES` 为空数组 `[]`，不随应用分发第三方音源脚本。接口兼容性不代表获得媒体使用授权，见[第三方声明](../THIRD_PARTY_NOTICES.md)。

- **音源管理**：`lxSources`、`sourceProbes`、`activateLxSource(id)`、`addLxSource(script)`、`removeLxSource(id)`、`sortSourcesByProbe(activateBest?)`、`getActiveChannelInfo()`。
- **多平台官方账号**：`accounts`（WY/TX/KG/BD）、`activePlatform`、`setActivePlatform(id)`、`loginPlatform(id, data)`、`logoutPlatform(id)`。
- **解析与播放策略**：`preferredQuality` / `setPreferredQuality(q)`、`autoFallback` / `toggleAutoFallback()`、`resolvePriority`、`blacklistedEntries` / `blacklistSourceForTrack` / `unblacklistSourceForTrack`。
- **云端与私有库**：`navidrome` / `setNavidromeConfig`、`webdav` / `setWebDavConfig`。

### 4.4 `useThemeStore` 与 `useListenTogetherStore`

- **`useThemeStore`** (`src/store/useThemeStore.ts`)：控制 `aiThemeId`（暗夜/暖白纸感/纯白等）、`glassStyle`（`liquid` / `frosted`）、`globalWpId` / `stageWpMode`、`vinylMode`、`perfMode`、`stageSubtitleEnabled`。
- **`useListenTogetherStore`** (`src/store/useListenTogetherStore.ts`)：提供 `connected`、`roomCode`、`isHost`、`members`、`chatMessages`、`permissions`、`danmakuEnabled`、`incomingInvite` 等一起听实时状态。

---

## 5. 核心业务引擎调用规范 (`src/core/`)

### 5.1 音频引擎 `audioEngine` (`src/core/audioEngine.ts`)

> **严禁**任何 UI 组件私自创建 `<audio>` 播放主音乐！所有播放操作必须调用单例 `audioEngine`（内部已封装：多源自动降级、4.5 秒中段断流自愈看门狗、来电蓝牙路由重建、Android/iOS 锁屏媒体控制、一起听帧级同步）。

```ts
import { audioEngine } from '@/core/audioEngine';

// 1. 播放曲目（推荐传入当前列表作为新队列，openStage=true 会自动展开全屏播放页）
await audioEngine.playTrack(track, queueList, /* openStage */ true);

// 2. 同队列内切歌（不重建队列）
await audioEngine.playTrack(targetTrack, queue, false, { isSameQueueSwitch: true });

// 3. 播控与进度
audioEngine.togglePlay();
audioEngine.resume();
audioEngine.pause();
audioEngine.next();
audioEngine.prev();
audioEngine.seek(seconds);          // 跳转到指定秒数
audioEngine.seekPercent(pct0To100); // 按百分比跳转（0~100）
audioEngine.getPreciseCurrentTime(); // 60fps 歌词舞台高精度时钟

// 4. 音质与切源
await audioEngine.switchQuality('FLAC');             // 切换音质并自动匹配可用源
await audioEngine.reResolveCurrentTrack(true);       // 保留当前进度重新解析直链
await audioEngine.blacklistCurrentSourceAndSwitch(); // 拉黑当前失效源并无缝切源
```

### 5.2 其他关键引擎入口

| 模块 | 文件 | 常用公开 API |
| --- | --- | --- |
| 聚合搜索与歌词 | `src/core/providers/index.ts` | `aggregateSearch(keyword, platform, page)`, `loadLyricsForTrack(track, force?)`, `loadDiscoveryTracks()`, `syncWyAccountData / syncTxAccountData / syncKgAccountData / syncBdAccountData` |
| 音源一键导入 | `src/core/zipSourceImporter.ts` / `src/core/lxSandbox.ts` | `importLxSourcesFromZipFile(file, onProgress?)`, `loadLxScriptIntoSandbox(script)` |
| 音源批量测速 | `src/core/sourceProbe.ts` | `probeAllSources(onProgress?)`, `maybeStartAutoSourceProbe()` |
| 离线下载 | `src/core/downloadManager.ts` | `downloadTrack(track, quality)`（自动写 ID3 标签与封面） |
| 歌单链接导入 | `src/core/playlistLinkImporter.ts` | `importPlaylistFromShareText(text)`（支持网易云/QQ/酷狗/B站） |
| 封面墙缓存 | `src/core/coverWallCache.ts` | 缩略图 CDN 降采样、LRU 预热池、视角记忆与喜欢列表缓存 |
| 一起听引擎 | `src/core/listenTogether.ts` | `createRoom`, `joinRoom`, `leaveRoom`, `sendChat` |

---

## 6. 特殊舞台组件即插即用契约

### 6.1 嵌入 `FoliaNativeStage`（20+ 全屏歌词动效）

新设计的播放页只需在全屏容器内挂载 `src/folia/FoliaNativeStage.tsx` 并传入以下 Props：

```tsx
<FoliaNativeStage
  lyrics={lyrics}
  liveTime={liveTime}
  lyricOffsetSec={lyricOffsetSec}
  duration={duration}
  isPlaying={isPlaying && !effectPickerOpen} // 弹层打开时必须置 false 暂停后台渲染以保 60fps
  lyricStyle={lyricStyle}
  lyricFontSize={lyricFontSize}
  isFullPlayerOpen={isFullPlayerOpen}
  isLyricView={isLyricView}
  trackId={track.id}
  trackTitle={track.title}
  trackArtist={track.artist}
  trackAlbum={track.album}
  trackCoverUrl={track.coverUrl}
  trackColors={track.colors}
  showSubtitle={stageSubtitleEnabled}
  isChromeHidden={stageZen}
  onSeekLine={(sec) => { audioEngine.seek(sec); }}
/>
```

### 6.2 嵌入 `ColoredVinylStage`（彩胶唱机 × 3D 唱片架 × 拖拽曲目）

新播放页可直接挂载 `src/components/player/ColoredVinylStage.tsx`，传入逻辑宽高 `stageW` / `stageH`、`isLandscape`、`isCssRotated` 及前后句歌词即可开箱即用。

---

## 7. 移动端 WebView 与多端开发避坑铁律（必读）

> 以下 6 条均为实机踩坑后沉淀的硬约束，新前端开发时必须严格遵守：

1. **纯 GPU 90° 横屏旋转规范（零黑屏闪屏）**
   - 切换横屏时**严禁**调用原生 `Activity.setRequestedOrientation()`（会导致 Android WebView 重建 Surface 引发全屏黑/白闪）。本项目通过 `window.__tvNativeBridge?.setLandscape?.(bool)` 仅隐藏/恢复系统状态栏，前端对前景舞台施加 `transform: rotate(90deg)` 实现零闪屏横屏。
   - **严禁**在旋转后的横屏容器内使用 CSS `vh` / `vw` / `dvh` 单位（旋转容器内 `vh` 仍对应竖屏物理高度，会造成严重溢出）；必须使用 `%` 或 JS 计算的逻辑 `stageW` / `stageH`。
   - 旋转容器内的纵向滚动区域必须接入 `src/core/useRotatedScroll.ts` 并设置 `touchAction: 'none'`；内部拖拽手柄或滑块需标记 `data-queue-drag="1"` 或 `data-no-rotated-scroll="1"` 以免手势冲突。
2. **亮色主题与深色舞台样式隔离**
   - 任何始终保持深色观感的播放舞台、弹层或 Toast，根节点必须带 `stage-dark-scope` 类名，确保浅色主题（`.theme-pure-white` / 暖白纸感）不会反向覆盖文字颜色造成“白底白字”。
3. **安全区与动态配色 CSS 变量**
   - 顶部/底部留白统一使用 `var(--safe-top)` 与 `var(--safe-bottom)`（已在 `App.tsx` 自动适配刘海屏与灵动岛）。
   - 全局氛围动态取色变量：`var(--orb-1)`、`var(--orb-2)`、`var(--accent)`。
4. **React Hooks 顺序铁律（防 Error `#310` 崩溃）**
   - 所有 `useState` / `useRef` / `useEffect` / `useMemo` / 自定义 Hook（如 `useRotatedScroll`）必须声明在组件的任何条件 `if (...) return null` 之前。
5. **WebView 60fps 渲染红线**
   - 避免对频繁切换的封面使用 `filter: blur(48px)` 的动态挂载/卸载（易引发 1 帧黑闪），优先用纯 CSS `radial-gradient` 过渡或常驻底层透明度淡入淡出。
   - 打开重型弹层（如动效选择器）时，暂停全屏播放页的 60fps `smoothTime` RAF 刷新，保证滚动满帧。
6. **原生返回键与生命周期钩子**
   - 根壳层 `src/App.tsx` 已接管 Android 硬件返回键的层级收起顺序（弹层 → 搜索 → 详情页 → 全屏播放页 → 切回首页），重构根壳层时请保留 `CapApp.addListener('backButton', ...)` 逻辑。

---

## 8. 推荐渐进式移植路线（零风险落地）

| 阶段 | 范围 | 目标与验收标准 |
| --- | --- | --- |
| **Phase 1：设计系统与壳层换血** | `src/index.css`、`App.tsx`、`ScrollCollapsibleDock.tsx`、全局字体/色彩 Token | 确立新设计语言、导航结构与主题变量，确保四大 Tab 切换与返回键无回归 |
| **Phase 2：主页面与歌单/搜索重塑** | `HomePage`、`DiscoverPage`、`LibraryHubPage`、`ProfilePage`、`DetailOverlay`、`SearchOverlay` | 接入 `useLibraryStore`、`useSourceStore` 与 `aggregateSearch`，保留封面墙与拖拽排序入口 |
| **Phase 3：播放舞台与弹层精修** | `FullPlayerStage`、`ColoredVinylStage`、`LiquidSheet` | 完整保留经典封面、彩胶唱机、Folia 动效舞台、横屏无闪切换与一起听体验 |

### 联调与验证命令

```powershell
# 本地开发预览（热更新）
npm run dev

# 严格 TypeScript 校验 + 生产构建
npm run build

# 同步到 Android 工程并打测试包
npx cap sync android
```
