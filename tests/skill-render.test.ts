// The skill's templates must really check clean and render. Needs Chrome or Edge and FFmpeg.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { after, test } from 'node:test';
import { runChecks } from '../src/checks/checks';
import { Session } from '../src/engine/session';

const here = dirname(fileURLToPath(import.meta.url));
const skill = resolve(here, '../skills/kinelume');
const templates = join(skill, 'templates');
const folder = mkdtempSync(join(tmpdir(), 'kinelume-skill-render-'));
after(() => rmSync(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }));

/** A copy of the starter wearing one direction, as an agent would make it. */
function project(direction: string) {
  const dir = join(folder, direction);
  mkdirSync(dir, { recursive: true });
  cpSync(join(templates, 'starter/video.tsx'), join(dir, 'video.tsx'));
  cpSync(join(templates, 'directions', direction, 'theme.ts'), join(dir, 'theme.ts'));
  cpSync(join(templates, 'directions', direction, 'style.css'), join(dir, 'style.css'));
  return join(dir, 'video.tsx');
}

const describe = (findings: { level: string; code: string; message: string }[]) => findings.map((f) => `${f.level} ${f.code}: ${f.message}`).join('\n');

for (const direction of ['print', 'mono-night', 'poster', 'soft-studio']) {
  test(`the starter in the "${direction}" direction checks completely clean`, { timeout: 180_000 }, async () => {
    const session = await Session.open(project(direction), { scale: 0.5 });
    try {
      const findings = await runChecks(session);
      assert.equal(findings.length, 0, describe(findings));
    } finally {
      await session.close();
    }
  });
}

test('the recipes video checks completely clean', { timeout: 180_000 }, async () => {
  const dir = join(folder, 'recipes-copy');
  cpSync(templates, dir, { recursive: true });
  // A project has a package.json at its root; the recipes import from the starter beside them.
  writeFileSync(join(dir, 'package.json'), '{ "private": true }');
  const session = await Session.open(join(dir, 'recipes/video.tsx'), { scale: 0.5 });
  try {
    const findings = await runChecks(session);
    assert.equal(findings.length, 0, describe(findings));
  } finally {
    await session.close();
  }
});

for (const vertical of [false, true]) {
  test(`the Kiln template checks completely clean, ${vertical ? 'tall' : 'wide'}`, { timeout: 180_000 }, async () => {
    const dir = join(folder, `kiln-${vertical}`);
    cpSync(join(templates, 'kiln'), dir, { recursive: true });
    writeFileSync(join(dir, 'package.json'), '{ "private": true }');
    const session = await Session.open(join(dir, 'video.tsx'), { scale: 0.5, props: { vertical } });
    try {
      assert.deepEqual([session.doc.width, session.doc.height], vertical ? [1080, 1920] : [1920, 1080]);
      const findings = await runChecks(session);
      assert.equal(findings.length, 0, describe(findings));
    } finally {
      await session.close();
    }
  });
}

test('the starter renders to a video that verify.mjs accepts', { timeout: 300_000 }, async () => {
  const entry = project('print');
  const out = join(dirname(entry), 'out.mp4');
  const session = await Session.open(entry, { scale: 0.5 });
  try {
    await session.render(out);
  } finally {
    await session.close();
  }
  const check = spawnSync(process.execPath, [join(skill, 'scripts/verify.mjs'), out, '--expect-duration', '18', '--expect-size', '960x540', '--expect-fps', '30', '--json'], { encoding: 'utf8' });
  const report = JSON.parse(check.stdout);
  assert.equal(check.status, 0, check.stdout);
  assert.equal(report.video.frames, 540);
  assert.ok(report.audio, 'music and effects give the file an audio track');
  assert.ok(report.loudness.integrated > -18 && report.loudness.integrated < -10, `loudness ${report.loudness.integrated}`);
});

test('a vertical video checks clean, renders at its own size and verifies', { timeout: 300_000 }, async () => {
  const dir = join(folder, 'vertical');
  mkdirSync(dir, { recursive: true });
  cpSync(join(templates, 'directions/soft-studio/theme.ts'), join(dir, 'theme.ts'));
  cpSync(join(templates, 'directions/soft-studio/style.css'), join(dir, 'style.css'));
  writeFileSync(join(dir, 'video.tsx'), `
    import { Backdrop, Layer, Motion, Music, Scene, Sfx, Words, defineVideo } from 'kinelume';
    import { ARC, flat, theme } from './theme';
    import './style.css';
    export default defineVideo({ width: 540, height: 960, fps: 10, theme, render: () => (
      <>
        <Music style="cinematic" arc={ARC} />
        <Scene id="a" duration={2}>
          <Backdrop type="gradient" colors={flat} />
          <Layer className="page"><Words className="display" style={{ fontSize: 64, display: 'block' }} text="Latency fell by 80 percent." at={0.2} /></Layer>
          <Sfx sound="pop" at={0.3} />
        </Scene>
      </>) });`);
  const entry = join(dir, 'video.tsx');
  const session = await Session.open(entry);
  try {
    const findings = (await runChecks(session)).filter((f) => f.level === 'error');
    assert.equal(findings.length, 0, describe(findings));
    const out = join(dir, 'out.mp4');
    await session.render(out);
    const check = spawnSync(process.execPath, [join(skill, 'scripts/verify.mjs'), out, '--expect-size', '540x960', '--expect-fps', '10', '--expect-duration', '2', '--json'], { encoding: 'utf8' });
    assert.equal(check.status, 0, check.stdout);
  } finally {
    await session.close();
  }
});
