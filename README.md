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

---

## 本地开发

准备 Node.js 22 或更高版本及 npm。在项目根目录执行：

    npm install
    npm run dev

生产构建执行：

    npm run build

构建输出位于 dist/。桌面开发可先构建，再执行 npm run desktop:start。

## Android 构建

1. 安装 JDK 17 和 Android SDK Platform 34。配置 ANDROID_HOME，或在 android/local.properties 中填写 sdk.dir。可以参考 [local.properties.example](android/local.properties.example)。
2. 在项目根目录依次执行 npm run build 和 npm run cap:sync。
3. 进入 android/。Windows 上执行 .\\gradlew.bat assembleOfficialDebug，macOS 或 Linux 上执行 ./gradlew assembleOfficialDebug。测试渠道对应 assembleBetaDebug。
4. APK 输出在 android/app/build/outputs/apk/。发布构建可用 assembleOfficialRelease。若需要签名，请自行生成密钥库，通过 TAOAN_RELEASE_KEYSTORE、TAOAN_RELEASE_STORE_PASSWORD、TAOAN_RELEASE_KEY_ALIAS、TAOAN_RELEASE_KEY_PASSWORD 环境变量或 android/local.properties 提供签名参数。四项全空时，发布构建生成未签名包。签名文件与本地配置应留在仓库外或保持忽略。

## 可选的自托管服务

发布清单、账号云同步和「一起听」默认关闭。需要接入时，将 [services.example](config/services.example) 复制为项目根目录的 .env.local，填写自己的服务地址后重新构建。Vite 会把这些地址编译进客户端，请勿在其中填写凭据或带有私密参数的链接。

| 配置 | 用途 |
| --- | --- |
| VITE_UPDATE_MANIFEST_URL | 更新清单的完整 HTTPS URL。格式为 official / beta 下各自的 android / ios / windows 对象，安装包地址放在 url 字段。 |
| VITE_LISTEN_TOGETHER_URL | 自托管「一起听」服务的基础 URL，需要支持 /ws/lobby 和 /ws/<房间码>。 |
| VITE_CLOUD_SYNC_URL | 兼容账号同步协议的自托管 HTTPS 接口，用于注册、登录和同步。配置后，客户端会向此端点发送账号验证及同步数据。 |

## V1.0.2 四端版本

Taoan 提供 Android、iOS、Windows 与 Android TV / 投影仪版本。本次合集包含 Android / iOS V1.0.2，以及 Windows / TV V1.0.1 成品；文件名保留各平台实际版本，未重新打包或改名。iOS 附件为未签名 IPA，需要自行签名安装。

- 品牌与星轨界面：全新「星轨声波」图标和开屏动效、「星夜蓝」主题及「星轨夜空」动态壁纸；更新首页、发现、资料库、设置中心和底部滑动切歌手势。
- 彩胶唱片机：六款彩胶材质、机械唱臂、可展开的诗意歌词、横竖屏平滑切换，以及五种 3D 唱片架布局与曲目拖动排序。
- Windows：宽屏界面、鼠标滚轮操控唱片架与独立桌面悬浮歌词。
- Android TV / 投影：轻量彩胶模式与遥控器操作，针对 Chrome 66 WebView 适配。大眼橙 Air 3 投影仪兼容性来自维护者实机测试，不代表所有设备均能达到相同帧率。
- 修复语义版本比较逻辑，合入音频中途静默卡顿的自动重解析守护。

所有成品均不内置第三方音源；请自行导入有权使用的自定义脚本或 `.zip` 音源包。开源源码中的在线更新、云同步和一起听服务仍默认关闭，未接入私有遥测。Release 中的维护者签名成品与自建开源版本可能使用不同的服务配置，请按需自行构建。

## V0.0.146

- 横屏播放页采用封面、播控与逐字歌词双栏布局，支持一键切换横竖屏。
- 歌单新增互动封面墙，支持五种布局、拖动、捏合缩放及封面展开后的快捷播放。
- 修复歌词舞台中「浮名」的裁剪问题，调整「流光」与「心象」的视觉效果，并优化歌词效果选择和横屏菜单。

## 许可证与致谢

项目代码采用 [GNU AGPL v3 或更新版本](LICENSE)（AGPL-3.0-or-later）。上游代码的版权和已有许可证声明保留。字体和其他独立授权资源见 [第三方声明](THIRD_PARTY_NOTICES.md)。

| 项目 | 原项目许可证 | 用途 |
| --- | --- | --- |
| [LX Music（洛雪音乐）](https://github.com/lyswhut/lx-music-desktop) | Apache-2.0，详见上游许可说明 | 参考自定义音源脚本规范 |
| [Folia（folia-major）](https://github.com/chthollyphile/folia-major) | AGPL-3.0 | 移植部分歌词动效舞台与视觉架构 |
| [Folia Android（folia-android）](https://github.com/Timingyyds/folia-android) | AGPL-3.0 | 参考移动端架构和舞台适配 |
| [Coda](https://github.com/Wow-CaiCai/Coda) | AGPL-3.0-or-later | 横屏播放页的封面与歌词双栏视觉布局参考 |
