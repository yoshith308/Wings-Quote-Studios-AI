import React, { useEffect, useState } from 'react';
import { getCachedSquircleDisplacementMap } from '../utils/liquidGlassTokens';

/**
 * Detects whether the active browser engine supports SVG filter references
 * inside CSS `backdrop-filter: url(#lg-refract)` (Chromium supports it;
 * Safari & Firefox fall back gracefully via `.no-refraction` on <html>).
 */
function detectBackdropUrlRefractionSupport(): boolean {
  if (typeof window === 'undefined' || typeof CSS === 'undefined' || !CSS.supports) {
    return false;
  }
  const cssOk = CSS.supports('backdrop-filter', 'url(#lg-refract) blur(18px)');
  if (!cssOk) return false;
  // Feature check: Safari/WebKit & Gecko parse url() differently or ignore SVG backdrop filters
  const ua = navigator.userAgent || '';
  const isChromium =
    /Chrome|Chromium|Edg|Brave|OPR|CriOS/i.test(ua) && !/Firefox|FxiOS/i.test(ua);
  return isChromium;
}

/**
 * Shared root SVG filter definitions (PDF Sections 10.3 & 10.4):
 * - `#lg-refract`: Squircle SDF bevel refraction with RGB chromatic dispersion
 *   (dispR=22, dispG=28, dispB=34 recombined via screen blend)
 * - `#lg-refract-press`: +20% refraction boost on active press (26/34/41)
 * - `#lg-goo`: Liquid merging between neighbouring glass shapes (shape layer ONLY)
 * - `#liquid-lens-magnify` & `#liquid-glass-refract`: Legacy aliases preserved
 */
export const LiquidGlassFilters: React.FC = () => {
  const [mapUri, setMapUri] = useState<string>(() =>
    getCachedSquircleDisplacementMap(256, 96, 0.16)
  );
  const [cardMapUri, setCardMapUri] = useState<string>(() =>
    getCachedSquircleDisplacementMap(320, 224, 0.14)
  );

  useEffect(() => {
    const root = document.documentElement;
    const supported = detectBackdropUrlRefractionSupport();
    root.classList.toggle('no-refraction', !supported);

    const updateMaps = () => {
      const vw = Math.max(320, window.innerWidth || 1280);
      const pillW = Math.min(384, Math.max(192, Math.round(vw * 0.25)));
      const nextPillMap = getCachedSquircleDisplacementMap(pillW, 64, 0.18);
      const nextCardMap = getCachedSquircleDisplacementMap(320, 224, 0.15);
      setMapUri(nextPillMap);
      setCardMapUri(nextCardMap);
      root.classList.toggle('lg-refract-ready', supported && Boolean(nextPillMap && nextCardMap));
    };

    updateMaps();

    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(() => updateMaps());
      ro.observe(document.documentElement);
    } else {
      window.addEventListener('resize', updateMaps, { passive: true });
    }

    return () => {
      ro?.disconnect();
      window.removeEventListener('resize', updateMaps);
      root.classList.remove('lg-refract-ready');
    };
  }, []);

  return (
    <svg
      aria-hidden="true"
      focusable="false"
      width="0"
      height="0"
      style={{ position: 'absolute', width: 0, height: 0, pointerEvents: 'none' }}
    >
      <defs>
        {/* iOS 27 Squircle Bevel Refraction + Chromatic RGB Dispersion (PDF Section 10.3) */}
        <filter
          id="lg-refract"
          x="0%"
          y="0%"
          width="100%"
          height="100%"
          colorInterpolationFilters="sRGB"
        >
          <feImage href={cardMapUri || mapUri} result="map" preserveAspectRatio="none" />
          <feDisplacementMap
            in="SourceGraphic"
            in2="map"
            scale="28"
            xChannelSelector="R"
            yChannelSelector="G"
            result="dispG"
          />
          <feDisplacementMap
            in="SourceGraphic"
            in2="map"
            scale="34"
            xChannelSelector="R"
            yChannelSelector="G"
            result="dispB"
          />
          <feDisplacementMap
            in="SourceGraphic"
            in2="map"
            scale="22"
            xChannelSelector="R"
            yChannelSelector="G"
            result="dispR"
          />
          <feColorMatrix
            in="dispR"
            type="matrix"
            values="1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0"
            result="r"
          />
          <feColorMatrix
            in="dispG"
            type="matrix"
            values="0 0 0 0 0  0 1 0 0 0  0 0 0 0 0  0 0 0 1 0"
            result="g"
          />
          <feColorMatrix
            in="dispB"
            type="matrix"
            values="0 0 0 0 0  0 0 0 0 0  0 0 1 0 0  0 0 0 1 0"
            result="b"
          />
          <feBlend in="r" in2="g" mode="screen" result="rg" />
          <feBlend in="rg" in2="b" mode="screen" />
        </filter>

        {/* Press-Boosted Refraction (+20% Scale on Pointer Down — PDF Section 10.7) */}
        <filter
          id="lg-refract-press"
          x="0%"
          y="0%"
          width="100%"
          height="100%"
          colorInterpolationFilters="sRGB"
        >
          <feImage href={mapUri} result="map" preserveAspectRatio="none" />
          <feDisplacementMap
            in="SourceGraphic"
            in2="map"
            scale="34"
            xChannelSelector="R"
            yChannelSelector="G"
            result="dispG"
          />
          <feDisplacementMap
            in="SourceGraphic"
            in2="map"
            scale="41"
            xChannelSelector="R"
            yChannelSelector="G"
            result="dispB"
          />
          <feDisplacementMap
            in="SourceGraphic"
            in2="map"
            scale="26"
            xChannelSelector="R"
            yChannelSelector="G"
            result="dispR"
          />
          <feColorMatrix
            in="dispR"
            type="matrix"
            values="1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0"
            result="r"
          />
          <feColorMatrix
            in="dispG"
            type="matrix"
            values="0 0 0 0 0  0 1 0 0 0  0 0 0 0 0  0 0 0 1 0"
            result="g"
          />
          <feColorMatrix
            in="dispB"
            type="matrix"
            values="0 0 0 0 0  0 0 0 0 0  0 0 1 0 0  0 0 0 1 0"
            result="b"
          />
          <feBlend in="r" in2="g" mode="screen" result="rg" />
          <feBlend in="rg" in2="b" mode="screen" />
        </filter>

        {/* Liquid Merging Gooey Filter — Applied ONLY to Shape Layers, NEVER Text (PDF Section 10.4) */}
        <filter id="lg-goo">
          <feGaussianBlur in="SourceGraphic" stdDeviation="10" result="blur" />
          <feColorMatrix
            in="blur"
            type="matrix"
            values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 22 -9"
            result="goo"
          />
          <feComposite in="SourceGraphic" in2="goo" operator="atop" />
        </filter>

        {/* Capsule/Dock Refraction Filter (compatible alias) */}
        <filter
          id="liquid-lens-magnify"
          x="0%"
          y="0%"
          width="100%"
          height="100%"
          colorInterpolationFilters="sRGB"
        >
          <feImage href={mapUri} result="lensMap" preserveAspectRatio="none" />
          <feDisplacementMap
            in="SourceGraphic"
            in2="lensMap"
            scale="18"
            xChannelSelector="R"
            yChannelSelector="G"
            result="refracted"
          />
          <feColorMatrix in="refracted" type="saturate" values="1.22" />
        </filter>

        <filter
          id="liquid-glass-refract"
          x="0%"
          y="0%"
          width="100%"
          height="100%"
          colorInterpolationFilters="sRGB"
        >
          <feImage href={mapUri} result="btnLens" preserveAspectRatio="none" />
          <feDisplacementMap
            in="SourceGraphic"
            in2="btnLens"
            scale="12"
            xChannelSelector="R"
            yChannelSelector="G"
          />
        </filter>
      </defs>
    </svg>
  );
};
