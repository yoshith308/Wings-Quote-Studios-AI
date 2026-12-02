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
    baseSheen: 0.32,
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
    baseRoughness: 0.89,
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
    baseRoughness: 0.77,
    baseSheen: 0.45,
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
    dotRadius: 0.029,
    baseRoughness: 0.83,
    baseSheen: 0.3,
    swatchHex: '#181b21',
    swatchAccentHex: '#f8fafc',
  },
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
    dotRadius: 0.033,
    hasDippedTips: true,
    dippedTipColorHex: '#1d4ed8',
    baseRoughness: 0.9,
    baseSheen: 0.3,
    swatchHex: '#f3f1ea',
    swatchAccentHex: '#1d4ed8',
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
    baseSheen: 0.25,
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
  hero: { label: 'Hero 3/4', pos: [1.55, 1.45, 8.6], target: [0, -0.35, 0] },
  palm: { label: 'Palm & Grip', pos: [0.0, 0.35, 8.4], target: [0, -0.35, 0] },
  back: { label: 'Back Weave', pos: [0.0, 0.45, -8.4], target: [0, -0.35, 0] },
  tips: { label: 'Fingertips', pos: [0.45, 2.4, 5.2], target: [0, 0.85, 0] },
  cuff: { label: 'Wrist Hem', pos: [0.85, -0.65, 5.4], target: [0, -1.25, 0] },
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

function createWeaveTextureSet(
  style: GloveModelSpec['weaveStyle'],
  baseHex: string,
  maxAnisotropy: number
): { map: THREE.CanvasTexture; bumpMap: THREE.CanvasTexture } {
  const size = 256;
  const diffCanvas = document.createElement('canvas');
  diffCanvas.width = size;
  diffCanvas.height = size;
  const dCtx = diffCanvas.getContext('2d')!;

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = size;
  bumpCanvas.height = size;
  const bCtx = bumpCanvas.getContext('2d')!;

  const baseColor = new THREE.Color(baseHex);
  const rBase = Math.round(baseColor.r * 255);
  const gBase = Math.round(baseColor.g * 255);
  const bBase = Math.round(baseColor.b * 255);

  dCtx.fillStyle = `rgb(${rBase},${gBase},${bBase})`;
  dCtx.fillRect(0, 0, size, size);

  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, size, size);

  const colStep =
    style === 'nylon-fine' ? 5 : style === 'interlock-black' ? 6 : 8;
  const rowStep =
    style === 'nylon-fine' ? 5 : style === 'interlock-black' ? 7 : 9;

  let seed = style.length * 911 + rBase * 13 + gBase * 7;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };

  for (let y = 0; y < size; y += rowStep) {
    for (let x = 0; x < size; x += colStep) {
      const jitter = (rand() - 0.5) * (style === 'cotton-heather' ? 42 : 14);
      const isDarkFiber = style === 'cotton-heather' && rand() < 0.24;
      const isLightFiber = style === 'cotton-heather' && rand() > 0.82;
      const delta = isDarkFiber ? -36 : isLightFiber ? 34 : jitter;

      const rr = Math.min(255, Math.max(0, Math.round(rBase + delta)));
      const gg = Math.min(255, Math.max(0, Math.round(gBase + delta)));
      const bb = Math.min(255, Math.max(0, Math.round(bBase + delta)));

      dCtx.strokeStyle = `rgb(${Math.max(0, rr - 14)},${Math.max(0, gg - 14)},${Math.max(0, bb - 14)})`;
      dCtx.lineWidth = style === 'nylon-fine' ? 1.15 : 1.7;
      dCtx.beginPath();
      dCtx.moveTo(x + 1, y + 1);
      dCtx.lineTo(x + colStep * 0.5, y + rowStep - 1.2);
      dCtx.lineTo(x + colStep - 1, y + 1);
      dCtx.stroke();

      dCtx.strokeStyle = `rgba(${Math.min(255, rr + 20)},${Math.min(255, gg + 20)},${Math.min(255, bb + 20)},0.45)`;
      dCtx.lineWidth = 1.0;
      dCtx.beginPath();
      dCtx.moveTo(x + colStep * 0.22, y + 1.5);
      dCtx.lineTo(x + colStep * 0.5, y + rowStep * 0.72);
      dCtx.stroke();

      bCtx.strokeStyle = '#d4d4d4';
      bCtx.lineWidth = style === 'nylon-fine' ? 1.1 : 1.8;
      bCtx.beginPath();
      bCtx.moveTo(x + 1, y + 1);
      bCtx.lineTo(x + colStep * 0.5, y + rowStep - 1.2);
      bCtx.lineTo(x + colStep - 1, y + 1);
      bCtx.stroke();

      bCtx.fillStyle = '#484848';
      bCtx.fillRect(x + colStep * 0.44, y + rowStep * 0.65, 1.4, 1.4);
    }
  }

  const map = new THREE.CanvasTexture(diffCanvas);
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(4, 5);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = maxAnisotropy;
  map.needsUpdate = true;

  const bumpMap = new THREE.CanvasTexture(bumpCanvas);
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.repeat.set(4, 5);
  bumpMap.anisotropy = maxAnisotropy;
  bumpMap.needsUpdate = true;

  return { map, bumpMap };
}

function createRibCuffTexture(
  baseHex: string,
  maxAnisotropy: number
): { map: THREE.CanvasTexture; bumpMap: THREE.CanvasTexture } {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;

  const b = document.createElement('canvas');
  b.width = size;
  b.height = size;
  const bCtx = b.getContext('2d')!;

  const col = new THREE.Color(baseHex);
  const r = Math.round(col.r * 255);
  const g = Math.round(col.g * 255);
  const bl = Math.round(col.b * 255);

  ctx.fillStyle = `rgb(${r},${g},${bl})`;
  ctx.fillRect(0, 0, size, size);
  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, size, size);

  for (let x = 0; x < size; x += 6) {
    ctx.fillStyle = `rgba(${Math.max(0, r - 22)},${Math.max(0, g - 22)},${Math.max(0, bl - 22)},0.48)`;
    ctx.fillRect(x, 0, 2.5, size);
    ctx.fillStyle = `rgba(${Math.min(255, r + 18)},${Math.min(255, g + 18)},${Math.min(255, bl + 18)},0.32)`;
    ctx.fillRect(x + 2.5, 0, 2, size);

    bCtx.fillStyle = '#383838';
    bCtx.fillRect(x, 0, 2.5, size);
    bCtx.fillStyle = '#dcdcdc';
    bCtx.fillRect(x + 2.5, 0, 3, size);
  }

  for (let y = 0; y < size; y += 10) {
    ctx.fillStyle = 'rgba(0,0,0,0.06)';
    ctx.fillRect(0, y, size, 1.5);
  }

  const map = new THREE.CanvasTexture(c);
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(3, 1.5);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = maxAnisotropy;

  const bumpMap = new THREE.CanvasTexture(b);
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.repeat.set(3, 1.5);
  bumpMap.anisotropy = maxAnisotropy;

  return { map, bumpMap };
}

function buildSingleGloveAssembly(params: {
  spec: GloveModelSpec;
  shellMat: THREE.MeshPhysicalMaterial;
  cuffMat: THREE.MeshPhysicalMaterial;
  hemMat: THREE.MeshStandardMaterial;
  innerCavityMat: THREE.MeshStandardMaterial;
  mannequinMat: THREE.MeshPhysicalMaterial;
  dotMat?: THREE.MeshPhysicalMaterial;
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

  const palmShape = new THREE.Shape();
  palmShape.moveTo(-0.64, -0.78);
  palmShape.bezierCurveTo(-0.74, -0.34, -0.79, 0.24, -0.74, 0.66);
  palmShape.bezierCurveTo(-0.7, 0.82, -0.42, 0.89, 0.0, 0.91);
  palmShape.bezierCurveTo(0.42, 0.89, 0.7, 0.81, 0.75, 0.62);
  palmShape.bezierCurveTo(0.81, 0.24, 0.74, -0.34, 0.62, -0.78);
  palmShape.bezierCurveTo(0.32, -0.89, -0.32, -0.89, -0.64, -0.78);

  const palmGeo = new THREE.ExtrudeGeometry(palmShape, {
    depth: 0.24,
    bevelEnabled: true,
    bevelThickness: 0.13,
    bevelSize: 0.075,
    bevelSegments: 5,
    curveSegments: 20,
  });
  palmGeo.translate(0, 0, -0.12);
  const palmMesh = new THREE.Mesh(palmGeo, shellMat);
  palmMesh.castShadow = true;
  palmMesh.receiveShadow = true;
  shellGroup.add(palmMesh);

  const fingerSpecs = [
    { name: 'index', x: -0.56, y: 0.82, fullLen: 1.06, openLen: 0.54, rBot: 0.165, rTop: 0.148, tiltZ: 0.085 },
    { name: 'middle', x: -0.19, y: 0.89, fullLen: 1.2, openLen: 0.6, rBot: 0.172, rTop: 0.152, tiltZ: 0.02 },
    { name: 'ring', x: 0.19, y: 0.86, fullLen: 1.1, openLen: 0.56, rBot: 0.165, rTop: 0.145, tiltZ: -0.035 },
    { name: 'pinky', x: 0.56, y: 0.72, fullLen: 0.86, openLen: 0.44, rBot: 0.146, rTop: 0.128, tiltZ: -0.1 },
  ];

  const dotTransforms: Array<{ pos: THREE.Vector3; rotX: number; rotY: number; rotZ: number; scale: number }> = [];

  for (const f of fingerSpecs) {
    const fGroup = new THREE.Group();
    fGroup.position.set(f.x, f.y, 0.01);
    fGroup.rotation.z = f.tiltZ;

    if (spec.openFinger) {
      const sleeveGeo = new THREE.CylinderGeometry(f.rTop, f.rBot, f.openLen, 20, 4, true);
      const sleeve = new THREE.Mesh(sleeveGeo, shellMat);
      sleeve.position.y = f.openLen / 2;
      sleeve.castShadow = true;
      sleeve.receiveShadow = true;
      fGroup.add(sleeve);

      const innerGeo = new THREE.CylinderGeometry(f.rTop * 0.92, f.rBot * 0.92, f.openLen * 0.95, 16, 1, true);
      const innerMesh = new THREE.Mesh(innerGeo, innerCavityMat);
      innerMesh.position.y = f.openLen / 2;
      fGroup.add(innerMesh);

      const cutHemGeo = new THREE.TorusGeometry(f.rTop * 0.99, 0.024, 10, 24);
      const cutHem = new THREE.Mesh(cutHemGeo, shellMat);
      cutHem.rotation.x = Math.PI / 2;
      cutHem.position.y = f.openLen;
      fGroup.add(cutHem);

      if (showMannequinTips) {
        const exposeLen = f.fullLen - f.openLen + 0.08;
        const tipFormGeo = new THREE.CapsuleGeometry(f.rTop * 0.86, Math.max(0.14, exposeLen - f.rTop * 1.4), 10, 18);
        const tipForm = new THREE.Mesh(tipFormGeo, mannequinMat);
        tipForm.position.y = f.openLen + exposeLen * 0.42;
        tipForm.castShadow = true;
        fGroup.add(tipForm);
      }
    } else {
      const fingerGeo = new THREE.CapsuleGeometry(f.rBot * 0.94, f.fullLen - f.rBot * 1.5, 10, 20);
      const finger = new THREE.Mesh(fingerGeo, shellMat);
      finger.position.y = f.fullLen / 2;
      finger.castShadow = true;
      finger.receiveShadow = true;
      fGroup.add(finger);

      if (spec.hasDippedTips && dipTipMat) {
        const dipCapGeo = new THREE.SphereGeometry(f.rBot * 0.975, 18, 14, 0, Math.PI * 2, 0, Math.PI * 0.62);
        const dipCap = new THREE.Mesh(dipCapGeo, dipTipMat);
        dipCap.position.y = f.fullLen - f.rBot * 0.92;
        dipCap.castShadow = true;
        const holder = new THREE.Group();
        holder.position.copy(fGroup.position);
        holder.rotation.copy(fGroup.rotation);
        holder.add(dipCap);
        gripGroup.add(holder);
      }

      if (spec.hasDots && dotMat) {
        const rows = spec.id === 'dot_glove_nylon' ? 6 : 5;
        for (let r = 0; r < rows; r++) {
          const yLocal = 0.12 + (r / Math.max(1, rows - 1)) * (f.fullLen - 0.34);
          const cols = r === rows - 1 ? 2 : 3;
          for (let c = 0; c < cols; c++) {
            const xOff = (c - (cols - 1) / 2) * 0.088;
            const zCurve = Math.sqrt(Math.max(0.01, (f.rBot * 0.95) ** 2 - xOff ** 2)) + 0.008;
            const worldPos = new THREE.Vector3(xOff, yLocal, zCurve)
              .applyAxisAngle(new THREE.Vector3(0, 0, 1), f.tiltZ)
              .add(fGroup.position);
            dotTransforms.push({ pos: worldPos, rotX: 0, rotY: 0, rotZ: f.tiltZ, scale: 0.92 });
          }
        }
      }
    }

    shellGroup.add(fGroup);
  }

  const thumbGroup = new THREE.Group();
  thumbGroup.position.set(-0.84, -0.02, 0.11);
  thumbGroup.rotation.z = 0.68;
  thumbGroup.rotation.x = 0.14;

  if (spec.openFinger) {
    const tLen = 0.44;
    const tSleeve = new THREE.Mesh(
      new THREE.CylinderGeometry(0.165, 0.195, tLen, 18, 3, true),
      shellMat
    );
    tSleeve.position.y = tLen / 2;
    tSleeve.castShadow = true;
    thumbGroup.add(tSleeve);

    const tInner = new THREE.Mesh(
      new THREE.CylinderGeometry(0.15, 0.18, tLen * 0.94, 14, 1, true),
      innerCavityMat
    );
    tInner.position.y = tLen / 2;
    thumbGroup.add(tInner);

    const tHem = new THREE.Mesh(new THREE.TorusGeometry(0.165, 0.024, 10, 22), shellMat);
    tHem.rotation.x = Math.PI / 2;
    tHem.position.y = tLen;
    thumbGroup.add(tHem);

    if (showMannequinTips) {
      const tTip = new THREE.Mesh(
        new THREE.CapsuleGeometry(0.142, 0.24, 10, 16),
        mannequinMat
      );
      tTip.position.y = tLen + 0.18;
      tTip.castShadow = true;
      thumbGroup.add(tTip);
    }
  } else {
    const thumbFull = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.18, 0.64, 10, 20),
      shellMat
    );
    thumbFull.position.y = 0.44;
    thumbFull.castShadow = true;
    thumbGroup.add(thumbFull);

    if (spec.hasDippedTips && dipTipMat) {
      const tDipHolder = new THREE.Group();
      tDipHolder.position.copy(thumbGroup.position);
      tDipHolder.rotation.copy(thumbGroup.rotation);
      const tDip = new THREE.Mesh(
        new THREE.SphereGeometry(0.186, 18, 14, 0, Math.PI * 2, 0, Math.PI * 0.62),
        dipTipMat
      );
      tDip.position.y = 0.72;
      tDipHolder.add(tDip);
      gripGroup.add(tDipHolder);
    }

    if (spec.hasDots && dotMat) {
      const tQuat = new THREE.Quaternion().setFromEuler(thumbGroup.rotation);
      for (let r = 0; r < 4; r++) {
        const yL = 0.16 + r * 0.15;
        for (let c = -1; c <= 1; c++) {
          const xL = c * 0.082;
          const zL = 0.182 - Math.abs(c) * 0.018;
          const p = new THREE.Vector3(xL, yL, zL).applyQuaternion(tQuat).add(thumbGroup.position);
          dotTransforms.push({ pos: p, rotX: 0.14, rotY: 0, rotZ: 0.68, scale: 0.9 });
        }
      }
    }
  }
  shellGroup.add(thumbGroup);

  if (spec.hasDots && dotMat) {
    const dense = spec.id === 'dot_glove_nylon';
    const xStep = dense ? 0.125 : 0.155;
    const yStep = dense ? 0.125 : 0.15;
    let rowIdx = 0;
    for (let y = -0.64; y <= 0.74; y += yStep) {
      const stagger = (rowIdx % 2) * (xStep * 0.5);
      const halfSpan = y < -0.35 ? 0.50 : y > 0.55 ? 0.56 : 0.64;
      for (let x = -halfSpan + stagger; x <= halfSpan; x += xStep) {
        if (x < -0.64 || x > 0.64) continue;
        const edgeDist = Math.max(Math.abs(x) / 0.72, Math.abs(y) / 0.88);
        const zPalm = 0.252 - Math.max(0, edgeDist - 0.72) * 0.14;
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
    dotGeo.scale(1.0, 1.0, 0.55);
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

  const cuffGeo = new THREE.CylinderGeometry(0.68, 0.66, 0.78, 32, 4, true);
  cuffGeo.scale(1.06, 1.0, 0.44);
  const cuffMesh = new THREE.Mesh(cuffGeo, cuffMat);
  cuffMesh.position.set(0, -1.12, 0);
  cuffMesh.castShadow = true;
  cuffMesh.receiveShadow = true;
  cuffGroup.add(cuffMesh);

  const cuffInnerGeo = new THREE.CylinderGeometry(0.64, 0.62, 0.76, 24, 1, true);
  cuffInnerGeo.scale(1.05, 1.0, 0.42);
  const cuffInner = new THREE.Mesh(cuffInnerGeo, innerCavityMat);
  cuffInner.position.set(0, -1.12, 0);
  cuffGroup.add(cuffInner);

  const hemGeo = new THREE.TorusGeometry(0.665, 0.042, 12, 44);
  hemGeo.scale(1.06, 0.45, 1.0);
  const hemRing = new THREE.Mesh(hemGeo, hemMat);
  hemRing.rotation.x = Math.PI / 2;
  hemRing.position.set(0, -1.51, 0);
  hemRing.castShadow = true;
  cuffGroup.add(hemRing);

  return { root, gripGroup, cuffGroup };
}

interface Studio3DViewProps {
  currency: CurrencyCode;
  exchangeRate: number;
  onAddConfiguredToQuote: (item: {
    name: string;
    sku: string;
    unitPriceLkr: number;
    description: string;
    quantity: number;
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
  const rootGroupRef = useRef<THREE.Group | null>(null);
  const gripGroupsRef = useRef<THREE.Group[]>([]);
  const cuffGroupsRef = useRef<THREE.Group[]>([]);
  const autoRotateRef = useRef(true);
  const isSoftwareGlRef = useRef(false);

  const [selectedId, setSelectedId] = useState<GloveTypeId>('cotton_knitted');
  const [customBaseHex, setCustomBaseHex] = useState<string>('');
  const [pairMode, setPairMode] = useState<boolean>(false);
  const [showMannequinTips, setShowMannequinTips] = useState<boolean>(true);
  const [autoRotate, setAutoRotate] = useState<boolean>(true);
  const [explodeAmount, setExplodeAmount] = useState<number>(0);
  const [activeCam, setActiveCam] = useState<CameraPresetId>('hero');
  const [panelOpen, setPanelOpen] = useState<boolean>(true);
  const [snapshotFlash, setSnapshotFlash] = useState<boolean>(false);

  const activeSpec =
    GLOVE_MODELS.find((m) => m.id === selectedId) || GLOVE_MODELS[0];

  useEffect(() => {
    autoRotateRef.current = autoRotate;
  }, [autoRotate]);

  const moveToPreset = (presetId: CameraPresetId) => {
    setActiveCam(presetId);
    const cam = cameraRef.current;
    const ctrl = controlsRef.current;
    if (!cam || !ctrl) return;
    const preset = CAMERA_PRESETS[presetId];
    const distScale = pairMode ? 1.24 : 1;
    cam.position.set(
      preset.pos[0] * distScale,
      preset.pos[1] * distScale,
      preset.pos[2] * distScale
    );
    ctrl.target.set(preset.target[0], preset.target[1], preset.target[2]);
    ctrl.update();
    if (rendererRef.current && sceneRef.current) {
      rendererRef.current.render(sceneRef.current, cam);
    }
  };

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const width = Math.max(container.clientWidth, 320);
    const height = Math.max(container.clientHeight, 440);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#dbe8f6');
    sceneRef.current = scene;

    const camera = new THREE.PerspectiveCamera(34, width / height, 0.1, 80);
    camera.position.set(1.55, 1.45, 8.6);
    cameraRef.current = camera;

    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      preserveDrawingBuffer: true,
      powerPreference: 'high-performance',
    });
    const gl = renderer.getContext();
    const dbg = gl.getExtension('WEBGL_debug_renderer_info');
    const gpuStr = dbg ? String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) || '') : '';
    const isSoftware = /swiftshader|llvmpipe|softpipe|mesa/i.test(gpuStr);
    isSoftwareGlRef.current = isSoftware;
    if (isSoftware) {
      setAutoRotate(false);
      autoRotateRef.current = false;
    }

    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, isSoftware ? 1 : 2));
    renderer.setSize(width, height);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.06;
    renderer.shadowMap.enabled = !isSoftware;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    container.innerHTML = '';
    container.appendChild(renderer.domElement);
    rendererRef.current = renderer;

    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;
    scene.environmentIntensity = 0.72;

    const hemi = new THREE.HemisphereLight('#f8fbff', '#94a3b8', 0.95);
    scene.add(hemi);

    const keyLight = new THREE.DirectionalLight('#ffffff', 2.0);
    keyLight.position.set(3.8, 5.2, 4.4);
    keyLight.castShadow = !isSoftware;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.bias = -0.0004;
    scene.add(keyLight);

    const fillLight = new THREE.DirectionalLight('#bae6fd', 0.85);
    fillLight.position.set(-4.2, 2.2, 3.0);
    scene.add(fillLight);

    const rimLight = new THREE.DirectionalLight('#e0f2fe', 1.15);
    rimLight.position.set(0.4, 3.6, -4.6);
    scene.add(rimLight);

    const pedestal = new THREE.Mesh(
      new THREE.CylinderGeometry(2.15, 2.35, 0.16, 48),
      new THREE.MeshStandardMaterial({
        color: '#e2ecf7',
        roughness: 0.42,
        metalness: 0.08,
      })
    );
    pedestal.position.y = -1.78;
    pedestal.receiveShadow = true;
    scene.add(pedestal);

    const plinthRing = new THREE.Mesh(
      new THREE.TorusGeometry(2.18, 0.018, 12, 64),
      new THREE.MeshStandardMaterial({
        color: '#38bdf8',
        roughness: 0.25,
        metalness: 0.35,
      })
    );
    plinthRing.rotation.x = Math.PI / 2;
    plinthRing.position.y = -1.7;
    scene.add(plinthRing);

    const rootGroup = new THREE.Group();
    scene.add(rootGroup);
    rootGroupRef.current = rootGroup;

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.07;
    controls.minDistance = 2.8;
    controls.maxDistance = 14;
    controls.target.set(0, -0.35, 0);
    controls.update();
    controlsRef.current = controls;

    let dirty = true;
    let rafId = 0;
    let disposed = false;

    const onControlChange = () => {
      dirty = true;
    };
    controls.addEventListener('change', onControlChange);

    const onResize = () => {
      if (!container || disposed) return;
      const w = Math.max(container.clientWidth, 320);
      const h = Math.max(container.clientHeight, 440);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      dirty = true;
    };
    window.addEventListener('resize', onResize);

    const afterDraw = (fn: () => void) => {
      if (isSoftware) {
        window.setTimeout(() => {
          if (!disposed) rafId = requestAnimationFrame(fn);
        }, 40);
      } else {
        rafId = requestAnimationFrame(fn);
      }
    };

    const tick = () => {
      if (disposed) return;
      const shouldSpin = autoRotateRef.current && !isSoftware;
      if (shouldSpin && rootGroupRef.current) {
        rootGroupRef.current.rotation.y += 0.0055;
        dirty = true;
      }
      if (controls.update()) {
        dirty = true;
      }
      if (dirty) {
        renderer.render(scene, camera);
        dirty = false;
      }
      afterDraw(tick);
    };

    renderer.render(scene, camera);
    afterDraw(tick);

    return () => {
      disposed = true;
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', onResize);
      controls.removeEventListener('change', onControlChange);
      controls.dispose();
      envTex.dispose();
      pmrem.dispose();
      renderer.dispose();
    };
  }, []);

  useEffect(() => {
    const rootGroup = rootGroupRef.current;
    const renderer = rendererRef.current;
    const scene = sceneRef.current;
    const camera = cameraRef.current;
    const controls = controlsRef.current;
    if (!rootGroup || !renderer || !scene || !camera) return;

    while (rootGroup.children.length > 0) {
      const child = rootGroup.children[0];
      rootGroup.remove(child);
      child.traverse((obj) => {
        if ((obj as THREE.Mesh).geometry) {
          (obj as THREE.Mesh).geometry.dispose();
        }
        const mat = (obj as THREE.Mesh).material;
        if (mat) {
          const mats = Array.isArray(mat) ? mat : [mat];
          mats.forEach((m) => {
            const std = m as THREE.MeshPhysicalMaterial;
            std.map?.dispose();
            std.bumpMap?.dispose();
            m.dispose();
          });
        }
      });
    }

    const baseHex = customBaseHex || activeSpec.defaultBaseHex;
    const maxAniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());
    const weave = createWeaveTextureSet(activeSpec.weaveStyle, baseHex, maxAniso);
    const cuffTex = createRibCuffTexture(baseHex, maxAniso);

    const isDarkYarn =
      baseHex.toLowerCase() === '#181b21' ||
      baseHex.toLowerCase() === '#1b1e24' ||
      baseHex.toLowerCase() === '#1e3a5f';

    const shellMat = new THREE.MeshPhysicalMaterial({
      map: weave.map,
      bumpMap: weave.bumpMap,
      bumpScale: activeSpec.weaveStyle === 'nylon-fine' ? 0.018 : 0.042,
      roughness: isDarkYarn ? 0.9 : activeSpec.baseRoughness,
      metalness: 0.0,
      envMapIntensity: isDarkYarn ? 0.32 : 0.72,
      sheen: isDarkYarn ? 0.18 : activeSpec.baseSheen,
      sheenRoughness: 0.78,
      sheenColor: new THREE.Color(isDarkYarn ? '#334155' : '#ffffff'),
      side: activeSpec.openFinger ? THREE.DoubleSide : THREE.FrontSide,
    });

    const cuffMat = new THREE.MeshPhysicalMaterial({
      map: cuffTex.map,
      bumpMap: cuffTex.bumpMap,
      bumpScale: 0.048,
      roughness: Math.min(0.96, (isDarkYarn ? 0.92 : activeSpec.baseRoughness) + 0.03),
      metalness: 0.0,
      envMapIntensity: isDarkYarn ? 0.3 : 0.7,
      sheen: isDarkYarn ? 0.15 : activeSpec.baseSheen * 0.8,
      sheenColor: new THREE.Color(isDarkYarn ? '#334155' : '#ffffff'),
      side: THREE.DoubleSide,
    });

    const hemMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(activeSpec.defaultHemHex),
      roughness: 0.72,
      metalness: 0.04,
    });

    const innerCavityMat = new THREE.MeshStandardMaterial({
      color: activeSpec.defaultBaseHex === '#1b1e24' || activeSpec.defaultBaseHex === '#181b21' ? '#07090d' : '#c6cfd9',
      roughness: 0.96,
      side: THREE.BackSide,
    });

    const mannequinMat = new THREE.MeshPhysicalMaterial({
      color: activeSpec.id === 'open_finger_cotton' ? '#e6c5b0' : '#eef2f7',
      roughness: 0.42,
      metalness: 0.02,
      clearcoat: 0.25,
      clearcoatRoughness: 0.35,
    });

    const dotMat = activeSpec.hasDots
      ? new THREE.MeshPhysicalMaterial({
          color: new THREE.Color(activeSpec.dotColorHex || '#ffffff'),
          roughness: 0.24,
          metalness: 0.04,
          clearcoat: 0.52,
          clearcoatRoughness: 0.22,
        })
      : undefined;

    const dipTipMat = activeSpec.hasDippedTips
      ? new THREE.MeshPhysicalMaterial({
          color: new THREE.Color(activeSpec.dippedTipColorHex || '#1d4ed8'),
          roughness: 0.34,
          metalness: 0.02,
          clearcoat: 0.42,
          clearcoatRoughness: 0.28,
        })
      : undefined;

    gripGroupsRef.current = [];
    cuffGroupsRef.current = [];

    if (pairMode) {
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
        mirrorX: false,
      });
      leftGlove.root.position.set(-1.12, 0.14, 0);
      leftGlove.root.rotation.y = 0.18;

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
        mirrorX: true,
      });
      rightGlove.root.position.set(1.12, 0.14, 0);
      rightGlove.root.rotation.y = -0.18;

      rootGroup.add(leftGlove.root, rightGlove.root);
      gripGroupsRef.current.push(leftGlove.gripGroup, rightGlove.gripGroup);
      cuffGroupsRef.current.push(leftGlove.cuffGroup, rightGlove.cuffGroup);
    } else {
      const hero = buildSingleGloveAssembly({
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
      hero.root.position.set(0, 0.14, 0);
      rootGroup.add(hero.root);
      gripGroupsRef.current.push(hero.gripGroup);
      cuffGroupsRef.current.push(hero.cuffGroup);
    }

    for (const g of gripGroupsRef.current) g.position.z = explodeAmount * 0.42;
    for (const c of cuffGroupsRef.current) c.position.y = -explodeAmount * 0.42;

    const preset = CAMERA_PRESETS[activeCam];
    const distScale = pairMode ? 1.26 : 1;
    camera.position.set(
      preset.pos[0] * distScale,
      preset.pos[1] * distScale,
      preset.pos[2] * distScale
    );
    controls?.target.set(preset.target[0], preset.target[1], preset.target[2]);
    controls?.update();

    renderer.render(scene, camera);
  }, [activeSpec, customBaseHex, pairMode, showMannequinTips]);

  useEffect(() => {
    for (const g of gripGroupsRef.current) g.position.z = explodeAmount * 0.42;
    for (const c of cuffGroupsRef.current) c.position.y = -explodeAmount * 0.42;
    if (rendererRef.current && sceneRef.current && cameraRef.current) {
      rendererRef.current.render(sceneRef.current, cameraRef.current);
    }
  }, [explodeAmount]);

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
    const snap = captureSnapshotDataUrl();
    onAddConfiguredToQuote({
      name: activeSpec.name,
      sku: activeSpec.sku,
      unitPriceLkr: activeSpec.unitPriceLkr,
      description: `${activeSpec.material} · ${activeSpec.weight} · ${activeSpec.enRating}`,
      quantity: 120,
      imageDataUrl: snap || activeSpec.referenceImage,
    });
  };

  return (
    <section
      aria-label="3D Industrial Glove Studio"
      className="max-w-[1600px] mx-auto px-3 sm:px-6 pt-1 pb-6"
    >
      <div className="relative rounded-[32px] overflow-hidden border border-white/85 dark:border-sky-200/20 shadow-[0_24px_64px_-16px_rgba(12,74,110,0.28)] bg-[#dbe8f6] h-[76vh] min-h-[560px] max-h-[860px]">
        <div ref={mountRef} className="w-full h-full cursor-grab active:cursor-grabbing" />

        {snapshotFlash && (
          <div className="pointer-events-none absolute inset-0 bg-white/55 transition-opacity" />
        )}

        {/* Top-Left Compact Spec Badge + Original Uploaded Reference Photo Preview */}
        <div className="absolute top-4 left-4 z-20 max-w-[330px] rounded-[24px] p-3.5 bg-white/92 dark:bg-slate-900/92 border border-white/90 dark:border-white/15 shadow-xl flex items-start gap-3">
          <div className="w-16 h-16 rounded-2xl overflow-hidden bg-white border border-slate-200/90 shrink-0 shadow-sm">
            <img
              src={activeSpec.referenceImage}
              alt={activeSpec.name}
              className="w-full h-full object-contain p-1"
            />
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="px-2 py-0.5 rounded-full text-[10px] font-mono-num font-semibold bg-sky-100 text-sky-900 dark:bg-sky-500/25 dark:text-sky-200">
                {activeSpec.sku}
              </span>
              <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-100 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-200 inline-flex items-center gap-1">
                <ShieldCheck className="w-3 h-3" /> {activeSpec.enRating}
              </span>
            </div>
            <h2 className="mt-1 text-sm font-display font-bold text-slate-900 dark:text-white leading-tight">
              {activeSpec.name}
            </h2>
            <p className="mt-0.5 text-[11px] text-slate-600 dark:text-slate-300 leading-snug line-clamp-2">
              {activeSpec.subtitle}
            </p>
            <div className="mt-1.5 flex items-center justify-between text-[11px]">
              <span className="text-slate-500 dark:text-slate-400">{activeSpec.weight}</span>
              <span className="font-mono-num font-bold text-sky-800 dark:text-sky-300">
                {formatMoney(activeSpec.unitPriceLkr * exchangeRate, currency)} / pair
              </span>
            </div>
          </div>
        </div>

        {/* Top-Right Compact Action Cluster */}
        <div className="absolute top-4 right-4 z-20 flex flex-wrap items-center justify-end gap-2">
          <button
            type="button"
            onClick={() => setPairMode((p) => !p)}
            className={`px-3.5 py-2 rounded-full text-xs font-semibold flex items-center gap-1.5 shadow-lg border cursor-pointer transition-transform hover:scale-105 active:scale-95 ${
              pairMode
                ? 'bg-sky-600 text-white border-sky-400'
                : 'bg-white/92 dark:bg-slate-900/92 text-slate-800 dark:text-slate-100 border-white/80 dark:border-white/15'
            }`}
          >
            <Hand className="w-3.5 h-3.5" />
            <span>{pairMode ? 'Pair View' : 'Single View'}</span>
          </button>

          <button
            type="button"
            onClick={handleDownloadSnapshot}
            className="px-3.5 py-2 rounded-full text-xs font-semibold flex items-center gap-1.5 bg-white/92 dark:bg-slate-900/92 text-slate-800 dark:text-slate-100 border border-white/80 dark:border-white/15 shadow-lg cursor-pointer transition-transform hover:scale-105 active:scale-95"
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

        {/* Bottom Collapsible 7-Glove Selector & Material Control Dock */}
        <div className="absolute bottom-4 inset-x-4 z-20 flex flex-col items-center gap-2 pointer-events-none">
          <button
            type="button"
            onClick={() => setPanelOpen((v) => !v)}
            className="pointer-events-auto px-4 py-1.5 rounded-full bg-white/94 dark:bg-slate-900/94 border border-white/85 dark:border-white/15 shadow-lg text-[11px] font-semibold text-slate-800 dark:text-slate-100 flex items-center gap-1.5 cursor-pointer transition-transform hover:scale-105 active:scale-95"
          >
            <SlidersHorizontal className="w-3.5 h-3.5 text-sky-600" />
            <span>7 Original 3D Gloves &amp; Studio Controls</span>
            {panelOpen ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronUp className="w-3.5 h-3.5" />}
          </button>

          {panelOpen && (
            <div className="pointer-events-auto w-full max-w-[1120px] rounded-[28px] p-3.5 bg-white/94 dark:bg-slate-900/94 border border-white/90 dark:border-white/15 shadow-2xl space-y-3">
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
                          ? 'bg-sky-50 dark:bg-sky-500/20 border-sky-500 shadow-md shadow-sky-500/20'
                          : 'bg-slate-50/90 dark:bg-slate-800/80 border-slate-200/80 dark:border-white/10 hover:border-sky-300'
                      }`}
                    >
                      <div className="w-10 h-10 rounded-xl bg-white border border-slate-200/80 overflow-hidden shrink-0 flex items-center justify-center">
                        <img
                          src={model.referenceImage}
                          alt={model.shortLabel}
                          className="w-full h-full object-contain p-0.5"
                        />
                      </div>
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-slate-900 dark:text-white whitespace-nowrap flex items-center gap-1.5">
                          <span>{model.shortLabel}</span>
                          {model.openFinger && (
                            <span className="px-1.5 py-0.5 rounded-full text-[9px] font-bold bg-amber-100 text-amber-800 dark:bg-amber-500/25 dark:text-amber-200">
                              Open-Tip
                            </span>
                          )}
                          {model.hasDots && (
                            <span className="px-1.5 py-0.5 rounded-full text-[9px] font-bold bg-indigo-100 text-indigo-800 dark:bg-indigo-500/25 dark:text-indigo-200">
                              PVC Dots
                            </span>
                          )}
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
                  <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 flex items-center gap-1 mr-1">
                    <Eye className="w-3 h-3" /> Angle
                  </span>
                  {(Object.keys(CAMERA_PRESETS) as CameraPresetId[]).map((cid) => (
                    <button
                      key={cid}
                      type="button"
                      onClick={() => moveToPreset(cid)}
                      className={`px-2.5 py-1 rounded-full text-[11px] font-semibold cursor-pointer transition-transform hover:scale-105 active:scale-95 ${
                        activeCam === cid
                          ? 'bg-sky-600 text-white shadow-sm'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-sky-100 dark:hover:bg-slate-700'
                      }`}
                    >
                      {CAMERA_PRESETS[cid].label}
                    </button>
                  ))}
                </div>

                <div className="flex items-center gap-1.5">
                  <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 flex items-center gap-1">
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
