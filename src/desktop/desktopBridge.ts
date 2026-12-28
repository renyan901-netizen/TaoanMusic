export interface DesktopHttpReq {
  url: string;
  method?: string;
  headers?: Record<string, string>;
  body?: unknown;
  form?: Record<string, string>;
  timeout?: number;
  responseType?: 'json' | 'text' | 'arraybuffer';
}

export interface DesktopHttpRes {
  status: number;
  headers: Record<string, string>;
  data: unknown;
}

export interface TaoanDesktopBridge {
  platform: string;
  isElectron: boolean;
  minimize: () => Promise<void>;
  toggleMaximize: () => Promise<boolean>;
  isMaximized: () => Promise<boolean>;
  closeToTray: () => Promise<void>;
  quitApp: () => Promise<void>;
  onMaximizedChange: (cb: (max: boolean) => void) => () => void;
  httpRequest: (req: DesktopHttpReq) => Promise<DesktopHttpRes>;
  downloadStream: (opts: {
    url: string;
    dir: string;
    fileName: string;
    headers?: Record<string, string>;
    taskId?: string;
  }) => Promise<{ path: string; size: number; fileUrl: string }>;
  onDownloadProgress: (cb: (data: { taskId?: string; loaded: number; total: number }) => void) => () => void;
  writeFile: (opts: {
    dir: string;
    fileName: string;
    base64?: string;
    text?: string;
  }) => Promise<{ path: string; fileUrl: string }>;
  listDir: (dir: string) => Promise<{ dirPath: string; files: Array<{ name: string; size: number; fileUrl: string }> }>;
  chooseDir: () => Promise<string | null>;
  openDir: (dir: string) => Promise<string>;
  onMediaCommand: (cb: (cmd: 'toggle' | 'next' | 'prev') => void) => () => void;
  toggleDesktopLyrics: () => Promise<{ open: boolean; locked: boolean }>;
  setDesktopLyricsLock: (locked: boolean) => Promise<boolean>;
  updateDesktopLyrics: (payload: { current: string; next?: string; title?: string; artist?: string }) => void;
  onDesktopLyricsState: (cb: (state: { open: boolean; locked: boolean }) => void) => () => void;
}

declare global {
  interface Window {
    taoanDesktop?: TaoanDesktopBridge;
  }
}

export function getDesktopBridge(): TaoanDesktopBridge | null {
  if (typeof window !== 'undefined' && window.taoanDesktop?.isElectron) {
    return window.taoanDesktop;
  }
  return null;
}

export function isDesktopMode(): boolean {
  if (typeof window === 'undefined') return false;
  if (window.taoanDesktop?.isElectron) return true;
  // Allow previewing Desktop layout in browser via ?desktop=1
  return new URLSearchParams(window.location.search).get('desktop') === '1';
}

export function isTvMode(): boolean {
  return import.meta.env.VITE_TV_MODE === '1';
}
