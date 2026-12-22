// The bench, from the lamp to the screens, as one place and one run of time. Each scene of the film shows a stretch of it:
// `from` is the film's second at which the scene begins, so a cut never disturbs anything that is moving.
import * as THREE from 'three';
import { form, model, part, type Model } from 'kinelume/kiln';
import { defineWorld, evaluate, keys, page, particles } from 'kinelume/world';
import { colours } from '../../../brand/mark';
import { GROUND, IRIS, RAIL, barrel, blade, carrier, film, frame, lamp, rail, screen } from '../models/bench';
import { BRICK, STEEL } from '../models/finishes';
import kilnModel from '../models/kiln';
import teapotModel from '../models/teapot';
import { clamp, clip, daylight, mix, settle, shaft, smooth, workshop } from './kit';

type Triple = [number, number, number];
/** Where things stand along the rail. */
const CODE = 4.6, PLATES = [10.2, 12, 13.8] as const, KILN = 18.6, LENS = 27.4, STRIP = 40, SCREENS = 58;
/** The place from which the plates and the pot fall into one picture. */
const EYE = 32;
const W = 4.4, H = 2.475;
/** Size of a thing at `x` so that it covers as much of the picture as it would on the first plate. */
const size = (x: number) => (EYE - x) / (EYE - PLATES[0]);
/** One pixel of the clip's 1920 × 1080 page, on the first plate. */
const PX = W / 1920;

export default defineWorld<{ from: number; vertical: boolean }>(async (ctx, { from, vertical }) => {
  const { root } = ctx;
  const light = await daylight(ctx, GROUND);
  const shows = (a: number, b: number) => from >= a && from < b;
  const early = shows(0, 30);
  const hot = new THREE.MeshBasicMaterial({ color: '#000000' });
  const lit = new THREE.MeshBasicMaterial({ color: new THREE.Color('#fff1d6').multiplyScalar(1.2) });
  const make = workshop({ hot, light: lit });
  const put = (m: Model, x: number, y = 0, z = 0) => { const o = make(m); o.position.set(x, y, z); root.add(o); return o; };

  put(await rail(-3, 72, [
    { text: 'Write', at: 1.6 }, { text: 'Photograph', at: 8.2 }, { text: 'Kiln', at: 16.6 }, { text: 'Compose', at: 24.4 }, { text: 'Cache', at: 33.2 }, { text: 'Deliver', at: 53.4 },
  ]), 0);

  // ---- the lamp and its light ----
  const beam = shaft(colours.flare, 0.5), image = shaft(colours.flare, 0.34), core = shaft('#ff7a4a', 0.95), out = shaft(colours.flare, 0.4);
  for (const s of [beam, image, core, out]) root.add(s.mesh);
  beam.material.uniforms.uFade!.value.set(1, 0.7);
  image.material.uniforms.uFade!.value.set(0, 1);
  const lampLight = new THREE.PointLight(colours.flare, 0, 9, 1.6);
  lampLight.position.set(1.2, 0, 0);
  if (early) { put(lamp(), 0); root.add(lampLight); }

  // ---- the code, on its plate ----
  const flat = (layer: string, w: number, h: number, order = 0) => {
    const m = page(ctx, layer, w, h, { order });
    m.rotation.y = Math.PI / 2;
    return m;
  };
  if (early) {
    put(frame(W, H), CODE);
    const code = flat('code', W, H);
    code.position.set(CODE + 0.012, 0, 0);
    root.add(code);
  }

  // ---- the page, that comes apart into three plates ----
  // Seen from the front of a tall frame, the plates would stand in the way of the code.
  const plates = early && !(vertical && from === 4) ? PLATES.map((x, i) => {
    const s = size(x), holder = put(frame(W * s, H * s, 0.1 * s), PLATES[0]);
    const face = new THREE.Group();
    holder.add(face);
    if (i === 0) face.add(flat('sky', W, H));
    // Pieces are placed as in clip/style.css: the middle of each, in pixels of the page.
    const piece = (layer: string, cx: number, cy: number, w: number, h: number) => {
      const m = flat(layer, w * PX * s, h * PX * s, i);
      const at = (dy: number) => m.position.set(0.012 + i * 0.004, (540 - cy - dy) * PX * s, -(cx - 960) * PX * s);
      at(0);
      face.add(m);
      return at;
    };
    const move = i === 1 ? piece('sun', 1410, 500, 740, 740) : i === 2 ? piece('title', 560, 310, 900, 420) : () => {};
    return { holder, x, move };
  }) : [];
  const flash = new THREE.PointLight('#ffffff', 0, 14, 1.5);
  root.add(flash);

  // ---- the kiln and what it fires ----
  const kiln = early ? put((await kilnModel({}, ctx as never)) as Model, KILN, GROUND + 0.34, -4.9) : null;
  kiln?.scale.setScalar(1.15);
  const door = kiln?.getObjectByName('door');
  const fire = new THREE.PointLight('#ff8f3c', 0, 13, 1.3);
  fire.position.set(KILN, -0.2, -4.4);
  root.add(fire);
  const embers = particles(ctx, {
    count: 260, seed: 5, shape: 'spark', uniforms: { uOpen: { value: 0 } },
    motion: /* glsl */ `
      uniform float uOpen;
      void particle(vec4 a, vec4 b, float t, out vec3 p, out float size, out vec4 color, out float angle) {
        float life = fract(a.x + t * (0.22 + 0.2 * b.x));
        p = vec3(${KILN.toFixed(1)} + (a.y - 0.5) * 1.6, -1.1 + 1.2 * a.z + life * (0.8 + b.y), -3.5 + life * (0.8 + 1.6 * b.z));
        p += 0.5 * life * (kCurl(p * 0.7 + t * 0.2) - 0.0);
        size = 0.012 * (0.4 + b.w) * uOpen * (1.0 - life); angle = 0.0;
        color = vec4(vec3(1.0, 0.32, 0.07) * 3.0, 1.0);
      }`,
  });
  if (early) root.add(embers);

  const pot = new THREE.Group();
  const glaze = (color: string, rough: number, coat: number) => new THREE.MeshPhysicalMaterial({ color, roughness: rough, clearcoat: coat, clearcoatRoughness: 0.12 });
  const cold: Record<string, THREE.MeshPhysicalMaterial> = { porcelain: glaze('#f7f4ee', 0.24, 1), ink: glaze('#14171c', 0.3, 0.8), flare: glaze(colours.flare, 0.28, 0.9) };
  const POT = 0.64;
  /** In the picture the pot stands right of the middle. */
  const ASIDE = -330 * PX * size(KILN);
  const PEDESTAL = -H * size(KILN) / 2 + 0.02;
    if (early) {
    const inner = workshop(cold)((await teapotModel({}, ctx as never)) as Model);
    inner.scale.setScalar(POT);
    // Its spout points right for someone who looks down the rail from the lens.
    inner.rotation.y = Math.PI / 2;
    pot.add(inner);
    const pedestal = make(model({ slab: part(form.cylinder(0.62, 0.09, { bevel: 0.025, segments: 96 }).move(0, -0.045, 0), BRICK), under: part(form.cylinder(0.075, 0.9, { bevel: 0.01 }).move(0, -0.54, 0), STEEL) }));
    pot.add(pedestal);
    root.add(pot);
    put(carrier(RAIL + 0.36, 0.9, ASIDE), KILN);
  }

  // ---- the lens ----
  const nearLens = shows(0, 34);
  const lens = nearLens ? put(await barrel(), LENS) : null;
  const blades: THREE.Object3D[] = [];
  if (lens) {
    const one = make(blade());
    const pivot = (IRIS.inner + IRIS.outer) / 2;
    for (let i = 0; i < IRIS.blades; i++) {
      const a = (i / IRIS.blades) * Math.PI * 2, pin = new THREE.Group(), leaf = one.clone(true);
      pin.position.set(IRIS.at, pivot * Math.sin(a), -pivot * Math.cos(a));
      pin.rotation.y = Math.PI / 2;
      leaf.rotation.set(0.03, -0.03, 0);
      const swing = new THREE.Group();
      swing.userData.angle = a;
      swing.add(leaf);
      pin.add(swing);
      lens.add(pin);
      blades.push(swing);
    }
  }

  // ---- the film: five lengths, one of them replaced ----
  const CELL = 1.5, CELLS = 3, LENGTH = CELL * CELLS, CELL_H = CELL * 0.5625;
  const lengths: { group: THREE.Object3D; i: number }[] = [];
  let evening: Awaited<ReturnType<typeof clip>> | null = null;
  // The camera of the lens scene stands where the film hangs.
  if (shows(0, 34) && from !== 24) {
    const [day, night] = await Promise.all([clip(ctx, 'wide', { repeat: CELLS }), clip(ctx, 'evening', { repeat: CELLS })]);
    evening = night;
    day.at(0.8, 9);
    night.at(0.8, 9);
    for (let i = 0; i < 5; i++) {
      const group = new THREE.Group();
      const strip = make(film(CELLS, CELL, CELL_H));
      (strip.getObjectByName('pictures') as THREE.Mesh).material = day.material;
      group.add(strip);
      if (i === 2) {
        const back = make(film(CELLS, CELL, CELL_H));
        (back.getObjectByName('pictures') as THREE.Mesh).material = night.material;
        back.rotation.y = Math.PI;
        back.position.z = -0.03;
        group.add(back);
      }
      group.position.x = STRIP + (i - 2) * LENGTH;
      root.add(group);
      lengths.push({ group, i });
    }
    for (let i = -2; i <= 3; i++) put(carrier(-CELL_H / 2 - 0.3, 0.5), STRIP + (i - 0.5) * LENGTH, 0, 0);
  }

  // ---- the screens ----
  const screens: { object: THREE.Object3D; x: number; k: number }[] = [];
  const plays: Awaited<ReturnType<typeof clip>>[] = [];
  if (shows(34, 38)) {
    // Side by side, or for a tall frame the wide one behind and above the two others.
    const kinds = vertical ? [['wide', 4.2, 2.3625, 0.06, 0.09, 0.2, 2.05, -0.55], ['tall', 1.3, 2.311, 0.15, 0.055, -0.95, -0.12, 0.5], ['square', 1.75, 1.75, 0.05, 0.08, 1.3, -0.3, 0.5]] as const
      : [['wide', 4.2, 2.3625, 0.06, 0.09, -2.35, 0.55, 0], ['tall', 1.5, 2.667, 0.17, 0.06, 1.35, 0.42, 0], ['square', 2.1, 2.1, 0.06, 0.09, 3.85, 0.42, 0]] as const;
    for (const [k, [sheet, w, h, round, bar, dx, y, dz]] of kinds.entries()) {
      const play = await clip(ctx, sheet);
      plays.push(play);
      const object = new THREE.Group(), face = make(screen(w, h, round, bar));
      (face.getObjectByName('glass') as THREE.Mesh).material = play.material;
      face.position.set(0, y, dz);
      object.add(face, make(carrier(y - h / 2 - bar, 0.8, dz)));
      object.position.x = SCREENS + dx;
      root.add(object);
      screens.push({ object, x: SCREENS + dx, k });
    }
  }

  // ==================== time ====================
  const spread = [keys([0, 0]), keys([11.9, 0], [13, 1, 'inOutCubic']), keys([11.9, 0], [13, 1, 'inOutCubic'])];
  const doorTurn = keys([16.9, 0], [18.3, -128, 'inOutCubic'], [22.3, -128], [23.8, 0, 'inOutCubic']);
  const slide = keys([18.2, -4.6], [20.2, ASIDE, 'inOutCubic']);
  const lift = keys([20.2, RAIL + 0.44], [21.4, PEDESTAL, 'inOutCubic']);
  const shots = [12.9, 13.5, 14.1];

  /** What a surface gives off at this heat, 0 to 1: dark red, orange, nearly white. */
  const glow = (heat: number) => new THREE.Color('#e02c00').lerp(new THREE.Color('#ff8426'), smooth(0.3, 1, heat)).multiplyScalar(1.35 * heat ** 1.3);

  return {
    update(t) {
      const T = from + t;
      // The camera's subject carries the light with it.
      const v = view(T, vertical);
      light.follow(T > 24 && T < 30 ? 15 : v.target[0], T > 16 && T < 22 ? -1.5 : 0);

      const on = smooth(0.45, 0.6, T), head = T < 4 ? mix(0.15, 64, clamp((T - 0.6) / 2.9) ** 2.1) : 64;
      lit.color.set('#fff1d6').multiplyScalar(0.5 + 2.2 * on);
      lampLight.intensity = 7 * on;
      const show = T > 27 ? 0 : on;
      beam.set(0.1, 0.62, Math.min(head, CODE - 0.02), 0.98);
      image.set(CODE + 0.04, 0.7, Math.min(head, PLATES[0] - 0.07), 0.5);
      core.set(0.1, 0.045, T < 4 ? head : PLATES[0] - 0.05, 0.045);
      out.set(LENS + 1.25, 0.9, T < 4 || T > 30 ? Math.min(head, LENS + 8) : LENS, 0.3);
      for (const s of [beam, image, core]) s.material.uniforms.uStrength!.value = (s === core ? 0.95 : s === beam ? 0.5 : 0.26) * show;
      out.material.uniforms.uStrength!.value = 0.4 * on;

      for (const [i, p] of plates.entries()) p.holder.position.x = mix(PLATES[0], p.x, evaluate(spread[i]!, T, 0));
      // Lined up, the picture comes alive: the sun rises and the words settle.
      const rise = 1 - settle(28, 29.6, T);
      plates[1]?.move(T > 27.6 ? 430 * rise : 0);
      plates[2]?.move(T > 27.6 ? 60 * (1 - settle(28.2, 29.2, T)) : 0);
      flash.intensity = 0;
      shots.forEach((at, i) => { const k = T - at; if (k >= 0 && k < 0.3) { flash.intensity = 900 * (1 - k / 0.3) ** 3; flash.position.set(PLATES[i]! + 3.4, 1.6, 2.4); } });

      if (door) door.rotation.y = (evaluate(doorTurn, T, 0) * Math.PI) / 180;
      const open = smooth(17, 18.2, T) * (1 - smooth(22.6, 23.6, T));
      hot.color.set('#ff5a14').multiplyScalar(1.05).multiplyScalar(0.9 + 0.1 * Math.sin(T * 9) * Math.sin(T * 5.3));
      fire.intensity = 11 * open;
      (embers.material.uniforms.uOpen as { value: number }).value = open * (1 - smooth(21, 23, T));
      const heat = 1 - smooth(18.6, 22.6, T) ;
      for (const [name, m] of Object.entries(cold)) {
        m.emissive.copy(glow(heat)).multiplyScalar(name === 'ink' ? 0.75 : 1);
        m.color.set(name === 'porcelain' ? '#f7f4ee' : name === 'ink' ? '#14171c' : colours.flare).multiplyScalar(1 - 0.92 * smooth(0.01, 0.3, heat));
      }
      pot.position.set(KILN, evaluate(lift, T, 0), evaluate(slide, T, 0));
      // Side on it comes out of the door; then it turns its face to the lens, and turns again when the picture plays.
      pot.rotation.y = ((26 * smooth(20.6, 23.6, T) - 26 * smooth(24, 26.4, T) - 44 * smooth(27.2, 27.9, T) * (1 - settle(28.2, 30, T))) * Math.PI) / 180;

      const hole = mix(0.12, 1, T < 24 ? 1 : settle(27.1, 28, T));
      const pivot = (IRIS.inner + IRIS.outer) / 2;
      for (const b of blades) b.rotation.z = (b.userData.angle as number) + 2 * Math.asin(clamp((IRIS.inner - hole) / (2 * pivot)));

      const turn = settle(31.9, 33.1, T), out3 = smooth(31.2, 31.8, T) * (1 - smooth(32.7, 33.3, T));
      for (const { group, i } of lengths) {
        group.position.x = STRIP + (i - 2) * LENGTH - 0.22 * (T - 30);
        if (i === 2) { group.position.z = 1.15 * out3; group.position.y = 0.12 * out3; group.rotation.y = Math.PI * turn; }
      }
      screens.forEach(({ object, k }) => {
        const p = settle(34.1 + k * 0.35, 35.1 + k * 0.35, T);
        object.position.y = -5 * (1 - p);
        object.rotation.y = ((1 - p) * 50 * Math.PI) / 180;
      });
      plays.forEach((p, k) => p.at(T - 34.5 - k * 0.35));
    },
    camera: (t) => view(from + t, vertical),
    look: (t) => ({ exposure: 0.1 * clamp(1 - (from + t) / 0.6) }),
  };
});

/** One camera for the whole bench. Between the cuts it never stands still. Wide, the words are at the left; tall, above. */
function view(T: number, vertical: boolean): { position: Triple; target: Triple; fov: number; aperture: number } {
  /** Looks at a point of the bench from `azimuth` (0 is along the rail, 90 from the front); `aside` and `down` are how far that point lies right of and below the middle. */
  const orbit = (at: Triple, azimuth: number, height: number, radius: number, fov: number, aside = 0, down = 0, aperture = 0.05) => {
    const a = (azimuth * Math.PI) / 180;
    const target: Triple = [at[0] - Math.sin(a) * aside, at[1] + down, at[2] + Math.cos(a) * aside];
    return { target, position: [target[0] + Math.cos(a) * radius, target[1] + height, target[2] + Math.sin(a) * radius] as Triple, fov, aperture };
  };
  const p = (a: number, b: number) => clamp((T - a) / (b - a));
  if (T < 4) {
    // Beside the lamp, then along with the light, faster and faster, past everything that is to come.
    const run = clamp((T - 0.6) / 2.9) ** 2.1, x = mix(-0.3, 50, run), wide = smooth(0.4, 2.2, T);
    return vertical ? orbit([x, 0, -1.2 * wide], mix(54, 62, p(0, 4)), mix(0.7, 2.6, wide), mix(8.4, 14.5, wide), 36, mix(0.35, 0, wide), mix(1.3, 1.6, wide))
      : orbit([x, 0, -1.2 * wide], mix(54, 62, p(0, 4)), mix(0.6, 2.4, wide), mix(6.6, 12.5, wide), 32, mix(-0.6, 0, wide), mix(0.7, 1.35, wide));
  }
  if (T < 10) return vertical ? orbit([CODE, 0, 0], mix(24, 38, p(4, 10)), 0.7, mix(12.4, 11.6, p(4, 10)), 38, 0, 1.0) : orbit([CODE, 0, 0], mix(22, 38, p(4, 10)), 0.75, mix(9.4, 8.6, p(4, 10)), 32, 1.6, 0.2);
  if (T < 16) {
    const q = smooth(11.7, 13.2, T);
    return vertical ? orbit([mix(10.2, 11.8, q), 0, 0], mix(32, 44, p(10, 16)), 1.4, mix(12.2, 15, q), 38, 0, 1.2) : orbit([mix(10.2, 11.8, q), 0, 0], mix(30, 44, p(10, 16)), 1.35, mix(9.4, 12, q), 32, mix(1.6, 1.9, q), mix(0.55, 0.85, q));
  }
  if (T < 24) {
    const q = smooth(18, 21, T);
    return vertical ? orbit([KILN, -0.2, mix(-3.4, -0.9, q)], mix(76, 54, p(16, 24)), mix(0.9, 1.0, q), mix(13.5, 11.4, q), 38, 0, 1.7)
      : orbit([KILN, 0, mix(-3.2, -0.8, q)], mix(74, 50, p(16, 24)), mix(0.8, 0.9, q), mix(11.8, 9.4, q), 33, mix(2.0, 1.6, q), mix(0.75, 0.7, q));
  }
  if (T < 30) {
    // From beside the plates round to the one place where they make a picture; then the lens becomes a long one.
    const q = smooth(25.5, 27.2, T), z = smooth(27.4, 28.3, T), away = EYE - PLATES[0];
    const across = vertical ? (W / 2 / away) * (16 / 9) : H / 2 / away;
    const full = ((2 * Math.atan(across) * 180) / Math.PI) * 0.975;
    return orbit([PLATES[0] + mix(3.4, 0, q), 0, 0], mix(48, 0, q) + 3 * (1 - q) * p(24, 26), mix(2.2, 0, q), mix(vertical ? 17 : 13.4, away, q), Math.exp(mix(Math.log(vertical ? 44 : 36), Math.log(full), z)), mix(vertical ? 0 : 1.6, 0, q), mix(vertical ? 1.2 : 0.9, 0, q), mix(0.05, 0.004, q));
  }
  if (T < 34) return vertical ? orbit([STRIP - 0.2, 0, 0], mix(80, 88, p(30, 34)), 0.7, mix(12.6, 11.8, p(30, 34)), 36, 0, 0.9) : orbit([STRIP - 0.2, 0, 0], mix(74, 85, p(30, 34)), 0.8, mix(11.6, 10.6, p(30, 34)), 32, 0, 1.15);
  return vertical ? orbit([SCREENS + 0.2, 0, 0], mix(96, 88, p(34, 38)), 0.9, mix(16.4, 15.5, p(34, 38)), 36, 0, 2.05) : orbit([SCREENS + 0.35, 0, 0], mix(97, 88, p(34, 38)), 0.8, mix(12.2, 11.4, p(34, 38)), 32, 0, 1.35);
}
