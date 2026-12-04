import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import {
  Camera,
  RotateCw,
  ShoppingCart,
  Layers,
  ShieldCheck,
  SlidersHorizontal,
  ChevronDown,
  ChevronUp,
  Hand,
  Sparkles,
  Eye,
  Image as ImageIcon,
  Box,
} from 'lucide-react';
import { formatMoney } from '../utils/calculations';
import { LiquidToggleSwitch } from './LiquidToggleSwitch';
import type { CurrencyCode } from '../types';

export type GloveTypeId =
  | 'cotton_knitted'
  | 'open_finger_cotton'
  | 'open_finger_nylon'
  | 'dot_glove_nylon'
  | 'dot_glove_cotton'
  | 'grey_cotton_knitted'
  | 'nylon_knitted';

type CameraPresetId = 'hero' | 'palm' | 'back' | 'tips' | 'cuff';
type PricingUnitMode = 'pair' | 'unit';
type ViewMode = '3d' | 'photo';

export interface GloveModelSpec {
  id: GloveTypeId;
  sku: string;
  name: string;
  shortLabel: string;
  category: string;
  subtitle: string;
  unitPriceLkr: number;
  weight: string;
  material: string;
  enRating: string;
  referenceImage: string;
  defaultBaseHex: string;
  defaultHemHex: string;
  weaveStyle: 'cotton-coarse' | 'cotton-heather' | 'nylon-fine' | 'interlock-black';
  openFinger: boolean;
  hasDots: boolean;
  dotColorHex?: string;
  dotRadius?: number;
  hasDippedTips?: boolean;
  dippedTipColorHex?: string;
  baseRoughness: number;
  baseSheen: number;
  swatchHex: string;
  swatchAccentHex: string;
}

const GLOVE_MODELS: GloveModelSpec[] = [
  {
    id: 'dot_glove_cotton',
    sku: 'WNG-CDT-WBY',
    name: 'White Cotton Blue-Dot Glove (Yellow Hem)',
    shortLabel: 'White Cotton Blue-Dot',
    category: 'PVC Dot Grip Gloves',
    subtitle: 'Heavy 7G cotton knit with royal-blue PVC dots, blue-dipped fingertips & yellow overlock hem',
    unitPriceLkr: 145,
    weight: '68g / pair',
    material: '7G Heavy Cotton + Royal-Blue PVC Dots',
    enRating: 'EN 388: 2242X',
    referenceImage: '/assets/aistudio/dot_glove_cotton_6094bd5a.jpg',
    defaultBaseHex: '#f3f1ea',
    defaultHemHex: '#eab308',
    weaveStyle: 'cotton-coarse',
    openFinger: false,
    hasDots: true,
    dotColorHex: '#1d4ed8',
    dotRadius: 0.032,
    hasDippedTips: true,
    dippedTipColorHex: '#1d4ed8',
    baseRoughness: 0.9,
    baseSheen: 0.34,
    swatchHex: '#f3f1ea',
    swatchAccentHex: '#1d4ed8',
  },
  {
    id: 'cotton_knitted',
    sku: 'WNG-CK-10W',
    name: 'White Cotton Knitted Glove (Blue Hem)',
    shortLabel: 'White Cotton Knit',
    category: 'Knitted Cotton Gloves',
    subtitle: '10-Gauge breathable natural cotton knit with bright cyan-blue overlock wrist hem',
    unitPriceLkr: 95,
    weight: '55g / pair',
    material: '100% Natural 10G Cotton Yarn',
    enRating: 'EN 388: 1141X',
    referenceImage: '/assets/aistudio/cotton_knitted_a071752c.webp',
    defaultBaseHex: '#f2f0e9',
    defaultHemHex: '#0284c7',
    weaveStyle: 'cotton-coarse',
    openFinger: false,
    hasDots: false,
    baseRoughness: 0.91,
    baseSheen: 0.34,
    swatchHex: '#f2f0e9',
    swatchAccentHex: '#0284c7',
  },
  {
    id: 'open_finger_cotton',
    sku: 'WNG-OFC-BLK',
    name: 'Black Open-Finger Cotton Glove',
    shortLabel: 'Black Open-Finger Cotton',
    category: 'Open-Finger Precision Gloves',
    subtitle: 'Cut-tip jet-black cotton-spandex knit with rolled finger hems & ribbed wrist cuff',
    unitPriceLkr: 135,
    weight: '42g / pair',
    material: 'Combed Cotton-Elastane Interlock',
    enRating: 'EN 388: 1121X',
    referenceImage: '/assets/aistudio/open_finger_cotton_99f7ab5f.jpg',
    defaultBaseHex: '#1b1e24',
    defaultHemHex: '#12151a',
    weaveStyle: 'interlock-black',
    openFinger: true,
    hasDots: false,
    baseRoughness: 0.88,
    baseSheen: 0.28,
    swatchHex: '#1b1e24',
    swatchAccentHex: '#475569',
  },
  {
    id: 'open_finger_nylon',
    sku: 'WNG-OFN-WHT',
    name: 'White Open-Finger Nylon Glove',
    shortLabel: 'White Open-Finger Nylon',
    category: 'Open-Finger Precision Gloves',
    subtitle: '13-Gauge lint-free open-fingertip seamless nylon liner with sky-blue overlock cuff',
    unitPriceLkr: 148,
    weight: '34g / pair',
    material: '13G Seamless Filament Nylon',
    enRating: 'ESD / Tactile Grade',
    referenceImage: '/assets/aistudio/open_finger_nylon_2a95a942.jpg',
    defaultBaseHex: '#f7f8fb',
    defaultHemHex: '#60a5fa',
    weaveStyle: 'nylon-fine',
    openFinger: true,
    hasDots: false,
    baseRoughness: 0.76,
    baseSheen: 0.46,
    swatchHex: '#f7f8fb',
    swatchAccentHex: '#60a5fa',
  },
  {
    id: 'dot_glove_nylon',
    sku: 'WNG-NDT-BW',
    name: 'Black Nylon White-Dot PVC Glove',
    shortLabel: 'Black Nylon White-Dot',
    category: 'PVC Dot Grip Gloves',
    subtitle: 'Sleek 13G black nylon shell with full-palm & 5-finger high-density white PVC grip dots',
    unitPriceLkr: 165,
    weight: '48g / pair',
    material: '13G Black Nylon + White PVC Micro-Dots',
    enRating: 'EN 388: 2131X',
    referenceImage: '/assets/aistudio/dot_glove_nylon_f0b508a4.jpg',
    defaultBaseHex: '#181b21',
    defaultHemHex: '#12141a',
    weaveStyle: 'interlock-black',
    openFinger: false,
    hasDots: true,
    dotColorHex: '#f8fafc',
    dotRadius: 0.028,
    baseRoughness: 0.82,
    baseSheen: 0.32,
    swatchHex: '#181b21',
    swatchAccentHex: '#f8fafc',
  },
  {
    id: 'grey_cotton_knitted',
    sku: 'WNG-FT601-GRY',
    name: 'Grey Heavy-Duty Cotton Knitted Glove (FT-601)',
    shortLabel: 'Grey Cotton Knit',
    category: 'Knitted Cotton Gloves',
    subtitle: 'Industrial heathered charcoal-grey 7G cotton-poly yarn with crisp white overlock cuff',
    unitPriceLkr: 112,
    weight: '64g / pair',
    material: '7G Recycled Cotton-Polyester Blend',
    enRating: 'EN 388: 2142X',
    referenceImage: '/assets/aistudio/FT-601_602_603_611_613_615_1_38a2dfaa.jpg',
    defaultBaseHex: '#7b8088',
    defaultHemHex: '#f1f5f9',
    weaveStyle: 'cotton-heather',
    openFinger: false,
    hasDots: false,
    baseRoughness: 0.92,
    baseSheen: 0.28,
    swatchHex: '#7b8088',
    swatchAccentHex: '#f1f5f9',
  },
  {
    id: 'nylon_knitted',
    sku: 'WNG-NK-13W',
    name: 'White 13G Nylon Knitted Precision Glove',
    shortLabel: 'White 13G Nylon',
    category: 'Precision Nylon Gloves',
    subtitle: 'Ultra-smooth lint-free 13G white precision assembly nylon with espresso-brown cuff hem',
    unitPriceLkr: 128,
    weight: '32g / pair',
    material: '100% Continuous Filament 13G Nylon',
    enRating: 'EN 388: 2131X · Lint-Free',
    referenceImage: '/assets/aistudio/nylon_knitted_6b36cadf.png',
    defaultBaseHex: '#fafcff',
    defaultHemHex: '#5c3a21',
    weaveStyle: 'nylon-fine',
    openFinger: false,
    hasDots: false,
    baseRoughness: 0.74,
    baseSheen: 0.5,
    swatchHex: '#fafcff',
    swatchAccentHex: '#5c3a21',
  },
];

const CAMERA_PRESETS: Record<
  CameraPresetId,
  { label: string; pos: [number, number, number]; target: [number, number, number] }
> = {
  hero: { label: 'Hero 3/4', pos: [2.25, 0.95, 9.7], target: [0, 0.14, 0] },
  palm: { label: 'Palm & Grip', pos: [0.0, 0.5, 9.2], target: [0, 0.16, 0] },
  back: { label: 'Back Weave', pos: [0.0, 0.55, -9.2], target: [0, 0.16, 0] },
  tips: { label: 'Fingertips', pos: [0.45, 2.55, 5.4], target: [0, 1.38, 0] },
  cuff: { label: 'Wrist Hem', pos: [0.95, -0.3, 5.3], target: [0, -0.68, 0] },
};

const CUSTOM_TINT_SWATCHES = [
  { name: 'Original', hex: '' },
  { name: 'Natural Cream', hex: '#f2f0e9' },
  { name: 'Pure White', hex: '#fafcff' },
  { name: 'Charcoal Grey', hex: '#7b8088' },
  { name: 'Jet Black', hex: '#1b1e24' },
  { name: 'Wings Navy', hex: '#1e3a5f' },
  { name: 'Safety Hi-Vis', hex: '#eab308' },
];

// Scratch vectors outside render loop to guarantee zero per-frame GC allocation
const _camTargetPos = new THREE.Vector3();
const _camTargetLook = new THREE.Vector3();

function detectSoftwareWebGL(): boolean {
  try {
    const probe = document.createElement('canvas');
    const gl = probe.getContext('webgl2') || probe.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

function finalizeNormalMappedGeometry(geo: THREE.BufferGeometry): THREE.BufferGeometry {
  geo.computeVertexNormals();
  if (geo.index && geo.attributes.uv) {
    try {
      geo.computeTangents();
    } catch {
      // Safe fallback when degenerate pole vertices exist
    }
  }
  return geo;
}

/**
 * Converts a grayscale heightfield canvas into a true tangent-space RGB normal map via Sobel filter.
 */
function heightToNormalMap(heightCanvas: HTMLCanvasElement, strength: number): HTMLCanvasElement {
  const w = heightCanvas.width;
  const h = heightCanvas.height;
  const hCtx = heightCanvas.getContext('2d')!;
  const src = hCtx.getImageData(0, 0, w, h).data;

  const outCanvas = document.createElement('canvas');
  outCanvas.width = w;
  outCanvas.height = h;
  const oCtx = outCanvas.getContext('2d')!;
  const dst = oCtx.createImageData(w, h);
  const out = dst.data;

  const sample = (x: number, y: number) => {
    const wx = ((x % w) + w) % w;
    const wy = ((y % h) + h) % h;
    return src[(wy * w + wx) * 4] / 255;
  };

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const tl = sample(x - 1, y - 1);
      const t = sample(x, y - 1);
      const tr = sample(x + 1, y - 1);
      const l = sample(x - 1, y);
      const r = sample(x + 1, y);
      const bl = sample(x - 1, y + 1);
      const b = sample(x, y + 1);
      const br = sample(x + 1, y + 1);

      const dx = (tr + 2 * r + br - (tl + 2 * l + bl)) * strength;
      const dy = (bl + 2 * b + br - (tl + 2 * t + tr)) * strength;
      const dz = 1.0;
      const invLen = 1 / Math.sqrt(dx * dx + dy * dy + dz * dz);

      const idx = (y * w + x) * 4;
      out[idx] = Math.round((-dx * invLen * 0.5 + 0.5) * 255);
      out[idx + 1] = Math.round((-dy * invLen * 0.5 + 0.5) * 255);
      out[idx + 2] = Math.round((dz * invLen * 0.5 + 0.5) * 255);
      out[idx + 3] = 255;
    }
  }
  oCtx.putImageData(dst, 0, 0);
  return outCanvas;
}

/**
 * Generates high-detail 512px procedural stockinette V-loop knitted yarn PBR textures
 * (Albedo sRGB, Tangent-Space Normal Map, and Per-Yarn Roughness Map).
 */
function createKnitPbrTextureSet(
  style: GloveModelSpec['weaveStyle'],
  baseHex: string,
  maxAnisotropy: number
): {
  map: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
} {
  const size = 512;
  const diffCanvas = document.createElement('canvas');
  diffCanvas.width = size;
  diffCanvas.height = size;
  const dCtx = diffCanvas.getContext('2d')!;

  const heightCanvas = document.createElement('canvas');
  heightCanvas.width = size;
  heightCanvas.height = size;
  const hCtx = heightCanvas.getContext('2d')!;

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = size;
  roughCanvas.height = size;
  const rCtx = roughCanvas.getContext('2d')!;

  const baseColor = new THREE.Color(baseHex);
  const rBase = Math.round(baseColor.r * 255);
  const gBase = Math.round(baseColor.g * 255);
  const bBase = Math.round(baseColor.b * 255);

  dCtx.fillStyle = `rgb(${Math.max(0, rBase - 34)},${Math.max(0, gBase - 34)},${Math.max(0, bBase - 32)})`;
  dCtx.fillRect(0, 0, size, size);
  hCtx.fillStyle = '#242424';
  hCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = style === 'nylon-fine' ? '#c8c8c8' : '#ebebeb';
  rCtx.fillRect(0, 0, size, size);

  const colStep = style === 'nylon-fine' ? 8 : style === 'interlock-black' ? 10 : 12;
  const rowStep = style === 'nylon-fine' ? 9 : style === 'interlock-black' ? 11 : 14;
  const strandW = style === 'nylon-fine' ? 2.2 : style === 'interlock-black' ? 2.7 : 3.4;

  let seed = style.length * 1337 + rBase * 17 + gBase * 11;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };

  for (let y = -rowStep; y < size + rowStep; y += rowStep) {
    for (let x = 0; x < size; x += colStep) {
      const heatherVar =
        style === 'cotton-heather'
          ? rand() < 0.24
            ? -48
            : rand() > 0.78
            ? 34
            : (rand() - 0.5) * 26
          : (rand() - 0.5) * 18;

      const rr = Math.min(255, Math.max(0, Math.round(rBase + heatherVar)));
      const gg = Math.min(255, Math.max(0, Math.round(gBase + heatherVar)));
      const bb = Math.min(255, Math.max(0, Math.round(bBase + heatherVar)));

      const cx = x + colStep * 0.5;
      const topY = y + 1.4;
      const botY = y + rowStep * 1.06;

      // Left leg of V-loop stockinette stitch
      dCtx.strokeStyle = `rgb(${rr},${gg},${bb})`;
      dCtx.lineWidth = strandW;
      dCtx.lineCap = 'round';
      dCtx.beginPath();
      dCtx.moveTo(x + 1.6, topY);
      dCtx.quadraticCurveTo(x + colStep * 0.22, y + rowStep * 0.62, cx - 0.8, botY);
      dCtx.stroke();

      // Right leg of V-loop (subtle yarn twist shading)
      dCtx.strokeStyle = `rgb(${Math.max(0, rr - 18)},${Math.max(0, gg - 18)},${Math.max(0, bb - 16)})`;
      dCtx.beginPath();
      dCtx.moveTo(x + colStep - 1.6, topY);
      dCtx.quadraticCurveTo(x + colStep * 0.78, y + rowStep * 0.62, cx + 0.8, botY);
      dCtx.stroke();

      // Fine fiber specular crest highlight along ply twist
      dCtx.strokeStyle = `rgba(${Math.min(255, rr + 24)},${Math.min(255, gg + 24)},${Math.min(255, bb + 24)},0.42)`;
      dCtx.lineWidth = 1.05;
      dCtx.beginPath();
      dCtx.moveTo(x + 2.2, topY + 1);
      dCtx.lineTo(cx - 1.1, botY - 1.4);
      dCtx.stroke();

      // Heightfield stitch ridges
      hCtx.strokeStyle = '#f2f2f2';
      hCtx.lineWidth = strandW;
      hCtx.lineCap = 'round';
      hCtx.beginPath();
      hCtx.moveTo(x + 1.6, topY);
      hCtx.quadraticCurveTo(x + colStep * 0.22, y + rowStep * 0.62, cx - 0.8, botY);
      hCtx.stroke();

      hCtx.strokeStyle = '#dfdfdf';
      hCtx.beginPath();
      hCtx.moveTo(x + colStep - 1.6, topY);
      hCtx.quadraticCurveTo(x + colStep * 0.78, y + rowStep * 0.62, cx + 0.8, botY);
      hCtx.stroke();

      // Deep stitch valley cavity for crisp ambient self-shadowing
      hCtx.fillStyle = '#0c0c0c';
      hCtx.beginPath();
      hCtx.arc(cx, y + rowStep * 0.45, colStep * 0.16, 0, Math.PI * 2);
      hCtx.fill();

      // Roughness variation (raised yarns slightly smoother than recessed valleys)
      rCtx.strokeStyle = style === 'nylon-fine' ? '#989898' : '#cfcfcf';
      rCtx.lineWidth = strandW * 0.85;
      rCtx.beginPath();
      rCtx.moveTo(x + 1.6, topY);
      rCtx.lineTo(cx - 0.8, botY);
      rCtx.stroke();
    }
  }

  const normalCanvas = heightToNormalMap(heightCanvas, style === 'nylon-fine' ? 3.2 : 4.6);

  const map = new THREE.CanvasTexture(diffCanvas);
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(3.8, 4.4);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = maxAnisotropy;

  const normalMap = new THREE.CanvasTexture(normalCanvas);
  normalMap.wrapS = THREE.RepeatWrapping;
  normalMap.wrapT = THREE.RepeatWrapping;
  normalMap.repeat.set(3.8, 4.4);
  normalMap.anisotropy = maxAnisotropy;

  const roughnessMap = new THREE.CanvasTexture(roughCanvas);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.repeat.set(3.8, 4.4);
  roughnessMap.anisotropy = maxAnisotropy;

  return { map, normalMap, roughnessMap };
}

/**
 * Generates helical whipped-thread overlock wrist hem texture + normal map.
 */
function createOverlockHemTextureSet(
  hemHex: string,
  maxAnisotropy: number
): { map: THREE.CanvasTexture; normalMap: THREE.CanvasTexture } {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;

  const h = document.createElement('canvas');
  h.width = size;
  h.height = size;
  const hCtx = h.getContext('2d')!;

  const col = new THREE.Color(hemHex);
  const r = Math.round(col.r * 255);
  const g = Math.round(col.g * 255);
  const b = Math.round(col.b * 255);

  ctx.fillStyle = `rgb(${Math.max(0, r - 24)},${Math.max(0, g - 24)},${Math.max(0, b - 24)})`;
  ctx.fillRect(0, 0, size, size);
  hCtx.fillStyle = '#303030';
  hCtx.fillRect(0, 0, size, size);

  const step = 8;
  for (let x = -size; x < size * 2; x += step) {
    ctx.strokeStyle = `rgb(${Math.min(255, r + 14)},${Math.min(255, g + 14)},${Math.min(255, b + 14)})`;
    ctx.lineWidth = 4.2;
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x + 22, size);
    ctx.stroke();

    ctx.strokeStyle = `rgba(255,255,255,0.28)`;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(x + 1, 0);
    ctx.lineTo(x + 23, size);
    ctx.stroke();

    hCtx.strokeStyle = '#f0f0f0';
    hCtx.lineWidth = 4.0;
    hCtx.beginPath();
    hCtx.moveTo(x, 0);
    hCtx.lineTo(x + 22, size);
    hCtx.stroke();
  }

  const normalCanvas = heightToNormalMap(h, 3.2);
  const map = new THREE.CanvasTexture(c);
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(6, 1);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = maxAnisotropy;

  const normalMap = new THREE.CanvasTexture(normalCanvas);
  normalMap.wrapS = THREE.RepeatWrapping;
  normalMap.wrapT = THREE.RepeatWrapping;
  normalMap.repeat.set(6, 1);
  normalMap.anisotropy = maxAnisotropy;

  return { map, normalMap };
}

/**
 * Seamless indexed anatomical lofted knitted palm BufferGeometry with natural dorsal dome,
 * subtle palmar concave arch, thumb muscle swell, and clean cylindrical UVs.
 */
function createAnatomicalPalmGeo(): THREE.BufferGeometry {
  const rings = 28;
  const segs = 40;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let iy = 0; iy <= rings; iy++) {
    const v = iy / rings;
    const y = -0.82 + v * 1.72; // [-0.82, 0.90]

    // Anatomical width taper from wrist through metacarpals to knuckle arch
    const wristTap = Math.sin(v * Math.PI);
    const rx =
      0.56 +
      0.24 * Math.pow(wristTap, 0.58) +
      0.06 * Math.sin((v - 0.2) * Math.PI * 1.35) -
      (v > 0.88 ? Math.pow((v - 0.88) / 0.12, 2) * 0.14 : 0);

    // Thickness profile (slight fullness at palm pad & knuckles)
    const rzBase =
      0.22 +
      0.08 * Math.sin(v * Math.PI) -
      (v > 0.88 ? Math.pow((v - 0.88) / 0.12, 2) * 0.06 : 0);

    for (let ix = 0; ix <= segs; ix++) {
      const u = ix / segs;
      const theta = u * Math.PI * 2;
      const cosT = Math.cos(theta);
      const sinT = Math.sin(theta);

      // Super-elliptical cross section for realistic flattened knitted hand silhouette
      const signC = Math.sign(cosT);
      const signS = Math.sign(sinT);
      let x = signC * Math.pow(Math.abs(cosT), 0.78) * rx;
      let z = signS * Math.pow(Math.abs(sinT), 0.88) * rzBase;

      // Subtle thenar eminence (thumb-side palm fullness) & slight dorsal arch
      const thenar =
        Math.exp(-Math.pow((v - 0.36) / 0.24, 2)) *
        Math.max(0, -cosT) *
        (sinT > 0 ? 0.085 : 0.03);
      z += sinT >= 0 ? thenar : -thenar * 0.35;

      // Gentle ergonomic palmar cup across X
      const cup = -0.045 * (1 - cosT * cosT) * Math.sin(v * Math.PI);
      z += cup;

      // Smooth closed cap near knuckle line
      if (v > 0.94) {
        const capFactor = (v - 0.94) / 0.06;
        z *= 1 - capFactor * 0.22;
      }

      // Asymmetric thumb-side flare near mid-lower palm
      if (cosT < 0) {
        x -= 0.06 * Math.exp(-Math.pow((v - 0.34) / 0.22, 2)) * Math.abs(cosT);
      }

      positions.push(x, y, z);
      uvs.push(u * 1.4, v * 1.35);
    }
  }

  const stride = segs + 1;
  for (let iy = 0; iy < rings; iy++) {
    for (let ix = 0; ix < segs; ix++) {
      const a = iy * stride + ix;
      const b = a + 1;
      const c = a + stride;
      const d = c + 1;
      indices.push(a, c, b);
      indices.push(b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  return finalizeNormalMappedGeometry(geo);
}

/**
 * Closed-base ergonomic finger LatheGeometry (proximal cap sealed so zero dark slits appear!).
 */
function createAnatomicalFingerGeo(
  length: number,
  rBase: number,
  rTip: number,
  openTip: boolean
): THREE.BufferGeometry {
  const points: THREE.Vector2[] = [];

  if (!openTip) {
    // Seal proximal root cap smoothly inside the palm
    points.push(new THREE.Vector2(0.002, -0.09 * length));
    points.push(new THREE.Vector2(rBase * 0.92, -0.04 * length));
  } else {
    points.push(new THREE.Vector2(rBase * 0.94, -0.05 * length));
  }

  const steps = 16;
  const bodyLen = openTip ? length : length - rTip * 0.92;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const y = t * bodyLen;
    // Slight realistic joint undulation & smooth taper
    const knuckle = 1 + 0.045 * Math.sin(t * Math.PI * 2.2) * (1 - t * 0.5);
    const r = THREE.MathUtils.lerp(rBase, rTip, Math.pow(t, 0.85)) * knuckle;
    points.push(new THREE.Vector2(r, y));
  }

  if (!openTip) {
    // Organic rounded fingertip dome
    const domeSteps = 8;
    for (let i = 1; i <= domeSteps; i++) {
      const a = (i / domeSteps) * (Math.PI / 2);
      const r = Math.max(0.002, Math.cos(a) * rTip);
      const y = bodyLen + Math.sin(a) * rTip * 1.04;
      points.push(new THREE.Vector2(r, y));
    }
  }

  const geo = new THREE.LatheGeometry(points, 24);
  // Subtle natural finger slight palmar flattening
  geo.scale(1.0, 1.0, 0.91);
  return finalizeNormalMappedGeometry(geo);
}

/**
 * Sculpted closed teardrop ellipsoid thumb gusset that bridges thumb root cleanly into the palm
 * with zero exposed open rims.
 */
function createThumbGussetGeo(): THREE.BufferGeometry {
  const geo = new THREE.SphereGeometry(0.24, 22, 18);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const t = (y + 0.24) / 0.48;
    const sx = 1.24 - 0.16 * t;
    const sy = 1.52;
    const sz = 0.84;
    pos.setXYZ(i, x * sx, y * sy, z * sz);
  }
  pos.needsUpdate = true;
  return finalizeNormalMappedGeometry(geo);
}

/**
 * Conformed dipped-coating fingertip shell hugging the finger dome seamlessly.
 */
function createConformedDipTipGeo(length: number, rTip: number): THREE.BufferGeometry {
  const points: THREE.Vector2[] = [];
  const startY = length - rTip * 2.15;
  const bodyEndY = length - rTip * 0.92;
  const rShell = rTip * 1.032;

  points.push(new THREE.Vector2(rShell * 1.01, startY));
  points.push(new THREE.Vector2(rShell * 1.015, THREE.MathUtils.lerp(startY, bodyEndY, 0.5)));
  points.push(new THREE.Vector2(rShell, bodyEndY));

  const domeSteps = 8;
  for (let i = 1; i <= domeSteps; i++) {
    const a = (i / domeSteps) * (Math.PI / 2);
    const r = Math.max(0.002, Math.cos(a) * rShell);
    const y = bodyEndY + Math.sin(a) * rShell * 1.04;
    points.push(new THREE.Vector2(r, y));
  }

  const geo = new THREE.LatheGeometry(points, 24);
  geo.scale(1.0, 1.0, 0.915);
  return finalizeNormalMappedGeometry(geo);
}

/**
 * Physical 3D sinusoidal fluted ribbed elastic wrist cuff geometry.
 */
function createPhysicalRibbedCuffGeo(): THREE.BufferGeometry {
  const height = 0.64;
  const rings = 18;
  const segs = 64;
  const ribs = 26;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let iy = 0; iy <= rings; iy++) {
    const v = iy / rings;
    const y = -0.82 - v * height;
    const rxBase = THREE.MathUtils.lerp(0.55, 0.46, Math.pow(v, 0.72));
    const rzBase = THREE.MathUtils.lerp(0.24, 0.21, v);
    const ribAmp = 0.015 * Math.sin(v * Math.PI * 0.9 + 0.15);

    for (let ix = 0; ix <= segs; ix++) {
      const u = ix / segs;
      const theta = u * Math.PI * 2;
      const flute = Math.sin(theta * ribs) * ribAmp;
      const cosT = Math.cos(theta);
      const sinT = Math.sin(theta);

      const x = Math.sign(cosT) * Math.pow(Math.abs(cosT), 0.84) * (rxBase + flute);
      const z = Math.sign(sinT) * Math.pow(Math.abs(sinT), 0.9) * (rzBase + flute * 0.85);
      positions.push(x, y, z);
      uvs.push(u * 2.2, v);
    }
  }

  const stride = segs + 1;
  for (let iy = 0; iy < rings; iy++) {
    for (let ix = 0; ix < segs; ix++) {
      const a = iy * stride + ix;
      const b = a + 1;
      const c = a + stride;
      const d = c + 1;
      indices.push(a, b, c);
      indices.push(b, d, c);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  return finalizeNormalMappedGeometry(geo);
}

/**
 * Conformed oval whipped-overlock wrist hem ring sitting flush along bottom cuff edge.
 */
function createOverlockHemRingGeo(): THREE.BufferGeometry {
  const pts: THREE.Vector3[] = [];
  const steps = 48;
  for (let i = 0; i < steps; i++) {
    const theta = (i / steps) * Math.PI * 2;
    const cosT = Math.cos(theta);
    const sinT = Math.sin(theta);
    const x = Math.sign(cosT) * Math.pow(Math.abs(cosT), 0.84) * 0.468;
    const z = Math.sign(sinT) * Math.pow(Math.abs(sinT), 0.9) * 0.218;
    pts.push(new THREE.Vector3(x, -1.465, z));
  }
  const curve = new THREE.CatmullRomCurve3(pts, true);
  const geo = new THREE.TubeGeometry(curve, 64, 0.038, 12, true);
  return finalizeNormalMappedGeometry(geo);
}

function buildSingleGloveAssembly(params: {
  spec: GloveModelSpec;
  shellMat: THREE.MeshPhysicalMaterial;
  cuffMat: THREE.MeshStandardMaterial;
  hemMat: THREE.MeshStandardMaterial;
  innerCavityMat: THREE.MeshStandardMaterial;
  mannequinMat: THREE.MeshStandardMaterial;
  dotMat?: THREE.MeshStandardMaterial;
  dipTipMat?: THREE.MeshPhysicalMaterial;
  showMannequinTips: boolean;
  mirrorX?: boolean;
}): {
  root: THREE.Group;
  gripGroup: THREE.Group;
  cuffGroup: THREE.Group;
} {
  const {
    spec,
    shellMat,
    cuffMat,
    hemMat,
    innerCavityMat,
    mannequinMat,
    dotMat,
    dipTipMat,
    showMannequinTips,
    mirrorX = false,
  } = params;

  const root = new THREE.Group();
  if (mirrorX) {
    root.scale.x = -1;
  }

  const shellGroup = new THREE.Group();
  const gripGroup = new THREE.Group();
  const cuffGroup = new THREE.Group();
  root.add(shellGroup, gripGroup, cuffGroup);

  // 1. Seamless Anatomical Lofted Knitted Palm
  const palmMesh = new THREE.Mesh(createAnatomicalPalmGeo(), shellMat);
  palmMesh.castShadow = true;
  palmMesh.receiveShadow = true;
  shellGroup.add(palmMesh);

  // 2. Sculpted Seamless Thumb Gusset Bridge
  const gussetMesh = new THREE.Mesh(createThumbGussetGeo(), shellMat);
  gussetMesh.position.set(-0.62, -0.14, 0.055);
  gussetMesh.rotation.z = 0.44;
  gussetMesh.castShadow = true;
  gussetMesh.receiveShadow = true;
  shellGroup.add(gussetMesh);

  // 3. Interdigital Web Fillets between fingers (broadened for seamless single-piece knit)
  const webPositions = [
    { x: -0.37, y: 0.78, r: 0.165 },
    { x: 0.0, y: 0.81, r: 0.17 },
    { x: 0.37, y: 0.73, r: 0.155 },
  ];
  for (const w of webPositions) {
    const webGeo = new THREE.SphereGeometry(w.r, 14, 10);
    webGeo.scale(1.22, 0.92, 0.86);
    const web = new THREE.Mesh(webGeo, shellMat);
    web.position.set(w.x, w.y, 0.0);
    shellGroup.add(web);
  }

  // 4. Anatomical Fingers seated deeply into palm knuckle crest
  const fingerSpecs = [
    { name: 'index', x: -0.54, y: 0.74, fullLen: 1.12, openLen: 0.6, rBot: 0.184, rTop: 0.14, tiltZ: 0.068 },
    { name: 'middle', x: -0.18, y: 0.81, fullLen: 1.26, openLen: 0.66, rBot: 0.19, rTop: 0.144, tiltZ: 0.014 },
    { name: 'ring', x: 0.185, y: 0.77, fullLen: 1.16, openLen: 0.62, rBot: 0.184, rTop: 0.138, tiltZ: -0.032 },
    { name: 'pinky', x: 0.53, y: 0.64, fullLen: 0.92, openLen: 0.48, rBot: 0.164, rTop: 0.122, tiltZ: -0.092 },
  ];

  const dotTransforms: Array<{ pos: THREE.Vector3; rotX: number; rotY: number; rotZ: number; scale: number }> = [];

  for (const f of fingerSpecs) {
    const fGroup = new THREE.Group();
    fGroup.position.set(f.x, f.y, 0.01);
    fGroup.rotation.z = f.tiltZ;
    fGroup.rotation.x = 0.055; // Subtle natural relaxed finger curl

    if (spec.openFinger) {
      const sleeveGeo = createAnatomicalFingerGeo(f.openLen, f.rBot, f.rTop, true);
      const sleeve = new THREE.Mesh(sleeveGeo, shellMat);
      sleeve.castShadow = true;
      sleeve.receiveShadow = true;
      fGroup.add(sleeve);

      const innerGeo = new THREE.CylinderGeometry(f.rTop * 0.88, f.rBot * 0.88, f.openLen * 0.94, 16, 1, true);
      const innerMesh = new THREE.Mesh(innerGeo, innerCavityMat);
      innerMesh.position.y = f.openLen * 0.48;
      fGroup.add(innerMesh);

      const cutHemGeo = new THREE.TorusGeometry(f.rTop * 0.98, 0.022, 10, 24);
      const cutHem = new THREE.Mesh(cutHemGeo, shellMat);
      cutHem.rotation.x = Math.PI / 2;
      cutHem.scale.set(1, 0.91, 1);
      cutHem.position.y = f.openLen;
      fGroup.add(cutHem);

      if (showMannequinTips) {
        const exposeLen = f.fullLen - f.openLen + 0.06;
        const tipFormGeo = new THREE.CapsuleGeometry(
          f.rTop * 0.82,
          Math.max(0.14, exposeLen - f.rTop * 1.4),
          10,
          18
        );
        const tipForm = new THREE.Mesh(tipFormGeo, mannequinMat);
        tipForm.position.y = f.openLen + exposeLen * 0.42;
        tipForm.castShadow = true;
        fGroup.add(tipForm);
      }
    } else {
      const fingerGeo = createAnatomicalFingerGeo(f.fullLen, f.rBot, f.rTop, false);
      const finger = new THREE.Mesh(fingerGeo, shellMat);
      finger.castShadow = true;
      finger.receiveShadow = true;
      fGroup.add(finger);

      if (spec.hasDippedTips && dipTipMat) {
        const dipGeo = createConformedDipTipGeo(f.fullLen, f.rTop);
        const dipMesh = new THREE.Mesh(dipGeo, dipTipMat);
        dipMesh.castShadow = true;
        const holder = new THREE.Group();
        holder.position.copy(fGroup.position);
        holder.rotation.copy(fGroup.rotation);
        holder.add(dipMesh);
        gripGroup.add(holder);
      }

      if (spec.hasDots && dotMat) {
        const rows = spec.id === 'dot_glove_nylon' ? 6 : 5;
        const fQuat = new THREE.Quaternion().setFromEuler(fGroup.rotation);
        const maxDotY = spec.hasDippedTips ? f.fullLen - f.rTop * 2.4 : f.fullLen - 0.28;
        for (let r = 0; r < rows; r++) {
          const t = r / Math.max(1, rows - 1);
          const yLocal = 0.1 + t * Math.max(0.25, maxDotY - 0.1);
          const radAtY = THREE.MathUtils.lerp(f.rBot, f.rTop, t * 0.82) * 0.92;
          const cols = r === rows - 1 ? 2 : 3;
          for (let c = 0; c < cols; c++) {
            const xOff = (c - (cols - 1) / 2) * 0.084;
            const zCurve = Math.sqrt(Math.max(0.01, radAtY * radAtY - xOff * xOff)) + 0.008;
            const worldPos = new THREE.Vector3(xOff, yLocal, zCurve)
              .applyQuaternion(fQuat)
              .add(fGroup.position);
            dotTransforms.push({ pos: worldPos, rotX: 0.055, rotY: 0, rotZ: f.tiltZ, scale: 0.9 });
          }
        }
      }
    }

    shellGroup.add(fGroup);
  }

  // 5. Ergonomic Sculpted Thumb
  const thumbGroup = new THREE.Group();
  thumbGroup.position.set(-0.76, -0.04, 0.1);
  thumbGroup.rotation.z = 0.66;
  thumbGroup.rotation.x = 0.15;

  if (spec.openFinger) {
    const tLen = 0.44;
    const tSleeve = new THREE.Mesh(createAnatomicalFingerGeo(tLen, 0.195, 0.16, true), shellMat);
    tSleeve.castShadow = true;
    thumbGroup.add(tSleeve);

    const tInner = new THREE.Mesh(
      new THREE.CylinderGeometry(0.142, 0.175, tLen * 0.94, 14, 1, true),
      innerCavityMat
    );
    tInner.position.y = tLen * 0.48;
    thumbGroup.add(tInner);

    const tHem = new THREE.Mesh(new THREE.TorusGeometry(0.158, 0.022, 10, 22), shellMat);
    tHem.rotation.x = Math.PI / 2;
    tHem.scale.set(1, 0.91, 1);
    tHem.position.y = tLen;
    thumbGroup.add(tHem);

    if (showMannequinTips) {
      const tTip = new THREE.Mesh(new THREE.CapsuleGeometry(0.138, 0.24, 10, 16), mannequinMat);
      tTip.position.y = tLen + 0.18;
      tTip.castShadow = true;
      thumbGroup.add(tTip);
    }
  } else {
    const thumbLen = 0.88;
    const thumbFull = new THREE.Mesh(
      createAnatomicalFingerGeo(thumbLen, 0.195, 0.156, false),
      shellMat
    );
    thumbFull.castShadow = true;
    thumbFull.receiveShadow = true;
    thumbGroup.add(thumbFull);

    if (spec.hasDippedTips && dipTipMat) {
      const tDipHolder = new THREE.Group();
      tDipHolder.position.copy(thumbGroup.position);
      tDipHolder.rotation.copy(thumbGroup.rotation);
      const tDip = new THREE.Mesh(createConformedDipTipGeo(thumbLen, 0.156), dipTipMat);
      tDip.castShadow = true;
      tDipHolder.add(tDip);
      gripGroup.add(tDipHolder);
    }

    if (spec.hasDots && dotMat) {
      const tQuat = new THREE.Quaternion().setFromEuler(thumbGroup.rotation);
      for (let r = 0; r < 4; r++) {
        const yL = 0.14 + r * 0.135;
        for (let c = -1; c <= 1; c++) {
          const xL = c * 0.08;
          const zL = 0.165 - Math.abs(c) * 0.022;
          const p = new THREE.Vector3(xL, yL, zL).applyQuaternion(tQuat).add(thumbGroup.position);
          dotTransforms.push({ pos: p, rotX: 0.15, rotY: 0, rotZ: 0.66, scale: 0.88 });
        }
      }
    }
  }
  shellGroup.add(thumbGroup);

  // 6. Instanced Conformed PVC Grip Dots across Palm & Fingers
  if (spec.hasDots && dotMat) {
    const dense = spec.id === 'dot_glove_nylon';
    const xStep = dense ? 0.125 : 0.15;
    const yStep = dense ? 0.125 : 0.148;
    let rowIdx = 0;
    for (let y = -0.62; y <= 0.72; y += yStep) {
      const stagger = (rowIdx % 2) * (xStep * 0.5);
      const v = (y + 0.82) / 1.72;
      const halfSpan = y < -0.35 ? 0.46 : y > 0.56 ? 0.54 : 0.62;
      for (let x = -halfSpan + stagger; x <= halfSpan; x += xStep) {
        if (x < -0.62 || x > 0.62) continue;
        const normX = Math.min(0.95, Math.abs(x) / Math.max(0.45, halfSpan + 0.14));
        const sinT = Math.sqrt(Math.max(0.12, 1 - normX * normX));
        const rzAtY = 0.22 + 0.08 * Math.sin(v * Math.PI);
        const thenar =
          x < 0 ? Math.exp(-Math.pow((v - 0.36) / 0.24, 2)) * normX * 0.07 : 0;
        const cup = -0.042 * (1 - normX * normX) * Math.sin(v * Math.PI);
        const zPalm = Math.pow(sinT, 0.88) * rzAtY + thenar + cup + 0.006;
        dotTransforms.push({
          pos: new THREE.Vector3(x, y, zPalm),
          rotX: 0,
          rotY: 0,
          rotZ: 0,
          scale: 1,
        });
      }
      rowIdx++;
    }

    const dotGeo = new THREE.SphereGeometry(spec.dotRadius || 0.031, 10, 8);
    dotGeo.scale(1.0, 1.0, 0.48);
    const instDots = new THREE.InstancedMesh(dotGeo, dotMat, dotTransforms.length);
    const dummy = new THREE.Object3D();
    for (let i = 0; i < dotTransforms.length; i++) {
      const d = dotTransforms[i];
      dummy.position.copy(d.pos);
      dummy.rotation.set(d.rotX, d.rotY, d.rotZ);
      dummy.scale.setScalar(d.scale);
      dummy.updateMatrix();
      instDots.setMatrixAt(i, dummy.matrix);
    }
    instDots.instanceMatrix.needsUpdate = true;
    instDots.computeBoundingSphere();
    instDots.castShadow = true;
    gripGroup.add(instDots);
  }

  // 7. Physical 3D Fluted Elastic Ribbed Wrist Cuff + Dark Inner Opening + Helical Overlock Hem
  const cuffMesh = new THREE.Mesh(createPhysicalRibbedCuffGeo(), cuffMat);
  cuffMesh.castShadow = true;
  cuffMesh.receiveShadow = true;
  cuffGroup.add(cuffMesh);

  const wristCavityGeo = new THREE.CylinderGeometry(0.43, 0.41, 0.44, 24, 1, true);
  wristCavityGeo.scale(1.0, 1.0, 0.46);
  const wristCavity = new THREE.Mesh(wristCavityGeo, innerCavityMat);
  wristCavity.position.y = -1.24;
  cuffGroup.add(wristCavity);

  const hemRing = new THREE.Mesh(createOverlockHemRingGeo(), hemMat);
  hemRing.castShadow = true;
  cuffGroup.add(hemRing);

  return { root, gripGroup, cuffGroup };
}

interface Studio3DViewProps {
  currency: CurrencyCode;
  exchangeRate: number;
  onAddConfiguredToQuote: (configured: {
    name: string;
    sku: string;
    unitPriceLkr: number;
    description: string;
    quantity: number;
    unit?: string;
    imageDataUrl?: string;
  }) => void;
}

export const Studio3DView: React.FC<Studio3DViewProps> = ({
  currency,
  exchangeRate,
  onAddConfiguredToQuote,
}) => {
  const mountRef = useRef<HTMLDivElement>(null);
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const sceneRef = useRef<THREE.Scene | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const controlsRef = useRef<OrbitControls | null>(null);
  const gloveContainerRef = useRef<THREE.Group | null>(null);
  const gripGroupsRef = useRef<THREE.Group[]>([]);
  const cuffGroupsRef = useRef<THREE.Group[]>([]);
  const requestRenderRef = useRef<() => void>(() => {});
  const isSoftwareGlRef = useRef<boolean>(false);

  const activeCamTargetRef = useRef<{
    pos: [number, number, number];
    target: [number, number, number];
    animating: boolean;
  }>({
    pos: CAMERA_PRESETS.hero.pos,
    target: CAMERA_PRESETS.hero.target,
    animating: false,
  });

  const explodeTargetRef = useRef<number>(0);
  const explodeCurrentRef = useRef<number>(0);
  const autoRotateRef = useRef<boolean>(false);

  const [selectedId, setSelectedId] = useState<GloveTypeId>('dot_glove_cotton');
  const [customBaseHex, setCustomBaseHex] = useState<string>('');
  const [pairMode, setPairMode] = useState<boolean>(false);
  const [explodeAmount, setExplodeAmount] = useState<number>(0);
  const [showMannequinTips, setShowMannequinTips] = useState<boolean>(true);
  const [autoRotate, setAutoRotate] = useState<boolean>(false);
  const [activeCam, setActiveCam] = useState<CameraPresetId>('hero');
  const [panelOpen, setPanelOpen] = useState<boolean>(true);
  const [viewMode, setViewMode] = useState<ViewMode>('3d');
  const [pricingUnitMode, setPricingUnitMode] = useState<PricingUnitMode>('pair');
  const [customPriceOverridesLkr, setCustomPriceOverridesLkr] = useState<
    Partial<Record<GloveTypeId, number>>
  >({});
  const [snapshotFlash, setSnapshotFlash] = useState<boolean>(false);
  const [webglReady, setWebglReady] = useState<boolean>(false);

  const activeSpec = GLOVE_MODELS.find((m) => m.id === selectedId) || GLOVE_MODELS[0];
  const effectivePairPriceLkr =
    customPriceOverridesLkr[activeSpec.id] ?? activeSpec.unitPriceLkr;
  const displayedUnitPriceLkr =
    pricingUnitMode === 'pair' ? effectivePairPriceLkr : effectivePairPriceLkr / 2;

  useEffect(() => {
    autoRotateRef.current = autoRotate;
    if (controlsRef.current && !isSoftwareGlRef.current) {
      controlsRef.current.autoRotate = autoRotate;
    }
    requestRenderRef.current();
  }, [autoRotate]);

  useEffect(() => {
    explodeTargetRef.current = explodeAmount;
    requestRenderRef.current();
  }, [explodeAmount]);

  // Mount WebGLRenderer + RoomEnvironment + 3-Point Studio Lighting ONCE
  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = detectSoftwareWebGL();
    isSoftwareGlRef.current = isSoftwareGl;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#c9d6e5');
    scene.fog = new THREE.Fog('#c9d6e5', 16, 30);
    sceneRef.current = scene;

    const width = container.clientWidth || 960;
    const height = container.clientHeight || 620;

    const camera = new THREE.PerspectiveCamera(34, width / height, 0.1, 100);
    camera.position.set(...CAMERA_PRESETS.hero.pos);
    cameraRef.current = camera;

    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      preserveDrawingBuffer: true,
      powerPreference: 'high-performance',
    });
    renderer.setSize(width, height);
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 0.92;
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    rendererRef.current = renderer;

    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const envTex = pmremGenerator.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;
    pmremGenerator.dispose();

    // Sculpted commercial studio 3-point lighting with raking key contrast so white knit weave pops
    const hemiLight = new THREE.HemisphereLight('#e9f2fc', '#90a6bf', 0.56);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight('#fff4e4', 1.65);
    keyLight.position.set(5.4, 5.8, 4.4);
    if (!isSoftwareGl) {
      keyLight.castShadow = true;
      keyLight.shadow.mapSize.set(1024, 1024);
      keyLight.shadow.camera.near = 1;
      keyLight.shadow.camera.far = 22;
      keyLight.shadow.camera.left = -4;
      keyLight.shadow.camera.right = 4;
      keyLight.shadow.camera.top = 4;
      keyLight.shadow.camera.bottom = -4;
      keyLight.shadow.bias = -0.0005;
      keyLight.shadow.normalBias = 0.02;
    }
    scene.add(keyLight);

    const fillLight = new THREE.DirectionalLight('#cce3fb', 0.42);
    fillLight.position.set(-5.6, 1.8, 3.2);
    scene.add(fillLight);

    const rimLight = new THREE.DirectionalLight('#ffffff', 1.05);
    rimLight.position.set(-2.2, 4.4, -5.8);
    scene.add(rimLight);

    // Studio cyclorama plinth + soft radial contact shadow disc (elevated so cuff & yellow hem clear bottom controls)
    const floorMat = new THREE.MeshStandardMaterial({
      color: '#d4dfec',
      roughness: 0.94,
      metalness: 0.02,
    });
    const floorMesh = new THREE.Mesh(new THREE.CircleGeometry(14, 48), floorMat);
    floorMesh.rotation.x = -Math.PI / 2;
    floorMesh.position.y = -1.16;
    floorMesh.receiveShadow = !isSoftwareGl;
    scene.add(floorMesh);

    const shadowCanvas = document.createElement('canvas');
    shadowCanvas.width = 256;
    shadowCanvas.height = 256;
    const sCtx = shadowCanvas.getContext('2d')!;
    const grad = sCtx.createRadialGradient(128, 128, 12, 128, 128, 120);
    grad.addColorStop(0, 'rgba(15, 23, 42, 0.36)');
    grad.addColorStop(0.55, 'rgba(15, 23, 42, 0.14)');
    grad.addColorStop(1, 'rgba(15, 23, 42, 0)');
    sCtx.fillStyle = grad;
    sCtx.fillRect(0, 0, 256, 256);
    const contactTex = new THREE.CanvasTexture(shadowCanvas);
    const contactPlane = new THREE.Mesh(
      new THREE.PlaneGeometry(3.8, 2.6),
      new THREE.MeshBasicMaterial({
        map: contactTex,
        transparent: true,
        depthWrite: false,
        opacity: 0.85,
      })
    );
    contactPlane.rotation.x = -Math.PI / 2;
    contactPlane.position.y = -1.12;
    scene.add(contactPlane);

    const gloveContainer = new THREE.Group();
    gloveContainer.position.y = 0.54;
    scene.add(gloveContainer);
    gloveContainerRef.current = gloveContainer;

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.075;
    controls.minDistance = 4.0;
    controls.maxDistance = 16.0;
    controls.maxPolarAngle = Math.PI * 0.62;
    controls.target.set(...CAMERA_PRESETS.hero.target);
    controls.autoRotate = false;
    controls.autoRotateSpeed = 1.6;
    controlsRef.current = controls;

    // On-demand coalesced rendering loop with software-WebGL afterDraw pacing
    let frameId = 0;
    let disposed = false;
    let renderBusy = false;
    let renderDirty = false;
    let lastTime = performance.now();

    const afterDraw = (cb: () => void) => {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      if (gl && typeof gl.fenceSync === 'function') {
        const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
        gl.flush();
        const poll = () => {
          if (disposed) return;
          const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
          if (state === gl.UNSIGNALED) {
            frameId = window.setTimeout(poll, 6);
          } else {
            if (sync) gl.deleteSync(sync);
            frameId = window.setTimeout(cb, 75);
          }
        };
        frameId = window.setTimeout(poll, 6);
      } else {
        frameId = window.setTimeout(cb, 75);
      }
    };

    const requestRender = () => {
      if (disposed) return;
      if (renderBusy) {
        renderDirty = true;
        return;
      }
      renderBusy = true;
      frameId = window.requestAnimationFrame((now) => {
        if (disposed) return;
        renderDirty = false;
        const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
        lastTime = now;

        let needsMoreFrames = false;

        // Smooth camera preset damping
        const camState = activeCamTargetRef.current;
        if (camState.animating) {
          _camTargetPos.set(...camState.pos);
          _camTargetLook.set(...camState.target);
          if (isSoftwareGl) {
            camera.position.copy(_camTargetPos);
            controls.target.copy(_camTargetLook);
            camState.animating = false;
          } else {
            const lambda = 7.5;
            camera.position.x = THREE.MathUtils.damp(camera.position.x, _camTargetPos.x, lambda, dt);
            camera.position.y = THREE.MathUtils.damp(camera.position.y, _camTargetPos.y, lambda, dt);
            camera.position.z = THREE.MathUtils.damp(camera.position.z, _camTargetPos.z, lambda, dt);
            controls.target.x = THREE.MathUtils.damp(controls.target.x, _camTargetLook.x, lambda, dt);
            controls.target.y = THREE.MathUtils.damp(controls.target.y, _camTargetLook.y, lambda, dt);
            controls.target.z = THREE.MathUtils.damp(controls.target.z, _camTargetLook.z, lambda, dt);
            if (
              camera.position.distanceToSquared(_camTargetPos) < 0.0004 &&
              controls.target.distanceToSquared(_camTargetLook) < 0.0004
            ) {
              camera.position.copy(_camTargetPos);
              controls.target.copy(_camTargetLook);
              camState.animating = false;
            } else {
              needsMoreFrames = true;
            }
          }
        }

        // Smooth exploded-view layer interpolation
        if (Math.abs(explodeCurrentRef.current - explodeTargetRef.current) > 0.002) {
          explodeCurrentRef.current = isSoftwareGl
            ? explodeTargetRef.current
            : THREE.MathUtils.damp(explodeCurrentRef.current, explodeTargetRef.current, 9, dt);
          for (const g of gripGroupsRef.current) g.position.z = explodeCurrentRef.current * 0.44;
          for (const c of cuffGroupsRef.current) c.position.y = -explodeCurrentRef.current * 0.4;
          if (Math.abs(explodeCurrentRef.current - explodeTargetRef.current) > 0.002) {
            needsMoreFrames = true;
          }
        }

        if (autoRotateRef.current && !isSoftwareGl) {
          needsMoreFrames = true;
        }

        controls.update();
        renderer.render(scene, camera);

        const done = () => {
          renderBusy = false;
          if (!disposed && (renderDirty || needsMoreFrames)) {
            requestRender();
          }
        };

        if (isSoftwareGl) afterDraw(done);
        else done();
      });
    };

    requestRenderRef.current = requestRender;

    const onControlsChange = () => requestRender();
    const onControlsStart = () => {
      activeCamTargetRef.current.animating = false;
    };
    controls.addEventListener('change', onControlsChange);
    controls.addEventListener('start', onControlsStart);

    const onResize = () => {
      if (!container) return;
      const w = container.clientWidth || 960;
      const h = container.clientHeight || 620;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      requestRender();
    };
    window.addEventListener('resize', onResize);

    setWebglReady(true);
    requestRender();

    return () => {
      disposed = true;
      window.cancelAnimationFrame(frameId);
      window.clearTimeout(frameId);
      window.removeEventListener('resize', onResize);
      controls.removeEventListener('change', onControlsChange);
      controls.removeEventListener('start', onControlsStart);
      controls.dispose();
      envTex.dispose();
      contactTex.dispose();
      floorMat.dispose();
      renderer.dispose();
      rendererRef.current = null;
      sceneRef.current = null;
      cameraRef.current = null;
      controlsRef.current = null;
    };
  }, []);

  // Rebuild Photorealistic PBR Glove Assembly whenever model / yarn color / pair mode changes
  useEffect(() => {
    const container = gloveContainerRef.current;
    const renderer = rendererRef.current;
    if (!container || !renderer || !webglReady) return;

    const disposableGeos: THREE.BufferGeometry[] = [];
    const disposableMats: THREE.Material[] = [];
    const disposableTex: THREE.Texture[] = [];

    while (container.children.length > 0) {
      const child = container.children[0];
      child.traverse((obj) => {
        if ((obj as THREE.Mesh).geometry) {
          (obj as THREE.Mesh).geometry.dispose();
        }
      });
      container.remove(child);
    }

    const maxAniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());
    const baseHex = customBaseHex || activeSpec.defaultBaseHex;

    const knitPbr = createKnitPbrTextureSet(activeSpec.weaveStyle, baseHex, maxAniso);
    const hemPbr = createOverlockHemTextureSet(activeSpec.defaultHemHex, maxAniso);
    disposableTex.push(knitPbr.map, knitPbr.normalMap, knitPbr.roughnessMap, hemPbr.map, hemPbr.normalMap);

    const shellMat = new THREE.MeshPhysicalMaterial({
      color: 0xffffff,
      map: knitPbr.map,
      normalMap: knitPbr.normalMap,
      normalScale: new THREE.Vector2(1.65, 1.65),
      roughnessMap: knitPbr.roughnessMap,
      roughness: activeSpec.baseRoughness,
      metalness: 0.0,
      sheen: activeSpec.baseSheen,
      sheenRoughness: 0.72,
      sheenColor: new THREE.Color(baseHex).lerp(new THREE.Color('#ffffff'), 0.35),
      envMapIntensity: 0.36,
    });

    const cuffMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: knitPbr.map,
      normalMap: knitPbr.normalMap,
      normalScale: new THREE.Vector2(1.75, 1.75),
      roughness: Math.min(0.95, activeSpec.baseRoughness + 0.04),
      metalness: 0.0,
      envMapIntensity: 0.34,
    });

    const hemMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: hemPbr.map,
      normalMap: hemPbr.normalMap,
      normalScale: new THREE.Vector2(1.2, 1.2),
      roughness: 0.68,
      metalness: 0.02,
      envMapIntensity: 0.75,
    });

    const innerCavityMat = new THREE.MeshStandardMaterial({
      color: '#11161f',
      roughness: 0.96,
      metalness: 0.0,
      side: THREE.DoubleSide,
    });

    const mannequinMat = new THREE.MeshStandardMaterial({
      color: '#e5d5c5',
      roughness: 0.56,
      metalness: 0.02,
    });

    let dotMat: THREE.MeshStandardMaterial | undefined;
    if (activeSpec.hasDots) {
      dotMat = new THREE.MeshStandardMaterial({
        color: activeSpec.dotColorHex || '#1d4ed8',
        roughness: 0.28,
        metalness: 0.04,
        envMapIntensity: 1.05,
      });
      disposableMats.push(dotMat);
    }

    let dipTipMat: THREE.MeshPhysicalMaterial | undefined;
    if (activeSpec.hasDippedTips) {
      dipTipMat = new THREE.MeshPhysicalMaterial({
        color: activeSpec.dippedTipColorHex || '#1d4ed8',
        normalMap: knitPbr.normalMap,
        normalScale: new THREE.Vector2(0.32, 0.32),
        roughness: 0.36,
        metalness: 0.02,
        clearcoat: 0.42,
        clearcoatRoughness: 0.32,
        envMapIntensity: 0.9,
      });
      disposableMats.push(dipTipMat);
    }

    disposableMats.push(shellMat, cuffMat, hemMat, innerCavityMat, mannequinMat);

    const nextGrips: THREE.Group[] = [];
    const nextCuffs: THREE.Group[] = [];

    if (pairMode) {
      const rightGlove = buildSingleGloveAssembly({
        spec: activeSpec,
        shellMat,
        cuffMat,
        hemMat,
        innerCavityMat,
        mannequinMat,
        dotMat,
        dipTipMat,
        showMannequinTips,
        mirrorX: false,
      });
      rightGlove.root.position.set(1.18, 0, 0);
      rightGlove.root.rotation.y = -0.14;
      container.add(rightGlove.root);

      const leftGlove = buildSingleGloveAssembly({
        spec: activeSpec,
        shellMat,
        cuffMat,
        hemMat,
        innerCavityMat,
        mannequinMat,
        dotMat,
        dipTipMat,
        showMannequinTips,
        mirrorX: true,
      });
      leftGlove.root.position.set(-1.18, 0, 0);
      leftGlove.root.rotation.y = 0.14;
      container.add(leftGlove.root);

      nextGrips.push(rightGlove.gripGroup, leftGlove.gripGroup);
      nextCuffs.push(rightGlove.cuffGroup, leftGlove.cuffGroup);
    } else {
      const single = buildSingleGloveAssembly({
        spec: activeSpec,
        shellMat,
        cuffMat,
        hemMat,
        innerCavityMat,
        mannequinMat,
        dotMat,
        dipTipMat,
        showMannequinTips,
        mirrorX: false,
      });
      container.add(single.root);
      nextGrips.push(single.gripGroup);
      nextCuffs.push(single.cuffGroup);
    }

    for (const g of nextGrips) g.position.z = explodeCurrentRef.current * 0.44;
    for (const c of nextCuffs) c.position.y = -explodeCurrentRef.current * 0.4;
    gripGroupsRef.current = nextGrips;
    cuffGroupsRef.current = nextCuffs;

    requestRenderRef.current();

    return () => {
      disposableGeos.forEach((g) => g.dispose());
      disposableMats.forEach((m) => m.dispose());
      disposableTex.forEach((t) => t.dispose());
    };
  }, [activeSpec, customBaseHex, pairMode, showMannequinTips, webglReady]);

  const moveToPreset = (presetId: CameraPresetId) => {
    setActiveCam(presetId);
    const p = CAMERA_PRESETS[presetId];
    activeCamTargetRef.current = {
      pos: p.pos,
      target: p.target,
      animating: true,
    };
    requestRenderRef.current();
  };

  const captureSnapshotDataUrl = (): string | undefined => {
    const renderer = rendererRef.current;
    const scene = sceneRef.current;
    const camera = cameraRef.current;
    if (!renderer || !scene || !camera) return undefined;
    renderer.render(scene, camera);
    return renderer.domElement.toDataURL('image/png');
  };

  const handleDownloadSnapshot = () => {
    const url = captureSnapshotDataUrl();
    if (!url) return;
    setSnapshotFlash(true);
    window.setTimeout(() => setSnapshotFlash(false), 320);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${activeSpec.sku.toLowerCase()}-3d-studio.png`;
    link.click();
  };

  const handleAddToQuote = () => {
    const snap = viewMode === '3d' ? captureSnapshotDataUrl() : undefined;
    onAddConfiguredToQuote({
      name: activeSpec.name,
      sku: activeSpec.sku,
      unitPriceLkr: Number(displayedUnitPriceLkr.toFixed(2)),
      description: `${activeSpec.material} · ${activeSpec.weight} · ${activeSpec.enRating}`,
      quantity: 120,
      unit: pricingUnitMode === 'pair' ? 'Pair' : 'Unit',
      imageDataUrl: snap || activeSpec.referenceImage,
    });
  };

  return (
    <section
      aria-label="3D Industrial Glove Studio"
      data-testid="studio-3d-section"
      className="max-w-[1600px] mx-auto px-3 sm:px-6 pt-1 pb-6"
    >
      <div className="relative rounded-[32px] overflow-hidden border border-white/85 dark:border-sky-200/20 shadow-[0_24px_64px_-16px_rgba(12,74,110,0.28)] bg-[#dfe8f2] h-[76vh] min-h-[560px] max-h-[860px]">
        {/* Isolated WebGL Canvas Container (zero backdrop-filter over WebGL!) */}
        <div
          ref={mountRef}
          data-testid="studio-3d-canvas-mount"
          className={`w-full h-full cursor-grab active:cursor-grabbing ${
            viewMode === 'photo' ? 'invisible' : 'visible'
          }`}
        />

        {/* High-Resolution Original Studio Photo Inspection Mode */}
        {viewMode === 'photo' && (
          <div className="absolute inset-0 bg-[#eef3f9] flex items-center justify-center p-12 z-10">
            <img
              src={activeSpec.referenceImage}
              alt={activeSpec.name}
              className="max-h-[72%] max-w-[78%] object-contain rounded-3xl shadow-2xl border border-white bg-white p-4"
            />
          </div>
        )}

        {snapshotFlash && (
          <div className="pointer-events-none absolute inset-0 bg-white/55 transition-opacity z-30" />
        )}

        {/* Top-Left Compact Spec Card with Editable Pair/Unit Pricing (solid/rgba — no backdrop-filter over WebGL) */}
        <div className="absolute top-4 left-4 z-20 max-w-[356px] rounded-[24px] p-3.5 bg-white/95 dark:bg-slate-900/95 border border-white/90 dark:border-white/15 shadow-xl space-y-2.5">
          <div className="flex items-start gap-3">
            <div className="w-16 h-16 rounded-2xl overflow-hidden bg-white border border-slate-200/90 shrink-0 shadow-sm">
              <img
                src={activeSpec.referenceImage}
                alt={activeSpec.name}
                className="w-full h-full object-contain p-1"
              />
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                <span className="font-mono-num font-semibold text-sky-800 dark:text-sky-300">
                  {activeSpec.sku}
                </span>
                <span aria-hidden="true">·</span>
                <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-300 font-semibold">
                  <ShieldCheck className="w-3 h-3" /> {activeSpec.enRating}
                </span>
              </div>
              <h2 className="mt-0.5 text-sm font-display font-bold text-slate-900 dark:text-white leading-tight">
                {activeSpec.name}
              </h2>
              <p className="mt-0.5 text-[11px] text-slate-600 dark:text-slate-300 leading-snug line-clamp-2">
                {activeSpec.subtitle}
              </p>
            </div>
          </div>

          {/* Interactive Editable Pair / Unit Pricing Row */}
          <div className="pt-2 border-t border-slate-200/80 dark:border-white/10 flex items-center justify-between gap-2">
            <div className="inline-flex items-center rounded-full p-0.5 bg-slate-100 dark:bg-slate-800 border border-slate-200/80 dark:border-white/10">
              {(['pair', 'unit'] as PricingUnitMode[]).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => setPricingUnitMode(mode)}
                  className={`px-2.5 py-0.5 rounded-full text-[10px] font-semibold cursor-pointer transition-all ${
                    pricingUnitMode === mode
                      ? 'bg-white dark:bg-white/20 text-slate-950 dark:text-white shadow-sm border border-white'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {mode === 'pair' ? 'Per Pair' : 'Per Unit'}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-1.5">
              <label
                htmlFor="studio3d-price-input"
                className="text-[10px] font-semibold text-slate-500 dark:text-slate-400"
              >
                LKR
              </label>
              <input
                id="studio3d-price-input"
                type="number"
                min={0}
                step={5}
                aria-label={`Price per ${pricingUnitMode} in LKR`}
                value={Math.round(displayedUnitPriceLkr * 100) / 100}
                onChange={(e) => {
                  const val = Math.max(0, Number(e.target.value) || 0);
                  const pairVal = pricingUnitMode === 'pair' ? val : val * 2;
                  setCustomPriceOverridesLkr((prev) => ({ ...prev, [activeSpec.id]: pairVal }));
                }}
                className="w-20 px-2 py-0.5 rounded-[22px] text-xs font-mono-num font-bold text-right bg-slate-50 dark:bg-slate-800 border border-slate-300/80 dark:border-white/15 text-slate-900 dark:text-white"
              />
              {currency !== 'LKR' && (
                <span className="text-[10px] font-mono-num font-semibold text-sky-700 dark:text-sky-300">
                  ({formatMoney(displayedUnitPriceLkr * exchangeRate, currency)})
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Top-Right Action Cluster */}
        <div className="absolute top-4 right-4 z-20 flex flex-wrap items-center justify-end gap-2">
          <div className="inline-flex items-center rounded-full p-1 bg-white/95 dark:bg-slate-900/95 border border-white/90 dark:border-white/15 shadow-lg">
            <button
              type="button"
              onClick={() => setViewMode('3d')}
              className={`px-3 py-1.5 rounded-full text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-all ${
                viewMode === '3d'
                  ? 'liquid-segmented-pill text-slate-950 dark:text-white'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              <Box className="w-3.5 h-3.5" />
              <span>3D PBR</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('photo')}
              className={`px-3 py-1.5 rounded-full text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-all ${
                viewMode === 'photo'
                  ? 'liquid-segmented-pill text-slate-950 dark:text-white'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              <ImageIcon className="w-3.5 h-3.5" />
              <span>Studio Photo</span>
            </button>
          </div>

          <button
            type="button"
            onClick={() => setPairMode((p) => !p)}
            className={`px-3.5 py-2 rounded-full text-xs font-semibold flex items-center gap-1.5 shadow-lg border cursor-pointer transition-transform hover:scale-105 active:scale-95 ${
              pairMode
                ? 'liquid-segmented-pill text-slate-950 dark:text-white border-white'
                : 'bg-white/95 dark:bg-slate-900/95 text-slate-800 dark:text-slate-100 border-white/80 dark:border-white/15'
            }`}
          >
            <Hand className="w-3.5 h-3.5" />
            <span>{pairMode ? 'Pair View' : 'Single View'}</span>
          </button>

          <button
            type="button"
            onClick={handleDownloadSnapshot}
            className="px-3.5 py-2 rounded-full text-xs font-semibold flex items-center gap-1.5 bg-white/95 dark:bg-slate-900/95 text-slate-800 dark:text-slate-100 border border-white/80 dark:border-white/15 shadow-lg cursor-pointer transition-transform hover:scale-105 active:scale-95"
          >
            <Camera className="w-3.5 h-3.5 text-sky-600" />
            <span>Snapshot PNG</span>
          </button>

          <button
            type="button"
            onClick={handleAddToQuote}
            className="px-4 py-2 rounded-full text-xs font-semibold flex items-center gap-1.5 bg-gradient-to-r from-sky-500 to-sky-700 text-white border border-sky-300/60 shadow-lg shadow-sky-600/30 cursor-pointer transition-transform hover:scale-105 active:scale-95"
          >
            <ShoppingCart className="w-3.5 h-3.5" />
            <span>Add to Quote</span>
          </button>
        </div>

        {/* Unified Collapsible Bottom Studio Control Dock */}
        <div className="absolute bottom-4 inset-x-4 z-20 flex flex-col items-center gap-2 pointer-events-none">
          <button
            type="button"
            onClick={() => setPanelOpen((v) => !v)}
            className="pointer-events-auto px-4 py-1.5 rounded-full bg-white/95 dark:bg-slate-900/95 border border-white/90 dark:border-white/15 shadow-lg text-[11px] font-semibold text-slate-800 dark:text-slate-100 flex items-center gap-1.5 cursor-pointer transition-transform hover:scale-105 active:scale-95"
          >
            <SlidersHorizontal className="w-3.5 h-3.5 text-sky-600" />
            <span>7 Photorealistic PBR Gloves &amp; Studio Controls</span>
            {panelOpen ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronUp className="w-3.5 h-3.5" />}
          </button>

          {panelOpen && (
            <div className="pointer-events-auto w-full max-w-[1120px] rounded-[28px] p-3.5 bg-white/95 dark:bg-slate-900/95 border border-white/90 dark:border-white/15 shadow-2xl space-y-3">
              <div className="flex items-center gap-2 overflow-x-auto pb-1 no-scrollbar">
                {GLOVE_MODELS.map((model) => {
                  const isSelected = model.id === activeSpec.id;
                  return (
                    <button
                      key={model.id}
                      type="button"
                      onClick={() => {
                        setSelectedId(model.id);
                        setCustomBaseHex('');
                      }}
                      className={`shrink-0 flex items-center gap-2.5 pl-1.5 pr-3.5 py-1.5 rounded-2xl border text-left cursor-pointer transition-all hover:scale-[1.03] active:scale-[0.97] ${
                        isSelected
                          ? 'bg-white dark:bg-white/15 border-sky-400 shadow-md ring-1 ring-white/90'
                          : 'bg-slate-50/90 dark:bg-slate-800/80 border-slate-200/80 dark:border-white/10 hover:border-sky-300'
                      }`}
                    >
                      <div className="w-10 h-10 rounded-[22px] bg-white border border-slate-200/80 overflow-hidden shrink-0 flex items-center justify-center">
                        <img
                          src={model.referenceImage}
                          alt={model.shortLabel}
                          className="w-full h-full object-contain p-0.5"
                        />
                      </div>
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-slate-900 dark:text-white whitespace-nowrap">
                          {model.shortLabel}
                        </div>
                        <div className="text-[10px] text-slate-500 dark:text-slate-400 flex items-center gap-1.5 mt-0.5">
                          <span
                            className="inline-block w-2.5 h-2.5 rounded-full border border-slate-300"
                            style={{ backgroundColor: model.swatchHex }}
                          />
                          <span
                            className="inline-block w-2.5 h-2.5 rounded-full border border-slate-300"
                            style={{ backgroundColor: model.swatchAccentHex }}
                          />
                          <span className="font-mono-num">{model.sku}</span>
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-200/80 dark:border-white/10">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 flex items-center gap-1 mr-1">
                    <Eye className="w-3 h-3" /> Angle
                  </span>
                  {(Object.keys(CAMERA_PRESETS) as CameraPresetId[]).map((cid) => (
                    <button
                      key={cid}
                      type="button"
                      onClick={() => moveToPreset(cid)}
                      className={`px-2.5 py-1 rounded-full text-[11px] font-semibold cursor-pointer transition-transform hover:scale-105 active:scale-95 ${
                        activeCam === cid
                          ? 'liquid-segmented-pill text-slate-950 dark:text-white'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-white dark:hover:bg-slate-700'
                      }`}
                    >
                      {CAMERA_PRESETS[cid].label}
                    </button>
                  ))}
                </div>

                <div className="flex items-center gap-1.5">
                  <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 flex items-center gap-1">
                    <Sparkles className="w-3 h-3" /> Yarn
                  </span>
                  {CUSTOM_TINT_SWATCHES.map((sw) => {
                    const active = customBaseHex === sw.hex;
                    return (
                      <button
                        key={sw.name}
                        type="button"
                        title={`Yarn color: ${sw.name}`}
                        onClick={() => setCustomBaseHex(sw.hex)}
                        className={`w-6 h-6 rounded-full border-2 cursor-pointer transition-transform hover:scale-110 active:scale-95 ${
                          active
                            ? 'border-sky-500 ring-2 ring-sky-400/40 scale-110'
                            : 'border-white dark:border-slate-600 shadow-sm'
                        }`}
                        style={{
                          background:
                            sw.hex ||
                            `linear-gradient(135deg, ${activeSpec.swatchHex} 50%, ${activeSpec.swatchAccentHex} 50%)`,
                        }}
                      />
                    );
                  })}
                </div>

                <div className="flex items-center gap-4 flex-wrap">
                  <label className="flex items-center gap-2 text-[11px] font-medium text-slate-700 dark:text-slate-200">
                    <Layers className="w-3.5 h-3.5 text-sky-600" />
                    <span>Explode</span>
                    <input
                      type="range"
                      min={0}
                      max={1}
                      step={0.05}
                      value={explodeAmount}
                      onChange={(e) => setExplodeAmount(Number(e.target.value))}
                      className="w-20"
                    />
                  </label>

                  {activeSpec.openFinger && (
                    <LiquidToggleSwitch
                      size="sm"
                      tone="sky"
                      checked={showMannequinTips}
                      onChange={setShowMannequinTips}
                      label="Hand Form"
                    />
                  )}

                  <div className="flex items-center gap-1.5">
                    <RotateCw className="w-3.5 h-3.5 text-slate-500" />
                    <LiquidToggleSwitch
                      size="sm"
                      tone="emerald"
                      checked={autoRotate}
                      onChange={setAutoRotate}
                      label="Turntable"
                    />
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </section>
  );
};
