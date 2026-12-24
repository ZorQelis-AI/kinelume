#!/usr/bin/env node
// Copies this skill into an agent's skills folder and remembers where KineLume lives.
//
//   node install.mjs                         into ~/.claude/skills/kinelume (Claude Code, all projects)
//   node install.mjs --project               into ./.claude/skills/kinelume (this project only)
//   node install.mjs --target <skills-dir>   into <skills-dir>/kinelume (any agent that reads SKILL.md folders)
//   node install.mjs --force                 replace an existing copy
//   node install.mjs --home <folder>         the KineLume folder to remember (default: found automatically)
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const args = process.argv.slice(2);
const option = (name) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : undefined; };
const skillDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');

const isHome = (dir) => {
  try { return !!dir && existsSync(join(dir, 'bin', 'kinelume.mjs')) && JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')).name === 'kinelume'; } catch { return false; }
};
const remembered = existsSync(join(skillDir, '.kinelume-home')) ? readFileSync(join(skillDir, '.kinelume-home'), 'utf8').trim() : '';
const home = [option('home'), process.env.KINELUME_HOME, remembered, resolve(skillDir, '..', '..')].find(isHome);

const skills = option('target') ? resolve(option('target')) : args.includes('--project') ? resolve('.claude', 'skills') : join(homedir(), '.claude', 'skills');
const destination = join(skills, 'kinelume');
if (destination === skillDir) {
  console.log('This skill is already installed there.');
  process.exit(0);
}
if (existsSync(destination)) {
  if (!args.includes('--force')) {
    console.error(`${destination} already exists. Run again with --force to replace it.`);
    process.exit(1);
  }
  rmSync(destination, { recursive: true, force: true });
}
mkdirSync(skills, { recursive: true });
// What is left out is told by its place in the skill: installed from npm, all of KineLume is inside a node_modules folder.
cpSync(skillDir, destination, { recursive: true, filter: (from) => !/(^|[\\/])(\.kinelume|node_modules|out)([\\/]|$)/.test(relative(skillDir, from)) && !from.endsWith('.kinelume-home') });
if (home) writeFileSync(join(destination, '.kinelume-home'), `${home}\n`);
console.log(`Installed: ${destination}`);
console.log(home ? `KineLume folder remembered: ${home}` : 'KineLume folder not found: set KINELUME_HOME to the folder that contains bin/kinelume.mjs before using the skill.');
console.log(`Check the machine:  node "${join(destination, 'scripts', 'doctor.mjs')}"`);
