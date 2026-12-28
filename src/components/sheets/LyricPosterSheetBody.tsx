import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Capacitor, CapacitorHttp } from '@capacitor/core';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { useShallow } from 'zustand/react/shallow';
import { usePlayerStore } from '../../store/usePlayerStore';
import { loadLyricsForTrack } from '../../core/providers';
import { APP_NAME } from '../../core/presets';
import type { LyricLine } from '../../types/music';

type PosterTheme = 'glass' | 'magazine' | 'vinyl';

const POSTER_W = 1080;
const POSTER_H = 1440;

const POSTER_THEMES: Array<{ id: PosterTheme; label: string }> = [
  { id: 'glass', label: '暗夜液态玻璃' },
  { id: 'magazine', label: '温润杂志浅白' },
  { id: 'vinyl', label: '黑胶唱片风' },
];

async function fetchCoverAsDataUrl(coverUrl?: string): Promise<string | null> {
  if (!coverUrl) return null;
  if (coverUrl.startsWith('data:image/')) return coverUrl;
  if (!/^https?:\/\//i.test(coverUrl)) return null;
  try {
    if (Capacitor.isNativePlatform()) {
      const referer = coverUrl.includes('hdslb.com')
        ? 'https://www.bilibili.com/'
        : coverUrl.includes('gtimg.cn')
        ? 'https://y.qq.com/'
        : coverUrl.includes('126.net')
        ? 'https://music.163.com/'
        : 'https://www.kugou.com/';
      const res = await CapacitorHttp.get({
        url: coverUrl,
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Linux; Android 14; Mobile) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36',
          Referer: referer,
        },
        responseType: 'blob',
        connectTimeout: 6000,
        readTimeout: 10000,
      });
      if (res.status >= 200 && res.status < 300) {
        const ct = String(res.headers?.['content-type'] || res.headers?.['Content-Type'] || 'image/jpeg')
          .split(';')[0]
          .trim();
        const mime = ct.startsWith('image/') ? ct : 'image/jpeg';
        if (typeof res.data === 'string' && res.data.length > 100) {
          return `data:${mime};base64,${res.data}`;
        }
        if (typeof Blob !== 'undefined' && res.data instanceof Blob) {
          return await new Promise<string | null>((resolve) => {
            const reader = new FileReader();
            reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : null);
            reader.onerror = () => resolve(null);
            reader.readAsDataURL(res.data as Blob);
          });
        }
      }
      return null;
    }

    const res = await fetch(coverUrl);
    if (!res.ok) return null;
    const blob = await res.blob();
    return await new Promise<string | null>((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : null);
      reader.onerror = () => resolve(null);
      reader.readAsDataURL(blob);
    });
  } catch {
    return null;
  }
}

function loadImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function drawImageCover(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  x: number,
  y: number,
  w: number,
  h: number
) {
  const iw = img.naturalWidth || img.width || 1;
  const ih = img.naturalHeight || img.height || 1;
  const scale = Math.max(w / iw, h / ih);
  const sw = w / scale;
  const sh = h / scale;
  const sx = (iw - sw) / 2;
  const sy = (ih - sh) / 2;
  ctx.drawImage(img, sx, sy, sw, sh, x, y, w, h);
}

function wrapTextLines(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const clean = text.trim();
  if (!clean) return [];
  const result: string[] = [];
  let current = '';
  for (const ch of Array.from(clean)) {
    const next = current + ch;
    if (ctx.measureText(next).width > maxWidth && current) {
      result.push(current);
      current = ch;
    } else {
      current = next;
    }
  }
  if (current) result.push(current);
  return result;
}

export const LyricPosterSheetBody: React.FC = () => {
  const { currentTrack, currentTime, updateCurrentTrackMeta, showToast } = usePlayerStore(
    useShallow((s) => ({
      currentTrack: s.queue[s.currentIndex] || s.queue[0],
      currentTime: s.currentTime,
      updateCurrentTrackMeta: s.updateCurrentTrackMeta,
      showToast: s.showToast,
    }))
  );

  const [theme, setTheme] = useState<PosterTheme>('glass');
  const [loadingLyrics, setLoadingLyrics] = useState(false);
  const [coverDataUrl, setCoverDataUrl] = useState<string | null>(null);
  const [customPhotoUrl, setCustomPhotoUrl] = useState<string | null>(null);
  const [selectedIndices, setSelectedIndices] = useState<number[]>([]);
  const [saving, setSaving] = useState(false);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const loadedTrackIdRef = useRef<string>('');

  const usableLyrics: LyricLine[] = useMemo(() => {
    return (currentTrack?.lyrics || []).filter((l) => Boolean(l.text && l.text.trim()));
  }, [currentTrack?.lyrics]);

  // Load lyrics if missing on currentTrack
  useEffect(() => {
    if (!currentTrack) return;
    if (loadedTrackIdRef.current === currentTrack.id) return;
    loadedTrackIdRef.current = currentTrack.id;
    setCustomPhotoUrl(null);
    if (!currentTrack.lyrics || !currentTrack.lyrics.length) {
      setLoadingLyrics(true);
      void loadLyricsForTrack(currentTrack)
        .then((lines) => {
          if (lines.length) {
            updateCurrentTrackMeta({ lyrics: lines });
          }
        })
        .catch(() => {})
        .finally(() => setLoadingLyrics(false));
    }
  }, [currentTrack, updateCurrentTrackMeta]);

  // Initialize default 1-2 selected lyric lines near current playback time
  useEffect(() => {
    if (!usableLyrics.length) {
      setSelectedIndices([]);
      return;
    }
    let activeIdx = 0;
    for (let i = 0; i < usableLyrics.length; i += 1) {
      if (usableLyrics[i].t <= currentTime + 0.3) activeIdx = i;
      else break;
    }
    const nextIdx = Math.min(usableLyrics.length - 1, activeIdx + 1);
    const initial = nextIdx !== activeIdx ? [activeIdx, nextIdx] : [activeIdx];
    setSelectedIndices(initial);
    // Only reset when track or lyric list length changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentTrack?.id, usableLyrics.length]);

  // Fetch default cover as CORS-safe data URL
  useEffect(() => {
    let cancelled = false;
    setCoverDataUrl(null);
    if (!currentTrack?.coverUrl) return;
    void fetchCoverAsDataUrl(currentTrack.coverUrl).then((url) => {
      if (!cancelled) setCoverDataUrl(url);
    });
    return () => {
      cancelled = true;
    };
  }, [currentTrack?.id, currentTrack?.coverUrl]);

  const selectedLinesText = useMemo(() => {
    const sorted = [...selectedIndices]
      .filter((i) => i >= 0 && i < usableLyrics.length)
      .sort((a, b) => a - b);
    if (sorted.length) {
      return sorted.map((i) => usableLyrics[i].text.trim());
    }
    return [currentTrack?.title || '音乐无界，此刻留声'];
  }, [selectedIndices, usableLyrics, currentTrack?.title]);

  const activePhotoSrc = customPhotoUrl || coverDataUrl;

  const renderPoster = useCallback(async () => {
    const canvas = canvasRef.current;
    if (!canvas || !currentTrack) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const c1 = currentTrack.colors?.[0] || '#1e3a5f';
    const c2 = currentTrack.colors?.[1] || '#4c1d95';
    const c3 = currentTrack.colors?.[2] || '#0f172a';
    const img = activePhotoSrc ? await loadImage(activePhotoSrc) : null;

    ctx.clearRect(0, 0, POSTER_W, POSTER_H);

    if (theme === 'glass') {
      // Deep atmospheric liquid glass background
      const bgGrad = ctx.createLinearGradient(0, 0, POSTER_W, POSTER_H);
      bgGrad.addColorStop(0, c1);
      bgGrad.addColorStop(0.55, c2);
      bgGrad.addColorStop(1, '#090b12');
      ctx.fillStyle = bgGrad;
      ctx.fillRect(0, 0, POSTER_W, POSTER_H);

      // Soft ambient glow orbs
      const glow1 = ctx.createRadialGradient(220, 240, 20, 220, 240, 520);
      glow1.addColorStop(0, 'rgba(255,255,255,0.22)');
      glow1.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = glow1;
      ctx.fillRect(0, 0, POSTER_W, POSTER_H);

      const glow2 = ctx.createRadialGradient(880, 1200, 40, 880, 1200, 540);
      glow2.addColorStop(0, `${c3}88`);
      glow2.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = glow2;
      ctx.fillRect(0, 0, POSTER_W, POSTER_H);

      // Frosted glass outer card
      const cardX = 76;
      const cardY = 84;
      const cardW = POSTER_W - 152;
      const cardH = POSTER_H - 168;
      ctx.save();
      drawRoundedRectPath(ctx, cardX, cardY, cardW, cardH, 52);
      ctx.fillStyle = 'rgba(14, 18, 28, 0.56)';
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
      ctx.stroke();
      ctx.restore();

      // Cover art inside card
      const imgX = cardX + 56;
      const imgY = cardY + 56;
      const imgW = cardW - 112;
      const imgH = 580;
      ctx.save();
      drawRoundedRectPath(ctx, imgX, imgY, imgW, imgH, 36);
      ctx.clip();
      if (img) {
        drawImageCover(ctx, img, imgX, imgY, imgW, imgH);
      } else {
        const phGrad = ctx.createLinearGradient(imgX, imgY, imgX + imgW, imgY + imgH);
        phGrad.addColorStop(0, c1);
        phGrad.addColorStop(1, c2);
        ctx.fillStyle = phGrad;
        ctx.fillRect(imgX, imgY, imgW, imgH);
      }
      ctx.restore();

      // Quote mark
      ctx.fillStyle = 'rgba(255,255,255,0.28)';
      ctx.font = '700 84px Georgia, serif';
      ctx.fillText('“', imgX, imgY + imgH + 92);

      // Lyrics block
      ctx.fillStyle = 'rgba(255,255,255,0.96)';
      ctx.font = '600 44px -apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", sans-serif';
      let cursorY = imgY + imgH + 148;
      const maxTextW = imgW - 8;
      for (const line of selectedLinesText) {
        const wrapped = wrapTextLines(ctx, line, maxTextW);
        for (const wLine of wrapped) {
          if (cursorY > cardY + cardH - 190) break;
          ctx.fillText(wLine, imgX, cursorY);
          cursorY += 64;
        }
        cursorY += 12;
      }

      // Divider & Track metadata footer
      const footerY = cardY + cardH - 135;
      ctx.strokeStyle = 'rgba(255,255,255,0.16)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(imgX, footerY - 34);
      ctx.lineTo(imgX + imgW, footerY - 34);
      ctx.stroke();

      ctx.fillStyle = 'rgba(255,255,255,0.94)';
      ctx.font = '700 32px -apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", sans-serif';
      const titleLine = wrapTextLines(ctx, currentTrack.title, imgW - 180)[0] || currentTrack.title;
      ctx.fillText(titleLine, imgX, footerY + 12);

      ctx.fillStyle = 'rgba(255,255,255,0.62)';
      ctx.font = '500 26px -apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", sans-serif';
      const artistLine = wrapTextLines(ctx, currentTrack.artist, imgW - 180)[0] || currentTrack.artist;
      ctx.fillText(artistLine, imgX, footerY + 54);

      ctx.textAlign = 'right';
      ctx.fillStyle = 'rgba(255,255,255,0.45)';
      ctx.font = '600 24px -apple-system, BlinkMacSystemFont, sans-serif';
      ctx.fillText(APP_NAME, imgX + imgW, footerY + 38);
      ctx.textAlign = 'left';
    } else if (theme === 'magazine') {
      // Warm editorial porcelain paper
      ctx.fillStyle = '#F6F3EC';
      ctx.fillRect(0, 0, POSTER_W, POSTER_H);

      // Subtle hairline frame
      ctx.strokeStyle = 'rgba(28, 25, 23, 0.14)';
      ctx.lineWidth = 2;
      ctx.strokeRect(56, 56, POSTER_W - 112, POSTER_H - 112);

      // Top editorial header
      ctx.fillStyle = '#78716C';
      ctx.font = '600 22px Georgia, serif';
      ctx.fillText('LYRIC NOTE', 100, 114);
      const today = new Date();
      const dateStr = `${today.getFullYear()}.${String(today.getMonth() + 1).padStart(2, '0')}.${String(today.getDate()).padStart(2, '0')}`;
      ctx.textAlign = 'right';
      ctx.fillText(dateStr, POSTER_W - 100, 114);
      ctx.textAlign = 'left';

      // Cover image
      const imgX = 100;
      const imgY = 148;
      const imgW = POSTER_W - 200;
      const imgH = 620;
      ctx.save();
      drawRoundedRectPath(ctx, imgX, imgY, imgW, imgH, 22);
      ctx.clip();
      if (img) {
        drawImageCover(ctx, img, imgX, imgY, imgW, imgH);
      } else {
        const phGrad = ctx.createLinearGradient(imgX, imgY, imgX + imgW, imgY + imgH);
        phGrad.addColorStop(0, c1);
        phGrad.addColorStop(1, c2);
        ctx.fillStyle = phGrad;
        ctx.fillRect(imgX, imgY, imgW, imgH);
      }
      ctx.restore();

      // Lyrics
      ctx.fillStyle = '#1C1917';
      ctx.font = '600 44px Georgia, "Songti SC", "PingFang SC", "Microsoft YaHei", serif';
      let cursorY = imgY + imgH + 106;
      for (const line of selectedLinesText) {
        const wrapped = wrapTextLines(ctx, line, imgW);
        for (const wLine of wrapped) {
          if (cursorY > POSTER_H - 230) break;
          ctx.fillText(wLine, imgX, cursorY);
          cursorY += 66;
        }
        cursorY += 14;
      }

      // Footer
      const footerY = POSTER_H - 164;
      ctx.strokeStyle = 'rgba(28, 25, 23, 0.16)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(imgX, footerY - 36);
      ctx.lineTo(imgX + imgW, footerY - 36);
      ctx.stroke();

      ctx.fillStyle = '#1C1917';
      ctx.font = '700 30px -apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", sans-serif';
      const titleLine = wrapTextLines(ctx, `《${currentTrack.title}》`, imgW - 190)[0] || currentTrack.title;
      ctx.fillText(titleLine, imgX, footerY + 10);

      ctx.fillStyle = '#78716C';
      ctx.font = '500 25px -apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", sans-serif';
      const artistLine = wrapTextLines(ctx, currentTrack.artist, imgW - 190)[0] || currentTrack.artist;
      ctx.fillText(artistLine, imgX, footerY + 50);

      ctx.textAlign = 'right';
      ctx.fillStyle = '#A8A29E';
      ctx.font = '600 23px Georgia, serif';
      ctx.fillText(APP_NAME, imgX + imgW, footerY + 34);
      ctx.textAlign = 'left';
    } else {
      // Vinyl record edition
      ctx.fillStyle = '#0D0E12';
      ctx.fillRect(0, 0, POSTER_W, POSTER_H);

      const radial = ctx.createRadialGradient(POSTER_W / 2, 430, 80, POSTER_W / 2, 430, 560);
      radial.addColorStop(0, `${c1}66`);
      radial.addColorStop(1, 'rgba(13, 14, 18, 0)');
      ctx.fillStyle = radial;
      ctx.fillRect(0, 0, POSTER_W, POSTER_H);

      // Vinyl outer disc
      const cx = POSTER_W / 2;
      const cy = 430;
      const outerR = 300;
      ctx.save();
      ctx.beginPath();
      ctx.arc(cx, cy, outerR, 0, Math.PI * 2);
      ctx.fillStyle = '#14151A';
      ctx.fill();
      ctx.lineWidth = 4;
      ctx.strokeStyle = 'rgba(255,255,255,0.12)';
      ctx.stroke();

      // Grooves
      for (let r = 215; r < 292; r += 12) {
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        ctx.lineWidth = 1;
        ctx.strokeStyle = 'rgba(255,255,255,0.06)';
        ctx.stroke();
      }

      // Center album cover circle
      const coverR = 196;
      ctx.beginPath();
      ctx.arc(cx, cy, coverR, 0, Math.PI * 2);
      ctx.clip();
      if (img) {
        drawImageCover(ctx, img, cx - coverR, cy - coverR, coverR * 2, coverR * 2);
      } else {
        const phGrad = ctx.createLinearGradient(cx - coverR, cy - coverR, cx + coverR, cy + coverR);
        phGrad.addColorStop(0, c1);
        phGrad.addColorStop(1, c2);
        ctx.fillStyle = phGrad;
        ctx.fillRect(cx - coverR, cy - coverR, coverR * 2, coverR * 2);
      }
      ctx.restore();

      // Spindle hole
      ctx.beginPath();
      ctx.arc(cx, cy, 18, 0, Math.PI * 2);
      ctx.fillStyle = '#0D0E12';
      ctx.fill();
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(255,255,255,0.22)';
      ctx.stroke();

      // Centered lyric typography
      ctx.textAlign = 'center';
      ctx.fillStyle = '#F8FAFC';
      ctx.font = '600 44px -apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", sans-serif';
      let cursorY = 840;
      const maxTextW = POSTER_W - 180;
      for (const line of selectedLinesText) {
        const wrapped = wrapTextLines(ctx, line, maxTextW);
        for (const wLine of wrapped) {
          if (cursorY > POSTER_H - 220) break;
          ctx.fillText(wLine, cx, cursorY);
          cursorY += 66;
        }
        cursorY += 12;
      }

      // Track title & artist centered at bottom
      ctx.fillStyle = 'rgba(251, 191, 36, 0.9)';
      ctx.font = '700 30px -apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", sans-serif';
      ctx.fillText(`${currentTrack.title} · ${currentTrack.artist}`, cx, POSTER_H - 134);

      ctx.fillStyle = 'rgba(255,255,255,0.38)';
      ctx.font = '500 22px -apple-system, BlinkMacSystemFont, sans-serif';
      ctx.fillText(`RECORDED ON ${APP_NAME.toUpperCase()}`, cx, POSTER_H - 86);
      ctx.textAlign = 'left';
    }
  }, [activePhotoSrc, currentTrack, selectedLinesText, theme]);

  useEffect(() => {
    void renderPoster();
  }, [renderPoster]);

  const toggleLine = (idx: number) => {
    setSelectedIndices((prev) => {
      if (prev.includes(idx)) {
        if (prev.length <= 1) return prev;
        return prev.filter((i) => i !== idx);
      }
      if (prev.length >= 4) {
        showToast('最多选择 4 句歌词生成海报');
        return prev;
      }
      return [...prev, idx];
    });
  };

  const handleUploadPhoto = (ev: React.ChangeEvent<HTMLInputElement>) => {
    const file = ev.target.files?.[0];
    ev.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      showToast('请选择图片文件');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setCustomPhotoUrl(reader.result);
        showToast('已替换为自定义海报图片');
      }
    };
    reader.readAsDataURL(file);
  };

  const handleSavePoster = async () => {
    const canvas = canvasRef.current;
    if (!canvas || !currentTrack || saving) return;
    setSaving(true);
    try {
      const dataUrl = canvas.toDataURL('image/png');
      const safeTitle = (currentTrack.title || 'poster').replace(/[\\/:*?"<>|]/g, '_').slice(0, 32);
      const fileName = `${safeTitle}_${Date.now()}.png`;

      if (Capacitor.isNativePlatform()) {
        const base64 = dataUrl.replace(/^data:image\/png;base64,/, '');
        const relPath = `TAMusic/Posters/${fileName}`;
        await Filesystem.writeFile({
          path: relPath,
          data: base64,
          directory: Directory.Documents,
          recursive: true,
        });
        showToast(`海报已保存至 内部存储/Documents/${relPath}`);
      } else {
        const a = document.createElement('a');
        a.href = dataUrl;
        a.download = fileName;
        a.click();
        showToast('高清歌词海报已下载');
      }
    } catch (e) {
      showToast(`保存失败：${e instanceof Error ? e.message : '存储权限受限'}`);
    } finally {
      setSaving(false);
    }
  };

  const handleSharePoster = async () => {
    const canvas = canvasRef.current;
    if (!canvas || !currentTrack || saving) return;
    try {
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
      if (!blob) {
        await handleSavePoster();
        return;
      }
      const file = new File([blob], `${currentTrack.title || 'lyric'}_poster.png`, { type: 'image/png' });
      if (navigator.share && navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({
          title: `${currentTrack.title} - ${currentTrack.artist}`,
          files: [file],
        });
      } else {
        await handleSavePoster();
      }
    } catch {
      // User cancelled share sheet
    }
  };

  return (
    <div className="space-y-3.5 pb-2">
      {/* Live Poster Canvas Preview */}
      <div className="flex flex-col items-center gap-2.5">
        <canvas
          ref={canvasRef}
          width={POSTER_W}
          height={POSTER_H}
          className="w-full max-w-[248px] aspect-[3/4] rounded-[20px] shadow-2xl border border-white/15 bg-black/40"
        />

        {/* Custom Photo Upload Bar */}
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          onChange={handleUploadPhoto}
          className="hidden"
        />
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="px-3.5 py-1.5 rounded-full bg-white/10 hover:bg-white/16 border border-white/18 text-[11.5px] font-semibold text-white/90 tap-spring-sm"
          >
            📷 上传自定义图片
          </button>
          {customPhotoUrl && (
            <button
              type="button"
              onClick={() => {
                setCustomPhotoUrl(null);
                showToast('已恢复歌曲默认封面');
              }}
              className="px-3 py-1.5 rounded-full bg-white/6 border border-white/12 text-[11px] text-white/65 tap-spring-sm"
            >
              恢复封面
            </button>
          )}
        </div>
      </div>

      {/* Theme Switcher */}
      <div className="grid grid-cols-3 gap-1.5">
        {POSTER_THEMES.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTheme(t.id)}
            className={`py-2 rounded-xl text-[11.5px] font-semibold border transition tap-spring-sm ${
              theme === t.id
                ? 'bg-sky-500/28 border-sky-300/60 text-sky-100'
                : 'bg-white/6 border-white/12 text-white/70'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* Lyric Line Picker (1-4 lines) */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between text-[11px] text-white/60 px-1">
          <span>点选金句歌词（已选 {selectedIndices.length}/4 句）</span>
          {loadingLyrics && <span className="text-sky-300">加载歌词中...</span>}
        </div>
        {usableLyrics.length > 0 ? (
          <div className="max-h-[168px] overflow-y-auto no-scrollbar space-y-1.5 pr-0.5">
            {usableLyrics.map((line, idx) => {
              const checked = selectedIndices.includes(idx);
              return (
                <button
                  key={`${line.t}_${idx}`}
                  type="button"
                  onClick={() => toggleLine(idx)}
                  className={`w-full px-3 py-2 rounded-xl text-left text-[12px] border transition flex items-center justify-between gap-2 ${
                    checked
                      ? 'bg-sky-500/22 border-sky-300/55 text-white font-medium'
                      : 'bg-white/5 border-white/10 text-white/70'
                  }`}
                >
                  <span className="truncate">{line.text}</span>
                  <span
                    className={`w-4 h-4 rounded-full text-[10px] flex items-center justify-center shrink-0 ${
                      checked ? 'bg-sky-400 text-slate-950 font-bold' : 'border border-white/25'
                    }`}
                  >
                    {checked ? '✓' : ''}
                  </span>
                </button>
              );
            })}
          </div>
        ) : (
          <div className="p-3 rounded-2xl bg-white/5 border border-white/10 text-[11.5px] text-white/55 text-center">
            {loadingLyrics ? '正在拉取同步歌词...' : '当前曲目暂无同步歌词，将生成唱片封面纪念卡'}
          </div>
        )}
      </div>

      {/* Action Buttons */}
      <div className="flex gap-2 pt-1">
        <button
          type="button"
          disabled={saving}
          onClick={() => void handleSavePoster()}
          className="flex-1 py-3 rounded-2xl bg-sky-500/30 border border-sky-300/55 text-[13px] font-semibold text-white tap-spring disabled:opacity-50"
        >
          {saving ? '生成中...' : '保存高清海报 (PNG)'}
        </button>
        {typeof navigator !== 'undefined' && typeof navigator.share === 'function' && (
          <button
            type="button"
            disabled={saving}
            onClick={() => void handleSharePoster()}
            className="px-4 py-3 rounded-2xl bg-white/10 border border-white/18 text-[13px] font-semibold text-white/90 tap-spring disabled:opacity-50"
          >
            分享
          </button>
        )}
      </div>
    </div>
  );
};
