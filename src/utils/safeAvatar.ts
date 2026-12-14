import { useCallback, useEffect, useRef, useState } from 'react';

const FAILED_AVATAR_STORAGE_KEY = 'wings_failed_avatar_urls_v1';
const MAX_CACHED_FAILED_URLS = 64;

const failedAvatarUrls = new Set<string>();
let storageHydrated = false;

function hydrateFailedAvatarUrls(): void {
  if (storageHydrated) return;
  storageHydrated = true;
  if (typeof window === 'undefined' || !window.sessionStorage) return;
  try {
    const raw = window.sessionStorage.getItem(FAILED_AVATAR_STORAGE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      for (const entry of parsed) {
        if (typeof entry === 'string' && entry.trim()) {
          failedAvatarUrls.add(entry.trim());
        }
      }
    }
  } catch {
    // Ignore storage read errors
  }
}

function persistFailedAvatarUrls(): void {
  if (typeof window === 'undefined' || !window.sessionStorage) return;
  try {
    const list = Array.from(failedAvatarUrls).slice(-MAX_CACHED_FAILED_URLS);
    window.sessionStorage.setItem(FAILED_AVATAR_STORAGE_KEY, JSON.stringify(list));
  } catch {
    // Ignore storage write errors
  }
}

/**
 * Validates avatar image URLs strictly: allows only `https://` or `data:image/` strings,
 * rejecting empty, malformed, relative broken links, or unsafe schemes.
 */
export function sanitizeAvatarUrl(rawUrl: string | null | undefined): string | null {
  if (typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > 4096) return null;
  if (trimmed.startsWith('data:image/')) {
    return trimmed;
  }
  if (trimmed.startsWith('https://')) {
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol === 'https:' && parsed.hostname.includes('.')) {
        return trimmed;
      }
    } catch {
      return null;
    }
  }
  return null;
}

export function isAvatarUrlMarkedFailed(url: string | null | undefined): boolean {
  if (!url) return false;
  hydrateFailedAvatarUrls();
  return failedAvatarUrls.has(url);
}

export function markAvatarUrlFailed(url: string | null | undefined): void {
  if (!url) return;
  hydrateFailedAvatarUrls();
  if (failedAvatarUrls.size >= MAX_CACHED_FAILED_URLS) {
    const oldest = failedAvatarUrls.values().next().value;
    if (oldest) failedAvatarUrls.delete(oldest);
  }
  failedAvatarUrls.add(url);
  persistFailedAvatarUrls();
}

export function resetFailedAvatarCache(): void {
  failedAvatarUrls.clear();
  storageHydrated = false;
  if (typeof window !== 'undefined' && window.sessionStorage) {
    try {
      window.sessionStorage.removeItem(FAILED_AVATAR_STORAGE_KEY);
    } catch {
      // Ignore
    }
  }
}

/**
 * Shared React hook for resilient profile avatars.
 * - Accepts only valid `https://` or `data:image/` URLs.
 * - Remembers failed URLs in module memory & sessionStorage so broken external Google photos
 *   are never re-requested across tab switches or re-renders.
 * - Checks `img.complete && img.naturalWidth === 0` via ref in addition to `onError` so
 *   already-failed cached images immediately fall back to the clean Liquid Glass initials badge.
 */
export function useSafeAvatarUrl(photoUrl: string | null | undefined) {
  const validUrl = sanitizeAvatarUrl(photoUrl);
  const [failed, setFailed] = useState<boolean>(() =>
    validUrl ? isAvatarUrlMarkedFailed(validUrl) : false
  );
  const imgRef = useRef<HTMLImageElement | null>(null);

  useEffect(() => {
    setFailed(validUrl ? isAvatarUrlMarkedFailed(validUrl) : false);
  }, [validUrl]);

  const handleImageError = useCallback(() => {
    if (validUrl) {
      markAvatarUrlFailed(validUrl);
    }
    setFailed(true);
  }, [validUrl]);

  useEffect(() => {
    if (!validUrl || failed) return;
    const img = imgRef.current;
    if (img && img.complete && img.naturalWidth === 0) {
      markAvatarUrlFailed(validUrl);
      setFailed(true);
    }
  }, [validUrl, failed]);

  return {
    safeSrc: validUrl && !failed ? validUrl : null,
    imgRef,
    handleImageError,
  };
}
