// The projector's parts (models/machine.glb, built by assets/machine.py) with the film's materials.
import * as THREE from 'three';
import { wear, type WorldContext } from 'kinelume/world';

export type Part = THREE.Group;

const physical = (o: THREE.MeshPhysicalMaterialParameters) => new THREE.MeshPhysicalMaterial(o);

/** Thin clear glass: it shows what it reflects, most at its edges, and darkens a little there too. */
export function glassy(edge = 0.45): THREE.MeshPhysicalMaterial {
  const glass = physical({
    color: '#000000', roughness: 0.02, metalness: 0, envMapIntensity: 1.4, ior: 1.6, transparent: true, depthWrite: false, side: THREE.DoubleSide,
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
  });
  glass.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\n// A lamp inside would show as a row of dots: only the room is reflected.\nreflectedLight.directSpecular = vec3(0.0);')
      .replace('#include <opaque_fragment>', `#include <opaque_fragment>
      gl_FragColor = vec4(outgoingLight, ${edge.toFixed(2)} * pow(1.0 - abs(dot(normal, normalize(vViewPosition))), 2.5));`);
  };
  return glass;
}

/** One look per metal for the whole film. */
export function metals() {
  return {
    brass: wear(physical({ color: '#d29a3c', metalness: 1, roughness: 0.24, clearcoat: 0.15, clearcoatRoughness: 0.4 }), { smudge: 0.3, bump: 0.008, scale: 0.45, amount: 0.12, dirt: '#2a1606' }),
    brass_dark: wear(physical({ color: '#93652a', metalness: 1, roughness: 0.34 }), { smudge: 0.35, bump: 0.012, scale: 0.35, amount: 0.25, dirt: '#1d1008' }),
    steel: wear(physical({ color: '#c4cad3', metalness: 1, roughness: 0.2 }), { smudge: 0.28, bump: 0.005, scale: 0.5, amount: 0.03, dirt: '#0c0d10' }),
    steel_dark: wear(physical({ color: '#565b64', metalness: 1, roughness: 0.36 }), { smudge: 0.3, bump: 0.01, scale: 0.4, amount: 0.12, dirt: '#08090b' }),
    copper: wear(physical({ color: '#c06a38', metalness: 1, roughness: 0.25 }), { smudge: 0.35, bump: 0.01, scale: 0.3, amount: 0.3, dirt: '#241008' }),
    enamel: wear(physical({ color: '#0c0f13', metalness: 0.2, roughness: 0.32, clearcoat: 0.8, clearcoatRoughness: 0.12 }), { smudge: 0.25, bump: 0.01, scale: 0.25 }),
    ceramic: wear(physical({ color: '#cfc6b4', metalness: 0, roughness: 0.4, clearcoat: 0.4 }), { smudge: 0.3, bump: 0.02, scale: 0.3, amount: 0.35, dirt: '#5a4632' }),
    ruby: physical({ color: '#b01024', metalness: 0, roughness: 0.06, clearcoat: 1, emissive: '#3a0208', emissiveIntensity: 0.6 }),
    glass: glassy(),
  } satisfies Record<string, THREE.Material>;
}
export type Metals = ReturnType<typeof metals>;

/** Loads a model file and hands out copies of its named parts, upright as they were modelled (z towards the viewer). */
export async function shelf(ctx: WorldContext, file: string, materials: Partial<Record<string, THREE.Material>>) {
  const { scene } = await ctx.gltf(file);
  scene.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const own = mesh.material as THREE.MeshStandardMaterial;
    mesh.material = materials[own.name] ?? own;
    const clear = (mesh.material as THREE.Material).transparent;
    mesh.castShadow = !clear;
    mesh.receiveShadow = !clear;
  });
  return (name: string, swap?: Partial<Record<string, THREE.Material>>): Part => {
    const source = scene.getObjectByName(name);
    if (!source) throw new Error(`${file} has no part "${name}".`);
    const copy = source.clone(true);
    copy.position.set(0, 0, 0);
    copy.rotation.set(Math.PI / 2, 0, 0);
    if (swap) {
      copy.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (!mesh.isMesh) return;
        const known = Object.entries(materials).find(([, m]) => m === mesh.material)?.[0];
        if (known && swap[known]) mesh.material = swap[known]!;
      });
    }
    return new THREE.Group().add(copy);
  };
}
