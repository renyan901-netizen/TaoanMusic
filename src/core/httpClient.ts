import { Capacitor, CapacitorCookies, CapacitorHttp, type HttpOptions } from '@capacitor/core';
import { getDesktopBridge } from '../desktop/desktopBridge';

export interface UnifiedHttpRequest {
  url: string;
  method?: 'GET' | 'POST' | 'PUT' | 'DELETE' | 'PROPFIND' | 'MKCOL' | 'HEAD';
  headers?: Record<string, string>;
  body?: unknown;
  form?: Record<string, string>;
  timeout?: number;
  responseType?: 'json' | 'text' | 'arraybuffer';
}

export interface UnifiedHttpResponse {
  status: number;
  headers: Record<string, string>;
  data: unknown;
}

export function isNativePlatform(): boolean {
  return Capacitor.isNativePlatform();
}

export async function getNativeCookiesForUrl(url: string): Promise<string> {
  if (!isNativePlatform()) return '';
  try {
    const res = await CapacitorCookies.getCookies({ url });
    const entries = Object.entries(res || {}).filter(([, v]) => Boolean(v));
    return entries.map(([k, v]) => `${k}=${v}`).join('; ');
  } catch {
    return '';
  }
}

function rewriteUrlForWebDev(url: string): string {
  if (isNativePlatform()) return url;
  if (typeof window === 'undefined') return url;
  if (window.location.hostname !== 'localhost' && window.location.hostname !== '127.0.0.1') {
    return url;
  }
  const map: Array<[string, string]> = [
    ['https://interface3.music.163.com', '/api/wy-interface3'],
    ['https://interface.music.163.com', '/api/wy-interface'],
    ['https://music.163.com', '/api/wy'],
    ['https://u.y.qq.com', '/api/tx'],
    ['https://songsearch.kugou.com', '/api/kg-search'],
    ['http://mobilecdnbj.kugou.com', '/api/kg-rank'],
    ['http://lyrics.kugou.com', '/api/kg-lrc'],
    ['https://lyrics.kugou.com', '/api/kg-lrc'],
    ['http://mobilecdn.kugou.com', '/api/kg'],
  ];
  for (const [origin, prefix] of map) {
    if (url.startsWith(origin)) {
      return url.replace(origin, prefix);
    }
  }
  return url;
}

function normalizeHeaders(raw?: Record<string, unknown>): Record<string, string> {
  const out: Record<string, string> = {};
  if (!raw) return out;
  for (const [k, v] of Object.entries(raw)) {
    out[k.toLowerCase()] = Array.isArray(v) ? v.join(', ') : String(v ?? '');
  }
  return out;
}

function tryParseJson(val: unknown): unknown {
  if (typeof val !== 'string') return val;
  const trimmed = val.trim();
  if (!trimmed) return val;
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    try {
      return JSON.parse(trimmed);
    } catch {
      return val;
    }
  }
  return val;
}

export async function unifiedHttp(req: UnifiedHttpRequest): Promise<UnifiedHttpResponse> {
  const method = (req.method || 'GET').toUpperCase();
  const timeout = req.timeout ?? 14000;
  const headers: Record<string, string> = { ...(req.headers || {}) };

  if (req.form) {
    headers['Content-Type'] = 'application/x-www-form-urlencoded';
  } else if (
    req.body !== undefined &&
    req.body !== null &&
    typeof req.body === 'object' &&
    !headers['Content-Type'] &&
    !headers['content-type']
  ) {
    headers['Content-Type'] = 'application/json';
  }

  // Desktop Electron CORS-free native HTTP bridge (zero impact on Mobile Capacitor)
  const desktop = getDesktopBridge();
  if (desktop && !isNativePlatform()) {
    const res = await desktop.httpRequest({
      url: req.url,
      method,
      headers,
      body: req.body,
      form: req.form,
      timeout,
      responseType: req.responseType,
    });
    if (!res || res.status === 0) {
      throw new Error((res as { error?: string })?.error || 'Desktop HTTP request failed');
    }
    return {
      status: res.status,
      headers: normalizeHeaders(res.headers as Record<string, unknown>),
      data:
        req.responseType === 'text'
          ? typeof res.data === 'string'
            ? res.data
            : JSON.stringify(res.data)
          : tryParseJson(res.data),
    };
  }

  if (isNativePlatform()) {
    // On Android, CapacitorHttpUrlConnection encodes object bodies natively;
    // On iOS, encode application/x-www-form-urlencoded explicitly so base64 '+'/'/'/'=' in weapi/eapi params are NEVER mangled!
    const isIos = Capacitor.getPlatform() === 'ios';
    const nativeData = req.form
      ? isIos
        ? Object.entries(req.form)
            .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`)
            .join('&')
        : req.form
      : req.body;
    const options: HttpOptions = {
      url: req.url,
      method,
      headers,
      data: nativeData,
      responseType: req.responseType === 'arraybuffer' ? 'blob' : req.responseType === 'text' ? 'text' : undefined,
      connectTimeout: timeout,
      readTimeout: timeout,
    };
    const res = await CapacitorHttp.request(options);
    const data =
      req.responseType === 'text'
        ? typeof res.data === 'string'
          ? res.data
          : JSON.stringify(res.data)
        : tryParseJson(res.data);
    return {
      status: res.status,
      headers: normalizeHeaders(res.headers as Record<string, unknown>),
      data,
    };
  }

  // Web fallback with AbortController timeout
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);
  try {
    const targetUrl = rewriteUrlForWebDev(req.url);
    let bodyPayload: BodyInit | undefined;
    if (req.form) {
      bodyPayload = new URLSearchParams(req.form).toString();
    } else if (req.body !== undefined && method !== 'GET' && method !== 'HEAD') {
      if (typeof req.body === 'string' || req.body instanceof URLSearchParams || req.body instanceof FormData) {
        bodyPayload = req.body;
      } else {
        bodyPayload = JSON.stringify(req.body);
        if (!headers['Content-Type'] && !headers['content-type']) {
          headers['Content-Type'] = 'application/json';
        }
      }
    }

    const res = await fetch(targetUrl, {
      method,
      headers,
      body: bodyPayload,
      signal: controller.signal,
    });

    const respHeaders: Record<string, string> = {};
    res.headers.forEach((v, k) => {
      respHeaders[k.toLowerCase()] = v;
    });

    let data: unknown;
    if (req.responseType === 'arraybuffer') {
      data = await res.arrayBuffer();
    } else if (req.responseType === 'text') {
      data = await res.text();
    } else {
      const text = await res.text();
      data = tryParseJson(text);
    }

    return {
      status: res.status,
      headers: respHeaders,
      data,
    };
  } finally {
    clearTimeout(timer);
  }
}
