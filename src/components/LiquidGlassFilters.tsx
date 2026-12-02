import React, { useMemo } from 'react';

/**
 * Generates an SVG convex bevel displacement map data URI for authentic
 * Apple Liquid Glass / Figma Glass Effect optical edge refraction and subtle
 * depth lensing inside CSS `backdrop-filter: url(#liquid-lens-magnify)`.
 */
function buildLensDisplacementDataUri(): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 64" preserveAspectRatio="none">
    <defs>
      <linearGradient id="rx" x1="0%" y1="0%" x2="100%" y2="0%">
        <stop offset="0%" stop-color="rgb(255,128,128)"/>
        <stop offset="8%" stop-color="rgb(186,128,128)"/>
        <stop offset="22%" stop-color="rgb(138,128,128)"/>
        <stop offset="50%" stop-color="rgb(128,128,128)"/>
        <stop offset="78%" stop-color="rgb(118,128,128)"/>
        <stop offset="92%" stop-color="rgb(70,128,128)"/>
        <stop offset="100%" stop-color="rgb(0,128,128)"/>
      </linearGradient>
      <linearGradient id="gy" x1="0%" y1="0%" x2="0%" y2="100%">
        <stop offset="0%" stop-color="rgb(128,255,128)" stop-opacity="1"/>
        <stop offset="18%" stop-color="rgb(128,168,128)" stop-opacity="0.78"/>
        <stop offset="50%" stop-color="rgb(128,128,128)" stop-opacity="0"/>
        <stop offset="82%" stop-color="rgb(128,88,128)" stop-opacity="0.78"/>
        <stop offset="100%" stop-color="rgb(128,0,128)" stop-opacity="1"/>
      </linearGradient>
    </defs>
    <rect width="256" height="64" fill="rgb(128,128,128)"/>
    <rect width="256" height="64" fill="url(#rx)"/>
    <rect width="256" height="64" fill="url(#gy)" opacity="0.52"/>
  </svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

export const LiquidGlassFilters: React.FC = () => {
  const lensUri = useMemo(() => buildLensDisplacementDataUri(), []);

  return (
    <svg
      aria-hidden="true"
      focusable="false"
      width="0"
      height="0"
      style={{ position: 'fixed', width: 0, height: 0, pointerEvents: 'none', opacity: 0 }}
    >
      <defs>
        {/* Optical Magnification, Rim Refraction & Subtle Dispersion Filter for Floating Bars */}
        <filter
          id="liquid-lens-magnify"
          x="-6%"
          y="-10%"
          width="112%"
          height="120%"
          colorInterpolationFilters="sRGB"
        >
          <feImage
            href={lensUri}
            result="lensMap"
            preserveAspectRatio="none"
            x="0"
            y="0"
            width="100%"
            height="100%"
          />
          <feDisplacementMap
            in="SourceGraphic"
            in2="lensMap"
            scale="18"
            xChannelSelector="R"
            yChannelSelector="G"
            result="refracted"
          />
          <feGaussianBlur in="refracted" stdDeviation="0.5" result="softRefract" />
          <feColorMatrix in="softRefract" type="saturate" values="1.26" />
        </filter>

        {/* Subtle Refractive Depth Filter for Floating Menus & Interactive Capsules */}
        <filter
          id="liquid-glass-refract"
          x="-4%"
          y="-4%"
          width="108%"
          height="108%"
          colorInterpolationFilters="sRGB"
        >
          <feImage
            href={lensUri}
            result="btnLens"
            preserveAspectRatio="none"
            x="0"
            y="0"
            width="100%"
            height="100%"
          />
          <feDisplacementMap
            in="SourceGraphic"
            in2="btnLens"
            scale="8"
            xChannelSelector="R"
            yChannelSelector="G"
          />
        </filter>
      </defs>
    </svg>
  );
};
