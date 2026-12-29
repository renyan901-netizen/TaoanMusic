const {
  app,
  BrowserWindow,
  ipcMain,
  Tray,
  Menu,
  nativeImage,
  globalShortcut,
  dialog,
  shell,
  session,
  net,
} = require('electron');
const path = require('path');
const fs = require('fs');
const { Readable } = require('stream');

const APP_TITLE = 'Taoan';
const ICON_PATH = path.join(__dirname, '..', 'public', 'app-icon.png');

function sanitizeSafeFileName(rawName, fallback = 'track.mp3') {
  const base = path.basename(String(rawName || fallback));
  const cleaned = base.replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').trim();
  return cleaned && cleaned !== '.' && cleaned !== '..' ? cleaned : fallback;
}

let mainWindow = null;
let lyricsWindow = null;
let tray = null;
let isQuitting = false;
let lyricsLocked = false;

// Single instance lock so clicking the desktop shortcut focuses the existing window
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
}

app.on('second-instance', () => {
  if (mainWindow) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
  }
});

function sendMediaCommand(cmd) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('desktop:media-command', cmd);
  }
}

function getDefaultMusicDir(subDir = 'Taoan') {
  const raw = String(subDir || 'Taoan').trim();
  if (/^[a-zA-Z]:[\\/]/.test(raw) || raw.startsWith('/')) {
    return raw.replace(/[<>\"|?*]/g, '').replace(/[\\/]+$/, '');
  }
  const safeSub = raw.replace(/[<>:"|?*]/g, '').replace(/^\/+|\/+$/g, '') || 'Taoan';
  return path.join(app.getPath('documents'), safeSub);
}

function createMainWindow() {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 840,
    minWidth: 980,
    minHeight: 660,
    title: APP_TITLE,
    icon: fs.existsSync(ICON_PATH) ? ICON_PATH : undefined,
    frame: false,
    backgroundColor: '#0c1220',
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      webSecurity: false, // Allows loading remote album covers & streaming audio URLs seamlessly
      backgroundThrottling: false, // Keep audio playback & Listen Together alive when minimized to tray
    },
  });

  // Risk control: open external http(s) links in user's default browser instead of spawning Electron popups
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(String(url || ''))) {
      void shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  mainWindow.once('ready-to-show', () => {
    mainWindow.show();
  });

  mainWindow.on('maximize', () => {
    mainWindow?.webContents.send('desktop:maximized-changed', true);
  });
  mainWindow.on('unmaximize', () => {
    mainWindow?.webContents.send('desktop:maximized-changed', false);
  });

  mainWindow.on('close', (e) => {
    if (!isQuitting) {
      e.preventDefault();
      mainWindow.hide();
    }
  });

  const devUrl = process.env.ELECTRON_DEV_URL;
  if (devUrl) {
    void mainWindow.loadURL(devUrl);
  } else {
    void mainWindow.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
  }
}

function createLyricsWindow() {
  if (lyricsWindow && !lyricsWindow.isDestroyed()) {
    lyricsWindow.show();
    return;
  }

  lyricsWindow = new BrowserWindow({
    width: 760,
    height: 112,
    minWidth: 420,
    minHeight: 84,
    frame: false,
    transparent: true,
    alwaysOnTop: true,
    skipTaskbar: true,
    resizable: true,
    hasShadow: false,
    backgroundColor: '#00000000',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  lyricsWindow.setAlwaysOnTop(true, 'screen-saver');
  void lyricsWindow.loadFile(path.join(__dirname, 'lyrics.html'));

  lyricsWindow.on('closed', () => {
    lyricsWindow = null;
    lyricsLocked = false;
    mainWindow?.webContents.send('desktop:lyrics-state', { open: false, locked: false });
  });

  mainWindow?.webContents.send('desktop:lyrics-state', { open: true, locked: lyricsLocked });
}

function createTray() {
  const icon = fs.existsSync(ICON_PATH)
    ? nativeImage.createFromPath(ICON_PATH).resize({ width: 16, height: 16 })
    : nativeImage.createEmpty();
  tray = new Tray(icon);
  tray.setToolTip(`${APP_TITLE} · 正在运行`);

  const rebuildMenu = () =>
    Menu.buildFromTemplate([
      {
        label: `打开 ${APP_TITLE}`,
        click: () => {
          if (mainWindow) {
            mainWindow.show();
            mainWindow.focus();
          }
        },
      },
      { type: 'separator' },
      { label: '播放 / 暂停', click: () => sendMediaCommand('toggle') },
      { label: '上一首', click: () => sendMediaCommand('prev') },
      { label: '下一首', click: () => sendMediaCommand('next') },
      { type: 'separator' },
      {
        label: lyricsWindow && !lyricsWindow.isDestroyed() ? '隐藏桌面歌词' : '显示桌面歌词',
        click: () => {
          if (lyricsWindow && !lyricsWindow.isDestroyed()) {
            lyricsWindow.close();
          } else {
            createLyricsWindow();
          }
        },
      },
      {
        label: lyricsLocked ? '解锁桌面歌词穿透' : '锁定桌面歌词穿透',
        enabled: Boolean(lyricsWindow && !lyricsWindow.isDestroyed()),
        click: () => {
          lyricsLocked = !lyricsLocked;
          if (lyricsWindow && !lyricsWindow.isDestroyed()) {
            lyricsWindow.setIgnoreMouseEvents(lyricsLocked, { forward: true });
            lyricsWindow.webContents.send('desktop:lyrics-lock-changed', lyricsLocked);
          }
          mainWindow?.webContents.send('desktop:lyrics-state', {
            open: Boolean(lyricsWindow && !lyricsWindow.isDestroyed()),
            locked: lyricsLocked,
          });
        },
      },
      { type: 'separator' },
      {
        label: `退出 ${APP_TITLE}`,
        click: () => {
          isQuitting = true;
          app.quit();
        },
      },
    ]);

  tray.on('right-click', () => {
    tray.popUpContextMenu(rebuildMenu());
  });
  tray.on('click', () => {
    if (mainWindow) {
      if (mainWindow.isVisible()) {
        mainWindow.focus();
      } else {
        mainWindow.show();
        mainWindow.focus();
      }
    }
  });
}

function registerShortcuts() {
  const bind = (acc, cmd) => {
    try {
      globalShortcut.register(acc, () => sendMediaCommand(cmd));
    } catch {
      // Ignore if another app holds the shortcut
    }
  };
  bind('MediaPlayPause', 'toggle');
  bind('MediaNextTrack', 'next');
  bind('MediaPreviousTrack', 'prev');
  bind('CommandOrControl+Alt+P', 'toggle');
  bind('CommandOrControl+Alt+Right', 'next');
  bind('CommandOrControl+Alt+Left', 'prev');
}

function installAudioHeaderInterceptor() {
  session.defaultSession.webRequest.onBeforeSendHeaders(
    {
      urls: [
        '*://*.bilivideo.com/*',
        '*://*.bilivideo.cn/*',
        '*://*.hdslb.com/*',
        '*://*.szbdyd.com/*',
      ],
    },
    (details, callback) => {
      const headers = { ...details.requestHeaders };
      headers['Referer'] = 'https://www.bilibili.com/';
      headers['User-Agent'] =
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';
      callback({ requestHeaders: headers });
    }
  );
}

// ============================================================================
// IPC Handlers
// ============================================================================
ipcMain.handle('desktop:window-minimize', () => mainWindow?.minimize());
ipcMain.handle('desktop:window-maximize', () => {
  if (!mainWindow) return false;
  if (mainWindow.isMaximized()) {
    mainWindow.unmaximize();
    return false;
  }
  mainWindow.maximize();
  return true;
});
ipcMain.handle('desktop:window-is-maximized', () => Boolean(mainWindow?.isMaximized()));
ipcMain.handle('desktop:window-close', () => {
  mainWindow?.hide();
});
ipcMain.handle('desktop:window-quit', () => {
  isQuitting = true;
  app.quit();
});

// CORS-free Native Node HTTP Request (replaces CapacitorHttp on Desktop)
ipcMain.handle('desktop:http', async (_event, req) => {
  const method = String(req?.method || 'GET').toUpperCase();
  const timeout = Number(req?.timeout) || 15000;
  const headers = { ...(req?.headers || {}) };
  if (!headers['User-Agent'] && !headers['user-agent']) {
    headers['User-Agent'] =
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';
  }

  let body;
  if (req?.form && typeof req.form === 'object') {
    headers['Content-Type'] = 'application/x-www-form-urlencoded';
    body = Object.entries(req.form)
      .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v ?? ''))}`)
      .join('&');
  } else if (req?.body !== undefined && req?.body !== null && method !== 'GET' && method !== 'HEAD') {
    if (typeof req.body === 'string') {
      body = req.body;
    } else {
      if (!headers['Content-Type'] && !headers['content-type']) {
        headers['Content-Type'] = 'application/json';
      }
      body = JSON.stringify(req.body);
    }
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);
  try {
    // Use Electron Chromium net.fetch for real Chrome TLS fingerprint, HTTP/2 & Windows system proxy support
    const res = await net.fetch(req.url, {
      method,
      headers,
      body,
      redirect: 'follow',
      signal: controller.signal,
    });

    const outHeaders = {};
    res.headers.forEach((v, k) => {
      outHeaders[k.toLowerCase()] = v;
    });
    if (typeof res.headers.getSetCookie === 'function') {
      const sc = res.headers.getSetCookie();
      if (sc && sc.length) outHeaders['set-cookie'] = sc.join(', ');
    }

    let data;
    if (req?.responseType === 'arraybuffer') {
      const ab = await res.arrayBuffer();
      data = Buffer.from(ab).toString('base64');
    } else {
      const text = await res.text();
      if (req?.responseType === 'text') {
        data = text;
      } else {
        const trimmed = text.trim();
        if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
          try {
            data = JSON.parse(trimmed);
          } catch {
            data = text;
          }
        } else {
          data = text;
        }
      }
    }

    return { status: res.status, headers: outHeaders, data };
  } catch (err) {
    return { status: 0, headers: {}, data: '', error: err?.message || 'Network error' };
  } finally {
    clearTimeout(timer);
  }
});

// Native Stream Download directly to local disk (zero RAM spike, 12s stall watchdog instead of short total cap!)
ipcMain.handle('desktop:download-stream', async (event, opts) => {
  const { url, dir, fileName, headers = {}, taskId } = opts || {};
  const targetDir = getDefaultMusicDir(dir);
  fs.mkdirSync(targetDir, { recursive: true });
  const targetPath = path.join(targetDir, sanitizeSafeFileName(fileName, 'track.mp3'));

  const controller = new AbortController();
  let stallTimer = null;
  const resetStall = (ms = 12000) => {
    if (stallTimer) clearTimeout(stallTimer);
    stallTimer = setTimeout(() => controller.abort(new Error('下载节点无响应，自动切换')), ms);
  };
  resetStall(12000);

  let res;
  try {
    res = await net.fetch(url, { headers, redirect: 'follow', signal: controller.signal });
  } catch (err) {
    if (stallTimer) clearTimeout(stallTimer);
    throw err;
  }
  if (!res.ok || !res.body) {
    if (stallTimer) clearTimeout(stallTimer);
    throw new Error(`HTTP ${res.status}`);
  }
  const total = Number(res.headers.get('content-length') || 0);
  let loaded = 0;
  let lastEmit = 0;

  const fileStream = fs.createWriteStream(targetPath);
  const nodeReadable = Readable.fromWeb(res.body);

  try {
    await new Promise((resolve, reject) => {
      nodeReadable.on('data', (chunk) => {
        resetStall(12000);
        loaded += chunk.length;
        const now = Date.now();
        if (now - lastEmit >= 120) {
          lastEmit = now;
          event.sender.send('desktop:download-progress', { taskId, loaded, total });
        }
      });
      nodeReadable.on('error', reject);
      fileStream.on('error', reject);
      fileStream.on('finish', resolve);
      nodeReadable.pipe(fileStream);
    });
  } catch (err) {
    try {
      fileStream.destroy();
      if (fs.existsSync(targetPath)) fs.unlinkSync(targetPath);
    } catch {}
    throw err;
  } finally {
    if (stallTimer) clearTimeout(stallTimer);
  }

  event.sender.send('desktop:download-progress', { taskId, loaded, total: total || loaded });
  return { path: targetPath, size: loaded, fileUrl: `file:///${targetPath.replace(/\\/g, '/')}` };
});

ipcMain.handle('desktop:write-file', async (_event, opts) => {
  const { dir, fileName, base64, text } = opts || {};
  const targetDir = getDefaultMusicDir(dir);
  fs.mkdirSync(targetDir, { recursive: true });
  const targetPath = path.join(targetDir, sanitizeSafeFileName(fileName, 'file.dat'));
  if (typeof text === 'string') {
    fs.writeFileSync(targetPath, text, 'utf8');
  } else if (typeof base64 === 'string') {
    fs.writeFileSync(targetPath, Buffer.from(base64, 'base64'));
  }
  return { path: targetPath, fileUrl: `file:///${targetPath.replace(/\\/g, '/')}` };
});

ipcMain.handle('desktop:list-dir', async (_event, dir) => {
  const targetDir = getDefaultMusicDir(dir);
  if (!fs.existsSync(targetDir)) return { dirPath: targetDir, files: [] };
  const entries = fs.readdirSync(targetDir, { withFileTypes: true });
  const files = entries
    .filter((e) => e.isFile() && /\.(mp3|flac|m4a|wav|ogg)$/i.test(e.name))
    .map((e) => {
      const full = path.join(targetDir, e.name);
      const st = fs.statSync(full);
      return {
        name: e.name,
        size: st.size,
        fileUrl: `file:///${full.replace(/\\/g, '/')}`,
      };
    });
  return { dirPath: targetDir, files };
});

ipcMain.handle('desktop:choose-dir', async () => {
  if (!mainWindow) return null;
  const res = await dialog.showOpenDialog(mainWindow, {
    properties: ['openDirectory', 'createDirectory'],
    title: '选择本地音乐下载目录',
  });
  if (res.canceled || !res.filePaths?.[0]) return null;
  return res.filePaths[0];
});

ipcMain.handle('desktop:open-dir', async (_event, dir) => {
  const targetDir = getDefaultMusicDir(dir);
  fs.mkdirSync(targetDir, { recursive: true });
  await shell.openPath(targetDir);
  return targetDir;
});

// Desktop Floating Lyrics IPC
ipcMain.handle('desktop:lyrics-toggle', () => {
  if (lyricsWindow && !lyricsWindow.isDestroyed()) {
    lyricsWindow.close();
    return { open: false, locked: false };
  }
  createLyricsWindow();
  return { open: true, locked: lyricsLocked };
});

ipcMain.handle('desktop:lyrics-lock', (_event, locked) => {
  lyricsLocked = Boolean(locked);
  if (lyricsWindow && !lyricsWindow.isDestroyed()) {
    lyricsWindow.setIgnoreMouseEvents(lyricsLocked, { forward: true });
    lyricsWindow.webContents.send('desktop:lyrics-lock-changed', lyricsLocked);
  }
  mainWindow?.webContents.send('desktop:lyrics-state', {
    open: Boolean(lyricsWindow && !lyricsWindow.isDestroyed()),
    locked: lyricsLocked,
  });
  return lyricsLocked;
});

ipcMain.on('desktop:lyrics-update', (_event, payload) => {
  if (lyricsWindow && !lyricsWindow.isDestroyed()) {
    lyricsWindow.webContents.send('desktop:lyrics-line', payload);
  }
});

app.whenReady().then(() => {
  installAudioHeaderInterceptor();
  createMainWindow();
  createTray();
  registerShortcuts();
});

app.on('will-quit', () => {
  globalShortcut.unregisterAll();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin' && isQuitting) {
    app.quit();
  }
});
