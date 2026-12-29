# Taoan

Taoan 是一个纯净液态玻璃多源聚合音乐播放器，提供本地曲库、播放队列、歌单和动态歌词舞台。应用不内置第三方音源脚本。你可以在「音源中心 → 导入音源」选择 .zip 音源包、一个或多个自定义 .js 脚本，也可以粘贴脚本。请使用来源可信、你有权使用的脚本和媒体。

![Taoan · 四端互联的开源音乐播放器](docs/taoan/01-taoan.jpg)

[下载四端安装包](https://github.com/renyan901-netizen/TaoanMusic/releases/tag/V1.0.2) · [查看图集总览](docs/taoan/gallery.jpg) · [本地开发](#本地开发)

## 音乐与音源

| ![多平台聚合与歌单同步](docs/taoan/02-collection.jpg) | ![自定义音源、可用性检测与智能排序](docs/taoan/03-sources.jpg) |
| :---: | :---: |

Taoan 不内置第三方音源。

## 播放体验

| ![悬浮播放栏、滑动切歌与环形进度](docs/taoan/04-swipe.jpg) | ![六款彩胶材质、机械唱臂和唱机歌词](docs/taoan/05-vinyl.jpg) |
| :---: | :---: |

![五种 3D 唱片架](docs/taoan/06-record-shelf.jpg)

| ![横屏彩胶唱机与双栏歌词](docs/taoan/07-vinyl-landscape.jpg) | ![横屏双栏与逐字流光歌词](docs/taoan/08-lyrics.jpg) |
| :---: | :---: |

## 浏览与分享

| ![歌单封面墙与画报播放](docs/taoan/09-cover-wall.jpg) | ![一起听与房间互动弹幕](docs/taoan/10-listen-together.jpg) |
| :---: | :---: |

## 桌面与客厅

![Windows 桌面版与 TV 精简版](docs/taoan/11-big-screens.jpg)

![Android、iOS 自签、Windows、TV 精简版四端数据同步](docs/taoan/12-sync.jpg)

*图片使用演示曲目和房间消息。不同平台的可用功能有所区别；开源版的一起听和云同步默认关闭，需配置自托管服务后使用。*

## 当前版本 · V1.0.2

Taoan 提供 Android、iOS、Windows 与 Android TV / 投影仪版本。本次合集包含 Android / iOS V1.0.2，以及 Windows / TV V1.0.1 成品。iOS 附件为未签名 IPA，需要自行签名安装。

- 品牌与星轨界面：全新「星轨声波」图标和开屏动效、「星夜蓝」主题及「星轨夜空」动态壁纸；更新首页、发现、资料库、设置中心和底部滑动切歌手势。
- 彩胶唱片机：六款彩胶材质、机械唱臂、可展开的诗意歌词、横竖屏平滑切换，以及五种 3D 唱片架布局与曲目拖动排序。
- Windows：宽屏界面、鼠标滚轮操控唱片架与独立桌面悬浮歌词。
- Android TV / 投影：轻量彩胶模式与遥控器操作，针对 Chrome 66 WebView 适配。大眼橙 Air 3 投影仪兼容性来自维护者实机测试，不代表所有设备均能达到相同帧率。
- 修复语义版本比较逻辑，合入音频中途静默卡顿的自动重解析守护。

所有成品均不内置第三方音源；请自行导入有权使用的自定义脚本或 `.zip` 音源包。开源源码中的在线更新、云同步和一起听服务仍默认关闭，未接入私有遥测。Release 中的维护者签名成品与自建开源版本可能使用不同的服务配置，请按需自行构建。

[查看完整发布记录](https://github.com/renyan901-netizen/TaoanMusic/releases)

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

iOS 的 Version / Build 分别取自 Xcode 的 `MARKETING_VERSION` / `CURRENT_PROJECT_VERSION`，**不会自动继承 `package.json`**。仓库当前的 iOS 工程默认标识为 `com.tamusic.app`，版本为 `1.0`、构建号为 `1`；如需打包 V1.0.2，请自行设置为 `1.0.2` / `149`，并检查实际使用的 Bundle Identifier 与签名配置。仅执行上述同步命令不会复现维护者 Release 中的未签名 IPA。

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

发布清单、账号云同步和「一起听」默认关闭。需要接入时，将 [services.example](config/services.example) 复制为项目根目录的 .env.local，填写自己的服务地址后重新构建。Vite 会把这些地址编译进客户端，请勿在其中填写凭据或带有私密参数的链接。

| 配置 | 用途 |
| --- | --- |
| VITE_UPDATE_MANIFEST_URL | 更新清单的完整 HTTPS URL。格式为 official / beta 下各自的 android / ios / windows 对象，安装包地址放在 url 字段。 |
| VITE_LISTEN_TOGETHER_URL | 自托管「一起听」服务的基础 URL，需要支持 /ws/lobby 和 /ws/<房间码>。 |
| VITE_CLOUD_SYNC_URL | 兼容账号同步协议的自托管 HTTPS 接口，用于注册、登录和同步。配置后，客户端会向此端点发送账号验证及同步数据。 |

## 许可证与致谢

项目代码采用 [GNU AGPL v3 或更新版本](LICENSE)（AGPL-3.0-or-later）。上游代码的版权和已有许可证声明保留。字体和其他独立授权资源见 [第三方声明](THIRD_PARTY_NOTICES.md)。

| 项目 | 原项目许可证 | 用途 |
| --- | --- | --- |
| [LX Music（洛雪音乐）](https://github.com/lyswhut/lx-music-desktop) | Apache-2.0，详见上游许可说明 | 参考自定义音源脚本规范 |
| [Folia（folia-major）](https://github.com/chthollyphile/folia-major) | AGPL-3.0 | 移植部分歌词动效舞台与视觉架构 |
| [Folia Android（folia-android）](https://github.com/Timingyyds/folia-android) | AGPL-3.0 | 参考移动端架构和舞台适配 |
| [Coda](https://github.com/Wow-CaiCai/Coda) | AGPL-3.0-or-later | 横屏播放页的封面与歌词双栏视觉布局参考 |
