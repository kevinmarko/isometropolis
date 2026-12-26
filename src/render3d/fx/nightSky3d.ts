/**
 * Procedural night sky dome overlay (`NightSky3D`):
 * Renders a depth-tested far-clip screen-space backdrop behind the entire 3D world (terrain/buildings write
 * depth < 0.99999 so only open sky pixels receive stars, aurora curtains, or storm lightning flashes):
 *  - Starfield: 2-layer procedural twinkling starfield panning subtly with camera orbit, attenuated by overcast & horizon.
 *  - Winter Aurora: undulating emerald / cyan / violet curtains during clear Winter nights.
 *  - Storm Sky Flashes: broad cloud-sheet flash illumination synchronized with Weather3D `lightning`.
 *
 * Zero-draw fast path (`mesh.visible = false`) during clear daytime.
 */
import * as THREE from 'three';
import { getDimUniform } from '../materials3d.ts';

export interface SkyVisibility {
  stars: number;
  aurora: number;
  flash: number;
  visible: boolean;
}

/** Pure visibility evaluator for night sky features (stars, Winter aurora, lightning sky flash). */
export function computeSkyVisibility(
  nightFactor: number,
  overcast: number,
  winter: number,
  lightning: number
): SkyVisibility {
  const nf = Number.isFinite(nightFactor) ? Math.max(0, Math.min(1, nightFactor)) : 0;
  const ov = Number.isFinite(overcast) ? Math.max(0, Math.min(1, overcast)) : 0;
  const wi = Number.isFinite(winter) ? Math.max(0, Math.min(1, winter)) : 0;
  const fl = Number.isFinite(lightning) ? Math.max(0, Math.min(1, lightning)) : 0;

  const stars = Math.max(0, (nf - 0.18) / 0.82) * Math.max(0, 1 - ov * 1.15);
  const aurora =
    wi > 0.15 && nf > 0.25 && ov < 0.8
      ? Math.min(1, (wi - 0.15) / 0.5) * Math.min(1, (nf - 0.25) / 0.55) * Math.max(0, 1 - ov / 0.8)
      : 0;
  const flash = fl;
  const visible = stars > 0.008 || aurora > 0.008 || flash > 0.005;
  return { stars, aurora, flash, visible };
}

const VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.99999, 1.0);
}`;

const FRAG = /* glsl */ `
uniform float uTime;
uniform float uStars;
uniform float uAurora;
uniform float uFlash;
uniform float uAspect;
uniform float uCamYaw;
uniform float uCamPitch;
uniform float uDim;
varying vec2 vUv;

float nsHash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
}

float nsNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(nsHash(i), nsHash(i + vec2(1.0, 0.0)), f.x),
    mix(nsHash(i + vec2(0.0, 1.0)), nsHash(i + vec2(1.0, 1.0)), f.x),
    f.y
  );
}

vec3 starLayer(vec2 sky, float scale, float threshold, float brightness, float twSpeed) {
  vec2 p = sky * scale;
  vec2 cell = floor(p);
  vec2 wrapCell = vec2(mod(cell.x, scale), cell.y);
  vec2 f = fract(p) - 0.5;
  float h = nsHash(wrapCell);
  if (h < threshold) return vec3(0.0);
  vec2 offs = vec2(fract(h * 17.3) - 0.5, fract(h * 43.1) - 0.5) * 0.44;
  float d = length(f - offs);
  float edgeGuard = smoothstep(0.49, 0.28, max(abs(f.x), abs(f.y)));
  float core = smoothstep(0.055, 0.0, d);
  float halo = exp(-d * 28.0) * 0.32;
  float tw = 0.68 + 0.32 * sin(uTime * twSpeed + h * 97.0);
  float mag = 0.55 + 0.95 * pow(fract(h * 131.7), 3.8);
  vec3 tint = mix(vec3(0.76, 0.88, 1.0), vec3(1.0, 0.92, 0.76), fract(h * 71.7));
  return tint * ((core + halo) * edgeGuard * tw * brightness * mag);
}

void main() {
  float horizonMask = smoothstep(0.18, 0.62, vUv.y);
  if (horizonMask <= 0.002) discard;

  float yawTurn = uCamYaw * 0.15915494;
  vec2 skyUv = vec2((vUv.x - 0.5) * 0.42 * uAspect + yawTurn, vUv.y + (uCamPitch - 0.6) * 0.18);
  vec3 col = vec3(0.0);

  if (uStars > 0.005) {
    float yawPhase = uCamYaw + (vUv.x - 0.5) * 2.2 * uAspect;
    float mwCoord = (sin(yawPhase) * 0.38 - vUv.y * 0.83) + 0.36;
    float mwBand = exp(-mwCoord * mwCoord * 14.0);
    float mwNeb1 = nsNoise(vec2(sin(yawPhase) * 2.4, vUv.y * 4.5) + vec2(2.1, -3.4));
    float mwNeb2 = nsNoise(vec2(cos(yawPhase) * 4.8, vUv.y * 10.5) - vec2(5.7, 1.8));
    float mwMask = mwBand * smoothstep(0.32, 0.82, mwNeb1 * 0.65 + mwNeb2 * 0.35);
    vec3 milkyWay = mix(vec3(0.12, 0.17, 0.31), vec3(0.21, 0.20, 0.35), mwNeb2) * (mwMask * 0.19);
    vec3 s1 = starLayer(skyUv, 78.0, 0.935, 0.92, 1.9);
    vec3 s2 = starLayer(skyUv + vec2(0.37, 5.2), 156.0, 0.945, 0.46, 2.7);
    col += (milkyWay + s1 + s2) * (uStars * horizonMask);
  }

  if (uAurora > 0.005) {
    float az = uCamYaw + (vUv.x - 0.5) * 2.0 * uAspect;
    float yBase = 0.36 + 0.09 * sin(az + uTime * 0.09) + 0.04 * cos(az * 2.0 - uTime * 0.13);
    float env = smoothstep(yBase - 0.02, yBase + 0.045, vUv.y) * exp(-max(0.0, vUv.y - yBase) * 4.2);
    float fold = pow(max(0.0, 0.54 + 0.46 * sin(az * 3.0 + sin(az * 2.0 - uTime * 0.14) * 1.3 + vUv.y * 2.2)), 2.0);
    float rays = 0.62 + 0.38 * sin(az * 24.0 + nsNoise(vec2(sin(az) * 4.5, uTime * 0.14)) * 4.0);
    float tAlt = clamp((vUv.y - yBase) / 0.36, 0.0, 1.0);
    vec3 cEm = vec3(0.10, 0.92, 0.52);
    vec3 cCy = vec3(0.16, 0.76, 0.94);
    vec3 cVi = vec3(0.50, 0.24, 0.86);
    vec3 aurCol = tAlt < 0.42 ? mix(cEm, cCy, tAlt / 0.42) : mix(cCy, cVi, (tAlt - 0.42) / 0.58);
    col += aurCol * (env * fold * rays * uAurora * 0.42);
  }

  if (uFlash > 0.005) {
    float cloudBand = smoothstep(0.24, 0.75, vUv.y);
    float sheet = 0.55 + 0.45 * nsNoise(skyUv * 3.6 + vec2(uTime * 0.12, 0.0));
    col += vec3(0.62, 0.78, 1.0) * (uFlash * cloudBand * sheet * 0.75);
  }

  col *= 1.0 - 0.55 * clamp(uDim, 0.0, 1.0);
  float lum = max(col.r, max(col.g, col.b));
  if (lum < 0.004) discard;
  gl_FragColor = vec4(col, 1.0);
}`;

export class NightSky3D {
  public readonly mesh: THREE.Mesh;
  private readonly mat: THREE.ShaderMaterial;

  constructor(scene: THREE.Scene) {
    const geo = new THREE.PlaneGeometry(2, 2);
    this.mat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uStars: { value: 0 },
        uAurora: { value: 0 },
        uFlash: { value: 0 },
        uAspect: { value: 1.77 },
        uCamYaw: { value: 0 },
        uCamPitch: { value: 0.6 },
        uDim: getDimUniform(),
      },
      vertexShader: VERT,
      fragmentShader: FRAG,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthTest: true,
      depthWrite: false,
      fog: false,
    });
    this.mesh = new THREE.Mesh(geo, this.mat);
    this.mesh.name = 'night-sky-3d';
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = -5;
    this.mesh.visible = false;
    scene.add(this.mesh);
  }

  public update(
    timeSec: number,
    nightFactor: number,
    overcast: number,
    winter: number,
    lightning: number,
    aspect = 1.77,
    camYaw = 0,
    camPitch = 0.6
  ): void {
    const vis = computeSkyVisibility(nightFactor, overcast, winter, lightning);
    this.mesh.visible = vis.visible;
    if (!vis.visible) return;
    this.mat.uniforms.uTime.value = Number.isFinite(timeSec) ? timeSec : 0;
    this.mat.uniforms.uStars.value = vis.stars;
    this.mat.uniforms.uAurora.value = vis.aurora;
    this.mat.uniforms.uFlash.value = vis.flash;
    this.mat.uniforms.uAspect.value = Number.isFinite(aspect) && aspect > 0.1 ? aspect : 1.77;
    this.mat.uniforms.uCamYaw.value = Number.isFinite(camYaw) ? camYaw : 0;
    this.mat.uniforms.uCamPitch.value = Number.isFinite(camPitch) ? camPitch : 0.6;
  }

  public dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    this.mat.dispose();
  }
}
