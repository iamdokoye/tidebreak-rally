import { MeshBasicMaterial, MeshStandardMaterial, type ColorRepresentation, type Texture, type MeshStandardMaterialParameters, type Object3D } from 'three';
import { Color } from 'three';

/** Objects on this layer are drawn a second time into the glow buffer; nothing else ever blooms. */
export const GLOW_LAYER = 1;

export const glows = <T extends Object3D>(object: T): T => {
  object.layers.enable(GLOW_LAYER);
  return object;
};

/** Seconds, for everything that sways. */
export const wind = { value: 0 };

const reliefs = new Map<MeshStandardMaterial, Texture>();
/** Fine bumps from a texture's brightness, `depth` metres from black to white. Only drawn on quality levels with `detail`. */
export function relief<M extends MeshStandardMaterial>(material: M, map: Texture, depth: number): M {
  material.bumpScale = depth;
  reliefs.set(material, map);
  material.addEventListener('dispose', () => reliefs.delete(material));
  return material;
}
export function showRelief(on: boolean) {
  for (const [material, map] of reliefs) {
    if (!!material.bumpMap === on) continue;
    material.bumpMap = on ? map : null;
    material.needsUpdate = true;
  }
}

/** Standard shading, plus light baked per vertex (see `bake`) and a per-object `open` amount for things that move. `sway` bends instances in the breeze; `stone` adds rock layers at that scale; `grime` is how much dust clings low down. */
export function toy(params: MeshStandardMaterialParameters = {}, open = { value: 1 }, sway = 0, stone = 0, grime = 0): MeshStandardMaterial {
  const material = new MeshStandardMaterial({ vertexColors: true, roughness: 0.75, ...params });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.open = open;
    shader.uniforms.wind = wind;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 bake;\nattribute vec2 finish;\nvarying vec2 vFinish;\nvarying vec3 vLocal;\nvarying vec4 vBake;\nvarying vec3 vStone;\nuniform float wind;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vBake = bake;
        vFinish = finish;
        vLocal = position;
        vStone = (modelMatrix * ${stone ? '' : '0.0 * '}vec4(position, 1.0)).xyz;
        ${sway > 0 ? `{
          vec2 at = instanceMatrix[3].xz;
          float k = max(position.y, 0.0) * ${sway.toFixed(3)};
          transformed.x += sin(wind * 1.7 + at.x * 0.21 + at.y * 0.17) * k;
          transformed.z += sin(wind * 2.3 + at.y * 0.29 + position.x * 1.5) * k * 0.6;
        }` : ''}`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float open;\nvarying vec2 vFinish;\nvarying vec3 vLocal;\nvarying vec4 vBake;\nvarying vec3 vStone;')
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        ${stone > 0 ? `{
          // Uneven bands of rock, with darker cracks and pale flecks.
          vec3 w = vStone * ${stone.toFixed(3)};
          float bend = sin(w.x * 0.32 + sin(w.z * 0.21) * 2.0) * 0.9 + sin(w.z * 0.45 + w.x * 0.13) * 0.6;
          float layer = w.y * 1.5 + bend;
          float band = sin(layer) * 0.5 + sin(layer * 2.7 + 1.0) * 0.3;
          float crack = smoothstep(0.82, 1.0, sin(layer * 1.35 + 2.0));
          float fleck = sin(w.x * 5.1 + w.y * 3.0) * sin(w.y * 6.3 + w.z * 1.7) * sin(w.z * 5.7 - w.x * 2.1);
          diffuseColor.rgb *= 1.0 + band * 0.17 + fleck * 0.1 - crack * 0.3;
        }` : ''}
        float dusty = 0.0;
        ${grime > 0 ? `{
          float blot = sin(vLocal.x * 9.0 + sin(vLocal.z * 7.0) * 1.7) * sin(vLocal.z * 5.3 + vLocal.y * 11.0) * 0.5 + 0.5;
          dusty = clamp(smoothstep(0.12, -0.36, vLocal.y) * (0.45 + blot * 0.75), 0.0, 1.0) * ${grime.toFixed(2)};
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.56, 0.39, 0.24), dusty);
        }` : ''}`,
      )
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nif (vFinish.x > 0.0) roughnessFactor = vFinish.x;\nroughnessFactor = mix(roughnessFactor, 0.95, dusty);')
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nif (vFinish.x > 0.0) metalnessFactor = vFinish.y;\nmetalnessFactor *= 1.0 - dusty;')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += vBake.rgb * diffuseColor.rgb;')
      .replace(
        '#include <lights_fragment_end>',
        `#include <lights_fragment_end>
        float sky = vBake.a * open;
        reflectedLight.directDiffuse *= sky;
        reflectedLight.directSpecular *= sky;
        reflectedLight.indirectDiffuse *= mix(0.3, 1.0, sky);
        reflectedLight.indirectSpecular *= mix(0.2, 1.0, sky);`,
      );
  };
  material.customProgramCacheKey = () => `toy${sway}/${stone}/${grime}`;
  return material;
}

/** A lit-from-within part. `power` above 1 feeds the bloom. */
export const lamp = (tint: ColorRepresentation, power = 1.6) => new MeshBasicMaterial({ color: new Color(tint).multiplyScalar(power) });
