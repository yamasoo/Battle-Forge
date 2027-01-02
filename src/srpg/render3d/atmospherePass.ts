/**
 * First pass of the HD-2D chain: renders the scene (4x MSAA) with a depth texture, then adds
 * ambient occlusion, sun shafts and distance haze in linear light. Three.js 0.188 has no ready-made AO pass
 * for WebGLRenderer, so the AO is a small half-resolution one that works from depth alone.
 * Depth comes from the real materials, so alpha-tested sprites occlude by their outline, not by their quad.
 */
import * as THREE from 'three';
import { FullScreenQuad, Pass } from 'three/examples/jsm/postprocessing/Pass.js';

const VERT = /* glsl */ `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

const VIEW_POS = /* glsl */ `
uniform sampler2D tDepth;
uniform mat4 uInvProj;
vec3 viewPos(vec2 uv) {
  vec4 p = uInvProj * vec4(vec3(uv, textureLod(tDepth, uv, 0.0).x) * 2.0 - 1.0, 1.0);
  return p.xyz / p.w;
}`;

/** Half-resolution pass: red = ambient occlusion, green = light scattered by the sun shafts, blue = shaft light landing on the surface. */
const AO_FRAG = /* glsl */ `
varying vec2 vUv;
uniform vec2 uTexel;
uniform float uProjY;
uniform float uAspect;
uniform mat4 uCamWorld;
uniform vec3 uCenter;
uniform vec2 uHalfMap;
uniform float uShafts;
uniform float uTime;
${VIEW_POS}
const float RADIUS = 1.1;
const float SHAFT_TOP = 7.5;
// The beams have their own direction, from the sun's side but slightly behind the map. Along the
// real sun direction (over the viewer's shoulder) they would foreshorten into shapeless blobs.
const vec3 SHAFT_DIR = normalize(vec3(0.62, 0.74, -0.24));
const float CELL = 4.2;

vec3 hash3(vec2 p) {
  return fract(sin(vec3(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)), dot(p, vec2(419.2, 371.9)))) * 43758.5453);
}

// Brightness at a point in the air: sparse round beams, at most one per grid cell around its foot
float beamAt(vec3 q) {
  vec2 foot = q.xz - SHAFT_DIR.xz * (q.y / SHAFT_DIR.y);
  vec2 cell = floor(foot / CELL);
  vec3 h = hash3(cell);
  if (h.z < 0.42) return 0.0;
  float radius = mix(0.55, 1.15, fract(h.z * 7.3));
  vec2 c = (cell + 0.5) * CELL + (h.xy - 0.5) * (CELL - 2.0 * radius);
  vec2 edge = smoothstep(uHalfMap, uHalfMap * 0.85, abs(c));
  float d = length(foot - c) / radius;
  float breathe = 0.7 + 0.3 * sin(uTime * 0.35 + h.x * 40.0);
  return (1.0 - smoothstep(0.35, 1.0, d)) * edge.x * edge.y * breathe;
}

// March the view ray through the air above the map; it stops at the first surface, so beams
// pass behind mountains, walls and sprites.
float shafts(vec3 origin, vec3 world, float jitter) {
  vec3 ray = world - origin;
  float len = length(ray);
  ray /= len;
  if (ray.y > -1e-3) return 0.0;
  float t0 = max(0.0, (SHAFT_TOP - origin.y) / ray.y);
  float t1 = min(len, -origin.y / ray.y);
  if (t1 <= t0) return 0.0;
  float dt = (t1 - t0) / 32.0, sum = 0.0;
  for (int i = 0; i < 32; i++) {
    vec3 p = origin + ray * (t0 + dt * (float(i) + jitter));
    sum += beamAt(p - uCenter) * (1.0 - smoothstep(0.15, 1.0, p.y / SHAFT_TOP));
  }
  return sum * dt;
}

void main() {
  float a = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  bool sky = textureLod(tDepth, vUv, 0.0).x >= 1.0;
  vec3 P = viewPos(vUv);
  float beams = 0.0, pool = 0.0;
  if (uShafts > 0.0) {
    vec3 world = (uCamWorld * vec4(P, 1.0)).xyz;
    beams = shafts(uCamWorld[3].xyz, world, a) * uShafts;
    pool = sky ? 0.0 : beamAt(world - uCenter) * uShafts;
  }
  if (sky) { gl_FragColor = vec4(1.0, beams, 0.0, 1.0); return; }
  // Take the flatter neighbour on each axis so outlines do not bend the normal
  vec3 r = viewPos(vUv + vec2(uTexel.x, 0.0)) - P, l = P - viewPos(vUv - vec2(uTexel.x, 0.0));
  vec3 t = viewPos(vUv + vec2(0.0, uTexel.y)) - P, b = P - viewPos(vUv - vec2(0.0, uTexel.y));
  vec3 N = normalize(cross(abs(r.z) < abs(l.z) ? r : l, abs(t.z) < abs(b.z) ? t : b));
  float screenR = RADIUS * uProjY * 0.5 / -P.z;
  float occ = 0.0;
  for (int i = 0; i < 16; i++) {
    float k = (float(i) + 0.5) / 16.0;
    float ang = a * 6.2831853 + float(i) * 2.3999632;
    vec2 uv = vUv + vec2(cos(ang) / uAspect, sin(ang)) * screenR * k;
    vec3 v = viewPos(uv) - P;
    float d = length(v) + 1e-4;
    occ += max(0.0, dot(v / d, N) - 0.12) * max(0.0, 1.0 - d * d / (RADIUS * RADIUS));
  }
  gl_FragColor = vec4(clamp(1.0 - occ / 16.0 * 3.2, 0.0, 1.0), beams, pool, 1.0);
}`;

const COMPOSITE_FRAG = /* glsl */ `
varying vec2 vUv;
uniform sampler2D tColor;
uniform sampler2D tAo;
uniform vec2 uTexel;
uniform mat4 uCamWorld;
uniform float uFocus;
uniform float uStrength;
uniform float uHaze;
uniform vec3 uHazeColor;
uniform vec3 uShaftColor;
${VIEW_POS}
void main() {
  vec4 col = texture2D(tColor, vUv);
  if (uStrength > 0.0) {
    vec3 P = viewPos(vUv);
    bool sky = texture2D(tDepth, vUv).x >= 1.0;
    // 4x4 blur removes the sampling noise; the depth test keeps it inside the same surface
    vec3 ao = vec3(0.0);
    float w = 0.0;
    for (int y = 0; y < 4; y++) for (int x = 0; x < 4; x++) {
      vec2 uv = vUv + (vec2(float(x), float(y)) - 1.5) * uTexel;
      float k = 1e-4 + step(abs(viewPos(uv).z - P.z), 0.45);
      ao += textureLod(tAo, uv, 0.0).rgb * k;
      w += k;
    }
    col.rgb *= 1.0 + uShaftColor * (ao.b / w * 6.0);
    col.rgb *= mix(vec3(0.12, 0.10, 0.17), vec3(1.0), sky ? 1.0 : ao.r / w);

    // Haze grows with distance and is thicker near the ground. Empty space is treated as ground
    // level, so the far edge of the map fades into the backdrop.
    vec3 origin = uCamWorld[3].xyz;
    vec3 world = (uCamWorld * vec4(P, 1.0)).xyz;
    float depth = -P.z;
    if (sky) {
      vec3 dir = world - origin;
      float s = dir.y < -1e-3 ? min(1.0, -origin.y / dir.y) : 1.0;
      depth *= s;
      world = origin + dir * s;
    }
    float far = smoothstep(-0.05, 0.65, (depth - uFocus) / max(uFocus, 24.0));
    float low = exp(-max(world.y, 0.0) * 0.9);
    col.rgb = mix(col.rgb, uHazeColor, uStrength * uHaze * far * mix(0.55, 1.0, low));
    col.rgb += uShaftColor * (ao.g / w);
  }
  gl_FragColor = col;
}`;

export class AtmospherePass extends Pass {
  enabledEffects = true;
  /** Camera distance to the look-at point; haze starts just in front of it. */
  focus = 18;
  haze = 0.65;
  readonly hazeColor = new THREE.Color('#4c5d80');

  /** Strength of the sun shafts; 0 skips them. */
  shafts = 0.1;
  readonly shaftColor = new THREE.Color('#ffe0a8');
  readonly center = new THREE.Vector3();
  /** Half the map size on X and Z; beams only land inside it. */
  readonly halfMap = new THREE.Vector2(12, 12);

  private sceneRT: THREE.WebGLRenderTarget;
  private aoRT: THREE.WebGLRenderTarget;
  private aoMat: THREE.ShaderMaterial;
  private mixMat: THREE.ShaderMaterial;
  private quad = new FullScreenQuad();

  constructor(private scene: THREE.Scene, private camera: THREE.PerspectiveCamera) {
    super();
    this.sceneRT = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4, depthTexture: new THREE.DepthTexture(1, 1) });
    this.aoRT = new THREE.WebGLRenderTarget(1, 1, { depthBuffer: false, type: THREE.HalfFloatType });
    const shared = {
      tDepth: { value: this.sceneRT.depthTexture },
      uInvProj: { value: camera.projectionMatrixInverse },
      uTexel: { value: new THREE.Vector2() },
      uCamWorld: { value: camera.matrixWorld },
    };
    const opts = { vertexShader: VERT, depthTest: false, depthWrite: false };
    this.aoMat = new THREE.ShaderMaterial({ ...opts, fragmentShader: AO_FRAG, uniforms: {
        ...shared,
        uProjY: { value: 1 },
        uAspect: { value: 1 },
        uCenter: { value: this.center },
        uHalfMap: { value: this.halfMap },
        uShafts: { value: 0 },
        uTime: { value: 0 },
      },
    });
    this.mixMat = new THREE.ShaderMaterial({
      ...opts,
      fragmentShader: COMPOSITE_FRAG,
      uniforms: {
        ...shared,
        tColor: { value: this.sceneRT.texture },
        tAo: { value: this.aoRT.texture },
        uFocus: { value: 1 },
        uStrength: { value: 1 },
        uHaze: { value: 1 },
        uHazeColor: { value: this.hazeColor },
        uShaftColor: { value: this.shaftColor },
      },
    });
  }

  override setSize(width: number, height: number): void {
    this.sceneRT.setSize(width, height);
    const w = Math.max(1, Math.ceil(width / 2));
    const h = Math.max(1, Math.ceil(height / 2));
    this.aoRT.setSize(w, h);
    (this.aoMat.uniforms.uTexel.value as THREE.Vector2).set(1 / w, 1 / h);
  }

  override render(renderer: THREE.WebGLRenderer, writeBuffer: THREE.WebGLRenderTarget): void {
    renderer.setRenderTarget(this.sceneRT);
    renderer.clear();
    renderer.render(this.scene, this.camera);

    if (this.enabledEffects) {
      const a = this.aoMat.uniforms;
      a.uProjY.value = this.camera.projectionMatrix.elements[5];
      a.uAspect.value = this.camera.aspect;
      a.uShafts.value = this.shafts;
      a.uTime.value = performance.now() / 1000;
      this.quad.material = this.aoMat;
      renderer.setRenderTarget(this.aoRT);
      this.quad.render(renderer);
    }
    const u = this.mixMat.uniforms;
    u.uStrength.value = this.enabledEffects ? 1 : 0;
    u.uFocus.value = this.focus;
    u.uHaze.value = this.haze;
    this.quad.material = this.mixMat;
    renderer.setRenderTarget(this.renderToScreen ? null : writeBuffer);
    this.quad.render(renderer);
  }

  override dispose(): void {
    this.sceneRT.depthTexture?.dispose();
    this.sceneRT.dispose();
    this.aoRT.dispose();
    this.aoMat.dispose();
    this.mixMat.dispose();
    this.quad.dispose();
  }
}

export interface RimUniforms {
  uRimColor: { value: THREE.Color };
  /** Screen-space direction towards the light, in sprite pixels (x right, y up). */
  uRimDir: { value: THREE.Vector2 };
}

/**
 * Light the edge of a pixel sprite that faces the sun: an opaque pixel whose neighbour towards
 * the light is transparent gets the rim colour. Uniforms are shared, so one update moves every sprite.
 */
export function addRimLight(mat: THREE.MeshStandardMaterial, rim: RimUniforms, strength = 1): void {
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, rim, { uRimStrength: { value: strength } });
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec3 uRimColor;\nuniform vec2 uRimDir;\nuniform float uRimStrength;')
      .replace(
        '#include <opaque_fragment>',
        /* glsl */ `
        #ifdef USE_MAP
        {
          vec2 size = vec2(textureSize(map, 0));
          // One sprite pixel, or one screen pixel when the sprite is drawn smaller than its source
          vec2 shrink = max(vec2(1.0), fwidth(vMapUv) * size);
          vec2 stepUv = uRimDir * shrink / size;
          vec2 n = vMapUv + stepUv;
          float open = (n.x < 0.0 || n.x > 1.0 || n.y > 1.0) ? 0.0 : texture2D(map, n).a;
          // Tinted by the pixel itself; softer when shrunk, where detailed outlines would turn to noise
          vec3 tint = mix(diffuseColor.rgb, diffuse, 0.3);
          outgoingLight += uRimColor * tint * (uRimStrength * (1.0 - step(0.5, open)) / sqrt(shrink.x));
        }
        #endif
        #include <opaque_fragment>`,
      );
  };
  mat.customProgramCacheKey = () => 'hd2d-rim';
}
