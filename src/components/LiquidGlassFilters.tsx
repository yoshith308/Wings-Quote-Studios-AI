import React, { useMemo } from 'react';

/**
 * Generates an SVG convex bevel displacement map data URI for authentic
 * Apple-style Liquid Glass optical edge refraction and subtle center lensing
 * inside CSS `backdrop-filter: url(#liquid-lens-magnify)` on Chromium browsers.
 */
function buildLensDisplacementDataUri(): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 64" preserveAspectRatio="none">
    <defs>
      <linearGradient id="rx" x1="0%" y1="0%" x2="100%" y2="0%">
        <stop offset="0%" stop-color="rgb(255,128,128)"/>
        <stop offset="10%" stop-color="rgb(176,128,128)"/>
        <stop offset="50%" stop-color="rgb(128,128,128)"/>
        <stop offset="90%" stop-color="rgb(80,128,128)"/>
        <stop offset="100%" stop-color="rgb(0,128,128)"/>
      </linearGradient>
      <linearGradient id="gy" x1="0%" y1="0%" x2="0%" y2="100%">
        <stop offset="0%" stop-color="rgb(128,255,128)" stop-opacity="1"/>
        <stop offset="22%" stop-color="rgb(128,162,128)" stop-opacity="0.72"/>
        <stop offset="50%" stop-color="rgb(128,128,128)" stop-opacity="0"/>
        <stop offset="78%" stop-color="rgb(128,94,128)" stop-opacity="0.72"/>
        <stop offset="100%" stop-color="rgb(128,0,128)" stop-opacity="1"/>
      </linearGradient>
    </defs>
    <rect width="256" height="64" fill="rgb(128,128,128)"/>
    <rect width="256" height="64" fill="url(#rx)"/>
    <rect width="256" height="64" fill="url(#gy)" style="mix-blend-mode:normal" opacity="0.5"/>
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
        {/* Optical Magnification & Rim Refraction Filter for Floating Dock & Header */}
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
            scale="16"
            xChannelSelector="R"
            yChannelSelector="G"
            result="refracted"
          />
          <feGaussianBlur in="refracted" stdDeviation="0.45" result="softRefract" />
          <feColorMatrix
            in="softRefract"
            type="saturate"
            values="1.28"
          />
        </filter>

        {/* Subtle Organic Fluid Refraction for Buttons & Focused Controls */}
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
            scale="7"
            xChannelSelector="R"
            yChannelSelector="G"
          />
        </filter>
      </defs>
    </svg>
  );
};
