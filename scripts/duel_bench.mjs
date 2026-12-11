// Bancada do DUELO 1v1: a troca de frente contra cada grupo, por arma e
// armadura. A winrate_bench mede a run inteira (o corredor que evita o
// cone); esta mede o que o balanceamento do duelo promete: com que
// equipamento o ladrão vence um corpo-a-corpo, em quantos ticks e com
// quanta vida. O bot do duelo NÃO foge: a cada tick golpeia o NPC
// encostado (ou ao alcance 2 do sabre) e, se ele recuar, anda um passo na
// direção dele — é a troca mais hostil possível, e é de propósito: a
// bancada responde "dá para brigar de frente com isto?" e não "dá para
// escapar?".
//
// Uso: node scripts/duel_bench.mjs [n] [wasm=path] [seed0=1001]
//   n = seeds por célula (default 40); cada célula roda as MESMAS seeds de
//   todas as outras (pareado); wasm=path mede uma build específica (o antes
//   x o depois do balanceamento).
//
// Células: grupo (0 Cova · 1 Guarda · 2 Devoto · 3 Beira-rio) x arma 0..5
// x armadura 0..3. A sacola vai com 3 (a Cova e o Beira-rio só caçam o
// carregado; o Devoto acorda no primeiro golpe; a Guarda sempre).
//
// Saída por grupo: uma linha por arma e as colunas de armadura com as
// vitórias. `~k` na célula = k travados (ninguém caiu no teto de 80 ticks:
// a fuga do Beira-rio escapou); mortes são o resto (N - vitórias - travados).
// Morte contada é só aço humano (motivo 3); a besta fica longe do palco.

import { readFileSync } from 'node:fs';

const AXES = { seed0: 1001 };
let N = 40;
let wasmPath = new URL('../web/wasm/castle_of_basilisk.wasm', import.meta.url);
for (const a of process.argv.slice(2)) {
  const m = /^([a-z0-9]+)=(.*)$/.exec(a);
  if (!m) { N = Number(a) || N; continue; }
  if (m[1] === 'wasm') { wasmPath = m[2]; continue; }
  if (!(m[1] in AXES)) throw new Error(`eixo desconhecido: ${m[1]} (válidos: ${Object.keys(AXES).join(', ')}, wasm)`);
  AXES[m[1]] = Number(m[2]);
  if (!Number.isFinite(AXES[m[1]])) throw new Error(`valor não numérico em ${a}`);
}

const bytes = readFileSync(wasmPath);
const { instance } = await WebAssembly.instantiate(bytes, {});
const w = instance.exports;
w.pfb_init();

const stats = new Uint8Array(w.memory.buffer, w.pfb_stats_ptr(), 48);
const STRIDE = 24;
let npcV = null, mapV = null;
let W = 56, H = 32;
function ensureViews() {
  // o mapa muda de tamanho por andar (56x32 no castelo, 88x48 na bocarra)
  const key = stats[16] | (stats[17] << 8) | (stats[2] << 16);
  if (mapV && key === ensureViews.k) return;
  ensureViews.k = key;
  W = stats[16] || 56; H = stats[17] || 32;
  if (mapV && mapV.buffer !== w.memory.buffer) mapV = null;
  mapV = new Uint8Array(w.memory.buffer, w.pfb_debug_map_ptr(), W * H);
  if (!npcV || npcV.buffer !== w.memory.buffer) npcV = new Uint8Array(w.memory.buffer, w.pfb_debug_npc_ptr(), 16 * STRIDE);
}
ensureViews();

const GROUPS = ['cova', 'guarda', 'devoto', 'beira'];
const REACH = [1, 1, 1, 1, 2, 1]; // WPN_REACH
const WPN = ['maos', 'estilete', 'pa', 'foice', 'sabre', 'clava'];
const ARM = ['roupas', 'manto', 'tunica', 'couraca'];
const ATK = 128;
const PASS = [46, 44]; // '.' terra clara · ',' sombra

// passo 1 = cima · 2 = baixo · 4 = esquerda · 8 = direita
const dirBit = (dx, dy) => (dy < 0 ? 1 : dy > 0 ? 2 : dx < 0 ? 4 : 8);
const cheb = (ax, ay, bx, by) => Math.max(Math.abs(ax - bx), Math.abs(ay - by));

function npcAt(i) { return npcV[i * STRIDE] === 1; }
function npcX(i) { return npcV[i * STRIDE + 2]; }
function npcY(i) { return npcV[i * STRIDE + 3]; }
function findNpcSlotAt(g, x, y) {
  for (let i = 0; i < 16; i++) if (npcAt(i) && npcV[i * STRIDE + 1] === g && npcX(i) === x && npcY(i) === y) return i;
  return -1;
}
function freeTile(x, y) {
  if (x < 1 || y < 1 || x >= W - 1 || y >= H - 1) return false;
  if (!PASS.includes(mapV[y * W + x])) return false;
  if (!(w.pfb_debug_probe(x, y) & 1)) return false;
  if (x === stats[3] && y === stats[4]) return false;
  for (let k = 0; k < 16; k++) if (npcAt(k) && npcX(k) === x && npcY(k) === y) return false;
  return true;
}
// um par de terra clara encostado: o ladrão em (x,y), o NPC em (x+1,y)
function findPair() {
  for (let y = 2; y < H - 2; y++)
    for (let x = 2; x < W - 3; x++)
      if (PASS.includes(mapV[y * W + x]) && PASS.includes(mapV[y * W + x + 1])
        && (w.pfb_debug_probe(x, y) & 1) && (w.pfb_debug_probe(x + 1, y) & 1)) return { x, y };
  return null;
}
function keepAway(px, py) {
  let best = null, bd = -1;
  for (let y = 1; y < H - 1; y++)
    for (let x = 1; x < W - 1; x++) {
      if (!(w.pfb_debug_probe(x, y) & 1)) continue;
      const d = cheb(x, y, px, py);
      if (d > bd) { bd = d; best = { x, y }; }
    }
  if (best) w.pfb_debug_bas_place(best.x, best.y);
}

// campo de passos até o NPC (BFS sobre o piso andável): a perseguição
// escolhe o vizinho que mais se aproxima, então "trava" no relatório é a
// fuga que realmente escapou, não caminho guloso preso em geometria
function chaseStep(px, py, nx, ny) {
  const dist = new Int16Array(W * H).fill(-1);
  const q = [ny * W + nx];
  dist[ny * W + nx] = 0;
  for (let qh = 0; qh < q.length; qh++) {
    const c = q[qh], cx = c % W, cy = (c / W) | 0;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const ux = cx + dx, uy = cy + dy;
      if (ux < 1 || uy < 1 || ux >= W - 1 || uy >= H - 1) continue;
      const ui = uy * W + ux;
      if (dist[ui] !== -1) continue;
      if (!PASS.includes(mapV[ui])) continue;
      if ((w.pfb_debug_probe(ux, uy) & 1) === 0) continue;
      dist[ui] = dist[c] + 1;
      q.push(ui);
    }
  }
  let best = null, bd = 1e9;
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    const ux = px + dx, uy = py + dy;
    if (ux < 1 || uy < 1 || ux >= W - 1 || uy >= H - 1) continue;
    const d = dist[uy * W + ux];
    if (d < 0 || d >= bd) continue;
    if (ux === nx && uy === ny) { bd = d; best = { ux, uy }; continue; } // o golpe cobre
    if (!freeTile(ux, uy)) continue;
    bd = d; best = { ux, uy };
  }
  return best;
}
let hpSeen = null, devTotal = 0;
function duel(seed, g, wpn, arm) {
  w.pfb_new_game(seed);
  ensureViews();
  for (let k = 0; k < 40; k++) w.pfb_step(0); // a GRACE do andar
  if (hpSeen === null) hpSeen = stats[24];
  const pair = findPair();
  if (!pair) { devTotal++; return null; }
  w.pfb_debug_place(pair.x, pair.y);
  keepAway(pair.x, pair.y);
  w.pfb_debug_hold(wpn);
  w.pfb_debug_wear(arm);
  w.pfb_debug_npc_clear(); // a casa do andar 1 já nasce com beira-rios: o
                           // palco é de UM NPC (senão a caça persegue outro)
  w.pfb_debug_npc(g, pair.x + 1, pair.y);
  const i = findNpcSlotAt(g, pair.x + 1, pair.y);
  if (i < 0) { devTotal++; return null; }
  w.pfb_debug_npc_dir(i, 2); // olha para o ladrão (o aço dele não é pelas costas)
  w.pfb_debug_bag(3);        // carregado: Cova e Beira-rio caçam
  let t = 0;
  for (; t < 80; t++) {
    if (!npcAt(i)) break;                    // venceu
    if (stats[0] !== 1) break;               // morreu
    const px = stats[3], py = stats[4];
    const nx = npcX(i), ny = npcY(i);
    const dx = nx - px, dy = ny - py;
    const d = cheb(px, py, nx, ny);
    const aligned = dx === 0 || dy === 0;
    const canHit = (d === 1 && aligned) || (REACH[wpn] >= 2 && aligned && d <= REACH[wpn]);
    if (canHit) {
      w.pfb_step(ATK | dirBit(dx, dy));      // o golpe (o motor vira o olhar)
    } else {
      // persegue pela rota do BFS (a fuga do Beira-rio é honesta: se ele
      // escapar por espaço, o relatório mostra travado, não caminho preso)
      const step = chaseStep(px, py, nx, ny);
      if (step) w.pfb_step(dirBit(step.ux - px, step.uy - py));
      else w.pfb_step(0); // sem rota: o tick corre
    }
    if (w.pfb_pop_event() === 0) { /* drena a fila; não é sinal de nada aqui */ }
  }
  if (!npcAt(i)) return { win: stats[0] === 1, state: stats[0], motivo: stats[1], ticks: t, hp: stats[24] };
  if (stats[0] === 2 && stats[1] === 3) return { win: false, death: true, ticks: t, hp: 0 };
  return { win: false, stall: true, ticks: t, hp: stats[24] };
}

const SEED = (k) => (AXES.seed0 | 1) + k * 7918;
const f = (x) => String(x).padStart(3, ' ');

console.log(`# duel_bench · ${N} seeds por célula · wasm ${String(wasmPath).split('/').slice(-1)[0]}`);
console.log('# vitórias da troca de frente, por grupo x arma x armadura');
for (const g of [0, 1, 2, 3]) {
  console.log(`\n## ${GROUPS[g]}`);
  console.log(`armadura:  ${ARM.map((a) => f(a)).join('  ')}`);
  for (let wpn = 0; wpn < 6; wpn++) {
    const cells = [];
    for (let arm = 0; arm < 4; arm++) {
      let win = 0, dev = 0, stall = 0, hp = [], ticks = [];
      for (let k = 0; k < N; k++) {
        const r = duel(SEED(k), g, wpn, arm);
        if (!r) { dev++; continue; }
        if (r.win) { win++; hp.push(r.hp); ticks.push(r.ticks); }
        else if (r.stall) stall++;
      }
      cells.push(`${String(win).padStart(3)}${stall ? `~${String(stall).padStart(2)}` : '   '}`);
    }
    console.log(`  ${WPN[wpn].padEnd(10)} ${cells.join('  ')}`);
  }
}
console.log('\n# leitura: a célula é "vitórias/N"; ~k = k travados (o NPC recuou e a caça não fechou).');
console.log('# a coluna roupas é o duelo sem proteção; a couraça, o mesmo com absorção 2.');
console.log(`# HP do ladrão na build: ${hpSeen ?? '?'} · palcos que não montaram: ${devTotal}`);
