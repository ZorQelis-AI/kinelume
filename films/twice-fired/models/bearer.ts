// The bearer: a clay figure that is a kiln. Its chest is a fire mouth with an arch, its head is hollow, and there is a small
// chimney on top. One melted body on a skeleton; whatever glows inside lights the world through the openings.
import { defineModel, finish, form, hold, model, part, rig, sdf, skin, type Vec3 } from 'kinelume/kiln';

/** Where things are at rest, for a figure one unit tall that looks along +z. */
export const AT = {
  hips: [0, 0.3, 0], spine: [0, 0.4, 0], head: [0, 0.665, 0], arm: [0.155, 0.578, 0], fore: [0.262, 0.468, 0.004], hand: [0.318, 0.35, 0.022], leg: [0.088, 0.275, 0], shin: [0.092, 0.165, 0.004], foot: [0.094, 0.055, 0],
  chest: [0, 0.445, 0.02], eye: [0.06, 0.8, 0.12], chimney: [0.02, 0.93, -0.045],
} satisfies Record<string, Vec3>;

export const bones = rig({
  hips: { at: AT.hips as Vec3 }, spine: { at: AT.spine as Vec3, from: 'hips' }, head: { at: AT.head as Vec3, from: 'spine', to: [0, 0.92, 0] },
  'arm.L': { at: AT.arm as Vec3, from: 'spine' }, 'fore.L': { at: AT.fore as Vec3, from: 'arm.L' }, 'hand.L': { at: AT.hand as Vec3, from: 'fore.L', to: [0.334, 0.28, 0.03] },
  'leg.L': { at: AT.leg as Vec3, from: 'hips' }, 'shin.L': { at: AT.shin as Vec3, from: 'leg.L' }, 'foot.L': { at: AT.foot as Vec3, from: 'shin.L', to: [0.096, 0.03, 0.09] },
});

const { arm, fore, hand, leg, shin, foot } = AT;
const armField = sdf.limb([arm as Vec3, fore as Vec3, hand as Vec3], [0.045, 0.038, 0.032], { blend: 0.02 });
const palm = sdf.ellipsoid(0.031, 0.05, 0.042).rotate(8, 0, 14).move(0.329, 0.31, 0.03).union(sdf.limb([[0.314, 0.325, 0.05], [0.300, 0.293, 0.078]], [0.017, 0.013]), 0.018);
const legField = sdf.limb([leg as Vec3, shin as Vec3, foot as Vec3], [0.066, 0.056, 0.05], { blend: 0.02 });
const shoe = sdf.ellipsoid(0.062, 0.045, 0.092).move(0.096, 0.036, 0.028).intersect(sdf.box(0.3, 0.2, 0.4).move(0.096, 0.1, 0.03), 0.02);
const trunk = sdf.ellipsoid(0.185, 0.17, 0.165).move(0, 0.4, 0).union(sdf.ellipsoid(0.15, 0.14, 0.13).move(0, 0.53, -0.004), 0.12);
const skull = sdf.ellipsoid(0.17, 0.15, 0.158).move(0, 0.795, 0).union(sdf.ellipsoid(0.15, 0.1, 0.14).move(0, 0.735, 0.004), 0.1);
const flue = sdf.cylinder(0.042, 0.1, { round: 0.008 }).rotate(-9, 0, 0).move(...(AT.chimney as Vec3)).union(sdf.torus(0.04, 0.012).rotate(-9, 0, 0).move(0.02, 0.978, -0.053), 0.01);

/** The fire mouth: an arch as wide as a hand, and the hollow behind it. */
const mouth = sdf.box(0.135, 0.09, 0.3, { round: 0.004 }).move(0, 0.408, 0.18).union(sdf.cylinder(0.0675, 0.3).rotate(90, 0, 0).move(0, 0.453, 0.18));
const hollow = sdf.ellipsoid(0.105, 0.115, 0.098).move(0, 0.452, 0.012).intersect(sdf.box(0.4, 0.3, 0.4).move(0, 0.513, 0));
const lip = mouth.grow(0.021).intersect(trunk.grow(0.017)).subtract(trunk.grow(-0.02));
const eyes = sdf.limb([[0.05, 0.8, 0.02], [0.066, 0.803, 0.24]], 0.0245).mirror('x');

/** The clay as it was shaped by hand: long soft dents, and the turns of the wheel round the trunk. */
const thumbed = (x: number, y: number, z: number) => 0.0022 * Math.sin(x * 31 + 4 * Math.sin(y * 17)) * Math.sin(z * 27 + y * 9) + 0.0009 * Math.sin(y * 210) * Math.max(0, 1 - Math.abs(x) * 5) * (y > 0.3 && y < 0.62 ? 1 : 0);

export const body = () => trunk.union(sdf.limb([[0, 0.6, 0], [0, 0.69, 0]], [0.085, 0.09]), 0.04).union(skull, 0.03)
  .union(legField.union(shoe, 0.03).mirror('x'), 0.035).union(armField.union(palm, 0.02).mirror('x'), 0.022)
  .ripple(0.004, thumbed).union(lip, 0.006).union(flue, 0.02)
  .subtract(mouth, 0.01).subtract(hollow, 0.01).subtract(sdf.ellipsoid(0.128, 0.105, 0.112).move(0, 0.79, 0)).subtract(eyes, 0.012).subtract(sdf.limb([[0.02, 0.85, -0.03], [0.02, 1.1, -0.07]], 0.027), 0.004);

/** Limbs follow their own bones; the trunk stays one piece round the fire. */
function weights([x, y, z]: Vec3) {
  const s = x >= 0 ? 'L' : 'R', p: Vec3 = [Math.abs(x), y, z], soft = (v: number) => { const t = Math.min(1, Math.max(0, v)); return t * t * (3 - 2 * t); };
  const inArm = soft(0.5 + (trunk.at(...p) - armField.union(palm).at(...p)) / 0.05) * soft((p[0] - 0.1) / 0.05) * (1 - soft((y - 0.612) / 0.035)), inLeg = soft((0.315 - y) / 0.07) * (1 - inArm);
  const along = (a: readonly number[], b: readonly number[]) => ((p[0] - a[0]!) * (b[0]! - a[0]!) + (p[1] - a[1]!) * (b[1]! - a[1]!)) / ((b[0]! - a[0]!) ** 2 + (b[1]! - a[1]!) ** 2);
  const elbow = soft(0.5 + (along(arm, fore) - 1) / 0.45), wrist = soft(0.5 + (along(fore, hand) - 1) / 0.3), knee = soft(0.5 + (shin[1]! - y) / 0.06), ankle = soft(0.5 + (foot[1]! + 0.012 - y) / 0.04), neck = soft(0.5 + (y - 0.668) / 0.04) * (1 - inArm);
  const trunkShare = Math.max(0, 1 - inArm - inLeg), low = soft((0.36 - y) / 0.08);
  return {
    head: trunkShare * neck, spine: trunkShare * (1 - neck) * (1 - low), hips: trunkShare * (1 - neck) * low,
    [`arm.${s}`]: inArm * (1 - elbow), [`fore.${s}`]: inArm * elbow * (1 - wrist), [`hand.${s}`]: inArm * elbow * wrist,
    [`leg.${s}`]: inLeg * (1 - knee), [`shin.${s}`]: inLeg * knee * (1 - ankle), [`foot.${s}`]: inLeg * knee * ankle,
  };
}

export const CLAY = finish.surface('terracotta', { name: 'clay', color: '#b26a45', second: '#6b3b28', bump: 0.22 });
export default defineModel<{ detail?: number }>(({ detail = 200 }) => model({
  bones,
  body: skin(part(body().mesh({ detail }), CLAY, { smooth: 180 }), bones, { weigh: weights }),
  // The ember: a lump of coal, more light than thing.
  ember: hold(part(form.blob(0.042, { detail: 4 }).displace({ amount: 0.014, scale: 0.03, seed: 4 }).move(0, 0.386, 0.012), finish.glow('#ff7a22', 6, { name: 'ember' })), bones, 'spine'),
}));
