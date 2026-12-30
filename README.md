# Taoan

### 版本说明（纯离线开源版）

- 本仓库资源**仅提供基础播放以及本地可运行功能**。本地播放可完全离线使用，默认不配置维护者后台，不内置第三方音源脚本。**联网提示**　启动时可能向第三方音乐平台请求榜单。如需完全断网使用，请关闭应用的网络访问权限。
- **一起听、多端歌单同步需要自行部署服务器**，部署协议与客户端填写方式详见仓库文档 [docs/SELF_HOSTING_GUIDE.md](https://github.com/renyan901-netizen/TaoanMusic/blob/main/docs/SELF_HOSTING_GUIDE.md)。
- 想快速体验多端同步和一起听功能，可加 Q 群获取：**`1128767687`**。

Taoan 是一款跨平台开源音乐播放器，支持 Android、iOS、Windows 和 Android TV。你可以整理本地曲库、连接自己的 Navidrome 音乐库，或把歌单铺成一面封面墙，从熟悉的唱片里挑一首来听。

![Taoan 彩胶唱片机与横屏歌词](docs/taoan/01-taoan.jpg)

[版本与下载](https://github.com/renyan901-netizen/TaoanMusic/releases) · [浏览图集](docs/taoan/README.md) · [本地开发](#本地开发) · [自建服务教程](docs/SELF_HOSTING_GUIDE.md) · [版权反馈](COPYRIGHT.md)

## 从唱片架挑一张专辑

把喜欢的歌排进播放队列，拖动曲目就能调整顺序。唱片架有五种排列方式，点开封面即可进入播放页。

![五种 3D 唱片架](docs/taoan/06-record-shelf.jpg)

| ![六款彩胶材质与机械唱臂](docs/taoan/05-vinyl.jpg) | ![歌单封面墙与画报播放](docs/taoan/09-cover-wall.jpg) |
| :---: | :---: |

## 边听边看歌词

在迷你播放条上左右滑动可以切歌。横过手机，唱片和歌词就能并排显示。也可以打开歌词舞台，让文字跟随播放进度逐字亮起。

| ![横屏彩胶唱机与双栏歌词](docs/taoan/07-vinyl-landscape.jpg) | ![横屏逐字歌词](docs/taoan/08-lyrics.jpg) |
| :---: | :---: |

## 从桌面到客厅

Windows 版支持独立悬浮歌词和鼠标滚轮浏览唱片架。Android TV 版可用遥控器选歌，适配电视和投影仪。

![Windows 桌面与 Android TV](docs/taoan/11-big-screens.jpg)

## 版本与构建

| 平台 | 发布记录 | 安装说明 |
| --- | --- | --- |
| Android 手机版 | [V1.0.3](https://github.com/renyan901-netizen/TaoanMusic/releases/tag/V1.0.3) | 下载 `Taoan_V1.0.3_OpenSource.apk` |
| Windows x64 | [V1.0.3](https://github.com/renyan901-netizen/TaoanMusic/releases/tag/V1.0.3) | 带 Setup 的文件为安装版，另一份为便携版 |
| Android TV / 投影版 | [V1.0.3](https://github.com/renyan901-netizen/TaoanMusic/releases/tag/V1.0.3) | 下载 `Taoan_TV_V1.0.3_OpenSource.apk`，兼容 Chrome 66 |
| iOS | [V1.0.3 源码](https://github.com/renyan901-netizen/TaoanMusic/tree/V1.0.3) | 请按 [iOS 构建](#ios-构建) 在 macOS 上用 Xcode 自行构建签名，本次不提供 IPA |

手机版与 TV 版使用相同包名，请按设备选择安装包。两个 APK 的原生版本均为 V1.0.3（150）。TV 界面可能显示旧的前端版本标识 `t_V0.0.163`，可在系统应用信息中核对版本。

## 扩展与内容使用

Taoan 保留自定义音源脚本导入功能，接口设计参考[洛雪音乐（LX Music）](https://github.com/lyswhut/lx-music-desktop)的脚本规范。项目不内置第三方音源脚本。使用本地曲库无需导入脚本。

扩展脚本可以执行代码。请先核实脚本来源和权限，仅使用获得授权的服务与内容。播放、下载和分享各有授权范围，请遵守相应许可及服务条款。详见[内容使用与版权反馈](COPYRIGHT.md)和[第三方声明](THIRD_PARTY_NOTICES.md)。

---

## 本地开发

建议使用 **Node.js 22 LTS，至少 22.12.0**。仓库中的 Electron 依赖要求 Node.js ≥22.12.0。先在项目根目录安装锁定的依赖，再启动开发服务：

```powershell
npm.cmd ci
npm.cmd run dev
```

浏览器打开终端提示的地址，默认是 `http://localhost:5173`；在地址后加 `?desktop=1` 可以预览桌面布局，但原生桌面能力需要在 Electron 中使用。

生产构建与预览：

```powershell
npm.cmd run build
npm.cmd run preview
```

`build` 先运行 TypeScript 检查，再运行 Vite，产物写入 `dist/`。`preview` 只用于本地查看生产产物，不代替桌面或手机原生环境。

以下 Windows 示例使用 PowerShell，逐条执行，前一条成功后再继续。在 macOS / Linux 中使用 `npm`、`npx`，不加 `.cmd`。

## Android 构建

准备 **JDK 17**、Android SDK Platform 34 和对应的 SDK Build-Tools。项目使用 Gradle Wrapper 8.2.1 与 Android Gradle Plugin 8.2.1，无需另装系统 Gradle。设置 `JAVA_HOME`、`ANDROID_HOME`，或在 `android/local.properties` 中填写 `sdk.dir`，可以参考 [配置示例](android/local.properties.example)。

在项目根目录执行普通手机版构建：

```powershell
npm.cmd run build
npm.cmd run cap:sync
Set-Location android
.\gradlew.bat assembleOfficialDebug
Set-Location ..
```

`cap:sync` 当前等价于 `npx cap sync android`，会把 `dist/` 同步到 Android 工程，并更新原生插件依赖。不要跳过网页构建或同步，避免打入旧的页面产物。

| 构建目标 | 在 `android/` 中执行 | APK 输出目录 |
| --- | --- | --- |
| 正式渠道调试包 | `.\gradlew.bat assembleOfficialDebug` | `app/build/outputs/apk/official/debug/` |
| 测试渠道调试包 | `.\gradlew.bat assembleBetaDebug` | `app/build/outputs/apk/beta/debug/` |
| 正式渠道发布包 | `.\gradlew.bat assembleOfficialRelease` | `app/build/outputs/apk/official/release/` |

调试包使用调试签名，不等于 Release 中维护者签名的正式安装包。发布签名通过环境变量或 `android/local.properties` 提供以下四项：

- `TAOAN_RELEASE_KEYSTORE`：自己的密钥库路径，建议使用绝对路径。
- `TAOAN_RELEASE_STORE_PASSWORD`：密钥库密码。
- `TAOAN_RELEASE_KEY_ALIAS`：密钥别名。
- `TAOAN_RELEASE_KEY_PASSWORD`：密钥密码。

四项必须同时提供，或者全部留空；留空时发布构建生成未签名 APK。签名文件与本地配置不提交到 Git。自行签名的包不能直接覆盖使用其他签名证书的已安装版本。

## Windows 桌面构建

在 Windows 项目根目录启动桌面版：

```powershell
npm.cmd run build
npm.cmd run desktop:start
```

生成 Windows x64 安装版与便携版：

```powershell
npm.cmd run desktop:build
```

该脚本会先执行网页生产构建，再调用 electron-builder，产物写入 `release-desktop/`，文件版本来自 `package.json`。首次构建需联网获取 Electron 与打包工具；仓库未配置 Windows 代码签名，构建产物不会自动获得发布者签名。

## iOS 构建

需在 **macOS** 上准备 Xcode 与 CocoaPods；Windows 上的网页构建不能直接生成 iOS IPA。在项目根目录安装依赖后执行：

```sh
npm run build
npx cap sync ios
npx cap open ios
```

`cap sync ios` 会同步网页资源、更新插件并安装 Pods。使用 Xcode 打开的 `ios/App/App.xcworkspace`，选择自己的开发团队与 Bundle Identifier，再运行到设备或通过 **Product → Archive** 归档并按自己的签名方式导出。

iOS 的 Version / Build 分别取自 Xcode 的 `MARKETING_VERSION` / `CURRENT_PROJECT_VERSION`，**不会自动继承 `package.json`**。仓库当前的 iOS 工程默认标识为 `com.tamusic.app`，版本为 `1.0`、构建号为 `1`；如需打包 V1.0.3，请自行设置为 `1.0.3` / `150`，并检查实际使用的 Bundle Identifier 与签名配置。

## Android TV / 投影版构建

TV 界面由构建时的 `VITE_TV_MODE=1` 启用；`VITE_LEGACY_TARGET=1` 用于启用 Chrome 66 的语法与样式兼容处理。使用与 Android 手机版相同的 JDK / SDK 环境，在项目根目录执行：

```powershell
$env:VITE_TV_MODE = '1'
$env:VITE_LEGACY_TARGET = '1'
npm.cmd run build
Remove-Item Env:\VITE_TV_MODE -ErrorAction SilentlyContinue
Remove-Item Env:\VITE_LEGACY_TARGET -ErrorAction SilentlyContinue
npm.cmd run cap:sync
Set-Location android
.\gradlew.bat assembleOfficialDebug
Set-Location ..
```

构建完成后，APK 仍在 `android/app/build/outputs/apk/official/debug/`。需要发布包时，配置自己的签名并改用 `assembleOfficialRelease`。

当前仓库没有独立的 TV Gradle flavor：TV 与手机版复用 Android 渠道和包名。切回手机版时，清除这两个构建标记后，重新执行普通的网页构建和 `cap:sync`，不要复用 TV 的 `dist/`。旧 WebView 的实际兼容性还取决于设备和自行导入的音源脚本。

## 可选的自托管服务

开源版未预设更新清单、多端歌单同步或「一起听」服务地址。完整的协议说明与自部署步骤请查看 **[自建服务配置教程（docs/SELF_HOSTING_GUIDE.md）](docs/SELF_HOSTING_GUIDE.md)**。

支持两种接入方式：
1. **App 内直接配置（免重新编译）**：
   - **一起听**：在「一起听」弹窗顶部填写你自建的服务链接并保存。
   - **多端歌单同步**：在「本地账号」弹窗的「自建多端同步服务（可选）」中填写你的同步接口地址并保存（未预设地址时清空即可关闭同步）。
2. **构建时预置默认地址**：将 [services.example](config/services.example) 复制为项目根目录的 `.env.local`，填写自己的服务地址后重新构建（请勿填入私密凭据）。

| 配置 | 用途 |
| --- | --- |
| `VITE_UPDATE_MANIFEST_URL` | 更新清单的完整 HTTPS URL。格式为 `official` / `beta` 下各自的 `android` / `ios` / `windows` 对象，安装包地址放在 `url` 字段。 |
| `VITE_LISTEN_TOGETHER_URL` | 自托管「一起听」服务的基础 URL，需要支持 `/ws/lobby` 和 `/ws/<房间码>`。 |
| `VITE_CLOUD_SYNC_URL` | 兼容账号同步协议的自托管 HTTPS 接口，用于注册、登录和同步（`mode: register / login / sync / sync_tracks`）。 |

## 许可证与致谢

项目代码采用 [GNU AGPL v3 或更新版本](LICENSE)（AGPL-3.0-or-later）。上游代码的版权和已有许可证声明保留。字体和其他独立授权资源见 [第三方声明](THIRD_PARTY_NOTICES.md)。

| 项目 | 原项目许可证 | 用途 |
| --- | --- | --- |
| [LX Music（洛雪音乐）](https://github.com/lyswhut/lx-music-desktop) | Apache-2.0，另见上游 README 的补充说明 | 自定义音源脚本接口设计参考 |
| [Folia（folia-major）](https://github.com/chthollyphile/folia-major) | AGPL-3.0 | 移植部分歌词动效舞台与视觉架构 |
| [Folia Android（folia-android）](https://github.com/Timingyyds/folia-android) | AGPL-3.0 | 参考移动端架构和舞台适配 |
| [Coda](https://github.com/Wow-CaiCai/Coda) | AGPL-3.0-or-later | 横屏播放页的封面与歌词双栏视觉布局参考 |
