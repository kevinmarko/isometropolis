/**
 * Moving-caster shadows (perf-internals): a second, per-frame shadow map for the dynamic layer.
 *
 * The sun's shadow map holds the static scene and is re-rendered only on events (pan, zoom, sun shift, chunk
 * rebuild; see renderer3d.ts). Vehicles, people and boats move every frame, so drawing them into that map either
 * forces a full shadow pass every frame or leaves their shadows behind between refreshes (the old 24/96-frame
 * timer). Instead the renderer adds a companion DirectionalLight (`sunDyn`): intensity 0, the same direction and
 * shadow window as the sun's last fit, casting shadows only from the dynamic layer, re-rendered every frame at half
 * the sun map's resolution.
 *
 * three.js applies each light's shadow only to that light's own contribution, and the companion contributes
 * nothing. `installDynShadowChunk` patches `lights_fragment_begin` so that, when exactly two directional lights
 * cast shadows, light 0 (the sun) is multiplied by both shadow maps and light 1 (the companion) is skipped. Lights
 * that cast shadows are sorted first and the sort is stable, so the sun (added to the scene first) is index 0.
 * Nothing else in the app adds a directional shadow-casting light; adding one would need this patch revisited.
 */
import * as THREE from 'three';

const MARK = '/* isometropolis: dynamic-caster shadow */';

const ORIGINAL =
  'directLight.color *= ( directLight.visible && receiveShadow ) ? getShadow( directionalShadowMap[ i ], directionalLightShadow.shadowMapSize, directionalLightShadow.shadowIntensity, directionalLightShadow.shadowBias, directionalLightShadow.shadowRadius, vDirectionalShadowCoord[ i ] ) : 1.0;';

// No braces in the replacement: three's loop unroller ends the loop body at the first `}` before
// `#pragma unroll_loop_end`, and only rewrites `[ i ]` / UNROLLED_LOOP_INDEX, so the literal `[ 1 ]` survives.
const PATCHED = `${MARK}
		#if NUM_DIR_LIGHT_SHADOWS == 2 && UNROLLED_LOOP_INDEX == 1
		directLight.color = vec3( 0.0 );
		#else
		${ORIGINAL}
		#endif
		#if NUM_DIR_LIGHT_SHADOWS == 2 && UNROLLED_LOOP_INDEX == 0
		directionalLightShadow = directionalLightShadows[ 1 ];
		directLight.color *= ( directLight.visible && receiveShadow ) ? getShadow( directionalShadowMap[ 1 ], directionalLightShadow.shadowMapSize, directionalLightShadow.shadowIntensity, directionalLightShadow.shadowBias, directionalLightShadow.shadowRadius, vDirectionalShadowCoord[ 1 ] ) : 1.0;
		#endif`;

/** Patches three's lights chunk once (idempotent). Must run before the first material compiles. */
export function installDynShadowChunk(): boolean {
  const chunk = THREE.ShaderChunk.lights_fragment_begin;
  if (chunk.includes(MARK)) return true;
  if (!chunk.includes(ORIGINAL)) {
    console.warn('dynShadow: three lights_fragment_begin changed; moving-caster shadow map disabled');
    return false;
  }
  (THREE.ShaderChunk as Record<string, string>).lights_fragment_begin = chunk.replace(ORIGINAL, PATCHED);
  return true;
}

/** The dynamic map's size per axis: half the static map's, at least 512. */
export function dynShadowMapSize(staticSize: number): number {
  return Math.max(512, Math.round(staticSize / 2));
}
