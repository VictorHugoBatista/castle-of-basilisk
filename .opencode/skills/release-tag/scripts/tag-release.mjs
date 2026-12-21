#!/usr/bin/env node
// Cria e envia a tag anotada da versao no commit de origin/<branch>.
// Uso: node .opencode/skills/release-tag/scripts/tag-release.mjs [--tag vX.Y.Z] [--branch master] [--remote origin] [--dry-run] [--root <dir>]
// Nunca move, sobrescreve ou apaga tag. Zero deps.

import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';

const NAME = 'castle_of_basilisk';
const TAG_RE = /^v(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
const SEMVER = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;

function die(msg) {
  console.error(`tag-release: ${msg}`);
  process.exit(1);
}

function run(args, cwd) {
  const r = spawnSync('git', args, { cwd, encoding: 'utf8' });
  return {
    ok: r.status === 0,
    out: (r.stdout || '').trim(),
    err: (r.stderr || '').trim(),
  };
}

function must(args, cwd) {
  const r = run(args, cwd);
  if (!r.ok) die(`git ${args.join(' ')} falhou: ${r.err || r.out}`);
  return r.out;
}

const args = process.argv.slice(2);
let tagArg = null;
let branch = 'master';
let remote = 'origin';
let dry = false;
let root = null;
for (let i = 0; i < args.length; i++) {
  const a = args[i];
  if (a === '--dry-run') dry = true;
  else if (a === '--tag' || a === '--branch' || a === '--remote' || a === '--root') {
    const v = args[++i];
    if (!v) die(`${a} precisa de um valor`);
    if (a === '--tag') tagArg = v;
    else if (a === '--branch') branch = v;
    else if (a === '--remote') remote = v;
    else root = v;
  } else if (a.startsWith('-')) die(`flag desconhecida: ${a}`);
  else die(`argumento sobrando: ${a}`);
}

const dir = resolve(root || process.cwd());
if (must(['rev-parse', '--is-inside-work-tree'], dir) !== 'true') {
  die(`${dir} nao e um repo git`);
}

// a tag nasce no commit que esta na main do remoto, nao no HEAD
must(['fetch', remote, branch], dir);
const sha = must(['rev-parse', `${remote}/${branch}`], dir);

// a versao vem do Cargo.toml DAQUELE commit: tag e main nao podem divergir
const toml = must(['show', `${sha}:Cargo.toml`], dir);
if (!new RegExp(`^name = "${NAME}"$`, 'm').test(toml)) {
  die(`Cargo.toml de ${remote}/${branch} nao e o do ${NAME}`);
}
const lines = toml.split('\n');
const pstart = lines.indexOf('[package]');
if (pstart < 0) die('Cargo.toml da main sem secao [package]');
let pend = pstart + 1;
while (pend < lines.length && !/^\[/.test(lines[pend])) pend++;
const vline = lines.findIndex((l, i) => i > pstart && i < pend && /^version = "[^"]+"$/.test(l));
if (vline < 0) die('secao [package] da main sem version = "x.y.z"');

const version = /^version = "([^"]+)"$/.exec(lines[vline])[1];
if (!SEMVER.test(version)) {
  die(`versao "${version}" em ${remote}/${branch} nao e x.y.z estavel; tag manual`);
}

const tag = tagArg || `v${version}`;
if (!TAG_RE.test(tag)) die(`tag "${tag}" nao e vX.Y.Z`);
if (tag !== `v${version}`) {
  die(`tag ${tag} nao bate com a versao ${version} em ${remote}/${branch}; mergeie o bump antes`);
}

if (run(['show-ref', '--tags', '--verify', '--quiet', `refs/tags/${tag}`], dir).ok) {
  die(`tag ${tag} ja existe no local; nao movo tag`);
}
if (must(['ls-remote', '--tags', remote, `refs/tags/${tag}`], dir) !== '') {
  die(`tag ${tag} ja existe em ${remote}; nao movo tag`);
}

console.log(`tag ${tag} -> ${sha.slice(0, 7)} (${remote}/${branch}, Cargo.toml ${version})`);
if (dry) {
  console.log('dry-run: nada criado nem enviado.');
  process.exit(0);
}

must(['tag', '-a', tag, sha, '-m', tag], dir);
if (must(['rev-parse', `${tag}^{commit}`], dir) !== sha) {
  run(['tag', '-d', tag], dir);
  die(`a tag local nao aponta para ${sha.slice(0, 7)}`);
}
const push = run(['push', remote, `refs/tags/${tag}`], dir);
if (!push.ok) {
  run(['tag', '-d', tag], dir);
  die(`push falhou; tag local removida: ${push.err || push.out}`);
}
if (must(['ls-remote', '--tags', remote, `refs/tags/${tag}`], dir) === '') {
  die(`tag ${tag} nao apareceu em ${remote}`);
}
console.log(`tag ${tag} publicada em ${remote} -> ${sha.slice(0, 7)}`);
