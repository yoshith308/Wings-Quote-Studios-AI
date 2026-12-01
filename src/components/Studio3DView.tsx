import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { ChevronDown, ChevronUp, RotateCcw } from 'lucide-react';

type GloveTypeId = 'knitted' | 'nylon' | 'cotton' | 'nitrile';
type CameraPreset = 'hero' | 'palm' | 'cuff' | 'folio';

interface GloveSpec {
  id: GloveTypeId;
  label: string;
  title: string;
  gauge: string;
  composition: string;
  application: string;
  baseColor: number;
  palmCoatColor: number;
  hasPalmDip: boolean;
  hasPvcDots: boolean;
  pvcDotColor: number;
  cuffColor: number;
  overlockHemColor: number;
  roughness: number;
  sheen: number;
  clearcoat: number;
  bumpScale: number;
  boxAccent: number;
}

const GLOVE_SPECS: Record<GloveTypeId, GloveSpec> = {
  knitted: {
    id: 'knitted',
    label: 'Knitted Glove',
    title: '7G Heavy-Gauge Knitted PVC Grip Glove',
    gauge: '7-Gauge / 10-Gauge Seamless Knit',
    composition: '70% Natural Cotton · 30% Polyester Yarn + PVC Grip Dots',
    application: 'General Material Handling, Warehousing & Construction',
    baseColor: 0xe2d6c3,
    palmCoatColor: 0xe2d6c3,
    hasPalmDip: false,
    hasPvcDots: true,
    pvcDotColor: 0x0c4a6e,
    cuffColor: 0xd1c3ab,
    overlockHemColor: 0x0284c7,
    roughness: 0.92,
    sheen: 0.55,
    clearcoat: 0.02,
    bumpScale: 0.068,
    boxAccent: 0x0284c7,
  },
  nylon: {
    id: 'nylon',
    label: 'Nylon Glove',
    title: '13G Seamless Nylon Precision PU-Dipped Glove',
    gauge: '13-Gauge / 15-Gauge Lint-Free Filament',
    composition: '100% Continuous Nylon Liner · Breathable PU Palm Dip',
    application: 'Electronics Assembly, Cleanroom & Automotive Inspection',
    baseColor: 0xf4f8fc,
    palmCoatColor: 0x0284c7,
    hasPalmDip: true,
    hasPvcDots: false,
    pvcDotColor: 0x0284c7,
    cuffColor: 0xe2eef8,
    overlockHemColor: 0x0ea5e9,
    roughness: 0.44,
    sheen: 0.72,
    clearcoat: 0.24,
    bumpScale: 0.022,
    boxAccent: 0x0ea5e9,
  },
  cotton: {
    id: 'cotton',
    label: 'Cotton Glove',
    title: 'Combed Interlock Cotton Inspection Glove',
    gauge: '180 GSM Bleached Interlock Twill',
    composition: '100% Soft Combed Cotton · Fourchette Stitched Fingers',
    application: 'QA Inspection, Archival Handling, Packaging & Liner Use',
    baseColor: 0xede5d7,
    palmCoatColor: 0xede5d7,
    hasPalmDip: false,
    hasPvcDots: false,
    pvcDotColor: 0x94a3b8,
    cuffColor: 0xe2d7c5,
    overlockHemColor: 0x15803d,
    roughness: 0.95,
    sheen: 0.46,
    clearcoat: 0.0,
    bumpScale: 0.044,
    boxAccent: 0x0f766e,
  },
  nitrile: {
    id: 'nitrile',
    label: 'Nitrile Glove',
    title: 'Industrial Textured Nitrile Chemical-Shield Glove',
    gauge: '6-Mil Powder-Free Elastomer',
    composition: '100% Acrylonitrile-Butadiene · Micro-Textured Fingertips',
    application: 'Chemical Processing, Oil Handling & Industrial Hygiene',
    baseColor: 0x0284c7,
    palmCoatColor: 0x0369a1,
    hasPalmDip: false,
    hasPvcDots: false,
    pvcDotColor: 0x0369a1,
    cuffColor: 0x0284c7,
    overlockHemColor: 0x7dd3fc,
    roughness: 0.28,
    sheen: 0.2,
    clearcoat: 0.68,
    bumpScale: 0.014,
    boxAccent: 0x0369a1,
  },
};

const CAMERA_VIEWS: Record<
  CameraPreset,
  { pos: [number, number, number]; target: [number, number, number]; label: string }
> = {
  hero: { pos: [4.2, 2.9, 5.1], target: [0, 1.35, 0], label: 'Hero 3/4' },
  palm: { pos: [0.6, 1.85, 3.85], target: [0.35, 1.45, 0.1], label: 'Palm & Grip' },
  cuff: { pos: [2.8, 1.35, 2.35], target: [0.45, 0.72, 0.1], label: 'Cuff & Weave' },
  folio: { pos: [-2.7, 2.15, 4.1], target: [-1.05, 1.3, -0.1], label: 'A4 Spec' },
};

function createGloveWeaveTextures(type: GloveTypeId): {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
} {
  const size = 256;
  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = size;
  colorCanvas.height = size;
  const cctx = colorCanvas.getContext('2d')!;

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = size;
  bumpCanvas.height = size;
  const bctx = bumpCanvas.getContext('2d')!;

  if (type === 'knitted') {
    cctx.fillStyle = '#e7e0d4';
    cctx.fillRect(0, 0, size, size);
    bctx.fillStyle = '#606060';
    bctx.fillRect(0, 0, size, size);

    // Chunky V-stitch knit ribs
    for (let y = 0; y < size; y += 10) {
      for (let x = 0; x < size; x += 12) {
        cctx.strokeStyle = (x + y) % 24 === 0 ? '#d2c8b8' : '#f2ede4';
        cctx.lineWidth = 2.4;
        cctx.beginPath();
        cctx.moveTo(x, y);
        cctx.lineTo(x + 5, y + 7);
        cctx.lineTo(x + 10, y);
        cctx.stroke();

        bctx.strokeStyle = '#ececec';
        bctx.lineWidth = 2.6;
        bctx.beginPath();
        bctx.moveTo(x, y);
        bctx.lineTo(x + 5, y + 7);
        bctx.lineTo(x + 10, y);
        bctx.stroke();
      }
    }
  } else if (type === 'nylon') {
    cctx.fillStyle = '#f4f8fc';
    cctx.fillRect(0, 0, size, size);
    bctx.fillStyle = '#757575';
    bctx.fillRect(0, 0, size, size);

    // Ultra-fine 13G micro-filament grid
    for (let y = 0; y < size; y += 5) {
      cctx.fillStyle = y % 10 === 0 ? 'rgba(203,221,238,0.45)' : 'rgba(255,255,255,0.6)';
      cctx.fillRect(0, y, size, 2);
      bctx.fillStyle = y % 10 === 0 ? '#a8a8a8' : '#656565';
      bctx.fillRect(0, y, size, 2);
    }
    for (let x = 0; x < size; x += 5) {
      cctx.fillStyle = 'rgba(186,210,234,0.28)';
      cctx.fillRect(x, 0, 1.5, size);
      bctx.fillStyle = 'rgba(220,220,220,0.45)';
      bctx.fillRect(x, 0, 1.5, size);
    }
  } else if (type === 'cotton') {
    cctx.fillStyle = '#efe7da';
    cctx.fillRect(0, 0, size, size);
    bctx.fillStyle = '#707070';
    bctx.fillRect(0, 0, size, size);

    // Interlock combed cotton diagonal twill weave with crisp visible grain
    cctx.strokeStyle = 'rgba(174,160,138,0.52)';
    cctx.lineWidth = 1.8;
    bctx.strokeStyle = '#c8c8c8';
    bctx.lineWidth = 2;
    for (let i = -size; i < size * 2; i += 7) {
      cctx.beginPath();
      cctx.moveTo(i, 0);
      cctx.lineTo(i + size, size);
      cctx.stroke();

      bctx.beginPath();
      bctx.moveTo(i, 0);
      bctx.lineTo(i + size, size);
      bctx.stroke();
    }
  } else {
    // Nitrile micro-pebble matte elastomer
    cctx.fillStyle = '#0284c7';
    cctx.fillRect(0, 0, size, size);
    bctx.fillStyle = '#7f7f7f';
    bctx.fillRect(0, 0, size, size);
    for (let i = 0; i < 1400; i += 1) {
      const px = (i * 73) % size;
      const py = (i * 137) % size;
      cctx.fillStyle = i % 2 === 0 ? 'rgba(125,211,252,0.14)' : 'rgba(3,105,161,0.16)';
      cctx.fillRect(px, py, 2, 2);
      bctx.fillStyle = i % 2 === 0 ? '#9c9c9c' : '#646464';
      bctx.fillRect(px, py, 2, 2);
    }
  }

  const map = new THREE.CanvasTexture(colorCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(3, 3);

  const bumpMap = new THREE.CanvasTexture(bumpCanvas);
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.repeat.set(3, 3);

  return { map, bumpMap };
}

function createProceduralFolioTexture(companyName: string, spec: GloveSpec): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 720;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, 512, 720);

  const hex = `#${spec.boxAccent.toString(16).padStart(6, '0')}`;
  const grad = ctx.createLinearGradient(0, 0, 512, 120);
  grad.addColorStop(0, '#0c4a6e');
  grad.addColorStop(1, hex);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 126);

  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 25px sans-serif';
  ctx.fillText(companyName.slice(0, 26), 34, 56);
  ctx.font = '600 13px sans-serif';
  ctx.fillStyle = '#bae6fd';
  ctx.fillText('OFFICIAL GLOVE SPECIFICATION & QUOTATION', 34, 84);
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 14px monospace';
  ctx.fillText(spec.label.toUpperCase(), 34, 108);

  ctx.fillStyle = '#0f172a';
  ctx.font = 'bold 17px sans-serif';
  ctx.fillText(spec.title.slice(0, 38), 34, 174);

  ctx.fillStyle = '#475569';
  ctx.font = '13px sans-serif';
  ctx.fillText(`Gauge / Weight: ${spec.gauge}`, 34, 206);
  ctx.fillText(`Material: ${spec.composition.slice(0, 48)}`, 34, 228);
  ctx.fillText(`Use: ${spec.application.slice(0, 50)}`, 34, 250);

  ctx.fillStyle = '#0c4a6e';
  ctx.fillRect(34, 286, 444, 34);
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 12px sans-serif';
  ctx.fillText('SPECIFICATION PARAMETER', 48, 308);
  ctx.fillText('STANDARD', 380, 308);

  const rows: [string, string][] = [
    ['EN388 Abrasion & Grip Rating', 'Certified'],
    ['Cuff Construction', 'Overlocked'],
    ['Standard Carton Pack', '240 Pairs'],
    ['Lead Time (Biyagama Plant)', '5–7 Days'],
    ['Base Currency Pricing', 'LKR / USD'],
  ];

  rows.forEach(([k, v], i) => {
    const y = 348 + i * 44;
    ctx.fillStyle = i % 2 === 0 ? '#f8fafc' : '#ffffff';
    ctx.fillRect(34, y - 22, 444, 38);
    ctx.fillStyle = '#1e293b';
    ctx.font = '13px sans-serif';
    ctx.fillText(k, 48, y);
    ctx.fillStyle = '#0369a1';
    ctx.font = 'bold 12px monospace';
    ctx.fillText(v, 368, y);
  });

  ctx.fillStyle = hex;
  ctx.fillRect(0, 682, 512, 38);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createBrushedBumpTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, 256, 256);
  for (let y = 0; y < 256; y += 2) {
    const v = 112 + ((y * 37) % 32);
    ctx.fillStyle = `rgb(${v},${v},${v})`;
    ctx.fillRect(0, y, 256, 1);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 2);
  return tex;
}

function createContactShadowTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(128, 128, 18, 128, 128, 124);
  grad.addColorStop(0, 'rgba(12, 30, 52, 0.42)');
  grad.addColorStop(0.55, 'rgba(12, 30, 52, 0.16)');
  grad.addColorStop(1, 'rgba(12, 30, 52, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 256);
  return new THREE.CanvasTexture(canvas);
}

interface Studio3DViewProps {
  companyName: string;
  isDark: boolean;
}

export const Studio3DView: React.FC<Studio3DViewProps> = ({ companyName, isDark }) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [gloveType, setGloveType] = useState<GloveTypeId>('knitted');
  const [cameraPreset, setCameraPreset] = useState<CameraPreset>('hero');
  const [exploded, setExploded] = useState(0);
  const [dockCollapsed, setDockCollapsed] = useState(false);

  const activeSpec = GLOVE_SPECS[gloveType];

  const stateRef = useRef({
    gloveType,
    exploded,
    isDark,
    companyName,
    targetCamPos: new THREE.Vector3(...CAMERA_VIEWS.hero.pos),
    targetCamLook: new THREE.Vector3(...CAMERA_VIEWS.hero.target),
    cameraTransitionActive: false,
    requestRender: () => {},
  });

  useEffect(() => {
    stateRef.current.gloveType = gloveType;
    stateRef.current.exploded = exploded;
    stateRef.current.isDark = isDark;
    stateRef.current.companyName = companyName;
    stateRef.current.requestRender();
  }, [gloveType, exploded, isDark, companyName]);

  const selectCamera = (preset: CameraPreset) => {
    setCameraPreset(preset);
    stateRef.current.targetCamPos.set(...CAMERA_VIEWS[preset].pos);
    stateRef.current.targetCamLook.set(...CAMERA_VIEWS[preset].target);
    stateRef.current.cameraTransitionActive = true;
    stateRef.current.requestRender();
  };

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = (() => {
      const probe = document.createElement('canvas').getContext('webgl2');
      if (!probe) return true;
      const ext = probe.getExtension('WEBGL_debug_renderer_info');
      const param = ext ? ext.UNMASKED_RENDERER_WEBGL : probe.RENDERER;
      const gpu = String(probe.getParameter(param));
      probe.getExtension('WEBGL_lose_context')?.loseContext();
      return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
    })();

    const width = container.clientWidth || 960;
    const height = container.clientHeight || 580;

    const scene = new THREE.Scene();
    const bgHex = stateRef.current.isDark ? 0x081322 : 0xe9f2fb;
    scene.background = new THREE.Color(bgHex);
    scene.fog = new THREE.FogExp2(bgHex, 0.068);

    const camera = new THREE.PerspectiveCamera(40, width / height, 0.1, 60);
    camera.position.set(...CAMERA_VIEWS.hero.pos);

    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      powerPreference: 'high-performance',
    });
    renderer.setSize(width, height);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.1;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    container.appendChild(renderer.domElement);

    // Mandatory studio environment map
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;
    pmrem.dispose();

    // Balanced warm/cool studio 3-point lighting rig
    const hemi = new THREE.HemisphereLight(0xdbeafe, 0x1e293b, 0.9);
    scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xfff4e6, 2.15);
    keyLight.position.set(5, 7, 4.5);
    keyLight.castShadow = !isSoftwareGl;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.camera.left = -5;
    keyLight.shadow.camera.right = 5;
    keyLight.shadow.camera.top = 5;
    keyLight.shadow.camera.bottom = -5;
    keyLight.shadow.bias = -0.0005;
    keyLight.shadow.normalBias = 0.02;
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x7dd3fc, 1.15);
    rimLight.position.set(-5, 4.5, -4);
    scene.add(rimLight);

    // Pre-generate all 4 glove fabric weave textures + brushed metal bump + contact shadow
    const maxAniso = renderer.capabilities.getMaxAnisotropy();
    const gloveTextures: Record<GloveTypeId, { map: THREE.CanvasTexture; bumpMap: THREE.CanvasTexture }> = {
      knitted: createGloveWeaveTextures('knitted'),
      nylon: createGloveWeaveTextures('nylon'),
      cotton: createGloveWeaveTextures('cotton'),
      nitrile: createGloveWeaveTextures('nitrile'),
    };
    const folioTextures: Record<GloveTypeId, THREE.CanvasTexture> = {
      knitted: createProceduralFolioTexture(stateRef.current.companyName, GLOVE_SPECS.knitted),
      nylon: createProceduralFolioTexture(stateRef.current.companyName, GLOVE_SPECS.nylon),
      cotton: createProceduralFolioTexture(stateRef.current.companyName, GLOVE_SPECS.cotton),
      nitrile: createProceduralFolioTexture(stateRef.current.companyName, GLOVE_SPECS.nitrile),
    };
    Object.values(gloveTextures).forEach((t) => {
      t.map.anisotropy = maxAniso;
      t.bumpMap.anisotropy = maxAniso;
    });
    Object.values(folioTextures).forEach((t) => {
      t.anisotropy = maxAniso;
    });

    const bumpTex = createBrushedBumpTexture();
    const shadowTex = createContactShadowTexture();

    // Ground Cyclorama + Contact Shadow
    const floorMat = new THREE.MeshStandardMaterial({
      color: stateRef.current.isDark ? 0x0b182a : 0xebf3fc,
      roughness: 0.85,
      metalness: 0.04,
    });
    const floor = new THREE.Mesh(new THREE.CylinderGeometry(12, 12, 0.12, 48), floorMat);
    floor.position.y = -0.06;
    floor.receiveShadow = true;
    scene.add(floor);

    const shadowPlane = new THREE.Mesh(
      new THREE.CircleGeometry(3.4, 40),
      new THREE.MeshBasicMaterial({
        map: shadowTex,
        transparent: true,
        depthWrite: false,
        opacity: 0.85,
      })
    );
    shadowPlane.rotation.x = -Math.PI / 2;
    shadowPlane.position.y = 0.018;
    scene.add(shadowPlane);

    // Master Hero Group pivoted flush at y = 0
    const heroGroup = new THREE.Group();
    scene.add(heroGroup);

    // Part 1 & 2: Anodized Stepped Pedestal Base + Chamfered Accent Bevel Ring
    const metalMat = new THREE.MeshPhysicalMaterial({
      color: 0x94b8d8,
      metalness: 0.88,
      roughness: 0.22,
      bumpMap: bumpTex,
      bumpScale: 0.015,
      clearcoat: 0.45,
    });
    const pedestalBase = new THREE.Mesh(new THREE.CylinderGeometry(2.4, 2.6, 0.22, 48), metalMat);
    pedestalBase.position.y = 0.11;
    pedestalBase.castShadow = true;
    pedestalBase.receiveShadow = true;
    heroGroup.add(pedestalBase);

    const accentMat = new THREE.MeshStandardMaterial({
      color: GLOVE_SPECS.knitted.boxAccent,
      roughness: 0.24,
      metalness: 0.42,
    });
    const bevelRing = new THREE.Mesh(new THREE.TorusGeometry(2.39, 0.045, 16, 64), accentMat);
    bevelRing.rotation.x = Math.PI / 2;
    bevelRing.position.y = 0.22;
    heroGroup.add(bevelRing);

    // =========================================================================
    // COMPOSITE ANATOMICAL 5-FINGER INDUSTRIAL GLOVE ASSEMBLY (12+ PARTS)
    // =========================================================================
    const gloveStageGroup = new THREE.Group();
    gloveStageGroup.position.set(0.42, 0.22, 0.15);
    heroGroup.add(gloveStageGroup);

    // Brushed Steel Glove Display Stand Post + Collar
    const standBase = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.56, 0.12, 32), metalMat);
    standBase.position.y = 0.06;
    standBase.castShadow = true;
    gloveStageGroup.add(standBase);

    const standPost = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.14, 0.42, 24), metalMat);
    standPost.position.y = 0.31;
    gloveStageGroup.add(standPost);

    // Glove Sub-Group (lifts cleanly during exploded view)
    const gloveAssembly = new THREE.Group();
    gloveAssembly.position.set(0, 0.46, 0);
    gloveAssembly.rotation.y = -0.18;
    gloveStageGroup.add(gloveAssembly);

    const initSpec = GLOVE_SPECS[stateRef.current.gloveType];
    const gloveBodyMat = new THREE.MeshPhysicalMaterial({
      color: initSpec.baseColor,
      map: gloveTextures[stateRef.current.gloveType].map,
      bumpMap: gloveTextures[stateRef.current.gloveType].bumpMap,
      bumpScale: initSpec.bumpScale,
      roughness: initSpec.roughness,
      metalness: 0.02,
      sheen: initSpec.sheen,
      sheenRoughness: 0.65,
      clearcoat: initSpec.clearcoat,
      clearcoatRoughness: 0.25,
    });

    const cuffMat = new THREE.MeshPhysicalMaterial({
      color: initSpec.cuffColor,
      map: gloveTextures[stateRef.current.gloveType].map,
      bumpMap: gloveTextures[stateRef.current.gloveType].bumpMap,
      bumpScale: initSpec.bumpScale * 1.15,
      roughness: Math.min(0.98, initSpec.roughness + 0.04),
      metalness: 0.02,
      sheen: initSpec.sheen,
    });

    const hemMat = new THREE.MeshStandardMaterial({
      color: initSpec.overlockHemColor,
      roughness: 0.55,
      metalness: 0.08,
    });

    const palmDipMat = new THREE.MeshPhysicalMaterial({
      color: initSpec.palmCoatColor,
      roughness: 0.28,
      metalness: 0.05,
      clearcoat: 0.58,
      clearcoatRoughness: 0.22,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });

    // Part 3: Ribbed Elastic Wrist Cuff + Overlocked Hem Band
    const wristCuff = new THREE.Mesh(
      new THREE.CylinderGeometry(0.37, 0.41, 0.54, 28),
      cuffMat
    );
    wristCuff.scale.set(1.18, 1, 0.58);
    wristCuff.position.y = 0.27;
    wristCuff.castShadow = true;
    gloveAssembly.add(wristCuff);

    const cuffRibGroup = new THREE.Group();
    for (let r = 0; r < 5; r += 1) {
      const rib = new THREE.Mesh(new THREE.TorusGeometry(0.39, 0.022, 10, 32), cuffMat);
      rib.rotation.x = Math.PI / 2;
      rib.scale.set(1.18, 0.58, 1);
      rib.position.y = 0.1 + r * 0.095;
      cuffRibGroup.add(rib);
    }
    gloveAssembly.add(cuffRibGroup);

    const overlockHem = new THREE.Mesh(new THREE.TorusGeometry(0.41, 0.032, 12, 36), hemMat);
    overlockHem.rotation.x = Math.PI / 2;
    overlockHem.scale.set(1.19, 0.6, 1);
    overlockHem.position.y = 0.02;
    gloveAssembly.add(overlockHem);

    // Part 4: Sculpted Beveled Ergonomic Palm (ExtrudeGeometry)
    const palmShape = new THREE.Shape();
    palmShape.moveTo(-0.42, 0.0);
    palmShape.bezierCurveTo(-0.56, 0.24, -0.58, 0.72, -0.46, 0.96);
    palmShape.bezierCurveTo(-0.22, 1.06, 0.24, 1.06, 0.48, 0.92);
    palmShape.bezierCurveTo(0.57, 0.66, 0.54, 0.24, 0.42, 0.0);
    palmShape.closePath();

    const palmGeo = new THREE.ExtrudeGeometry(palmShape, {
      depth: 0.22,
      bevelEnabled: true,
      bevelSegments: 5,
      steps: 1,
      bevelSize: 0.11,
      bevelThickness: 0.12,
    });
    palmGeo.center();
    const palmMesh = new THREE.Mesh(palmGeo, gloveBodyMat);
    palmMesh.position.set(0, 0.96, 0);
    palmMesh.castShadow = true;
    palmMesh.receiveShadow = true;
    gloveAssembly.add(palmMesh);

    // Optional PU Palm Dip Shell (for Nylon Precision Glove)
    const palmDipGroup = new THREE.Group();
    const palmDipMesh = new THREE.Mesh(palmGeo, palmDipMat);
    palmDipMesh.position.set(0, 0.97, 0.038);
    palmDipMesh.scale.set(0.99, 0.98, 0.88);
    palmDipGroup.add(palmDipMesh);

    // Parts 5–9: 4 Articulated Fingers + Opposable Thumb
    const fingerSpecs: {
      x: number;
      y: number;
      len: number;
      rad: number;
      rotZ: number;
      rotX: number;
    }[] = [
      { x: -0.37, y: 1.44, len: 0.72, rad: 0.118, rotZ: 0.09, rotX: 0.08 }, // Index
      { x: -0.11, y: 1.49, len: 0.82, rad: 0.122, rotZ: 0.02, rotX: 0.07 }, // Middle
      { x: 0.15, y: 1.45, len: 0.75, rad: 0.116, rotZ: -0.04, rotX: 0.09 }, // Ring
      { x: 0.39, y: 1.35, len: 0.58, rad: 0.104, rotZ: -0.11, rotX: 0.11 }, // Pinky
    ];

    fingerSpecs.forEach((f) => {
      const fGroup = new THREE.Group();
      fGroup.position.set(f.x, f.y, 0.01);
      fGroup.rotation.z = f.rotZ;
      fGroup.rotation.x = f.rotX;

      const capsule = new THREE.Mesh(
        new THREE.CapsuleGeometry(f.rad, f.len, 8, 16),
        gloveBodyMat
      );
      capsule.position.y = f.len * 0.5;
      capsule.castShadow = true;
      fGroup.add(capsule);
      gloveAssembly.add(fGroup);

      // PU Dip finger sleeve (shown on Nylon glove)
      const dipFingerGroup = new THREE.Group();
      dipFingerGroup.position.set(f.x, f.y, 0.035);
      dipFingerGroup.rotation.z = f.rotZ;
      dipFingerGroup.rotation.x = f.rotX;
      const dipCap = new THREE.Mesh(
        new THREE.CapsuleGeometry(f.rad * 1.02, f.len * 0.94, 8, 14),
        palmDipMat
      );
      dipCap.position.y = f.len * 0.52;
      dipCap.scale.set(1, 1, 0.86);
      dipFingerGroup.add(dipCap);
      palmDipGroup.add(dipFingerGroup);
    });

    // Opposable Thumb (angled out on the left side)
    const thumbGroup = new THREE.Group();
    thumbGroup.position.set(-0.54, 0.94, 0.08);
    thumbGroup.rotation.z = 0.68;
    thumbGroup.rotation.x = 0.24;
    const thumbMesh = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.132, 0.56, 8, 16),
      gloveBodyMat
    );
    thumbMesh.position.y = 0.28;
    thumbMesh.castShadow = true;
    thumbGroup.add(thumbMesh);
    gloveAssembly.add(thumbGroup);

    const thumbDipGroup = new THREE.Group();
    thumbDipGroup.position.set(-0.54, 0.95, 0.105);
    thumbDipGroup.rotation.z = 0.68;
    thumbDipGroup.rotation.x = 0.24;
    const thumbDip = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.135, 0.52, 8, 14),
      palmDipMat
    );
    thumbDip.position.y = 0.3;
    thumbDip.scale.set(1, 1, 0.86);
    thumbDipGroup.add(thumbDip);
    palmDipGroup.add(thumbDipGroup);

    palmDipGroup.visible = initSpec.hasPalmDip;
    gloveAssembly.add(palmDipGroup);

    // Part 10: InstancedMesh PVC Grip Dots proudly seated on Knitted Glove palm, fingers & thumb
    // Note: palmGeo centered has half-thickness = (0.22 + 2 * 0.12) / 2 = 0.23, so palm dots sit at z = +0.242
    const dotMat = new THREE.MeshPhysicalMaterial({
      color: initSpec.pvcDotColor,
      roughness: 0.26,
      metalness: 0.08,
      clearcoat: 0.72,
    });
    const dotPositions: [number, number, number][] = [];
    // Palm grid of PVC grip dots
    for (let row = 0; row < 5; row += 1) {
      for (let col = 0; col < 5; col += 1) {
        const px = -0.32 + col * 0.16;
        const py = 0.64 + row * 0.155;
        dotPositions.push([px, py, 0.242]);
      }
    }
    // Finger grip dots (compute front surface accounting for finger tilt rotX)
    fingerSpecs.forEach((f) => {
      for (let k = 0; k < 3; k += 1) {
        const dist = 0.18 + k * (f.len * 0.27);
        const dy = f.y + dist;
        const dx = f.x - Math.sin(f.rotZ) * dist;
        const dz = 0.01 + Math.sin(f.rotX) * dist + f.rad + 0.014;
        dotPositions.push([dx, dy, dz]);
      }
    });
    // Thumb grip dots
    for (let t = 0; t < 3; t += 1) {
      const dist = 0.16 + t * 0.16;
      const dx = -0.54 - Math.sin(0.68) * dist;
      const dy = 0.94 + Math.cos(0.68) * dist;
      const dz = 0.08 + Math.sin(0.24) * dist + 0.135;
      dotPositions.push([dx, dy, dz]);
    }
    const dotGeo = new THREE.SphereGeometry(0.036, 10, 10);
    const pvcDotsMesh = new THREE.InstancedMesh(dotGeo, dotMat, dotPositions.length);
    const dummy = new THREE.Object3D();
    dotPositions.forEach(([x, y, z], idx) => {
      dummy.position.set(x, y, z);
      dummy.scale.set(1, 1, 0.52);
      dummy.updateMatrix();
      pvcDotsMesh.setMatrixAt(idx, dummy.matrix);
    });
    pvcDotsMesh.instanceMatrix.needsUpdate = true;
    pvcDotsMesh.computeBoundingSphere();
    pvcDotsMesh.visible = initSpec.hasPvcDots;
    gloveAssembly.add(pvcDotsMesh);

    // Part 11: Stitched Cotton Tailored Pintuck Ribs & Wrist Cuff Seam (visible on Cotton Glove)
    const stitchGroup = new THREE.Group();
    const stitchMat = new THREE.MeshStandardMaterial({
      color: 0xbcae98,
      roughness: 0.88,
      metalness: 0,
    });
    // 3 classic pintuck ribs on back of hand + subtle palm contour seams
    [-0.19, 0, 0.19].forEach((sx) => {
      const backRib = new THREE.Mesh(new THREE.CapsuleGeometry(0.018, 0.58, 4, 8), stitchMat);
      backRib.position.set(sx, 0.98, -0.236);
      stitchGroup.add(backRib);

      const frontRib = new THREE.Mesh(new THREE.CapsuleGeometry(0.012, 0.5, 4, 8), stitchMat);
      frontRib.position.set(sx, 0.98, 0.236);
      stitchGroup.add(frontRib);
    });
    const wristSeam = new THREE.Mesh(new THREE.TorusGeometry(0.41, 0.018, 10, 36), stitchMat);
    wristSeam.rotation.x = Math.PI / 2;
    wristSeam.scale.set(1.18, 0.6, 1);
    wristSeam.position.y = 0.52;
    stitchGroup.add(wristSeam);
    stitchGroup.visible = stateRef.current.gloveType === 'cotton';
    gloveAssembly.add(stitchGroup);

    // =========================================================================
    // PART 12: REFRACTIVE LIQUID GLASS A4 SPEC FOLIO PLAQUE
    // =========================================================================
    const folioGroup = new THREE.Group();
    folioGroup.position.set(-1.12, 0.22, -0.18);
    folioGroup.rotation.y = 0.36;
    heroGroup.add(folioGroup);

    const standRail = new THREE.Mesh(new THREE.BoxGeometry(1.42, 0.14, 0.42), metalMat);
    standRail.position.y = 0.07;
    standRail.castShadow = true;
    folioGroup.add(standRail);

    const glassFrameMat = new THREE.MeshPhysicalMaterial({
      color: 0xe0f2fe,
      roughness: 0.08,
      metalness: 0.05,
      transmission: isSoftwareGl ? 0 : 0.88,
      transparent: true,
      opacity: isSoftwareGl ? 0.38 : 1,
      ior: 1.52,
      thickness: 0.4,
      clearcoat: 1,
      depthWrite: false,
    });
    const glassPlaque = new THREE.Mesh(new THREE.BoxGeometry(1.52, 2.08, 0.09), glassFrameMat);
    glassPlaque.position.set(0, 1.16, 0);
    glassPlaque.rotation.x = -0.14;
    glassPlaque.renderOrder = 2;
    folioGroup.add(glassPlaque);

    const folioFaceMat = new THREE.MeshStandardMaterial({
      map: folioTextures[stateRef.current.gloveType],
      color: 0xffffff,
      roughness: 0.42,
      metalness: 0.05,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    const folioFace = new THREE.Mesh(new THREE.PlaneGeometry(1.36, 1.92), folioFaceMat);
    folioFace.position.set(0, 1.16, 0.049);
    folioFace.rotation.x = -0.14;
    folioGroup.add(folioFace);

    // OrbitControls
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.set(...CAMERA_VIEWS.hero.target);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.07;
    controls.minDistance = 2.4;
    controls.maxDistance = 12;
    controls.maxPolarAngle = Math.PI / 2 - 0.04;
    controls.update();

    controls.addEventListener('start', () => {
      stateRef.current.cameraTransitionActive = false;
    });

    // Software-WebGL safe on-demand rendering with afterDraw()
    let frameId = 0;
    let renderBusy = false;
    let renderDirty = false;
    let disposed = false;
    let lastTime = performance.now();
    let currentExploded = 0;
    let appliedGloveType: GloveTypeId = stateRef.current.gloveType;

    function afterDraw(cb: () => void) {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (disposed) return;
        const status = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (status === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    }

    function applyDynamicState(dt: number): boolean {
      const st = stateRef.current;

      if (appliedGloveType !== st.gloveType) {
        appliedGloveType = st.gloveType;
        const spec = GLOVE_SPECS[st.gloveType];
        const tex = gloveTextures[st.gloveType];

        gloveBodyMat.color.setHex(spec.baseColor);
        gloveBodyMat.map = tex.map;
        gloveBodyMat.bumpMap = tex.bumpMap;
        gloveBodyMat.bumpScale = spec.bumpScale;
        gloveBodyMat.roughness = spec.roughness;
        gloveBodyMat.sheen = spec.sheen;
        gloveBodyMat.clearcoat = spec.clearcoat;
        gloveBodyMat.needsUpdate = true;

        cuffMat.color.setHex(spec.cuffColor);
        cuffMat.map = tex.map;
        cuffMat.bumpMap = tex.bumpMap;
        cuffMat.bumpScale = spec.bumpScale * 1.15;
        cuffMat.roughness = Math.min(0.98, spec.roughness + 0.04);
        cuffMat.sheen = spec.sheen;
        cuffMat.needsUpdate = true;

        hemMat.color.setHex(spec.overlockHemColor);
        palmDipMat.color.setHex(spec.palmCoatColor);
        dotMat.color.setHex(spec.pvcDotColor);
        accentMat.color.setHex(spec.boxAccent);

        palmDipGroup.visible = spec.hasPalmDip;
        pvcDotsMesh.visible = spec.hasPvcDots;
        cuffRibGroup.visible = st.gloveType === 'knitted' || st.gloveType === 'nylon';
        stitchGroup.visible = st.gloveType === 'cotton';

        folioFaceMat.map = folioTextures[st.gloveType];
        folioFaceMat.needsUpdate = true;
      }

      const nextBg = st.isDark ? 0x081322 : 0xe9f2fb;
      (scene.background as THREE.Color).setHex(nextBg);
      (scene.fog as THREE.FogExp2).color.setHex(nextBg);
      floorMat.color.setHex(st.isDark ? 0x0b182a : 0xebf3fc);

      let keepAnimating = false;

      currentExploded = THREE.MathUtils.damp(currentExploded, st.exploded, 7, dt);
      if (Math.abs(currentExploded - st.exploded) > 0.004) {
        keepAnimating = true;
      }

      gloveStageGroup.position.x = 0.42 + currentExploded * 0.45;
      gloveAssembly.position.y = 0.46 + currentExploded * 0.55;
      palmDipGroup.position.z = currentExploded * 0.35;
      pvcDotsMesh.position.z = currentExploded * 0.42;
      folioGroup.position.x = -1.12 - currentExploded * 0.48;
      glassPlaque.position.z = currentExploded * 0.24;

      if (st.cameraTransitionActive) {
        const k = 1 - Math.exp(-6.5 * dt);
        camera.position.lerp(st.targetCamPos, k);
        controls.target.lerp(st.targetCamLook, k);
        if (
          camera.position.distanceTo(st.targetCamPos) < 0.02 &&
          controls.target.distanceTo(st.targetCamLook) < 0.02
        ) {
          camera.position.copy(st.targetCamPos);
          controls.target.copy(st.targetCamLook);
          st.cameraTransitionActive = false;
        } else {
          keepAnimating = true;
        }
      }

      controls.update();
      return keepAnimating;
    }

    function requestRender() {
      if (disposed) return;
      if (renderBusy) {
        renderDirty = true;
        return;
      }
      renderBusy = true;
      frameId = requestAnimationFrame(() => {
        if (disposed) return;
        renderDirty = false;
        const now = performance.now();
        const dt = Math.min(Math.max((now - lastTime) / 1000, 0.004), 0.05);
        lastTime = now;

        const needMore = applyDynamicState(dt);
        renderer.render(scene, camera);

        const done = () => {
          renderBusy = false;
          if (!disposed && (renderDirty || needMore)) {
            requestRender();
          }
        };
        if (isSoftwareGl) afterDraw(done);
        else done();
      });
    }

    stateRef.current.requestRender = requestRender;
    controls.addEventListener('change', requestRender);

    const onResize = () => {
      if (!container || disposed) return;
      const w = container.clientWidth || 960;
      const h = container.clientHeight || 580;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      requestRender();
    };
    window.addEventListener('resize', onResize);

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }
    requestRender();

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      window.removeEventListener('resize', onResize);
      controls.dispose();
      envTex.dispose();
      Object.values(gloveTextures).forEach((t) => {
        t.map.dispose();
        t.bumpMap.dispose();
      });
      Object.values(folioTextures).forEach((t) => t.dispose());
      bumpTex.dispose();
      shadowTex.dispose();
      scene.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          obj.geometry?.dispose();
          if (Array.isArray(obj.material)) {
            obj.material.forEach((m) => m.dispose());
          } else {
            obj.material?.dispose();
          }
        }
      });
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, []);

  return (
    <div className="max-w-[1440px] mx-auto px-4 sm:px-6 pb-28">
      <div className="relative rounded-[30px] overflow-hidden border border-slate-900/10 dark:border-sky-200/15 shadow-2xl h-[74vh] min-h-[540px] bg-[#e9f2fb] dark:bg-[#081322]">
        {/* Isolated WebGL Canvas Container */}
        <div ref={mountRef} className="w-full h-full" />

        {/* Minimal Top-Left Glove Specification Badge (solid translucent rgba — no backdrop-filter over WebGL) */}
        <div
          data-testid="studio3d-spec-badge"
          className="absolute top-4 left-4 z-10 px-4 py-3 rounded-2xl border border-slate-900/10 dark:border-sky-300/20 shadow-sm max-w-sm"
          style={{
            backgroundColor: isDark ? 'rgba(10, 25, 47, 0.92)' : 'rgba(255, 255, 255, 0.94)',
          }}
        >
          <p className="text-[11px] font-semibold text-sky-700 dark:text-sky-300">
            3D Industrial Glove Studio · {activeSpec.gauge}
          </p>
          <h1 className="text-sm font-display font-bold text-slate-900 dark:text-white mt-0.5">
            {activeSpec.title}
          </h1>
          <p className="text-[11px] text-slate-600 dark:text-slate-300 mt-1">
            {activeSpec.composition}
          </p>
        </div>

        {/* Collapsible Unified Bottom Control Dock */}
        <div className="absolute bottom-4 left-1/2 -translate-x-1/2 z-10 flex flex-col items-center max-w-[94%]">
          <button
            type="button"
            onClick={() => setDockCollapsed((v) => !v)}
            className="mb-1.5 px-3 py-1 rounded-full text-[11px] font-semibold border border-slate-900/10 dark:border-sky-300/20 text-slate-700 dark:text-slate-200 flex items-center gap-1 cursor-pointer shadow-sm"
            style={{
              backgroundColor: isDark ? 'rgba(10, 25, 47, 0.94)' : 'rgba(255, 255, 255, 0.95)',
            }}
          >
            {dockCollapsed ? (
              <>
                <ChevronUp className="w-3.5 h-3.5" />
                <span>Show Glove Controls</span>
              </>
            ) : (
              <>
                <ChevronDown className="w-3.5 h-3.5" />
                <span>Hide Controls</span>
              </>
            )}
          </button>

          {!dockCollapsed && (
            <div
              className="rounded-2xl border border-slate-900/10 dark:border-sky-300/20 px-4 py-3 shadow-lg flex flex-wrap items-center justify-center gap-4"
              style={{
                backgroundColor: isDark ? 'rgba(10, 25, 47, 0.94)' : 'rgba(255, 255, 255, 0.96)',
              }}
            >
              {/* Glove Type Selector (Knitted, Nylon, Cotton, Nitrile) */}
              <div className="flex items-center gap-1.5 flex-wrap justify-center">
                {(Object.keys(GLOVE_SPECS) as GloveTypeId[]).map((id) => (
                  <button
                    key={id}
                    type="button"
                    data-testid={`glove-type-${id}`}
                    onClick={() => setGloveType(id)}
                    className={`px-3 py-1.5 rounded-xl text-xs font-semibold cursor-pointer transition-colors ${
                      gloveType === id
                        ? 'bg-sky-600 text-white shadow-sm'
                        : 'bg-slate-900/5 dark:bg-white/10 text-slate-700 dark:text-slate-200 hover:bg-sky-500/15'
                    }`}
                  >
                    {GLOVE_SPECS[id].label}
                  </button>
                ))}
              </div>

              <div className="h-5 w-px bg-slate-900/15 dark:bg-white/15 hidden sm:block" />

              {/* Exploded Layer Slider */}
              <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-200">
                <span className="font-medium">Explode</span>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.02}
                  value={exploded}
                  onChange={(e) => setExploded(Number(e.target.value))}
                  className="w-24 accent-sky-600"
                />
              </label>

              {/* Camera Presets */}
              <div className="flex items-center gap-1.5">
                {(Object.keys(CAMERA_VIEWS) as CameraPreset[]).map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => selectCamera(c)}
                    className={`px-2.5 py-1.5 rounded-xl text-xs font-medium cursor-pointer transition-colors ${
                      cameraPreset === c
                        ? 'bg-slate-900 dark:bg-sky-500 text-white'
                        : 'bg-slate-900/5 dark:bg-white/10 text-slate-700 dark:text-slate-200'
                    }`}
                  >
                    {CAMERA_VIEWS[c].label}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => {
                    setExploded(0);
                    selectCamera('hero');
                  }}
                  aria-label="Reset 3D camera"
                  className="p-1.5 rounded-xl bg-slate-900/5 dark:bg-white/10 text-slate-700 dark:text-slate-200 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
