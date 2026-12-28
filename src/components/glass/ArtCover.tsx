import React, { memo, useEffect, useId, useRef, useState } from 'react';

interface ArtCoverProps {
  colors: [string, string, string?];
  coverUrl?: string;
  seed?: number;
  alt?: string;
  className?: string;
  /** When true, holds the previous decoded image on screen while preloading the next cover to prevent blank/dark flicker on track switch */
  smoothTransition?: boolean;
}

function getCoverFallbackUrl(url: string): string | null {
  if (/\?param=\d+y\d+$/i.test(url)) return url.replace(/\?param=\d+y\d+$/i, '');
  if (/T002R500x500M000/i.test(url)) return url.replace(/T002R500x500M000/i, 'T002R300x300M000');
  if (/y\.gtimg\.cn/i.test(url)) return url.replace(/y\.gtimg\.cn/i, 'y.qq.com');
  return null;
}

export const ArtCover: React.FC<ArtCoverProps> = memo(
  ({
    colors,
    coverUrl,
    seed = 1,
    alt = 'cover',
    className = 'w-full h-full object-cover',
    smoothTransition = false,
  }) => {
  const [imgState, setImgState] = useState<'primary' | 'fallback' | 'failed'>('primary');
  const [retryTick, setRetryTick] = useState(0);
  const [displayedUrl, setDisplayedUrl] = useState<string | undefined>(coverUrl);
  const [prevUrl, setPrevUrl] = useState<string | undefined>(undefined);
  const [fadeIn, setFadeIn] = useState(true);
  const displayedUrlRef = useRef<string | undefined>(coverUrl);
  displayedUrlRef.current = displayedUrl;
  const uid = useId().replace(/:/g, '');
  const [c1, c2, c3 = c1] = colors;

  useEffect(() => {
    setImgState('primary');
  }, [coverUrl]);

  // Smooth preload & crossfade mode: never blank out the previous image while fetching/decoding the new cover
  // NOTE: Do NOT put `displayedUrl` in deps — changing it inside onload would cancel the rAF and leave opacity at 0!
  useEffect(() => {
    if (!smoothTransition) return;
    if (!coverUrl) {
      setDisplayedUrl(undefined);
      setPrevUrl(undefined);
      setFadeIn(true);
      return;
    }
    const currentShown = displayedUrlRef.current;
    if (coverUrl === currentShown) {
      setFadeIn(true);
      return;
    }

    let cancelled = false;
    let rafId = 0;
    const loadCandidate = (url: string, triedFallback: boolean) => {
      const img = new Image();
      img.referrerPolicy = 'no-referrer';
      img.onload = () => {
        if (cancelled) return;
        const commit = () => {
          if (cancelled) return;
          const prev = displayedUrlRef.current;
          if (prev && prev !== url) {
            setPrevUrl(prev);
            setDisplayedUrl(url);
            setFadeIn(false);
            rafId = requestAnimationFrame(() => {
              if (!cancelled) setFadeIn(true);
            });
          } else {
            // First cover load (no previous image): show immediately at full opacity
            setPrevUrl(undefined);
            setDisplayedUrl(url);
            setFadeIn(true);
          }
        };
        if (typeof img.decode === 'function') {
          img.decode().then(commit).catch(commit);
        } else {
          commit();
        }
      };
      img.onerror = () => {
        if (cancelled) return;
        const fb = !triedFallback ? getCoverFallbackUrl(url) : null;
        if (fb) {
          loadCandidate(fb, true);
        } else {
          // Both primary and fallback failed -> clear previous song's cover so we cleanly show this track's gradient
          setPrevUrl(undefined);
          setDisplayedUrl(undefined);
          setFadeIn(true);
        }
      };
      img.src = url;
    };

    loadCandidate(coverUrl, false);
    return () => {
      cancelled = true;
      if (rafId) cancelAnimationFrame(rafId);
    };
  }, [smoothTransition, coverUrl]);

  // Listen to Home Pull-to-Refresh event: ONLY retry covers that failed, never disturb already-loaded images!
  useEffect(() => {
    const onRetry = () => {
      setImgState((cur) => {
        if (cur === 'failed') {
          setRetryTick((n) => n + 1);
          return 'primary';
        }
        return cur;
      });
    };
    window.addEventListener('tamusic:retry-covers', onRetry);
    return () => window.removeEventListener('tamusic:retry-covers', onRetry);
  }, []);

  if (smoothTransition && displayedUrl) {
    return (
      <div className="relative w-full h-full overflow-hidden">
        {prevUrl && prevUrl !== displayedUrl && (
          <img
            src={prevUrl}
            alt=""
            aria-hidden="true"
            referrerPolicy="no-referrer"
            className={`${className} absolute inset-0`}
          />
        )}
        <img
          src={displayedUrl}
          alt={alt}
          referrerPolicy="no-referrer"
          className={`${className} relative ${
            fadeIn ? 'opacity-100 transition-opacity duration-300 ease-out' : 'opacity-0'
          }`}
        />
      </div>
    );
  }

  const baseUrl =
    coverUrl && imgState === 'fallback'
      ? getCoverFallbackUrl(coverUrl) || coverUrl
      : coverUrl;

  const effectiveUrl =
    baseUrl && retryTick > 0
      ? `${baseUrl}${baseUrl.includes('?') ? '&' : '?'}_r=${retryTick}`
      : baseUrl;

  if (effectiveUrl && imgState !== 'failed') {
    return (
      <img
        src={effectiveUrl}
        alt={alt}
        decoding="async"
        referrerPolicy="no-referrer"
        onError={() => {
          if (imgState === 'primary' && coverUrl && getCoverFallbackUrl(coverUrl)) {
            setImgState('fallback');
          } else {
            setImgState('failed');
          }
        }}
        className={className}
      />
    );
  }

  return (
    <svg viewBox="0 0 200 200" className={className} xmlns="http://www.w3.org/2000/svg">
      <defs>
        <linearGradient id={`${uid}_bg`} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor={c1} />
          <stop offset="52%" stopColor={c2} />
          <stop offset="100%" stopColor={c3} />
        </linearGradient>
        <radialGradient id={`${uid}_glow`} cx="30%" cy="22%" r="68%">
          <stop offset="0%" stopColor="#ffffff" stopOpacity="0.58" />
          <stop offset="100%" stopColor="#ffffff" stopOpacity="0" />
        </radialGradient>
      </defs>
      <rect width="200" height="200" fill={`url(#${uid}_bg)`} />
      <circle cx={58 + ((seed * 23) % 84)} cy={52 + ((seed * 19) % 72)} r="74" fill={c3} opacity="0.45" />
      <circle cx={148 - ((seed * 17) % 62)} cy={142 - ((seed * 13) % 52)} r="58" fill="#ffffff" opacity="0.18" />
      <rect width="200" height="200" fill={`url(#${uid}_glow)`} />
      <circle cx="100" cy="100" r="46" fill="none" stroke="rgba(255,255,255,0.28)" strokeWidth="1.5" />
      <circle cx="100" cy="100" r="15" fill="rgba(255,255,255,0.24)" />
    </svg>
  );
  },
  (prev, next) =>
    prev.coverUrl === next.coverUrl &&
    prev.seed === next.seed &&
    prev.alt === next.alt &&
    prev.className === next.className &&
    prev.smoothTransition === next.smoothTransition &&
    prev.colors[0] === next.colors[0] &&
    prev.colors[1] === next.colors[1]
);
ArtCover.displayName = 'ArtCover';
