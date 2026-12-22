import React, { useEffect, useState } from 'react';
import {
  clampGlassRefractionPct,
  DEFAULT_GLASS_REFRACTION_PCT,
  getCachedButtonPillMap,
  getCachedDockGlassMap,
  getCachedLensDropletMap,
  getCachedPanelEdgeMap,
  getCachedSiriBellyMap,
  getCachedSquircleDisplacementMap,
  GLASS_REFRACTION_EVENT,
  GLASS_REFRACTION_STORAGE_KEY,
} from '../utils/liquidGlassTokens';

/**
 * Detects whether the active browser engine supports SVG filter references
 * inside CSS `backdrop-filter: url(#ios27-dock-glass)` (Chromium supports it;
 * Safari & Firefox fall back gracefully via `.no-refraction` on <html>).
 */
function detectBackdropUrlRefractionSupport(): boolean {
  if (typeof window === 'undefined' || typeof CSS === 'undefined' || !CSS.supports) {
    return false;
  }
  const cssOk = CSS.supports('backdrop-filter', 'url(#ios27-dock-glass) saturate(195%)');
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

interface OpticalFilterSpec {
  id: string;
  mapHref: string;
  blurStdDev: number;
  scaleR: number;
  scaleG: number;
  scaleB: number;
  rimStrength: number;
}

/**
 * Renders the exact Apple iOS 27 Clear Liquid Glass 2.0 4-stage SVG optical pipeline:
 * 1. Optional ultra-light frost (`0` for droplet/siri-belly, `0.5` for dock/button, `1.0` for panel)
 * 2. Edge alpha pin (`255`) so Chromium never fades blurred box borders into milky white
 * 3. Alpha-preserving 3-pass RGB chromatic dispersion displacement (`feComposite arithmetic`)
 * 4. 3D specular rim reflection light extracted from the Blue channel of the Snell map
 */
function renderIos27OpticalFilter(spec: OpticalFilterSpec): React.ReactElement {
  const { id, mapHref, blurStdDev, scaleR, scaleG, scaleB, rimStrength } = spec;
  const hasBlur = blurStdDev > 0;
  const dispInput = hasBlur ? 'opaque' : 'SourceGraphic';

  return (
    <filter
      key={id}
      id={id}
      x="0%"
      y="0%"
      width="100%"
      height="100%"
      filterUnits="objectBoundingBox"
      colorInterpolationFilters="sRGB"
    >
      <feImage href={mapHref} result="map" preserveAspectRatio="none" />
      {hasBlur && (
        <>
          {/* 1. Ultra-light frost (0.5 for dock/button, 1.0 for panel) */}
          <feGaussianBlur in="SourceGraphic" stdDeviation={blurStdDev} result="blurred" />
          {/* 2. Pin edge alpha to 1.0 so Chromium never fades blurred box borders to ugly white */}
          <feColorMatrix
            in="blurred"
            type="matrix"
            values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 255 0"
            result="opaque"
          />
        </>
      )}
      {/* 3. Three-pass RGB chromatic dispersion displacement */}
      <feDisplacementMap
        in={dispInput}
        in2="map"
        scale={scaleR}
        xChannelSelector="R"
        yChannelSelector="G"
        result="dispR"
      />
      <feDisplacementMap
        in={dispInput}
        in2="map"
        scale={scaleG}
        xChannelSelector="R"
        yChannelSelector="G"
        result="dispG"
      />
      <feDisplacementMap
        in={dispInput}
        in2="map"
        scale={scaleB}
        xChannelSelector="R"
        yChannelSelector="G"
        result="dispB"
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
      <feComposite in="rgb" in2="dispG" operator="in" result="refracted" />
      {/* 4. Extract 3D specular rim reflection light from Blue channel of map & blend cleanly */}
      <feColorMatrix
        in="map"
        type="matrix"
        values="0 0 1 0 0  0 0 1 0 0  0 0 1 0 0  0 0 0.42 0 0"
        result="rimGlow"
      />
      <feComposite
        in="refracted"
        in2="rimGlow"
        operator="arithmetic"
        k1="0"
        k2="1"
        k3={rimStrength}
        k4="0"
      />
    </filter>
  );
}

/**
 * Shared root Apple iOS 27 Clear Liquid Glass 2.0 SVG Optical Engine.
 * Powered by physically-based Convex Squircle geometry `h(x) = (1 - (1 - x)^4)^(1/4)` +
 * 3D Snell's Law ray projection (`n = 1.52`) + Crystal Full-Dome Siri Orb (`h(r) = sqrt(1 - r^2)`,
 * `n = 1.54`) + Blue-Channel 3D Specular Rim Lighting + Alpha-Pinned 3-Pass RGB Chromatic Dispersion.
 *
 * Dedicated iOS 27 Optical Filters:
 * 1. `#ios27-lens-droplet`: 0px blur, convex squircle Snell bevel + body magnify (R=46, G=50, B=56 base)
 * 2. `#ios27-dock-glass`:   0.5 stdDev frost + alpha-pin (R=32, G=35, B=39 base)
 * 3. `#ios27-button-pill`:  0.5 stdDev frost + alpha-pin (R=24, G=27, B=31 base)
 * 4. `#ios27-panel-glass`:  1.0 stdDev frost + alpha-pin, 0 body distortion (R=20, G=22, B=25 base)
 * 5. `#ios27-siri-belly`:   0px blur, full-dome crystal Siri lens with inward rim sampling (R=-48, G=-52, B=-58 base)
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

  const [dropletMapUri, setDropletMapUri] = useState<string>(() =>
    getCachedLensDropletMap(240, 112, 0.28)
  );
  const [dockMapUri, setDockMapUri] = useState<string>(() => getCachedDockGlassMap(512, 84));
  const [buttonPillMapUri, setButtonPillMapUri] = useState<string>(() =>
    getCachedButtonPillMap(220, 64)
  );
  const [panelMapUri, setPanelMapUri] = useState<string>(() =>
    getCachedPanelEdgeMap(320, 224, 0.14)
  );
  const [siriBellyMapUri, setSiriBellyMapUri] = useState<string>(() =>
    getCachedSiriBellyMap(160, 120)
  );
  const [cardMapUri, setCardMapUri] = useState<string>(() =>
    getCachedSquircleDisplacementMap(320, 224, 0.16)
  );

  useEffect(() => {
    const root = document.documentElement;
    const supported = detectBackdropUrlRefractionSupport();
    root.classList.toggle('no-refraction', !supported);

    const updateMaps = () => {
      const nextDropletMap = getCachedLensDropletMap(240, 112, 0.28);
      const nextDockMap = getCachedDockGlassMap(512, 84);
      const nextButtonMap = getCachedButtonPillMap(220, 64);
      const nextPanelMap = getCachedPanelEdgeMap(320, 224, 0.14);
      const nextBellyMap = getCachedSiriBellyMap(160, 120);
      const nextCardMap = getCachedSquircleDisplacementMap(320, 224, 0.16);

      setDropletMapUri(nextDropletMap);
      setDockMapUri(nextDockMap);
      setButtonPillMapUri(nextButtonMap);
      setPanelMapUri(nextPanelMap);
      setSiriBellyMapUri(nextBellyMap);
      setCardMapUri(nextCardMap);

      const ready =
        supported &&
        Boolean(
          nextDropletMap &&
            nextDockMap &&
            nextButtonMap &&
            nextPanelMap &&
            nextBellyMap &&
            nextCardMap
        );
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

  const dropletR = scaled(46);
  const dropletG = scaled(50);
  const dropletB = scaled(56);

  const dockR = scaled(32);
  const dockG = scaled(35);
  const dockB = scaled(39);

  const btnR = scaled(24);
  const btnG = scaled(27);
  const btnB = scaled(31);

  const panelR = scaled(20);
  const panelG = scaled(22);
  const panelB = scaled(25);

  const bellyR = scaled(48);
  const bellyG = scaled(52);
  const bellyB = scaled(58);

  const pressR = scaled(40);
  const pressG = scaled(44);
  const pressB = scaled(49);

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
        {/* 1. #ios27-lens-droplet — 0px blur, oversized Dock Drag Lens & Toggle/Slider droplets */}
        {renderIos27OpticalFilter({
          id: 'ios27-lens-droplet',
          mapHref: dropletMapUri,
          blurStdDev: 0,
          scaleR: dropletR,
          scaleG: dropletG,
          scaleB: dropletB,
          rimStrength: 0.54,
        })}

        {/* 2. #ios27-dock-glass — 0.5 stdDev frost + alpha-pin, Floating Dock & Top Header */}
        {renderIos27OpticalFilter({
          id: 'ios27-dock-glass',
          mapHref: dockMapUri,
          blurStdDev: 0.5,
          scaleR: dockR,
          scaleG: dockG,
          scaleB: dockB,
          rimStrength: 0.48,
        })}

        {/* 3. #ios27-button-pill — 0.5 stdDev frost + alpha-pin, Buttons, Triggers & Pills */}
        {renderIos27OpticalFilter({
          id: 'ios27-button-pill',
          mapHref: buttonPillMapUri,
          blurStdDev: 0.5,
          scaleR: btnR,
          scaleG: btnG,
          scaleB: btnB,
          rimStrength: 0.46,
        })}

        {/* 4. #ios27-panel-glass — 1.0 stdDev frost + alpha-pin, Panels, Cards, Modals & Menus */}
        {renderIos27OpticalFilter({
          id: 'ios27-panel-glass',
          mapHref: panelMapUri,
          blurStdDev: 1.0,
          scaleR: panelR,
          scaleG: panelG,
          scaleB: panelB,
          rimStrength: 0.4,
        })}

        {/* Compatible alias for #ios27-panel-glass */}
        {renderIos27OpticalFilter({
          id: 'ios27-panel-edge',
          mapHref: panelMapUri,
          blurStdDev: 1.0,
          scaleR: panelR,
          scaleG: panelG,
          scaleB: panelB,
          rimStrength: 0.4,
        })}

        {/* 5. #ios27-siri-belly — 0px blur, full-dome crystal Siri Orb lens (negative scale samples strictly inward) */}
        {renderIos27OpticalFilter({
          id: 'ios27-siri-belly',
          mapHref: siriBellyMapUri || dropletMapUri,
          blurStdDev: 0,
          scaleR: -bellyR,
          scaleG: -bellyG,
          scaleB: -bellyB,
          rimStrength: 0.52,
        })}

        {/* Compatible legacy aliases upgraded to exact Snell's Law + Alpha-Pin pipeline */}
        {renderIos27OpticalFilter({
          id: 'lg-refract',
          mapHref: cardMapUri || panelMapUri,
          blurStdDev: 0.5,
          scaleR: panelR,
          scaleG: panelG,
          scaleB: panelB,
          rimStrength: 0.42,
        })}

        {renderIos27OpticalFilter({
          id: 'lg-refract-press',
          mapHref: dropletMapUri,
          blurStdDev: 0,
          scaleR: pressR,
          scaleG: pressG,
          scaleB: pressB,
          rimStrength: 0.52,
        })}

        {renderIos27OpticalFilter({
          id: 'liquid-lens-magnify',
          mapHref: dropletMapUri,
          blurStdDev: 0,
          scaleR: dropletR,
          scaleG: dropletG,
          scaleB: dropletB,
          rimStrength: 0.5,
        })}

        {renderIos27OpticalFilter({
          id: 'liquid-glass-refract',
          mapHref: buttonPillMapUri,
          blurStdDev: 0.5,
          scaleR: btnR,
          scaleG: btnG,
          scaleB: btnB,
          rimStrength: 0.46,
        })}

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
      </defs>
    </svg>
  );
};
