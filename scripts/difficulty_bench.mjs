// Bancada da RAMPA por fase: mede a travessia de cada fase (a IDA, do
// primeiro andar ate o fim dela) e a VOLTA com a coroa (do ultimo andar do
// tema ate sair dele), com o MESMO bot da winrate_bench (corredor que evita
// o cone dela). E relatorio, nao gate: a rampa se le nas linhas, e a bancada
// nao reprova fase nenhuma — o dono decide o alvo.
//
// Uso: node scripts/difficulty_bench.mjs [n] [wasm=path] [bag=0,4] [wpn=1]
//   [arm=0] [seed0=1001] [cap=4000]
//
// Fases (primeiro/ultimo andar e a meta):
//   castelo   1  -> 2            volta 1 -> portao
//   masmorra  2  -> 4            volta 3 -> 1
//   canais    4  -> 6            volta 5 -> 3
//   bocarra   6  -> coroa (8)    volta 8 -> 5
//
// `bag` importa: os Cova da masmorra so atacam com a sacola cheia (ou alarme),
// entao bag=0 mede um ladrao de maos vazias e bag=4 o que ja saqueou. As
// mesmas seeds em todas as celulas: a comparacao entre fases e pareada.
//
// wasm=path mede uma build especifica (a anterior x a atual); sem ele, usa o
// wasm do repo.

import { readFileSync } from 'node:fs';

const argv = process.argv.slice(2);
const AXES = { bag: [0, 4], wpn: [1], arm: [0], seed0: [1001], cap: [4000] };
let N = 80;
let wasmPath = new URL('../web/wasm/castle_of_basilisk.wasm', import.meta.url);
for (const a of argv) {
  const m = /^([a-z0-9]+)=(.*)$/.exec(a);
  if (!m) { N = Number(a) || N; continue; }
  if (m[1] === 'wasm') { wasmPath = m[2]; continue; }
  if (!(m[1] in AXES)) throw new Error(`eixo desconhecido: ${m[1]} (válidos: ${Object.keys(AXES).join(', ')}, wasm)`);
  AXES[m[1]] = m[2].split(',').map(Number);
  if (AXES[m[1]].some((v) => !Number.isFinite(v))) throw new Error(`valor não numérico em ${a}`);
}

const bytes = readFileSync(wasmPath);
const { instance } = await WebAssembly.instantiate(bytes, {});
const w = instance.exports;
w.pfb_init();

// stats: 0 estado · 1 motivo da morte · 2 andar · 3/4 jogador · 5/6 cabeça
// dela · 7 estado dela · 8 coroa · 16/17 W/H · 22 sacola · 25/26 arma/armadura
const stats = new Uint8Array(w.memory.buffer, w.pfb_stats_ptr(), 48);
let W = 56, H = 32;
let map = null;
function ensureViews() {
  const key = stats[16] | (stats[17] << 8) | (stats[2] << 16);
  if (map && key === ensureViews.k) return;
  ensureViews.k = key;
  W = stats[16]; H = stats[17];
  map = new Uint8Array(w.memory.buffer, w.pfb_debug_map_ptr(), W * H);
}
ensureViews();

// o mesmo piso pisavel da winrate_bench (o espelho do smoke)
const pass = (i) => [0x2E, 0x2C, 0x3E, 0x3C, 0x2B, 0xA7, 0x3D, 0xA5, 0xB6, 0x25].includes(map[i]);
const dirtyPass = (i) => pass(i) || map[i] === 0xA2 || map[i] === 0xA4 || map[i] === 0x2A
  || map[i] === 0x21 || map[i] === 0x5D || map[i] === 0xAA || map[i] === 0x3F;
const findTile = (t) => { for (let i = 0; i < W * H; i++) if (map[i] === t) return i; return -1; };

const STRIDE = 24;
let npcV = null;
function npcViews() {
  if (!npcV || npcV.buffer !== w.memory.buffer) npcV = new Uint8Array(w.memory.buffer, w.pfb_debug_npc_ptr(), 16 * STRIDE);
  return npcV;
}
function npcAt(x, y) {
  const v = npcViews();
  for (let i = 0; i < 16; i++) if (v[i * STRIDE] === 1 && v[i * STRIDE + 2] === x && v[i * STRIDE + 3] === y) return true;
  return false;
}

let dangerMemo = null;
function danger(x, y) {
  const i = y * W + x;
  if (dangerMemo[i] === undefined) {
    const p = w.pfb_debug_probe(x, y);
    dangerMemo[i] = ((p & 2) !== 0 && (p >> 2) <= 9) || (p >> 2) <= 3;
  }
  return dangerMemo[i];
}
function bfsRoute(target, avoid, dirty) {
  const ok = dirty ? dirtyPass : pass;
  const start = stats[3] + stats[4] * W;
  if (!ok(target)) return null;
  const prev = new Int32Array(W * H).fill(-1);
  const q = [start];
  prev[start] = start;
  let reached = false;
  for (let qh = 0; qh < q.length && !reached; qh++) {
    const c = q[qh];
    if (c === target) { reached = true; break; }
    const cx = c % W, cy = (c / W) | 0;
    for (const [nx, ny] of [[cx + 1, cy], [cx - 1, cy], [cx, cy + 1], [cx, cy - 1]]) {
      if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
      const ni = ny * W + nx;
      if (prev[ni] !== -1 || !ok(ni)) continue;
      if (avoid && danger(nx, ny)) continue;
      prev[ni] = c;
      q.push(ni);
    }
  }
  if (!reached) return null;
  const cellsR = [];
  let c = target;
  while (c !== start) { cellsR.push(c); c = prev[c]; }
  return cellsR.reverse();
}
const dirBit = (d) => { if (d.dy < 0) return 1; if (d.dy > 0) return 2; if (d.dx < 0) return 4; if (d.dx > 0) return 8; return 0; };
const dirTo = (from, to) => dirBit({ dx: (to % W) - (from % W), dy: ((to / W) | 0) - ((from / W) | 0) });
let fleeAxisWasX = null;
function dodge() {
  const bx = stats[5], by = stats[6], px = stats[3], py = stats[4];
  const dxs = px - bx, dys = py - by;
  const sx = dxs === 0 ? 0 : Math.sign(dxs);
  const sy = dys === 0 ? 0 : Math.sign(dys);
  const prefX = fleeAxisWasX === null ? Math.abs(dxs) >= Math.abs(dys) : fleeAxisWasX;
  const walk = (dx, dy) => {
    const nx = px + dx, ny = py + dy;
    if (nx < 0 || ny < 0 || nx >= W || ny >= H) return false;
    return pass(ny * W + nx);
  };
  const opts = [];
  if (sx !== 0) opts.push([sx, 0]);
  if (sy !== 0) opts.push([0, sy]);
  if (sx === 0) { opts.push([1, 0]); opts.push([-1, 0]); }
  if (sy === 0) { opts.push([0, 1]); opts.push([0, -1]); }
  if (prefX) opts.reverse();
  for (const [dx, dy] of opts) if (walk(dx, dy)) { fleeAxisWasX = dy === 0; return { dx, dy }; }
  return null;
}

// (id, primeiro andar da ida, ultimo da ida, meta da volta, andar do '§')
const PHASES = [
  { id: 'castelo',  down: 1, downStop: 1, up: 1, upStop: 1 },
  { id: 'masmorra', down: 2, downStop: 3, up: 3, upStop: 2 },
  { id: 'canais',   down: 4, downStop: 5, up: 5, upStop: 4 },
  { id: 'bocarra',  down: 6, downStop: 9, up: 8, upStop: 6 }, // downStop 9 = coroa
];

const SEED = (g, c) => (c.seed0 | 1) + g * 7918;
const med = (a) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[s.length >> 1] : 0; };

console.log(`# ${wasmPath}`);
console.log('# fase direcao bag | win/N dead stall noRota | steps_med | mortes');
for (const bag of AXES.bag) {
  for (const c of AXES.wpn.flatMap((wpn) => AXES.arm.map((arm) => ({ wpn, arm })))) {
    for (const dir of ['ida', 'volta']) {
      for (const ph of PHASES) {
        const win = [], dead = [], stall = [], noRota = [];
        const deaths = {};
        const steps = [];
        for (let g = 0; g < N; g++) {
          const seed = SEED(g, { seed0: AXES.seed0[0] });
          const depth = dir === 'ida' ? ph.down : ph.up;
          const crown = dir === 'volta';
          w.pfb_debug_start(c.wpn, c.arm, Math.min(16, Math.max(0, bag)), depth, crown ? 2 : 0, seed);
          ensureViews();
          let route = null, rIdx = 0, lastTarget = -1, recalcAt = 0, why = '';
          let lastDepth = -1;
          fleeAxisWasX = null;
          let s = 0, won = false;
          for (; s < AXES.cap[0] && stats[0] === 1; s++) {
            if (dir === 'ida') {
              won = stats[2] > ph.downStop || (ph.downStop === 9 && stats[8] === 1);
            } else {
              won = stats[0] === 3 || stats[2] < ph.upStop;
            }
            if (won) break;
            ensureViews();
            // a rota e o cache de perigo são do ANDAR: na escada o alvo pode
            // cair no mesmo índice do andar anterior e a rota velha mandaria
            // o bot para uma parede por até 6 ticks (recalcAt)
            if (stats[2] !== lastDepth) {
              route = null; rIdx = 0; lastTarget = -1; lastDepth = stats[2];
            }
            const goal = (dir === 'ida' && ph.downStop === 9 && stats[2] === 8) ? 0xA7
              : dir === 'ida' ? 0x3E : 0x3C;
            const target = findTile(goal);
            if (target < 0) { why = 'semAlvo'; break; }
            const pos0 = stats[3] + stats[4] * W;
            if (target === pos0) {
              let stepped = false;
              for (const [dx, dy] of [[0, -1], [0, 1], [-1, 0], [1, 0]]) {
                const nx = stats[3] + dx, ny = stats[4] + dy;
                if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
                if (pass(ny * W + nx)) { w.pfb_step(dirBit({ dx, dy })); stepped = true; break; }
              }
              if (!stepped) { why = 'presoNoAlvo'; break; }
              continue;
            }
            if (target !== lastTarget || s >= recalcAt || route === null) {
              dangerMemo = new Array(W * H);
              route = bfsRoute(target, true, false) || bfsRoute(target, false, false);
              if (route === null) { route = bfsRoute(target, false, true); }
              rIdx = 0; lastTarget = target; recalcAt = s + 6;
              if (route === null) { why = `semRota:d${stats[2]}`; break; }
            }
            if (route.length === 0) { why = 'rotaVazia'; break; }
            const pos = stats[3] + stats[4] * W;
            if (pos === route[rIdx]) rIdx++;
            if (rIdx >= route.length) { why = `fimRota:d${stats[2]}`; break; }
            const nxt = route[rIdx];
            if (npcAt(nxt % W, (nxt / W) | 0)) {
              const d = dirTo(pos, nxt);
              w.pfb_step(stats[27] > 0 ? d : (128 | d));
              continue;
            }
            const basDist = w.pfb_debug_probe(stats[3], stats[4]) >> 2;
            const hunted = stats[7] === 2;
            const stepP = w.pfb_debug_probe(nxt % W, (nxt / W) | 0);
            const stepDanger = (stepP & 2) !== 0 && (stepP >> 2) <= 8;
            if ((hunted && basDist <= 9) || stepDanger) {
              const dg = dodge();
              if (dg === null) { w.pfb_step(0); continue; }
              w.pfb_step(dirBit(dg));
            } else w.pfb_step(dirTo(pos, nxt));
          }
          if (stats[0] === 3) won = true; // a vitória tira o estado do loop antes do check do topo
          steps.push(s);
          if (won) win.push(g);
          else if (stats[0] === 2) { dead.push(g); deaths[stats[1]] = (deaths[stats[1]] || 0) + 1; }
          else if (why) noRota.push(g);
          else stall.push(g);
        }
        console.log(`${ph.id.padEnd(8)} ${dir.padEnd(5)} bag=${bag} | win ${win.length}/${N} dead ${dead.length} stall ${stall.length} noRota ${noRota.length} | steps ${med(steps)} | mortes ${JSON.stringify(deaths)}`);
      }
    }
  }
}
