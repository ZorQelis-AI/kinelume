#!/usr/bin/env node
// Checks that this machine can render KineLume videos and prints the command to run them.
//
//   node doctor.mjs            human-readable report
//   node doctor.mjs --json     the same as JSON
//   node doctor.mjs --smoke    also opens the starter video (about 10 s) to prove the whole chain works
//
// Exit code: 0 when every required piece is present, 1 otherwise. Needs only Node and (for the checks) FFmpeg.
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { platform, tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const skillDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const wantJson = process.argv.includes('--json');
const wantSmoke = process.argv.includes('--smoke');
const checks = [];
/** The KineLume version these instructions were written for. */
const DOCUMENTED = '0.4';
const add = (name, level, detail, fix) => checks.push({ name, level, detail, ...(fix ? { fix } : {}) });

const run = (command, args, options = {}) => {
  const out = spawnSync(command, args, { encoding: 'utf8', timeout: 60_000, maxBuffer: 1 << 26, windowsHide: true, ...options });
  return { ok: out.status === 0 && !out.error, stdout: out.stdout ?? '', stderr: out.stderr ?? '', error: out.error };
};

// ---- Node ----
const major = Number(process.versions.node.split('.')[0]);
major >= 22
  ? add('node', 'ok', `Node ${process.versions.node}`)
  : add('node', 'error', `Node ${process.versions.node} is too old`, 'Install Node 22 or newer, or run this with a newer node (a copy ships inside Playwright and most editors).');

// ---- where KineLume lives ----
const isHome = (dir) => {
  try {
    return !!dir && existsSync(join(dir, 'bin', 'kinelume.mjs')) && JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')).name === 'kinelume';
  } catch {
    return false;
  }
};
/** A folder and every folder above it. */
const above = (dir) => (dirname(dir) === dir ? [dir] : [dir, ...above(dirname(dir))]);
function findHome() {
  const remembered = existsSync(join(skillDir, '.kinelume-home')) ? readFileSync(join(skillDir, '.kinelume-home'), 'utf8').trim() : '';
  const candidates = [
    ['KINELUME_HOME', process.env.KINELUME_HOME],
    ['.kinelume-home', remembered],
    ['next to the skill', resolve(skillDir, '..', '..')],
    // A project that has KineLume as a dependency: its node_modules, from the current folder upwards.
    ...above(process.cwd()).map((dir) => ['node_modules', join(dir, 'node_modules', 'kinelume')]),
  ];
  for (const [how, dir] of candidates) if (isHome(dir)) return { dir: resolve(dir), how };
  return null;
}
const home = findHome();
let command = null;
if (home) {
  command = `node "${join(home.dir, 'bin', 'kinelume.mjs')}"`;
  const { version } = JSON.parse(readFileSync(join(home.dir, 'package.json'), 'utf8'));
  add('kinelume', 'ok', `${version}, ${home.dir} (found via ${home.how})`);
  if (!version.startsWith(`${DOCUMENTED}.`)) add('version', 'warn', `this skill describes KineLume ${DOCUMENTED}, and ${version} is installed`, 'Some commands or components may differ; use the skill that came with the installed version (its skills/kinelume folder).');
  // Dependencies may sit in KineLume's own node_modules or, when npm hoisted them, in any folder above it.
  const installed = (name) => {
    for (let dir = home.dir; ; dir = dirname(dir)) {
      if (existsSync(join(dir, 'node_modules', name, 'package.json'))) return true;
      if (dirname(dir) === dir) return false;
    }
  };
  const missing = ['esbuild', 'puppeteer-core', 'three', 'react', 'manifold-3d', 'opentype.js'].filter((name) => !installed(name));
  missing.length
    ? add('dependencies', 'error', `not installed: ${missing.join(', ')}`, `Run "pnpm install" (or "npm install") in ${home.dir}.`)
    : add('dependencies', 'ok', 'installed');
} else {
  const onPath = run(platform() === 'win32' ? 'where' : 'which', ['kinelume']);
  if (onPath.ok) {
    command = 'kinelume';
    add('kinelume', 'ok', `"kinelume" is on the PATH (${onPath.stdout.split(/\r?\n/)[0]})`);
  } else {
    add('kinelume', 'error', 'the KineLume folder was not found', 'Set KINELUME_HOME to the folder that contains bin/kinelume.mjs, or run install.mjs from inside that folder.');
  }
}

// ---- browser ----
const env = process.env;
const browsers = [
  env.KINELUME_BROWSER,
  env.PROGRAMFILES && `${env.PROGRAMFILES}\\Google\\Chrome\\Application\\chrome.exe`,
  env['PROGRAMFILES(X86)'] && `${env['PROGRAMFILES(X86)']}\\Google\\Chrome\\Application\\chrome.exe`,
  env.LOCALAPPDATA && `${env.LOCALAPPDATA}\\Google\\Chrome\\Application\\chrome.exe`,
  env['PROGRAMFILES(X86)'] && `${env['PROGRAMFILES(X86)']}\\Microsoft\\Edge\\Application\\msedge.exe`,
  env.PROGRAMFILES && `${env.PROGRAMFILES}\\Microsoft\\Edge\\Application\\msedge.exe`,
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Chromium.app/Contents/MacOS/Chromium',
  '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
  '/usr/bin/google-chrome',
  '/usr/bin/google-chrome-stable',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
  '/snap/bin/chromium',
  '/usr/bin/microsoft-edge',
];
const browser = browsers.find((path) => path && existsSync(path));
browser
  ? add('browser', 'ok', browser)
  : add('browser', 'error', 'no Chrome or Edge found', 'Install Chrome or Edge, or set KINELUME_BROWSER to the executable.');

// ---- FFmpeg ----
const ffmpeg = run('ffmpeg', ['-hide_banner', '-version']);
if (!ffmpeg.ok) {
  add('ffmpeg', 'error', 'ffmpeg is not on the PATH', 'Install FFmpeg and put its bin folder on the PATH.');
} else {
  add('ffmpeg', 'ok', ffmpeg.stdout.split(/\r?\n/)[0]);
  const probe = run('ffprobe', ['-hide_banner', '-version']);
  probe.ok ? add('ffprobe', 'ok', probe.stdout.split(/\r?\n/)[0]) : add('ffprobe', 'error', 'ffprobe is not on the PATH', 'It ships with FFmpeg; put the same bin folder on the PATH.');
  // Rendering tags the video with h264_metadata and matches loudness with ebur128 and alimiter; a build without them fails late.
  const bsfs = run('ffmpeg', ['-hide_banner', '-bsfs']).stdout;
  /\bh264_metadata\b/.test(bsfs)
    ? add('ffmpeg: h264_metadata', 'ok', 'present')
    : add('ffmpeg: h264_metadata', 'error', 'this FFmpeg build lacks the h264_metadata filter', 'Install a full FFmpeg build (not a minimal one).');
  const filters = run('ffmpeg', ['-hide_banner', '-filters']).stdout;
  /\bebur128\b/.test(filters) && /\balimiter\b/.test(filters)
    ? add('ffmpeg: loudness filters', 'ok', 'present')
    : add('ffmpeg: loudness filters', 'warn', 'this FFmpeg build lacks ebur128 or alimiter, so soundtracks will not be level-matched', 'Install a full FFmpeg build.');
  const encoders = run('ffmpeg', ['-hide_banner', '-encoders']).stdout;
  const software = /\blibx264\b/.test(encoders);
  add('ffmpeg: H.264 encoder', software ? 'ok' : 'warn', software ? 'libx264 available (used by --encoder ffmpeg and for share copies)' : 'no libx264; share copies and --encoder ffmpeg may fail', software ? undefined : 'Install an FFmpeg build with libx264.');
}

// ---- smoke test ----
let smoke = null;
if (wantSmoke && command && checks.every((c) => c.level !== 'error')) {
  const starter = join(skillDir, 'templates', 'starter', 'video.tsx');
  if (!existsSync(starter)) {
    add('smoke test', 'warn', 'templates/starter/video.tsx is missing, so the smoke test was skipped');
  } else {
    const parts = home ? [process.execPath, join(home.dir, 'bin', 'kinelume.mjs')] : ['kinelume'];
    // Work on a copy in the temp folder: opening a project writes a cache beside it, and this folder must stay clean.
    const scratch = mkdtempSync(join(tmpdir(), 'kinelume-doctor-'));
    cpSync(dirname(starter), scratch, { recursive: true, filter: (from) => !/[\\/](\.kinelume|out)([\\/]|$)/.test(from) });
    const result = run(parts[0], [...parts.slice(1), 'info', join(scratch, 'video.tsx'), '--json'], { timeout: 180_000 });
    rmSync(scratch, { recursive: true, force: true });
    try {
      const info = JSON.parse(result.stdout.slice(result.stdout.indexOf('{')));
      smoke = { gpu: info.gpu, encoder: info.encoder, duration: info.duration };
      add('smoke test', 'ok', `opened the starter video; encoder: ${info.encoder}; GPU: ${info.gpu || 'unknown'}`);
      if (info.encoder === 'ffmpeg') add('encoder', 'warn', 'the browser cannot encode H.264 here, so FFmpeg will encode (slower, more CPU)');
    } catch {
      add('smoke test', 'error', `could not open the starter video: ${(result.stderr || result.stdout).trim().split(/\r?\n/).slice(-3).join(' ').slice(0, 300)}`);
    }
  }
}

const ok = checks.every((c) => c.level !== 'error');
if (wantJson) {
  console.log(JSON.stringify({ ok, node: process.execPath, command, home: home?.dir ?? null, skill: skillDir, checks, smoke }, null, 2));
} else {
  const mark = { ok: '[ok]  ', warn: '[warn]', error: '[FAIL]' };
  for (const c of checks) console.log(`${mark[c.level]} ${c.name.padEnd(22)} ${c.detail}${c.fix ? `\n       fix: ${c.fix}` : ''}`);
  console.log(ok ? `\nReady. Run KineLume with:\n  ${command}\nFor example:  ${command} check video.tsx` : '\nNot ready: fix the [FAIL] lines above, then run this again.');
}
process.exit(ok ? 0 : 1);
