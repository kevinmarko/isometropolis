/**
 * Floating district name labels (docs/features/district-identity.md).
 *
 * One mesh, one draw call for every label in the city: the names are painted into a single canvas texture atlas (one
 * row per district) and every label is a camera-facing quad in one dynamic geometry, so a hundred districts cost the same
 * as one. The quads are rebuilt each frame from the ortho camera (cheap: a handful of districts), keep a constant size on
 * screen, fade with zoom (districtLabelLogic.ts), never overlap (greedy declutter by district size), and are hidden in
 * Photo Mode. Layout and fading are pure and tested in districtLabelLogic.test.ts; this file only draws.
 *
 * Tile (x, y) is world (x, z = y). Labels draw on top of buildings (depthTest off) at a fixed screen lift above the
 * district's centre tile.
 */
import * as THREE from 'three';
import type { CityDistrict, CityIncident, Tile } from '../types.ts';
import type { TerrainMeshCache } from '../render/terrainMesh.ts';
import { PX_PER_UNIT } from './coords3d.ts';
import { atlasPixelSize, textAtlasScale } from './crispText.ts';
import { perfOn } from './perf/perfFlags.ts';
import { terrainSurfaceHeightAt } from './terrainField.ts';
import {
  LABEL_MIN_ALPHA,
  candidateBoxes,
  computeDistrictSites,
  declutterLabels,
  incidentAdjustedAlpha,
  labelOverlapsIncident,
  labelTargetAlpha,
  pickLabel,
  stepLabelAlpha,
  type IncidentSpot,
  type LabelBox,
  type LabelCandidate,
  type LabelSite,
} from './districtLabelLogic.ts';

/** Most labels drawn at once (the biggest districts win). */
export const MAX_DISTRICT_LABELS = 46;
/**
 * The atlas is laid out in CSS pixels and painted at `scale` atlas pixels per CSS pixel (1, 1.5 or 2: the renderer's
 * pixel ratio, see setPixelRatio), so a texel maps to one device pixel. Every size below is a whole number of device
 * pixels at each of those scales. 2x is 512 x 2208 x 4 B = 4.5 MB (the old fixed size); 1x is 1.1 MB.
 */
const ATLAS_W = 256;
const ATLAS_H = 1104; // 46 rows of 24
const ROW_H = 24;
const ROW_PAD = 2;
const PILL_H = 20;
const FONT_PX = 13;
/** Without `crispText` (PerfAB) the atlas stays at the old fixed 2x. */
const LEGACY_SCALE = 2;
const SITE_REBUILD_SECONDS = 1;
const RENDER_ORDER = 60;

interface Slot {
  slot: number;
  key: string;
  /** Pill width in CSS px (atlas px / scale). */
  wPx: number;
}

export interface DistrictLabelsInput {
  districts: readonly CityDistrict[];
  tiles: Tile[][];
  mesh: TerrainMeshCache;
  civId: number;
  /** `state.renderDirtyVersion`: the district map is re-scanned (at most once a second) when it changes. */
  version: number;
  camera: THREE.OrthographicCamera;
  zoom: number;
  vw: number;
  vh: number;
  timeSec: number;
  photoMode: boolean;
  swinging: boolean;
  /** [review-fix] L1: fires / crimes in progress; a label over one is ghosted (LABEL_INCIDENT_ALPHA). */
  incidents?: readonly CityIncident[];
}

export class DistrictLabels3D {
  public readonly group = new THREE.Group();
  private readonly mesh: THREE.Mesh;
  private readonly geo = new THREE.BufferGeometry();
  private readonly pos = new Float32Array(MAX_DISTRICT_LABELS * 4 * 3);
  private readonly uv = new Float32Array(MAX_DISTRICT_LABELS * 4 * 2);
  private readonly col = new Float32Array(MAX_DISTRICT_LABELS * 4 * 4);
  private readonly canvas: HTMLCanvasElement;
  /** Atlas pixels per CSS pixel the canvas is currently painted at. */
  private scale = LEGACY_SCALE;
  private lastPixelRatio = -1;
  private readonly g2d: CanvasRenderingContext2D | null;
  private readonly texture: THREE.CanvasTexture;
  private readonly material: THREE.MeshBasicMaterial;
  private readonly slots = new Map<number, Slot>();
  private readonly freeSlots: number[] = [];
  private readonly alpha = new Map<number, number>();
  private sites: LabelSite[] = [];
  private siteY = new Map<number, number>();
  private siteVersion = -1;
  private siteKey = '';
  private siteBuiltAt = -1e9;
  private lastTilesRef: Tile[][] | null = null;
  private lastTime = 0;
  private shown: Array<LabelBox & { alpha: number }> = [];
  private readonly tmp = new THREE.Vector3();
  /** Number of labels drawn last frame (debug / tests). */
  public drawnCount = 0;

  constructor(scene: THREE.Scene) {
    this.canvas = document.createElement('canvas');
    this.applyCanvasSize();
    // No 2D canvas (a headless tool): the labels simply stay off instead of breaking the renderer.
    this.g2d = this.canvas.getContext('2d');
    for (let i = Math.floor(ATLAS_H / ROW_H) - 1; i >= 0; i--) this.freeSlots.push(i);
    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.generateMipmaps = false;
    this.texture.minFilter = THREE.LinearFilter;
    this.texture.magFilter = THREE.LinearFilter;

    const index = new Uint16Array(MAX_DISTRICT_LABELS * 6);
    for (let i = 0; i < MAX_DISTRICT_LABELS; i++) {
      const v = i * 4;
      index.set([v, v + 1, v + 2, v, v + 2, v + 3], i * 6);
    }
    this.geo.setIndex(new THREE.BufferAttribute(index, 1));
    this.geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute('uv', new THREE.BufferAttribute(this.uv, 2).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute('color', new THREE.BufferAttribute(this.col, 4).setUsage(THREE.DynamicDrawUsage));
    this.geo.setDrawRange(0, 0);

    this.material = new THREE.MeshBasicMaterial({
      map: this.texture,
      vertexColors: true,
      transparent: true,
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
      fog: false,
      side: THREE.DoubleSide,
    });
    this.mesh = new THREE.Mesh(this.geo, this.material);
    this.mesh.name = 'district-labels';
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = RENDER_ORDER;
    this.mesh.castShadow = false;
    this.mesh.receiveShadow = false;
    this.group.add(this.mesh);
    this.group.visible = false;
    scene.add(this.group);
  }

  /**
   * Repaints the name atlas at the renderer's pixel ratio so the text is one texel per device pixel. Cheap and
   * idempotent: call it every frame (or on resize / quality change) with `renderer.getPixelRatio()`; nothing happens
   * unless the rounded scale changes. Returns true when the atlas was resized.
   */
  public setPixelRatio(pr: number): boolean {
    if (pr === this.lastPixelRatio) return false;
    this.lastPixelRatio = pr;
    const next = perfOn('crispText') ? textAtlasScale(pr) : LEGACY_SCALE;
    if (next === this.scale) return false;
    this.scale = next;
    this.applyCanvasSize();
    // New storage: the old GPU texture was allocated at the old size, so drop it and let three re-upload.
    this.texture.dispose();
    this.texture.needsUpdate = true;
    for (const s of this.slots.values()) s.key = ''; // repaint every row at the new scale
    return true;
  }

  /** Atlas pixels per CSS pixel (debug / tests). */
  public get atlasScale(): number {
    return this.scale;
  }

  private applyCanvasSize(): void {
    const { w, h } = atlasPixelSize(ATLAS_W, ATLAS_H, this.scale);
    this.canvas.width = w; // resizing clears the canvas
    this.canvas.height = h;
  }

  /** The district whose label is under the screen point (CSS px in the canvas), or null. */
  public pick(sx: number, sy: number): number | null {
    if (!this.group.visible) return null;
    return pickLabel(this.shown, sx, sy);
  }

  /** Screen rectangle of a district's label (CSS px) while it is showing, for placing the rename box. */
  public labelRect(districtId: number): LabelBox | null {
    const b = this.shown.find((s) => s.id === districtId);
    return b ?? null;
  }

  public update(inp: DistrictLabelsInput): void {
    const dt = Math.min(0.1, Math.max(0, inp.timeSec - this.lastTime));
    this.lastTime = inp.timeSec;
    if (!this.g2d) {
      this.hide();
      return;
    }
    // Photo Mode or a camera swing: gone at once, and they fade back in afterwards.
    if (inp.photoMode || inp.swinging) {
      this.alpha.clear();
      this.hide();
      return;
    }
    const target = labelTargetAlpha({ photoMode: inp.photoMode, swinging: inp.swinging, zoom: inp.zoom });
    if (target <= 0 && this.alpha.size === 0) {
      this.hide();
      return;
    }
    this.refreshSites(inp);
    if (this.sites.length === 0) {
      this.alpha.clear();
      this.hide();
      return;
    }

    const byId = new Map<number, CityDistrict>();
    for (const d of inp.districts) byId.set(d.id, d);
    this.syncSlots(byId);

    const s = inp.zoom * PX_PER_UNIT;
    const cam = inp.camera;
    const cands: LabelCandidate[] = [];
    for (const site of this.sites) {
      const slot = this.slots.get(site.id);
      if (!slot) continue;
      this.tmp.set(site.tx + 0.5, this.siteY.get(site.id) ?? 0, site.ty + 0.5).applyMatrix4(cam.matrixWorldInverse);
      cands.push({
        id: site.id,
        sx: inp.vw / 2 + this.tmp.x * s,
        sy: inp.vh / 2 - this.tmp.y * s,
        w: slot.wPx,
        h: PILL_H,
        priority: site.tiles,
      });
    }
    const boxes = candidateBoxes(cands, inp.vw, inp.vh);
    const kept = new Set(declutterLabels(boxes).map((b) => b.id));
    const spots = this.incidentSpots(inp, s); // [review-fix] L1

    const e = cam.matrixWorld.elements;
    const rx = e[0], ry = e[1], rz = e[2];
    const ux = e[4], uy = e[5], uz = e[6];
    const shown: Array<LabelBox & { alpha: number }> = [];
    let n = 0;
    for (const b of boxes) {
      const cur = this.alpha.get(b.id) ?? 0;
      const a = stepLabelAlpha(cur, kept.has(b.id) ? incidentAdjustedAlpha(target, spots.length > 0 && labelOverlapsIncident(b, spots)) : 0, dt);
      if (a <= 0) {
        this.alpha.delete(b.id);
        continue;
      }
      this.alpha.set(b.id, a);
      if (a < LABEL_MIN_ALPHA) continue;
      const site = this.sites.find((x) => x.id === b.id)!;
      const slot = this.slots.get(b.id)!;
      const cand = cands.find((c) => c.id === b.id)!;
      // anchor in world, then offset each corner by its screen-pixel distance along the camera's right / up axes
      const ax = site.tx + 0.5;
      const ay = this.siteY.get(b.id) ?? 0;
      const az = site.ty + 0.5;
      const x0 = b.cx - b.w / 2 - cand.sx;
      const x1 = b.cx + b.w / 2 - cand.sx;
      const y0 = -(b.cy - b.h / 2 - cand.sy); // up is positive
      const y1 = -(b.cy + b.h / 2 - cand.sy);
      const corners: Array<[number, number]> = [
        [x0, y1], // bottom-left
        [x1, y1], // bottom-right
        [x1, y0], // top-right
        [x0, y0], // top-left
      ];
      const v = n * 4;
      for (let c = 0; c < 4; c++) {
        const ox = corners[c][0] / s;
        const oy = corners[c][1] / s;
        const p = (v + c) * 3;
        this.pos[p] = ax + rx * ox + ux * oy;
        this.pos[p + 1] = ay + ry * ox + uy * oy;
        this.pos[p + 2] = az + rz * ox + uz * oy;
        const k = (v + c) * 4;
        this.col[k] = 1;
        this.col[k + 1] = 1;
        this.col[k + 2] = 1;
        this.col[k + 3] = a;
      }
      const u0 = 0;
      const u1 = slot.wPx / ATLAS_W;
      const vTop = 1 - (slot.slot * ROW_H + ROW_PAD) / ATLAS_H;
      const vBot = 1 - (slot.slot * ROW_H + ROW_PAD + PILL_H) / ATLAS_H;
      const q = (v) * 2;
      this.uv[q] = u0; this.uv[q + 1] = vBot;
      this.uv[q + 2] = u1; this.uv[q + 3] = vBot;
      this.uv[q + 4] = u1; this.uv[q + 5] = vTop;
      this.uv[q + 6] = u0; this.uv[q + 7] = vTop;
      shown.push({ ...b, alpha: a });
      n++;
    }
    shown.sort((p, q) => q.priority - p.priority || p.id - q.id);
    if (this.alpha.size > boxes.length) {
      const live = new Set(boxes.map((b) => b.id));
      for (const id of this.alpha.keys()) if (!live.has(id)) this.alpha.delete(id);
    }
    this.shown = shown;
    this.drawnCount = n;
    this.geo.setDrawRange(0, n * 6);
    (this.geo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    (this.geo.attributes.uv as THREE.BufferAttribute).needsUpdate = true;
    (this.geo.attributes.color as THREE.BufferAttribute).needsUpdate = true;
    this.group.visible = n > 0;
  }

  /** Screen footprints of the incidents still burning / under way (resolved ones are fading out and do not count). */
  private incidentSpots(inp: DistrictLabelsInput, s: number): IncidentSpot[] {
    const list = inp.incidents;
    if (!list || list.length === 0) return [];
    const out: IncidentSpot[] = [];
    for (const inc of list) {
      if (inc.phase === 'resolved') continue;
      const wx = inc.x + inc.w / 2;
      const wz = inc.y + inc.h / 2;
      const wy = terrainSurfaceHeightAt(inp.mesh, inp.tiles, wx, wz);
      this.tmp.set(wx, wy, wz).applyMatrix4(inp.camera.matrixWorldInverse);
      out.push({
        sx: inp.vw / 2 + this.tmp.x * s,
        sy: inp.vh / 2 - this.tmp.y * s,
        rx: s * ((inc.w + inc.h) * 0.354 + 0.3),
        up: s * 1.1, // flames and smoke rise above the roof
        down: s * 0.3,
      });
    }
    return out;
  }

  private hide(): void {
    this.group.visible = false;
    this.shown = [];
    this.drawnCount = 0;
  }

  /** Clears cached district sites & heights (e.g. on world replacement or full scene invalidation). */
  public invalidate(): void {
    this.siteVersion = -1;
    this.siteKey = '';
    this.siteBuiltAt = -1e9;
    this.lastTilesRef = null;
    this.sites = [];
    this.siteY.clear();
  }

  /** Re-scans the district map when it changed (at most once a second) or the set of districts changed. */
  private refreshSites(inp: DistrictLabelsInput): void {
    let key = '';
    for (const d of inp.districts) if (d.civId === inp.civId) key += `${d.id},`;
    const reset = this.lastTilesRef !== inp.tiles || inp.timeSec < this.siteBuiltAt;
    const stale = inp.version !== this.siteVersion && inp.timeSec - this.siteBuiltAt >= SITE_REBUILD_SECONDS;
    if (!reset && key === this.siteKey && !stale && this.siteVersion >= 0) return;
    this.lastTilesRef = inp.tiles;
    this.siteKey = key;
    this.siteVersion = inp.version;
    this.siteBuiltAt = inp.timeSec;
    this.sites = computeDistrictSites(inp.tiles, inp.districts, inp.civId).slice(0, MAX_DISTRICT_LABELS);
    this.siteY.clear();
    for (const site of this.sites) {
      this.siteY.set(site.id, terrainSurfaceHeightAt(inp.mesh, inp.tiles, site.tx + 0.5, site.ty + 0.5));
    }
  }

  /** Keeps one atlas row per labelled district, repainting a row only when its name or colour changed. */
  private syncSlots(byId: Map<number, CityDistrict>): void {
    const wanted = new Set<number>();
    for (const site of this.sites) wanted.add(site.id);
    for (const [id, s] of this.slots) {
      if (!wanted.has(id)) {
        this.freeSlots.push(s.slot);
        this.slots.delete(id);
      }
    }
    let dirty = false;
    for (const site of this.sites) {
      const d = byId.get(site.id);
      if (!d) continue;
      const key = `${d.name}|${d.color}`;
      let s = this.slots.get(site.id);
      if (s && s.key === key) continue;
      if (!s) {
        const free = this.freeSlots.pop();
        if (free === undefined) continue;
        s = { slot: free, key: '', wPx: 0 };
        this.slots.set(site.id, s);
      }
      s.key = key;
      s.wPx = this.paint(s.slot, d.name, d.color);
      dirty = true;
    }
    if (dirty) this.texture.needsUpdate = true;
  }

  /** Paints one soft pill (dark glass, a dot in the district colour, the name) and returns its width in CSS px. */
  private paint(slot: number, name: string, color: string): number {
    const g = this.g2d!;
    const k = this.scale;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, slot * ROW_H * k, ATLAS_W * k, ROW_H * k);
    g.setTransform(k, 0, 0, k, 0, 0); // draw in CSS px; the canvas has k device pixels per CSS pixel
    const y = slot * ROW_H + ROW_PAD;
    g.font = `600 ${FONT_PX}px Inter, system-ui, -apple-system, sans-serif`;
    g.textBaseline = 'middle';
    const dot = 4.5;
    const pad = 8;
    const textW = Math.min(ATLAS_W - pad * 2 - dot * 2 - 7, g.measureText(name).width);
    const w = Math.ceil(pad + dot * 2 + 5 + textW + pad);
    const r = PILL_H / 2;
    g.beginPath();
    g.moveTo(r, y);
    g.lineTo(w - r, y);
    g.arc(w - r, y + r, r, -Math.PI / 2, Math.PI / 2);
    g.lineTo(r, y + PILL_H);
    g.arc(r, y + r, r, Math.PI / 2, (Math.PI * 3) / 2);
    g.closePath();
    g.fillStyle = 'rgba(14, 20, 30, 0.62)';
    g.fill();
    g.lineWidth = 1;
    g.strokeStyle = 'rgba(255, 255, 255, 0.22)';
    g.stroke();
    g.beginPath();
    g.arc(pad + dot, y + r, dot * 0.62, 0, Math.PI * 2);
    g.fillStyle = color;
    g.fill();
    g.fillStyle = 'rgba(0, 0, 0, 0.45)';
    g.fillText(name, pad + dot * 2 + 5 + 0.5, y + r + 1, textW);
    g.fillStyle = '#f8fafc';
    g.fillText(name, pad + dot * 2 + 5, y + r + 0.5, textW);
    g.setTransform(1, 0, 0, 1, 0, 0);
    return w;
  }

  public dispose(): void {
    this.group.removeFromParent();
    this.geo.dispose();
    this.material.dispose();
    this.texture.dispose();
  }
}
