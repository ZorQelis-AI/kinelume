#!/usr/bin/env node
// Compares two KineLume checkouts on the benchmark scenes: wall time from command to finished file, fastest and
// median of N interleaved runs (A, B, A, B...), so background load on the machine affects both alike.
//
//   node bench/versus.mjs <checkout A> <checkout B> [--runs 5] [--scenes cards,live] [--extra "--no-check"]
//
// Each checkout is a KineLume folder with bin/kinelume.mjs. Writes bench/out/versus-<time>.jsonl and prints a table.
import { spawnSync } from 'node:child_process';
import { appendFileSync, mkdirSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const option = (name, fallback) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : fallback; };
const [a, b] = args.filter((x, i) => !x.startsWith('--') && !args[i - 1]?.startsWith('--')).map((p) => resolve(p));
if (!a || !b) {
  console.log('Usage: node bench/versus.mjs <checkout A> <checkout B> [--runs 5] [--scenes cards,live] [--extra "--no-check"]');
  process.exit(1);
}
const runs = Number(option('runs', '5'));
const scenes = option('scenes', 'cards,live').split(',');
const extra = option('extra', '--no-check').split(' ').filter(Boolean);
const out = join(here, 'out');
mkdirSync(out, { recursive: true });
const log = join(out, `versus-${new Date().toISOString().replace(/[:.]/g, '-')}.jsonl`);
const scratch = join(tmpdir(), `kinelume-versus-${process.pid}`);
mkdirSync(scratch, { recursive: true });

const results = {};
for (let run = 0; run < runs; run++) {
  for (const scene of scenes) {
    for (const [label, checkout] of [['A', a], ['B', b]]) {
      const file = join(scratch, `${label}-${scene}.mp4`);
      rmSync(file, { force: true });
      const started = performance.now();
      const done = spawnSync(process.execPath, [join(checkout, 'bin', 'kinelume.mjs'), 'render', join(here, 'kinelume', `${scene}.tsx`), '-o', file, '--no-cache', ...extra], { encoding: 'utf8' });
      const seconds = (performance.now() - started) / 1000;
      const ok = done.status === 0;
      const row = { run, scene, label, checkout, seconds, ok, bytes: ok ? statSync(file).size : 0, tail: ok ? undefined : (done.stderr || done.stdout).slice(-300) };
      appendFileSync(log, `${JSON.stringify(row)}\n`);
      (results[`${scene} ${label}`] ??= []).push(ok ? seconds : NaN);
      console.log(`${scene.padEnd(6)} ${label} run ${run + 1}: ${ok ? `${seconds.toFixed(1)} s, ${(row.bytes / 1048576).toFixed(1)} MB` : `FAILED ${row.tail}`}`);
    }
  }
}
rmSync(scratch, { recursive: true, force: true });

const median = (xs) => { const s = [...xs].sort((x, y) => x - y); return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2; };
console.log(`\nA = ${a}\nB = ${b}\n${runs} runs each, interleaved; extra options: ${extra.join(' ') || '(none)'}\n`);
console.log('scene   which  fastest  median');
for (const [key, times] of Object.entries(results)) {
  const good = times.filter((t) => !Number.isNaN(t));
  console.log(`${key.padEnd(14)} ${good.length ? Math.min(...good).toFixed(1).padStart(6) : '  -   '} s ${good.length ? median(good).toFixed(1).padStart(6) : '  -   '} s${good.length < times.length ? `  (${times.length - good.length} failed)` : ''}`);
}
console.log(`\nRaw rows: ${log}`);
