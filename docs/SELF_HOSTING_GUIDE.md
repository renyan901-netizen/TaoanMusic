# Taoan 开源纯离线版 · 自建服务配置教程

本地播放可以离线使用。启动时客户端可能会向第三方音乐平台请求榜单。以下默认设置针对维护者后台与自建服务。

- **不连接作者的任何服务器**（无遥测、无远程公告、无内置更新源）。
- **默认无四端歌单云同步**：所有红心、歌单、播放历史与个人资料均仅保存在本机。
- **默认无内置「一起听」服务器**：不会在后台建立任何 WebSocket 连接。
- **默认不内置第三方音源脚本**：支持本地音乐、Navidrome 或用户自行导入合规脚本。

如果你希望在多台设备间同步歌单，或与朋友使用「一起听」功能，可以按照本教程部署并接入**你自己的服务器**。

---

## 一、两种接入方式

### 方式 1：直接在客户端内填写（推荐，无需重新编译）

1. **配置「一起听」服务器**
   - 打开播放页，点击顶部「一起听」入口（或侧边/底部菜单中的一起听）。
   - 在弹窗顶部的 **「自建一起听服务器链接」** 输入框中填写你的服务基础地址，例如：
     ```text
     https://listen.your-domain.example
     ```
   - 点击 **保存** 后，即可正常创建 6 位房间码或加入好友房间。
   - 未预设服务地址时，清空输入框再点击 **保存** 即可关闭「一起听」服务。

2. **配置「多端歌单同步」服务器**
   - 进入「我的」页面，打开 **本地账号** 弹窗（需先登录或创建一个本地账号）。
   - 在 **「自建多端同步服务（可选）」** 卡片中填写你的同步接口完整地址，例如：
     ```text
     https://sync.your-domain.example/api/account/sync
     ```
   - 点击 **保存** 后，卡片下方会出现 **「立即同步到自建服务器」** 按钮，后续收藏红心或编辑歌单也会自动同步到你的自建服务。
   - 未预设接口地址时，清空输入框再点击 **保存** 即可关闭同步。

### 方式 2：构建时通过 `.env.local` 预置默认地址

如果你面向自己或团队自行编译安装包，可以将 `config/services.example` 复制为项目根目录的 `.env.local` 并填入自建地址：

```env
# 可选：自建在线更新清单（静态 JSON）
VITE_UPDATE_MANIFEST_URL=https://your-domain.example/releases/version.json

# 可选：自建「一起听」基础 URL
VITE_LISTEN_TOGETHER_URL=https://listen.your-domain.example

# 可选：自建多端歌单同步接口
VITE_CLOUD_SYNC_URL=https://sync.your-domain.example/api/account/sync
```

> 注意：`.env.local` 会被 Vite 编译进客户端静态资源，请勿在其中写入管理员密钥或私密 Token。客户端内手动填写的地址优先级高于 `.env.local`。如果构建时预设了同步地址，清空手动输入后会回到预设地址。

---

## 二、自建「一起听（Listen Together）」服务端协议

客户端会将填写的基础 URL（如 `https://listen.your-domain.example`）自动转换为 WebSocket 地址（`wss://...`），并连接以下两条端点：

1. **房间同步端点**：`wss://<你的域名>/ws/<6位房间码>`
2. **可选在线大厅端点（用于好友一键邀请）**：`wss://<你的域名>/ws/lobby`

### 核心消息格式（JSON）

客户端进入房间后会发送 `join` 消息，随后通过广播消息保持房间成员状态一致：

```json
// 客户端加入房间
{
  "type": "join",
  "clientId": "ta_xxxxxxxx",
  "name": "显示昵称",
  "uid": "可选用户UID",
  "avatar": "可选头像URL或DataURL"
}
```

服务端需要维护每个 `<ROOM_CODE>` 房间内的：
- **成员列表**（首位进入者为 `isHost: true`，房主离开后顺延或解散）
- **递增序号 `seq`**（防止旧消息覆盖新状态）
- **当前曲目、播放队列、播放状态 `isPlaying`、进度 `positionSec` 及服务端时间戳 `serverTs`**
- **房间权限配置 `permissions`**

常见交互消息类型：
- `ping` → 服务端回发 `{ "type": "pong", "clientTs": <原值>, "serverTs": <Date.now()> }`（用于时钟偏移校准）
- `sync_state` / `play_control` → 服务端递增 `seq` 并广播房间最新播放状态给所有成员
- `chat` → 广播房间内文字/表情弹幕给所有成员
- `update_permissions` → 仅房主可修改房间权限并广播

你可以用 **Node.js（`ws` 库）**、**Cloudflare Workers + Durable Objects** 或 **Go / Rust WebSocket 服务** 在几十行代码内实现该房间中继。

---

## 三、自建「多端歌单同步」服务端协议

客户端向你配置的 `syncUrl` 发送 `POST` 请求（`Content-Type: application/json`），按 `mode` 字段区分 4 种操作：

### 1. 注册检查（`mode: "register"`）

```json
{
  "mode": "register",
  "channel": "official",
  "username": "alice",
  "passwordHash": "<前端派生的密码哈希>",
  "profile": {
    "uid": "12345678",
    "displayName": "Alice",
    "bio": "",
    "layout": "compact",
    "visibility": { "showListeningTime": true, "showPlaylists": true },
    "createdAt": 1735000000000,
    "updatedAt": 1735000000000
  }
}
```

- 用户名已存在时返回 HTTP `409` 及 `{ "ok": false, "code": "USERNAME_TAKEN", "error": "该账号已被注册" }`。
- 注册成功时返回 HTTP `200` 及 `{ "ok": true, "created": true, "merged": { ... } }`。

### 2. 跨设备登录拉取（`mode: "login"`）

```json
{
  "mode": "login",
  "channel": "official",
  "username": "alice",
  "passwordHash": "<密码哈希>"
}
```

- 校验通过返回 `{ "ok": true, "merged": { "username": "alice", "profile": {...}, "library": {...}, "partnerRemarks": {...}, "coListenStats": {...} } }`。
- 密码错误返回 `{ "ok": false, "code": "WRONG_PASSWORD" }`；账号不存在返回 `{ "ok": false, "code": "NOT_FOUND" }`。

### 3. 双向增量同步（`mode: "sync"`）

客户端会提交本地的 `profile`、`library`（含 `likedTrackIds`、墓碑记录 `likedOps`、`deletedPlaylistIds`、`playlists`、`history`、`trackPlayCounts`、`listeningSeconds`）、`partnerRemarks` 与 `coListenStats`。

服务端校验 `username` + `passwordHash` 后按时间戳/墓碑规则合并，返回 `{ "ok": true, "merged": { ... } }`。

### 4. 分片上传曲目元数据（`mode: "sync_tracks"`）

为了避免歌单曲目过多触发反向代理请求体大小限制（如 Nginx HTTP 413），客户端会将引用的曲目元数据按每批 ≤ 30 KB 分片上传：

```json
{
  "mode": "sync_tracks",
  "channel": "official",
  "username": "alice",
  "passwordHash": "<密码哈希>",
  "syncedTracks": [
    {
      "id": "track_id",
      "title": "歌曲名",
      "artist": "歌手",
      "album": "专辑",
      "platform": "WY",
      "duration": 210,
      "quality": "320k"
    }
  ]
}
```

服务端按 `id` 合并保存并返回 `{ "ok": true }` 即可。

---

## 四、自建在线更新清单（可选）

若在 `.env.local` 中配置了 `VITE_UPDATE_MANIFEST_URL`，客户端启动后会以 `GET` 方式读取该静态 JSON 文件（不配置则完全不请求）：

```json
{
  "official": {
    "android": {
      "version": "V1.0.3",
      "versionCode": 150,
      "size": "9.9 MB",
      "url": "https://your-domain.example/releases/Taoan_V1.0.3.apk",
      "notes": "1. 优化启动与播放页流畅度"
    },
    "ios": {
      "version": "V1.0.3",
      "versionCode": 150,
      "size": "8.0 MB",
      "url": "https://your-domain.example/releases/Taoan_V1.0.3-unsigned.ipa",
      "notes": "1. 优化启动与播放页流畅度"
    },
    "windows": {
      "version": "V1.0.3",
      "versionCode": 150,
      "size": "151 MB",
      "url": "https://your-domain.example/releases/Taoan-Setup-1.0.3.exe",
      "notes": "1. 优化桌面端体验"
    }
  }
}
```

---

## 五、部署安全建议

1. **强制启用 HTTPS / WSS**：避免在公共网络下明文传输账号哈希、歌单数据或房间消息。
2. **限制注册或开启反向代理限流**：如果是个人或小范围好友自用，建议在 Nginx / Caddy / Cloudflare 层增加频率限制或访问白名单。
3. **定期备份数据**：歌单同步数据可存储在 SQLite、PostgreSQL 或 JSON 文件中，建议定时做好快照备份。
4. **切勿提交敏感配置**：`android/local.properties`、签名密钥库（`.jks` / `.keystore`）以及 `.env.local` 均不应提交到公开 Git 仓库。
