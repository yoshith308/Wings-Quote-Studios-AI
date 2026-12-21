import React, { useEffect, useState } from 'react';
import {
  getCachedLensDropletMap,
  getCachedPanelEdgeMap,
  getCachedSiriBellyMap,
  getCachedSquircleDisplacementMap,
} from '../utils/liquidGlassTokens';

/**
 * Detects whether the active browser engine supports SVG filter references
 * inside CSS `backdrop-filter: url(#ios27-lens-droplet)` (Chromium supports it;
 * Safari & Firefox fall back gracefully via `.no-refraction` on <html>).
 */
function detectBackdropUrlRefractionSupport(): boolean {
  if (typeof window === 'undefined' || typeof CSS === 'undefined' || !CSS.supports) {
    return false;
  }
  const cssOk = CSS.supports('backdrop-filter', 'url(#ios27-lens-droplet) saturate(155%)');
  if (!cssOk) return false;
  const ua = navigator.userAgent || '';
  const isChromium =
    /Chrome|Chromium|Edg|Brave|OPR|CriOS/i.test(ua) && !/Firefox|FxiOS/i.test(ua);
  return isChromium;
}

/**
 * Shared root Apple iOS 27 Liquid Glass SVG optical filter definitions.
 * Every <filter> explicitly specifies `colorInterpolationFilters="sRGB"` so
 * neutral 128/128 center displacement pixels map to exact zero-offset without
 * gamma shift or center distortion.
 *
 * Dedicated iOS 27 Filters:
 * 1. `#ios27-lens-droplet`: 0px blur, crisp uniform convex bezel refraction +
 *    subtle edge-only dispersion (Dock Drag Lens, Toggle thumbs, Slider thumbs).
 * 2. `#ios27-siri-belly`: Deep spherical lower-hemisphere convex lens refraction
 *    + 0.4px optical smoothness (iOS 27 top-center Siri Orb clear belly).
 * 3. `#ios27-panel-edge`: Gentle uniform perimeter glass refraction with flat
 *    neutral center for floating menus, drawers, modals, and glass panels.
 *
 * Preserved legacy/compatible aliases:
 * - `#lg-refract`, `#lg-refract-press`, `#lg-goo`, `#liquid-lens-magnify`, `#liquid-glass-refract`
 */
export const LiquidGlassFilters: React.FC = () => {
  const [mapUri, setMapUri] = useState<string>(() =>
    getCachedSquircleDisplacementMap(256, 96, 0.16)
  );
  const [cardMapUri, setCardMapUri] = useState<string>(() =>
    getCachedSquircleDisplacementMap(320, 224, 0.14)
  );
  const [dropletMapUri, setDropletMapUri] = useState<string>(() =>
    getCachedLensDropletMap(192, 96, 0.2)
  );
  const [siriBellyMapUri, setSiriBellyMapUri] = useState<string>(() =>
    getCachedSiriBellyMap(128, 96)
  );
  const [panelEdgeMapUri, setPanelEdgeMapUri] = useState<string>(() =>
    getCachedPanelEdgeMap(256, 192, 0.14)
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
      const nextDropletMap = getCachedLensDropletMap(192, 96, 0.2);
      const nextBellyMap = getCachedSiriBellyMap(128, 96);
      const nextPanelMap = getCachedPanelEdgeMap(256, 192, 0.14);

      setMapUri(nextPillMap);
      setCardMapUri(nextCardMap);
      setDropletMapUri(nextDropletMap);
      setSiriBellyMapUri(nextBellyMap);
      setPanelEdgeMapUri(nextPanelMap);

      const ready =
        supported &&
        Boolean(nextPillMap && nextCardMap && nextDropletMap && nextBellyMap && nextPanelMap);
      root.classList.toggle('lg-refract-ready', ready);
      root.classList.toggle('ios27-refract-ready', ready);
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
      root.classList.remove('lg-refract-ready', 'ios27-refract-ready');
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
        {/* 1. iOS 27 Crystal-Clear Droplet Lens — 0px blur, uniform convex rim refraction */}
        <filter
          id="ios27-lens-droplet"
          x="0%"
          y="0%"
          width="100%"
          height="100%"
          colorInterpolationFilters="sRGB"
        >
          <feImage href={dropletMapUri || mapUri} result="dropletMap" preserveAspectRatio="none" />
          <feDisplacementMap
            in="SourceGraphic"
            in2="dropletMap"
            scale="16"
            xChannelSelector="R"
            yChannelSelector="G"
            result="dispG"
          />
          <feDisplacementMap
            in="SourceGraphic"
            in2="dropletMap"
            scale="18"
            xChannelSelector="R"
            yChannelSelector="G"
            result="dispB"
          />
          <feDisplacementMap
            in="SourceGraphic"
            in2="dropletMap"
            scale="14"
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

        {/* 2. iOS 27 Siri Orb Spherical Lower-Hemisphere Clear Convex Belly (0.4px blur) */}
        <filter
          id="ios27-siri-belly"
          x="0%"
          y="0%"
          width="100%"
          height="100%"
          colorInterpolationFilters="sRGB"
        >
          <feImage href={siriBellyMapUri || dropletMapUri} result="bellyMap" preserveAspectRatio="none" />
          <feDisplacementMap
            in="SourceGraphic"
            in2="bellyMap"
            scale="24"
            xChannelSelector="R"
            yChannelSelector="G"
            result="bellyRefract"
          />
          <feGaussianBlur in="bellyRefract" stdDeviation="0.4" />
        </filter>

        {/* 3. iOS 27 Uniform Perimeter Panel Glass Refraction (zero center text distortion) */}
        <filter
          id="ios27-panel-edge"
          x="0%"
          y="0%"
          width="100%"
          height="100%"
          colorInterpolationFilters="sRGB"
        >
          <feImage href={panelEdgeMapUri || cardMapUri} result="panelMap" preserveAspectRatio="none" />
          <feDisplacementMap
            in="SourceGraphic"
            in2="panelMap"
            scale="10"
            xChannelSelector="R"
            yChannelSelector="G"
          />
        </filter>

        {/* Squircle Bevel Refraction + Chromatic RGB Dispersion */}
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
            scale="22"
            xChannelSelector="R"
            yChannelSelector="G"
            result="dispG"
          />
          <feDisplacementMap
            in="SourceGraphic"
            in2="map"
            scale="26"
            xChannelSelector="R"
            yChannelSelector="G"
            result="dispB"
          />
          <feDisplacementMap
            in="SourceGraphic"
            in2="map"
            scale="18"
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

        {/* Press-Boosted Refraction (+20% Scale on Pointer Down) */}
        <filter
          id="lg-refract-press"
          x="0%"
          y="0%"
          width="100%"
          height="100%"
          colorInterpolationFilters="sRGB"
        >
          <feImage href={dropletMapUri || mapUri} result="map" preserveAspectRatio="none" />
          <feDisplacementMap
            in="SourceGraphic"
            in2="map"
            scale="26"
            xChannelSelector="R"
            yChannelSelector="G"
            result="dispG"
          />
          <feDisplacementMap
            in="SourceGraphic"
            in2="map"
            scale="31"
            xChannelSelector="R"
            yChannelSelector="G"
            result="dispB"
          />
          <feDisplacementMap
            in="SourceGraphic"
            in2="map"
            scale="21"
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

        {/* Liquid Merging Gooey Filter — Applied ONLY to Shape Layers, NEVER Text */}
        <filter id="lg-goo" colorInterpolationFilters="sRGB">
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
          <feImage href={dropletMapUri || mapUri} result="lensMap" preserveAspectRatio="none" />
          <feDisplacementMap
            in="SourceGraphic"
            in2="lensMap"
            scale="16"
            xChannelSelector="R"
            yChannelSelector="G"
            result="refracted"
          />
          <feColorMatrix in="refracted" type="saturate" values="1.18" />
        </filter>

        <filter
          id="liquid-glass-refract"
          x="0%"
          y="0%"
          width="100%"
          height="100%"
          colorInterpolationFilters="sRGB"
        >
          <feImage href={panelEdgeMapUri || mapUri} result="btnLens" preserveAspectRatio="none" />
          <feDisplacementMap
            in="SourceGraphic"
            in2="btnLens"
            scale="10"
            xChannelSelector="R"
            yChannelSelector="G"
          />
        </filter>
      </defs>
    </svg>
  );
};
