# 3D: modelling, camera, light, screens

Contents: 1 How it works · 2 Units and placing things · 3 Camera · 4 Shapes · 5 Materials and light · 6 Instances, text, glTF · 7 Screens · 8 Composing with copy · 9 Cost and pitfalls · 10 Worlds: your own three.js · 11 Kiln: models written in code

## 1. How it works

Shapes are built on the CPU into closed meshes (a solid-modelling library handles unions, subtractions and intersections), cached by content under `.kinelume/cache`, and drawn on the GPU with physically based materials, shadows, depth of field and motion blur. Nothing is fetched. A `Scene3D` sits inside a `Scene` like a layer; HTML layers stacked after it draw on top of it, so copy goes in a later `Layer`.

## 2. Units and placing things

- One unit is arbitrary but consistent. With `camera.orbit({ radius: 12, fov: 30 })` at 1080p one unit is about 168 px at the target distance: pixels per unit = 1080 / (2 x distance x tan(fov / 2)). A sphere of radius 1 is then about 336 px across.
- `position`, `rotation` (degrees) and `scale` take `[x, y, z]`; each component may be a number or an animation (`keys`, `tween`, `spin`). `scale` is a number or animation, uniform.
- Axes: x right, y up, z toward the camera when `azimuth` is 0.
- Orientation of shapes: `box(w, h, d)` is x, y, z; `cylinder` stands upright (axis y); `torus` lies facing the camera (axis z), so `rotation={[90, 0, 0]}` makes a horizontal ring; `extrude` takes a profile in the x-y plane and gives it thickness along z (centred); `plane` faces +z; `revolve` turns a profile `[radius, height]` around the y axis.
- Resting on the ground: with `ground={g}`, an object's lowest point should be at `y = g`. A sphere of radius r rests at `g + r`; a box of height h at `g + h / 2`.

## 3. Camera

- `camera.orbit({ radius, height, azimuth, target, fov, aperture })`: the camera sits at `radius` horizontally from `target` and `height` above it, always looking at it. `azimuth` is in degrees: 0 puts the camera on the +z side, positive angles swing it toward +x (the scene appears to turn the other way). Animate it for a slow orbit: `tween(-30, 20, { duration: 8, ease: 'inOutCubic' })`. Defaults: radius 8, height 1, azimuth 0, target `[0,0,0]`, fov 35, aperture 0. The real distance is a little more than `radius` when `height` is large.
- `camera.at({ position, target, fov, aperture })`: a fixed or animated position.
- `fov` is vertical, in degrees: 25 to 35 is a product-photo lens; wider exaggerates perspective.
- `aperture` is depth-of-field strength (0 = everything sharp; 0.03 to 0.07 is a soft background). It needs `samples` above 1 on the Scene3D (6 to 8 is smooth; the cost is proportional to samples).
- Everything except `target` and `aperture` can be animated.

## 4. Shapes

```tsx
shape.box(w, h, d, { radius, bevel })          // radius rounds the edges; bevel defaults to min(radius, d/2)
shape.cylinder(radius, height, round)          // round softens both rims
shape.sphere(radius)
shape.torus(radius, tube)
shape.extrude(points, depth, { holes, bevel }) // closed polygon [[x, y], ...]; holes go through; bevel rounds the edges
shape.revolve(profile, { smooth })             // [[radius, height], ...] turned around y: vases, bottles, pawns; smooth: 6 curves it
shape.gear(teeth, { module, depth, bore, bevel }) // involute gear facing z; same module meshes at (t1 + t2) * module / 2
shape.tube(points, radius, { sides })          // a wire through [[x, y, z], ...]
shape.text('Hi', { size, depth })              // 3D lettering in the bundled grotesque
shape.plane(width, height, radius)             // flat rounded rectangle with texture coordinates, for screens and cards
```

Modelling operations return a new shape: `a.union(b)`, `a.subtract(b)`, `a.intersect(b)`, `.translate(x, y, z)`, `.rotate(x, y, z)` (degrees), `.scale(x, y?, z?)`. A rounded cube with a sphere cut out of it: `shape.box(1, 1, 1, { radius: 0.16 }).subtract(shape.sphere(0.62))`. A flat `plane` cannot be used in a boolean. Empty results are reported (`model`).

## 5. Materials and light

| Material | Look |
|---|---|
| `material.matte(color)` | diffuse clay or paper: the safest, best-looking default |
| `material.plastic(color, { roughness })` | glossy plastic |
| `material.metal(color, { roughness })` | reflects a small built-in studio environment: bright under `soft` lighting, dark under `neon`; judge it on a still, and keep `roughness` 0.2 to 0.4 |
| `material.glass(color, { roughness })` | refracts other 3D objects, not the HTML behind the scene |
| `material.emissive(color, intensity)` | self-lit (glow sources, LEDs); intensity can be animated |
| `material.screen(layerId)` | shows a texture layer, unlit (section 7) |

`lighting` on `Scene3D` (default from the theme):

- `soft`: a strong studio environment, one white key light that casts the shadows and a warm fill. Even and neutral: the right choice for light grounds, clay and print looks.
- `studio`: a white key light plus rim lights in the theme's `accent` and `accent2` colours, so objects pick up those tints. Contrasty.
- `neon`: strong `accent` and `accent2` coloured lights and little environment: saturated and dark.

Only the key light casts shadows, and only within about 10 units of the centre. The `ground` height adds a floor that catches them and is otherwise invisible; set it to the height of the lowest object.

## 6. Instances, text, glTF

- `Instances`: `geo`, `material`, `count`, `layout` (`grid | ring | sphere | scatter`, default grid), `spacing` (1), `seed` (1), `wave` (0, an animated ripple), plus position, rotation, scale. One draw call for up to 50 000 copies. A `ring` of small cubes on the ground reads as a plan view of the scene.
- `Text3D`: `text`, `size`, `depth`, `material`, plus placement. One bundled Latin font; check with a still.
- `Gltf`: `src` (a `.glb` or `.gltf` in the project; external buffers and images next to a `.gltf` are found and included in the cache key), `animation` (the name of the clip to play, seeked to scene time), plus placement. Models arrive at arbitrary size: measure and set `scale`.

## 7. Screens: HTML on a 3D device

```tsx
<Layer id="screen" texture size={[640, 480]} className="screen">...plain HTML...</Layer>
<Scene3D ...>
  <Group> <Mesh geo={shape.box(3.3, 2.5, 0.22, { radius: 0.16 })} material={material.matte('#101113')} />
          <Mesh geo={shape.plane(3.08, 2.28, 0.1)} material={material.screen('screen')} position={[0, 0, 0.113]} /> </Group>
</Scene3D>
```

- Match the layer's aspect ratio to the plane (640 x 480 is 4:3, 3.08 x 2.28 is 1.35:1 close enough; make them equal to avoid stretching).
- A texture layer is not drawn on screen. Put only plain HTML and CSS in it: a `Motion`, `Live` or other moving element inside it would not appear on the device. The texture is photographed once per scene.
- Put the plane slightly in front of the body (0.113 in front of a 0.22-thick box).

## 8. Composing with copy

Keep the 3D on one side and the copy on the other. Push the 3D sideways by moving the camera `target` the other way: a target at `x = -1.35` puts world `x = 0` about 227 px right of the centre at 168 px per unit; screen x = 960 + (x - targetX) x pixels-per-unit. Check the ring or the widest object stays inside the frame (leave 100 px), and check no object sits behind text.

## 9. Cost and pitfalls

- 3D is cheap per frame on a GPU (hundreds of fps for simple scenes) but `samples` multiplies the work. `--motion-blur N` shares those samples (the larger of the two counts), so it costs nothing extra once `samples` is above N.
- `heavy-model` warns above 300 000 triangles. Large `count` Instances are fine; large booleans on dense shapes are the slow part, and are cached.
- A `Scene3D` that contains something other than the six object components reports `scene3d`; `Group` and the others only work inside a `Scene3D` (elsewhere they render nothing).
- Flat extrusions seen edge-on look like slabs (animate rotation within about 30 degrees of face-on).
- Objects intersecting the ground or each other look wrong in shadows: do the placement arithmetic in section 2.
- Always look at a still (`kinelume still video.tsx --at <seconds>`) at the moment the camera is at its most extreme.

## 10. Worlds: your own three.js

For film-style 3D (sparks, smoke, light shafts, water, planets, machines, title reveals) write the scene in three.js and let KineLume be the camera: it adds depth of field, motion blur, soft shadows, glow, tone mapping, caching and encoding. `examples/first-light` is a 48-second film made of seven worlds.

```tsx
<Scene3D lighting="none" samples={48} look={{ tonemap: 'agx', glow: 0.1 }}><World src="worlds/lamp.ts" props={{ warm: true }} /></Scene3D>
```

```ts
// worlds/lamp.ts
import * as THREE from 'three';
import { curve, defineWorld, evaluate, mirror, particles, studio, wear } from 'kinelume/world';

export default defineWorld<{ warm: boolean }>(async (ctx, props) => {
  await ctx.environment(studio([{ size: [6, 2], intensity: 12, position: [0, 6, 3] }]));           // what metal reflects
  const ball = new THREE.Mesh(new THREE.SphereGeometry(1, 96, 64), wear(new THREE.MeshPhysicalMaterial({ color: '#c8913a', metalness: 1, roughness: 0.25 })));
  const key = new THREE.SpotLight(props.warm ? '#ffc27a' : '#ffffff', 300, 30, 0.5, 0.6);
  key.position.set(-3, 5, 4); key.castShadow = true;
  ctx.soften(key, 0.3);                                                                            // a soft shadow
  ctx.root.add(ball, key, mirror(ctx, { size: 40, blur: 0.2 }));
  const x = curve([0, -3], [2, 0.5], [4, 3]);
  return {
    update(t) { ball.position.y = 1.2 + 0.1 * Math.sin(t * 2); },
    camera: (t) => ({ position: [evaluate(x, t, 0), 1.6, 7], target: [0, 1, 0], fov: 32, aperture: 0.05 }),
    look: (t) => ({ exposure: t < 0.2 ? 2 : 0 }),
  };
});
```

**The one rule:** `update(t)` places everything for time `t` from scratch. Frames are drawn in any order and many times each, so never add to a value (`x += 1`), never keep state between calls, never use `Math.random`, `Date.now` or timers (reported as `nondeterministic`); take random numbers from `ctx.random(seed)` while building.

| In `ctx` | For |
|---|---|
| `root`, `scene` | `root` holds your objects (placed by `<World position rotation scale>`); `scene` has the background and fog |
| `gltf(path)`, `texture(path, { srgb, repeat })`, `json(path)`, `screen(layerId)` | project files; editing one renders the scene again |
| `environment(scene or 'x.hdr', { intensity, blur })` | light and reflections from a small scene of bright panels, or a panorama |
| `soften(light, radius)` | shadows that blur with distance |
| `random(seed)`, `width`, `height`, `theme`, `renderer` | |
| `uniforms` | `uTime`, `uTurn`, `uTurn2` (differ in every sample), `uDepth` after `needsDepth()`, `uResolution`: share them with your ShaderMaterials |

| From `kinelume/world` | What it is |
|---|---|
| `particles(ctx, { count, motion, shape, soft, light })` | thousands of GPU particles; `motion` is GLSL that gives position, size and colour at time `t`. Shapes `glow spark disc smoke` |
| `beam(ctx, { length, from, to, color, intensity, dust })` | light made visible by dust, along +z, cut off by solid objects |
| `wear(material, { scale, smudge, bump, dirt, amount, brushed })` | uneven gloss, dents and dirt without texture coordinates |
| `mirror(ctx, { size, strength, blur, wet, fadeAt, scale })`, `reflection(ctx, mesh, { scale })` | a reflecting floor; or only the reflection, for your own water shader. `scale: 0.5` draws the reflection at half resolution: the same look for a blurred floor (blur 0.15 and up), a quarter of the work |
| `studio(panels)` | a dark room with softboxes, for `ctx.environment` |
| `noiseGLSL` | `kNoise kFbm kCurl kHash` for your shaders |
| `curve keys tween spin evaluate ease` | the value system of section 5 in api.md |

What makes it look like film, in order of effect: a dark room with a few bright panels (`studio`) instead of even light; `samples` 32 to 64 with `aperture` 0.03 to 0.06; light values far above 1 for sparks, lamps and sun (20 to 200) with `glow` around 0.1; `tonemap: 'agx'`; `wear` on every metal; one moving light; a camera that never stops dead (`curve`). Keep `flare` under 0.2. Very bright dots far out of focus on solid objects show as separate points: raise `samples`, or draw them with `particles`, which blur exactly.

Three.js comes from KineLume (do not install another copy for rendering); add `@types/three` to the project for editor types. Model with Kiln (section 11); a `.glb` made elsewhere loads with `ctx.gltf`.

## 11. Kiln: models written in code

Kiln (`kinelume/kiln`) is KineLume's modeler. A model is TypeScript in a world: outlines become plates, profiles are turned, wires follow paths, terrain rises from a height function, and named parts get finishes. It is built in the render page when the world loads, so there is no other program, no export step and no model file. Use it for anything section 4 cannot make: machines with holes and bevels, gears that mesh, buildings, terrain, trees, boats, cables. Do not reach for Blender or another tool: the First Light film (`examples/first-light/assets/machine.ts` and `island.ts`) is modelled entirely with Kiln.

```ts
import * as THREE from 'three';
import { defineWorld, studio } from 'kinelume/world';
import { finish, form, model, outline, part, ready } from 'kinelume/kiln';

export default defineWorld(async (ctx) => {
  // Flat metal facing the camera mirrors what is behind the camera: put a softbox there, and one to the side.
  await ctx.environment(studio([{ size: [8, 3], intensity: 6, position: [0, 3, 9] }, { size: [2, 6], intensity: 10, position: [-6, 2, 3] }]));
  await ready();                                              // only for add / subtract / intersect
  const g = outline.gear({ teeth: 48 });                      // module 0.1: pitch radius 2.4
  const wheel = g.hole(outline.circle(0.07), outline.spokes({ inner: 0.3, outer: g.root - 0.16, count: 6, width: 0.14 }))
    .extrude(0.16, { bevel: 0.008 });
  const pinion = outline.gear({ teeth: 12 }).extrude(0.2, { bevel: 0.008 });
  const brass = finish.metal('#c9983f', { rough: 0.24, name: 'brass' });
  const steel = finish.metal('#b9bec6', { rough: 0.22, name: 'steel' });
  const clock = model({ wheel: part(wheel, brass), pinion: part(pinion, steel) }).toObject();
  ctx.root.add(clock);
  const [big, small] = ['wheel', 'pinion'].map((n) => clock.getObjectByName(n)!);
  small.position.x = (48 + 12) * 0.05;                        // where the two pitch circles touch
  return {
    // 48 / 12 = 4 times as fast, the other way, half a tooth (180° / 12) round so its teeth meet the wheel's gaps.
    update(t) { big.rotation.z = t * 0.5; small.rotation.z = Math.PI / 12 - t * 2; },
    camera: () => ({ position: [1, 0.5, 7], target: [1, 0, 0], fov: 35 }),
  };
});
```

A part spins about its own origin: build anything that turns centred, and place its object, not its form.

| Outlines: 2D, in the xy plane | |
|---|---|
| `outline.circle(r, { segments, at })`, `ellipse(rx, ry)`, `rect(w, h, { round, at })`, `polygon(points)`, `regular(sides, r)`, `ring(outer, inner)`, `star(points, outer, inner)` | shapes; any winding |
| `outline.gear({ teeth, module })` | involute teeth that mesh with any gear of the same `module` at (teeth₁ + teeth₂) × module / 2; gives `.pitch`, `.root`, `.tip` radii |
| `outline.spokes({ inner, outer, count, width, curve, round })` | the windows between a wheel's spokes, to cut with `hole` |
| `.hole(...outlines)`, `.add(...outlines)`, `.round(r, steps)`, `.move(x, y)`, `.rotate(deg)`, `.scale(x, y)`, `.mirror('x')`, `.radial(n)`, `.loops` | `round` cuts true circular fillets |
| `.extrude(depth, { bevel, bevelSegments, center })` | a plate along z, centred; `bevel` rounds every edge without changing the outline or the thickness |

| Forms: 3D | |
|---|---|
| `form.box(w, h, d, { bevel, segments })`, `cylinder(r, h, { top, segments })` (axis y), `sphere(r)`, `capsule(r, length)`, `torus(radius, tube)` (xy plane), `blob(r, { detail })` | solids |
| `form.lathe(profile, { segments, closed, smooth, axis })` | `[radius, height]` points turned about y (or `axis: 'z'`); ends on the axis make a solid, `closed` a ring, otherwise a surface facing away from the axis; `smooth: 8` curves through the points |
| `form.tube(points, radius, { sides, closed })` | a wire through 3D points; `radius` may be one per point; it does not twist |
| `form.grid(width, depth, { cells, height: (x, z) => y, keep })` | terrain; `keep(x, z, y)` drops cells (under water) |
| `form.patch((u, v) => [x, y, z], { cells })`, `form.loft(rows, { caps, closed })`, `form.polygon(points)` | sails, hulls, shells, flat pieces |
| `.move`, `.rotate(x, y, z)` (degrees: about x, then y, then z), `.scale`, `.mirror('x')`, `.flip()` | placing |
| `.warp((p, i) => ...)`, `.displace({ amount, scale, octaves, seed, along })`, `.thicken(t, { centre })` | bending, roughening (rocks, bushes), giving a surface a thickness |
| `.merge(...forms)`, `.radial(count, axis)`, `.array(count, step)`, `.at(points)` | copies, without a boolean |
| `.add(...forms)`, `.subtract(...forms)`, `.intersect(form)` | booleans on closed forms, after `await ready()` (an open surface is refused: `thicken` it first) |
| `.triangles`, `.bounds`, `.volume`, `.toArrays()`, `Form.join(forms)` | measuring |

| Finishes, parts, models | |
|---|---|
| `finish.metal(color, { rough, name })`, `plastic`, `matte`, `enamel(color, { coat })`, `glass({ tint, ior, rough, amount })`, `glow(color, strength, { base })` | a `Finish`; `name` lets a world swap in its own material (`toObject((f) => mine[f.name!] ?? standardMaterial(f))`) |
| `part(forms, finish, { smooth })` | one finish; `smooth` is the crease angle: edges sharper than it stay crisp (0 faceted, 30 default, 180 smooth everywhere) |
| `model({ name: part, other: model })`, `.move`, `.rotate`, `.scale`, `.with(name, child)`, `.triangles` | named parts; nest models for things that move together |
| `.toObject(materials?)` | a `THREE.Group` of named meshes (`getObjectByName`) with `standardMaterial(finish)` materials |
| `toGLB(model)` | the model as a `.glb` (names, materials, normals) for other tools |
| `noise(x, y, z)`, `fbm(x, y, z, octaves)`, `random(seed)` (`.range`, `.int`, `.pick`), `normals(geometry, crease)`, `KilnError`, `Outline`, `Form`, `Part`, `Model` | the same on every machine and run |

Costs and habits: a model is rebuilt each time its world loads, so keep it to about a second (the projector, 209 000 triangles, builds in 0.3 s; the island with its placements in 0.7 s). Take randomness from `random(seed)` and `noise`, never `Math.random`. Kiln also runs in Node (`node --import tsx make.ts`) to write a `.glb` with `toGLB`.

