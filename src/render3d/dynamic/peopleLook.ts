/**
 * Civilian "looks": per-person variety for instanced people without extra draw calls.
 *
 * Every civilian mesh (pedestrian, commuter, worker, scholar, priest) holds up to 8 looks
 * (casual, shoulder bag, umbrella, dog walker, seated, ...). Each instance picks a look, a skin tone
 * and a hair colour. Those choices travel in the low 3 bits of each channel of the per-instance tint:
 *
 *   R byte: [coat R high 5 bits | skin index 3 bits]
 *   G byte: [coat G high 5 bits | hair index 3 bits]
 *   B byte: [coat B high 5 bits | look index 3 bits]
 *
 * The coat keeps its colour to within 7/255 per channel. The vertex shader converts `instanceColor`
 * (linear) back to exact sRGB bytes, reads the indices, recolours vertices by role and collapses the
 * vertices of parts hidden in the instance's look. Vertex `aTint` codes >= 2 opt into this scheme;
 * 0..1 keeps the classic "mix(1, instanceColor, aTint)" tint, so vehicles and soldiers are unaffected.
 *
 * aTint code = 2 + role + 8 * hideMask   (hideMask bit k set => part hidden in look k; exact in float32)
 */
import * as THREE from 'three';

/** Vertex colour roles for the `aTint >= 2` people scheme. */
export const ROLE_PLAIN = 0; // keep authored vertex colour (shoes, props, metal)
export const ROLE_COAT = 1; // vertex colour × instance coat colour
export const ROLE_SKIN = 2; // SKIN_TONES[skin]
export const ROLE_HAIR = 3; // HAIR_COLOURS[hair]
export const ROLE_TROUSER = 4; // TROUSER_COLOURS[seed]
export const ROLE_ACCENT = 5; // ACCENT_COLOURS[seed]: bags, umbrellas, caps, strollers
export const ROLE_DOG = 6; // DOG_COATS[seed]
export const ROLE_COAT_LIGHT = 7; // coat colour lifted halfway to white (collars, scarves, shirt fronts)

/** Encodes a role + hide mask into an `aTint` vertex value. */
export function peopleCode(role: number, hideMask = 0): number {
  return 2 + (role & 7) + 8 * (hideMask & 0xff);
}

/** Hide mask for a part that should only be visible in `looks`. */
export function onlyIn(...looks: number[]): number {
  let vis = 0;
  for (const l of looks) vis |= 1 << l;
  return ~vis & 0xff;
}

// ---- Look indices (shared meaning across civilian archetypes where it matters to pedestrians.ts) ----
export const LOOK_CASUAL = 0;
export const LOOK_BAG = 1;
export const LOOK_HAT = 2;
/** Umbrella (rain) look for every archetype that has one. */
export const LOOK_UMBRELLA = 3;
export const LOOK_BACKPACK = 4;
/** Commuter mesh only: dog walker (dress with a casual palette). Pedestrian 5 = backpack + long hair. */
export const LOOK_DOG = 5;
/** Commuter mesh only: stroller (dress with a casual palette). Pedestrian 6 = handbag + cap. */
export const LOOK_STROLLER = 6;
/** Seated (pedestrian + commuter): place the instance with `SEAT_HIP_Y` below the seat top. */
export const LOOK_SEATED = 7;

export type CivilianArch = 'pedestrian' | 'commuter' | 'worker' | 'scholar' | 'priest';

/** Looks pedestrians.ts may give to an ordinary walker of each archetype (dry weather). */
export const WALK_LOOKS: Record<CivilianArch, readonly number[]> = {
  pedestrian: [0, 1, 2, 4, 5, 6],
  commuter: [0, 1, 2, 4, 1, 0],
  worker: [0, 1, 2, 3, 4, 5, 6, 7],
  scholar: [0, 1, 2, 3, 4, 5, 6, 7],
  priest: [0, 1, 2, 3, 4, 5, 6, 7],
};
/** Look used when it rains, or -1 if the archetype has no umbrella. */
export const RAIN_LOOK: Record<CivilianArch, number> = {
  pedestrian: LOOK_UMBRELLA,
  commuter: LOOK_UMBRELLA,
  worker: -1,
  scholar: -1,
  priest: -1,
};
/** Look index of the seated pose, or -1. */
export const SEATED_LOOK: Record<CivilianArch, number> = {
  pedestrian: LOOK_SEATED,
  commuter: LOOK_SEATED,
  worker: -1,
  scholar: -1,
  priest: -1,
};

/**
 * Model-space (unscaled) hip height of the seated pose. The figure is built so that a seat whose
 * top is at world height Y needs the instance origin at `Y - SEAT_HIP_Y * archetypeScale`.
 */
export const SEAT_HIP_Y = 0.034;

// ---- Palettes (sRGB hex; converted to linear for the shader, exactly like rgb() vertex colours) ----
export const SKIN_TONES = [
  '#f7d9bf', '#efc4a1', '#e2ab84', '#cf9468', '#b47a52', '#93603c', '#734629', '#54321f',
] as const;
export const HAIR_COLOURS = [
  '#1e1915', '#3a281d', '#5b3a22', '#85592f', '#c49a55', '#e3c98d', '#9b4426', '#bdb7ae',
] as const;
export const TROUSER_COLOURS = [
  '#2b3447', '#383b41', '#34507b', '#4a5a3b', '#9c8762', '#202328', '#6a4933', '#80868f',
] as const;
export const ACCENT_COLOURS = [
  '#7a4a2d', '#c4392f', '#2e6f90', '#e0b54a', '#3d3d45', '#f1ede4', '#6e4c8c', '#2f7d50',
] as const;
export const DOG_COATS = ['#c9a06a', '#3a2e27', '#efe8dc', '#8a5a33'] as const;

/** Packs coat colour + skin/hair/look indices into one 24-bit tint (see module doc). */
export function packPersonTint(coatHex: number, skin: number, hair: number, look: number): number {
  return ((coatHex & 0xf8f8f8) | ((skin & 7) << 16) | ((hair & 7) << 8) | (look & 7)) >>> 0;
}

/** Inverse of packPersonTint for the indices (tests / debugging). */
export function unpackPersonTint(tint: number): { skin: number; hair: number; look: number } {
  return { skin: (tint >> 16) & 7, hair: (tint >> 8) & 7, look: tint & 7 };
}

const _c = new THREE.Color();
function glslPalette(name: string, hexes: readonly string[]): string {
  const items = hexes.map((h) => {
    _c.set(h); // sRGB -> linear, matching geoKit rgb()
    return `vec3(${_c.r.toFixed(5)}, ${_c.g.toFixed(5)}, ${_c.b.toFixed(5)})`;
  });
  return `const vec3 ${name}[${hexes.length}] = vec3[${hexes.length}](${items.join(', ')});`;
}

/**
 * GLSL declarations (inject after `#include <common>` in a vertex shader that declares
 * `attribute float aTint`). Defines `dynPeople(code, instanceColor, out colourMul, out hide)`.
 */
export function peopleGlslHeader(): string {
  return `
${glslPalette('DYN_SKIN', SKIN_TONES)}
${glslPalette('DYN_HAIR', HAIR_COLOURS)}
${glslPalette('DYN_TROUSER', TROUSER_COLOURS)}
${glslPalette('DYN_ACCENT', ACCENT_COLOURS)}
${glslPalette('DYN_DOG', DOG_COATS)}
vec3 dynLinToSrgb(vec3 c) {
  c = max(c, vec3(0.0));
  return mix(c * 12.92, 1.055 * pow(c, vec3(0.41666)) - 0.055, step(vec3(0.0031308), c));
}
void dynPeople(float code, vec3 ic, out vec3 col, out float hide) {
  int v = int(code + 0.5) - 2;
  int role = v & 7;
  int hideMask = (v >> 3) & 255;
  ivec3 by = ivec3(floor(dynLinToSrgb(ic) * 255.0 + 0.5));
  int skin = by.r & 7;
  int hair = by.g & 7;
  int look = by.b & 7;
  int seed = (by.r >> 3) * 7 + (by.g >> 3) * 13 + (by.b >> 3) * 3 + skin * 5 + hair * 11;
  hide = float((hideMask >> look) & 1);
  col = vec3(1.0);
  if (role == 1) col = ic;
  else if (role == 2) col = DYN_SKIN[skin];
  else if (role == 3) col = DYN_HAIR[hair];
  else if (role == 4) col = DYN_TROUSER[seed & 7];
  else if (role == 5) col = DYN_ACCENT[(seed >> 3) & 7];
  else if (role == 6) col = DYN_DOG[(seed >> 1) & 3];
  else if (role == 7) col = mix(ic, vec3(0.86), 0.55);
}
`;
}

/** JS mirror of the shader's byte recovery (used by tests to prove the round trip is exact). */
export function shaderRecoverBytes(tint: number): [number, number, number] {
  _c.setHex(tint); // the exact path DynamicLayer3D.emitVehicle uses
  const enc = (c: number): number => {
    const x = Math.max(0, c);
    const s = x < 0.0031308 ? x * 12.92 : 1.055 * Math.pow(x, 0.41666) - 0.055;
    return Math.floor(Math.fround(s) * 255 + 0.5);
  };
  return [enc(Math.fround(_c.r)), enc(Math.fround(_c.g)), enc(Math.fround(_c.b))];
}
