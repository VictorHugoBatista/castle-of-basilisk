// Bancada da taxa de vitória por loadout: o MESMO bot do debug6 (corredor
// que evita o cone dela) com o braço de combate do fear_bench 'caçado'
// opcional, mas a run começa pelo MODO DEBUG (pfb_debug_start): arma,
// armadura, sacola, fragmento, coroa e andar escolhidos sem passar pela
// estante. Mede a tentativa da coroa inteira: pegar o '§' no acervo e voltar
// ao portão do térreo vivo.
//
// Uso: node scripts/winrate_bench.mjs [seeds] [eixo=v1,v2,...]...
//   wpn=0..5 · arm=0..3 · bag=0..16 (total; a composição é inerte fora da
//   estante) · shard=0|1 · crown=0|1 (nasce com a coroa) · depth=1..8 ·
//   fight=0|1 (golpeia o NPC que bloqueia a rota) · cap=passos por jogo ·
//   seed0=primeira seed
// Sem lista, cada eixo vale o primeiro valor. Listas viram produto
// cartesiano; cada célula roda as MESMAS seeds:
//   node scripts/winrate_bench.mjs 400 wpn=0,1,2,3,4,5 arm=0
//
// Seed: só ímpares. pfb_debug_start faz reset_run_state(seed|1) — par e
// ímpar colapsam no mesmo jogo. A lista (seed0|1) + g*7918 (passo par)
// garante ímpares distintos e a mesma lista em toda célula, então a
// comparação entre loadouts é PAREADA (mesmo mapa por seed) e sai com o
// McNemar da célula contra a primeira do processo. Eixo desconhecido ou
// valor não numérico aborta: medir a célula errada em silêncio é o pior
// desfecho possível para uma bancada.

import { readFileSync } from 'node:fs';

const bytes = readFileSync(new URL('../web/wasm/castle_of_basilisk.wasm', import.meta.url));
const { instance } = await WebAssembly.instantiate(bytes, {});
const w = instance.exports;
w.pfb_init();

const AXES = { wpn: [0], arm: [0], bag: [0], shard: [0], crown: [0], depth: [8], fight: [1], cap: [4000], seed0: [1001] };
let N = 40;
for (const a of process.argv.slice(2)) {
  const m = /^([a-z0-9]+)=(.*)$/.exec(a);
  if (!m) { N = Number(a) || N; continue; }
  if (!(m[1] in AXES)) throw new Error(`eixo desconhecido: ${m[1]} (válidos: ${Object.keys(AXES).join(', ')})`);
  AXES[m[1]] = m[2].split(',').map(Number);
  if (AXES[m[1]].some((v) => !Number.isFinite(v))) throw new Error(`valor não numérico em ${a}`);
}
const cells = [];
const walk = (i, keys, acc) => {
  if (i === keys.length) { cells.push({ ...acc }); return; }
  for (const v of AXES[keys[i]]) walk(i + 1, keys, { ...acc, [keys[i]]: v });
};
walk(0, Object.keys(AXES), {});

// stats: 0 estado · 1 motivo da morte · 2 andar · 3/4 jogador · 5/6 cabeça
// dela · 7 estado dela · 8 coroa · 16/17 W/H do mapa · 22 sacola · 25/26 arma
// e armadura na mão (o guarda contra drop pisado)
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

// pass: piso e portais, água, ossos, escombro e a coroa. O escombro '%'
// (0x25) é piso seco — ela evita, o jogador atravessa — então entra no pass
// estrito. O que contamina a célula fica de fora quando dá: '¢' (0xA2) soma
// sacola, '¤' (0xA4) liga o fragmento, '*' (0x2A) abre exame e '!'/']'
// (0x21/0x5D) trocariam a arma/armadura. Quando o único caminho passa por
// eles, o fallback (dirtyPass) aceita e a contaminação é CONTADA em
// dirtyGames. A OFERENDA 'ª' (0xAA) e o OBJETO DA QUEDA '?' (0x3F) também só
// entram no fallback — são PISO pisável (tocar a fé acorda a procissão, o '?'
// abre o exame) — mas, como os drops, contam em dirtyGames: a coluna marca
// 'rota suja', não só loadout trocado. Sem eles no fallback, a rota que
// passava por 'ª'/'?' virava 'semRota' falso. O espelho do smoke lista o
// mesmo conjunto de piso (0x25 incluso).
const pass = (i) => [0x2E, 0x2C, 0x3E, 0x3C, 0x2B, 0xA7, 0x3D, 0xA5, 0xB6, 0x25].includes(map[i]);
const dirtyPass = (i) => pass(i) || map[i] === 0xA2 || map[i] === 0xA4 || map[i] === 0x2A || map[i] === 0x21 || map[i] === 0x5D || map[i] === 0xAA || map[i] === 0x3F;
const findTile = (t) => { for (let i = 0; i < W * H; i++) if (map[i] === t) return i; return -1; };

const STRIDE = 24;
let npcV = null;
function npcViews() {
  if (!npcV || npcV.buffer !== w.memory.buffer) npcV = new Uint8Array(w.memory.buffer, w.pfb_debug_npc_ptr(), 16 * STRIDE);
  return npcV;
}
// NPC vivo no tile (o corpo bloqueia o passo; o mapa não o mostra)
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

const SEED = (g, c) => (c.seed0 | 1) + g * 7918; // ímpar sempre: o |1 interno não colapsa par
const med = (a) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[s.length >> 1] : 0; };

console.log('# wpn arm bag shard crown depth fight cap seed0 | win ext dead stall noRota | crown back1 minD_med | steps_med maxD_med | bag_med dirtyGames | deaths | noRota | ms');
let refOutcomes = null; // a 1ª célula do processo é a referência do pareado
for (const c of cells) {
  const t0 = performance.now();
  const win = [], ext = [], dead = [], stall = [], noRota = [];
  const reasons = {};
  const deaths = {};
  const crownGot = [], back1 = [], minD = [], steps = [], maxD = [], bagEnd = [];
  let dirtyGames = 0, swaps = 0;
  const outcomes = []; // 1 = venceu, 0 = não: pareado por seed contra a 1ª célula
  for (let g = 0; g < N; g++) {
    const seed = SEED(g, c);
    const rels = Math.min(16, Math.max(0, c.bag)); // total no 1º contador: a composição é inerte
    w.pfb_debug_start(c.wpn, c.arm, rels, c.depth, (c.shard ? 1 : 0) | (c.crown ? 2 : 0), seed);
    ensureViews();
    let route = null, rIdx = 0, lastTarget = -1, recalcAt = 0, usedDirty = false;
    fleeAxisWasX = null;
    let s = 0, md = 0, got = false, back = false, minAfter = 99, why = '';
    const afterTick = () => {
      if (stats[2] > md) md = stats[2];
      if (stats[8] === 1) got = true;
      if (got) {
        if (stats[2] < minAfter) minAfter = stats[2];
        if (stats[2] === 1) back = true;
      }
    };
    for (; s < c.cap && stats[0] === 1; s++) {
      ensureViews();
      {
        let target;
        if (stats[8] === 1) target = findTile(0x3C);            // com coroa: sobe
        else if (stats[2] < 8) target = findTile(0x3E);         // sem coroa: desce
        else target = findTile(0xA7);                           // acervo: a coroa
        if (target < 0) { why = 'semAlvo'; break; }
        const pos0 = stats[3] + stats[4] * W;
        if (target === pos0) {
          // parado sobre o alvo: passo fora e volto (a porta '<' após subir)
          let stepped = false;
          for (const [dx, dy] of [[0, -1], [0, 1], [-1, 0], [1, 0]]) {
            const nx = stats[3] + dx, ny = stats[4] + dy;
            if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
            if (pass(ny * W + nx)) { w.pfb_step(dirBit({ dx, dy })); stepped = true; break; }
          }
          if (!stepped) { why = 'presoNoAlvo'; break; }
        } else {
          if (target !== lastTarget || s >= recalcAt || route === null) {
            dangerMemo = new Array(W * H);
            route = bfsRoute(target, true, false) || bfsRoute(target, false, false);
            if (route === null) { route = bfsRoute(target, false, true); if (route) usedDirty = true; }
            rIdx = 0; lastTarget = target; recalcAt = s + 6;
            if (route === null) { why = 'semRota:d' + stats[2] + ':t' + String.fromCharCode(map[target] || 63); break; }
          }
          if (route.length === 0) { why = 'rotaVazia'; break; }
          const pos = stats[3] + stats[4] * W;
          if (pos === route[rIdx]) rIdx++;
          if (rIdx >= route.length) { why = 'fimRota:d' + stats[2] + ':t' + String.fromCharCode(map[target] || 63); break; }
          const nxt = route[rIdx];
          if (c.fight && npcAt(nxt % W, (nxt / W) | 0)) {
            // NPC no próximo tile: com o aço pronto (ATK_CD 0), direção +
            // 128 no mesmo tick — o motor vira o olhar (PD) antes do golpe,
            // então ele sai de frente mesmo após uma curva ou um dodge; no
            // cooldown, o passo que encara mantém a mira (e a foice de
            // cooldown 1 golpeia no tick seguinte)
            const dir = dirTo(pos, nxt);
            w.pfb_step(stats[27] > 0 ? dir : (128 | dir));
            afterTick();
            continue;
          }
          const basDist = w.pfb_debug_probe(stats[3], stats[4]) >> 2;
          const hunted = stats[7] === 2;
          const stepP = w.pfb_debug_probe(nxt % W, (nxt / W) | 0);
          const stepDanger = (stepP & 2) !== 0 && (stepP >> 2) <= 8;
          if ((hunted && basDist <= 9) || stepDanger) {
            const dg = dodge();
            if (dg === null) { w.pfb_step(0); afterTick(); continue; } // sem saída: espera um tick de verdade (o mundo ticka e ela se move)
            w.pfb_step(dirBit(dg));
          } else w.pfb_step(dirTo(pos, nxt));
        }
      }
      afterTick();
    }
    steps.push(s); maxD.push(md); bagEnd.push(stats[22]);
    if (usedDirty) dirtyGames++;
    if (stats[25] !== c.wpn || stats[26] !== c.arm) swaps++;
    if (stats[0] === 3) { win.push(g); outcomes.push(1); }
    else {
      outcomes.push(0);
      if (stats[0] === 6) ext.push(g);
      else if (stats[0] === 2) { dead.push(g); deaths[stats[1]] = (deaths[stats[1]] || 0) + 1; }
      else if (why) { noRota.push(g); reasons[why] = (reasons[why] || 0) + 1; }
      else stall.push(g);
    }
    if (got) { crownGot.push(g); minD.push(minAfter); if (back) back1.push(g); }
  }
  // pareado por seed contra a PRIMEIRA célula do processo: só os seeds que
  // discordam informam; McNemar z = (b10-b01)/sqrt(b10+b01)
  let mac = '';
  if (!refOutcomes) refOutcomes = outcomes;
  else {
    let b10 = 0, b01 = 0;
    for (let g = 0; g < N; g++) { if (!refOutcomes[g] && outcomes[g]) b10++; else if (refOutcomes[g] && !outcomes[g]) b01++; }
    const z = b10 + b01 ? ((b10 - b01) / Math.sqrt(b10 + b01)).toFixed(2) : '-';
    mac = ` | mcnemar +${b10} -${b01} z ${z}`;
  }
  const ms = Math.round(performance.now() - t0);
  console.log(`${c.wpn} ${c.arm} ${c.bag} ${c.shard} ${c.crown} ${c.depth} ${c.fight} ${c.cap} ${c.seed0} | ` +
    `win ${win.length}/${N} ext ${ext.length} dead ${dead.length} stall ${stall.length} noRota ${noRota.length} | ` +
    `crown ${crownGot.length} back1 ${back1.length} minD ${minD.length ? med(minD) : '-'} | ` +
    `steps ${med(steps)} maxD ${med(maxD)} | bag ${med(bagEnd)} dirty ${dirtyGames} swaps ${swaps} | ` +
    `deaths ${JSON.stringify(deaths)} | noRota ${JSON.stringify(reasons)} | ${ms}ms` + mac);
}
