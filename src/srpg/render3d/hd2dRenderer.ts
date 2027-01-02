/**
 * Three.js HD-2D Diorama Renderer for Battle-Forge SRPG.
 * Combines 3D elevated terrain blocks (hex or square), crisp NearestFilter pixel-art
 * billboard sprites with Normal Map dynamic lighting, real-time 3D shadows, weather
 * particles, flickering fire lights, rim light, and post-processing: ambient occlusion, sun
 * shafts, distance haze, bloom, tilt-shift depth of field and ACES tone mapping.
 */
import { type Hex } from '@battle-forge/hexgrid';
import type { FieldUnit, Weather } from '@battle-forge/rtk-rules';
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { BokehPass } from 'three/examples/jsm/postprocessing/BokehPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import {
  type AnimatedSpriteAsset,
  type SpriteDirection,
  animatedSpriteFor,
  terrainPbrFor,
  unitSpriteUrl,
} from '../../shared/assets.ts';
import { AtmospherePass, type RimUniforms, addRimLight } from './atmospherePass.ts';
import { type GridGeometryAdapter, type GridShape, createGridAdapter, terrainElevation } from './gridAdapter.ts';

export interface Hd2dRenderInput {
  hexes: Array<{ hex: Hex; key: string; terrainId: string; broken: boolean }>;
  units: Array<{
    unit: FieldUnit;
    officerId: string;
    unitTypeSpec: { id?: string; moveType?: string; line?: string; spriteAssetId?: string } | undefined;
    level: number;
    done: boolean;
    ctActive: boolean;
    selected: boolean;
    facing: SpriteDirection;
  }>;
  moveHexes: Set<string>;
  targetHexes: Set<string>;
  targetColor: number;
  dangerHexes: Set<string>;
  villageHexes: Set<string>;
  fireHexes: Set<string>;
  hoverKey: string | null;
  weather: Weather;
  walkAnim?: { unitId: string; fromKey: string; toKey: string; start: number; dur: number } | null;
}

const TERRAIN_COLORS: Record<string, [string, string]> = {
  plain: ['#b8b07e', '#9c9466'],
  grass: ['#6c9452', '#52783c'],
  forest: ['#3f6938', '#2c4d27'],
  mountain: ['#7d7163', '#5c5247'],
  river: ['#3a76a8', '#265680'],
  village: ['#b5895e', '#8f6944'],
  wall: ['#565963', '#3b3e46'],
  gate: ['#7d522c', '#57361a'],
  gate_broken: ['#998365', '#736047'],
  town: ['#a69d88', '#807866'],
  castle: ['#c9ad59', '#99803a'],
};

/** Procedural crisp 32x32 pixel-art texture for a terrain when no custom PBR texture is bound. */
function makePixelTerrainTexture(terrainId: string, broken: boolean): THREE.CanvasTexture {
  const key = terrainId === 'gate' && broken ? 'gate_broken' : terrainId;
  const [c1, c2] = TERRAIN_COLORS[key] ?? ['#999', '#777'];
  const c = document.createElement('canvas');
  c.width = 32;
  c.height = 32;
  const g = c.getContext('2d')!;
  g.fillStyle = c1;
  g.fillRect(0, 0, 32, 32);
  let seed = [...key].reduce((a, ch) => a * 31 + ch.charCodeAt(0), 7);
  const rnd = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  g.fillStyle = c2;
  for (let y = 0; y < 32; y += 2) {
    for (let x = 0; x < 32; x += 2) {
      if (rnd() > 0.62) g.fillRect(x, y, 2, 2);
    }
  }
  if (key === 'river') {
    g.fillStyle = 'rgba(180,225,255,0.45)';
    for (let i = 0; i < 6; i++) g.fillRect(Math.floor(rnd() * 24), Math.floor(rnd() * 30), 6, 2);
  } else if (key === 'wall' || key === 'castle' || key === 'town') {
    g.fillStyle = 'rgba(0,0,0,0.18)';
    for (let y = 0; y < 32; y += 8) g.fillRect(0, y, 32, 1);
    for (let y = 0; y < 32; y += 8) for (let x = (y % 16 ? 4 : 0); x < 32; x += 8) g.fillRect(x, y, 1, 8);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Procedural crisp 24x32 pixel billboard tree for forest diorama depth. */
function makePixelTreeTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 24;
  c.height = 32;
  const g = c.getContext('2d')!;
  // Trunk
  g.fillStyle = '#5c3c24';
  g.fillRect(10, 20, 4, 12);
  g.fillStyle = '#3d2615';
  g.fillRect(12, 20, 2, 12);
  // Foliage clusters
  const drawBlob = (cx: number, cy: number, r: number, color: string) => {
    g.fillStyle = color;
    for (let y = -r; y <= r; y++) {
      for (let x = -r; x <= r; x++) {
        if (x * x + y * y <= r * r) g.fillRect(cx + x, cy + y, 1, 1);
      }
    }
  };
  drawBlob(12, 14, 9, '#1f4222');
  drawBlob(11, 12, 8, '#2f6132');
  drawBlob(10, 10, 6, '#468243');
  drawBlob(9, 8, 3, '#6ba65a');
  const tex = new THREE.CanvasTexture(c);
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Procedural fallback pixel token when a unit has no sprite image. */
function makeGlyphTexture(glyph: string, bg: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const g = c.getContext('2d')!;
  g.beginPath();
  g.arc(32, 32, 26, 0, Math.PI * 2);
  g.fillStyle = bg;
  g.fill();
  g.lineWidth = 4;
  g.strokeStyle = '#18181c';
  g.stroke();
  g.fillStyle = '#fff';
  g.font = 'bold 30px "Noto Sans TC", "Microsoft JhengHei", sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(glyph, 32, 34);
  const tex = new THREE.CanvasTexture(c);
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestFilter;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Soft round shadow that pins a billboard to the ground. */
function makeContactShadowTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(32, 32, 2, 32, 32, 32);
  grad.addColorStop(0, 'rgba(8,6,16,0.85)');
  grad.addColorStop(0.45, 'rgba(8,6,16,0.5)');
  grad.addColorStop(1, 'rgba(8,6,16,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

interface UnitVisual {
  group: THREE.Group;
  billboard: THREE.Mesh;
  mat: THREE.MeshStandardMaterial;
  ring: THREE.Mesh;
  hpBg: THREE.Mesh;
  hpFill: THREE.Mesh;
  sheetUrl: string;
  normalUrl: string;
  animSpec: AnimatedSpriteAsset | null;
}

export class Hd2dViewport {
  readonly domElement: HTMLCanvasElement;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private composer: EffectComposer;
  private bokeh: BokehPass;
  private bloom: UnrealBloomPass;
  private atmosphere: AtmospherePass;
  private adapter: GridGeometryAdapter;

  private sun: THREE.DirectionalLight;
  private hemi: THREE.HemisphereLight;
  private heroLight: THREE.PointLight;
  private fireLights: THREE.PointLight[] = [];

  private terrainGroup = new THREE.Group();
  private propGroup = new THREE.Group();
  private overlayGroup = new THREE.Group();
  private unitGroup = new THREE.Group();
  private rainPoints: THREE.Points | null = null;

  private tileMeshes = new Map<string, { mesh: THREE.Mesh; hex: Hex; topY: number; terrainId: string; broken: boolean }>();
  private unitVisuals = new Map<string, UnitVisual>();
  private texCache = new Map<string, THREE.Texture>();
  private terrainTexCache = new Map<string, THREE.Texture>();
  private treeTex = makePixelTreeTexture();
  private contactGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  private contactMat = new THREE.MeshBasicMaterial({ map: makeContactShadowTexture(), transparent: true, depthWrite: false });
  private rim: RimUniforms = { uRimColor: { value: new THREE.Color() }, uRimDir: { value: new THREE.Vector2(1, 1) } };
  private rimBase = new THREE.Color('#ffe2b0');
  private distanceFog = new THREE.FogExp2('#1c2230', 0.015);
  private texLoader = new THREE.TextureLoader();

  private camTarget = new THREE.Vector3(0, 0.5, 0);
  private camYaw = 0; // radians around Y (0 = looking -Z, classic front-facing JRPG)
  private camPitch = 0.72; // ~41 deg downward tilt
  private camDist = 18;
  private effectsEnabled = true;

  private raycaster = new THREE.Raycaster();
  private pointerNdc = new THREE.Vector2();
  private dragging = false;
  private dragBtn = 0;
  private lastPtr = { x: 0, y: 0 };
  private dragDist = 0;
  private raf = 0;
  private lastInput: Hd2dRenderInput | null = null;
  private mapSignature = '';

  onHover?: (hex: Hex | null) => void;
  onClick?: (hex: Hex) => void;

  constructor(width = 900, height = 600, shape: GridShape = 'hex') {
    this.adapter = createGridAdapter(shape, 1.0);
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.setSize(width, height, false);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.12;
    this.domElement = this.renderer.domElement;
    this.domElement.style.borderRadius = '8px';
    this.domElement.style.maxWidth = '100%';
    this.domElement.style.display = 'block';
    this.domElement.style.cursor = 'pointer';

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#181c26');

    // Narrow 30° FOV creates the signature HD-2D tabletop miniature diorama look
    this.camera = new THREE.PerspectiveCamera(30, width / height, 0.5, 160);

    this.hemi = new THREE.HemisphereLight('#d9e8ff', '#4a3d2e', 0.72);
    this.scene.add(this.hemi);

    this.sun = new THREE.DirectionalLight('#fff2d6', 2.0);
    this.sun.position.set(14, 24, 16);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.camera.near = 2;
    this.sun.shadow.camera.far = 80;
    const d = 26;
    this.sun.shadow.camera.left = -d;
    this.sun.shadow.camera.right = d;
    this.sun.shadow.camera.top = d;
    this.sun.shadow.camera.bottom = -d;
    this.sun.shadow.bias = -0.0005;
    this.scene.add(this.sun);
    this.scene.add(this.sun.target);

    // Warm lantern light following selected unit (highlights pixel _normal.png edges!)
    this.heroLight = new THREE.PointLight('#ffbe73', 2.2, 8, 1.5);
    this.heroLight.visible = false;
    this.scene.add(this.heroLight);

    this.scene.add(this.terrainGroup, this.propGroup, this.overlayGroup, this.unitGroup);

    // Post-processing: ambient occlusion + sun shafts + haze, bloom, tilt-shift depth of field, ACES output
    this.composer = new EffectComposer(this.renderer);
    this.atmosphere = new AtmospherePass(this.scene, this.camera);
    this.composer.addPass(this.atmosphere);
    this.bloom = new UnrealBloomPass(new THREE.Vector2(width, height), 0.28, 0.45, 0.85);
    this.composer.addPass(this.bloom);
    this.bokeh = new BokehPass(this.scene, this.camera, {
      focus: this.camDist,
      aperture: 0.00022,
      maxblur: 0.007,
    });
    this.composer.addPass(this.bokeh);
    // The passes above work in linear light; tone mapping and sRGB conversion happen only here.
    this.composer.addPass(new OutputPass());

    this.setEffectsEnabled(true);
    this.bindEvents();
    this.startLoop();
  }

  setGridShape(shape: GridShape): void {
    if (this.adapter.shape === shape) return;
    this.adapter = createGridAdapter(shape, 1.0);
    this.mapSignature = '';
    if (this.lastInput) this.sync(this.lastInput);
  }

  getGridShape(): GridShape {
    return this.adapter.shape;
  }

  setDofEnabled(on: boolean): void {
    this.bokeh.enabled = on;
  }

  /** Ambient occlusion, contact shadows, sun shafts, haze, rim light and the stronger bloom; off = the plain look. */
  setEffectsEnabled(on: boolean): void {
    this.effectsEnabled = on;
    this.atmosphere.enabledEffects = on;
    this.contactMat.visible = on;
    this.scene.fog = on ? null : this.distanceFog;
    this.bloom.strength = on ? 0.32 : 0.28;
    this.bloom.radius = on ? 0.55 : 0.45;
    this.bloom.threshold = on ? 0.72 : 0.85;
    this.updateRim();
    if (this.lastInput) this.sync(this.lastInput);
  }

  private updateRim(): void {
    this.rim.uRimColor.value.copy(this.rimBase).multiplyScalar(this.effectsEnabled ? 1 : 0);
    const x = this.sun.position.x - this.sun.target.position.x;
    const z = this.sun.position.z - this.sun.target.position.z;
    const side = (x * Math.cos(this.camYaw) - z * Math.sin(this.camYaw)) / (Math.hypot(x, z) || 1);
    this.rim.uRimDir.value.set(side, 1);
  }

  private addContactShadow(parent: THREE.Object3D, x: number, y: number, z: number, width: number): void {
    const m = new THREE.Mesh(this.contactGeo, this.contactMat);
    m.position.set(x, y, z);
    m.scale.set(width, 1, width * 0.7);
    parent.add(m);
  }

  resize(width: number, height: number): void {
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height, false);
    this.composer.setSize(width, height);
  }

  private updateCamera(): void {
    const horiz = Math.cos(this.camPitch) * this.camDist;
    const vy = Math.sin(this.camPitch) * this.camDist;
    this.camera.position.set(
      this.camTarget.x + Math.sin(this.camYaw) * horiz,
      this.camTarget.y + vy,
      this.camTarget.z + Math.cos(this.camYaw) * horiz,
    );
    this.camera.lookAt(this.camTarget);
    const u = this.bokeh.uniforms as Record<string, { value: number }>;
    if (u.focus) u.focus.value = this.camDist;
    this.atmosphere.focus = this.camDist;
    this.updateRim();
  }

  private loadPixelTexture(url: string, isNormal = false): THREE.Texture {
    const key = (isNormal ? 'n:' : 'a:') + url;
    const hit = this.texCache.get(key);
    if (hit) return hit;
    const tex = this.texLoader.load(url);
    tex.magFilter = THREE.NearestFilter;
    tex.minFilter = THREE.NearestFilter;
    tex.generateMipmaps = false;
    tex.colorSpace = isNormal ? THREE.NoColorSpace : THREE.SRGBColorSpace;
    this.texCache.set(key, tex);
    return tex;
  }

  private getTerrainMat(terrainId: string, broken: boolean): THREE.MeshStandardMaterial {
    const key = terrainId === 'gate' && broken ? 'gate_broken' : terrainId;
    const pbr = terrainPbrFor(key);
    if (pbr) {
      return new THREE.MeshStandardMaterial({
        map: this.loadPixelTexture(pbr.albedoUrl, false),
        normalMap: pbr.normalUrl ? this.loadPixelTexture(pbr.normalUrl, true) : undefined,
        roughnessMap: pbr.roughnessUrl ? this.loadPixelTexture(pbr.roughnessUrl, true) : undefined,
        roughness: key === 'river' ? 0.25 : 0.88,
        metalness: 0.05,
      });
    }
    let tex = this.terrainTexCache.get(key);
    if (!tex) {
      tex = makePixelTerrainTexture(terrainId, broken);
      this.terrainTexCache.set(key, tex);
    }
    return new THREE.MeshStandardMaterial({
      map: tex,
      roughness: key === 'river' ? 0.22 : 0.9,
      metalness: key === 'river' ? 0.15 : 0.02,
    });
  }

  private rebuildTerrain(hexes: Hd2dRenderInput['hexes']): void {
    this.terrainGroup.clear();
    this.propGroup.clear();
    this.tileMeshes.clear();

    const treeMat = new THREE.MeshStandardMaterial({ map: this.treeTex, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.9 });
    addRimLight(treeMat, this.rim, 0.45);
    const matByTerrain = new Map<string, THREE.MeshStandardMaterial>();
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;

    for (const item of hexes) {
      const tKey = item.terrainId === 'gate' && item.broken ? 'gate_broken' : item.terrainId;
      let mat = matByTerrain.get(tKey);
      if (!mat) {
        mat = this.getTerrainMat(item.terrainId, item.broken);
        matByTerrain.set(tKey, mat);
      }
      const pbr = terrainPbrFor(tKey);
      const h = terrainElevation(item.terrainId, item.broken, pbr?.elevation);
      const pos = this.adapter.cellToWorld(item.hex);
      minX = Math.min(minX, pos.x);
      maxX = Math.max(maxX, pos.x);
      minZ = Math.min(minZ, pos.z);
      maxZ = Math.max(maxZ, pos.z);

      const mesh = new THREE.Mesh(this.adapter.createTileGeometry(h), mat);
      mesh.position.set(pos.x, 0, pos.z);
      mesh.receiveShadow = true;
      mesh.castShadow = h > 0.7;
      mesh.userData.hex = item.hex;
      this.terrainGroup.add(mesh);
      this.tileMeshes.set(item.key, { mesh, hex: item.hex, topY: h, terrainId: item.terrainId, broken: item.broken });

      // Add billboard pixel trees on forest tiles for lush HD-2D diorama depth
      if (item.terrainId === 'forest') {
        for (const [ox, oz, s] of [[-0.36, -0.22, 0.95], [0.34, -0.18, 0.85]]) {
          const tree = new THREE.Mesh(new THREE.PlaneGeometry(0.9 * s, 1.2 * s), treeMat);
          tree.position.set(pos.x + ox, h + 0.6 * s, pos.z + oz);
          tree.castShadow = true;
          tree.receiveShadow = true;
          tree.userData.isBillboard = true;
          this.propGroup.add(tree);
          this.addContactShadow(this.propGroup, tree.position.x, h + 0.01, tree.position.z, 0.8 * s);
        }
      }
    }

    // Center camera on map midpoint
    if (Number.isFinite(minX)) {
      const cx = (minX + maxX) / 2;
      const cz = (minZ + maxZ) / 2;
      const span = Math.max(maxX - minX, maxZ - minZ, 8);
      this.camTarget.set(cx, 0.5, cz);
      this.camDist = Math.min(50, Math.max(12, span * 1.5)); // far enough to show the whole map at the default pitch
      this.sun.target.position.set(cx, 0, cz);
      this.atmosphere.center.set(cx, 0, cz);
      this.atmosphere.halfMap.set((maxX - minX) / 2 + 1, (maxZ - minZ) / 2 + 1);
      this.sun.position.set(cx + 14, 24, cz + 16);
      this.updateCamera();
    }
  }

  private rebuildOverlays(input: Hd2dRenderInput): void {
    this.overlayGroup.clear();
    const ovGeo = this.adapter.createOverlayGeometry();
    const addLayer = (keys: Set<string>, color: number, opacity: number, yOff: number, glow = 1) => {
      if (!keys.size) return;
      const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false });
      mat.color.multiplyScalar(glow);
      for (const k of keys) {
        const t = this.tileMeshes.get(k);
        if (!t) continue;
        const m = new THREE.Mesh(ovGeo, mat);
        m.position.set(t.mesh.position.x, t.topY + yOff, t.mesh.position.z);
        this.overlayGroup.add(m);
      }
    };
    addLayer(input.moveHexes, 0x3b82f6, 0.42, 0.015);
    addLayer(input.targetHexes, input.targetColor, 0.52, 0.022);
    addLayer(input.dangerHexes, 0xe11d48, 0.25, 0.012);
    addLayer(input.villageHexes, 0xfbbf24, 0.35, 0.018);
    addLayer(input.fireHexes, 0xff6b1a, 0.55, 0.025, this.effectsEnabled ? 2.2 : 1); // brighter than white, so bloom picks it up

    if (input.hoverKey && this.tileMeshes.has(input.hoverKey)) {
      const t = this.tileMeshes.get(input.hoverKey)!;
      const m = new THREE.Mesh(ovGeo, new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.32, depthWrite: false }));
      m.position.set(t.mesh.position.x, t.topY + 0.03, t.mesh.position.z);
      this.overlayGroup.add(m);
    }

    // Dynamic fire point lights (up to 6 nearest fires)
    for (const l of this.fireLights) this.scene.remove(l);
    this.fireLights = [];
    let count = 0;
    for (const k of input.fireHexes) {
      if (count++ >= 6) break;
      const t = this.tileMeshes.get(k);
      if (!t) continue;
      const pl = new THREE.PointLight('#ff7722', 2.6, 6.5, 1.6);
      pl.position.set(t.mesh.position.x, t.topY + 0.8, t.mesh.position.z);
      this.scene.add(pl);
      this.fireLights.push(pl);
    }
  }

  private applyWeather(weather: Weather): void {
    if (weather === 'rain') {
      this.scene.background = new THREE.Color('#141c28');
      this.atmosphere.hazeColor.set('#3f5068');
      this.atmosphere.haze = 0.85;
      this.atmosphere.shafts = 0;
      this.rimBase.set('#7f9cc4');
      this.sun.color.set('#9bb8e0');
      this.sun.intensity = 1.15;
      this.hemi.intensity = 0.55;
      if (!this.rainPoints) {
        const count = 420;
        const pos = new Float32Array(count * 3);
        for (let i = 0; i < count; i++) {
          pos[i * 3] = this.camTarget.x + (Math.random() - 0.5) * 32;
          pos[i * 3 + 1] = Math.random() * 16;
          pos[i * 3 + 2] = this.camTarget.z + (Math.random() - 0.5) * 32;
        }
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
        this.rainPoints = new THREE.Points(geo, new THREE.PointsMaterial({ color: '#b5d3ff', size: 0.14, transparent: true, opacity: 0.65, depthWrite: false }));
        this.scene.add(this.rainPoints);
      }
      this.rainPoints.visible = true;
    } else if (weather === 'cloudy') {
      this.scene.background = new THREE.Color('#1c222e');
      this.atmosphere.hazeColor.set('#566377');
      this.atmosphere.haze = 0.78;
      this.atmosphere.shafts = 0.04;
      this.rimBase.set('#b4c0d0');
      this.sun.color.set('#d8e2f0');
      this.sun.intensity = 1.45;
      this.hemi.intensity = 0.68;
      if (this.rainPoints) this.rainPoints.visible = false;
    } else {
      this.scene.background = new THREE.Color('#1c2130');
      this.atmosphere.hazeColor.set('#4c5d80');
      this.atmosphere.haze = 0.65;
      this.atmosphere.shafts = 0.1;
      this.rimBase.set('#ffe2b0');
      this.sun.color.set('#fff1d0');
      this.sun.intensity = 2.05;
      this.hemi.intensity = 0.76;
      if (this.rainPoints) this.rainPoints.visible = false;
    }
    this.updateRim();
  }

  sync(input: Hd2dRenderInput): void {
    this.lastInput = input;
    const sig = `${this.adapter.shape}:${input.hexes.map((x) => `${x.key}=${x.terrainId}${x.broken ? 'b' : ''}`).join('|')}`;
    if (sig !== this.mapSignature) {
      this.mapSignature = sig;
      this.rebuildTerrain(input.hexes);
    }
    this.rebuildOverlays(input);
    this.applyWeather(input.weather);

    // Sync unit visuals
    const alive = new Set<string>();
    let selectedPos: THREE.Vector3 | null = null;

    for (const item of input.units) {
      const u = item.unit;
      alive.add(u.id);
      const tile = this.tileMeshes.get(u.pos);
      if (!tile) continue;

      const animSpec = animatedSpriteFor(item.officerId, u.unitType);
      const staticUrl = !animSpec ? unitSpriteUrl(item.unitTypeSpec) : null;
      const desiredSheet = animSpec?.albedoUrl ?? staticUrl ?? `__glyph:${u.glyph}:${u.side}`;
      const desiredNormal = animSpec?.normalUrl ?? '';

      let vis = this.unitVisuals.get(u.id);
      if (!vis || vis.sheetUrl !== desiredSheet || vis.normalUrl !== desiredNormal) {
        if (vis) this.unitGroup.remove(vis.group);
        vis = this.createUnitVisual(u, animSpec, desiredSheet, desiredNormal);
        this.unitVisuals.set(u.id, vis);
        this.unitGroup.add(vis.group);
      }

      // Position (with smooth walk animation)
      let wx = tile.mesh.position.x;
      let wz = tile.mesh.position.z;
      let wy = tile.topY;
      if (input.walkAnim && input.walkAnim.unitId === u.id) {
        const fromTile = this.tileMeshes.get(input.walkAnim.fromKey);
        const toTile = this.tileMeshes.get(input.walkAnim.toKey);
        if (fromTile && toTile) {
          const t = Math.min(1, (performance.now() - input.walkAnim.start) / input.walkAnim.dur);
          wx = fromTile.mesh.position.x + (toTile.mesh.position.x - fromTile.mesh.position.x) * t;
          wz = fromTile.mesh.position.z + (toTile.mesh.position.z - fromTile.mesh.position.z) * t;
          wy = fromTile.topY + (toTile.topY - fromTile.topY) * t + Math.sin(t * Math.PI) * 0.22;
        }
      }
      vis.group.position.set(wx, wy, wz);
      if (item.selected) selectedPos = new THREE.Vector3(wx, wy + 1.15, wz);

      // Selection / faction ring & HP bar
      const ringColor = item.selected ? 0xffd24a : item.ctActive ? 0xffffff : u.side === 'player' ? 0x3b82f6 : u.side === 'ally' ? 0x22c55e : 0xef4444;
      (vis.ring.material as THREE.MeshBasicMaterial).color.setHex(ringColor);
      vis.mat.color.setHex(item.done ? 0x888888 : 0xffffff);
      const hpRatio = Math.max(0.02, Math.min(1, u.troops / Math.max(1, u.maxTroops)));
      vis.hpFill.scale.x = hpRatio;
      vis.hpFill.position.x = -(1 - hpRatio) * 0.52;
    }

    for (const [id, vis] of this.unitVisuals) {
      if (!alive.has(id)) {
        this.unitGroup.remove(vis.group);
        this.unitVisuals.delete(id);
      }
    }

    if (selectedPos) {
      this.heroLight.visible = true;
      this.heroLight.position.set(selectedPos.x + 0.6, selectedPos.y + 0.4, selectedPos.z + 0.9);
    } else {
      this.heroLight.visible = false;
    }
  }

  private createUnitVisual(u: FieldUnit, animSpec: AnimatedSpriteAsset | null, sheetUrl: string, normalUrl: string): UnitVisual {
    const group = new THREE.Group();
    const isAnim = !!animSpec;
    let mapTex: THREE.Texture;
    let nrmTex: THREE.Texture | undefined;

    if (sheetUrl.startsWith('__glyph:')) {
      const col = u.side === 'player' ? '#2f5fb3' : u.side === 'ally' ? '#2f9a5f' : '#b33a2f';
      mapTex = makeGlyphTexture(u.glyph, col);
    } else {
      // Clone texture for per-unit UV animation offset
      const base = this.loadPixelTexture(sheetUrl, false);
      mapTex = isAnim ? base.clone() : base;
      if (isAnim) {
        mapTex.needsUpdate = true;
        mapTex.repeat.set(1 / 3, 1 / 4);
      }
      if (normalUrl) {
        const baseN = this.loadPixelTexture(normalUrl, true);
        nrmTex = isAnim ? baseN.clone() : baseN;
        if (isAnim) {
          nrmTex.needsUpdate = true;
          nrmTex.repeat.set(1 / 3, 1 / 4);
        }
      }
    }

    const mat = new THREE.MeshStandardMaterial({
      map: mapTex,
      normalMap: nrmTex,
      normalScale: new THREE.Vector2(1.15, 1.15),
      alphaTest: 0.5,
      side: THREE.DoubleSide,
      roughness: 0.72,
      metalness: 0.08,
    });

    addRimLight(mat, this.rim, 1.2);

    const aspect = animSpec ? animSpec.cell[0] / animSpec.cell[1] : 1;
    const h = animSpec ? 1.85 : 1.35;
    const w = h * aspect;
    const footRatio = animSpec ? (animSpec.foot || animSpec.cell[1] * 0.9375) / animSpec.cell[1] : 0.92;
    const billboard = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
    billboard.position.y = h * (footRatio - 0.5) + 0.02;
    billboard.castShadow = true;
    billboard.receiveShadow = true;
    group.add(billboard);
    this.addContactShadow(group, 0, 0.02, 0, 1.15);

    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.55, 0.72, 24),
      new THREE.MeshBasicMaterial({ color: 0x3b82f6, side: THREE.DoubleSide, transparent: true, opacity: 0.85 }),
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.028;
    group.add(ring);

    const hpBg = new THREE.Mesh(new THREE.PlaneGeometry(1.06, 0.12), new THREE.MeshBasicMaterial({ color: 0x111115, side: THREE.DoubleSide }));
    hpBg.position.set(0, h + 0.18, 0);
    const hpFill = new THREE.Mesh(new THREE.PlaneGeometry(1.04, 0.09), new THREE.MeshBasicMaterial({ color: 0x7fe07f, side: THREE.DoubleSide }));
    hpFill.position.set(0, h + 0.18, 0.005);
    group.add(hpBg, hpFill);

    return { group, billboard, mat, ring, hpBg, hpFill, sheetUrl, normalUrl, animSpec };
  }

  private animateFrame(now: number): void {
    // Billboard rotation facing camera Y-axis (cylindrical billboarding for HD-2D)
    for (const child of this.propGroup.children) {
      if (child.userData.isBillboard) child.rotation.y = this.camYaw;
    }
    if (this.lastInput) {
      for (const item of this.lastInput.units) {
        const vis = this.unitVisuals.get(item.unit.id);
        if (!vis) continue;
        vis.billboard.rotation.y = this.camYaw;
        vis.hpBg.rotation.y = this.camYaw;
        vis.hpFill.rotation.y = this.camYaw;

        // Smooth walk interpolation during animation
        if (this.lastInput.walkAnim && this.lastInput.walkAnim.unitId === item.unit.id) {
          const fromTile = this.tileMeshes.get(this.lastInput.walkAnim.fromKey);
          const toTile = this.tileMeshes.get(this.lastInput.walkAnim.toKey);
          if (fromTile && toTile) {
            const t = Math.min(1, (now - this.lastInput.walkAnim.start) / this.lastInput.walkAnim.dur);
            const wx = fromTile.mesh.position.x + (toTile.mesh.position.x - fromTile.mesh.position.x) * t;
            const wz = fromTile.mesh.position.z + (toTile.mesh.position.z - fromTile.mesh.position.z) * t;
            const wy = fromTile.topY + (toTile.topY - fromTile.topY) * t + Math.sin(t * Math.PI) * 0.22;
            vis.group.position.set(wx, wy, wz);
          }
        }

        // Update 4-dir UV frame on animated sprites
        if (vis.animSpec && vis.mat.map) {
          const spec = vis.animSpec;
          const rowIdx = Math.max(0, spec.rows.indexOf(item.facing));
          const walking = this.lastInput.walkAnim?.unitId === item.unit.id || (item.selected && !item.done);
          const play = spec.playOrder.length ? spec.playOrder : [0, 1, 2, 1];
          const colIdx = walking ? play[Math.floor(now / (spec.frameMs || 160)) % play.length] : 1;
          const uOff = colIdx / 3;
          const vOff = (3 - rowIdx) / 4; // WebGL UV Y=0 is bottom
          vis.mat.map.offset.set(uOff, vOff);
          if (vis.mat.normalMap) vis.mat.normalMap.offset.set(uOff, vOff);
        }
      }
    }

    // Flicker fire lights
    for (let i = 0; i < this.fireLights.length; i++) {
      this.fireLights[i].intensity = 2.3 + Math.sin(now * 0.014 + i * 2.1) * 0.55;
    }

    // Rain particle drop
    if (this.rainPoints && this.rainPoints.visible) {
      const attr = this.rainPoints.geometry.getAttribute('position') as THREE.BufferAttribute;
      for (let i = 0; i < attr.count; i++) {
        let y = attr.getY(i) - 0.28;
        if (y < 0) y = 16;
        attr.setY(i, y);
      }
      attr.needsUpdate = true;
    }
  }

  private startLoop(): void {
    const step = (now: number) => {
      this.raf = requestAnimationFrame(step);
      this.animateFrame(now);
      this.composer.render();
    };
    this.raf = requestAnimationFrame(step);
  }

  private pickHex(e: MouseEvent): Hex | null {
    const r = this.domElement.getBoundingClientRect();
    this.pointerNdc.x = ((e.clientX - r.left) / r.width) * 2 - 1;
    this.pointerNdc.y = -((e.clientY - r.top) / r.height) * 2 + 1;
    this.raycaster.setFromCamera(this.pointerNdc, this.camera);
    const hits = this.raycaster.intersectObjects(this.terrainGroup.children, false);
    if (!hits.length) return null;
    return (hits[0].object.userData.hex as Hex) ?? null;
  }

  private bindEvents(): void {
    this.domElement.addEventListener('contextmenu', (e) => e.preventDefault());
    this.domElement.addEventListener('pointerdown', (e) => {
      this.dragging = true;
      this.dragBtn = e.button;
      this.dragDist = 0;
      this.lastPtr = { x: e.clientX, y: e.clientY };
    });
    window.addEventListener('pointerup', () => {
      this.dragging = false;
    });
    this.domElement.addEventListener('pointermove', (e) => {
      if (this.dragging) {
        const dx = e.clientX - this.lastPtr.x;
        const dy = e.clientY - this.lastPtr.y;
        this.dragDist += Math.hypot(dx, dy);
        this.lastPtr = { x: e.clientX, y: e.clientY };
        if (this.dragBtn === 2 || e.shiftKey) {
          // Right-drag or Shift+drag: orbit camera yaw/pitch
          this.camYaw -= dx * 0.007;
          this.camPitch = Math.max(0.35, Math.min(1.25, this.camPitch + dy * 0.006));
        } else if (this.dragBtn === 1 || this.dragDist > 8) {
          // Pan camera target across ground plane
          const panSpeed = this.camDist * 0.0018;
          const cos = Math.cos(this.camYaw);
          const sin = Math.sin(this.camYaw);
          this.camTarget.x -= (dx * cos + dy * sin) * panSpeed;
          this.camTarget.z -= (-dx * sin + dy * cos) * panSpeed;
        }
        this.updateCamera();
        return;
      }
      this.onHover?.(this.pickHex(e));
    });
    this.domElement.addEventListener('click', (e) => {
      if (this.dragDist > 8) return;
      const h = this.pickHex(e);
      if (h) this.onClick?.(h);
    });
    this.domElement.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        this.camDist = Math.max(7, Math.min(50, this.camDist * (e.deltaY > 0 ? 1.08 : 0.92)));
        this.updateCamera();
      },
      { passive: false },
    );
  }

  dispose(): void {
    cancelAnimationFrame(this.raf);
    this.atmosphere.dispose();
    this.composer.dispose();
    this.renderer.dispose();
  }
}
