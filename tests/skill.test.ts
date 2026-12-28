// The skill's documents and scripts must stay true to the source. These tests need no browser.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, symlinkSync, unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { after, test } from 'node:test';
import * as scoreApi from '../src/score';
import { EFFECTS } from '../src/score/effects';
import { INSTRUMENTS, STYLES } from '../src/score/instruments';
import { SCALE_NAMES } from '../src/score/theory';
import * as api from '../src/index';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '..');
const skill = join(root, 'skills/kinelume');
const read = (...parts: string[]) => readFileSync(join(skill, ...parts), 'utf8');
const source = (path: string) => readFileSync(join(root, path), 'utf8');
const references = readdirSync(join(skill, 'references')).filter((f) => f.endsWith('.md'));
const corpus = [read('SKILL.md'), ...references.map((f) => read('references', f))].join('\n');
const has = (text: string, word: string) => new RegExp(`(?<![A-Za-z0-9_-])${word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![A-Za-z0-9_])`).test(text);

const folder = mkdtempSync(join(tmpdir(), 'kinelume-skill-'));
after(() => rmSync(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }));

/** Quoted members of a TypeScript union or array literal: 'a' | 'b' or ['a', 'b']. */
const literals = (text: string) => [...text.matchAll(/'([A-Za-z0-9_-]+)'/g)].map((m) => m[1]!);

test('SKILL.md has valid, well-formed front matter', () => {
  const text = read('SKILL.md');
  const match = /^---\r?\nname: (.+)\r?\ndescription: (.+)\r?\n---\r?\n/.exec(text);
  assert.ok(match, 'front matter with name and description');
  const [, name, description] = match!;
  assert.equal(name, 'kinelume');
  assert.equal(name, 'kinelume', 'the name matches the folder');
  assert.match(name!, /^[a-z0-9]+(-[a-z0-9]+)*$/);
  assert.ok(description!.length >= 300 && description!.length <= 1024, `description is ${description!.length} characters`);
  assert.ok(!/[<>]/.test(description!), 'no angle brackets in the description');
  assert.match(description!, /^This skill should be used when/);
  assert.ok(/Not for /.test(description!), 'the description says what it is not for');
});

test('SKILL.md stays lean and every file it or the references mention exists', () => {
  assert.ok(read('SKILL.md').split('\n').length <= 500);
  const missing: string[] = [];
  for (const [file, text] of [['SKILL.md', read('SKILL.md')], ...references.map((f) => [f, read('references', f)] as const)]) {
    for (const m of text.matchAll(/`((?:references|templates|scripts|evals)\/[A-Za-z0-9_./-]+)`/g)) {
      if (!existsSync(join(skill, m[1]!))) missing.push(`${file}: ${m[1]}`);
    }
  }
  assert.deepEqual(missing, []);
  for (const f of references) assert.ok(read('SKILL.md').includes(`references/${f}`), `SKILL.md points to ${f}`);
});

test('every long reference has a table of contents', () => {
  for (const f of references) {
    const lines = read('references', f).split('\n');
    if (lines.length > 60) assert.ok(lines.slice(0, 6).some((l) => /^Contents:/.test(l)), `${f} needs a Contents line`);
  }
});

test('the 3D reference covers every export of Kiln, the modeler', async () => {
  const kiln = await import('../src/kiln/index');
  const text = read('references', 'three-d.md');
  const missing = Object.keys(kiln).filter((name) => !text.includes(name));
  assert.deepEqual(missing, [], 'Kiln exports missing from references/three-d.md');
});

test('the 3D reference covers every export of the world kit', async () => {
  const world = await import('../src/world/index');
  const text = read('references', 'three-d.md');
  assert.deepEqual(Object.keys(world).filter((name) => !has(text, name)), [], 'world exports missing from references/three-d.md');
});

test('the doctor looks for browsers where KineLume does, and knows the version the skill describes', () => {
  const paths = (text: string) => [...text.matchAll(/'(\/[^']+)'/g)].map((m) => m[1]!).filter((p) => /[Cc]hrom|[Ee]dge/.test(p));
  const engine = paths(source('src/engine/browser.ts')), doctor = paths(read('scripts/doctor.mjs'));
  assert.ok(engine.length > 5);
  assert.deepEqual(engine.filter((p) => !doctor.includes(p)), [], 'missing from scripts/doctor.mjs');
  const { version } = JSON.parse(source('package.json')) as { version: string };
  const documented = /const DOCUMENTED = '([\d.]+)'/.exec(read('scripts/doctor.mjs'))![1]!;
  assert.ok(version.startsWith(`${documented}.`), `the doctor says ${documented}, the package is ${version}`);
  assert.ok(read('SKILL.md').includes(`KineLume ${documented}`));
});

test('the doctor finds KineLume in the node_modules of the project it is run from', () => {
  const project = join(folder, 'a-project');
  mkdirSync(join(project, 'videos'), { recursive: true });
  mkdirSync(join(project, 'node_modules'), { recursive: true });
  symlinkSync(root, join(project, 'node_modules', 'kinelume'), 'junction');
  const alone = join(folder, 'alone', 'kinelume');
  cpSync(skill, alone, { recursive: true });
  const out = spawnSync(process.execPath, [join(alone, 'scripts/doctor.mjs'), '--json'], { cwd: join(project, 'videos'), encoding: 'utf8', env: { ...process.env, KINELUME_HOME: '' } });
  const kinelume = (JSON.parse(out.stdout) as { checks: { name: string; detail: string }[] }).checks.find((c) => c.name === 'kinelume')!;
  assert.match(kinelume.detail, /found via node_modules/);
  unlinkSync(join(project, 'node_modules', 'kinelume'));
});

test('the API reference covers every export of the package', () => {
  const missing = Object.keys(api).filter((name) => name !== 'default' && !has(read('references', 'api.md'), name));
  assert.deepEqual(missing, [], 'exports missing from references/api.md');
});

test('the sound reference covers every export of kinelume/score', () => {
  const missing = Object.keys(scoreApi).filter((name) => !has(read('references', 'sound.md'), name));
  assert.deepEqual(missing, [], 'exports missing from references/sound.md');
});

test('every preset, transition, backdrop, particle, ease, effect, lighting, sound and music name is documented', () => {
  const timeline = source('src/shared/timeline.ts');
  const types = source('src/shared/types.ts');
  const lists: Record<string, string[]> = {
    presets: literals(/const PRESETS = \[([^\]]*)\]/.exec(timeline)![1]!),
    transitions: literals(/const TRANSITIONS = \[([^\]]*)\]/.exec(timeline)![1]!),
    backdrops: literals(/const BACKDROPS = \[([^\]]*)\]/.exec(timeline)![1]!),
    particles: literals(/const PARTICLES = \[([^\]]*)\]/.exec(timeline)![1]!),
    eases: literals(/export type EaseName =([^;]*);/.exec(source('src/shared/anim.ts'))![1]!),
    lighting: literals(/export type LightingName = ([^;]*);/.exec(types)![1]!),
    sounds: Object.keys(EFFECTS),
    instruments: Object.keys(INSTRUMENTS),
    music: [...STYLES],
    scales: SCALE_NAMES,
    effects: [...(/export interface Effects \{([^}]*)\}/.exec(types)![1]!).matchAll(/(\w+)\?:/g)].map((m) => m[1]!),
    props: literals(/export type Prop =([^;]*);/.exec(types)![1]!),
  };
  for (const [kind, names] of Object.entries(lists)) {
    assert.ok(names.length > 0, `parsed ${kind}`);
    const where = ['sounds', 'instruments', 'music', 'scales'].includes(kind) ? read('references', 'sound.md') : corpus;
    const missing = names.filter((n) => n !== 'none' && !has(where, n));
    assert.deepEqual(missing, [], `${kind} missing from the documentation`);
  }
});

test('every finding code the tool can emit has an entry in findings.md', () => {
  const codes = new Set<string>();
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir)) {
      const path = join(dir, entry);
      if (statSync(path).isDirectory()) walk(path);
      else if (/\.(ts|tsx)$/.test(entry)) for (const m of readFileSync(path, 'utf8').matchAll(/code: '([a-z0-9-]+)'/g)) codes.add(m[1]!);
    }
  };
  walk(join(root, 'src'));
  assert.ok(codes.size > 20);
  const findings = read('references', 'findings.md');
  const missing = [...codes].filter((c) => !findings.includes(`\`${c}\``));
  assert.deepEqual(missing, [], 'finding codes missing from references/findings.md');
});

test('every command and option of the command line is documented', () => {
  const cli = source('src/cli.ts');
  const commands = [...cli.matchAll(/^\s+kinelume (\w+)/gm)].map((m) => m[1]!);
  assert.ok(commands.length >= 8);
  const apiDoc = read('references', 'api.md');
  for (const c of commands) assert.ok(apiDoc.includes(`kinelume ${c} `), `command ${c}`);
  const options = [...(/const OPTIONS = \{([\s\S]*?)\n\} as const;/.exec(cli)![1]!).matchAll(/^\s+'?([a-z-]+)'?: \{/gm)].map((m) => m[1]!);
  assert.ok(options.length >= 15, `parsed ${options.length} options`);
  const exempt = new Set(['help', 'version', 'out']);
  for (const o of options.filter((o) => !exempt.has(o))) assert.ok(has(apiDoc + read('references', 'delivery.md'), `--${o}`), `option --${o}`);
});

test('the templates are all there and each direction fits the starter', () => {
  for (const f of ['video.tsx', 'theme.ts', 'style.css']) assert.ok(existsSync(join(skill, 'templates/starter', f)), `starter/${f}`);
  for (const f of ['recipes.tsx', 'recipes.css', 'video.tsx']) assert.ok(existsSync(join(skill, 'templates/recipes', f)), `recipes/${f}`);
  for (const f of ['video.tsx', 'style.css', 'models/mug.ts', 'worlds/stage.ts']) assert.ok(existsSync(join(skill, 'templates/kiln', f)), `kiln/${f}`);
  const names = readdirSync(join(skill, 'templates/directions'));
  assert.deepEqual(names.sort(), ['mono-night', 'poster', 'print', 'soft-studio']);
  const starter = read('templates/starter/video.tsx');
  const classes = [...new Set([...starter.matchAll(/className="([^"]+)"/g)].flatMap((m) => m[1]!.split(/\s+/)))];
  for (const name of names) {
    const theme = read('templates/directions', name, 'theme.ts');
    for (const exported of ['theme', 'flat', 'ARC']) assert.match(theme, new RegExp(`export const ${exported}\\b`), `${name} exports ${exported}`);
    const css = read('templates/directions', name, 'style.css');
    for (const c of classes) assert.ok(css.includes(`.${c}`), `${name} styles .${c}`);
    assert.ok(css.includes('--on-accent'), `${name} sets --on-accent`);
  }
  // The starter ships as the print direction.
  assert.equal(read('templates/starter/theme.ts').replace(/^\/\/.*\n/, ''), read('templates/directions/print/theme.ts').replace(/^\/\/.*\n/, ''));
  assert.equal(read('templates/starter/style.css'), read('templates/directions/print/style.css'));
});

test('evals are well-formed', () => {
  const evals = JSON.parse(read('evals/evals.json')) as { skill_name: string; evals: { id: number; prompt: string; expected_output: string }[] };
  assert.equal(evals.skill_name, 'kinelume');
  assert.ok(evals.evals.length >= 3 && evals.evals.every((e) => e.prompt.length > 80 && e.expected_output.length > 80));
  const triggers = JSON.parse(read('evals/trigger-queries.json')) as { query: string; should_trigger: boolean }[];
  assert.ok(triggers.some((t) => t.should_trigger) && triggers.some((t) => !t.should_trigger));
});

test('doctor reports a ready machine in JSON', () => {
  const out = spawnSync(process.execPath, [join(skill, 'scripts/doctor.mjs'), '--json'], { encoding: 'utf8', env: { ...process.env, KINELUME_HOME: '' } });
  const report = JSON.parse(out.stdout);
  assert.equal(report.ok, true, out.stdout);
  assert.ok(report.command.includes('kinelume.mjs'));
  assert.ok(report.checks.some((c: { name: string }) => c.name === 'ffmpeg: h264_metadata'));
});

test('verify finds the problems a viewer would notice', () => {
  const make = (name: string, input: string[], extra: string[]) => {
    execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=size=320x180:rate=10:duration=2', ...input, '-c:v', 'libx264', ...extra, join(folder, name)]);
    return join(folder, name);
  };
  const run = (file: string, ...args: string[]) => spawnSync(process.execPath, [join(skill, 'scripts/verify.mjs'), file, ...args, '--json'], { encoding: 'utf8' });
  const tone = ['-f', 'lavfi', '-i', 'sine=frequency=440:duration=2'];
  const good = make('good.mp4', tone, ['-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest']);
  assert.equal(run(good, '--expect-duration', '2', '--expect-size', '320x180').status, 0);
  assert.equal(run(good, '--expect-duration', '5').status, 1, 'a wrong duration fails');
  const short = make('short.mp4', ['-f', 'lavfi', '-i', 'sine=frequency=440:duration=1'], ['-pix_fmt', 'yuv420p', '-c:a', 'aac']);
  assert.equal(run(short).status, 1, 'audio that ends early fails');
  const silent = make('silent.mp4', ['-f', 'lavfi', '-i', 'anullsrc=duration=2'], ['-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest']);
  assert.equal(run(silent).status, 1, 'a silent soundtrack fails');
  const quiet = make('mute.mp4', [], ['-pix_fmt', 'yuv420p']);
  const noAudio = JSON.parse(run(quiet).stdout);
  assert.ok(noAudio.problems.some((p: { code: string }) => p.code === 'no-audio') && noAudio.ok === true, 'no audio is a warning');
  assert.equal(JSON.parse(run(quiet, '--silent-ok').stdout).problems.length, 0);
  const full = make('full.mp4', tone, ['-pix_fmt', 'yuvj420p', '-c:a', 'aac', '-shortest']);
  const shared = JSON.parse(run(full, '--share', join(folder, 'full-share.mp4')).stdout);
  assert.ok(shared.problems.some((p: { code: string }) => p.code === 'full-range'));
  assert.equal(shared.share.frames, 20);
  const probe = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=pix_fmt,color_range,color_space', '-of', 'json', join(folder, 'full-share.mp4')]).toString());
  assert.deepEqual(probe.streams[0], { pix_fmt: 'yuv420p', color_space: 'bt709', color_range: 'tv' });
});

test('install copies the skill, remembers the KineLume folder, and refuses to overwrite by accident', () => {
  const target = join(folder, 'agent-skills');
  mkdirSync(target, { recursive: true });
  const install = (...args: string[]) => spawnSync(process.execPath, [join(skill, 'scripts/install.mjs'), '--target', target, ...args], { encoding: 'utf8', env: { ...process.env, KINELUME_HOME: '' } });
  assert.equal(install().status, 0);
  const copy = join(target, 'kinelume');
  for (const f of ['SKILL.md', 'references/api.md', 'scripts/verify.mjs', 'templates/starter/video.tsx']) assert.ok(existsSync(join(copy, f)), f);
  assert.equal(readFileSync(join(copy, '.kinelume-home'), 'utf8').trim(), root);
  assert.equal(install().status, 1, 'a second install without --force is refused');
  assert.equal(install('--force').status, 0);
  const doctor = spawnSync(process.execPath, [join(copy, 'scripts/doctor.mjs'), '--json'], { encoding: 'utf8', env: { ...process.env, KINELUME_HOME: '' } });
  assert.equal(JSON.parse(doctor.stdout).ok, true, 'the installed copy finds KineLume through .kinelume-home');
});
