import React, { useEffect, useState } from 'react';
import {
  clampGlassRefractionPct,
  DEFAULT_GLASS_REFRACTION_PCT,
  getCachedLensDropletMap,
  getCachedPanelEdgeMap,
  getCachedSiriBellyMap,
  getCachedSquircleDisplacementMap,
  GLASS_REFRACTION_EVENT,
  GLASS_REFRACTION_STORAGE_KEY,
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

function readStoredRefractionPct(): number {
  if (typeof window === 'undefined') return DEFAULT_GLASS_REFRACTION_PCT;
  try {
    const raw = window.localStorage.getItem(GLASS_REFRACTION_STORAGE_KEY);
    if (raw !== null && raw !== '') {
      return clampGlassRefractionPct(Number(raw));
    }
  } catch {
    // ignore storage errors
  }
  return DEFAULT_GLASS_REFRACTION_PCT;
}

interface LiquidGlassFiltersProps {
  /** Optical refraction intensity from 0 to 150 (default 100). */
  refractionPct?: number;
}

/**
 * Shared root Apple iOS 27 Liquid Glass 2.0 SVG optical filter definitions.
 * - Every <filter> explicitly specifies `colorInterpolationFilters="sRGB"` so
 *   neutral rgb(128,128,128) center pixels map to exact zero-offset.
 * - Uses alpha-preserving `feComposite operator="arithmetic" k1="0" k2="1" k3="1" k4="0"`
 *   instead of `feBlend mode="screen"` so light backgrounds NEVER wash out into pale fog.
 * - Dynamically scales `<feDisplacementMap scale>` in real time via the Optical Refraction slider (0%–150%).
 *
 * Dedicated iOS 27 Liquid Glass 2.0 Filters:
 * 1. `#ios27-lens-droplet`: 0px blur, steep 28% radial SDF bevel (R=34, G=36, B=38 base).
 * 2. `#ios27-siri-belly`: 0px blur, spherical lower-hemisphere convex lens (scale=42 base).
 * 3. `#ios27-panel-glass` (+ `#ios27-panel-edge` alias): subtle perimeter glass refraction (scale=14 base), 100% neutral center.
 */
export const LiquidGlassFilters: React.FC<LiquidGlassFiltersProps> = ({
  refractionPct: refractionPctProp,
}) => {
  const [liveRefractionPct, setLiveRefractionPct] = useState<number>(() =>
    refractionPctProp !== undefined
      ? clampGlassRefractionPct(refractionPctProp)
      : readStoredRefractionPct()
  );

  useEffect(() => {
    if (refractionPctProp !== undefined) {
      setLiveRefractionPct(clampGlassRefractionPct(refractionPctProp));
    }
  }, [refractionPctProp]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleRefractionEvent = (event: Event) => {
      const detail = (event as CustomEvent<{ refractionPct?: number }>).detail;
      if (detail && typeof detail.refractionPct === 'number') {
        setLiveRefractionPct(clampGlassRefractionPct(detail.refractionPct));
      } else {
        setLiveRefractionPct(readStoredRefractionPct());
      }
    };
    window.addEventListener(GLASS_REFRACTION_EVENT, handleRefractionEvent);
    return () => {
      window.removeEventListener(GLASS_REFRACTION_EVENT, handleRefractionEvent);
    };
  }, []);

  const [mapUri, setMapUri] = useState<string>(() =>
    getCachedSquircleDisplacementMap(256, 96, 0.22)
  );
  const [cardMapUri, setCardMapUri] = useState<string>(() =>
    getCachedSquircleDisplacementMap(320, 224, 0.18)
  );
  const [dropletMapUri, setDropletMapUri] = useState<string>(() =>
    getCachedLensDropletMap(192, 96, 0.28)
  );
  const [siriBellyMapUri, setSiriBellyMapUri] = useState<string>(() =>
    getCachedSiriBellyMap(128, 96)
  );
  const [panelEdgeMapUri, setPanelEdgeMapUri] = useState<string>(() =>
    getCachedPanelEdgeMap(256, 192, 0.18)
  );

  useEffect(() => {
    const root = document.documentElement;
    const supported = detectBackdropUrlRefractionSupport();
    root.classList.toggle('no-refraction', !supported);

    const updateMaps = () => {
      const vw = Math.max(320, window.innerWidth || 1280);
      const pillW = Math.min(384, Math.max(192, Math.round(vw * 0.25)));
      const nextPillMap = getCachedSquircleDisplacementMap(pillW, 64, 0.24);
      const nextCardMap = getCachedSquircleDisplacementMap(320, 224, 0.18);
      const nextDropletMap = getCachedLensDropletMap(192, 96, 0.28);
      const nextBellyMap = getCachedSiriBellyMap(128, 96);
      const nextPanelMap = getCachedPanelEdgeMap(256, 192, 0.18);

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

  const factor = liveRefractionPct / 100;
  const scaled = (base: number) => Math.max(0, Math.round(base * factor));

  // Exact iOS 27 base scales at 100% refraction (multiplied dynamically across 0..1.5x)
  const dropletR = scaled(34);
  const dropletG = scaled(36);
  const dropletB = scaled(38);
  const siriBellyScale = scaled(42);
  const panelGlassScale = scaled(14);
  const refractR = scaled(18);
  const refractG = scaled(20);
  const refractB = scaled(22);
  const pressR = scaled(32);
  const pressG = scaled(35);
  const pressB = scaled(38);

  return (
    <svg
      aria-hidden="true"
      focusable="false"
      width="0"
      height="0"
      data-refraction-pct={liveRefractionPct}
      style={{ position: 'absolute', width: 0, height: 0, pointerEvents: 'none' }}
    >
      <defs>
        {/* 1. iOS 27 Liquid Glass 2.0 Crystal-Clear Droplet Lens — 0px blur, strong edge refraction */}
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
            scale={dropletG}
            xChannelSelector="R"
            yChannelSelector="G"
            result="dispG"
          />
          <feDisplacementMap
            in="SourceGraphic"
            in2="dropletMap"
            scale={dropletB}
            xChannelSelector="R"
            yChannelSelector="G"
            result="dispB"
          />
          <feDisplacementMap
            in="SourceGraphic"
            in2="dropletMap"
            scale={dropletR}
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
          <feComposite
            in="r"
            in2="g"
            operator="arithmetic"
            k1="0"
            k2="1"
            k3="1"
            k4="0"
            result="rg"
          />
          <feComposite
            in="rg"
            in2="b"
            operator="arithmetic"
            k1="0"
            k2="1"
            k3="1"
            k4="0"
            result="rgb"
          />
          <feComposite in="rgb" in2="dispG" operator="in" />
        </filter>

        {/* 2. iOS 27 Siri Orb Spherical Lower-Hemisphere Clear Convex Belly — 0px blur, scale 42 base */}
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
            scale={siriBellyScale}
            xChannelSelector="R"
            yChannelSelector="G"
          />
        </filter>

        {/* 3. iOS 27 Uniform Perimeter Panel Glass Refraction — scale=14 base, 100% neutral center */}
        <filter
          id="ios27-panel-glass"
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
            scale={panelGlassScale}
            xChannelSelector="R"
            yChannelSelector="G"
          />
        </filter>

        {/* Compatible alias for #ios27-panel-glass */}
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
            scale={panelGlassScale}
            xChannelSelector="R"
            yChannelSelector="G"
          />
        </filter>

        {/* Squircle Bevel Refraction + Alpha-Preserving RGB Dispersion */}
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
            scale={refractG}
            xChannelSelector="R"
            yChannelSelector="G"
            result="dispG"
          />
          <feDisplacementMap
            in="SourceGraphic"
            in2="map"
            scale={refractB}
            xChannelSelector="R"
            yChannelSelector="G"
            result="dispB"
          />
          <feDisplacementMap
            in="SourceGraphic"
            in2="map"
            scale={refractR}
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
          <feComposite
            in="r"
            in2="g"
            operator="arithmetic"
            k1="0"
            k2="1"
            k3="1"
            k4="0"
            result="rg"
          />
          <feComposite
            in="rg"
            in2="b"
            operator="arithmetic"
            k1="0"
            k2="1"
            k3="1"
            k4="0"
            result="rgb"
          />
          <feComposite in="rgb" in2="dispG" operator="in" />
        </filter>

        {/* Press-Boosted Refraction (Pointer Down) */}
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
            scale={pressG}
            xChannelSelector="R"
            yChannelSelector="G"
            result="dispG"
          />
          <feDisplacementMap
            in="SourceGraphic"
            in2="map"
            scale={pressB}
            xChannelSelector="R"
            yChannelSelector="G"
            result="dispB"
          />
          <feDisplacementMap
            in="SourceGraphic"
            in2="map"
            scale={pressR}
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
          <feComposite
            in="r"
            in2="g"
            operator="arithmetic"
            k1="0"
            k2="1"
            k3="1"
            k4="0"
            result="rg"
          />
          <feComposite
            in="rg"
            in2="b"
            operator="arithmetic"
            k1="0"
            k2="1"
            k3="1"
            k4="0"
            result="rgb"
          />
          <feComposite in="rgb" in2="dispG" operator="in" />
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
            scale={dropletG}
            xChannelSelector="R"
            yChannelSelector="G"
            result="refracted"
          />
          <feColorMatrix in="refracted" type="saturate" values="1.16" />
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
            scale={panelGlassScale}
            xChannelSelector="R"
            yChannelSelector="G"
          />
        </filter>
      </defs>
    </svg>
  );
};
