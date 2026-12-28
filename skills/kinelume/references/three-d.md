# 3D: modelling, camera, light, screens

Contents: 1 How it works · 2 Units and placing things · 3 Camera · 4 Shapes · 5 Materials and light · 6 Instances, text, glTF · 7 Screens · 8 Composing with copy · 9 Cost and pitfalls · 10 Worlds: your own three.js · 11 Kiln: models written in code · 12 Hard things, and where they are done · 13 Drawn and painted: a storybook look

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
- `Text3D`: `text`, `size`, `depth`, `spacing`, `bevel` (rounds the edges, so metal catches the light), `font` (a `.ttf`, `.otf` or `.woff` file of the project; without it, bundled Space Grotesk Bold), `material`, plus placement. Letters the font does not have are an error, not empty boxes.
- `Model`: a Kiln model from a file, with parts you can move by name (section 11).
- `Gltf`: a model from another program: `src` a `.glb` or `.gltf` (Draco, meshopt and KTX2 packing included), `.fbx`, `.obj` (with its `.mtl`), `.stl`, `.ply` or `.usdz`. `fit={2}` makes its longest side 2 units, whatever units it came in, and stands it on its position (`anchor="center"` centres it). `animation` is the name of the clip to play (default the first), seeked to scene time. `parts` and `materials` move its named nodes and replace its named materials, as in `Model` (which takes these files too). `.stl` and `.ply` have z up and are turned; those without colours are grey. Bring the files in with `kinelume add`, which takes the textures along. In a world: `await ctx.model('models/x.fbx')` returns `{ scene, animations }`.
- Light from a photograph: `<Scene3D environment="environments/dusk.hdr">`, or `{ src, intensity, rotate, show }`; `show` puts it behind the scene too, a number blurs it. With `lighting="none"` it is the only light.

## 7. Screens: HTML on a 3D device

```tsx
<Layer id="screen" texture size={[640, 480]} className="screen">...plain HTML...</Layer>
<Scene3D ...>
  <Group> <Mesh geo={shape.box(3.3, 2.5, 0.22, { radius: 0.16 })} material={material.matte('#101113')} />
          <Mesh geo={shape.plane(3.08, 2.28, 0.1)} material={material.screen('screen')} position={[0, 0, 0.113]} /> </Group>
</Scene3D>
```

- Match the layer's aspect ratio to the plane (640 x 480 is 4:3, 3.08 x 2.28 is 1.35:1 close enough; make them equal to avoid stretching).
- The page keeps its own colours on the device (the tone curve is worked backwards for it); only a scene with its own `exposure`, `agx` or `aces` changes them.
- A texture layer is not drawn on screen. Put only plain HTML and CSS in it: a `Motion`, `Live` or other moving element inside it would not appear on the device. The texture is photographed once per scene.
- Put the plane slightly in front of the body (0.113 in front of a 0.22-thick box).

## 8. Composing with copy

Keep the 3D on one side and the copy on the other. Push the 3D sideways by moving the camera `target` the other way: a target at `x = -1.35` puts world `x = 0` about 227 px right of the centre at 168 px per unit; screen x = 960 + (x - targetX) x pixels-per-unit. Check the ring or the widest object stays inside the frame (leave 100 px), and check no object sits behind text.

## 9. Cost and pitfalls

- 3D is cheap per frame on a GPU (hundreds of fps for simple scenes) but `samples` multiplies the work. `--motion-blur N` shares those samples (the larger of the two counts), so it costs nothing extra once `samples` is above N.
- `heavy-model` warns above 300 000 triangles. Large `count` Instances are fine; large booleans on dense shapes are the slow part, and are cached.
- A `Scene3D` that contains something other than the seven object components reports `scene3d`; `Group` and the others only work inside a `Scene3D` (elsewhere they render nothing).
- Flat extrusions seen edge-on look like slabs (animate rotation within about 30 degrees of face-on).
- Objects intersecting the ground or each other look wrong in shadows: do the placement arithmetic in section 2.
- Always look at a still (`kinelume still video.tsx --at <seconds>`) at the moment the camera is at its most extreme.

## 10. Worlds: your own three.js

For film-style 3D (sparks, smoke, light shafts, water, planets, machines, title reveals) write the scene in three.js and let KineLume be the camera: it adds depth of field, motion blur, soft shadows, glow, tone mapping, caching and encoding. A small one to start from is `templates/kiln/`; whole films are in KineLume's own folder (`examples/`, `films/`; section 12 says what to find where).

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
| `gltf(path)`, `texture(path, { srgb, repeat })`, `json(path)` | project files; editing one renders the scene again |
| `screen(layerId)` | the picture of a `<Layer texture>` of the same scene, the right way up for ordinary texture coordinates (`page` below is the easy way to show one) |
| `environment(scene or 'x.hdr', { intensity, blur })` | light and reflections from a small scene of bright panels, or a panorama |
| `soften(light, radius)` | shadows that blur with distance |
| `random(seed)`, `width`, `height`, `theme`, `tonemap`, `renderer`, `cleanup(done)` | `width < height` tells a tall cut: move the camera for it |
| `uniforms` | `uTime`, `uTurn`, `uTurn2` (differ in every sample), `uDepth` after `needsDepth()`, `uResolution`: share them with your ShaderMaterials |

| From `kinelume/world` | What it is |
|---|---|
| `particles(ctx, { count, motion, shape, soft, light })` | thousands of GPU particles; `motion` is GLSL that gives position, size and colour at time `t`. Shapes `glow spark disc smoke` |
| `beam(ctx, { length, from, to, color, intensity, dust })` | light made visible by dust, along +z, cut off by solid objects |
| `wear(material, { scale, smudge, bump, dirt, amount, brushed })` | uneven gloss, dents and dirt without texture coordinates |
| `mirror(ctx, { size, strength, blur, wet, fadeAt, scale })`, `reflection(ctx, mesh, { scale })` | a reflecting floor; or only the reflection, for your own water shader. `scale: 0.5` draws the reflection at half resolution: the same look for a blurred floor (blur 0.15 and up), a quarter of the work |
| `studio(panels)` | a dark room with softboxes, for `ctx.environment` |
| `page(ctx, layerId, width, height, { order })` | an HTML layer as a flat piece in 3D, facing +z, in its own colours. With `order` 1, 2, ... the page is see-through where it is empty, and higher orders are drawn over lower ones. `pageMaterial(ctx, layerId, { transparent })` is its material, for a mesh of your own |
| `shown(ctx, color)`, `shownGLSL` (`kShown(vec3)`) | a colour as the light that comes out as that colour: backgrounds, fog and unlit brand colours (below) |
| `fire(ctx, { size, at, bright, colors, wild, rise, scale })`, `smoke(ctx, { size, at, shape, color, light, glow, ambient, density, scale, drift })` | flames, and smoke, steam, dust or mist, with an inside: a camera can stand in them, solid things stand in them, light shines through them. They come as a box; `shape` is `column`, `ground` (mist that lies low) or `cloud`. `.setAlive(0 to 1)` lights them and lets them die. Put a lamp beside a fire: it lights only the eye. For flames that read as flames keep the camera outside the box and `bright` low (0.1 to 0.4) |
| `tumble(bodies, { floor, blow, bounce, grip, seconds })` | things that fall, tumble and break apart, worked out once and read at any moment: `.at(t, i, mesh)`. `.hits` lists what struck the ground, when and how hard, for the sound. Bodies are `{ at, geometry, volume, velocity, spin }`: give it the shards of `form.shatter` |
| `cloth({ width, height, start, pin, wind, balls, seconds })` | flags, curtains, capes: `.geometry` for your mesh, `.update(t)` before it is drawn. `pin(u, v)` holds points, or moves them when it returns a function of time |
| `sourceTime(t, from, speed)` | a ramp such as `[[0, 1], [0.4, 0.13], [3.3, 0.13], [3.9, 1]]` (see editing.md section 5) turned into physics seconds: slow motion for `tumble`, a walk, anything |
| `surfaced(material, surfaceSpec('oak', options))` | the materials of `finish.surface` (section 11) on a three.js material of your own; `SURFACES` are their names. `surfaceNoiseGLSL` with a uniform `uNoise: noiseUniform()` gives `sNoise sFbm sCells` for your shaders: one texture read each, many times cheaper than `noiseGLSL` |
| `noiseGLSL` | `kNoise kFbm kCurl kHash` for your shaders |
| `curve keys tween spin` | the value system of section 5 in api.md. `evaluate(value, t, 0)` reads one at time `t` (the last argument is for a missing value) |
| `ease(name, share)` | an easing by itself: `ease('outCubic', t / 1.6)`; below 0 and above 1 it stays at the ends |

What makes it look like film, in order of effect: a dark room with a few bright panels (`studio`) instead of even light; `samples` 32 to 64 with `aperture` 0.03 to 0.06; light values far above 1 for sparks, lamps and sun (20 to 200) with `glow` around 0.1; `tonemap: 'agx'`; `wear` on every metal; one moving light; a camera that never stops dead (`curve`). Keep `flare` under 0.2. Very bright dots far out of focus on solid objects show as separate points: raise `samples`, or draw them with `particles`, which blur exactly.

**Colours that must match.** The `neutral` tone curve holds back near-white and greys very strong light, so `scene.background = new THREE.Color('#f3f1ec')` comes out darker than the same colour in CSS. Use `shown(ctx, '#f3f1ec')` for the background and the fog, and `page` (or `material.screen`) for HTML: both come out as designed. A lit surface in an accent colour turns pink or pale when it is lit too strongly: use less light on it, not a stronger colour. With `agx` and `aces` colours shift by design.

**One place, several scenes.** For a camera that travels through a film, use the same world in every scene and give each scene its start: `<World src="worlds/bench.ts" props={{ from: 10 }} />`. The world works with `T = from + t` everywhere, so nothing jumps at a cut, each scene is cached by itself, and `from` can leave out what that scene never shows.

**Traps.** The camera sees from 0.1 to 200 units: keep a sky dome's radius under about 130, or its far side is cut off behind the subject; for landscapes let `camera(t)` return `near: 1, far: 2000`. Things that belong together but move apart (a light and its target, a camera inside a crowded set) need a look at every second of the move: `kinelume sheet video.tsx --from 24 --to 28 --count 20`.

Three.js comes from KineLume (do not install another copy for rendering); add `@types/three` to the project for editor types. Model with Kiln (section 11); a `.glb` made elsewhere loads with `ctx.gltf`.

## 11. Kiln: models written in code

Kiln (`kinelume/kiln`) is KineLume's modeler. A model is a TypeScript file: outlines become plates, profiles are turned, wires follow paths, soft shapes melt together, terrain rises from a height function, and named parts get finishes. It is built in the render page, so there is no other program, no export step and no model file. Use it for anything section 4 cannot make: machines with holes and bevels, gears that mesh, cases and cups, logos in relief, buildings, terrain, trees, creatures, cables. Do not reach for Blender or another tool: the lighthouse of `films/lighthouse/models/lighthouse.ts` (38 parts, 200 000 triangles: terrain, tower, cottage, gulls) and the kiln, lens and teapot of `examples/showcase/models` are Kiln files of 60 to 250 lines. `templates/kiln/` has a small one to start from.

```ts
// models/clock.ts
import { defineModel, finish, form, model, outline, part, repeat } from 'kinelume/kiln';

export default defineModel(({ teeth = 48 }: { teeth?: number }) => {
  const brass = finish.metal('#c9983f', { rough: 0.24, name: 'brass' });
  const steel = finish.metal('#b9bec6', { rough: 0.22, name: 'steel' });
  const g = outline.gear({ teeth });                          // module 0.1: pitch radius 2.4 for 48 teeth
  const wheel = g.hole(outline.circle(0.07), outline.spokes({ inner: 0.3, outer: g.root - 0.16, count: 6, width: 0.14 })).extrude(0.16, { bevel: 0.008 });
  const pinion = outline.gear({ teeth: 12 }).extrude(0.2, { bevel: 0.008 });
  return model({
    wheel: part(wheel, brass),
    pinion: model({ gear: part(pinion, steel) }).move((teeth + 12) * 0.05, 0, 0),   // where the two pitch circles touch
    bolts: repeat(part(form.cylinder(0.05, 0.06, { bevel: 0.01 }).rotate(90), steel), [[-3, -3, 0], [3, -3, 0], [-3, 3, 0], [3, 3, 0]]),
  });
});
```

```tsx
<Scene3D camera={camera.orbit({ radius: 12, height: 1 })} lighting="soft">
  {/* 48 / 12 = 4 times as fast, the other way, half a tooth (180 / 12) round so its teeth meet the wheel's gaps. */}
  <Model src="models/clock.ts" parts={{ wheel: { rotation: [0, 0, spin(30)] }, pinion: { rotation: [0, 0, spin(-120, 15)] } }} />
</Scene3D>
```

**Look at it before you film it:** `kinelume model models/clock.ts` writes a picture from six sides, lists every part with its size, volume and triangles, and names what is wrong with it (gaps, faces turned inside out, edges where more than two faces meet). `check` reports the same as `model-defect`. `-o clock.glb` writes a file for other tools, `.stl` or `.3mf` for a printer, `.obj` or `.ply` for the rest. With `--trust` a model file that you wrote yourself is built in Node, without a browser, in about a third of a second.

- `parts` moves a part on top of where the model puts it, about its own origin: build anything that turns centred on its axle, or give a `pivot`. A part inside another is `'door/handle'`.
- Bones are parts too: `parts={{ 'arm.L': { rotation: [0, 0, tween(0, 40)] }, 'hand.L': { reach: [0.4, keys([0, 0.2], [1, 0.9]), 0.3], pole: [1, 0, -1] } }}` turns one and lets a hand arrive somewhere (the two bones before it bend, their joint towards `pole`). `morphs: { smile: keys([0, 0], [0.4, 1]) }` blends to the other shapes of a part. Models from other programs (`Gltf`) take the same.
- A hinge in a world: `.move().move()` on one model only adds up, so wrap it: `model({ leaf: door.move(-hinge, 0, 0) }).move(hinge, 0, front)` turns about the hinge.
- `materials={{ brass: material.matte('#222') }}` replaces a finish by name. A part made with `{ uv: 'plane' }` can take `material.screen('app')`: a phone with a live screen.
- Work on a model from elsewhere: `form.from(await ctx.model('models/chair.glb'), { fit: 1 })` is its shape as a form, to cut, `.shatter`, `.bevel`, melt (`sdf.of`) or give a `finish.surface`; `only: 'seat'` takes one part. Cuts need a closed surface: `kinelume model` says where one is open.
- The file gets `(props, ctx)`: `ctx.texture(path)`, `ctx.json(path)`, `ctx.model(path)`, `ctx.theme`. Editing a file it loads renders the scene again.
- In a world, call the model file's function and add the result's `toObject()` to `ctx.root`: `const pot = (await teapot({}, ctx)) as Model; ctx.root.add(pot.toObject())`. `getObjectByName('wheel')` finds a part.
- `toObject((finish, part) => material)` gives every part a material of your choice; start from `standardMaterial(finish)`, which is a new one each time and yours to change (a glow over time, a shader patch).

| Outlines: 2D, in the xy plane | |
|---|---|
| `outline.circle(r, { segments, at })`, `ellipse(rx, ry)`, `rect(w, h, { round, at })`, `polygon(points)`, `regular(sides, r)`, `ring(outer, inner)`, `slot([x, y], [x, y], width)`, `star(points, outer, inner)` | shapes; any winding |
| `outline.path(d, { rule, detail })` | an SVG path, for logos and icons; the right way up |
| `(await typeface('fonts/x.ttf')).outline(text, { size, spacing, line, align })` | lettering, centred on x = 0 with its baseline on y = 0; without a path, bundled Space Grotesk Bold |
| `outline.gear({ teeth, module })` | involute teeth that mesh with any gear of the same `module` at (teeth₁ + teeth₂) × module / 2; gives `.pitch`, `.root`, `.tip` radii |
| `outline.spokes({ inner, outer, count, width, curve, round })` | the windows between a wheel's spokes, to cut with `hole` |
| `.hole(...outlines)`, `.add(...outlines)`, `.intersect(o)`, `.offset(d)`, `.frame(width)` | true cuts and unions: holes may cross edges and each other |
| `.round(r, steps)`, `.move(x, y)`, `.rotate(deg)`, `.scale(x, y)`, `.mirror('x')`, `.radial(n)`, `.center()`, `.fit(width, height)`, `.bounds`, `.area`, `.loops` | `round` cuts true circular fillets |
| `.extrude(depth, { bevel, bevelSegments, center, twist, taper, steps })` | a plate along z, centred; `bevel` rounds every edge without changing the outline or the thickness (one wider than a detail, such as a fine tooth, takes the detail away at the edge); `twist` in degrees, `taper` the size of the far end |

| Forms: 3D | |
|---|---|
| `form.box(w, h, d, { bevel, segments })`, `cylinder(r, h, { top, segments, bevel })` (axis y), `sphere(r)`, `capsule(r, length)`, `torus(radius, tube)` (xy plane), `blob(r, { detail })` | solids |
| `form.lathe(profile, { segments, closed, smooth, axis })` | `[radius, height]` points turned about y (or `axis: 'z'`); ends on the axis make a solid, `closed` a ring, otherwise a surface facing away from the axis; `smooth: 8` curves through the points |
| `form.sweep(outline, path, { closed, up, twist, size })` | an outline carried along a 3D path: rails, mouldings, handles, roads; `size(share)` changes it on the way |
| `form.tube(points, radius, { sides, closed })` | a wire through 3D points; `radius` may be one per point; it does not twist. Along a curve, `form.tube(path.through(points), [0.2, 0.1])`, it is smooth and the radii are spread over its length: spouts, handles, branches, horns |
| `form.thread(radius, height, { pitch, depth, lead, left })` | a screw thread as a solid rod about y, to `add` to a head; for the nut `subtract` one 2 to 3 % wider, longer than the hole, with `lead: false` |
| `form.hull(...forms and points)` | the tightest convex solid around them |
| `form.grid(width, depth, { cells, height: (x, z) => y, keep })` | terrain; `cells` is one number (64) or `[across, along]`; `keep(x, z, y)` drops cells (under water) |
| `form.patch((u, v) => [x, y, z], { cells })`, `form.loft(rows, { caps, closed })`, `form.polygon(points)` | sails, hulls, shells; flat pieces from `[x, y]` or `[x, y, z]` points (`form.polygon(outline.rect(3, 2, { round: 0.2 }).loops[0].outer)` is a screen) |
| `.move`, `.rotate(x, y, z)` (degrees: about x, then y, then z), `.scale`, `.mirror('x')`, `.center({ ground })`, `.flip()` | placing |
| `.bend(degrees, { along, towards })`, `.twist(degrees, axis)`, `.taper(size, axis)`, `.refine(length)`, `.warp((p, i) => ...)` (change `p`, or return `[x, y, z]`), `.displace({ amount, scale, octaves, seed, along })` | bending and roughening; `refine` first gives a coarse form the points to bend |
| `.add(...forms)`, `.subtract(...forms)`, `.intersect(form)`, `.cut(axis, at, { keep })` | booleans on closed forms (an open surface is refused: `thicken` it first) |
| `.shell(t, { open: '+y' })`, `.thicken(t, { centre })` | walls: a hollow case, open on a flat side; a surface made solid |
| `.round(r)`, `.fillet(r)` | rounds the outer edges, or fills the inner corners, of any solid (up to a few thousand triangles; a `bevel` is cheaper) |
| `.smooth({ angle, detail })`, `.simplify(tolerance)` | a coarse form made curved; fewer triangles |
| `.bevel(width, { angle, segments, only })` | rounds every edge of a body with flat sides, whatever booleans left it; `only: 'top'`, `'bottom'` or `'upright'`, or your own `(from, to) => boolean` over the ends of an edge, rounds some. Real things have no perfectly sharp edges: do this last, to nearly everything |
| `.sculpt(strokes)` | works the surface with a round brush: `{ at, radius, amount, kind, by, mirror }`; `kind` is `pull push smooth flatten pinch move`. `refine` first |
| `.shatter({ pieces, seed, focus, grain })` | pieces that fit together, each `{ form, at, volume }`, crowded round `focus`; for `tumble` |
| `.merge(...forms)`, `.radial(count, axis)`, `.array(count, step)`, `.at(points)`, `.pieces()` | copies, without a boolean; the separate pieces |
| `.slice(z)`, `.silhouette()` | an outline back from a form |
| `.triangles`, `.bounds`, `.volume`, `.toArrays()`, `Form.join(forms)` | measuring |

| Soft shapes: `sdf` | Solids that melt into each other: creatures, handles, clouds, clay |
|---|---|
| `sdf.sphere(r)`, `ellipsoid(rx, ry, rz)`, `box(w, h, d, { round })`, `cylinder(r, h, { round })`, `torus(radius, tube)`, `limb(points, radii)`, `field(fn, min, max)` | a `Field`; `limb` is an arm, a leg or a branch through points with a radius at each |
| `sdf.blend(radius, ...fields)`, `.union(f, blend)`, `.subtract(f, blend)`, `.intersect(f, blend)`, `.mirror(axis, blend)` | joined over a radius |
| `.move`, `.rotate`, `.scale`, `.grow(r)`, `.shell(t)`, `.ripple(most, fn)` | |
| `sdf.of(form)` (or `fieldOf(form)`) | the field of any closed form, to melt a turned or lettered shape into others |
| `.mesh({ detail })` | the surface as a form; `detail` is triangle edges along its longest side (96; 200 shows fingers) |

| Cages: `cage` | A few large faces, pulled into shape and smoothed: cars, furniture, faces, soft goods |
|---|---|
| `cage.box(w, h, d, { cells })`, `cage.cylinder(r, h, { sides, rings, top })`, `cage.sheet(w, d, { cells })`, `cage.from(points, faces)`, `cage.of(form)` | a `Cage`: points and faces to pull on |
| `.extrude(pick, distance, { scale, turn, towards, each, tag })`, `.inset(pick, amount)`, `.remove(pick)`, `.bridge(from, to)`, `.slice(axis, at)` | `pick` chooses faces: `'+y'` (those that look that way), `'new'` (those the last step made), a name given with `tag`, `'all'`, or a function of the face |
| `.move(pick, [x, y, z])` or `.move((p) => [...])`, `.scale(pick, size)`, `.rotate(pick, x, y, z)`, `.mirror(axis)`, `.merge(other)`, `.tag(pick, name)`, `.crease(pick, sharpness)`, `.creaseAbove(angle)` | shaping; creases stay sharp when it is smoothed |
| `.smooth(levels)` or `.form()` | the end of a cage: either gives a `Form` for everything above, `smooth` rounded by Catmull-Clark subdivision, `form` with its sides flat |

| Lines and places | |
|---|---|
| `path.line(points)`, `path.through(points)`, `path.bezier(a, handle, handle, b)`, `path.helix({ radius, height, turns })`, `path.circle(radius, { degrees })`, `path.hang(a, b, slack)` | a `Curve` through space, for `form.tube(curve, ...)`, for `form.sweep` (`.points`), and for placing: `.point(share)`, `.direction(share)`, `.places({ every })`, `.resample`, `.wobble(amount)` |
| `scatter(form, { count, scale, align, apart, keep, sink })`, `ring(count, radius)`, `rows([x, y, z], gap, { jitter })` | places for `repeat`: rocks on a hill, columns round a temple, crates in a store. `keep(at, normal)` says where they may be |

| Bodies that move: `rig` | |
|---|---|
| `rig({ hips: { at }, 'arm.L': { at, from: 'hips' }, 'hand.L': { at, from: 'arm.L', to } })` | a `Rig`; names ending in `.L` get a twin `.R`. Put it in the model beside its body |
| `skin(part, bones, { only, firm, soft, weigh })` | the part follows the bones, stretching smoothly over the joints. `weigh(p)` gives your own shares when limbs lie close to the body |
| `hold(part or model, bones, 'hand.L')` | fixed to one bone, where it was modelled |
| `reach(root, ['arm.L', 'fore.L', 'hand.L'], target, { pole, end })` | bends a limb so that its end arrives: feet on steps, hands on things. `stride(distance, { step, lift, width, stand })` says where both feet and the hips are when somebody has walked so far, without sliding |
| `part(form, finish, { morphs: { smile: (p) => ... } })` | other shapes of the same part, blended with `mesh.morphTargetInfluences` |

| Finishes, parts, models | |
|---|---|
| `finish.surface(name, { color, second, under, scale, rough, metal, bump, amount, fine, edges, cover, seed })` | a real material, worked out in space: no pictures, no seams, nothing to unwrap. `SURFACES` has the names: oak walnut pine driftwood, marble granite rock slate concrete plaster asphalt soil sand snow ice, bark, steel brass copper rust and cast iron, paint and car paint, leather canvas denim wool skin, carbon scales porcelain celadon terracotta. `scale` is the size of one ring, stone or stitch; `edges: [0.6, 0.02]` wears edges about 0.02 wide (`bevel` them first); `cover: { color, amount }` lays snow, ash or moss on whatever faces up. All finishes also take `coat`, `sheen`, `iridescence`, and `thick` for coloured glass |
| `finish.metal(color, { rough, name })`, `plastic`, `matte`, `enamel(color, { coat })`, `glass({ tint, ior, rough, amount })`, `glow(color, strength, { base })` | a `Finish`. All take `name`, `double` (seen from behind too: cloth, leaves), `opacity`, `wear` (see `wear` in section 10) and `maps: { color, normal, rough, metal, glow }` from `ctx.texture` |
| `part(forms, finish, { smooth, uv })` | one finish; `smooth` is the crease angle: edges sharper than it stay crisp (0 faceted, 30 default, 180 smooth everywhere). `uv` lays pictures on: `'box'`, `'plane'`, `'cylinder'`, `'sphere'`, or `{ map, axis, size }` |
| `model({ name: part, other: model })`, `.move`, `.rotate`, `.scale`, `.with(name, child)`, `.triangles` | named parts; nest models for things that move together |
| `repeat(part or model, places)` | one thing in many places, stored and drawn once: bolts, trees, windows. A place is `[x, y, z]` or `{ at, turn, scale }`; a negative scale mirrors |
| `defineModel((props, ctx) => ...)`, `asModel(thing)` | a model file; anything modelled, as a `Model` |
| `.toObject(materials?)` | a `THREE.Group` of named meshes with `standardMaterial(finish)` materials |
| `toFile(model, kind, { unit, up })`, `toSTL`, `toOBJ`, `toPLY`, `to3MF` | the bytes of a file of that kind (`FILE_KINDS`): every part and copy in its place. STL and 3MF stand z up, as printers want it; `unit` (3MF) says what 1 is, normally a millimetre |
| `inspect(model)`, `toGLB(model)` | what `kinelume model` prints; a `.glb` (names, materials, texture coordinates, shared copies, skeletons with skins, morphs; pictures and the patterns of `finish.surface` are left out) |
| `noise(x, y, z)`, `fbm(x, y, z, octaves)`, `random(seed)` (`.range`, `.int`, `.pick`), `normals(geometry, crease)`, `KilnError`, `Outline`, `Form`, `Field`, `Part`, `Model`, `Repeat` | the same on every machine and run |

Costs and habits: a model is rebuilt each time its scene is loaded, so keep it to about a second (the lighthouse, 200 000 triangles, takes about half a second). Take randomness from `random(seed)` and `noise`, never `Math.random`. In Node, `await ready()` once before booleans, lettering or `sdf` (`node --import tsx make.ts`); worlds and models have it done.

## 12. Hard things, and where they are done

Paths are in KineLume's own folder. Read the file before writing your own.

| You need | Look at | What makes it work |
|---|---|---|
| An animal that runs | `examples/astra/models/wolf.ts`, `worlds/wolf.ts` | One closed `sdf` body, never separate parts. Bones as segments of the resting body; each point belongs to the bones it is near (never to the leg of the other side). A pose is a function of the stride's phase: first where each paw is (still on the ground while it pushes), then two-bone reach for the leg above. Speed over the ground = stride length x strides per second, or the paws slide |
| Fur, grass, moss | `wolf()` in `examples/astra/worlds/wolf.ts` | 15 to 20 copies of the skin, each a little further out, cut into strands by `kHash` of the resting position; darker near the skin; light from behind |
| Water from inside and above | `examples/descent/worlds/water.ts`, `films/lighthouse/worlds/lighthouse.ts` | One colour for up, side and down; fog; shafts on planes one behind the other; `web()` for dancing light. From below, the surface is a mirror outside a cone of 97 degrees |
| A drop, a lens | `leaf` in `examples/descent/worlds/deep.ts` | A shader that looks up the background upside down, plus a bright rim and two highlights; real transmission of a dark room is invisible |
| Things that swim or fly together | `kelp` in the same file | One path, each with its own lag and offset; the tail beats in the vertex shader |
| Glowing, see-through bodies | `jelly` in the same file | Additive shaders: strong at the edges, weak in the middle; the beat runs along the body with a delay |
| Particles that write a word | `title` in the same file | Points chosen inside `typeface().outline(...)`, handed over as a texture read with `gl_InstanceID` |
| Many screens that play | `films/hundred/worlds/wall.ts` | Frames laid out in one picture, a cell chosen in the shader (`flat` varyings for its number); `kShown` for true colours |
| Something that bounces in time with sound | `films/marbles/tune.ts` | The arc between two hits is worked out from their times, and the sound is made from the same list |
| A cut into a picture | `examples/first-light/worlds/projector.ts`, `make.mjs` | The picture in the scene is the next scene's first frame, and the camera stops where it fills the view |
| A character who acts: walking on given footfalls, reaching for things, sitting down | `films/last-letter/look/actor.ts`, `story.ts` | Hands and feet are placed first, the joints between find their own bend. A list of footfalls (when, which foot, where) moves the feet and is played as steps and creaks, so both always agree |
| Grass, flowers and trees by the thousand | `films/last-letter/look/nature.ts` | One draw call per kind, bent by the wind in the vertex shader; lit as if each stood upright, so a meadow is one surface and not a million edges |
| Seasons, a day that passes | `films/last-letter/look/paint.ts` (`HOURS`, `seasonAt`), `worlds/seasons.ts` | One function says how much of each season there is at a place; every material asks it. A front that moves through the picture changes everything at once |
| A character that is its own lamp; clay, cracks, glaze and gold in one material | `films/twice-fired/models/bearer.ts`, `look/clay.ts`, `look/actor.ts` | One `sdf` body with a hollow chest and head, `rig` and `skin` with weights by which limb a point is nearest. A shadow-casting light stands inside him, so the arch of his chest and his eyes are drawn on the world. The cracks are cells of noise in body space: the same ones leak light in the fall and are filled with gold at the end |
| A pillar that bursts in slow motion | `films/twice-fired/worlds/hall.ts` | `form.shatter`, `tumble` with a `blow`, and `sourceTime` for the slowed second. The next scene reads the last moment of the same fall, so the rubble he lies in is the rubble that fell |
| Mountains, mist, a burning beacon | `films/twice-fired/look/land.ts`, `worlds/peak.ts` | Ridged noise bent by slower noise; a fine net near the camera and a coarse one that widens with distance; `cover` for snow; `fire`, `smoke` with `shape: 'ground'` |
| Snow on trees and rocks | `examples/astra/worlds/winter.ts` | Laid in the shader by which way a surface faces, after the normal is known |

## 13. Drawn and painted: a storybook look

```tsx
<Scene3D lighting="none" samples={48} look={{ ink: 0.88, paint: 0.52, ao: 0.6, aoRadius: 0.3, glow: 0.07 }}><World src="worlds/road.ts" /></Scene3D>
```

| Look | What it does |
|---|---|
| `ink` (0 to 1), `inkWidth` (1.6 px at 1080p), `inkColor` (`#2b211b`), `inkReach` (60) | A pen line on the near side of every step in depth and, thinner, where a surface folds. It swells and thins like a hand's, blurs with the lens, and has thinned to a third at `inkReach` units |
| `paint` (0 to 1) | An anisotropic Kuwahara filter: texture becomes strokes that follow the shapes, edges stay. 0.3 for close views with writing in them, 0.5 for landscapes |
| `wash` (1), `paper` (`#f1e8d6`) | The painting arriving: 0 is the drawing on paper, 1 all of it. `keys([0.2, 0], [3, 1])` opens a film as a sketch that is painted in |

- Ink needs a scene that fills the frame (a background or a sky dome): the line is kept in the picture's transparency.
- Grass, foliage, wires and crowds of small things get a line round every blade, which is black mush. Take them out with `mesh.userData.ink = false`: they are then drawn after the line, and cover it where they stand in front. Such things cast no shadow; give them an unseen twin that does (`leaves` in `films/last-letter/look/nature.ts`).
- The look multiplies what the scene gives it. Light in two soft tones instead of a smooth ramp, blotches in the colours, and haze that takes the colour of the hour do most of the work: `films/last-letter/look/paint.ts` is a material and a sky to copy.
- A camera's tone curve makes dark colours glow. Painted shadows are muted: `lift` in the same file.
- In a world, `look(t)` may return `ink`, `paint` and `wash`.
