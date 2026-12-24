// Shot 3: his round. The mailbox at number 4 has been empty for years. He stops where he always stops, looks, checks his
// bag, touches his cap to nobody, and goes on; the ground remembers every time.
import { random } from 'kinelume/kiln';
import { defineWorld } from 'kinelume/world';
import { between, createBertil, route, type HandPose, type V } from '../look/actor';
import { bush, fir, flowers, grass, land, plant, ridge } from '../look/nature';
import { HOURS, createLook, smooth } from '../look/paint';
import { gait, lie, put, ramp, ramp3, settle, sheet, shafts, worn } from '../look/stage';
import { fence, mailbox, pole } from '../models/things';
import { MOMENTS, STEPS } from '../story';

/** He steps round the mailbox on his way on, wide enough for the arm on that side. */
const aside = (x: number) => 0.7 * smooth(-1.0, -0.3, x) * (1 - 0.5 * smooth(1.2, 3, x));
const M = MOMENTS.routine;

export default defineWorld(async (ctx) => {
  const look = createLook(ctx, { reach: 7 });
  look.hour({ ...HOURS.morning, sun: [-0.62, 0.45, 0.6], glare: '#f3e4ba', thick: 0.022 }, undefined, 0, [0, 0, 0]);
  look.dome();
  const way = (x: number, z: number) => Math.abs(z - aside(x)), spot = (x: number, z: number) => Math.hypot((x + 0.98) / 1.25, z), height = lie((x, z) => Math.min(way(x, z), spot(x, z)), 0.13);
  land(look, 60, 60, height, '#7a8350', { ...worn('min(abs(p.y - 0.7 * smoothstep(-1.0, -0.3, p.x)), length((p - vec2(-0.98, 0.0)) / vec2(1.7, 1.25)))', '#a8956c', 0.24), cells: [140, 140], at: [0, -16] });
  grass(look, { count: 76000, seeds: 0.16, ground: height, dark: '#4c5d31', light: '#a3a85c', place: (r) => {
    const z = 4.2 - r() ** 1.35 * 17, w = 4.4 + (4.2 - z) * 0.55, x = r.range(-w, w), d = Math.min(way(x, z), spot(x, z) * 0.75);
    if (d < 0.3 && r() < 0.94) return null;
    return [x, z, z > 1.9 ? 0.5 : d < 0.5 ? 0.2 : 0.42];
  } });
  const bed = (r: ReturnType<typeof random>, h: number): [number, number, number] | null => { const x = r.range(-7, 7), z = r.range(-6, 2.6); return way(x, z) < 0.7 || spot(x, z) < 1 ? null : [x, z, h]; };
  flowers(look, { kind: 'daisy', count: 230, ground: height, place: (r) => bed(r, 0.5) }); flowers(look, { kind: 'cornflower', count: 170, seed: 5, ground: height, place: (r) => bed(r, 0.54) });
  flowers(look, { kind: 'buttercup', count: 220, seed: 15, ground: height, place: (r) => bed(r, 0.46) }); flowers(look, { kind: 'poppy', count: 60, seed: 25, ground: height, place: (r) => bed(r, 0.58) });

  const box = put(look, await mailbox('4'), [0.16, -0.06, 0], [1.5, 0, -5]), door = box.getObjectByName('door')!, flag = box.getObjectByName('flag')!;
  door.rotation.z = (112 * Math.PI) / 180; flag.rotation.z = (-34 * Math.PI) / 180;
  put(look, fence(8.5, 5), [-4.6, 0, -2.6], [0, 5, 0]); put(look, fence(6.8, 9), [4.9, 0, -2.9], [0, -4, 0]); put(look, pole(), [4.7, 0, -5.4], [3, 60, 7]);
  plant(look, { at: [-4.4, 0, -6.6], seed: 41, height: 5.6, girth: 0.22, spread: 1.9 }); plant(look, { at: [2.4, 0, -10.5], seed: 44, height: 6.4, girth: 0.24, spread: 2.2 }); plant(look, { at: [8.6, 0, -9], seed: 47, height: 6, girth: 0.22, spread: 2.1 }); plant(look, { at: [-9.6, 0, -13], seed: 49, height: 7.4, girth: 0.25, spread: 2.5, far: true });
  fir(look, { at: [-1.6, 0, -16], height: 8, far: true }); fir(look, { at: [0.4, 0, -18], height: 10, seed: 6, far: true }); bush(look, [2.5, 0, -2.6], 0.62, { seed: 13, size: 0.12, density: 60 }); bush(look, [-2.9, 0, -3.4], 0.5, { seed: 14, size: 0.12, density: 60 });
  ridge(look, { z: -30, width: 90, height: 2.2, color: '#74845f', seed: 13, trees: 3 }); ridge(look, { z: -56, width: 160, height: 7, color: '#82937e', seed: 16, trees: 2 });
  shafts(look, { at: [-2.6, 3.2, -4.8], count: 5, width: 1.2, length: 8, spread: 3.4, power: 0.06, color: '#ffe6ae', lean: -30 });

  const bertil = createBertil(look, { beam: 0.7 }), move = gait(STEPS.routine!, -3.2, { heading: 90, place: (s) => [s, aside(s)] });
  // The letter in the bag: one corner of it is enough.
  const letter = sheet(look, ctx, 'envelope', 0.235, 0.162, { curl: 0.004 });
  letter.position.set(0.02, -0.062, 0.006); letter.rotation.set(0.05, 0, 0.07); bertil.parts.bag.add(letter);

  return {
    update(t) {
      const p = move(t), r = p.rock, stand = smooth(0.95, 1.6, t) * (1 - smooth(4.7, 5.2, t));
      const peer = ramp(t, [1.05, 0], [1.6, 1], [2.1, 1], [2.5, 0]), bag = ramp(t, [2.1, 0], [2.6, 1], [3.35, 1], [3.75, 0]), tip = ramp(t, [M.touch - 0.05, 0], [M.tip + 0.12, 1], [M.tip + 0.38, 1], [4.95, 0]);
      const breath = 0.6 * Math.sin(t * 2.1) * stand, past = smooth(-0.95, -0.7, p.x!) * (1 - smooth(0.6, 0.95, p.x!));
      const neck = ramp3(t, [1.05, [0, 0.25, 0.22]], [1.6, [0.0, 0.16, 0.36]], [2.1, [0, 0.165, 0.36]], [2.6, [-0.05, 0.22, 0.22]], [3.35, [-0.05, 0.22, 0.22]], [3.8, [0, 0.27, 0.19]], [M.tip + 0.12, [0, 0.235, 0.27]], [4.95, [0, 0.25, 0.22]]);
      const lean = p.lean! + 9 * peer + 2 * bag - 3 * stand * (1 - peer) + 4 * tip + breath * 0.5;
      const nod = 7 + 14 * peer + 30 * bag + 19 * tip + settle(t - 1.6, 1.5), turn = -34 * bag + 5 * peer * Math.sin(t * 3.4);
      // The right hand knows its work: flap, letter, flap, cap.
      const rest: HandPose = { swing: 6 + 17 * r }, atBag: HandPose = { at: [-0.31, 1.29 + 0.02 * Math.sin(t * 3), 0.2], palm: [0.2, -1, -0.2], fingers: [0.1, -0.6, -0.5], curl: 0.35, thumb: 0.2, elbow: [-1, -0.2, -0.7] };
      const inBag: HandPose = { ...atBag, at: [-0.33, 1.27, 0.1], curl: 0.5 };
      const capAt = (d: number): V => [neck[0] - 0.135, 2.32 + neck[1] - 0.25 - 0.07 * tip + d, 0.5 + (neck[2] - 0.22) + 0.06 * tip], atCap: HandPose = { at: capAt(0), palm: [0.75, -0.1, -0.7], fingers: [0.5, 0.8, -0.1], curl: 0.16, thumb: 0.1, elbow: [-1, -0.45, 0.25] };
      const R = route(t, [2.05, rest], [M.flap, atBag], [2.8, inBag], [3.15, inBag], [M.shut + 0.1, atBag], [M.touch, atCap], [M.tip + 0.45, atCap], [5.0, rest]);
      bertil.set({
        ...p, lean, roll: p.roll! * p.on, neck, head: [nod, turn + 3 * r, -2.5 * r * p.on - 5 * peer + 3 * bag], twist: p.twist! * p.on - 5 * bag,
        hands: { R, L: between({ swing: 6 - 17 * r }, { swing: 10, bent: 0.09 }, Math.max(stand, 0.75 * past)) },
        bag: { swing: 5 * r + settle(t - 1.45, 5, 7), flap: ramp(t, [M.flap, 0], [M.flap + 0.28, 128], [M.shut - 0.25, 128], [M.shut, 0]), lift: 0.012 * bag }, lamp: 0.5 + 0.25 * peer + 0.12 * bag,
      });
      door.rotation.z = ((112 + 2 * Math.sin(t * 1.7)) * Math.PI) / 180;
    },
    camera: (t) => ({ position: [-0.62 + 0.05 * t, 1.5, 5.35 - 0.05 * t], target: [-0.42 + 0.03 * t, 1.34, 0], fov: 30, aperture: 0.045 }),
  };
});
