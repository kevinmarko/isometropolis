/**
 * Zero-copy transferable geometry codec for the chunk Web Worker pool.
 *
 * `encodeGeoBatch` packs a `GeoBatch` (including its `lodNear` / `lodFar` sub-batches, `aEmis`,
 * `aWinCell`, `lodRange`, and `bbox`) into freshly allocated `Float32Array`s matching
 * `GeoBatch.toGeometry(forceEmis, winCells)` bit-for-bit. `decodeBatchToGeometry` wraps the
 * transferred `Float32Array`s directly into `THREE.BufferAttribute`s without copying.
 */
import * as THREE from 'three';
import type { ChunkBatches } from '../chunkTypes.ts';
import { fillWindowCells, hypot3, type GeoBatch, type GeoLodRange } from '../geoKit.ts';
import {
  WORKER_BATCH_KEYS,
  type EncodedBatch,
  type EncodedChunkBatches,
  type WorkerBatchKey,
} from './protocol.ts';

/** Per-batch packing flags matching `Renderer3D.buildChunk` / `stepPendingJob` exactly. */
export const BATCH_ENCODE_SPEC: Record<WorkerBatchKey, { forceEmis: boolean; winCells: boolean }> = {
  ground: { forceEmis: false, winCells: false },
  solid: { forceEmis: false, winCells: false },
  emissive: { forceEmis: true, winCells: true },
  glass: { forceEmis: true, winCells: true },
  metal: { forceEmis: false, winCells: false },
  beam: { forceEmis: false, winCells: false },
  flag: { forceEmis: true, winCells: false },
  water: { forceEmis: true, winCells: false },
  treeNear: { forceEmis: true, winCells: false },
  treeFar: { forceEmis: false, winCells: false },
};

/**
 * Packs a single `GeoBatch` into transferable `Float32Array` buffers.
 * Identical Float64 -> Float32 rounding, bounding box, LOD range, and window-cell hash as `GeoBatch.toGeometry`.
 */
export function encodeGeoBatch(
  batch: GeoBatch,
  forceEmis = false,
  winCells = false
): EncodedBatch | null {
  const near = batch.lodNear && batch.lodNear.pos.length > 0 ? batch.lodNear : null;
  const far = batch.lodFar && batch.lodFar.pos.length > 0 ? batch.lodFar : null;
  const parts: GeoBatch[] = [];
  if (near) parts.push(near);
  parts.push(batch);
  if (far) parts.push(far);

  let n = 0;
  let useEmis = forceEmis;
  for (const b of parts) {
    n += b.pos.length;
    useEmis = useEmis || b.useEmis;
  }
  if (n === 0) return null;

  const pos = new Float32Array(n);
  const nor = new Float32Array(n);
  const col = new Float32Array(n);
  const emis = useEmis ? new Float32Array(n / 3) : undefined;
  const winCell = useEmis && winCells ? new Float32Array(n / 3) : undefined;

  let minX = Infinity,
    minY = Infinity,
    minZ = Infinity;
  let maxX = -Infinity,
    maxY = -Infinity,
    maxZ = -Infinity;
  let o = 0;

  for (const b of parts) {
    const bp = b.pos,
      bnor = b.nor,
      bcol = b.col,
      bem = b.emis;
    const bn = bp.length;
    for (let i = 0; i < bn; i += 3) {
      const x = bp[i],
        y = bp[i + 1],
        z = bp[i + 2];
      const j = o + i;
      pos[j] = x;
      pos[j + 1] = y;
      pos[j + 2] = z;
      nor[j] = bnor[i];
      nor[j + 1] = bnor[i + 1];
      nor[j + 2] = bnor[i + 2];
      col[j] = bcol[i];
      col[j + 1] = bcol[i + 1];
      col[j + 2] = bcol[i + 2];
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
      if (z < minZ) minZ = z;
      if (z > maxZ) maxZ = z;
    }
    if (emis && bem.length === bn / 3) emis.set(bem, o / 3);
    if (winCell) fillWindowCells(bp, bcol, bem.length === bn / 3 ? bem : null, winCell, o / 3, bn / 3);
    o += bn;
  }

  let lodRange: GeoLodRange | undefined;
  if (near || far) {
    const nNear = near ? near.pos.length / 3 : 0;
    const nCore = batch.pos.length / 3;
    const nFar = far ? far.pos.length / 3 : 0;
    lodRange = {
      nearStart: 0,
      nearCount: nNear + nCore,
      farStart: nNear,
      farCount: nCore + nFar,
    };
  }

  const encoded: EncodedBatch = {
    pos,
    nor,
    col,
    bbox: [minX, minY, minZ, maxX, maxY, maxZ],
  };
  if (emis) encoded.emis = emis;
  if (winCell) encoded.winCell = winCell;
  if (lodRange) encoded.lodRange = lodRange;
  return encoded;
}

/**
 * Encodes every non-empty batch of a `ChunkBatches` bundle and collects every backing `ArrayBuffer`
 * into `transfer` for zero-copy `postMessage`.
 */
export function encodeChunkBatches(batches: ChunkBatches): {
  encoded: EncodedChunkBatches;
  transfer: ArrayBuffer[];
} {
  const encoded: EncodedChunkBatches = {};
  const transfer: ArrayBuffer[] = [];
  for (const key of WORKER_BATCH_KEYS) {
    const b = batches[key];
    if (!b || b.totalVertexCount === 0) continue;
    const spec = BATCH_ENCODE_SPEC[key];
    const enc = encodeGeoBatch(b, spec.forceEmis, spec.winCells);
    if (!enc) continue;
    encoded[key] = enc;
    transfer.push(
      enc.pos.buffer as ArrayBuffer,
      enc.nor.buffer as ArrayBuffer,
      enc.col.buffer as ArrayBuffer
    );
    if (enc.emis) transfer.push(enc.emis.buffer as ArrayBuffer);
    if (enc.winCell) transfer.push(enc.winCell.buffer as ArrayBuffer);
  }
  return { encoded, transfer };
}

/**
 * Wraps one transferred `EncodedBatch` into a `THREE.BufferGeometry` without copying vertex arrays.
 */
export function decodeBatchToGeometry(enc: EncodedBatch): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(enc.pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(enc.nor, 3));
  g.setAttribute('color', new THREE.BufferAttribute(enc.col, 3));
  if (enc.emis) g.setAttribute('aEmis', new THREE.BufferAttribute(enc.emis, 1));
  if (enc.winCell) g.setAttribute('aWinCell', new THREE.BufferAttribute(enc.winCell, 1));
  if (enc.lodRange) {
    g.userData.lodRange = { ...enc.lodRange };
    g.setDrawRange(0, enc.lodRange.nearCount);
  }
  const [minX, minY, minZ, maxX, maxY, maxZ] = enc.bbox;
  g.boundingBox = new THREE.Box3(
    new THREE.Vector3(minX, minY, minZ),
    new THREE.Vector3(maxX, maxY, maxZ)
  );
  const cx = (minX + maxX) * 0.5;
  const cy = (minY + maxY) * 0.5;
  const cz = (minZ + maxZ) * 0.5;
  const r = hypot3(maxX - minX, maxY - minY, maxZ - minZ) * 0.5;
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(cx, cy, cz), r);
  return g;
}

/**
 * Decodes all present batches in an `EncodedChunkBatches` payload into `THREE.BufferGeometry` instances.
 */
export function decodeChunkBatches(
  encoded: EncodedChunkBatches
): Partial<Record<WorkerBatchKey, THREE.BufferGeometry>> {
  const out: Partial<Record<WorkerBatchKey, THREE.BufferGeometry>> = {};
  for (const key of WORKER_BATCH_KEYS) {
    const enc = encoded[key];
    if (enc) out[key] = decodeBatchToGeometry(enc);
  }
  return out;
}
