// Worlds: 3D scenes written in three.js, the camera that photographs them, and what both promise. Needs Chrome and FFmpeg.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { runChecks } from '../src/checks/checks';
import { Session, SessionError } from '../src/engine/session';
import { curve, evaluate } from '../src/shared/anim';

const folder = mkdtempSync(join(tmpdir(), 'kinelume-world-'));
after(() => rmSync(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }));

const THEME = `defineTheme({ colors: { bg: '#000000', surface: '#000000', text: '#ffffff', muted: '#888888', accent: '#ff0000', accent2: '#ff0000' }, effects: { grain: 0, vignette: 0 } })`;
const size = `width: 320, height: 180, fps: 10, theme: ${THEME}`;

/** A project with a video and its worlds. */
function project(video: string, worlds: Record<string, string>, files: Record<string, string> = {}) {
  const dir = mkdtempSync(join(folder, 'p-'));
  mkdirSync(join(dir, 'worlds'));
  writeFileSync(join(dir, 'package.json'), '{"private":true}');
  writeFileSync(join(dir, 'video.tsx'), `import { Layer, Motion, Scene, Scene3D, World, defineTheme, defineVideo } from 'kinelume';\n${video}`);
  for (const [name, code] of Object.entries(worlds)) writeFileSync(join(dir, 'worlds', name), code);
  for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, name), text);
  return { dir, entry: join(dir, 'video.tsx') };
}

/** RGB of one pixel of a PNG. */
const pixel = (png: Buffer, x: number, y: number) =>
  [...execFileSync('ffmpeg', ['-v', 'error', '-f', 'png_pipe', '-i', '-', '-vf', `format=rgb24,crop=1:1:${x}:${y}`, '-f', 'rawvideo', '-'], { input: png })] as [number, number, number];

/** A card that fills the view in a colour read from a project file, and goes dark after half a second. */
const CARD = `
  import * as THREE from 'three';
  import { defineWorld } from 'kinelume/world';
  export default defineWorld<{ file: string }>(async (ctx, props) => {
    const { color } = await ctx.json<{ color: string }>(props.file);
    const material = new THREE.MeshBasicMaterial({ color });
    ctx.root.add(new THREE.Mesh(new THREE.PlaneGeometry(50, 50), material));
    return { update(t) { material.color.set(t < 0.5 ? color : '#000000'); }, camera: () => ({ position: [0, 0, 5], target: [0, 0, 0] }) };
  });`;

test('curve passes through its points without stopping at them', () => {
  const path = curve([0, 0], [1, 10], [2, 10], [4, 2]);
  for (const [t, v] of [[0, 0], [1, 10], [2, 10], [4, 2]] as const) assert.ok(Math.abs(evaluate(path, t, -1) - v) < 1e-9, `at ${t}`);
  assert.equal(evaluate(path, -1, -1), 0);
  assert.equal(evaluate(path, 9, -1), 2);
  // The speed just before a point is the speed just after it.
  const speed = (t: number) => (evaluate(path, t + 1e-4, 0) - evaluate(path, t - 1e-4, 0)) / 2e-4;
  assert.ok(Math.abs(speed(1 - 2e-4) - speed(1 + 2e-4)) < 0.05);
  assert.ok(Math.abs(speed(1)) > 1, 'it does not stop');
});

test('a world draws, reads project files, and is drawn again only when something it uses changes', { timeout: 240_000 }, async () => {
  const { dir, entry } = project(`
    const card = (file) => <Scene3D lighting="none"><World src="worlds/card.ts" props={{ file }} /></Scene3D>;
    export default defineVideo({ ${size}, render: () => (<>
      <Scene id="one" duration={0.5}>{card('a.json')}</Scene>
      <Scene id="two" duration={0.5}>{card('b.json')}</Scene>
    </>) });`, { 'card.ts': CARD }, { 'a.json': '{"color":"#ff0000"}', 'b.json': '{"color":"#0000ff"}' });
  const render = async () => {
    const session = await Session.open(entry);
    try {
      const colours = [pixel(await session.png(1), 160, 90), pixel(await session.png(6), 160, 90)];
      await session.render(join(dir, 'out.mp4'));
      return { colours, rendered: session.stats.renderedSegments, cached: session.stats.cachedSegments };
    } finally {
      await session.close();
    }
  };
  const first = await render();
  assert.ok(first.colours[0]![0] > 200 && first.colours[0]![2] < 60, `red, not ${first.colours[0]}`);
  assert.ok(first.colours[1]![2] > 200 && first.colours[1]![0] < 60, `blue, not ${first.colours[1]}`);
  assert.equal(first.rendered, 2);
  assert.deepEqual([(await render()).cached], [2], 'nothing changed');

  writeFileSync(join(dir, 'b.json'), '{"color":"#00ff00"}');
  const edited = await render();
  assert.ok(edited.colours[1]![1] > 200, `green, not ${edited.colours[1]}`);
  assert.deepEqual([edited.rendered, edited.cached], [1, 1], 'only the scene that loads b.json');
});

test('a frame does not depend on the frames drawn before it, with every lens effect on', { timeout: 240_000 }, async () => {
  const { entry } = project(`
    export default defineVideo({ ${size}, render: () => (
      <Scene id="only" duration={1}>
        <Scene3D lighting="none" samples={8} look={{ tonemap: 'agx', glow: 0.2, flare: 1, streak: 1, ao: 0.5 }}><World src="worlds/flash.ts" /></Scene3D>
      </Scene>) });`, {
    'flash.ts': `
      import * as THREE from 'three';
      import { beam, defineWorld, mirror, particles } from 'kinelume/world';
      export default defineWorld((ctx) => {
        const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.3), new THREE.MeshBasicMaterial({ color: new THREE.Color(90, 60, 30) }));
        lamp.position.set(-0.8, 0.8, 0);
        const sparks = particles(ctx, { count: 50, motion: 'void particle(vec4 a, vec4 b, float t, out vec3 p, out float size, out vec4 color, out float angle) { p = (a.xyz - 0.5) * 2.0 + vec3(0.0, 1.0, 0.0); size = 0.05; angle = 0.0; color = vec4(vec3(40.0), step(t, 0.45)); }' });
        const ray = beam(ctx, { length: 3, from: 0.1, to: 0.6, color: '#ffffff' });
        ctx.root.add(lamp, sparks, ray, mirror(ctx, { size: 10, blur: 0.2 }));
        return { update(t) { lamp.visible = t < 0.45; ray.visible = t < 0.45; }, camera: () => ({ position: [0, 1, 4], target: [0, 0.7, 0], aperture: 0.05 }) };
      });`,
  });
  // Two sessions, because an effect that keeps its first image forever looks consistent within one.
  const draw = async (frames: number[]) => {
    const session = await Session.open(entry, { motionBlur: 2 });
    try {
      const pictures = new Map<number, Buffer>();
      for (const frame of frames) pictures.set(frame, await session.png(frame));
      assert.deepEqual(session.findings.filter((f) => f.level === 'error'), []);
      return pictures;
    } finally {
      await session.close();
    }
  };
  const brightFirst = await draw([2, 8]);
  const darkFirst = await draw([8, 2]);
  assert.ok(pixel(darkFirst.get(2)!, 100, 80)[0] > pixel(darkFirst.get(8)!, 100, 80)[0] + 20, 'the flash is visible');
  assert.ok(brightFirst.get(8)!.equals(darkFirst.get(8)!), 'no light is left from the bright frame');
  assert.ok(brightFirst.get(2)!.equals(darkFirst.get(2)!), 'and nothing is missing from it either');
});

test('motion blur does not reach across a cut, but does blur inside a scene', { timeout: 240_000 }, async () => {
  const { entry } = project(`
    const fill = (background) => ({ position: 'absolute', inset: 0, background });
    export default defineVideo({ ${size}, render: () => (<>
      <Scene id="white" duration={0.5}><Layer><div style={fill('#ffffff')} /></Layer></Scene>
      <Scene id="black" duration={0.5}><Layer><div style={fill('#000000')} /></Layer></Scene>
    </>) });`, {});
  const session = await Session.open(entry, { motionBlur: 4 });
  try {
    assert.ok(pixel(await session.png(4), 160, 90)[0] > 250, 'the last white frame is white');
    assert.ok(pixel(await session.png(5), 160, 90)[0] < 5, 'the first black frame is black');
  } finally {
    await session.close();
  }
});

test('problems with a world are findings that say what to do', { timeout: 240_000 }, async () => {
  const scene = (src: string) => `export default defineVideo({ ${size}, render: () => (<Scene id="only" duration={1}><Scene3D lighting="none"><World src="${src}" /></Scene3D></Scene>) });`;
  const problem = async (src: string, worlds: Record<string, string>) => {
    try {
      const session = await Session.open(project(scene(src), worlds).entry);
      // A world is built when its scene is first needed; the checker reports what happens then.
      try { return await runChecks(session); } finally { await session.close(); }
    } catch (error) {
      assert.ok(error instanceof SessionError, String(error));
      return error.findings;
    }
  };
  const code = (findings: Awaited<ReturnType<typeof problem>>, wanted: string) => {
    const found = findings.find((f) => f.code === wanted);
    assert.ok(found, `${wanted} in ${JSON.stringify(findings)}`);
    return found;
  };
  assert.match(code(await problem('worlds/none.ts', {}), 'missing-asset').message, /worlds\/none\.ts/);
  assert.match(code(await problem('../../outside.ts', {}), 'missing-asset').message, /outside/);
  assert.match(code(await problem('worlds/a.ts', { 'a.ts': 'export const nothing = 1;' }), 'world').message, /defineWorld/);
  const wander = `import { defineWorld } from 'kinelume/world'; export default defineWorld(() => ({ update() { Math.random(); } }));`;
  assert.match(code(await problem('worlds/a.ts', { 'a.ts': wander }), 'nondeterministic').message, /Math\.random/);
  const away = `import { readFileSync } from '../../../../outside'; export default readFileSync;`;
  code(await problem('worlds/a.ts', { 'a.ts': away }), 'build');
});

test('a world builds a Kiln model in the page, booleans included', { timeout: 240_000 }, async () => {
  const { entry } = project(`
    export default defineVideo({ ${size}, render: () => <Scene id="one" duration={0.5}><Scene3D lighting="none" look={{ tonemap: 'neutral' }}><World src="worlds/part.ts" /></Scene3D></Scene> });`, {
    'part.ts': `
      import * as THREE from 'three';
      import { defineWorld } from 'kinelume/world';
      import { finish, form, model, part, ready } from 'kinelume/kiln';
      export default defineWorld(async (ctx) => {
        await ready();
        // A white slab with a hole through its middle: the red wall behind shows through the hole only.
        const slab = form.box(4, 4, 0.2).subtract(form.cylinder(0.5, 1, { segments: 64 }).rotate(90));
        ctx.root.add(model({ slab: part(slab, finish.glow('#ffffff', 1)) }).toObject());
        const back = new THREE.Mesh(new THREE.PlaneGeometry(20, 20), new THREE.MeshBasicMaterial({ color: '#ff0000' }));
        back.position.z = -2;
        ctx.root.add(back);
        return { camera: () => ({ position: [0, 0, 6], target: [0, 0, 0] }) };
      });`,
  });
  const session = await Session.open(entry);
  try {
    const png = await session.png(1);
    const [hole, slab] = [pixel(png, 160, 90), pixel(png, 200, 90)];
    assert.ok(hole[0] > 150 && hole[1] < 80, `red through the hole: ${hole}`);
    assert.ok(slab[0] > 150 && slab[1] > 150 && slab[2] > 150, `white slab: ${slab}`);
  } finally {
    await session.close();
  }
});

test('an HTML layer on a mesh of a world is the right way up, with ordinary texture coordinates', { timeout: 240_000 }, async () => {
  const { entry } = project(`
    export default defineVideo({ ${size}, render: () => <Scene id="one" duration={0.5}>
      <Layer id="page" texture size={[320, 180]}><div style={{ width: 320, height: 180, background: 'linear-gradient(#ff0000 50%, #0000ff 50%)' }} /></Layer>
      <Scene3D lighting="none"><World src="worlds/page.ts" /></Scene3D>
    </Scene> });`, {
    'page.ts': `import * as THREE from 'three';
      import { defineWorld } from 'kinelume/world';
      export default defineWorld((ctx) => {
        ctx.root.add(new THREE.Mesh(new THREE.PlaneGeometry(16, 9), new THREE.MeshBasicMaterial({ map: ctx.screen('page') })));
        return { camera: () => ({ position: [0, 0, 14], target: [0, 0, 0] }) };
      });`,
  });
  const session = await Session.open(entry, { cache: false });
  try {
    const png = await session.png(1);
    const [top, foot] = [pixel(png, 160, 60), pixel(png, 160, 120)];
    assert.ok(top[0] > 150 && top[2] < 60 && foot[2] > 150 && foot[0] < 60, `red above blue, not ${top} above ${foot}`);
  } finally {
    await session.close();
  }
});

test('a page and a brand colour in 3D come out in their own colours, in a world and on a device screen', { timeout: 240_000 }, async () => {
  const COLOURS = ['#f3f1ec', '#ff5a2b', '#14171c', '#1f6feb'];
  const cells = COLOURS.map((c) => `<div style={{ background: '${c}', width: 80, height: 180 }} />`).join('');
  const layer = (id: string) => `<Layer id="${id}" texture size={[320, 180]}><div style={{ display: 'flex' }}>${cells}</div></Layer>`;
  const { entry } = project(`
    import { Mesh, camera, material, shape } from 'kinelume';
    export default defineVideo({ ${size}, render: () => (<>
      <Scene id="one" duration={0.5}>${layer('a')}<Scene3D lighting="none"><World src="worlds/page.ts" /></Scene3D></Scene>
      <Scene id="two" duration={0.5}>${layer('b')}
        <Scene3D lighting="none" camera={camera.at({ position: [0, 0, 9], target: [0, 0, 0], fov: 53.13 })}><Mesh geo={shape.plane(16, 9, 0)} material={material.screen('b')} /></Scene3D>
      </Scene>
    </>) });`, {
    'page.ts': `import { defineWorld, page, shown } from 'kinelume/world';
      export default defineWorld((ctx) => {
        ctx.scene.background = shown(ctx, '#f3f1ec');
        const sheet = page(ctx, 'a', 12, 6.75);
        ctx.root.add(sheet);
        return { camera: () => ({ position: [0, 0, 9], target: [0, 0, 0], fov: 53.13 }) };
      });`,
  });
  const session = await Session.open(entry, { cache: false });
  const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  // The hue is exact; a colour as strong as this orange may be up to about 5% darker.
  const near = (got: number[], hex: string, where: string) => {
    const want = rgb(hex), dim = Math.max(...got) / Math.max(...want);
    assert.ok(dim > 0.94 && dim < 1.01 && got.every((v, i) => Math.abs(v - want[i]! * dim) <= 3), `${where}: ${got} is not ${want}`);
  };
  try {
    const [world, device] = [await session.png(1), await session.png(6)];
    near(pixel(world, 8, 90), COLOURS[0]!, 'background');
    COLOURS.forEach((c, i) => { near(pixel(world, 70 + i * 60, 90), c, `page, ${c}`); near(pixel(device, 40 + i * 80, 90), c, `screen, ${c}`); });
  } finally {
    await session.close();
  }
});
