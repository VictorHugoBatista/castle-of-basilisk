#!/usr/bin/env node
// Sobe a versao semver do Castle of Basilisk (major/minor/patch).
// Uso: node .opencode/skills/bump-version/scripts/bump-version.mjs <nivel> [--dry-run] [--root <dir>]
// Escreve Cargo.toml e a entrada do proprio pacote no Cargo.lock. Zero deps.

import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const NAME = 'castle_of_basilisk';
const LEVELS = ['major', 'minor', 'patch'];
const SEMVER = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;

function die(msg) {
  console.error(`bump-version: ${msg}`);
  process.exit(1);
}

const args = process.argv.slice(2);
let level = null;
let dry = false;
let root = null;
for (let i = 0; i < args.length; i++) {
  const a = args[i];
  if (a === '--dry-run') dry = true;
  else if (a === '--root') {
    root = args[++i];
    if (!root) die('--root precisa de um diretorio');
  } else if (a.startsWith('-')) die(`flag desconhecida: ${a}`);
  else if (level) die(`nivel sobrando: ${a}`);
  else level = a;
}
if (!level) die('falta o nivel: major, minor ou patch');
if (!LEVELS.includes(level)) die(`nivel "${level}" nao existe; use major, minor ou patch`);

const dir = root ? resolve(root) : fileURLToPath(new URL('../../../../', import.meta.url));
const tomlPath = join(dir, 'Cargo.toml');
const lockPath = join(dir, 'Cargo.lock');

let toml;
let lock;
try {
  toml = readFileSync(tomlPath, 'utf8');
} catch {
  die(`nao achei ${tomlPath}`);
}
try {
  lock = readFileSync(lockPath, 'utf8');
} catch {
  die(`nao achei ${lockPath}`);
}
if (!new RegExp(`^name = "${NAME}"$`, 'm').test(toml)) {
  die(`Cargo.toml de ${dir} nao e o do ${NAME}`);
}

const lines = toml.split('\n');
const pstart = lines.indexOf('[package]');
if (pstart < 0) die('Cargo.toml sem secao [package]');
let pend = pstart + 1;
while (pend < lines.length && !/^\[/.test(lines[pend])) pend++;
const vline = lines.findIndex((l, i) => i > pstart && i < pend && /^version = "[^"]+"$/.test(l));
if (vline < 0) die('secao [package] sem version = "x.y.z"');

const cur = /^version = "([^"]+)"$/.exec(lines[vline])[1];
const m = SEMVER.exec(cur);
if (!m) die(`versao "${cur}" nao e x.y.z estavel; prerelease/build exigem decisao manual`);
const [maj, min, pat] = m.slice(1).map(Number);
const next = level === 'major' ? `${maj + 1}.0.0`
  : level === 'minor' ? `${maj}.${min + 1}.0`
  : `${maj}.${min}.${pat + 1}`;

lines[vline] = `version = "${next}"`;
const newToml = lines.join('\n');

const lockRe = new RegExp(`(\\[\\[package\\]\\]\\nname = "${NAME}"\\nversion = ")[^"]+(")`);
if (!lockRe.test(lock)) die(`Cargo.lock sem a entrada ${NAME}/version`);
const newLock = lock.replace(lockRe, `$1${next}$2`);

if (dry) {
  console.log(`dry-run ${level}: ${cur} -> ${next}`);
  console.log('nada escrito.');
} else {
  writeFileSync(tomlPath, newToml);
  writeFileSync(lockPath, newLock);
  console.log(`bump ${level}: ${cur} -> ${next}`);
  console.log('agora: ./build.sh && node scripts/smoke.mjs');
}
