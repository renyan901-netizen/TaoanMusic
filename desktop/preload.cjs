const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('taoanDesktop', {
  platform: process.platform,
  isElectron: true,

  // Window controls
  minimize: () => ipcRenderer.invoke('desktop:window-minimize'),
  toggleMaximize: () => ipcRenderer.invoke('desktop:window-maximize'),
  isMaximized: () => ipcRenderer.invoke('desktop:window-is-maximized'),
  closeToTray: () => ipcRenderer.invoke('desktop:window-close'),
  quitApp: () => ipcRenderer.invoke('desktop:window-quit'),
  onMaximizedChange: (cb) => {
    const handler = (_e, val) => cb(Boolean(val));
    ipcRenderer.on('desktop:maximized-changed', handler);
    return () => ipcRenderer.removeListener('desktop:maximized-changed', handler);
  },

  // CORS-free native HTTP
  httpRequest: (req) => ipcRenderer.invoke('desktop:http', req),

  // Native filesystem & streaming downloads
  downloadStream: (opts) => ipcRenderer.invoke('desktop:download-stream', opts),
  onDownloadProgress: (cb) => {
    const handler = (_e, data) => cb(data);
    ipcRenderer.on('desktop:download-progress', handler);
    return () => ipcRenderer.removeListener('desktop:download-progress', handler);
  },
  writeFile: (opts) => ipcRenderer.invoke('desktop:write-file', opts),
  listDir: (dir) => ipcRenderer.invoke('desktop:list-dir', dir),
  chooseDir: () => ipcRenderer.invoke('desktop:choose-dir'),
  openDir: (dir) => ipcRenderer.invoke('desktop:open-dir', dir),

  // Global media shortcuts & tray commands
  onMediaCommand: (cb) => {
    const handler = (_e, cmd) => cb(cmd);
    ipcRenderer.on('desktop:media-command', handler);
    return () => ipcRenderer.removeListener('desktop:media-command', handler);
  },

  // Floating Desktop Lyrics window
  toggleDesktopLyrics: () => ipcRenderer.invoke('desktop:lyrics-toggle'),
  setDesktopLyricsLock: (locked) => ipcRenderer.invoke('desktop:lyrics-lock', locked),
  updateDesktopLyrics: (payload) => ipcRenderer.send('desktop:lyrics-update', payload),
  onDesktopLyricsState: (cb) => {
    const handler = (_e, state) => cb(state);
    ipcRenderer.on('desktop:lyrics-state', handler);
    return () => ipcRenderer.removeListener('desktop:lyrics-state', handler);
  },
  onDesktopLyricsLine: (cb) => {
    const handler = (_e, payload) => cb(payload);
    ipcRenderer.on('desktop:lyrics-line', handler);
    return () => ipcRenderer.removeListener('desktop:lyrics-line', handler);
  },
  onDesktopLyricsLockChanged: (cb) => {
    const handler = (_e, locked) => cb(Boolean(locked));
    ipcRenderer.on('desktop:lyrics-lock-changed', handler);
    return () => ipcRenderer.removeListener('desktop:lyrics-lock-changed', handler);
  },
});
