// The bearer's clay: red heat fresh from the fire, cracks that let the light out, and at the end a glaze with gold in the
// same cracks. One pattern of cracks belongs to the body, so what breaks in the fall is what is mended in the morning.
import * as THREE from 'three';
import { standardMaterial } from 'kinelume/kiln';
import { CLAY } from '../models/bearer';

export interface ClayState {
  /** 0 cold, 1 glowing orange, 2 nearly white. */
  heat: { value: number };
  /** How far the cracks have run from where he was hit (0 to 1), and how much light comes through them. */
  crack: { value: number };
  leak: { value: number };
  /** Ash and dust on him. */
  ash: { value: number };
}

export function clay({ glazed = false }: { glazed?: boolean } = {}) {
  const state: ClayState = { heat: { value: 0 }, crack: { value: glazed ? 1 : 0 }, leak: { value: 0 }, ash: { value: 0 } };
  const material = standardMaterial(CLAY) as THREE.MeshPhysicalMaterial, before = material.onBeforeCompile.bind(material);
  if (glazed) Object.assign(material, { clearcoat: 1, clearcoatRoughness: 0.05 });
  material.onBeforeCompile = (shader, renderer) => {
    before(shader, renderer);
    Object.assign(shader.uniforms, { uHeat: state.heat, uCrack: state.crack, uLeak: state.leak, uAsh: state.ash });
    shader.fragmentShader = shader.fragmentShader
      .replace('float kHeight, kRough, kMetal, kGlint; vec3 kTilt;', `float kHeight, kRough, kMetal, kGlint; vec3 kTilt; uniform float uHeat, uCrack, uLeak, uAsh; float kLine, kDeep;
        // Black-body colours, as a potter reads them.
        vec3 kGlow(float h) { return mix(mix(vec3(0.9, 0.045, 0.004), vec3(1.6, 0.36, 0.03), smoothstep(0.35, 1.0, h)), vec3(2.6, 1.6, 0.75), smoothstep(1.0, 1.9, h)) * smoothstep(0.0, 1.0, h) * (0.4 + 1.6 * h); }`)
      .replace('roughnessFactor = kRough;', `roughnessFactor = kRough;
        {
          // Shards meet at the cracks: cells, bent by noise so that no crack is straight.
          vec3 q = vSurfaceAt * 4.1 + (sN3(vSurfaceAt * 9.0) - 0.5) * 0.24 + (sN3(vSurfaceAt * 60.0) - 0.5) * 0.10 + 3.1;
          vec4 cells = sCells(q); float gap = cells.y - cells.x;
          float far = length((vSurfaceAt - vec3(-0.13, 0.62, 0.06)) * vec3(1.0, 0.8, 1.0));
          float run = clamp((uCrack * 0.95 - far) * 5.0 + (sNoise(vSurfaceAt * 23.0) - 0.5) * 0.8, 0.0, 1.0);
          float wide = ${glazed ? '0.030' : '0.014 + 0.026 * uLeak * exp(-far * 2.0) + 0.02 * smoothstep(0.55, 0.8, sNoise(vSurfaceAt * 14.0 + 5.0))'};
          kLine = smoothstep(wide * run + 0.008, wide * run * 0.35, gap) * step(0.02, run);
          kDeep = smoothstep(wide * 5.0, 0.0, gap) * run;
          ${glazed ? `
          // A celadon glaze: deep where it pools, thin and warm where it broke over an edge.
          float pool = sFbm(vSurfaceAt * 6.0 + 9.0), drip = smoothstep(0.10, 0.16, vSurfaceAt.y + (sNoise(vec3(vSurfaceAt.x * 19.0, 2.0, vSurfaceAt.z * 19.0)) - 0.5) * 0.09);
          vec3 glaze = mix(vec3(0.12, 0.34, 0.29), vec3(0.42, 0.66, 0.54), smoothstep(0.3, 0.72, pool + normalize(vSurfaceNormal).y * 0.1));
          glaze *= 0.9 + 0.2 * smoothstep(0.52, 0.6, sNoise(vSurfaceAt * 90.0));
          diffuseColor.rgb = mix(diffuseColor.rgb, glaze, drip); roughnessFactor = mix(roughnessFactor, 0.16, drip); kHeight *= 1.0 - 0.85 * drip; kFine *= 1.0 - 0.94 * drip;
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.95, 0.58, 0.18), kLine); roughnessFactor = mix(roughnessFactor, 0.22, kLine); kMetal = mix(kMetal, 1.0, kLine); kHeight += kLine * 0.5;`
          : `
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.30, 0.28, 0.27), uAsh * (0.35 + 0.65 * smoothstep(0.35, 0.65, sFbm(vSurfaceAt * 7.0 + 1.0))) * 0.85);
          diffuseColor.rgb *= 1.0 - 0.9 * kLine; kHeight -= kLine * 1.4;
          diffuseColor.rgb *= mix(1.0, 0.25, smoothstep(0.3, 1.2, uHeat));`}
        }`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        {
          float uneven = 0.72 + 0.55 * sFbm(vSurfaceAt * 5.0 + 4.0);
          totalEmissiveRadiance += kGlow(uHeat * uneven) * 0.9;
          totalEmissiveRadiance += (vec3(7.0, 2.1, 0.32) * kLine + vec3(1.1, 0.16, 0.012) * kDeep * kDeep) * uLeak;
        }`);
  };
  material.customProgramCacheKey = () => `twice-fired-clay-${glazed}`;
  return { material, state };
}
