// Teste headless: título, cenários de morte, IA e um playthrough completo via BFS.
import { readFileSync } from 'node:fs';

const bytes = readFileSync(new URL('../web/wasm/castle_of_basilisk.wasm', import.meta.url));
const { instance } = await WebAssembly.instantiate(bytes, {});
const w = instance.exports;
const N_MAX = 88 * 48; // pior caso do grid (Bocarra Diabólica)
let Wd = 56, Hd = 32;    // dims do andar atual (stats[16]/[17])

let gview = null, mview = null, lastViewKey = -1;
// A MEMÓRIA DO WASM CRESCE (memory.grow): o buffer JS é TROCADO e as views
// antigas ficam presas no buffer destacado, lendo mapa/posições FANTASMAS
// (o findTile devolvia escada-em-parede). O endereço dos statics não muda
// — a view é que precisa ser re-ancorada no buffer novo
let stats = null;
function reancora() {
  const buf = w.memory.buffer;
  if (stats && stats.buffer === buf) return; // o buffer não cresceu
  stats = new Uint8Array(buf, w.pfb_stats_ptr(), 48);
  lastViewKey = -1; // força o re-sync das views por dims
}
function ensureViewsDim() {
  const key = stats[16] | (stats[17] << 8) | (stats[2] << 16);
  if (key === lastViewKey && grid) return;
  lastViewKey = key;
  Wd = stats[16]; Hd = stats[17];
  grid = new Uint8Array(w.memory.buffer, w.pfb_grid_ptr(), Wd * Hd * 2);
  wmap = new Uint8Array(w.memory.buffer, w.pfb_debug_map_ptr(), Wd * Hd);
  dmapView = new Uint16Array(w.memory.buffer, w.pfb_debug_dmap_ptr(), N_MAX);
}
function ensureViews() {
  reancora();
  ensureViewsDim();
}

// a linha da VOZ (UIROW): pula os zeros da centralização e para no 1º zero —
// a leitura do exame e dos pensamentos passa por aqui
function uiText() {
  const ui = new Uint8Array(w.memory.buffer, w.pfb_ui_ptr(), 56 * 2);
  let s0 = 0;
  while (s0 < 56 && ui[s0 * 2] === 0) s0++;
  let s = '';
  for (let i = s0; i < 56; i++) {
    if (ui[i * 2] === 0) break;
    s += String.fromCharCode(ui[i * 2]);
  }
  return s;
}

// o texto inteiro do grid de uma TELA de menu (títulos/códice): as strings
// são escritas célula a célula e o teste procura o nome/página
function gridText() {
  let s = '';
  for (let y = 0; y < Hd; y++)
    for (let x = 0; x < Wd; x++) s += String.fromCharCode(grid[(y * Wd + x) * 2] || 32);
  return s;
}

w.pfb_init();
let grid = null;
let wmap = null;
let dmapView = null;
ensureViews();

function dump(label) {
  console.log(`\n=== ${label} ===`);
  for (let y = 0; y < Hd; y++) {
    let row = '';
    for (let x = 0; x < Wd; x++) {
      const ch = grid[(y * Wd + x) * 2];
      row += ch === 0xA7 ? '§' : String.fromCharCode(ch);
    }
    console.log('|' + row + '|');
  }
}

let evSeen = {};
var soproTick = -9999; var nowTick = 0; // o SOPRO: radar de proximidade do bot (<= 6 tiles, sem LOS)
function pump() {
  nowTick++;
  let e;
  while ((e = w.pfb_pop_event()) !== 0) {
    evSeen[e] = (evSeen[e] || 0) + 1;
    if (e === 22) soproTick = nowTick; // ela soprou: está AQUI PERTO
  }
  ensureViews();
  // a view dos grupos: nasce LAZY nos helpers (npcNear/guardaAt) — o plano
  // rodava com npcV null e o skip de guarda era silenciosamente pulado
  if (!npcV || npcV.buffer !== w.memory.buffer)
    npcV = new Uint8Array(w.memory.buffer, w.pfb_debug_npc_ptr(), 16 * 24);
  checkBody();
}

// o corpo ('~', attr 0x0B) ficou visível em tela em algum momento do teste
let bodySeen = false;
function checkBody() {
  if (stats[0] !== 1 || bodySeen) return;
  for (let i = 0; i < Wd * Hd; i++) {
    if ((grid[i * 2 + 1] & 0x7f) === 0x0B) { bodySeen = true; return; }
  }
}

// fase 7: o frescor do ping do que chia (AI_DBG[12], o espelho agora tem 16
// u32). A régua da cadência do pulso ignora as batidas FORÇADAS do ping.
const pingLeft = () => new DataView(w.memory.buffer, w.pfb_debug_ai(), 64).getUint32(48, true);

// ---------- 1. título ----------
const bcount = (k) => { brCount[k] = (brCount[k] || 0) + 1; }; dump('TITLE');
if (stats[0] !== 0) { console.error('FAIL: title state'); process.exit(1); }

// a versão fica abaixo da linha pontilhada (linha 31) e a dica na última
// linha interna (29): o Cargo.toml é a fonte única e o layout é o pedido
{
  const pkg = /^version = "([^"]+)"/m.exec(
    readFileSync(new URL('../Cargo.toml', import.meta.url), 'utf8'))[1];
  const row = (y) => {
    let s = '';
    for (let x = 0; x < Wd; x++) s += String.fromCharCode(grid[(y * Wd + x) * 2] || 32);
    return s;
  };
  const verOk = row(31).slice(1, -1).trim() === 'v' + pkg;
  const hintOk = row(29).includes('ENTER confirma');
  console.log(verOk && hintOk
    ? `PASS - versão no título (v${pkg}, abaixo da moldura)`
    : `FAIL - título: versão=${JSON.stringify(row(31))} dica=${JSON.stringify(row(29))}`);
  if (!verOk || !hintOk) process.exit(1);
}

// ---------- 1b. menu do título (navegar, controles, voltar, iniciar) ----------
let menuOk;
{
  const M = { up: 1, down: 2, left: 4, right: 8, ok: 16, back: 64 };
  // cursor > N O GRID: mover para baixo tem que redesenhar (roda render())
  const gt0 = grid[(22 * Wd + 21) * 2] === 0x3E;         // '>' na linha de INICIAR
  w.pfb_menu(M.down);
  const gt1 = grid[(24 * Wd + 21) * 2] === 0x3E          // '>' passou p/ CONTROLES
           && grid[(22 * Wd + 21) * 2] !== 0x3E;         // ... e sumiu de INICIAR
  const navig = stats[14] === 1 && stats[0] === 0;      // cursor em CONTROLES
  w.pfb_menu(M.ok);
  const ctrl = stats[0] === 4;                          // tela de controles
  const golpeRow = gridText().includes('J      /      Z'); // o golpe lista as duas teclas
  w.pfb_menu(M.right);
  const mode = stats[15] === 1;                         // modo SETAS
  w.pfb_menu(M.back);
  const back = stats[0] === 0;                          // ESC volta
  w.pfb_menu(M.up);                                     // cursor de volta a INICIAR
  w.pfb_menu(M.ok);                                     // confirmar INICIAR
const startReq = stats[13] === 1 && stats[0] === 0;   // pedido publicado
  w.pfb_new_game(999);
  const consumed = stats[0] === 1 && stats[13] === 0;   // JS semeou e limpou
  menuOk = gt0 && gt1 && navig && ctrl && golpeRow && mode && back && startReq && consumed;
  console.log(menuOk
    ? 'PASS - menu do título (navegar/controles J/Z/voltar/iniciar)'
    : 'FAIL - menu do título');
}

// ---------- 1c. o KONAMI: o código digitado de frente na RT ----------
// (pfb_menu com os bits 32/512: as setas CONSUMIDAS do código não trocam o
// esquema de teclas, o A solto fora do código alterna e reseta, ENTER salta
// com as regras da descida e um passo FORA do código reseta)
const km = { up: 1, down: 2, left: 4, right: 8, ok: 16, back: 64, b: 32, a: 512 };
const konami = scenario('konami na RT: o codigo abre, o A solto alterna, salta e crava', () => {
  w.pfb_init(); // título (o cenário anterior re-semeou o jogo)
  w.pfb_menu(km.down); w.pfb_menu(km.ok); // CONTROLES
  if (stats[0] !== 4) return false;
  // o A solto FORA do código: alterna o esquema (SETAS->WASD aqui) e não abre
  w.pfb_menu(km.right);            // esquema = SETAS (1)
  if (stats[15] !== 1) return false;
  w.pfb_menu(km.a);                // A solto: volta a WASD (0), sem abrir
  if (stats[15] !== 0 || stats[0] !== 4) return false;
  // o código completo: ↑↑↓↓←→←→B A — as setas CONSUMIDAS não mexem no
  // esquema (fica em WASD/0 apesar dos ←→ no meio) e o final abre a escolha
  for (const b of [km.up, km.up, km.down, km.down, km.left, km.right, km.left, km.right, km.b, km.a]) {
    w.pfb_menu(b);
  }
  if (stats[0] !== 5 || stats[15] !== 0) return false;
  ensureViews(); // tela de menu = viewport 56x32
  // cursor sel 3 (3 downs) = andar 4, na linha y=13 (a lista nasce na 10
  // depois do respiro do título): '>' do sel acende no grid
  for (let k = 0; k < 3; k++) w.pfb_menu(km.down);
  if (grid[(13 * Wd + 9) * 2] !== 0x3E) return false;
  w.pfb_menu(km.ok); // saltar ao andar 4 (sem coroa: medo não crava)
  if (stats[0] !== 1 || stats[2] !== 4 || stats[18] >= 100) return false;
  // de novo: 8 ANDARES — re-digitar o código, pousar no 8, o CRACO do medo
  w.pfb_init();
  w.pfb_menu(km.down); w.pfb_menu(km.ok);
  w.pfb_menu(km.right); // passo FORA do código: reset + esquema vira SETAS
  if (stats[15] !== 1) return false;
  for (const b of [km.up, km.up, km.down, km.down, km.left, km.right, km.left, km.right, km.b, km.a]) {
    w.pfb_menu(b);
  }
  if (stats[0] !== 5) return false;
  for (let k = 0; k < 7; k++) w.pfb_menu(km.down); // cursor 8
  w.pfb_menu(km.ok);
  return stats[0] === 1 && stats[2] === 8 && stats[18] === 100;
});

// ---------- 1d. o MODO DEBUG: o konami -> D abre a mesa livre ----------
// (armas e armaduras INDEPENDENTES da estante: o ciclo anda nos intervalos
// completos; as relíquias viram contadores por tipo e a run nasce com a
// composição escolhida — sem ESPECIALIDADE de loadout nenhuma)
const debugModo = scenario('modo debug: o konami -> D escolhe arma, armadura, reliquias e fragmento', () => {
  w.pfb_init();
  ensureViews();
  w.pfb_menu(km.down); w.pfb_menu(km.ok); // CONTROLES
  for (const b of [km.up, km.up, km.down, km.down, km.left, km.right, km.left, km.right, km.b, km.a]) {
    w.pfb_menu(b);
  }
  if (stats[0] !== 5) return false; // a ESCOLHA DE ANDAR
  w.pfb_menu(km.right);              // D/→ abre o MODO DEBUG
  if (stats[0] !== 9) return false;
  w.pfb_menu(km.back);               // ESC volta à lista
  if (stats[0] !== 5) return false;
  w.pfb_menu(km.right);              // reabre, com o andar do cursor (1)
  if (stats[0] !== 9) return false;
  // o aviso da mesa: a run não alimenta a estante
  if (!gridText().includes('nao absorve a estante')) return false;

  // o WRAP dos campos: ANDAR 1 -> 8 (A/←) -> 3; ARMA 1 -> 0 -> 5; PELE 0 -> 3
  w.pfb_menu(km.left);               // 1 -> 8
  w.pfb_menu(km.right); w.pfb_menu(km.right); w.pfb_menu(km.right); // 8 -> 3
  w.pfb_menu(km.down);
  w.pfb_menu(km.left); w.pfb_menu(km.left); // estilete 1 -> mãos 0 -> clava 5
  w.pfb_menu(km.down);
  w.pfb_menu(km.left);               // roupas 0 -> couraça 3
  w.pfb_menu(km.a); w.pfb_menu(km.right); // o A tambem decrementa (3 -> 2 -> 3)

  // MOEDA 2 · INSIGNIA 1 · CUNHA 3 · OSSO 1 = 7 relíquias, origens 1/2/4/6
  w.pfb_menu(km.down); w.pfb_menu(km.right); w.pfb_menu(km.right);
  w.pfb_menu(km.down); w.pfb_menu(km.right);
  w.pfb_menu(km.down);
  for (let k = 0; k < 3; k++) w.pfb_menu(km.right);
  w.pfb_menu(km.down); w.pfb_menu(km.right);
  // FRAGMENTO SIM (a coroa fica no NAO: o pulso é dela)
  w.pfb_menu(km.down); w.pfb_menu(km.right);
  w.pfb_menu(km.ok);

  ensureViews();
  if (stats[0] !== 1 || stats[2] !== 3) return false;
  if (stats[25] !== 5 || stats[26] !== 3 || stats[22] !== 7) return false;
  if (stats[8] !== 0 || stats[20] !== 1) return false; // coroa não, fragmento sim
  const origins = Array.from(stats.slice(30, 37)).join(',');
  return origins === '1,1,2,4,4,4,6';
});

// a MATRIZ: todas as 24 combinações de arma × armadura, os extremos da
// sacola (16 de um tipo, a mistura que enche 16, o teto clampado), as quatro
// combinações de fragmento/coroa e os 8 andares
const debugMatriz = scenario('modo debug: 24 arma x armadura + reliquias/flags/andares', () => {
  let seed = 9000;
  for (let wpn = 0; wpn <= 5; wpn++) {
    for (let arm = 0; arm <= 3; arm++) {
      w.pfb_debug_start(wpn, arm, 0, 1, 0, seed++);
      ensureViews();
      if (stats[0] !== 1 || stats[25] !== wpn || stats[26] !== arm) return false;
    }
  }
  // os clamps do ABI: arma/armadura acima da faixa e andar 0/9 não estouram
  w.pfb_debug_start(9, 9, 0, 0, 0, seed++);
  ensureViews();
  if (stats[0] !== 1 || stats[2] !== 1 || stats[25] !== 5 || stats[26] !== 3) return false;
  w.pfb_debug_start(0, 0, 0, 9, 0, seed++);
  ensureViews();
  if (stats[0] !== 1 || stats[2] !== 8) return false;
  // 16 de um único tipo (as quatro origens) e a mistura 4+4+4+4
  const solo = [
    [16, 0, 0, 0, 1],
    [0, 16, 0, 0, 2],
    [0, 0, 16, 0, 4],
    [0, 0, 0, 16, 6],
  ];
  for (const [m, i, c, o, first] of solo) {
    const rels = m | (i << 5) | (c << 10) | (o << 15);
    w.pfb_debug_start(1, 0, rels, 1, 0, seed++);
    ensureViews();
    if (stats[22] !== 16) return false;
    for (let k = 0; k < 16; k++) if (stats[30 + k] !== first) return false;
  }
  w.pfb_debug_start(1, 0, 4 | (4 << 5) | (4 << 10) | (4 << 15), 1, 0, seed++);
  ensureViews();
  if (stats[22] !== 16) return false;
  const mix = Array.from(stats.slice(30, 46));
  for (const [floor, n] of [[1, 4], [2, 4], [4, 4], [6, 4]]) {
    if (mix.filter((f) => f === floor).length !== n) return false;
  }
  // o teto manda: 16 moedas + 16 insígnias pedidas enchem só as moedas
  w.pfb_debug_start(1, 0, 16 | (16 << 5), 1, 0, seed++);
  ensureViews();
  if (stats[22] !== 16) return false;
  for (let k = 0; k < 16; k++) if (stats[30 + k] !== 1) return false;
  // fragmento/coroa independentes (o pulso é o OU dos dois)
  for (const [flags, crown, pulse] of [[1, 0, 1], [2, 1, 1], [3, 1, 1], [0, 0, 0]]) {
    w.pfb_debug_start(1, 0, 0, 1, flags, seed++);
    ensureViews();
    if (stats[8] !== crown || stats[20] !== pulse) return false;
  }
  // o andar escolhido é O andar que nasce (1..8)
  for (let d = 1; d <= 8; d++) {
    w.pfb_debug_start(0, 0, 0, d, 0, seed++);
    ensureViews();
    if (stats[0] !== 1 || stats[2] !== d) return false;
  }
  // o Fragmento na mão suprime o achado natural: o andar 4 sempre teria um
  w.pfb_debug_start(1, 0, 0, 1, 1, seed++);
  ensureViews();
  w.pfb_debug_floor(4);
  ensureViews();
  for (let i = 0; i < Wd * Hd; i++) if (wmap[i] === 0xA4) return false;
  return true;
});

// A coluna de quadros do HUD nasce NO RT (HUD_BOXES via pfb_hud_boxes): a
// derivação migrou do glue — matéria (§/¤), peça lida do códice ('!' / ']')
// e moeda por tipo de origem, nessa ordem, com o contador por quadro
const hudBoxRT = scenario('hud: os quadros nascem no RT (matéria, peça lida e moeda por origem)', () => {
  const box0 = (i) => {
    const b = new Uint8Array(w.memory.buffer, w.pfb_hud_boxes_ptr(), 32);
    return [b[i * 4], b[i * 4 + 1] << 24 >> 24, b[i * 4 + 2], b[i * 4 + 3]];
  };
  const ck = (v) => v;
  // o boot do JS publica o códice (loadCodice -> pfb_codex_set): os bits do
  // próprio ladrão (estilete + roupas) entram aqui
  w.pfb_codex_set(0);
  // o ladrão do modo debug (estilete + roupas): os dois quadros lidos desde
  // a primeira run (CODEX_DEFAULT), moeda e matéria nenhuma
  w.pfb_debug_start(1, 0, 0, 1, 0, 5150);
  ensureViews();
  if (!ck('1', w.pfb_hud_boxes() === 2)) return false;
  if (!ck('1a', box0(0)[0] === 0x21 && box0(0)[1] === -2 && box0(0)[2] === 17)) return false; // '!'
  if (!ck('1b', box0(1)[0] === 0x5D && box0(1)[1] === -2 && box0(1)[2] === 17)) return false; // ']'
  // a matéria: § com a coroa na mão, ¤ quando é o fragmento (e ela sozinha)
  w.pfb_debug_start(1, 0, 0, 1, 2, 5151);
  ensureViews();
  if (!ck('2', w.pfb_hud_boxes() === 3)) return false;
  if (!ck('2a', box0(0)[0] === 0xA7 && box0(0)[1] === -1 && box0(0)[2] === 5)) return false;
  w.pfb_debug_start(1, 0, 0, 1, 1, 5152);
  ensureViews();
  if (!ck('3', w.pfb_hud_boxes() === 3 && box0(0)[0] === 0xA4 && box0(0)[1] === -1 && box0(0)[2] === 5)) return false;
  // a moeda por TIPO de origem: 5 moedas do térreo + 3 insígnias do andar 2
  // — dois quadros, o contador em cada um, quadro vazio nenhum
  w.pfb_debug_start(1, 0, 5 | (3 << 5), 1, 0, 5153);
  ensureViews();
  if (!ck('4', w.pfb_hud_boxes() === 4)) return false;
  if (!ck('4a', box0(2)[0] === 0xA2 && box0(2)[1] === 0 && box0(2)[2] === 0 && box0(2)[3] === 5)) return false;
  if (!ck('4b', box0(3)[0] === 0xA2 && box0(3)[1] === 1 && box0(3)[3] === 3)) return false;
  // a peça DESCONHECIDA não entra no HUD: o sabre na mão sem a leitura; lida
  // a frase, o '!' volta na cor da Guarda
  w.pfb_codex_set(0); // só o próprio do ladrão (estilete + roupas)
  w.pfb_debug_start(4, 0, 0, 1, 0, 5154);
  ensureViews();
  if (!ck('5', w.pfb_hud_boxes() === 1 && box0(0)[0] === 0x5D)) return false;
  w.pfb_debug_lore(13); // a frase do sabre entra no códice
  w.pfb_debug_start(4, 0, 0, 1, 0, 5155);
  ensureViews();
  if (!ck('6', w.pfb_hud_boxes() === 2 && box0(0)[0] === 0x21 && box0(0)[2] === 19)) return false;
  // a leitura do sabre não vaza para os cenários da fase 6: o códice volta
  // ao padrão (só o próprio do ladrão)
  w.pfb_debug_codex_clear();
  w.pfb_codex_set(0);
  return true;
});

// ---------- 2. cenários de morte/alerta ----------
function findCell(pred) {
  for (let y = 1; y < Hd - 1; y++)
    for (let x = 1; x < Wd - 1; x++) {
      const p = w.pfb_debug_probe(x, y);
      if (pred(p, x, y)) return { x, y, p };
    }
  return null;
}

// todas as células que passam no pred (cenários de geometria varrem
// candidatos até um que complete a janela sem despertar o olhar dela)
function findCells(pred) {
  const out = [];
  for (let y = 1; y < Hd - 1; y++)
    for (let x = 1; x < Wd - 1; x++) {
      const p = w.pfb_debug_probe(x, y);
      if (pred(p, x, y)) out.push({ x, y, p });
    }
  return out;
}

// preenchimento BFS de rota a partir de um tile (métrica do jogo: paredes e
// pilares importam) — os cenários de decaída precisam posicionar ELA fora do
// alcance que a patrulha cobre na janela do teste
function bfsFill(from) {
  const m = new Uint8Array(w.memory.buffer, w.pfb_debug_map_ptr(), Wd * Hd);
  const D = new Int32Array(Wd * Hd).fill(-1);
  const q = [[from.x, from.y]];
  D[from.y * Wd + from.x] = 0;
  while (q.length) {
    const [x, y] = q.shift();
    const d = D[y * Wd + x];
    for (const [dx, dy] of [[0, -1], [0, 1], [-1, 0], [1, 0]]) {
      const nx = x + dx, ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= Wd || ny >= Hd) continue;
      const j = ny * Wd + nx;
      if (D[j] !== -1) continue;
      const t = m[j];
      if (t === 35 || t === 48) continue; // parede/pilar
      D[j] = d + 1;
      q.push([nx, ny]);
    }
  }
  return D;
}
function place(x, y) { w.pfb_debug_place(x, y); }

// tríade pilar-piso: coluna com piso claro em ambos os lados. Com
// `pfb_debug_bas_place`, dá geometria DETERMINÍSTICA aos cenários de IA:
// pilar no meio bloqueia o LOS, a rota em volta dele fica curta (ouvido claro
// é raio 5 de ROTA, não chebyshev) e a morte por proximidade fica fora de
// alcance: no castelo o olhar mata até d=3 e sempre com LOS (a raspa a d<=2
// acende o olho mesmo sem LOS, mas o golpe de olhar recheca o LOS). O palácio
// do térreo tem colunata em todo salão — sempre existe.
function pillarPair() {
  const m = new Uint8Array(w.memory.buffer, w.pfb_debug_map_ptr(), Wd * Hd);
  for (let y = 2; y < Hd - 2; y++)
    for (let x = 1; x < Wd - 1; x++) {
      if (m[y * Wd + x] !== 48) continue; // pilar
      const t = (xx, yy) => m[yy * Wd + xx];
      if (t(x, y - 1) === 46 && t(x, y - 2) === 46 && t(x, y + 1) === 46 && t(x, y + 2) === 46)
        return { player: { x, y: y - 2 }, bas: { x, y: y + 1 } };
    }
  return null;
}

// rota 4-dir no mapa cru (portas contam como abertas): é a métrica que o
// jogo usa para AUDIR ruído (paredes e pilares importam, não chebyshev)
function routeDist(from, to) {
  const m = new Uint8Array(w.memory.buffer, w.pfb_debug_map_ptr(), Wd * Hd);
  const seen = new Uint8Array(Wd * Hd);
  const q = [[from.x, from.y, 0]];
  seen[from.y * Wd + from.x] = 1;
  while (q.length) {
    const [x, y, d] = q.shift();
    if (x === to.x && y === to.y) return d;
    for (const [dx, dy] of [[0, -1], [0, 1], [-1, 0], [1, 0]]) {
      const nx = x + dx, ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= Wd || ny >= Hd) continue;
      const j = ny * Wd + nx;
      if (seen[j]) continue;
      const t = m[j];
      if (t === 35 || t === 48) continue; // parede/pilar
      seen[j] = 1;
      q.push([nx, ny, d + 1]);
    }
  }
  return 1 / 0;
}

function scenario(name, fn) {
  w.pfb_new_game(1234567);
  const r = fn();
  console.log(`${r ? 'PASS' : 'FAIL'} - ${name}`);
  return r;
}

// 2a. olhar mútuo → morte (motivo 1) — aquece 15 ticks para passar o GRACE.
// O olhar dela é DIRECIONADO: célula tem que estar dentro do cone (bit3) —
// e em terra CLARA (o gate unificado: quem o modelo já considera invisível —
// sombra parada, corredor entrado sem testemunha — não morre de olhar). A
// régua aqui é a do CASTELO (andar 1): GAZE_R - 1 = 3 tiles.
const gaze = scenario('gaze mata (O OLHAR TE ENCONTROU)', () => {
  w.pfb_new_game(1234567);
  for (let k = 0; k < 40; k++) { w.pfb_step(0); pump(); }
  const m = new Uint8Array(w.memory.buffer, w.pfb_debug_map_ptr(), Wd * Hd);
  const c = findCell((p, x, y) => {
    const d = (p >> 2) & 63;
    return m[y * Wd + x] === 46 && (p & 1) && (p & 2) && d >= 2 && d <= 3 && (d <= 2 || ((p >> 8) & 1));
  });
  if (!c) return false;
  place(c.x, c.y);
  w.pfb_step(0); pump();
  return stats[0] === 2 && stats[1] === 1;
});

// 2a-bis. a FRONTEIRA do tutorial: no castelo o olhar é 3 (GAZE_R - 1) — em
// terra clara, com LOS e cone a 4 tiles, ela NÃO mata. O caso positivo acima
// mata igual nas duas réguas; é este que separa 3 de 4. A varredura de seeds
// procura uma célula de cone limpa a exatamente 4 tiles: a primeira que serve
// (9876) é também uma em que ela não fecha a distância no tick — se o passo
// dela aproximasse, a fronteira ficaria confundida com o toque.
const gazeFora = scenario('gaze do castelo não mata a 4 tiles (GAZE_R - 1)', () => {
  for (const seed of [1234567, 777, 4242, 9876, 24680, 13579]) {
    w.pfb_new_game(seed);
    for (let k = 0; k < 40; k++) { w.pfb_step(0); pump(); }
    const m = new Uint8Array(w.memory.buffer, w.pfb_debug_map_ptr(), Wd * Hd);
    const c = findCell((p, x, y) => {
      const d = (p >> 2) & 63;
      return m[y * Wd + x] === 46 && (p & 1) && (p & 2) && d === 4 && ((p >> 8) & 1);
    });
    if (!c) continue;
    place(c.x, c.y);
    w.pfb_step(0); pump();
    // se ela fechou (ou abriu) a distância no tick, a fronteira não é
    // testável nesta seed: o golpe de olhar lê o d2 DEPOIS do passo dela
    const d1 = Math.max(Math.abs(stats[5] - stats[3]), Math.abs(stats[6] - stats[4]));
    if (d1 !== 4) continue;
    return stats[0] === 1;
  }
  return false;
});

// 2b. toque → morte (motivo 2) — identidade da fase 2: com o HP cheio, ela
// mata IGUAL (o toque dela não lê HP, não lê armadura: ela nunca poupa)
const touch = scenario('toque mata (AS ESCAMAS)', () => {
  w.pfb_new_game(1234567);
  for (let k = 0; k < 40; k++) { w.pfb_step(0); pump(); }
  const c = findCell((p) => (p & 1) && ((p >> 2) === 1));
  if (!c) return false;
  place(c.x, c.y);
  if (stats[24] !== 4) return false; // vida CHEIA: não negocia com ELA
  w.pfb_step(0); pump();
  return stats[0] === 2 && stats[1] === 2;
});

// 2c. ruído → IA investiga. Geometria dona do teste: ela do outro lado de um
// pilar (sem LOS) e o passo escolhido por ROTA <= 4, dentro do ouvido claro
// de raio 5 e fora do horizonte de morte (no castelo o olhar mata até d=3 e
// sempre com LOS).
const alert = scenario('ruído acorda IA (EV_ALERT -> INVEST)', () => {
  w.pfb_new_game(1234567);
  for (let k = 0; k < 40; k++) { w.pfb_step(0); pump(); }
  const pair = pillarPair();
  if (!pair) return false;
  w.pfb_debug_bas_place(pair.bas.x, pair.bas.y);
  place(pair.player.x, pair.player.y);
  const m = new Uint8Array(w.memory.buffer, w.pfb_debug_map_ptr(), Wd * Hd);
  const dirs = [[-1, 0, 4], [1, 0, 8], [0, -1, 1], [0, 1, 2]];
  let bit = 0;
  for (const [dx, dy, b] of dirs) {
    const tx = pair.player.x + dx, ty = pair.player.y + dy;
    const t = m[ty * Wd + tx];
    if (t !== 46) continue; // passo em terra clara: raio de ouvido 5
    if (routeDist({ x: tx, y: ty }, pair.bas) <= 4) { bit = b; break; }
  }
  if (!bit) return false;
  const sx = stats[3], sy = stats[4];
  w.pfb_step(bit);
  if (stats[3] === sx && stats[4] === sy) return false; // o passo não afetou
  pump();
  return stats[7] === 1 && !!evSeen[10];
});

// ---- geometria do esconderijo de corredor: donos da fronteira e do olhar ----
// fronteira sala→corredor: tile de SALA caminhável (terra clara/sombra/água)
// com vizinho de CORREDOR caminhável. Portas e escadas fora: o passo nelas
// não é passada (porta consome o turno, escada troca o andar).
function findCorridorBoundary(roomOf) {
  const okT = (xx, yy) => [46, 44, 61].includes(wmap[yy * Wd + xx]); // '.' ',' '='
  for (let y = 1; y < Hd - 1; y++)
    for (let x = 1; x < Wd - 1; x++) {
      if (roomOf(x, y) < 0 || !okT(x, y) || !(w.pfb_debug_probe(x, y) & 1)) continue;
      for (const [dx, dy] of [[0, -1], [0, 1], [-1, 0], [1, 0]]) {
        const cx2 = x + dx, cy2 = y + dy;
        if (cx2 < 0 || cy2 < 0 || cx2 >= Wd || cy2 >= Hd) continue;
        if (roomOf(cx2, cy2) >= 0 || !okT(cx2, cy2) || !(w.pfb_debug_probe(cx2, cy2) & 1)) continue;
        return { room: { x, y }, corr: { x: cx2, y: cy2 }, dx, dy };
      }
    }
  return null;
}

// ela olhando a boca: tile de corredor a cheb 3..4 do tile de corredor do
// par, com LOS + cone sobre ele — a geometria que era sentença de morte no
// contrato antigo. bas_place ANTES do probe: o cone é da posição dela.
function basStareMouth(corr, roomOf) {
  for (let dy = -4; dy <= 4; dy++)
    for (let dx = -4; dx <= 4; dx++) {
      if (Math.max(Math.abs(dx), Math.abs(dy)) < 3) continue;
      const sx = corr.x + dx, sy = corr.y + dy;
      if (sx < 1 || sy < 1 || sx >= Wd - 1 || sy >= Hd - 1) continue;
      if (roomOf(sx, sy) >= 0 || !(w.pfb_debug_probe(sx, sy) & 1)) continue;
      w.pfb_debug_bas_place(sx, sy);
      const p = w.pfb_debug_probe(corr.x, corr.y);
      if ((p & 2) && ((p >> 8) & 1)) return { x: sx, y: sy };
    }
  return null;
}

// ponto cego dela: corredor longe de rota (> 6) da fronteira e, depois de
// colocada, SEM LOS para nenhum dos dois tiles do par
function basBlindSpot(boundary, roomOf) {
  for (let y = 1; y < Hd - 1; y++)
    for (let x = 1; x < Wd - 1; x++) {
      if (roomOf(x, y) >= 0 || !(w.pfb_debug_probe(x, y) & 1)) continue;
      if (routeDist({ x, y }, boundary.room) <= 6 || routeDist({ x, y }, boundary.corr) <= 6) continue;
      w.pfb_debug_bas_place(x, y);
      if (!(w.pfb_debug_probe(boundary.room.x, boundary.room.y) & 2) &&
          !(w.pfb_debug_probe(boundary.corr.x, boundary.corr.y) & 2)) return { x, y };
    }
  return null;
}

const aiCorr = () => new DataView(w.memory.buffer, w.pfb_debug_ai(), 36).getUint32(32, true); // AI_DBG[8] = CORR

// 2c-bis. corredor esconde: a prova de entrada. Ela não te viu entrar (ponto
// cego, longe de rota) → CORR 1: ela olha na sua direção do meio do corredor
// (LOS + cone, d 3..4) e NADA acontece — sem raspa, sem caça, sem olhar.
// Toque (d<=1) e barulho ficam de pé: esconderijo não é fantasia.
const corridorHide = scenario('corredor esconde: entrada sem testemunha, olhar morto la dentro', () => {
  w.pfb_new_game(1234567);
  for (let k = 0; k < 40; k++) { w.pfb_step(0); pump(); }
  const roomOf = (x, y) => w.pfb_debug_room_of(x, y);
  const boundary = findCorridorBoundary(roomOf);
  if (!boundary) return false;
  const blind = basBlindSpot(boundary, roomOf);
  if (!blind) return false;
  // jogador na boca da sala + um tick de escuta com ela no ponto cego: zera
  // o SEEN_LAST (o aquecimento pode ter deixado o olho dela no spawn)
  place(boundary.room.x, boundary.room.y);
  w.pfb_step(0); pump();
  if (stats[0] !== 1) return false;
  w.pfb_debug_bas_place(blind.x, blind.y); // ela de volta ao cego (a patrulha andou)
  const fx = stats[3], fy = stats[4];
  const dirBit = boundary.dy < 0 ? 1 : boundary.dy > 0 ? 2 : boundary.dx < 0 ? 4 : 8;
  w.pfb_step(dirBit); pump(); // a entrada: CORR tem que nascer 1
  if (stats[3] !== fx + boundary.dx || stats[4] !== fy + boundary.dy) return false;
  if (aiCorr() !== 1) return false;
  // ela CRUZA e olha na sua direção de dentro do corredor: no contrato
  // antigo era morte por olhar no mesmo tick. O gate novo: quem não viu
  // entrar não vê lá dentro — vivo, e o corredor continua 1
  if (!basStareMouth(boundary.corr, roomOf)) return false;
  w.pfb_step(0); pump();
  return stats[0] === 1 && aiCorr() === 1;
});

// 2c-ter. o controle: a MESMA geometria, entrada VISTA — o corredor não
// esconde de quem viu: CORR 2 e o olhar mata no próprio tick da entrada.
const corridorSeen = scenario('corredor não esconde de quem viu: entrada vista, o olhar mata', () => {
  w.pfb_new_game(1234567);
  for (let k = 0; k < 40; k++) { w.pfb_step(0); pump(); }
  const roomOf = (x, y) => w.pfb_debug_room_of(x, y);
  const boundary = findCorridorBoundary(roomOf);
  if (!boundary) return false;
  if (!basStareMouth(boundary.corr, roomOf)) return false; // ela já olhando a boca
  place(boundary.room.x, boundary.room.y);
  const dirBit = boundary.dy < 0 ? 1 : boundary.dy > 0 ? 2 : boundary.dx < 0 ? 4 : 8;
  w.pfb_step(dirBit); pump(); // a entrada VISTA: olhar no mesmo tick
  return stats[0] === 2 && stats[1] === 1 && aiCorr() === 2;
});

// 2d. o rastro: cada passo dela deixa escamas para trás. Dona da geometria:
// ela no salão, jogador longe — 60 ticks de patrulha obrigam a andar de
// verdade (na nova planta o spawn natural pode formar prowl em cima do
// spawn do jogador e paralisá-la).
const trail = scenario('o corpo dela deixa rastro de escamas', () => {
  w.pfb_new_game(1234567);
  for (let k = 0; k < 60; k++) { w.pfb_step(0); pump(); }
  // ela no salão DEPOIS do aquecimento: o aquecimento muda onde a patrulha
  // a deixa — o teste comanda a geometria a partir do estado imóvel
  const pair = pillarPair();
  if (!pair) return false;
  w.pfb_debug_bas_place(pair.bas.x, pair.bas.y);
  const far = findCell((p) => (p & 1) && ((p >> 2) >= 12));
  if (!far) return false;
  place(far.x, far.y);
  for (let k = 0; k < 60; k++) { w.pfb_step(0); pump(); }
  const body = new Uint8Array(w.memory.buffer, w.pfb_debug_body_ptr(), 49);
  const len = body[0];
  if (len < 1 || len > 24) return false;
  const hx = stats[5], hy = stats[6];
  for (let k = 0; k < len; k++) {
    const x = body[1 + k * 2], y = body[2 + k * 2];
    if (x >= Wd || y >= Hd) return false;
  }
  // invariante real: o par MAIS RECENTE (a célula que a cabeça ACABOU de
  // deixar) jamais é a posição atual — o render também pula essa sobreposição
  if (body[1] === hx && body[2] === hy) return false;
  // fim do rastro (último par) tem que ser posição diferente do primeiro (ela andou)
  const fx = body[1], fy = body[2];
  const lx = body[1 + (len - 1) * 2], ly = body[2 + (len - 1) * 2];
  return fx !== lx || fy !== ly;
});

// ---------- 2e. medo: exposição sobe, AUSÊNCIA desce (devagar) ----------
const fear = scenario('medo: sobe com exposição, desce LONGE dela (histerese)', () => {
  w.pfb_new_game(1234567);
  for (let k = 0; k < 40; k++) { w.pfb_step(0); pump(); }
  const pair = pillarPair();
  if (!pair) return false;
  w.pfb_debug_bas_place(pair.bas.x, pair.bas.y); // ela no salão: LOS de 6-8 existe
  // tile com LOS dela a 6..8: exposição média (ganho 3/tick). FORA do cone
  // dela: o cenário mede o medo de VER, não de ser visto (o que viraria caça)
  const near = findCell((p) => {
    const d = (p >> 2) & 63;
    return (p & 1) && (p & 2) && d >= 6 && d <= 8 && !((p >> 8) & 1);
  });
  if (!near) return false;
  place(near.x, near.y);
  let f0 = stats[18];
  for (let k = 0; k < 3; k++) { w.pfb_step(0); pump(); if (stats[0] !== 1) return false; }
  const f1 = stats[18];
  if (f1 <= f0) return false; // subiu (com LOS médio)
  // foge para longe (d >= 14, sem relevância de LOS): começa a queda lenta.
  // A ausência que decai não pode ser interrompida pela patrulha cruzando o
  // LOS: recolocamos ELA numa rota >= 20 do esconderijo — a patrulha cobre
  // <= 10 tiles em 60 ticks, e mesmo assim a visão dele alcança só 8.
  const far = findCell((p) => (p & 1) && ((p >> 2) >= 14));
  if (!far) return false;
  place(far.x, far.y);
  const D = bfsFill(far);
  let hide = null;
  for (let i = 0; i < D.length && !hide; i++) if (D[i] >= 20) hide = { x: i % Wd, y: (i / Wd) | 0 };
  if (hide) w.pfb_debug_bas_place(hide.x, hide.y);
  else return false; // sem esconderijo longe o bastante, o cenário falha honestamente
  for (let k = 0; k < 60; k++) { w.pfb_step(0); pump(); if (stats[0] !== 1) return false; }
  const f2 = stats[18];
  return f2 < f1; // caiu — e o ritmo LENTO é o ponto: não zera num tick só
});

// ---------- 2f. alucinações nascem conforme o nível ----------
const haunt = scenario('alucinações: pânico gera fantasmas/falso B em tela', () => {
  w.pfb_new_game(1234567);
  const fptr = w.pfb_debug_fear_ptr();
  const fdv = new DataView(w.memory.buffer, fptr, 20);
  const nGhosts = () => fdv.getUint32(8, true);  // AI_DBG_FEAR[2]
  const fakeBOn = () => fdv.getUint32(12, true); // AI_DBG_FEAR[3]
  let sawGhost = false, sawFake = false;
  for (let k = 0; k < 400 && !(sawGhost && sawFake); k++) {
    // re-injeta: mantém o nível 3 (o trauma sozinho segura só até metade do pico)
    if (k % 25 === 0) w.pfb_debug_fear(80);
    w.pfb_step(0); pump();
    if (stats[0] !== 1) return false;
    w.pfb_debug_fear_ptr(); // atualiza o espelho do fantasma antes de ler
    if (nGhosts() > 0) sawGhost = true;
    if (fakeBOn() > 0) sawFake = true;
  }
  return sawGhost && sawFake;
});

// ---------- 2g. O TOPO NÃO MATA: medo em 100 é teatro, não morte ----------
const collapse = scenario('o medo NUNCA mata: 100 sustenta o caos, sem morte (e decai)', () => {
  w.pfb_new_game(1234567);
  for (let k = 0; k < 40; k++) { w.pfb_step(0); pump(); }
  const far = findCell((p) => (p & 1) && ((p >> 2) >= 14)); // sem ela por perto
  if (!far) return false;
  place(far.x, far.y);
  w.pfb_debug_fear(100); // o COLAPSO, forçado
  for (let k = 0; k < 240; k++) { w.pfb_step(0); pump(); if (stats[0] !== 1) return false; }
  // 240 ticks parado longe: do teto (98+) sangrou só até a cicatriz (~50,
  // metade do pico), vivo todo instante — o drama mora na travessia, não na
  // lápide
  return stats[18] <= 100 && stats[18] >= 30 && stats[18] < 100;
});

// ---------- 2g-bis. freio do limiar: a subida final cansa ----------
// Sem o freio, 80 + (+3/tick) chega a 100 (colapso) em 7 ticks: o jogador
// morre atravessando os efeitos em vez de vendo-os. O freio (72+: metade,
// 86+: um quarto) estica a subida para uns 16+ ticks — tempo de o mundo
// inteiro quebrar na tela antes de apagar.
const brake = scenario('freio do limiar: perto do 100, a subida cansa', () => {
  w.pfb_new_game(1234567);
  for (let k = 0; k < 40; k++) { w.pfb_step(0); pump(); }
  const pair = pillarPair();
  if (!pair) return false;
  w.pfb_debug_bas_place(pair.bas.x, pair.bas.y); // LOS 6-8 garantida no salão  // candidatos de exposição média FORA do cone: um que a patrulha não faça
  // cruzar a face dela na janela (o pico de ELA TE VIU não é o medo do freio,
  // é outro sistema — então o cenário varre, com jogo LIMPO a cada candidato)
  const cands = findCells((p) => {
    const d = (p >> 2) & 63;
    return (p & 1) && (p & 2) && d >= 6 && d <= 8 && !((p >> 8) & 1);
  });
  for (const near of cands) {
    w.pfb_new_game(1234567); // estado limpo: a caçada de um candidato não vaza no outro
    for (let k = 0; k < 40; k++) { w.pfb_step(0); pump(); }
    w.pfb_debug_bas_place(pair.bas.x, pair.bas.y);
    place(near.x, near.y);
    w.pfb_debug_fear(80);
    for (let k = 0; k < 10; k++) {
      w.pfb_step(0); pump();
      if (stats[0] !== 1) break; // morreu? candidato inválido, próximo
    }
    if (stats[0] === 1 && stats[18] < 95) return true; // 10 ticks expostos e ainda <95
  }
  return false;
});

// ---------- 2h. trauma: METADE do pico NUNCA decai ----------
// O design diz "o susto fica preso no corpo": depois de um pico 60, o medo
// desce até 30 e PARA — a cicatriz acompanha você até o fim da run (assombrado,
// não condenado: escapar de uma caçada não é sentença de morte).
const trauma = scenario('medo: o pico deixa cicatriz (nunca cai de metade)', () => {
  w.pfb_new_game(1234567);
  for (let k = 0; k < 40; k++) { w.pfb_step(0); pump(); }
  const far = findCell((p) => (p & 1) && ((p >> 2) >= 14));
  if (!far) return false;
  place(far.x, far.y);
  w.pfb_debug_fear(60); // um quase-morte: pico 60
  for (let k = 0; k < 200; k++) { w.pfb_step(0); pump(); if (stats[0] !== 1) return false; }
  return stats[18] >= 30; // 200 ticks calmo depois: em 30 — ficou preso
});

// ---------- 2h-bis. o topo só avança pelo que você VÊ ----------
// Susto miúdo (creep: d<=3 sem LOS +2/tick) não empurra o topo: no 90+, nenhum
// sinal sim preço sobe o medo — só a VISÃO dela move a descida final. Parado
// longe, o medo até cai.
const sightOnly = scenario('freio do limiar: susto miudo nao empurra o topo', () => {
  w.pfb_new_game(1234567);
  for (let k = 0; k < 40; k++) { w.pfb_step(0); pump(); }
  const far = findCell((p) => (p & 1) && ((p >> 2) >= 14)); // sem creep, sem visão
  if (!far) return false;
  place(far.x, far.y);
  w.pfb_debug_fear(90);
  for (let k = 0; k < 50; k++) { w.pfb_step(0); pump(); if (stats[0] !== 1) return false; }
  return stats[18] <= 90; // 50 ticks sem vê-la: não subiu um ponto — e decaindo
});

// ---------- 2i. pavor ambiente: o lugar sobe o medo sozinho ----------
// Sem vê-la UMA vez, parado longe: o medo rasteja até o teto da profundidade.
const ambient = scenario('pavor ambiente: longe dela, o medo rasteja sozinho', () => {
  w.pfb_new_game(1234567);
  for (let k = 0; k < 40; k++) { w.pfb_step(0); pump(); }
  const far = findCell((p) => (p & 1) && ((p >> 2) >= 14));
  if (!far) return false;
  place(far.x, far.y);
  const f0 = stats[18];
  for (let k = 0; k < 340; k++) { w.pfb_step(0); pump(); if (stats[0] !== 1) return false; }
  return stats[18] >= 6 && stats[18] > f0; // teto ambiente do térreo, sem exposição
});

// ---------- 2i-bis. tensão no CALMO: sussurro sem evidência nenhuma ----------
// No nível 0 nada visual acontece — mas o sussurro raro chega: a paranoia
// começa ANTES do medo ter corpo. (Determinístico: o tick cruza 1/240.)
const calmWhisper = scenario('calmo: sussurro raro, medo nenhum (paranoia nasce antes)', () => {
  w.pfb_new_game(1234567);
  for (let k = 0; k < 40; k++) { w.pfb_step(0); pump(); }
  const far = findCell((p) => (p & 1) && ((p >> 2) >= 14));
  if (!far) return false;
  place(far.x, far.y);
  const w0 = evSeen[18] || 0;
  for (let k = 0; k < 300; k++) { w.pfb_step(0); pump(); if (stats[0] !== 1) return false; }
  return (evSeen[18] || 0) > w0 && stats[18] < 30; // nível calmo, mas o ouvido já mente
});

// ---------- 2j. sibilo próximo: a fala dela nasce no RT (evento 22) ----------
// A decisão (quando sopra, se cala de propósito, períodos por coroa/medo)
// migrou de web/game.js para basilisk.rs — o gate agora VERIFICA os dois
// lados: (a) dentro do raio, EV_SIBILO chega (janela de 24 ticks: 2
// tentativas do período, silêncio proposital de 38%); (b) FORA do raio,
// evento 22 com d > 6 é o gate do raio quebrado. A checagem usa a posição
// PÓS-TURNO (stats logo após o pfb_step): é a mesmíssima que o sibilo_tick
// usou para decidir — ela pode cruzar o raio NO tick (d pré > 6, d pós <= 5),
// e isso é fala legítima; o que é regressão é falar com d pós > 6.
//
// GEOMETRIA COMANDADA, POR DESIGN (ver ARCHITECTURE §3.3): o teleporte
// discreto (não ticka o jogo) só existirá porque ela raramente re-entra no
// raio por passeio natural numa janela curta — a fidelidade da cadência vem
// da distribuição por seed (40 tentativas), não do passeio orgânico.
const sib = scenario('sibilo próximo: fala DENTRO do raio, silêncio FORA (evento 22)', () => {
  let sibOK = false, fora = 0;
  for (let attempt = 1; attempt <= 40 && !sibOK; attempt++) {
    w.pfb_new_game(1000 + attempt * 7919);
    for (let k = 0; k < 40; k++) { w.pfb_step(0); pump(); } // aquecimento
    if (stats[0] !== 1) continue;
    // pousa ela (teletransporte discreto, não ticka) em CÉLULA a 3 tiles do jogador
    const px = stats[3], py = stats[4];
    const cheb = (x, y) => Math.max(Math.abs(x - px), Math.abs(y - py));
    let spot = null;
    for (let y = 1; y < Hd - 1 && !spot; y++)
      for (let x = 1; x < Wd - 1 && !spot; x++) {
        if (w.pfb_debug_probe(x, y) & 1 && cheb(x, y) === 3) spot = { x, y };
      }
    if (!spot) continue;
    w.pfb_debug_bas_place(spot.x, spot.y);
    let prev = evSeen[22] || 0, dentro = 0;
    for (let k = 0; k < 24; k++) {
      w.pfb_step(0); pump();
      if (stats[0] !== 1) break;
      const d = Math.max(Math.abs(stats[5] - stats[3]), Math.abs(stats[6] - stats[4]));
      const now = evSeen[22] || 0;
      if (now > prev) {
        if (d > 6) { fora += now - prev; } else { dentro += now - prev; }
        prev = now;
      }
    }
    if (stats[0] === 1 && dentro > 0) sibOK = true;
  }
  return sibOK && fora === 0;
});

// ---------- 2k. diff de render: a máscara nasce no Rust ----------
// O diff byte-a-byte que era do JS (prevGrid) agora é produzido em
// render() (ui.rs): bitmap de células de TELA mudadas + full flag + câmera.
const renderDiff = scenario('diff de render: bitmap nasce no RT, zera no ack', () => {
  w.pfb_new_game(1234567);
  const dp = new Uint8Array(w.memory.buffer, w.pfb_diff_ptr(), 227);
  w.pfb_step(16); pump(); // esperar: o andar vivo (ela ronda, rastro, dica) marca células
  let any = false;
  for (let k = 3; k < 227; k++) if (dp[k]) { any = true; break; }
  w.pfb_diff_ack(); // o "frame" consumiu: flags + bitmap zeram
  const cleared = dp[0] === 0 && dp.every((b, i) => (i >= 3 ? b === 0 : true));
  // a câmera publicada respeita as bordas DO VIEWPORT (o clamp nasceu no RT):
  // camX <= W-56 e camY <= H-32 — atrás disso era bound tautológico
  // (< stats[16] jamais falha dado o clamp); no andar 56x32: só o 0
  const camOk = dp[1] <= stats[16] - 56 && dp[2] <= stats[17] - 32;
  return any && cleared && camOk;
});

// ---------- 2l. contrato do diff: bitmap == byte-a-byte real ----------
// A PINTURA em canvas vive no navegador (não há teste headless dela), mas o
// CONTRATO do glue sim: emulação do "prevGrid" que morreu — a máscara do
// Rust tem que ser EXATAMENTE as células de TELA cujo [ch,attr] mudou desde
// o último consumo, e bit0 tem que significar janela/andar/tela mudou.
// 120 passos por tentativa (movimento, porta, rastro dela, escada);
// teleporte nenhum aqui — o teste come HONESTO o passeio natural.
const diffContract = scenario('contrato do diff: bitmap == byte-a-byte real (120 passos)', () => {
  const VWX = 56, VHX = 32;
  for (let attempt = 1; attempt <= 8; attempt++) {
    w.pfb_new_game(987654 + attempt * 7919);
    ensureViews();
    w.pfb_diff_ack(); // baseline limpo: acompanha só o que vier a partir daqui
    const dp = new Uint8Array(w.memory.buffer, w.pfb_diff_ptr(), 227);
    // snapshot inicial: o viewport JÁ composição pelo new_game (o diff dele
    // tinha que caber no ack acima)
    let snap = null;
    snap = { camX: dp[1], camY: dp[2], w: Wd, h: Hd, depth: stats[2], b: new Uint8Array(VWX * VHX * 2) };
    const read = (sx, x, y, b) => { // copia células [ch,attr] do viewport para o snapshot
      const wi = (b.camY + ((sx / VWX) | 0)) * b.w + b.camX + (sx % VWX);
      b.b[sx * 2] = grid[wi * 2]; b.b[sx * 2 + 1] = grid[wi * 2 + 1];
    };
    for (let sx = 0; sx < VWX * VHX; sx++) read(sx, 0, 0, snap);
    let steps = 0, bad = 0, bits = 0;
    for (let k = 0; k < 120; k++) {
      w.pfb_step([0, 16, 1, 2, 4, 8][k % 6]); pump();
      if (stats[0] !== 1) break;
      ensureViews();
      steps++;
      const full = (dp[0] & 1) !== 0;
      const changedWin = snap.camX !== dp[1] || snap.camY !== dp[2]
        || snap.w !== Wd || snap.h !== Hd || snap.depth !== stats[2];
      // bit0 <=> janela/andar mudou (a telha de estado acompanha DEPTH aqui:
      // STATE sai do jogo = break acima)
      if (full !== changedWin) bad++;
      if (!full) {
        for (let si = 0; si < VWX * VHX; si++) {
          const wi = (dp[2] + ((si / VWX) | 0)) * Wd + dp[1] + (si % VWX);
          const same = grid[wi * 2] === snap.b[si * 2] && grid[wi * 2 + 1] === snap.b[si * 2 + 1];
          const bit = (dp[3 + (si >> 3)] & (1 << (si & 7))) !== 0;
          if (bit) bits++;
          if (bit === same) { bad++; break; }
        }
      }
      // confirma o consumo EXATAMENTE como o glue pintaria: snapshot do frame
      const fresh = { camX: dp[1], camY: dp[2], w: Wd, h: Hd, depth: stats[2], b: new Uint8Array(VWX * VHX * 2) };
      for (let sx = 0; sx < VWX * VHX; sx++) read(sx, 0, 0, fresh);
      snap = fresh;
      w.pfb_diff_ack();
    }
    if (steps >= 60 && bad === 0 && bits > 0) return true;
  }
  return false;
});

// ---------- 2.5. pensamentos: a voz da cabeça na barra ----------
// A barra fala SÓ com o pensamento (attr 16) — dicas fixas não existem
// mais. Troca com o medo (lúcido -> delírio), e na volta (a matéria na mão)
// só existe o pool de fuga — linha exata do pool calmo do fragmento, sem
// listas duplicadas no teste
const thought = scenario('pensamentos: a voz muda com o medo; na volta, só fuga (attr 16)', () => {
  w.pfb_new_game(1234567);
  for (let k = 0; k < 110; k++) { w.pfb_step(0); pump(); } // passa o anúncio do andar (18 ticks)
  if (stats[0] !== 1) return false;
  const ui = new Uint8Array(w.memory.buffer, w.pfb_ui_ptr(), 56 * 2);
  const s0 = () => { let i = 0; while (i < 56 && ui[i * 2] === 0) i++; return i; };
  const msg = () => { let s = ''; for (let i = s0(); i < 56; i++) { if (ui[i * 2] === 0) break; s += String.fromCharCode(ui[i * 2]); } return s; };
  const attr = () => ui[s0() * 2 + 1];
  const A_TH = 16;
  if (attr() !== A_TH) return false; // calmo no castelo: o slot é da voz da cabeça
  const l0 = msg();
  if (!l0) return false;
  // colapso forçado: a voz tem que mudar de registro (delírio) — no máximo
  // no vencimento do hold (96 ticks)
  w.pfb_debug_fear(100);
  let mudou = false;
  for (let k = 0; k < 130 && !mudou; k++) {
    if (k % 25 === 0) w.pfb_debug_fear(100); // re-injeta: o medo decai
    w.pfb_step(0); pump();
    if (stats[0] !== 1) return false;
    if (attr() === A_TH && msg() !== l0) mudou = true;
  }
  if (!mudou) return false;
  // volta: andar REENTRADO (`pfb_debug_floor` -> `enter_floor`: BST volta a
  // PATROL e ela nasce na sala mais longe POR CONSTRUÇÃO — o check não
  // depende de ~300 ticks de patrulha não terem virado caça), medo zerado,
  // o achado na mão — só o pool de fuga existe, e a linha é determinística
  // (pool de 1)
  w.pfb_debug_floor(1);
  for (let k = 0; k < 25; k++) { w.pfb_step(0); pump(); } // passa o anúncio do andar (18)
  if (stats[0] !== 1 || stats[7] !== 0) return false;     // em jogo, ela CALMA
  w.pfb_debug_fear(0);
  w.pfb_debug_give_shard();
  // fase 7: o ping do achado acorda a caça no MESMO tick (a voz da caça fala
  // ANTES do túnel, por desenho) — a prova do pool de volta é o RENDER com a
  // matéria na mão e ela ainda em patrulha, sem o tick do ping
  w.pfb_debug_place(stats[3], stats[4]);
  return stats[0] === 1 && attr() === A_TH
    && msg() === 'SO A ESCADA EXISTE. O RESTO NAO SOU EU';
});

// helpers do NPC (fase 3) — moram antes do playthrough (o bot lê o array)
// LOS entre dois tiles quaisquer (a vista dos SAQUEADORES: a mesma Bresenham
// do grid.rs — paredes/pilares/portas fechadas engolem)
function opaqueJS(x, y) {
  if (x < 0 || y < 0 || x >= Wd || y >= Hd) return true;
  const t = wmap[y * Wd + x];
  if (t === 35 || t === 48) return true;
  if (t === 0x2B) return true; // porta: o smoke trata fechada (BFS conta aberta)
  return false;
}
function losJS(x0, y0, x1, y1) {
  let x = x0, y = y0;
  const dx = Math.abs(x1 - x), dy = Math.abs(y1 - y);
  const sx = x1 >= x ? 1 : -1, sy = y1 >= y ? 1 : -1;
  let err = dx - dy, guard = 0;
  while (guard++ < 128) {
    if (x === x1 && y === y1) return true;
    const e2 = 2 * err;
    if (e2 > -dy) { err -= dy; x += sx; }
    if (e2 < dx) { err += dx; y += sy; }
    if (x === x1 && y === y1) return true;
    if (opaqueJS(x, y)) return false;
  }
  return false;
}
const STRIDE = 24; // NP_STRIDE: layout do NPC no ARCHITECTURE
function npcView() { return new Uint8Array(w.memory.buffer, w.pfb_debug_npc_ptr(), 16 * STRIDE); }
// o NPC que mora naquele tile (índice) ou -1
const NC_MAX = 8, NC_STRIDE = 8; // corpos '¶' saqueáveis: [on,x,y,grupo,saqueável,...]
function corpseAtJS(x, y) {
  const cv = new Uint8Array(w.memory.buffer, w.pfb_debug_corpse_ptr(), NC_MAX * NC_STRIDE);
  for (let i = 0; i < NC_MAX; i++) {
    if (cv[i * NC_STRIDE] === 1 && cv[i * NC_STRIDE + 1] === x && cv[i * NC_STRIDE + 2] === y) return true;
  }
  return false;
}
function npcIndexAt(x, y) {
  const nv = npcView();
  for (let i = 0; i < 16; i++) {
    if (nv[i * STRIDE] === 1 && nv[i * STRIDE + 2] === x && nv[i * STRIDE + 3] === y) return i;
  }
  return -1;
}
function npcGroupCount(g) {
  const nv = npcView();
  let n = 0;
  for (let i = 0; i < 16; i++) if (nv[i * STRIDE] === 1 && nv[i * STRIDE + 1] === g) n++;
  return n;
}
// ---------- 3. playthrough com bot v2 ----------
// Bot "surdo" (pior caso: humano tem o coração/áudio como aviso prévio).
// Estratégia: rota BFS que evita a zona de perigo (LOS ≤9 ou dist ≤3),
// replanejamento periódico, esquiva geométrica com eixo travado e
// desvio do tile quando já está parado sobre o alvo.
const pass = (i) => {
  const t = wmap[i];
  return (t === 0x2E || t === 0x2C || t === 0x3E || t === 0x3C || t === 0x2B || t === 0xA7 || t === 0x3D || t === 0xA5 || t === 0xB6 || t === 0xA4 || t === 0xA2 || t === 0x2A || t === 0x21 || t === 0x5D || t === 0xAA || t === 0x3F || t === 0x25) // 0x3F = objeto da queda '?' (pisável, exame) · 0x25 = escombro '%' (pisável) · 0x3D = água '=' · 0xA5 = caveira '¥' · 0xB6 = corpo '¶' (bocarra) · 0xA4 = fragmento '¤' (pisável, o achado) · 0xA2 = relíquia '¢' (pisável, o saque) · 0x2A = rara '*' (pisável, exame) · 0x21/0x5D = drop '!'/']' (pisável, troca) · 0xAA = oferenda 'ª' (pisável — pisar é tocar a fé: o avoid desvia, o fallback aceita)
    && !npcAt(i % Wd, (i / Wd) | 0); // a casa habitada: NENHUM corpo deixa passar (o bot não luta)
};
// o TERRENO só (o plano desesperado empurra o corpo — o NPC anda e o
// engarrafamento se desfaz; parado esperando era stall de 9000 ticks)
const passT = (i) => {
  const t = wmap[i];
  return t === 0x2E || t === 0x2C || t === 0x3E || t === 0x3C || t === 0x2B || t === 0xA7 || t === 0x3D || t === 0xA5 || t === 0xB6 || t === 0xA4 || t === 0xA2 || t === 0x2A || t === 0x21 || t === 0x5D || t === 0xAA || t === 0x3F || t === 0x25;
};
// o NPC naquele tile (fase 3: stride 24 — layout no ARCHITECTURE)
var npcV = null;
function npcAt(x, y) {
  for (let i = 0; i < 16; i++) {
    if (npcV[i * 24] === 1 && npcV[i * 24 + 2] === x && npcV[i * 24 + 3] === y) return true;
  }
  return false;
}
// portais (>, <, §) são INTERAÇÕES: só pisável se é o alvo do plano —
// senão o bot atravessa um '<' sem querer e sobe de andar
const isStair = (i) => { const t = wmap[i]; return t === 0x3E || t === 0x3C || t === 0xA7; };
function stepOk(i, target) { return !isStair(i) || i === target; }
function findTile(t) { for (let i = 0; i < Wd * Hd; i++) if (wmap[i] === t) return i; return -1; }

let dangerMemo = null;
// o alcance do OLHAR dela cresce com o habitat (o mesmo do consts.rs):
// castelo 3 (GAZE_R-1, o tutorial), masmorra 4, cloaca 5, o acervo (caverna) 6
const gazeR = () => { const d = stats[2]; return d <= 1 ? 3 : d <= 3 ? 4 : d <= 5 ? 5 : 6; };
// o olhar VIVO no tile do bot: cheb gazeR + LOS — mata no invest, antes
// da caçada. O CORREDOR (corr 1) cega o olho dela no RT — o "olhar vivo"
// de mentira era o dance eterno do portador da coroa
// o olhar VIVO = o EYES do RT (basilisk.rs): raspa cheb <=2 sempre vê;
// escombro e corredor (corr 1) cegam; o resto é LOS + CONE dentro do
// alcance — o meu losJS via olhar onde o RT não vê (o dance eterno do
// portador da coroa era "olhar" de mentira)
const gazeVivoAqui = () => {
  const d = Math.max(Math.abs(stats[5] - stats[3]), Math.abs(stats[6] - stats[4]));
  if (stats[12] === 1) return d <= 2; // no escombro: só a raspa
  const corrV = new DataView(w.memory.buffer, w.pfb_debug_ai(), 36).getUint32(32, true);
  if (corrV === 1) return false; // o corredor: o olho dela está morto
  if (d <= 2) return true; // a raspa
  const p = w.pfb_debug_probe(stats[3], stats[4]);
  return d <= 8 && (p & 2) !== 0 && (p >> 8) !== 0; // LOS + cone
};
function danger(x, y) {
  const i = y * Wd + x;
  if (dangerMemo[i] === undefined) {
    const p = w.pfb_debug_probe(x, y);
    dangerMemo[i] = (p & 2) !== 0 && (p >> 2) <= gazeR();
  }
  return dangerMemo[i];
}
// a guarda é hostil SEMPRE e o bot não luta: o OLHO DELA (LOS <= 6, a
// mesma vista que prende) é zona de rota — atravessar a vista é caçada
// que não se vence andando; cova caça carregado — o bot anda vazio;
// devoto de fé; beira-rio de sacola: cruza
var guardMemo = null;
function guardaLOS(x, y) {
  const i = y * Wd + x;
  if (guardMemo[i] !== undefined) return guardMemo[i];
  let hit = false;
  if (npcV) for (let k = 0; k < 16; k++) {
    if (npcV[k * STRIDE] !== 1 || npcV[k * STRIDE + 1] !== 1) continue;
    const d = Math.max(Math.abs(npcV[k * STRIDE + 2] - x), Math.abs(npcV[k * STRIDE + 3] - y));
    if (d > 6) continue;
    if (losJS(npcV[k * STRIDE + 2], npcV[k * STRIDE + 3], x, y)) { hit = true; break; }
  }
  guardMemo[i] = hit;
  return hit;
}
function guardaNear(x, y) {
  for (let i = 0; i < 16; i++) {
    if (npcV[i * 24] !== 1 || npcV[i * 24 + 1] !== 1) continue;
    const d = Math.max(Math.abs(npcV[i * 24 + 2] - x), Math.abs(npcV[i * 24 + 3] - y));
    if (d <= 2) return true;
  }
  return false;
}
// E qualquer corpo a cheb<=1: encostar em NPC é passo bloqueado (o bot
// para na frente e vira alvo) — a rota segura não cole em ninguém
function npcNear(x, y) {
  if (!npcV || npcV.buffer !== w.memory.buffer) npcV = new Uint8Array(w.memory.buffer, w.pfb_debug_npc_ptr(), 16 * 24);
  for (let i = 0; i < 16; i++) {
    if (npcV[i * 24] !== 1) continue;
    const d = Math.max(Math.abs(npcV[i * 24 + 2] - x), Math.abs(npcV[i * 24 + 3] - y));
    if (d <= 1) return true;
  }
  return false;
}
// QUALQUER corpo do bot (neutro incluído): o engarrafamento do recuo —
// o vaivém contra corpo acampado é barulho a cada 2 ticks e é ele que
// chama ELA para cima do bot parado (t12)
function npcCorpoPerto(raio) {
  if (!npcV || npcV.buffer !== w.memory.buffer) npcV = new Uint8Array(w.memory.buffer, w.pfb_debug_npc_ptr(), 16 * 24);
  for (let i = 0; i < 16; i++) {
    if (npcV[i * STRIDE] !== 1) continue;
    const d = Math.max(Math.abs(npcV[i * STRIDE + 2] - stats[3]), Math.abs(npcV[i * STRIDE + 3] - stats[4]));
    if (d <= raio) return true;
  }
  return false;
}
// a GUARDA naquele tile exato (o plano desespero não empurra guarda)
function guardaAt(x, y) {
  if (!npcV) npcV = new Uint8Array(w.memory.buffer, w.pfb_debug_npc_ptr(), 16 * 24);
  for (let i = 0; i < 16; i++) {
    if (npcV[i * 24] === 1 && npcV[i * 24 + 1] === 1 && npcV[i * 24 + 2] === x && npcV[i * 24 + 3] === y) return true;
  }
  return false;
}
// a briga em curso (caçador st2 ou presa fugindo st3) perto do tile: a
// caça deles atravessa o mapa — o bot não cruza o meio do fogo cruzado
function brigaPerto(x, y) {
  if (!npcV) return false;
  for (let i = 0; i < 16; i++) {
    if (npcV[i * STRIDE] !== 1) continue;
    const st = npcV[i * STRIDE + 5];
    if (st !== 2 && st !== 3) continue;
    const d = Math.max(Math.abs(npcV[i * STRIDE + 2] - x), Math.abs(npcV[i * STRIDE + 3] - y));
    if (d <= 2) return true;
  }
  return false;
}
function bfsRoute(target, avoid, strict, ignoreNpc) {
  const start = stats[3] + stats[4] * Wd;
  if (!passT(target)) { console.log(`  bfsN: alvo intransponível tgt${target} wmap${wmap[target].toString(16)}`); return null; }
  // DIJKSTRA PONDERADO: as exclusões duras selavam o andar inteiro (o bot
  // passava 85% da vida em rota nula, cego no dodge-espera). Agora a rota
  // SEMPRE existe: o tile perigoso custa mais (o caminho prefere o desvio
  // seguro) e o trecho arriscado se paga quando é o único — o passo-a-passo
  // (stepDanger/dodge) protege a travessia
  const dist = new Int32Array(Wd * Hd).fill(99999);
  const prev = new Int32Array(Wd * Hd).fill(-1);
  const buckets = [];
  dist[start] = 0; prev[start] = start;
  (buckets[0] = buckets[0] || []).push(start);
  const alvoX = target % Wd, alvoY = (target / Wd) | 0;
  let reached = false;
  for (let c = 0; c < buckets.length && !reached; c++) {
    const bucket = buckets[c];
    if (!bucket) continue;
    for (let bi = 0; bi < bucket.length; bi++) {
      const cur = bucket[bi];
      if (dist[cur] < c) continue; // re-empurrado com custo melhor depois
      if (cur === target) { reached = true; break; }
      const cx = cur % Wd, cy = (cur / Wd) | 0;
      for (const [nx, ny] of [[cx + 1, cy], [cx - 1, cy], [cx, cy + 1], [cx, cy - 1]]) {
        if (nx < 0 || ny < 0 || nx >= Wd || ny >= Hd) continue;
        const ni = ny * Wd + nx;
        if (!passT(ni)) continue;
        // a guarda NÃO é mais impassável: acampada no único corredor ela
        // matava a rota (3819 nulls!). No plano ela custa brutal — o
        // encontro real é do passo-a-passo (bump/recuo/dodge)
        if (nx === stats[5] && ny === stats[6]) continue; // o corpo DELA é parede (bumpar é morte)
        if (!stepOk(ni, target)) continue;
        let custo = 1;
        if (guardaAt(nx, ny)) custo += 200; // a guarda acampada: o plano desvia; cruzar só sem alternativa
        if (avoid) {
          // a guarda (e qualquer grupo NA CAÇA do bot) é parede no prd-extracao-saqueadores-vida.md:
          // bumpar guarda é o aço dela na cara (3 toques = morte). O plano
          // desvia; sem caminho, a espera é honesta — a caça deles anda
          if (npcV) for (let i = 0; i < 16; i++) {
            if (npcV[i * STRIDE] !== 1) continue;
            if (npcV[i * STRIDE + 2] !== nx || npcV[i * STRIDE + 3] !== ny) continue;
            if (npcV[i * STRIDE + 1] === 1 || npcV[i * STRIDE + 5] === 2) { custo = 99999; break; }
            custo += 80; // o corpo neutro também engarrafa: o plano prefere contornar
          }
        }
        if (avoid) {
          // a chegada ao alvo (cheb 4) não paga os sobrepreços: a coroa
          // nasce no covil — a travessia final é o jogo da espera
          const chegada = ni === target || (Math.abs(nx - alvoX) <= 4 && Math.abs(ny - alvoY) <= 4);
          if (!chegada) {
            // NO COVIL (d8) as penalidades são baratas: o desvio longo deixa
            // RASTRO — o cheiro é o farol dela, tempo é o que mata; o
            // assalto rápido atravessa e o passo-a-passo protege
            const fator = stats[2] >= 8 ? 0.25 : 1;
            const dEla = Math.max(Math.abs(stats[5] - nx), Math.abs(stats[6] - ny));
            // a ela viva custa CARO: com o senhorio andando de verdade, o
            // plano que atravessa o cone dela vira o dance eterno (t1: 1971
            // dodges, 3 passos de rota) — o desvio longo é o barato
            if (danger(nx, ny)) custo += 300 * fator;           // o cone do olhar dela
            else if (dEla <= gazeR() + 1) custo += 40 * fator;  // a vizinhança do corpo dela
            else if (dEla <= gazeR() + 3) custo += 12 * fator;  // a folga curta
            // o ALVO DA FAREJADA dela (o RT): para onde ela VAI — o plano
            // que atravessa a região que ela vai varrer dança na chegada
            if (stats[7] === 1) {
              const av = new DataView(w.memory.buffer, w.pfb_debug_ai(), 36);
              const rtX = av.getUint32(4, true), rtY = av.getUint32(8, true);
              if (rtX < Wd && rtY < Hd && (rtX !== 0 || rtY !== 0)) {
                const dRt = Math.max(Math.abs(rtX - nx), Math.abs(rtY - ny));
                if (dRt <= 3) custo += 300 * fator;
                else if (dRt <= 5) custo += 80 * fator;
              }
            }
            if (guardaLOS(nx, ny)) custo += 300 * fator;        // a vista da guarda (a caça que não se vence andando)
            if (brigaPerto(nx, ny)) custo += 30 * fator;        // o meio do fogo cruzado
          }
        }
        if (strict && (wmap[ni] === 0xAA || wmap[ni] === 0xA2)) custo += 15;
        const nc2 = c + custo;
        if (nc2 < dist[ni]) {
          dist[ni] = nc2; prev[ni] = cur;
          (buckets[nc2] = buckets[nc2] || []).push(ni);
        }
      }
    }
  }
  if (!reached) { console.log(`  bfsN: sem alcance tgt${target} de${stats[3]},${stats[4]} d${stats[2]}`); return null; }
  const cells = [];
  let c = target;
  while (c !== start) { cells.push(c); c = prev[c]; }
  return cells.reverse();
}
function dirBit(d) {
  if (d.dy < 0) return 1;
  if (d.dy > 0) return 2;
  if (d.dx < 0) return 4;
  if (d.dx > 0) return 8;
  return 0;
}
const dirTo = (from, to) => dirBit({ dx: (to % Wd) - (from % Wd), dy: ((to / Wd) | 0) - ((from / Wd) | 0) });

// esquiva geométrica: o passo que quebra a LOS dela (o olhar mata a cheb 4
// COM LOS) e, entre os que quebram, maximiza a MENOR distância às ameaças
// — com compromisso de direção (a esquiva que oscila ↑↓↑↓ é um alvo parado)
let lastDodge = null;
// flee=true: caçado, o ladrão CORRE — o compromisso é DURO (trocar de
// direção a cada passo dança no lugar e o caçador fecha) e o raio de
// guarda (cheb 2) não veta o passo de fuga; só não pisa em corpo
function npcAt2(x, y) {
  if (!npcV) return false;
  for (let i = 0; i < 16; i++) {
    if (npcV[i * STRIDE] !== 1) continue;
    if (npcV[i * STRIDE + 2] === x && npcV[i * STRIDE + 3] === y) return true;
  }
  return false;
}
function dodgeFrom(target, threats, flee = false) {
  const px = stats[3], py = stats[4];
  const walk = (dx, dy) => {
    const nx = px + dx, ny = py + dy;
    if (nx < 0 || ny < 0 || nx >= Wd || ny >= Hd) return false;
    const ni = ny * Wd + nx;
    return pass(ni) && stepOk(ni, target) && !npcAt2(nx, ny) && (flee || !guardaNear(nx, ny));
  };
  const opts = [];
  for (const [dx, dy] of [[0, -1], [0, 1], [-1, 0], [1, 0]]) if (walk(dx, dy)) opts.push([dx, dy]);
  if (opts.length === 0) { lastDodge = null; return null; }
  let best = null, bestScore = -Infinity;
  let dodo = null, dodoScore = -Infinity;
  for (const [dx, dy] of opts) {
    const nx = px + dx, ny = py + dy;
    const p = w.pfb_debug_probe(nx, ny);
    let score = (p & 2) !== 0 ? 0 : 1000; // quebrou a vista dela?
    let dmin = Infinity;
    for (const [tx, ty] of threats) dmin = Math.min(dmin, Math.max(Math.abs(nx - tx), Math.abs(ny - ty)));
    score += dmin;
    // o esconderijo chamando: o escombro FORA do olho dela, no ALCANCE do
    // dash (2 tiles em linha — o dash pousa NELE; a 1 tile o dash salta a
    // toca): imóvel nele ela quase não vê (sight 1)
    const dashAlvo = (nx === px && Math.abs(ny - py) === 2) || (ny === py && Math.abs(nx - px) === 2);
    if (dashAlvo && wmap[ny * Wd + nx] === 0x25 && (p & 2) === 0) score += 400;
    if (lastDodge && dx === lastDodge.dx && dy === lastDodge.dy) {
      dodo = { dx, dy };
      dodoScore = score;
      score += 2; // o compromisso de sempre: a esquiva que oscila ↑↓↑↓ é um alvo parado
    }
    if (score > bestScore) { bestScore = score; best = { dx, dy }; }
  }
  // em fuga o compromisso dura ENQUANTO a direção guardada não fica pior
  // que a melhor por mais de 1 — o commit cego andou de frente para ela
  if (flee && dodo && dodoScore >= bestScore - 1) { lastDodge = dodo; return dodo; }
  lastDodge = best;
  return best;
}

// fuga em linha: a direção que maximiza a DISTÂNCIA DE ROTA do corpo dela
var desvio = false, desvioTarget = -1;
// (BFS a partir dele — paredes importam, chebyshev mente em corredor).
// O dodge que não quebra a vista dança no lugar e a fechada ganha: o
// honesto é afastar de verdade e quebrar a vista na primeira dobra
function escapeFrom(target, tx, ty) {
  const D = bfsFill({ x: tx, y: ty });
  const px = stats[3], py = stats[4];
  const dcur = D[py * Wd + px];
  let best = null, bestD = dcur;
  for (const [dx, dy] of [[0, -1], [0, 1], [-1, 0], [1, 0]]) {
    const nx = px + dx, ny = py + dy;
    if (nx < 0 || ny < 0 || nx >= Wd || ny >= Hd) continue;
    const ni = ny * Wd + nx;
    if (!pass(ni) || !stepOk(ni, target) || npcAt2(nx, ny)) continue;
    if (D[ni] <= bestD) continue;
    // o BECO mente: o fundo do beco é o tile mais longe do caçador e é
    // onde a fuga morre — o onward (saídas do tile) pesa no score. E o
    // CEGO dela pesa mais que tudo: fugir para dentro do olho dela
    // renova a caça (o alvo estático só vale fora da vista)
    let onward = 0;
    for (const [ox, oy] of [[0, -1], [0, 1], [-1, 0], [1, 0]]) {
      const mx = nx + ox, my = ny + oy;
      if (mx < 0 || my < 0 || mx >= Wd || my >= Hd) continue;
      if (pass(my * Wd + mx) && !npcAt2(mx, my)) onward++;
    }
    const cego = (w.pfb_debug_probe(nx, ny) & 2) === 0 ? 100 : 0;
    // o dash pousa a 2 tiles: o pouso não pode ser em corpo nem em parede
    // (o dash engolido não abre nada — e bumpar guarda é o aço na cara)
    let dashOK = true;
    const lx = px + dx * 2, ly = py + dy * 2;
    if (lx >= 0 && ly >= 0 && lx < Wd && ly < Hd)
      dashOK = pass(ly * Wd + lx) && !npcAt2(lx, ly);
    const nota = D[ni] + onward * 2 + cego;
    if (nota <= bestD) continue;
    bestD = nota; best = { dx, dy, dashOK };
  }
  if (!best) return null;
  return best;
}

// o NPC hostil mais perto do bot: a guarda é periga SEMPRE (o aço na
// adjacency), qualquer grupo CAÇANDO também — a espera do bot não vigia
// nada disso (t3: ele esperou parado o corte triplo da guarda)
function npcPerto(raio) {
  if (!npcV) return null;
  for (let i = 0; i < 16; i++) {
    if (npcV[i * STRIDE] !== 1) continue;
    const hostil = npcV[i * STRIDE + 1] === 1 || npcV[i * STRIDE + 5] === 2;
    if (!hostil) continue;
    const d = Math.max(Math.abs(npcV[i * STRIDE + 2] - stats[3]), Math.abs(npcV[i * STRIDE + 3] - stats[4]));
    if (d <= raio) return i;
  }
  return null;
}

// a farejada DELE na minha área: o RT dela (AI_DBG[1]/[2]) a <= 4 do bot —
// ela está INVESTindo para cá (o helper serve aos ramos sem rota, que
// rodam antes do cálculo do fluxo principal)
function farejadaAquiG() {
  if (stats[7] !== 1) return false;
  const av = new DataView(w.memory.buffer, w.pfb_debug_ai(), 36);
  const rtX = av.getUint32(4, true), rtY = av.getUint32(8, true);
  if (rtX >= Wd || rtY >= Hd || (rtX === 0 && rtY === 0)) return false;
  return Math.max(Math.abs(rtX - stats[3]), Math.abs(rtY - stats[4])) <= 4;
}

// A FUGA EM LINHA (usada pelos ramos SEM ROTA, onde a escada não passa):
// afasta de verdade na direção que maximiza a distância de ROTA do corpo
// dela. O dash coleira ela no tile exato (r15) e por isso o burst tem
// teto (gazeR+4); fora do alcance dela, rastejo — o alvo estático decai
var fugaAtiva = false;
var elaChebF = 99;
var fugaPrevPos = -1;
var elaChebL = 99; // o fechamento dela visto pela escada
function tenteFuga(target) {
  const basCheb = Math.max(Math.abs(stats[5] - stats[3]), Math.abs(stats[6] - stats[4]));
  if (stats[0] !== 1 || stats[8] === 1 || stats[7] === 2) { fugaAtiva = false; return null; }
  const fecha = basCheb < elaChebF;
  elaChebF = basCheb;
  if (basCheb > gazeR() + 4) { fugaAtiva = false; return null; }
  // o dash engolido pela parede não abre nada: dois ticks de fuga parada
  // no mesmo lugar, o ramo devolve o controle (o dodge tenta a dobra)
  if (fugaAtiva && fugaPrevPos === stats[3] + stats[4] * Wd) { fugaAtiva = false; return null; }
  fugaPrevPos = stats[3] + stats[4] * Wd;
  const quero = basCheb <= gazeR() + 3 && (farejadaAquiG() || fecha);
  if (!quero && !fugaAtiva) return null;
  const es = escapeFrom(target, stats[5], stats[6]);
  if (!es) { fugaAtiva = false; return null; }
  fugaAtiva = true;
  // FUGA É DASH: o r15 coleira ela no tile exato, mas o dash anda 2 tiles
  // contra o passo e meio dela — a distância abre e o burst TERMINA
  // (cheb > gazeR+4). O rastejo da fuga empata com ela e morre na dobra.
  // Pouso em corpo/parede: o dash vira rastejo
  return dirBit(es) | (es.dashOK && basCheb <= gazeR() + 4 ? 64 : 32);
}

wmap = new Uint8Array(w.memory.buffer, wmap.byteOffset, wmap.length); // re-sincroniza

let playthroughOK = false, attempts = 0, deathReasons = {};
var curBranco = '?'; // o ramo que decidiu o passo do tique (log t6/T8/C)
const brCount = { plano: 0, dodge: 0, rota: 0, plFail: 0, espera: 0, recuo: 0, cong: 0, passagem: 0, toca: 0, fuga: 0, cacada: 0, olhar: 0, esquivar: 0 };
// decoração por andar: masmorra (grades '|' e caveiras '¥', poças rasas no d3)
// e BOCARRA (corpos '¶', caveiras '¥' e água '=' do acervo — contadas só a
// partir do andar 6, pois a própria masmorra usa '¥' nas celas)
const dec = { bars: 0, skull: 0, shallow3: 0, sawD3: false, corpse: 0, caveWater: 0, sawCave: false, caveSkull: 0 };
let lastDepth = -1;
// O castelo sem portas de corredor abre a visão dela; o bot surdo precisa
// de mais amostras para achar uma rota vencedora (vitória em 74/160 na
// correção). O gate continua exigindo uma vitória REAL — só com mais
// tentativas, não com um cenário afrouxado.
while (attempts < 160 && !playthroughOK) {
  attempts++;
  w.pfb_new_game(1000 + attempts * 7919);
  let steps = 0; let won = false;
  let route = null, rIdx = 0, lastTarget = -1, recalcAt = 0, espera = 0, planoFail = 0, lastMv = 0, semPasso = 0, recuoTick = -999, congelados = 0;
  lastDodge = null;
  let elaPrevD = 99;
  let elaPreso = 0; // o prazo do dance: dodges consecutivos sem quebrar a vista
  desvio = false; desvioTarget = -1;
  let cacouAte = -99; // o fim da última caça: o cheiro dela ainda está fresco
  let posCoroaPrev = -1; // o passo anterior do portador: o dash preso não repete
  let recuoCount = 0; // os ciclos de recuo: o corpo acampado pede paciência
  while (steps < 24000 && stats[0] === 1) {
    ensureViews(); // dims/views do andar atual (pode ter descido/subido no tick anterior)
    if (stats[2] !== lastDepth) {
      lastDepth = stats[2];
      for (let i = 0; i < Wd * Hd; i++) {
        const ch = wmap[i];
        if (ch === 0x7C) dec.bars++;           // grade '|'
        if (ch === 0xA5) dec.skull++;          // caveira '¥'
        if (ch === 0x3D && stats[2] === 3) dec.shallow3++; // poça rasa no andar 3
        if (stats[2] === 3) dec.sawD3 = true;
        if (ch === 0xB6 && stats[2] >= 6) dec.corpse++;   // corpo '¶' do acervo
        if (ch === 0xA5 && stats[2] >= 6) dec.caveSkull++; // caveira '¥' do acervo
        if (ch === 0x3D && stats[2] >= 6) dec.caveWater++; // água úmida da caverna
        if (stats[2] >= 6) dec.sawCave = true;
      }
    }
    steps++;
    let target;
    if (stats[8] === 1) target = findTile(0x3C);       // com coroa: sempre '<'
    else if (stats[2] < 8) target = findTile(0x3E);    // sem coroa: desce (8 andares)
    else target = findTile(0xA7);                      // andar 8: a coroa no acervo
    // o DESVIO: o dance que não quebra a vista prendeu a tentativa — o
    // objetivo vira o tile andável mais LONGE do corpo dela e volta a ser
    // o de verdade quando o alcance esvazia (ou o desvio chega)
    if (desvio && stats[8] !== 1 && desvioTarget >= 0) {
      target = desvioTarget;
      const dDes = Math.max(Math.abs(stats[5] - stats[3]), Math.abs(stats[6] - stats[4]));
      if (dDes > gazeR() + 6 || stats[3] + stats[4] * Wd === desvioTarget) desvio = false;
    }
    if (target < 0) break;

    const pos0 = stats[3] + stats[4] * Wd;
    if (target === pos0) {
      // já está sobre o alvo (ex.: emergiu do '<' no térreo): passo fora
      const px = stats[3], py = stats[4];
      let stepped = false;
      for (const [dx, dy] of [[0, -1], [0, 1], [-1, 0], [1, 0]]) {
        const nx = px + dx, ny = py + dy;
        if (nx < 0 || ny < 0 || nx >= Wd || ny >= Hd) continue;
        if (pass(ny * Wd + nx)) {
          w.pfb_step(dirBit({ dx, dy }));
          stepped = true;
          break;
        }
      }
      if (!stepped) break;
      pump();
      if (stats[0] !== 1) { console.log(`  M2 t${attempts} m${stats[1]} d${stats[2]} pl${stats[3]},${stats[4]} ela${stats[5]},${stats[6]}`); deathReasons[stats[1]] = (deathReasons[stats[1]] || 0) + 1; break; }
      if (stats[0] === 3) { won = true; break; }
      continue;
    }

    // (re)planeja periodicamente — o basilisco anda
    // COM A COROA a caça dela é homing (o farol): a rota da subida
    // re-planeia A CADA PASSO (o plano de 6 envelhece 12 tiles do passo dela)
    if (target !== lastTarget || steps >= recalcAt || route === null || stats[8] === 1) {
      dangerMemo = new Array(Wd * Hd);
      guardMemo = new Array(Wd * Hd);
      // dois planos seguros: strict (sem ¢/ª) e avoid (o perigo de sempre).
      // SEM rota segura: espera a patrulha passar (ela anda — a boca não é
      // atravessada) e só no prazo desesperado segue o plano cru
      route = bfsRoute(target, true, true) || bfsRoute(target, true, false);
      if (route === null) {
        planoFail++;
        bcount('plFail');
        if (planoFail <= 8) {
          elaPreso++; // a espera sem plano também prende
          // ELA FECHANDO sem plano: a espera ativa é alvo parado — a fuga
          // em linha fala antes do dance de espera
          const fugaPF = tenteFuga(target);
          if (fugaPF !== null) {
            w.pfb_step(fugaPF); pump();
            if (stats[0] !== 1) { console.log(`  M2 t${attempts} m${stats[1]} d${stats[2]} pl${stats[3]},${stats[4]} ela${stats[5]},${stats[6]}`); deathReasons[stats[1]] = (deathReasons[stats[1]] || 0) + 1; break; }
            if (stats[0] === 3) { won = true; break; }
            continue;
          }
          // espera ATIVA: em tile exposto, dá o passo que quebra a LOS
          // primeiro; em engarrafamento de corpo, RECUA (o corpo solto
          // wandera e o corredor abre); só fica parado em tile seguro
          const p = w.pfb_debug_probe(stats[3], stats[4]);
          // a guarda (ou caçador) no alcance do aço: a espera aqui é o
          // boneco de treino (t3: o corte triplo chegou sobre a espera).
          // Sai do lugar AGORA — o dodge com o corpo deles como ameaça
          const gp = npcPerto(3);
          if (gp !== null) {
            const dg = dodgeFrom(target, [[npcV[gp * STRIDE + 2], npcV[gp * STRIDE + 3]]], true);
            w.pfb_step(dg ? dirBit(dg) : 0); pump();
            if (stats[0] !== 1) { console.log(`  M2 t${attempts} m${stats[1]} d${stats[2]} pl${stats[3]},${stats[4]} ela${stats[5]},${stats[6]}`); deathReasons[stats[1]] = (deathReasons[stats[1]] || 0) + 1; break; }
            if (stats[0] === 3) { won = true; break; }
            continue;
          }
          // a espera muda de dono: não é "estou exposto?" — é "ela está
          // perto?" (gazeR + 2). Perto, afasta-se MESMO sem LOS (o passo
          // dela abre a linha e mata no mesmo tick); longe, espera
          const elaChegadaPerto = Math.max(Math.abs(stats[5] - stats[3]), Math.abs(stats[6] - stats[4])) <= gazeR() + 2;
          if (elaChegadaPerto || ((p & 2) !== 0 && (p >> 2) <= 9) || (p >> 2) <= 3) {
            const dg = dodgeFrom(target, [[stats[5], stats[6]]], elaChegadaPerto);
            // o olhar vivo não se vence a 1 passo/tick: correr rompe o alcance
            w.pfb_step(dg ? (dirBit(dg) | (gazeVivoAqui() ? 64 : 0)) : 0); pump();
          } else if (espera > 0 && espera % 3 === 0 && lastMv !== 0) {
            w.pfb_step(({ 1: 2, 2: 1, 4: 8, 8: 4 })[lastMv] || 0); pump(); // o passo de trás
          } else {
            w.pfb_step(0); pump();
          }
          if (stats[0] !== 1) { console.log(`  M2 t${attempts} m${stats[1]} d${stats[2]} pl${stats[3]},${stats[4]} ela${stats[5]},${stats[6]}`); deathReasons[stats[1]] = (deathReasons[stats[1]] || 0) + 1; break; }
          if (stats[0] === 3) { won = true; break; }
          continue;
        }
        planoFail = 0;
        route = bfsRoute(target, false, false, true); // desespero: empurra o corpo
      } else {
        planoFail = 0;
      }
      rIdx = 0;
      lastTarget = target;
      recalcAt = steps + 6;
    }
    if (route === null || route.length === 0) {
      // rota impossível AGORA: um corpo (NPC) acampa no caminho — espera o
      // ofício andar (a patrulha deles é 1 tile a 2 ticks), re-planeja, e
      // desiste só depois de um prazo honesto
      espera++;
      elaPreso++; // o engarrafamento também prende: o desvio conta o prazo
      // ELA FECHANDO sem rota: a espera é alvo parado — a fuga em linha
      // fala antes do dance (tenteFuga acende no fechamento dela)
      const fugaNR = tenteFuga(target);
      if (fugaNR !== null) {
        w.pfb_step(fugaNR); pump();
        if (stats[0] !== 1) { console.log(`  M2 t${attempts} m${stats[1]} d${stats[2]} pl${stats[3]},${stats[4]} ela${stats[5]},${stats[6]}`); deathReasons[stats[1]] = (deathReasons[stats[1]] || 0) + 1; break; }
        if (stats[0] === 3) { won = true; break; }
        continue;
      }
      // a guarda (ou caçador) chegando sobre a espera sem rota: sai do
      // lugar — a espera deles não tem prazo (o aço não negocia)
      const gpNR = npcPerto(3);
      if (gpNR !== null) {
        const dg = dodgeFrom(target, [[npcV[gpNR * STRIDE + 2], npcV[gpNR * STRIDE + 3]]], true);
        w.pfb_step(dg ? dirBit(dg) : 0); pump();
        if (stats[0] !== 1) { console.log(`  M2 t${attempts} m${stats[1]} d${stats[2]} pl${stats[3]},${stats[4]} ela${stats[5]},${stats[6]}`); deathReasons[stats[1]] = (deathReasons[stats[1]] || 0) + 1; break; }
        if (stats[0] === 3) { won = true; break; }
        continue;
      }
      // o prazo de espera: 20 ticks engoliam tentativas vivas — os corpos
      // wandera e a rota abre; com a espera agora cega ao olhar dela (o
      // dodge rompe), esperar é barato. O teto alto só guarda o travado
      if (espera > 200) { console.log(`  DESISTE t${attempts} d${stats[2]} pl${stats[3]},${stats[4]}`); break; }
      route = null; // re-planeja no próximo tick
      if (gazeVivoAqui()) {
        const dge = dodgeFrom(target, [[stats[5], stats[6]]]);
        w.pfb_step(dge ? (dirBit(dge) | 64) : 0); pump();
      } else {
        w.pfb_step(0); pump();
      }
      if (stats[0] !== 1) { console.log(`  M2 t${attempts} m${stats[1]} d${stats[2]} pl${stats[3]},${stats[4]} ela${stats[5]},${stats[6]}`); deathReasons[stats[1]] = (deathReasons[stats[1]] || 0) + 1; break; }
      if (stats[0] === 3) { won = true; break; }
      continue;
    }
    const pos = stats[3] + stats[4] * Wd;
    if (pos === route[rIdx]) rIdx++;
    if (rIdx >= route.length) break;
    const nxt = route[rIdx];
    espera = 0; // andou: o prazo de espera recomeça

    const basDist = w.pfb_debug_probe(stats[3], stats[4]) >> 2;
    const posTile = stats[3] + stats[4] * Wd;
    // ---- O PORTÃO DAS COSTAS (a oportunidade natural): uma guarda ADJACENTE
    // de costas para o bot é o golpe do estilete — morre de uma vez (ITENS §2).
    // Sem abordagem e sem espera: o ciclo de caça do bot não se abre em duelo
    if (npcV) {
      for (let i = 0; i < 16; i++) {
        if (npcV[i * STRIDE] !== 1 || npcV[i * STRIDE + 1] !== 1) continue;
        const gx = npcV[i * STRIDE + 2], gy = npcV[i * STRIDE + 3];
        if (Math.max(Math.abs(gx - stats[3]), Math.abs(gy - stats[4])) !== 1) continue;
        if (npcV[i * STRIDE + 5] === 2) continue;
        const gd = npcV[i * STRIDE + 6];
        const fdx = gd === 2 ? -1 : gd === 3 ? 1 : 0;
        const fdy = gd === 0 ? -1 : gd === 1 ? 1 : 0;
        if (gx - stats[3] === fdx && gy - stats[4] === fdy) {
          const swing = gd === 0 ? 1 : gd === 1 ? 2 : gd === 2 ? 4 : 8;
          w.pfb_step(swing); pump(); // vira para o costas (o passo é bloqueado)
          if (stats[0] !== 1) { console.log(`  M2 t${attempts} m${stats[1]} d${stats[2]} pl${stats[3]},${stats[4]} ela${stats[5]},${stats[6]}`); deathReasons[stats[1]] = (deathReasons[stats[1]] || 0) + 1; break; }
          if (stats[0] === 3) { won = true; break; }
          if (stats[3] + stats[4] * Wd === posTile) {
            w.pfb_step(128); pump(); // o golpe nas costas
            if (stats[0] !== 1) { console.log(`  M2 t${attempts} m${stats[1]} d${stats[2]} pl${stats[3]},${stats[4]} ela${stats[5]},${stats[6]}`); deathReasons[stats[1]] = (deathReasons[stats[1]] || 0) + 1; break; }
            if (stats[0] === 3) { won = true; break; }
          }
          break;
        }
      }
    }
    const hunted = stats[7] === 2;
    const basCheb = Math.max(Math.abs(stats[5] - stats[3]), Math.abs(stats[6] - stats[4]));
    // o prazo do sequestro: 40 ticks sem andar de rota é a zona dela colada
    // no caminho — o desvio fala (o objetivo vira o tile andável mais LONGE
    // do corpo dela; o de verdade volta quando o alcance esvazia)
    if (elaPreso > 40 && stats[8] !== 1) {
      const Des = bfsFill({ x: stats[5], y: stats[6] });
      let bestT = -1, bestD = -1;
      for (let i = 0; i < Wd * Hd; i++) {
        if (!passT(i)) continue;
        if (Des[i] > bestD) { bestD = Des[i]; bestT = i; }
      }
      if (bestT >= 0) { desvio = true; desvioTarget = bestT; }
      elaPreso = 0;
    }
    // COM A COROA o esconderijo muda de dono: o farol entrega o cheiro —
    // MAS o RT esconde o portador IMÓVEL na sombra/escombro (o smell APAGA
    // e ela perde o rastro: "esconder salva", basilisk.rs). No chão aberto
    // ou no corredor o congelar entrega o corpo pelo cheiro
    if (stats[8] === 1) {
      const t8 = wmap[posTile];
      if ((t8 === 0x25 || t8 === 0x2C) && basCheb > 3) {
        congelados++;
        // o teto do esconderijo: 90 ticks escondido — o cheiro apaga, mas a
        // ronda dela volta ao lugar; escondido eterno é morte agendada
        if (congelados <= 90) {
          curBranco = 'cong'; bcount('cong');
          w.pfb_step(0); pump();
          if (stats[0] !== 1) { console.log(`  M2 t${attempts} m${stats[1]} d${stats[2]} pl${stats[3]},${stats[4]} ela${stats[5]},${stats[6]}`); deathReasons[stats[1]] = (deathReasons[stats[1]] || 0) + 1; break; }
          if (stats[0] === 3) { won = true; break; }
          continue;
        }
        congelados = 0; // o teto: o cheiro renasce, a corrida de novo
      } else congelados = 0;
    }
    // a espera do POUSO: o tile À FRENTE no cone dela (a coroa que nasce ao
    // lado do corpo, a escada vigiada) bloqueia o passo PARA SEMPRE (t11:
    // 23k dodges a 1 passo da coroa) — o honesto é esperar o cone sair: a
    // farejada expira (INV_T), a patrulha leva o olho embora. Um passo no
    // cone é o olhar que não negocia. Na COROA o ramo dela assume
    const alvoCego = (() => {
      const p2 = w.pfb_debug_probe(nxt % Wd, (nxt / Wd) | 0);
      return (p2 & 2) !== 0 && (p2 >> 8) !== 0 && (p2 >> 2) <= gazeR() + 1;
    })();
    if (alvoCego && stats[8] !== 1 && nxt === target) {
      // o alvo de verdade vigiado: a paciência É a jogada (o desvio não
      // fala — fugir da coroa e voltar é o pêndulo que nunca alinha)
      congelados++;
      if (congelados <= 1200) {
        w.pfb_step(0); pump();
        if (stats[0] !== 1) { console.log(`  M2 t${attempts} m${stats[1]} d${stats[2]} pl${stats[3]},${stats[4]} ela${stats[5]},${stats[6]}`); deathReasons[stats[1]] = (deathReasons[stats[1]] || 0) + 1; break; }
        if (stats[0] === 3) { won = true; break; }
        continue;
      }
      congelados = 0; // o teto: o pêndulo vale mais que a eternidade parada
    }
    // tile À FRENTE vigiado (rota): um passo lá é morte certa — espera o
    // cone sair; o sequestro conta no elaPreso (o desvio desencalha)
    if (alvoCego && stats[8] !== 1) {
      elaPreso++;
      w.pfb_step(0); pump();
      if (stats[0] !== 1) { console.log(`  M2 t${attempts} m${stats[1]} d${stats[2]} pl${stats[3]},${stats[4]} ela${stats[5]},${stats[6]}`); deathReasons[stats[1]] = (deathReasons[stats[1]] || 0) + 1; break; }
      if (stats[0] === 3) { won = true; break; }
      continue;
    }

    // ---- A ESCADA (a política única: cada degrau é uma morte mais lenta) ----
    // Tudo que não é dash é RASTEJO (bit 32): o passo cru é r5 — a coleira
    // que re-acordava ela para cima do bot a cada andar em patrulha (t12).
    // O rastejo é r1 (ninguém ouve) e anda 1 a cada 2 ticks: empata com a
    // caça dela (1/2) e VENCE a investida (1/2-4) e a patrulha (1/2-6).
    // Os alvos de caça são ESTÁTICOS (o tile onde a vista/som quebrou):
    // sair da região com silêncio é o fim natural de toda caçada.
    let mvBit;
    const g3 = gazeVivoAqui();
    const fechaL = basCheb < elaChebL; // ela fechou neste tick (o rastro da escada)
    elaChebL = basCheb;
    // o caçador da casa mais perto (estado de caça OU alvo no ladrão)
    const cacador = (() => {
      if (!npcV) return null;
      let bx = -1, by = -1, bd = 99, reach = 1;
      for (let i = 0; i < 16; i++) {
        if (npcV[i * STRIDE] !== 1) continue;
        if (npcV[i * STRIDE + 5] !== 2 && npcV[i * STRIDE + 8] !== 1) continue;
        const d = Math.max(Math.abs(npcV[i * STRIDE + 2] - stats[3]), Math.abs(npcV[i * STRIDE + 3] - stats[4]));
        if (d < bd) {
          bd = d; bx = npcV[i * STRIDE + 2]; by = npcV[i * STRIDE + 3];
          reach = npcV[i * STRIDE + 12] === 4 ? 2 : 1; // o sabre da Guarda alcança 2 (ITENS §2)
        }
      }
      return bd <= 12 ? { x: bx, y: by, d: bd, reach } : null;
    })();
    // a vista DELE sobre mim: 6 na terra clara, 3 na sombra/escombro
    const escuro = wmap[posTile] === 0x25 || wmap[posTile] === 0x2C;
    const cacadorVe = cacador !== null && cacador.d <= (escuro ? 3 : 6)
      && losJS(cacador.x, cacador.y, stats[3], stats[4]);
    if (g3) {
      // GRAU 3: o olhar não negocia — quebrar LOS+cone AGORA em dash
      curBranco = 'olhar'; bcount('olhar'); elaPreso++;
      const dg = dodgeFrom(target, [[stats[5], stats[6]]], true);
      if (dg) mvBit = dirBit(dg) | 64;
      else {
        const es = escapeFrom(target, stats[5], stats[6]);
        mvBit = es ? (dirBit(es) | (es.dashOK ? 64 : 32)) : (dirTo(pos, nxt) | 64);
      }
    } else if (stats[8] === 1) {
      // A VOLTA DA COROA: a caça do farol não se dança (o dodge eterno era
      // 23000 passos no lugar) — dash por segmento reto; a curva é passo
      // (o dash salta o waypoint e o bot quica)
      curBranco = 'coroa'; bcount('rota'); elaPreso = 0;
      const retoC = (() => {
        if (rIdx + 1 >= route.length) return false;
        const a = route[rIdx], b = route[rIdx + 1];
        const ax = a % Wd, ay = (a / Wd) | 0, bx = b % Wd, by = (b / Wd) | 0;
        return (ax === bx && bx === (pos % Wd)) || (ay === by && by === ((pos / Wd) | 0));
      })();
      // o dash PRESO (o passo anterior foi dash na mesma direção e o bot
      // não andou — a parede atrás do waypoint engole os 2 tiles): o passo
      // simples pousa NO waypoint e a rota respira
      const dirC = dirTo(pos, nxt);
      const dashPreso = posCoroaPrev === pos && (lastMv & 64) !== 0 && (lastMv & 7) === dirC;
      mvBit = dirC | ((retoC && !isStair(nxt) && !dashPreso) ? 64 : 32);
      posCoroaPrev = pos;
    } else if (cacador && (cacador.d <= cacador.reach + 1 || cacadorVe)) {
      // GRAU 2b: o aço da casa — sair do OLHO DELE em dash. Quebrou a
      // vista: o alvo deles congela no tile onde quebrou e NPC_HUNT_T (24)
      // expira sem renovação — a casa volta a patrulhar
      curBranco = 'cacada'; bcount('cacada'); elaPreso++;
      const esG = escapeFrom(target, cacador.x, cacador.y);
      mvBit = esG ? (dirBit(esG) | (esG.dashOK ? 64 : 32)) : 0;
    } else if (hunted) {
      // GRAU 2: ELA caçando com a vista quebrada (g3 falso): o rastro dela
      // é o tile onde ela te viu por último — estático. Rastejar para fora
      // dele: chegando lá, fareja 10, expira, patrulha LONGE de você
      curBranco = 'tocar'; bcount('tocar'); elaPreso++;
      const es = escapeFrom(target, stats[5], stats[6]);
      mvBit = es ? (dirBit(es) | 32) : 0;
    } else if ((farejadaAquiG() || (stats[7] === 1 && fechaL)) && basCheb <= gazeR() + 3) {
      // GRAU 1: farejada VINDO para a minha área (o alvo dela perto de mim
      // OU ela fechando sobre mim) — sair da região ANTES: o alvo dela é a
      // sala onde o som nasceu (estático). O rastejo não renova o alvo (r1)
      // e vence a investida em velocidade
      curBranco = 'esquivar'; bcount('esquivar'); elaPreso++;
      const es = escapeFrom(target, stats[5], stats[6]);
      mvBit = es ? (dirBit(es) | 32) : 0;
    } else if (cacador) {
      // a casa caçando sem vista: rastejo para fora do last-known deles —
      // o prazo de 24 faz o resto
      curBranco = 'esquivar'; bcount('esquivar'); elaPreso++;
      const es = escapeFrom(target, cacador.x, cacador.y);
      mvBit = es ? (dirBit(es) | 32) : 0;
    } else {
      // GRAU 0: a rota em RASTEJO — o passo cru era a coleira inteira
      curBranco = 'rota'; bcount('rota'); elaPreso = 0; recuoCount = 0;
      mvBit = dirTo(pos, nxt) | 32;
    }
    if (attempts === 19 && stats[8] === 1) {
      const gv = gazeVivoAqui() ? 1 : 0;
      console.log(`  C t19 pl${stats[3]},${stats[4]} ela${stats[5]},${stats[6]} mv${mvBit} BST${stats[7]} gv${gv} s${steps} br${curBranco} d${stats[2]}`);
    } else if ((attempts === 18 || attempts === 19) && stats[2] === 8 && route) {
      const rp = route.slice(rIdx, rIdx + 4).map((t) => `${t % Wd},${(t / Wd) | 0}`).join('>');
      console.log(`  T8 t${attempts} pl${stats[3]},${stats[4]} ela${stats[5]},${stats[6]} BST${stats[7]} mv${mvBit} s${steps} br${curBranco} nx[${rp}] bag${stats[22]}`);
    } else if ((attempts === 18 || attempts === 19) && stats[2] === 8) {
      console.log(`  T8 t${attempts} pl${stats[3]},${stats[4]} ela${stats[5]},${stats[6]} BST${stats[7]} mv${mvBit} s${steps} br${curBranco} rtN bag${stats[22]}`);
    }
    if (attempts === 6 && stats[2] === 1) {
      const gv = gazeVivoAqui() ? 1 : 0;
      let rp = 'N';
      if (route) rp = route.slice(rIdx, rIdx + 3).map((t) => `${t % Wd},${(t / Wd) | 0}`).join('>');
      console.log(`  t6 pl${stats[3]},${stats[4]} ela${stats[5]},${stats[6]} mv${mvBit} BST${stats[7]} gv${gv} s${steps} br${curBranco} nx[${rp}]`);
    } else if (false && attempts === 6 && stats[2] === 1 && route) {
      const rp = route.slice(rIdx, rIdx + 4).map((t) => `${t % Wd},${(t / Wd) | 0}`).join('>');
      console.log(`  t6 pl${stats[3]},${stats[4]} ela${stats[5]},${stats[6]} mv${mvBit} BST${stats[7]} s${steps} br${curBranco} nx[${rp}]`);
    } else if (attempts === 6 && stats[2] === 1) {
      console.log(`  t6 pl${stats[3]},${stats[4]} ela${stats[5]},${stats[6]} mv${mvBit} BST${stats[7]} s${steps} br${curBranco} rtN`);
    }
    w.pfb_step(mvBit);
    lastMv = mvBit;
    pump();
    if (stats[3] + stats[4] * Wd === pos) {
      // o tick mudo do RASTEJO (anda a cada 2) não é bloqueio — preso de
      // verdade é quem não anda no ciclo inteiro do meio-passo
      semPasso++;
    } else semPasso = 0;
    if (semPasso >= 3) {
      semPasso = 0;
        // o recuo volta 2 tiles (um só re-bloqueia o corpo no mesmo lugar):
        // a folga é o que deixa o ofício wandera para fora do caminho
        const oppo = ({ 1: 2, 2: 1, 4: 8, 8: 4 })[lastMv] || 0;
        for (let k = 0; k < 2 && stats[0] === 1; k++) {
          w.pfb_step(oppo | 32); pump();
        }
        route = null;
        recuoTick = nowTick; // o corpo solto wandera: dar o tempo dele
        if (stats[0] !== 1) { console.log(`  M2 t${attempts} m${stats[1]} d${stats[2]} pl${stats[3]},${stats[4]} ela${stats[5]},${stats[6]}`); deathReasons[stats[1]] = (deathReasons[stats[1]] || 0) + 1; break; }
        if (stats[0] === 3) { won = true; break; }
    }
    if (nowTick - recuoTick < 12) {
      // ELA chegando sobre o engarrafamento: o jam não é dono do bot — a
      // escada assume (o recuo parado é o alvo da farejada dela)
      if (farejadaAquiG() && Math.max(Math.abs(stats[5] - stats[3]), Math.abs(stats[6] - stats[4])) <= gazeR() + 3) recuoTick = -999;
    }
    if (nowTick - recuoTick < 12) {
      bcount('recuo');
      recuoCount++;
      if (recuoCount === 30) console.log(`  JAM t${attempts} d${stats[2]} pl${stats[3]},${stats[4]} s${steps}`);
      // recuo vivo: esperar o ofício desocupar o caminho — parado NO LUGAR
      // do recuo (não é tile de espera exposto: é a rota de onde veio);
      // DENTRO do olhar dela ninguém espera parado: o dodge rompe, em dash
      const pme4 = w.pfb_debug_probe(stats[3], stats[4]);
      const exposto4 = ((pme4 & 2) !== 0 && (pme4 >> 2) <= 9) || (pme4 >> 2) <= 3;
      if (recuoCount > 500) { console.log(`  JAM-FIM t${attempts} d${stats[2]} pl${stats[3]},${stats[4]}`); break; } // o corpo engasgado não abre: a tentativa vira
      const gpR = npcPerto(3);
      if (gpR !== null) {
        // a guarda (caçador) no alcance do aço: o recuo é o boneco de
        // treino — sai do lugar em dash (o compromisso deles é o aço)
        const dgR = dodgeFrom(target, [[npcV[gpR * STRIDE + 2], npcV[gpR * STRIDE + 3]]], true);
        w.pfb_step(dgR ? (dirBit(dgR) | 64) : 0); pump();
      } else if (npcCorpoPerto(2)) {
        // o corpo NEUTRO engarrafou o caminho: QUIETO — o vaivém do recuo
        // é barulho a cada 2 ticks e é ele que chama ELA para o bot parado
        // (t12: o beira-rio acampou a boca e a farejada veio de 8 tiles).
        // O corpo wandera sozinho; parado não há rastro novo
        w.pfb_step(0); pump();
      } else if (gazeVivoAqui()) {
        const dg4 = dodgeFrom(target, [[stats[5], stats[6]]]);
        w.pfb_step(dg4 ? (dirBit(dg4) | 64) : 0); pump();
      } else if (exposto4) { w.pfb_step(0); pump(); }
      else if (nowTick % 2 === 0) { w.pfb_step(lastMv | 32); pump(); } // dá o meio-passo ao corpo
      else { w.pfb_step(0); pump(); }
      if (stats[0] !== 1) { console.log(`  M2 t${attempts} m${stats[1]} d${stats[2]} pl${stats[3]},${stats[4]} ela${stats[5]},${stats[6]}`); deathReasons[stats[1]] = (deathReasons[stats[1]] || 0) + 1; break; }
      if (stats[0] === 3) { won = true; break; }
      continue;
    }
    if (stats[0] === 2) {
      console.log(`  MORDE t${attempts} m${stats[1]} d${stats[2]} pl${stats[3]},${stats[4]} ela${stats[5]},${stats[6]}`);
      console.log(`  M2 t${attempts} m${stats[1]} d${stats[2]} pl${stats[3]},${stats[4]} ela${stats[5]},${stats[6]}`);
      deathReasons[stats[1]] = (deathReasons[stats[1]] || 0) + 1;
      break;
    }
    if (stats[0] === 3) { won = true; break; }
  }
  console.log(`  fim t${attempts} state${stats[0]} d${stats[2]} bag${stats[22]} coroa${stats[8]} s${steps} hp${stats[24]} br${JSON.stringify(brCount)}`);
  for (const k of Object.keys(brCount)) brCount[k] = 0;
  if (won) { playthroughOK = true; console.log(`PASS - playthrough (tentativa ${attempts}, ${steps} steps)`); }
}
if (!playthroughOK) console.log(`FAIL - playthrough: ${attempts} tentativas, mortes:`, deathReasons);
dump('FLOOR no fim do playthrough (depth=' + stats[2] + ', state=' + stats[0] + ')');

// ---------- 3b. masmorra decorada: grades, caveiras e poças ----------
// A planta toda passa pelas masmorras no playthrough: a decoração da cela
// (grades '|', caveiras '¥' nas abertas) e as poças rasas do andar fundo
// têm que existir EM TELA pelo menos uma vez na passagem.
const dungeonDecor = playthroughOK && dec.bars > 0 && dec.skull > 0 && dec.sawD3 && dec.shallow3 > 0;
console.log(dungeonDecor
  ? `PASS - masmorra decorada (grades=${dec.bars}, caveiras=${dec.skull}, poças d3=${dec.shallow3})`
  : `FAIL - masmorra decorada (grades=${dec.bars}, caveiras=${dec.skull}, poças d3=${dec.shallow3}, sawD3=${dec.sawD3})`);

// ---------- 3b-bis. bocarra decorada: úmida e cheia do acervo ----------
// A BOCARRA (6-8) tem que entregar o LUGAR: corpos '¶' trazidos pela criatura
// em massa, caveiras em pilha, água '=' da umidade — e a passagem do bot de
// verdade por lá (limiares generosos: a randagem varia por seed, a ESCALA é
// reada — perto de 300 ossos/carne nos três andares somados)
const caveDecor = playthroughOK && dec.sawCave && dec.corpse > 80 && dec.caveSkull > 120 && dec.caveWater > 0;
console.log(caveDecor
  ? `PASS - bocarra decorada (corpos ¶=${dec.corpse}, caveiras do acervo=${dec.caveSkull}, água=${dec.caveWater})`
  : `FAIL - bocarra decorada (corpos ¶=${dec.corpse}, caveiras=${dec.caveSkull}, água=${dec.caveWater}, sawCave=${dec.sawCave})`);

// ---------- 3b-ter. a pista não contada ----------
// A DENSIDADE do acervo cresce rumo à coroa: no andar 8, longe do Ferro
// (d>=25) o chão é mais osso que pedra não; a 10 tiles dela (d<=10) o monte
// domina. A cerca entregue é IMAGEM — a mecânica nenhum a dita (regra das
// pílulas). pfb_debug_floor pula o bot direto a fundo e a planta fala.
const pista = scenario('a pista não contada: o acervo se empilha rumo à coroa', () => {
  w.pfb_new_game(1234567);
  w.pfb_debug_floor(8);
  if (stats[0] !== 1) return false;
  ensureViews();
  let crown = -1;
  for (let i = 0; i < Wd * Hd; i++) if (wmap[i] === 0xA7) { crown = i; break; }
  if (crown < 0) return false;
  const cx = crown % Wd, cy = (crown / Wd) | 0;
  const acervo = (t) => t === 0xA5 || t === 0xB6;
  const chao = (t) => t === 0x2E || acervo(t) || t === 0x3D; // candidatos do piso
  let nearC = 0, nearT = 0, farC = 0, farT = 0;
  for (let i = 0; i < Wd * Hd; i++) {
    if (!chao(wmap[i])) continue;
    const d = Math.abs((i % Wd) - cx) + Math.abs(((i / Wd) | 0) - cy);
    if (d <= 10) { nearT++; if (acervo(wmap[i])) nearC++; }
    else if (d >= 25) { farT++; if (acervo(wmap[i])) farC++; }
  }
  if (nearT < 30 || farT < 60) return false; // janela pequena demais: honesto
  const nearD = nearC / nearT, farD = farC / farT;
  return nearD >= 0.65 && farD <= 0.40 && nearD > farD * 1.8;
});

// ---------- 3b-quater. a bocarra é rede: a entrada e a saída nunca se cortam num tile ----------
// O problema do jogador: a árvore de túneis fazia de cada túnel um gargalo
// ÚNICO — ela estacionava e não havia volta. Agora é regra de CONSTRUÇÃO
// (gen.rs): toda câmara ganha a segunda boca e 1-2 atalhos de desvio. O teste
// mede o que se sente no escuro: entre '<' e '>'/'§' existem DOIS caminhos
// disjuntos, isto é, nenhum tile único separa a entrada da saída. Max-flow
// por vértice clivado (capacidade 1 por tile; entrar e sair, 999).
const caveNet = scenario('bocarra em rede: nenhum tile único corta a entrada da saída', () => {
  const okTile = (t) => t !== 0x23 && t !== 0x30 && t !== 0x7C && t !== 0xF7; // parede, pilar, grade e fundura fora; escombro '%' PASSA (é caminhável para o jogador)
  for (let s = 0; s < 8; s++) {
    for (const dep of [6, 7, 8]) {
      w.pfb_new_game(4242 + s * 7919);
      w.pfb_debug_floor(dep);
      if (stats[0] !== 1) return false;
      ensureViews();
      const V = Wd * Hd;
      let up = -1, dn = -1;
      for (let i = 0; i < V; i++) {
        if (wmap[i] === 0x3C && up < 0) up = i;
        if ((wmap[i] === 0x3E || wmap[i] === 0xA7) && dn < 0) dn = i;
      }
      if (up < 0 || dn < 0) return false;
      // grafo clivado: i = boca de entrada do tile, V+i = saída
      const S = 2 * V, T = 2 * V + 1, n = T + 1;
      const adj = Array.from({ length: n }, () => []);
      const cap = new Map(); // chave u*n+v -> residual
      const add = (u, v, c) => {
        adj[u].push(v); adj[v].push(u);
        cap.set(u * n + v, (cap.get(u * n + v) || 0) + c);
        if (!cap.has(v * n + u)) cap.set(v * n + u, 0);
      };
      for (let i = 0; i < V; i++) if (okTile(wmap[i])) add(i, V + i, i === up || i === dn ? 999 : 1);
      for (let y = 0; y < Hd; y++) for (let x = 0; x < Wd; x++) {
        const i = y * Wd + x;
        if (!okTile(wmap[i])) continue;
        if (x + 1 < Wd && okTile(wmap[i + 1])) { add(V + i, i + 1, 999); add(V + i + 1, i, 999); }
        if (y + 1 < Hd && okTile(wmap[i + Wd])) { add(V + i, i + Wd, 999); add(V + i + Wd, i, 999); }
      }
      add(S, up, 999); add(V + dn, T, 999);
      let flow = 0;
      for (;;) {
        const prev = new Int32Array(n).fill(-1);
        const q = [S]; prev[S] = S;
        for (let h = 0; h < q.length && prev[T] === -1; h++) {
          const u = q[h];
          for (const v of adj[u]) if (prev[v] === -1 && cap.get(u * n + v) > 0) { prev[v] = u; q.push(v); }
        }
        if (prev[T] === -1) break;
        for (let v = T; v !== S;) {
          const u = prev[v];
          cap.set(u * n + v, cap.get(u * n + v) - 1);
          cap.set(v * n + u, cap.get(v * n + u) + 1);
          v = u;
        }
        flow++;
        if (flow >= 2) break; // dois caminhos disjuntos: o que importa
      }
      if (flow < 2) return false;
    }
  }
  return true;
});

// ---------- 3a-ter. regressão: a escada de descida nunca nasce perto da entrada ----------
// A descida '>' / coroa '§' é escolhida POR CAMPO DE DISTÂNCIA desde '<'
// (bfsImpl no fim de genOnce): LIM por tema 16/16/20/22, o espelho de
// lim_descida (gen.rs). O cenário varre seeds e andares medindo a distância
// de ROTA (a métrica do jogo: paredes '#', pilares '0', grades '|' e
// funduras '÷' não se passam; portas, escombro e água passam) — o mesmo
// acordo que o walkable() do Rust.
function plainDist(map, Wd, Hd, from, to) {
  const seen = new Uint8Array(Wd * Hd);
  const q = [[from % Wd, (from / Wd) | 0, 0]];
  seen[from] = 1;
  while (q.length) {
    const [x, y, d] = q.shift();
    if (y * Wd + x === to) return d;
    for (const [dx, dy] of [[0, -1], [0, 1], [-1, 0], [1, 0]]) {
      const nx = x + dx, ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= Wd || ny >= Hd) continue;
      const j = ny * Wd + nx;
      if (seen[j]) continue;
      const t = map[j];
      if (t === 35 || t === 48 || t === 124 || t === 0xF7) continue;
      seen[j] = 1;
      q.push([nx, ny, d + 1]);
    }
  }
  return 1 / 0;
}
const farStairs = (() => {
  let ok = true;
  for (let s = 0; s < 24; s++) {
    w.pfb_new_game(3000 + s * 7919);
    for (let d = 1; d <= 8; d++) {
      w.pfb_debug_floor(d);
      ensureViews();
      let up = -1, dn = -1;
      for (let i = 0; i < Wd * Hd; i++) {
        if (wmap[i] === 0x3C && up < 0) up = i;
        if ((wmap[i] === 0x3E || wmap[i] === 0xA7) && dn < 0) dn = i;
      }
      if (up < 0 || dn < 0) { ok = false; break; }
      const bd = plainDist(wmap, Wd, Hd, up, dn);
      const lim = d >= 6 ? 22 : d >= 4 ? 20 : 16; // espelho do lim_descida
      // forma negativa de propósito: rota INEXISTENTE (plainDist dá 1/0)
      // tem de reprovar o gate — Infinity >= lim enganaria a checagem;
      // conectividade é requisito, não cortesia
      if (!(bd >= lim)) { ok = false; break; }
    }
    if (!ok) break;
  }
  return ok;
})();
console.log(farStairs
  ? 'PASS - escada longe: a descida nunca nasce colada na entrada'
  : 'FAIL - escada longe');


// ---------- 3a-bis. regressão: a tela de morte nos esgotos ----------
// Bug real: a tela de morte compunha no stride do andar ATUAL (80 colunas no
// esgoto), mas o JS fora de jogo lê o grid como viewport 56x32 — rasgava em
// diagonal. Descer até os Canais e morrer lá tem que reportar dims 56x32.
let deadUi = false;
{
  for (let attempt = 1; attempt <= 40 && !deadUi; attempt++) {
    w.pfb_new_game(7000 + attempt * 7919);
    let steps = 0, onSewer = false;
    while (steps < 24000 && stats[0] === 1) {
      ensureViews();
      steps++;
      dangerMemo = new Array(Wd * Hd).fill(); // memo de perigo expira por andar
      let target;
      if (stats[2] < 4) {
        target = findTile(0x3E); // desce até o esgoto (floor 4)
      } else {
        onSewer = true;
        target = stats[5] + stats[6] * Wd; // e vai DE ENCONTRO a ela: morrer lá
      }
      if (target < 0) break;
      const pos = stats[3] + stats[4] * Wd;
      let mvBit = 0;
      if (target !== pos) {
        const route = onSewer
          ? bfsRoute(target, false)
          : (bfsRoute(target, true) || bfsRoute(target, false));
        if (!route || !route.length) {
          // ELA patrulha EM CIMA do tile-alvo (o corpo dela é parede no
          // plano): o ladrão de verdade ESPERA a ronda sair de cima da
          // escada — não desiste no primeiro null
          w.pfb_step(0); pump();
          if (stats[0] !== 1) break;
          if (steps > 24000) { console.log(`  canais: rota nula t${attempt} d${stats[2]} s${steps} tgt${target}`); break; }
          continue;
        }
        mvBit = dirTo(pos, route[0]);
      }
      w.pfb_step(mvBit); pump();
      if (stats[0] !== 1) { console.log(`  M2 t${attempts} m${stats[1]} d${stats[2]} pl${stats[3]},${stats[4]} ela${stats[5]},${stats[6]}`); deathReasons[stats[1]] = (deathReasons[stats[1]] || 0) + 1; break; }
      if (onSewer && stats[2] !== 4) onSewer = false; // subiu de volta
    }
    if (onSewer && stats[0] === 2) {
      const ok = stats[16] === 56 && stats[17] === 32;
      console.log(`  morte no esgoto (tentativa ${attempt}, motivo ${stats[1]}): dims ${stats[16]}x${stats[17]} -> ${ok ? 'OK' : 'QUEBRADO'}`);
      deadUi = ok;
    }
  }
}
console.log(deadUi
  ? 'PASS - morte nos Canais: tela de morte compõe 56x32'
  : 'FAIL - morte nos Canais: tela de morte');

// ---------- 3c. coroa-fantasma: nasce longe, evapora ao chegar perto ----------
// A mentira mais cruel (ideia da sessão de design): uma § a 8-14 tiles que
// some a d<=2. Na bancada ela nunca nascia (0/40 jogos) — o teste trava o
// regresso: nível 2 sustentado tem que produzi-la, e chegar perto a desmascara.
let crownOK = false;
{
  w.pfb_new_game(1234567);
  const fdv = new DataView(w.memory.buffer, w.pfb_debug_fear_ptr(), 20);
  const crownOn = () => { w.pfb_debug_fear_ptr(); return fdv.getUint32(16, true) > 0; };
  for (let k = 0; k < 40; k++) { w.pfb_step(0); pump(); }
  const far = findCell((p) => (p & 1) && ((p >> 2) >= 14));
  if (far) place(far.x, far.y);
  // exploração prévia: o jogador REAL já viu o andar antes de enlouquecer.
  // A coroa-fantasma só nasce em tile LEMBRADO (SEEN) — sem isso o cenário
  // nunca a produz (mapa virgem). Teleportes apenas computam FOV, não tickam.
  for (let y = 2; y < Hd - 2; y += 5) {
    for (let x = 2; x < Wd - 2; x += 7) {
      if (w.pfb_debug_probe(x, y) & 1) place(x, y);
    }
  }
  if (far) place(far.x, far.y); // volta ao ponto de espera
  const vanishC0 = evSeen[21] || 0;
  // nível 2 sustentado (re-injeta; o trauma sozinho segura só até metade)
  let born = false;
  for (let k = 0; k < 900 && !born; k++) {
    if (k % 25 === 0) w.pfb_debug_fear(60);
    w.pfb_step(0); pump();
    if (stats[0] !== 1) break;
    born = crownOn();
  }
  if (born) {
    // acha a § no GRID (andar 1 não tem coroa REAL: só pode ser a mentira)
    ensureViews();
    let pc = -1;
    for (let i = 0; i < Wd * Hd; i++) if (grid[i * 2] === 0xA7) { pc = i; break; }
    if (pc >= 0) {
      // caminha até ela: a d<=2 a coroa-fantasma desmascara (EV_VANISH_C)
      const pos = () => stats[3] + stats[4] * Wd;
      for (let s = 0; s < 240 && stats[0] === 1 && (evSeen[21] || 0) === vanishC0; s++) {
        if (pc === pos()) break;
        dangerMemo = new Array(Wd * Hd);
        const route = bfsRoute(pc, true) || bfsRoute(pc, false);
        if (!route || !route.length) break;
        w.pfb_step(dirTo(pos(), route[0])); pump();
      }
      for (let s = 0; s < 6 && crownOn(); s++) { w.pfb_step(0); pump(); } // fade termina
      crownOK = (evSeen[21] || 0) > vanishC0 && !crownOn();
    }
  }
  console.log(crownOK
    ? 'PASS - coroa-fantasma: nasce longe, evapora ao chegar perto'
    : 'FAIL - coroa-fantasma');
}

// ---------- 3b. vislumbre determinístico do corpo ----------
// O corpo é efêmero em tela; se os cenários/playthrough não o revelaram,
// procura uma célula com LOS a 3..6 da cabeça e coloca o jogador lá.
if (!bodySeen) {
  w.pfb_new_game(1234567);
  for (let k = 0; k < 40; k++) { w.pfb_step(0); pump(); }
  outer:
  for (let x = 1; x < Wd - 1; x++) {
    for (let y = 1; y < Hd - 1; y++) {
      const p = w.pfb_debug_probe(x, y);
      const d = p >> 2;
      if ((p & 2) === 0 || d < 3 || d > 8) continue;
      w.pfb_debug_place(x, y); // render + FOV imediatos
      for (let i = 0; i < Wd * Hd; i++) {
        if ((grid[i * 2 + 1] & 0x7f) === 0x0B) { bodySeen = true; break outer; }
      }
    }
  }
}

// ---------- 3d. O FRAGMENTO SOMBRIO: nascimento por andar ----------
// A raridade é contrato: raro no térreo (1/4), menos raro na masmorra
// (2/5 · 1/2), garantido — e ÚNICO — no primeiro nível dos canais (o 4),
// inexistente do 5 para baixo (o fundo já pulsa por si). E todo '¤' nasce
// em piso seco. Uma varredura de seeds x andares prova os dois lados.
let shardOK = false;
{
  const countShards = () => {
    ensureViews();
    let n = 0;
    for (let i = 0; i < Wd * Hd; i++) if (wmap[i] === 0xA4) n++;
    return n;
  };
  const secoCheck = (at) => { // réguas da posição: piso seco (probe bit0)
    if (!(w.pfb_debug_probe(at % Wd, (at / Wd) | 0) & 1)) dry = false;
  };
  let dry = true;

  // (A) UNICIDADE POR RUN: uma descida nova brota o '¤' NO MÁXIMO uma vez no
  // castelo inteiro — nem visto, nem pego. E a garantia da escada vira
  // "SEMPRE um em algum lugar de 1..4": o 4 brota o dele só se nada brotou
  // antes. 48 seeds espalhadas, descida 1..8 em ordem
  let runsOk = true, runsComAchado = 0;
  for (let s = 0; s < 48; s++) {
    w.pfb_new_game(Math.imul(s + 1, 2654435761) >>> 0);
    let numa_run = 0;
    for (const d of [1, 2, 3, 4, 5, 6, 7, 8]) {
      w.pfb_debug_floor(d);
      const n = countShards();
      numa_run += n;
      if (d >= 5 && n > 0) runsOk = false; // o fundo: NUNCA
      if (numa_run > 1) runsOk = false;    // dois vivos no castelo: proibido
      if (n > 0) {
        secoCheck(wmap.indexOf(0xA4));
        // a regra de rota é DIRETO NO CAMPO DO JOGO (DMAP: o bfs de
        // player-terrain que adjudicou o lugar — nada de réguas JS)
        if (dmapView[wmap.indexOf(0xA4)] < 10) runsOk = false;
      }
    }
    if (numa_run !== 1) runsOk = false;    // a escada inteira: SEMPRE um
    else runsComAchado++;
  }

  // (B) CONTRATO POR ANDAR — a semente é apagada antes de cada andar isolado:
  // sem isso a unicidade por run engole os irmãos do sweep
  let f1 = 0, f2 = 0, f3 = 0, f4 = 0;
  const zones = [0, 0, 0, 0, 0, 0, 0, 0, 0]; // 3x3 sobre o mapa: a região varie
  for (let s = 0; s < 48; s++) {
    const seed = Math.imul(s + 1, 2654435761) >>> 0;
    for (const d of [1, 2, 3, 4]) {
      w.pfb_new_game(seed);
      w.pfb_debug_shard_reset();
      w.pfb_debug_floor(d);
      const n = countShards();
      if (d === 4 && n !== 1) runsOk = false; // o COBERTO isolado também é 1
      if (n > 0) {
        const at = wmap.indexOf(0xA4);
        const z = Math.min(2, (3 * (at % Wd) / Wd) | 0) + 3 * Math.min(2, (3 * ((at / Wd) | 0) / Hd) | 0);
        zones[z]++;
        if (dmapView[at] < 10) runsOk = false;  // rota >= 10 no campo do jogo
      }
      if (d === 1) f1 += n;
      else if (d === 2) f2 += n;
      else if (d === 3) f3 += n;
      else f4 += n;
    }
  }
  const zLive = zones.filter((z) => z > 0).length;
  if (zLive < 5) runsOk = false; // a região tem que VAGAR: >= 5 das 9 zonas du chão

  // bandas de 3σ da binomial (48 seeds, p por contrato: .25/.4/.5) —
  // um desvio de CONSTANTE aqui rejeita no gate, não passa como variância.
  // seeds ESPALHADAS (multiplicação áurea): o xorshift é linear em GF(2) —
  // seeds contíguas correlacionam o 1º draw do shard_roll e pintam viés
  // espurio na varredura (2000..2047 mediu ~2x a taxa real por puro
  // arranjo de bits baixos; espalhadas, 480 seeds = 22.3/39.8/49.8/100)
  shardOK = runsOk && dry
         && runsComAchado === 48   // TODA run brota seu um — 100% na escada
         && f1 >= 3 && f1 <= 21    // 1/4 esperado: 12/48 (±9)
         && f2 >= 9 && f2 <= 29    // 2/5 esperado: ~19/48
         && f3 >= 13 && f3 <= 35;  // 1/2 esperado: 24/48
  console.log(`  fragmento: ${runsComAchado}/48 runs com o seu um (unicidade) · contrato isolado: térreo ${f1}/48 · masmorra ${f2}/48-${f3}/48 · canais(4) ${f4}/48${dry ? ' · seco' : ' · MOLHADO'} · zonas vivas ${zLive}/9`);
  console.log(shardOK
    ? 'PASS - fragmento: UM no castelo inteiro por run, contrato por andar, nunca no fundo'
    : 'FAIL - fragmento (nascimento)');
}

// ---------- 3e. o pulso do fragmento: acha, leva, o peito obedece ----------
// O coração é o radar honesto: SEM fragmento e SEM coroa NUNCA bate (o
// silêncio é a linha de base); com o '¤' começa a bater (~0.6 s / 4
// ticks) e é CONTÍNUO: nunca desacelera além de 12 ticks (~1.7 s) quando
// ela some — o coração descansado que nunca para; a coroa liga o mesmo
// pulso.
let shardPulseOK = false;
{
  const heartCount = () => evSeen[24] || 0;
  // (a) o achado, no andar garantido: pega o '¤' ANDANDO até ele
  w.pfb_new_game(1234567);
  w.pfb_debug_floor(4);
  ensureViews();
  let at = -1;
  for (let i = 0; i < Wd * Hd; i++) if (wmap[i] === 0xA4) { at = i; break; }
  let picked = false, pulsoNasce = false;
  if (at >= 0) {
    const sx = at % Wd, sy = (at / Wd) | 0;
    // vizinho pisável do '¤': um passo até ele
    let nb = null;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const p = w.pfb_debug_probe(sx + dx, sy + dy);
      if (p & 1) { nb = { x: sx + dx, y: sy + dy }; break; }
    }
    if (nb) {
      place(nb.x, nb.y);
      const p0 = () => stats[3] + stats[4] * Wd;
      const ev0 = evSeen[23] || 0, h0 = heartCount();
      w.pfb_step(dirTo(p0(), at)); pump(); // pisa no '¤'
      picked = (evSeen[23] || 0) > ev0 && stats[20] === 1 && wmap[at] === 0x2E;
      pulsoNasce = heartCount() > h0; // o pulso nasce na mão: bate no mesmo tick
    }
    // (b) cadência: colada (a 7-12 de chebyshev, na coleira de re-place por
    // tick, SEM LOS pro jogador: nenhum olhar/morte a d>=6, gaze no esgoto
    // pede d<=5) tem que galopar; longe (22+, o teto da cadência) quase para
    if (picked) {
      let closeCell = null;
      for (let y = 1; y < Hd - 1 && !closeCell; y++)
        for (let x = 1; x < Wd - 1; x++) {
          if (!(w.pfb_debug_probe(x, y) & 1)) continue;
          const dc = Math.max(Math.abs(x - stats[3]), Math.abs(y - stats[4]));
          if (dc < 7 || dc > 12) continue;
          w.pfb_debug_bas_place(x, y);
          if (!(w.pfb_debug_probe(stats[3], stats[4]) & 2)) { closeCell = { x, y }; break; } // prova do LOS: dela pro jogador
        }
      let farCell = null;
      for (let y = 1; y < Hd - 1 && !farCell; y++)
        for (let x = 1; x < Wd - 1; x++) {
          if (!(w.pfb_debug_probe(x, y) & 1)) continue;
          const dc = Math.max(Math.abs(x - stats[3]), Math.abs(y - stats[4]));
          if (dc >= 22) { farCell = { x, y }; break; }
        }
      if (closeCell && farCell) {
        // o relógio do pulso atravessa as janelas (o HEART_T segue de onde
        // ficou e a troca compra batidas caras), então a régua honesta é o
        // INTERVALO MEDIANO entre batidas dentro de cada janela
        let beatsBase = heartCount();
        const runWindow = (cell, ticksOut) => {
          let tLast = null;
          for (let s = 0; s < 120 && stats[0] === 1; s++) {
            w.pfb_debug_bas_place(cell.x, cell.y); // ela presa na coleira
            w.pfb_step(0); pump(); // 120 ticks: ~9 ciclos longe, ~15 perto
            if (heartCount() > beatsBase) {
              beatsBase = heartCount();
              // fase 7: o ping FORÇA o piso (o peito galopa com o traidor) —
              // a régua da distância só mede as janelas quietas
              const pingando = pingLeft() > 0;
              if (!pingando && tLast !== null) ticksOut.push(s - tLast);
              tLast = pingando ? null : s;
            }
          }
        };
        const nearInt = [], farInt = [];
        runWindow(closeCell, nearInt);
        runWindow(farCell, farInt);
        const med = (a) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[(s.length / 2) | 0] : 0; };
        const nearMed = med(nearInt), farMed = med(farInt);
        // períodos do RT em ticks: colada 7..12 => 7..9 · longe 22+ => 12
        // (teto contínuo: o pulso NUNCA desacelera além dele)
        const cadOk = nearMed > 0 && farMed > 0 && nearMed < farMed
                   && farMed - nearMed >= 3 && farMed <= 14;
        console.log(`  cadência: colada(7-12) mediana ${nearMed}t · longe(22+) ${farMed}t (teto contínuo) ${cadOk ? 'OK' : 'FALHOU'}`);
        shardPulseOK = picked && pulsoNasce && cadOk;
      }
    }
  }
  // (c) sem nada, o peito fica CALADO (ela livre, geometria caótica);
  // e a coroa, sozinha, liga o mesmo pulso
  w.pfb_new_game(9999);
  const hQuiet0 = heartCount();
  const pingQuiet0 = evSeen[38] || 0;
  for (let s = 0; s < 60; s++) { w.pfb_step(0); pump(); }
  // fase 7: sem material, nenhum ping também — o silêncio é a linha de base
  const quiet = heartCount() === hQuiet0 && (evSeen[38] || 0) === pingQuiet0 && pingLeft() === 0;
  w.pfb_new_game(8888);
  w.pfb_debug_give_crown();
  for (let s = 0; s < 40; s++) { w.pfb_step(0); pump(); }
  const crownPulse = heartCount() > hQuiet0 && stats[20] === 1;
  console.log(`  calado sem nada ${quiet ? 'OK' : 'FALHOU'} · coroa pulsa ${crownPulse ? 'OK' : 'FALHOU'}`);
  shardPulseOK = shardPulseOK && quiet && crownPulse;
  console.log(shardPulseOK
    ? 'PASS - pulso do fragmento (e da coroa): cadência pela distância, silêncio como base'
    : 'FAIL - pulso do fragmento');
}

// ---------- 3e-bis. fase 7: o ping do que chia ----------
// O fragmento é o material ERRADO: além do pulso no peito, ele entrega a sua
// posição EXATA a ela em pings (~90 ticks), por dezenas de ticks — e chia
// ONDE ESTÁ (a sombra não o cala). O coração galopa junto com o traidor. A
// coroa pinga no DOBRO (o topo do custo), re-acende a caçada eterna e
// respeita o esconderijo de sempre.

// uma célula caminhável LONGE do jogador e SEM LOS dele: a prova do ping não
// pode ser mascarada pelo olho dela. Deixa ELA plantada na célula achada.
function pingCell(minD) {
  const px = stats[3], py = stats[4];
  for (let y = 2; y < Hd - 2; y++)
    for (let x = 2; x < Wd - 2; x++) {
      if (!(w.pfb_debug_probe(x, y) & 1)) continue; // caminhável
      const d = Math.max(Math.abs(x - px), Math.abs(y - py));
      if (d < minD) continue;
      w.pfb_debug_bas_place(x, y);
      if (!(w.pfb_debug_probe(px, py) & 2)) return { x, y }; // sem LOS dela pro jogador
    }
  return null;
}

const pingFragmento = scenario('fase 7: o ping do fragmento liga, dura, expira e entrega o tile certo', () => {
  w.pfb_new_game(4711);
  w.pfb_debug_floor(2);
  ensureViews();
  // o jogador IMÓVEL numa SOMBRA: o ping do fragmento NÃO respeita o
  // esconderijo (o da coroa respeita — o cenário dela prova o contraste)
  let sombra = -1;
  for (let i = 0; i < Wd * Hd; i++) if (wmap[i] === 0x2C) { sombra = i; break; }
  if (sombra < 0) return false;
  place(sombra % Wd, (sombra / Wd) | 0);
  let cell = pingCell(22);
  if (!cell) return false;
  const pv = () => new DataView(w.memory.buffer, w.pfb_debug_ai(), 64);
  const pingL = () => pv().getUint32(48, true);
  const pingT = () => pv().getUint32(52, true);
  const lx = () => pv().getUint32(56, true);
  const ly = () => pv().getUint32(60, true);
  pump(); // limpa o ring das sondagens (EV_BODY das trocas de lugar dela)
  const evP0 = evSeen[38] || 0;
  w.pfb_debug_give_shard();
  w.pfb_debug_bas_place(cell.x, cell.y);
  w.pfb_step(0); pump();
  const fired = (evSeen[38] || 0) === evP0 + 1 && pingL() === 30 && pingT() === 90;
  const tileCerto = lx() === stats[3] && ly() === stats[4] && pv().getUint32(12, true) === 2;
  const naSombra = wmap[stats[3] + stats[4] * Wd] === 0x2C;
  // o coração GALOPA: 12 ticks de frescor com ela a 22+ (cadência normal 12)
  // rendem >= 3 batidas; a janela quieta depois do ping rende menos
  let fast = 0, href = evSeen[24] || 0;
  for (let k = 0; k < 12; k++) {
    w.pfb_debug_bas_place(cell.x, cell.y);
    w.pfb_step(0); pump();
    if ((evSeen[24] || 0) > href) { href = evSeen[24] || 0; if (pingL() > 0) fast++; }
  }
  // DURA: o ping entrega a posição VIVA, não o retrato do disparo — e o
  // teste exige que o jogador ANDE (um vizinho pisável) para não passar
  // com a posição parada
  let durou = 0, moveu = 0;
  for (let k = 0; k < 4 && pingL() > 0; k++) {
    const px = stats[3], py = stats[4];
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = px + dx, ny = py + dy;
      if (nx > 0 && ny > 0 && nx < Wd - 1 && ny < Hd - 1 && (w.pfb_debug_probe(nx, ny) & 1)) {
        place(nx, ny);
        moveu++;
        break;
      }
    }
    w.pfb_debug_bas_place(cell.x, cell.y);
    w.pfb_step(0); pump();
    if (pingL() > 0 && lx() === stats[3] && ly() === stats[4]) durou++;
  }
  // EXPIRA: o frescor zera e um passo novo NÃO chega (sem ping, sem olho)
  while (pingL() > 0 && stats[0] === 1) {
    w.pfb_debug_bas_place(cell.x, cell.y);
    w.pfb_step(0); pump();
  }
  if (stats[0] !== 1) return false;
  const velhoX = stats[3], velhoY = stats[4];
  let mudou = false;
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    const nx = velhoX + dx, ny = velhoY + dy;
    if (nx > 0 && ny > 0 && nx < Wd - 1 && ny < Hd - 1 && (w.pfb_debug_probe(nx, ny) & 1)) {
      place(nx, ny); mudou = true;
      break;
    }
  }
  cell = pingCell(10);
  if (!mudou || !cell) return false;
  w.pfb_debug_bas_place(cell.x, cell.y);
  w.pfb_step(0); pump();
  const expirou = pingL() === 0 && (lx() !== stats[3] || ly() !== stats[4]);
  // a janela quieta (d >= 22 de novo): a cadência volta a ser a da distância
  cell = pingCell(22) || cell;
  let slow = 0; href = evSeen[24] || 0;
  for (let k = 0; k < 12; k++) {
    w.pfb_debug_bas_place(cell.x, cell.y);
    w.pfb_step(0); pump();
    if ((evSeen[24] || 0) > href) { href = evSeen[24] || 0; if (pingL() === 0) slow++; }
  }
  console.log(`  ping frag: liga ${fired ? 'OK' : 'FALHOU'} · tile ${tileCerto ? 'OK' : 'FALHOU'} · sombra ${naSombra ? 'OK' : 'FALHOU'} · dura ${durou}/4 (andou ${moveu}) · expira ${expirou ? 'OK' : 'FALHOU'} · coração ${fast} vs ${slow}`);
  return fired && tileCerto && naSombra && durou >= 3 && moveu >= 3 && expirou && fast >= 3 && slow < fast;
});

const pingCoroa = scenario('fase 7: a coroa pinga no dobro, re-acende a caçada e a sombra a cala', () => {
  w.pfb_new_game(5221);
  w.pfb_debug_floor(3);
  ensureViews();
  let cell = pingCell(22);
  if (!cell) return false;
  const pv = () => new DataView(w.memory.buffer, w.pfb_debug_ai(), 64);
  const pingL = () => pv().getUint32(48, true);
  const pingT = () => pv().getUint32(52, true);
  const lx = () => pv().getUint32(56, true);
  const ly = () => pv().getUint32(60, true);
  pump();
  const evP0 = evSeen[38] || 0;
  w.pfb_debug_give_crown();
  w.pfb_debug_bas_place(cell.x, cell.y);
  w.pfb_step(0); pump();
  const fired = (evSeen[38] || 0) === evP0 + 1 && pingL() === 30;
  const dobro = pingT() === 45; // a coroa pinga no dobro do fragmento (90)
  const tileCerto = lx() === stats[3] && ly() === stats[4] && pv().getUint32(12, true) === 2;
  // a caçada é ETERNA: o ping expira, e o PRÓXIMO (45) re-acende com a
  // posição NOVA — o farol contínuo virou pulso, mas o pulso nunca para
  for (let k = 0; k < 44; k++) {
    w.pfb_debug_bas_place(cell.x, cell.y);
    w.pfb_step(0); pump();
  }
  if (stats[0] !== 1) return false;
  const velhoX = stats[3], velhoY = stats[4];
  let mudou = false;
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    const nx = velhoX + dx, ny = velhoY + dy;
    if (nx > 0 && ny > 0 && nx < Wd - 1 && ny < Hd - 1 && (w.pfb_debug_probe(nx, ny) & 1)) {
      place(nx, ny); mudou = true;
      break;
    }
  }
  cell = pingCell(10);
  if (!mudou || !cell) return false;
  w.pfb_debug_bas_place(cell.x, cell.y);
  const evP1 = evSeen[38] || 0;
  w.pfb_step(0); pump();
  const reacendeu = (evSeen[38] || 0) === evP1 + 1 && lx() === stats[3] && ly() === stats[4] && pingT() === 45;
  // a SOMBRA cala a coroa: imóvel na sombra, o ping chia mas a posição NÃO
  // é entregue — o farol de sempre se apaga (o contraste com o fragmento)
  let sombra = -1;
  for (let i = 0; i < Wd * Hd; i++) if (wmap[i] === 0x2C) { sombra = i; break; }
  if (sombra < 0) return false;
  place(sombra % Wd, (sombra / Wd) | 0);
  cell = pingCell(10);
  if (!cell) return false;
  for (let k = 0; k < 44; k++) {
    w.pfb_debug_bas_place(cell.x, cell.y);
    w.pfb_step(0); pump();
  }
  if (stats[0] !== 1) return false;
  w.pfb_debug_bas_place(cell.x, cell.y);
  const evP2 = evSeen[38] || 0;
  w.pfb_step(0); pump();
  const sombraCala = (evSeen[38] || 0) === evP2 + 1
    && (lx() !== stats[3] || ly() !== stats[4])
    && wmap[stats[3] + stats[4] * Wd] === 0x2C;
  console.log(`  ping coroa: liga ${fired ? 'OK' : 'FALHOU'} · dobro ${dobro ? 'OK' : 'FALHOU'} · tile ${tileCerto ? 'OK' : 'FALHOU'} · re-acende ${reacendeu ? 'OK' : 'FALHOU'} · sombra ${sombraCala ? 'OK' : 'FALHOU'}`);
  return fired && dobro && tileCerto && reacendeu && sombraCala;
});

// ---------- 3f. o loop de extração: o saque, a sacola, o jingle e o portão ----------
// (prd-extracao-saqueadores-vida.md fase 1: entrar e sair vivo vale alguma coisa — o desfecho do
// ladrão sem coroa. A vitória continua sendo SÓ a coroa.)

// coleira da besta: ela presa no tile mais DISTANTE de um ponto — os
// cenários de extração são donos da geometria (pegar ao pisar não se
// prova com a boca dela em cima do '¢')
function keepAwayFrom(i) {
  const tx = i % Wd, ty = (i / Wd) | 0;
  let best = null, bd = -1;
  for (let y = 1; y < Hd - 1; y++)
    for (let x = 1; x < Wd - 1; x++) {
      if (!(w.pfb_debug_probe(x, y) & 1)) continue;
      const d = Math.max(Math.abs(x - tx), Math.abs(y - ty));
      if (d > bd) { bd = d; best = { x, y }; }
    }
  if (best) w.pfb_debug_bas_place(best.x, best.y);
}

// vizinho pisável de um tile (o pé de chegada de qualquer pegar/entrar)
function walkNeighbor(i) {
  const sx = i % Wd, sy = (i / Wd) | 0;
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    if (sx + dx < 0 || sy + dy < 0 || sx + dx >= Wd || sy + dy >= Hd) continue;
    if (w.pfb_debug_probe(sx + dx, sy + dy) & 1) return { x: sx + dx, y: sy + dy };
  }
  return null;
}

// 3f-a. o saque comum: UM punhado por andar (3..7, mais fundo mais saque)
// e o pegar ao pisar — a mecânica provada do '§'/'¤'
const relicSpawn = (() => {
  ensureViews();
  let perFloorOK = true;
  for (let d = 1; d <= 8; d++) {
    w.pfb_new_game(777);
    w.pfb_debug_floor(d);
    ensureViews();
    let n = 0;
    for (let i = 0; i < Wd * Hd; i++) if (wmap[i] === 0xA2) n++;
    if (n < 3) perFloorOK = false;
  }
  // pegar ao pisar: vizinho do '¢', um passo — evento 25, sacola 1, chão
  w.pfb_new_game(777);
  w.pfb_debug_floor(2);
  ensureViews();
  let picked = false;
  const at = findTile(0xA2);
  const nb = at >= 0 ? walkNeighbor(at) : null;
  if (nb) {
    keepAwayFrom(at);
    place(nb.x, nb.y);
    const ev0 = evSeen[25] || 0;
    w.pfb_step(dirTo(stats[3] + stats[4] * Wd, at)); pump();
    picked = (evSeen[25] || 0) > ev0 && stats[22] === 1 && wmap[at] === 0x2E;
  }
  console.log(perFloorOK && picked
    ? 'PASS - saque comum: punhado por andar (mais fundo, mais saque), pegar ao pisar'
    : 'FAIL - saque comum');
  return perFloorOK && picked;
})();

// 3f-b. a extração parcial: com saque OU com a rara lida na run, o '<' do
// térreo é DESFECHO (estado 6); sem nada, o portão não abre. A rara abre a
// saída SEM entrar na sacola (o objeto fica, a história sai) e a estante não
// recebe o tile. E o fundo da run (MAX_DEPTH) sobrevive
const extractOK = (() => {
  w.pfb_new_game(777);
  w.pfb_debug_floor(4); // desceu a fundo: MAX_DEPTH crava 4
  ensureViews();
  const mdOk = stats[23] === 4;
  w.pfb_debug_floor(1);
  ensureViews();
  const gate = findTile(0x3C);
  if (gate < 0 || !mdOk) return false;
  const nb = walkNeighbor(gate);
  if (!nb) return false;
  keepAwayFrom(gate);
  place(nb.x, nb.y);
  w.pfb_step(dirTo(stats[3] + stats[4] * Wd, gate)); pump();
  const noLoot = stats[0] === 1 && stats[3] === (gate % Wd) && stats[4] === ((gate / Wd) | 0); // em cima do portão, vivo: sem saque ele não abre
  // volta um passo e entra de novo, agora COM saque: o mesmo portão vira desfecho
  w.pfb_step(dirTo(gate, nb.y * Wd + nb.x)); pump(); // sai do tile
  w.pfb_debug_bag(1);
  place(nb.x, nb.y);
  if (stats[0] !== 1) return false;
  w.pfb_step(dirTo(stats[3] + stats[4] * Wd, gate)); pump();
  const bagExtract = noLoot && stats[0] === 6 && stats[22] === 1 && stats[23] === 4;
  if (!bagExtract) return false;

  // ---- a RARA: pisa nela, lê, e volta ao portão com a sacola VAZIA ----
  w.pfb_new_game(778);
  ensureViews();
  w.pfb_debug_codex_clear(); // isola: o código do teste não herda leituras
  w.pfb_shelf_set(0, 0, 0); // a estante limpa: o absorve não pode ganhar a rara
  const shelf0 = Array.from(new Uint8Array(w.memory.buffer, w.pfb_shelf_ptr(), 16));
  const gate2 = findTile(0x3C);
  // vizinho do portão que o pfb_debug_rare aceita (piso ou sombra)
  const spot = (() => {
    if (gate2 < 0) return null;
    const sx = gate2 % Wd, sy = (gate2 / Wd) | 0;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const x = sx + dx, y = sy + dy;
      if (x < 0 || y < 0 || x >= Wd || y >= Hd) continue;
      const t = wmap[y * Wd + x];
      if (t === 0x2E || t === 0x2C) return { x, y }; // T_FLOOR / T_SHADOW
    }
    return null;
  })();
  if (!spot) return false;
  w.pfb_debug_rare(spot.x, spot.y);
  keepAwayFrom(gate2);
  // o jogador nasce no '<' (place_player_at_up): pisa na rara e volta
  if (stats[3] !== gate2 % Wd || stats[4] !== ((gate2 / Wd) | 0)) return false;
  // uma comum aberta ANTES: o exame da rara entra na fila e o código tem
  // de lembrar a cena já na pega (a saída pode vir antes de a sessão abrir)
  w.pfb_debug_lore(1);
  w.pfb_step(dirTo(stats[3] + stats[4] * Wd, spot.y * Wd + spot.x)); pump();
  const codexRare = ((w.pfb_codex_get() >>> 0) & (1 << 5)) !== 0; // id 5: capitão
  const rareRead = stats[0] === 1 && stats[22] === 0 && wmap[spot.y * Wd + spot.x] === 0x2E;
  w.pfb_step(dirTo(stats[3] + stats[4] * Wd, gate2)); pump();
  const shelf1 = Array.from(new Uint8Array(w.memory.buffer, w.pfb_shelf_ptr(), 16));
  const storyOut = stats[0] === 6 && stats[22] === 0 && gridText().includes('a historia saiu com voce');
  const noShelf = shelf0.every((v, i) => shelf1[i] === v);
  if (!(rareRead && codexRare && storyOut && noShelf)) return false;

  // ---- a PEÇA da run também paga a saída: só a clava dos beira-rio na
  // mão, sem sacola e sem rara, o '<' abre a extração (o próprio do ladrão
  // continua não pagando: o noLoot acima saiu com estilete + roupas). A
  // pega é a de VERDADE (o '!' no chão): o `debug_hold` pularia o T_WEAPON,
  // que é justamente o caminho do jogador.
  w.pfb_new_game(779);
  ensureViews();
  w.pfb_debug_npc_clear();
  const clSpot = plainPair();
  if (!clSpot) return false;
  keepAwayFrom(clSpot.y * Wd + clSpot.x);
  w.pfb_debug_drop(clSpot.x, clSpot.y, 0, 3); // clava dos Beira-rio no chão
  place(clSpot.nx, clSpot.ny);
  w.pfb_step(clSpot.dir); pump();
  if (stats[25] !== 5) return false; // o T_WEAPON equipou a clava
  // a armadilha silenciosa: voltar um passo e pisar de novo no tile da clava
  // NÃO pode devolver o estilete (o próprio do ladrão não vira drop no chão)
  w.pfb_step(dirTo(stats[3] + stats[4] * Wd, clSpot.ny * Wd + clSpot.nx)); pump();
  w.pfb_step(dirTo(stats[3] + stats[4] * Wd, clSpot.y * Wd + clSpot.x)); pump();
  if (stats[25] !== 5 || wmap[clSpot.y * Wd + clSpot.x] === 0x21) return false;
  // e a troca entre peças DE VERDADE continua: uma pá pega deixa a clava no
  // tile (a anterior cai); voltar e pisar nela devolve a clava
  const pSpot = plainPair();
  if (!pSpot) return false;
  w.pfb_debug_drop(pSpot.x, pSpot.y, 0, 0); // pá dos Cova
  place(pSpot.nx, pSpot.ny);
  w.pfb_step(pSpot.dir); pump();
  if (stats[25] !== 2 || wmap[pSpot.y * Wd + pSpot.x] !== 0x21) return false;
  w.pfb_step(dirTo(stats[3] + stats[4] * Wd, pSpot.ny * Wd + pSpot.nx)); pump();
  w.pfb_step(dirTo(stats[3] + stats[4] * Wd, pSpot.y * Wd + pSpot.x)); pump();
  if (stats[25] !== 5) return false;
  const gate3 = findTile(0x3C);
  const nb3 = gate3 >= 0 ? walkNeighbor(gate3) : null;
  if (!nb3) return false;
  keepAwayFrom(gate3);
  place(nb3.x, nb3.y);
  w.pfb_step(dirTo(stats[3] + stats[4] * Wd, gate3)); pump();
  const clavaOut = stats[0] === 6 && stats[22] === 0 && stats[25] === 5
    && gridText().includes('a clava dos beira-rio saiu com voce');
  if (!clavaOut) return false;
  // a clava que saiu com ele tem que voltar à ESTANTE e ser SELECIONÁVEL:
  // o bit 5 no espelho, o reload do localStorage simulado e o ciclo da tela
  const sb = new Uint8Array(w.memory.buffer, w.pfb_shelf_ptr(), 16);
  const saved = Array.from(sb);
  const sdv = new DataView(sb.buffer, sb.byteOffset, 16);
  const wm = sdv.getUint32(0, true), am = sdv.getUint32(4, true);
  if ((wm & (1 << 5)) === 0) return false;
  let rels = 0;
  for (let k = 0; k < 8; k++) rels |= (saved[8 + k] & 15) << (k * 4);
  // reload simulado: o RT perde a estante e o JS publica o localStorage
  w.pfb_shelf_set(0, 0, 0);
  w.pfb_shelf_set(wm, am, rels);
  w.pfb_loadout_open(781);
  if (stats[0] !== 7) return false;
  if (!gridText().includes('na estante: armas 1')) return false; // a clava está lá, mesmo sem relíquia
  if (!gridText().includes('a estante tem: armas 1')) return false; // o "nada" antigo mentia
  if (!gridText().includes('CLAVA DOS BEIRA-RIO')) w.pfb_menu(8); // RIGHT: próxima disponível
  if (!gridText().includes('CLAVA DOS BEIRA-RIO')) return false;
  w.pfb_menu(16); // ENTER: entra com a clava na mão
  if (stats[0] !== 1 || stats[25] !== 5) return false;

  // ---- e a armadura sozinha também: só o manto, sem arma de drop ----
  w.pfb_new_game(780);
  ensureViews();
  w.pfb_debug_wear(1); // o manto dos Cova
  const gate4 = findTile(0x3C);
  const nb4 = gate4 >= 0 ? walkNeighbor(gate4) : null;
  if (!nb4) return false;
  keepAwayFrom(gate4);
  place(nb4.x, nb4.y);
  w.pfb_step(dirTo(stats[3] + stats[4] * Wd, gate4)); pump();
  return stats[0] === 6 && stats[22] === 0 && stats[26] === 1
    && gridText().includes('o manto dos cova saiu com voce');
})();
console.log(extractOK
  ? 'PASS - extração parcial: com saque, rara lida ou peça na mão/corpo o portão é desfecho (estado 6), sem nada não abre; a rara abre a saída sem entrar na sacola e a estante fica; MAX_DEPTH sobrevive'
  : 'FAIL - extração parcial');

// 3f-c. o contador de cada moeda (a mudança do dono: o poço único de 4
// travava o pegar — "já pegou uma, não pega mais"): a 5ª moeda ENTRA e as
// origens seguem cravando; o pegar falha SÓ no teto físico (16) — o '¢'
// fica no tile, evento 26
const bagFullOK = (() => {
  w.pfb_new_game(777);
  w.pfb_debug_floor(3);
  w.pfb_debug_bag(4);
  ensureViews();
  let at = findTile(0xA2);
  let nb = at >= 0 ? walkNeighbor(at) : null;
  if (!nb) return false;
  keepAwayFrom(at);
  place(nb.x, nb.y);
  w.pfb_step(dirTo(stats[3] + stats[4] * Wd, at)); pump();
  const quinta = stats[22] === 5 && wmap[at] === 0x2E && stats[34] === 3; // a origem do 5º crava
  w.pfb_debug_bag(16); // o teto físico
  ensureViews();
  at = findTile(0xA2);
  nb = at >= 0 ? walkNeighbor(at) : null;
  if (!nb) return false;
  keepAwayFrom(at);
  place(nb.x, nb.y);
  const ev0 = evSeen[26] || 0;
  w.pfb_step(dirTo(stats[3] + stats[4] * Wd, at)); pump();
  return quinta && (evSeen[26] || 0) > ev0 && stats[22] === 16 && wmap[at] === 0xA2 && stats[0] === 1;
})();
console.log(bagFullOK
  ? 'PASS - contador por moeda: a 5a entra, o teto fisico (16) nega com o evento 26'
  : 'FAIL - contador por moeda');

// porta fechada na linha Bresenham de a→b? O jogo engole som por porta
// (DOOR_PENALTY × doors_on_line): a geometria do jingle tem que evitá-la
function doorOnLine(b, n) {
  let x = b.x, y = b.y;
  const dx = Math.abs(n.x - x), dy = Math.abs(n.y - y);
  const sx = n.x >= x ? 1 : -1, sy = n.y >= y ? 1 : -1;
  let err = dx - dy;
  for (let g = 0; g < 80; g++) {
    if (x === n.x && y === n.y) break;
    const e2 = 2 * err;
    if (e2 > -dy) { err -= dy; x += sx; }
    if (e2 < dx) { err += dx; y += sy; }
    if (x === n.x && y === n.y) break;
    if (wmap[y * Wd + x] === 0x2B) return true; // '+' no caminho: o range engole o som
  }
  return false;
}

// 3f-d. o jingle das moedas: cada 2 relíquias = passo +1 de raio (teto +2).
// Ela a ROTA 6 do passo (fora do ouvido claro de r5, fora do horizonte de
// morte: cheb >= 6): de mãos vazias o andar não chega; com 2 relíquias, chega
const jingleOK = (() => {
  w.pfb_new_game(777);
  for (let k = 0; k < 40; k++) { w.pfb_step(0); pump(); }
  let geo = null;
  for (let y = 2; y < Hd - 2 && !geo; y++)
    for (let x = 2; x < Wd - 2 && !geo; x++) {
      if (wmap[y * Wd + x] !== 46) continue; // passo em terra clara
      if (!(w.pfb_debug_probe(x, y) & 1)) continue;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = x + dx, ny = y + dy;
        if (wmap[ny * Wd + nx] !== 46) continue;
        // ela: qualquer célula pisável a ROTA 6 do passo, cheb >= 6
        for (let by = 1; by < Hd - 1 && !geo; by++)
          for (let bx = 1; bx < Wd - 1; bx++) {
            if (!(w.pfb_debug_probe(bx, by) & 1)) continue;
            if (Math.max(Math.abs(bx - nx), Math.abs(by - ny)) < 6) continue;
            if (routeDist({ x: nx, y: ny }, { x: bx, y: by }) !== 6) continue;
            w.pfb_debug_bas_place(bx, by);
            const p = w.pfb_debug_probe(stats[3], stats[4]);
            if (p & 2) continue; // ponto CEGO: sem LOS ela não vê (o teste é de OUVIDO, não de olho — com LOS a cheb 6 ela caça à vista)
            if (doorOnLine({ x: bx, y: by }, { x: nx, y: ny })) continue; // sem porta na linha: o range engole o som e o teste mente
            geo = { p: { x, y }, n: { x: nx, y: ny }, b: { x: bx, y: by } };
            break;
          }
        if (geo) break;
      }
    }
  if (!geo) return false;
  const quiet = (() => {
    w.pfb_debug_bas_place(geo.b.x, geo.b.y); // coleira: a patrulha andou desde a busca
    place(geo.p.x, geo.p.y);
    const inv0 = stats[7], ev0 = evSeen[10] || 0;
    w.pfb_step(dirTo(geo.p.y * Wd + geo.p.x, geo.n.y * Wd + geo.n.x)); pump();
    return stats[0] === 1 && inv0 === 0 && stats[7] === 0 && (evSeen[10] || 0) === ev0; // mãos vazias: o ouvido de r5 não alcança rota 6
  })();
  const heard = (() => {
    w.pfb_debug_bas_place(geo.b.x, geo.b.y); // coleira de novo: entre os passos ela patrulhou
    w.pfb_debug_bag(2);
    place(geo.p.x, geo.p.y);
    if (stats[0] !== 1) return false;
    const inv0 = stats[7], ev0 = evSeen[10] || 0;
    w.pfb_step(dirTo(geo.p.y * Wd + geo.p.x, geo.n.y * Wd + geo.n.x)); pump();
    return stats[0] === 1 && inv0 === 0 && stats[7] === 1 && (evSeen[10] || 0) > ev0; // o jingle: r6 alcança
  })();
  return quiet && heard;
})();
console.log(jingleOK
  ? 'PASS - jingle das moedas: cada 2 relíquias = passo +1 de raio (rota 6 ouvida só carregado)'
  : 'FAIL - jingle das moedas');

// 3f-e. morte não extrai: morrer carregado não vira desfecho — o estado é
// morte, o saque queima (o JS o esquece no new_game; o RT só entrega)
const deathNoExtract = (() => {
  w.pfb_new_game(777);
  for (let k = 0; k < 40; k++) { w.pfb_step(0); pump(); }
  w.pfb_debug_bag(1);
  w.pfb_debug_floor(3); // desceu carregado: MAX_DEPTH 3 (e a sacola atravessa o andar)
  ensureViews();
  const c = findCell((p) => (p & 1) && ((p >> 2) === 1));
  if (!c) return false;
  place(c.x, c.y);
  w.pfb_step(0); pump();
  return stats[0] === 2 && stats[1] === 2 && stats[22] === 1 && stats[23] === 3;
})();
console.log(deathNoExtract
  ? 'PASS - morte não extrai: morrer carregado é morte (estado 2), o saque queima no new_game'
  : 'FAIL - morte não extrai');

// 3f-f. o bot extrator: pega o saque mais próximo e volta — o loop do
// ladrão inteiro, do '¢' ao portão, provado ponta a ponta. Re-planeja
// quando um corpo (NPC) bloqueia o meio do caminho: andar não é pisar.
const botExtract = (() => {
  w.pfb_new_game(777);
  ensureViews();
  const pos = () => stats[3] + stats[4] * Wd;
  const walkTo = (target) => {
    let route = null, rIdx = 0, last = -1, recalc = 0;
    for (let n = 0; n < 4000 && stats[0] === 1; n++) {
      ensureViews();
      if (pos() === target) return true;
      if (target !== last || n >= recalc || route === null) {
        dangerMemo = new Array(Wd * Hd);
        route = bfsRoute(target, true) || bfsRoute(target, false);
        rIdx = 0; last = target; recalc = n + 6;
      }
      if (route === null || rIdx >= route.length) {
        // rota impossível AGORA: espera o ofício andar e re-planeja
        route = null;
        w.pfb_step(0); pump();
        if (stats[0] === 6) return true;
        if (stats[0] !== 1) return false;
        continue;
      }
      const c = route[rIdx];
      if (pos() === c) { rIdx++; continue; }
      keepAwayFrom(pos());
      const p0 = pos();
      w.pfb_step(dirTo(p0, c)); pump();
      if (stats[0] === 6) return true; // o portão do térreo: extração é o desfecho do bot
      if (stats[0] !== 1) return false;
      if (pos() === p0) route = null; // bloqueado (corpo no meio): replaneja
    }
    return stats[0] === 1 && pos() === target;
  };
  for (let n = 0; n < 2 && stats[0] === 1; n++) {
    let best = -1, bl = 1 / 0;
    for (let i = 0; i < Wd * Hd; i++) {
      if (wmap[i] !== 0xA2) continue;
      const d = routeDist({ x: stats[3], y: stats[4] }, { x: i % Wd, y: (i / Wd) | 0 });
      if (d < bl) { bl = d; best = i; }
    }
    if (best < 0) break;
    if (!walkTo(best)) break;
  }
  if (stats[0] !== 1 || stats[22] < 1) { console.log('FAIL - bot extrator (ida)'); return false; }
  const gate = findTile(0x3C);
  if (gate < 0) { console.log('FAIL - bot extrator (sem portão)'); return false; }
  const ok = walkTo(gate) && stats[0] === 6 && stats[22] >= 1;
  console.log(ok
    ? 'PASS - bot extrator: pega o saque mais proximo e volta (extração parcial ponta a ponta)'
    : 'FAIL - bot extrator (volta)');
  return ok;
})();

// ---------- 3g. fase 2: vida e golpe melee ----------
const ATK = 128; // o bit do golpe (J no JS)
function dummyView() { // espelho do boneco: [on, x, y, hp]
  return new Uint32Array(w.memory.buffer, w.pfb_debug_dummy_ptr(), 4);
}

// o GOLPE mata: 5 tentativas em 5 ticks com cooldown 2 = exatamente 3 golpes
// (dano 1 do estilete, HP 4 do boneco) — e você segue de pé, vida cheia
const attackKill = (() => {
  w.pfb_new_game(777);
  for (let k = 0; k < 40; k++) { w.pfb_step(0); pump(); } // fora do GRACE
  // par de tiles: você encostado no boneco (o passo nele é bloqueado)
  let spot = null;
  outer: for (let y = 2; y < Hd - 2; y++)
    for (let x = 2; x < Wd - 2; x++) {
      if (wmap[y * Wd + x] !== 46 || !(w.pfb_debug_probe(x, y) & 1)) continue;
      // o palco precisa de ar: corpo ambiente (o spawn raro dos
      // saqueadores wandera) a cheb 3 estraga o teste do encontro
      const ar = (cx2, cy2, r2) => {
        for (let dy2 = -r2; dy2 <= r2; dy2++) for (let dx2 = -r2; dx2 <= r2; dx2++) {
          const qx = cx2 + dx2, qy = cy2 + dy2;
          if (qx < 0 || qy < 0 || qx >= Wd || qy >= Hd) continue;
          if (npcIndexAt(qx, qy) >= 0) return false;
        }
        return true;
      };
      if (!ar(x, y, 3)) continue;
      for (const [dx, dy, dir] of [[1, 0, 8], [0, 1, 2]]) {
        const nx2 = x + dx, ny2 = y + dy;
        if (wmap[ny2 * Wd + nx2] === 46 && (w.pfb_debug_probe(nx2, ny2) & 1)) {
          spot = { x, y, nx: nx2, ny: ny2, dir };
          break outer;
        }
      }
    }
  if (!spot) { console.log("  ps: sem L/S/N"); return false; }
  keepAwayFrom(spot.y * Wd + spot.x); // ela longe do par: o teste é do golpe
  place(spot.x, spot.y);
  w.pfb_debug_dummy(spot.nx, spot.ny);
  const ev0 = evSeen[27] || 0;
  w.pfb_step(spot.dir); pump(); // vira para o boneco (o passo nele não anda)
  const turned = stats[3] === spot.x && stats[4] === spot.y;
  for (let k = 0; k < 7; k++) { w.pfb_step(ATK); pump(); }
  const d = dummyView();
  const ok = turned && (evSeen[27] || 0) - ev0 === 4
    && d[0] === 0 && d[3] === 0          // caiu no 4º golpe (HP 4 -> 0)
    && stats[0] === 1 && stats[24] === 4 // você intacto, vida cheia
    && stats[27] === 2;                  // o cooldown do último golpe ainda vivo
  console.log(ok
    ? 'PASS - golpe: 4 acertam matam o boneco, cooldown 2 (7 tentativas = 4 golpes, evento 27)'
    : 'FAIL - golpe (matar/cooldown)');
  return ok;
})();

// o GOLPE erra sem alvo: evento 28, o boneco em outro rumo nem arranha
const attackMiss = (() => {
  w.pfb_new_game(777);
  for (let k = 0; k < 40; k++) { w.pfb_step(0); pump(); }
  let spot = null;
  outer: for (let y = 2; y < Hd - 2; y++)
    for (let x = 2; x < Wd - 2; x++) {
      if (wmap[y * Wd + x] !== 46 || !(w.pfb_debug_probe(x, y) & 1)) continue;
      const clear = (xx, yy) => wmap[yy * Wd + xx] === 46 && (w.pfb_debug_probe(xx, yy) & 1);
      if (clear(x + 1, y) && clear(x, y + 1)) { spot = { x, y, nx: x + 1, ny: y }; break outer; }
    }
  if (!spot) return false;
  keepAwayFrom(spot.y * Wd + spot.x);
  place(spot.x, spot.y);
  w.pfb_debug_dummy(spot.nx, spot.ny);
  w.pfb_step(2); pump(); // vira para BAIXO (sem boneco nesse rumo)
  const m0 = evSeen[28] || 0, h0 = evSeen[27] || 0;
  w.pfb_step(ATK); pump();
  const d = dummyView();
  const ok = (evSeen[28] || 0) - m0 === 1 && (evSeen[27] || 0) === h0
    && d[0] === 1 && d[3] === 4 && stats[0] === 1;
  console.log(ok
    ? 'PASS - golpe erra sem alvo (evento 28), o boneco em outro rumo nem arranha'
    : 'FAIL - golpe (errar)');
  return ok;
})();

// O PASSO na sombra é r3 (o claro é r5) — a tabela de audição do README e
// do prd-extracao-saqueadores-vida.md. A MESMA distância de rota (4) que o passo no claro entrega a ela
// não é alcançada pelo passo no escuro: o chão engole o eco.
const passoNaSombra = (() => {
  w.pfb_new_game(777);
  for (let k = 0; k < 40; k++) { w.pfb_step(0); pump(); }
  // o palácio/andar que tiver a geometria certa: piso claro '.' e sombra ','
  // vizinhos, o bot pisando a sombra e voltando ao claro, e ELA a rota 4
  // SEM LOS (quem decide é o ouvido, não a vista). Os andares variam.
  let geo = null;
  for (const floor of [1, 2, 3, 4, 5, 6, 7, 8]) {
    if (floor > 1) { w.pfb_debug_floor(floor); ensureViews(); }
    const m = new Uint8Array(w.memory.buffer, w.pfb_debug_map_ptr(), Wd * Hd);
    let spot = null;
    outer: for (let y = 2; y < Hd - 2; y++)
      for (let x = 2; x < Wd - 2; x++) {
        if (m[y * Wd + x] !== 46) continue;
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const sx = x + dx, sy = y + dy;
          if (sx < 1 || sy < 1 || sx >= Wd - 1 || sy >= Hd - 1) continue;
          if (m[sy * Wd + sx] !== 44) continue;
          const nx = sx + dx, ny = sy + dy;
          if (nx < 1 || ny < 1 || nx >= Wd - 1 || ny >= Hd - 1) continue;
          if (m[ny * Wd + nx] !== 46 && m[ny * Wd + nx] !== 44) continue;
          spot = { L: { x, y }, S: { x: sx, y: sy }, N: { x: nx, y: ny } };
          break outer;
        }
      }
    if (!spot) continue;
    for (let y = 1; y < Hd - 1 && !geo; y++)
      for (let x = 1; x < Wd - 1 && !geo; x++) {
        if (m[y * Wd + x] !== 46 && m[y * Wd + x] !== 44) continue;
        const rs = routeDist(spot.S, { x, y });
        if (rs !== 4) continue;                        // r3 não alcança 4
        const rl = routeDist(spot.L, { x, y });
        if (rl < 3 || rl > 5) continue;                // r5 alcança
        // porta fechada no rumo do som desconta 3 do raio: a geo do teste
        // tem que ser de som limpo (o cenário mede r3/r5, não o muro)
        {
          let x0 = spot.L.x, y0 = spot.L.y;
          const ddx = Math.abs(x - x0), ddy = Math.abs(y - y0), sx = x0 < x ? 1 : -1, sy = y0 < y ? 1 : -1;
          let err = ddx - ddy, doors = 0;
          for (;;) {
            if (m[y0 * Wd + x0] === 0x2B) doors++;
            if (x0 === x && y0 === y) break;
            const e2 = 2 * err;
            if (e2 > -ddy) { err -= ddy; x0 += sx; }
            if (e2 < ddx) { err += ddx; y0 += sy; }
          }
          if (doors > 0) continue;
        }
        w.pfb_debug_bas_place(x, y);
        const pl = w.pfb_debug_probe(spot.L.x, spot.L.y);
        const ps = w.pfb_debug_probe(spot.S.x, spot.S.y);
        if ((pl & 2) || (ps & 2)) continue;            // a vista decidiria
        if ((ps >> 2) <= 2) continue;                  // perto demais: o hálito dela
        geo = { spot, floor };
      }
    if (geo) break;
  }
  if (!geo) { console.log('  ps: sem geometria'); return false; }
  const { spot } = geo;
  if (stats[7] !== 0) { console.log(`  ps: bst=${stats[7]}`); return false; } // ela em patrulha
  place(spot.N.x, spot.N.y);
  const a0 = evSeen[10] || 0, b0 = stats[7];
  w.pfb_step(dirBit({ dx: spot.S.x - spot.N.x, dy: spot.S.y - spot.N.y })); pump();
  const pisouSombra = stats[3] === spot.S.x && stats[4] === spot.S.y;
  const sombraCala = pisouSombra && stats[0] === 1 && stats[7] === b0 && (evSeen[10] || 0) === a0;
  const a1 = evSeen[10] || 0;
  w.pfb_step(dirBit({ dx: spot.L.x - spot.S.x, dy: spot.L.y - spot.S.y })); pump();
  const pisouClaro = stats[3] === spot.L.x && stats[4] === spot.L.y;
  const claroAcorda = pisouClaro && ((evSeen[10] || 0) > a1 || stats[7] === 1);
  console.log(sombraCala && claroAcorda
    ? 'PASS - o passo na sombra é r3 (cala a rota 4) e o passo no claro é r5 (acorda)'
    : `FAIL - passo (sombra cala=${sombraCala}, claro acorda=${claroAcorda}, pisouS=${pisouSombra}, pisouL=${pisouClaro}, BST=${stats[7]})`);
  return sombraCala && claroAcorda;
})();


// A PÁ empurra o osso do caminho (ITENS §2): o ¥/¶ anda um tile no rumo do
// passo e o passo SE CONSOME no empurrão — o jogador fica onde estava.
const paEmpurra = scenario('fase 8: a pá empurra o osso e o passo se consome', () => {
  w.pfb_new_game(777);
  w.pfb_debug_floor(8); // a Bocarra é feita de osso
  ensureViews();
  w.pfb_debug_npc_clear();
  const ch = (x, y) => x > 0 && y > 0 && x < Wd - 1 && y < Hd - 1 && [46, 44].includes(wmap[y * Wd + x]);
  let spot = null;
  outer: for (let y = 2; y < Hd - 2; y++)
    for (let x = 2; x < Wd - 2; x++) {
      if (wmap[y * Wd + x] !== 0xA5) continue; // a caveira ¥
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const bx = x + dx, by = y + dy, px = x - dx, py = y - dy;
        if (!ch(bx, by) || !ch(px, py)) continue;
        if (npcIndexAt(bx, by) >= 0 || npcIndexAt(px, py) >= 0) continue;
        if (Math.max(Math.abs(x - stats[5]), Math.abs(y - stats[6])) <= 6) continue; // longe DELA
        spot = { x, y, bx, by, px, py, dir: dx === 1 ? 8 : dx === -1 ? 4 : dy === 1 ? 2 : 1 };
        break outer;
      }
    }
  if (!spot) { console.log('  pa: sem osso empurravel'); return false; }
  w.pfb_debug_hold(2); // a pá na mão
  place(spot.px, spot.py);
  const antes = stats[3] + stats[4] * Wd;
  w.pfb_step(spot.dir); pump();
  const parou = stats[0] === 1 && stats[3] + stats[4] * Wd === antes;
  const moveu = wmap[spot.by * Wd + spot.bx] === 0xA5 && wmap[spot.y * Wd + spot.x] !== 0xA5;
  console.log(parou && moveu
    ? 'PASS - a pá empurra o osso e o passo se consome'
    : `FAIL - pá (parou=${parou}, ossoMoveu=${moveu})`);
  return parou && moveu;
});

// O DEVOTO morto pelo ladrão leva a oferenda: o npc_die lê o tile gravado
// (x | y<<8) como ÍNDICE — antes o min() caía num índice qualquer e a ª
// ficava no mapa para sempre.
const oferendaMorre = scenario('fase 8: o devoto morto pelo ladrão leva a oferenda', () => {
  w.pfb_new_game(777);
  ensureViews();
  w.pfb_debug_npc_clear();
  const ch = (x, y) => x > 0 && y > 0 && x < Wd - 1 && y < Hd - 1 && [46, 44].includes(wmap[y * Wd + x]);
  const relG = (g) => { const v = npcView(); for (let i = 0; i < 16; i++) if (v[i * STRIDE] === 1 && v[i * STRIDE + 1] === g) return i; return -1; };
  const contaOferenda = () => { let n = 0; for (let i = 0; i < Wd * Hd; i++) if (wmap[i] === 0xAA) n++; return n; };
  const aberto3 = (x, y) => {
    for (let dy = -1; dy <= 1; dy++)
      for (let dx = -1; dx <= 1; dx++) {
        const nx = x + dx, ny = y + dy;
        if (!ch(nx, ny) || npcIndexAt(nx, ny) >= 0 || wmap[ny * Wd + nx] === 0xAA) return false;
      }
    return true;
  };
  // um 3x3 de piso limpo no térreo do palácio (andar 1); o devoto é de
  // dev tool (nasce solto, com a oferenda), não a procissão: o cenário é
  // do npc_die, não da fila
  let base = null;
  for (let y = 3; y < Hd - 3 && !base; y++)
    for (let x = 3; x < Wd - 3 && !base; x++)
      if (aberto3(x, y) && !(Math.abs(x - stats[3]) <= 1 && Math.abs(y - stats[4]) <= 1)) base = { x, y };
  if (!base) { console.log('  of: sem 3x3'); return false; }
  const antes = contaOferenda();
  w.pfb_debug_npc(2, base.x, base.y);
  const i = npcIndexAt(base.x, base.y);
  if (i < 0) { console.log(`  of: spawn falhou em ${base.x},${base.y}`); return false; }
  if (contaOferenda() !== antes + 1) { console.log('  of: sem oferenda no spawn'); return false; }
  // o golpe nas costas: o ladrão encara o devoto que olha na direção dele
  const dirNum = (d) => d === 8 ? 3 : d === 2 ? 1 : d === 4 ? 2 : 0;
  let morto = false;
  for (let tent = 0; tent < 10 && !morto; tent++) {
    const j = relG(2);
    if (j < 0) { morto = true; break; }
    const dx = npcView()[j * STRIDE + 2], dy = npcView()[j * STRIDE + 3];
    let from = null;
    for (const [ddx, ddy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = dx + ddx, ny = dy + ddy;
      if (!ch(nx, ny) || npcIndexAt(nx, ny) >= 0 || wmap[ny * Wd + nx] === 0xAA) continue;
      from = { x: nx, y: ny, dir: ddx === 1 ? 4 : ddx === -1 ? 8 : ddy === 1 ? 1 : 2 }; // o passo vai DO jogador PARA o devoto
      break;
    }
    if (!from) { console.log(`  of: sem vizinho livre em ${dx},${dy}`); return false; }
    place(from.x, from.y);
    w.pfb_debug_npc_dir(j, dirNum(from.dir)); // ele olha na direção do aço: costas
    w.pfb_step(from.dir); pump(); // vira (o passo nele não anda)
    const k = relG(2);
    if (k >= 0 && npcView()[k * STRIDE + 2] === dx && npcView()[k * STRIDE + 3] === dy) {
      w.pfb_debug_npc_dir(k, dirNum(from.dir));
      w.pfb_step(128); pump(); // o estilete pelas costas
    } else w.pfb_step(0), pump();
    morto = relG(2) < 0;
  }
  if (!morto) { console.log('  of: o devoto nao morreu'); return false; }
  const depois = contaOferenda();
  console.log(depois === antes
    ? 'PASS - o devoto morto pelo ladrão leva a oferenda (a ª sai)'
    : `FAIL - oferenda ficou (antes=${antes}, depois=${depois})`);
  return depois === antes;
});

const attackNoise = (() => {
  w.pfb_new_game(777);
  for (let k = 0; k < 40; k++) { w.pfb_step(0); pump(); }
  const pair = pillarPair();
  if (!pair) return false;
  if (routeDist({ x: pair.player.x, y: pair.player.y }, pair.bas) > 6) return false;
  w.pfb_debug_bas_place(pair.bas.x, pair.bas.y);
  place(pair.player.x, pair.player.y);
  const ev0 = evSeen[10] || 0;
  w.pfb_step(ATK); pump(); // o golpe sem passo: o eco dele é dela
  const ok = stats[7] === 1 && (evSeen[10] || 0) > ev0;
  console.log(ok
    ? 'PASS - golpe faz o ruído certo: estilete r6 acorda ela atrás do pilar (EV_ALERT -> INVEST)'
    : 'FAIL - golpe (ruído)');
  return ok;
})();

// o boneco mora NUM andar: descer não carrega o alvo fantasma (sem tile, o
// estado ligado atravessando andares seria golpe acertando coisa invisível)
const dummyFloor = (() => {
  w.pfb_new_game(777);
  w.pfb_debug_floor(2);
  ensureViews();
  const wall = findTile(35); // '#': sólido — o boneco é alvo, não parede
  if (wall < 0) return false;
  w.pfb_debug_dummy(wall % Wd, (wall / Wd) | 0);
  if (dummyView()[0] !== 0) return false; // tile sólido: o dev tool ignora
  const at = findTile(46);
  if (at < 0) return false;
  w.pfb_debug_dummy(at % Wd, (at / Wd) | 0);
  if (dummyView()[0] !== 1) return false;
  w.pfb_debug_floor(3); // andar novo: o boneco fica no 2
  ensureViews();
  const gone = dummyView()[0] === 0 && stats[27] === 0;
  w.pfb_debug_floor(2); // voltar não o ressuscita (ele caiu com o piso)
  ensureViews();
  return gone && dummyView()[0] === 0;
})();
console.log(dummyFloor
  ? 'PASS - boneco: tile sólido ignora, mora num andar (descer o apaga, voltar não o ressuscita)'
  : 'FAIL - boneco atravessa andar');

// a morte volta ao TÍTULO (não reinicia): a sacola queima, a vida renasce cheia
const deathToTitle = (() => {  w.pfb_new_game(777);
  for (let k = 0; k < 40; k++) { w.pfb_step(0); pump(); }
  const c = findCell((p) => (p & 1) && ((p >> 2) === 1));
  if (!c) return false;
  w.pfb_debug_bag(2); // carregado: morrer é queimar (o extraído é da estante, fase 5)
  place(c.x, c.y);
  w.pfb_step(0); pump();
  if (stats[0] !== 2 || stats[1] !== 2) return false;
  w.pfb_menu(16); pump(); // ENTER na tela de morte: o título
  if (stats[0] !== 0) return false;
  w.pfb_menu(16); // INICIAR (cursor 0): o pedido que o JS semeia
  w.pfb_new_game(888);
  return stats[0] === 1 && stats[22] === 0 && stats[24] === 4;
})();
console.log(deathToTitle
  ? 'PASS - morte volta ao título: a sacola queima, a run renasce com vida cheia'
  : 'FAIL - morte -> título');

// ---------- 5. fase 3: os saqueadores ----------
// tile de SPAWN do dev tool a cheb 3..5 com LOS do jogador (os grupos veem
// quem está na frente deles: a hostilidade é de olho, não de radar)
function spawnSpotNear() {
  for (let y = 2; y < Hd - 2; y++)
    for (let x = 2; x < Wd - 2; x++) {
      const p = w.pfb_debug_probe(x, y);
      const d = Math.max(Math.abs(x - stats[3]), Math.abs(y - stats[4]));
      if ((p & 1) && d >= 3 && d <= 5 && losJS(x, y, stats[3], stats[4])
          && [46, 44].includes(wmap[y * Wd + x])) return { x, y };
    }
  return null;
}

// 5a. a COVA é neutra de mãos vazias e caça o CARREGADO (canon §2: a
// sacola é o crime; o olhar define)
const covaNeutra = scenario('cova: ignora de maos vazias, cacar o carregado (sacola e o crime)', () => {
  w.pfb_new_game(777);
  for (let k = 0; k < 40; k++) { w.pfb_step(0); pump(); }
  const spot = spawnSpotNear();
  if (!spot) return false;
  keepAwayFrom(stats[3] + stats[4] * Wd); // ela longe do teclado do teste
  w.pfb_debug_npc(0, spot.x, spot.y); // o jogador FICA onde está (a vista é dele)
  const i = npcIndexAt(spot.x, spot.y);
  if (i < 0) return false;
  const nv = npcView();
  const st = () => nv[i * STRIDE + 5];
  // de mãos vazias: ela olha e volta ao buraco — 30 ticks sem caça
  for (let k = 0; k < 30; k++) { w.pfb_step(0); pump(); if (st() === 2) return false; }
  // carregado: a sacola é o crime — a cova CAÇA
  w.pfb_debug_bag(3);
  for (let k = 0; k < 40 && st() !== 2; k++) { w.pfb_step(0); pump(); }
  return st() === 2;
});

// 5b. a GUARDA caça à vista em DUPLA (o par entra na caça do líder) e o
// aço dela mata: morte própria de aço humano (motivo 3, tela própria)
const guardaDupla = scenario('guarda: o par entra na caca do lider e o aco humano mata (motivo 3)', () => {
  w.pfb_new_game(777);
  for (let k = 0; k < 40; k++) { w.pfb_step(0); pump(); }
  // trio vertical: jogador e a dupla abaixo (LOS de todos para todos)
  let spot = null;
  outer: for (let y = 2; y < Hd - 4; y++)
    for (let x = 2; x < Wd - 2; x++) {
      if (![46, 44].includes(wmap[y * Wd + x])) continue;
      if (![46, 44].includes(wmap[(y + 1) * Wd + x])) continue;
      if (![46, 44].includes(wmap[(y + 2) * Wd + x])) continue;
      if (!(w.pfb_debug_probe(x, y) & 1) || !(w.pfb_debug_probe(x, y + 1) & 1) || !(w.pfb_debug_probe(x, y + 2) & 1)) continue;
      spot = { x, y };
      break outer;
    }
  if (!spot) return false;
  keepAwayFrom(spot.y * Wd + spot.x);
  place(spot.x, spot.y);
  w.pfb_step(0); pump();
  w.pfb_debug_npc(1, spot.x, spot.y + 1); // A
  w.pfb_debug_npc(1, spot.x, spot.y + 2); // B encostado: nasce DUPLA de A
  const nv = npcView();
  const a = npcIndexAt(spot.x, spot.y + 1), b = npcIndexAt(spot.x, spot.y + 2);
  if (a < 0 || b < 0) return false;
  if (nv[a * STRIDE + 14] === 0 || nv[b * STRIDE + 14] === 0) return false; // o par ligado
  // as duas caçam (a vista delas: cheb 1-2, LOS vertical)
  let cacando = 0;
  for (let k = 0; k < 40 && cacando < 2; k++) {
    w.pfb_step(0); pump();
    cacando = 0;
    for (let j = 0; j < 16; j++) if (nv[j * STRIDE] === 1 && nv[j * STRIDE + 1] === 1 && nv[j * STRIDE + 5] === 2) cacando++;
  }
  if (cacando < 2) return false;
  // a luta: o sabre (dano 2, roupas 0) — o aço humano matando
  for (let k = 0; k < 120 && stats[0] === 1 && stats[24] > 0; k++) { w.pfb_step(0); pump(); }
  return stats[0] === 2 && stats[1] === 3;
});

// FASE 8: o loadout de NASCIMENTO do NPC é o canon (a dívida das fases 3/6
// paga) — a Guarda nasce de sabre (alcance 2) e o Devoto de foice (cooldown
// 1), os mesmos ids que o DROP entrega (drop_wpn). O Cova e o Beira-rio
// continuam pá e clava.
const nascimentoCanon = scenario('fase 8: o NPC nasce com a arma do canon (sabre na Guarda, foice no Devoto)', () => {
  w.pfb_new_game(777);
  for (let k = 0; k < 40; k++) { w.pfb_step(0); pump(); }
  const nasce = (g, floor, esperado) => {
    w.pfb_debug_npc_clear();
    w.pfb_debug_floor(floor);
    ensureViews();
    w.pfb_debug_npc_clear();
    const p = plainPair();
    if (!p) return false;
    place(p.nx, p.ny);
    w.pfb_debug_npc(g, p.x, p.y);
    const i = npcIndexAt(p.x, p.y);
    if (i < 0) return false;
    return npcView()[i * STRIDE + 12] === esperado;
  };
  const ok = nasce(0, 2, 2) && nasce(1, 4, 4) && nasce(2, 6, 3) && nasce(3, 1, 5);
  console.log(ok
    ? 'PASS - o NPC nasce com a arma do canon: Cova pá, Guarda sabre, Devoto foice, Beira-rio clava'
    : 'FAIL - nascimento fora do canon');
  return ok;
});

// 5c. a PROCISSÃO devota existe no acervo (6-8): 3 corpos em fila ligada,
// a oferenda ao lado do vivo, eles CAMINHAM e não saqueiam o drop alheio
const devotoProcissao = scenario('devotos: procissao caminha em fila com a oferenda e nao saqueia', () => {
  w.pfb_new_game(777);
  w.pfb_debug_floor(6);
  ensureViews();
  if (npcGroupCount(2) < 3) return false;
  // a fila ligada: UMA cabeça (pair 0) e a fila atrás (pair != 0)
  const nv = npcView();
  let head = -1, followers = 0;
  for (let i = 0; i < 16; i++) {
    if (nv[i * STRIDE] !== 1 || nv[i * STRIDE + 1] !== 2) continue;
    if (nv[i * STRIDE + 14] === 0) { if (head >= 0) return false; head = i; }
    else followers++;
  }
  if (head < 0 || followers < 2) return false;
  // a oferenda 'ª' no mapa: mora ao lado do devoto vivo
  let offer = -1;
  for (let i2 = 0; i2 < Wd * Hd; i2++) if (wmap[i2] === 0xAA) { offer = i2; break; }
  if (offer < 0) return false;
  // a procissão CAMINHA (a cabeça anda em algum momento de 200 ticks)
  const hx0 = nv[head * STRIDE + 2], hy0 = nv[head * STRIDE + 3];
  let andou = false;
  for (let k = 0; k < 200 && !andou; k++) { w.pfb_step(0); pump(); if (nv[head * STRIDE + 2] !== hx0 || nv[head * STRIDE + 3] !== hy0) andou = true; }
  if (!andou) return false;
  // não saqueia: um drop alheio perto da procissão continua no tile
  let drop = -1;
  for (let i2 = 0; i2 < Wd * Hd && drop < 0; i2++) if (wmap[i2] === 0x21) { drop = i2; break; }
  if (drop >= 0) {
    const t0 = wmap[drop];
    for (let k = 0; k < 60; k++) { w.pfb_step(0); pump(); if (wmap[drop] !== t0) return false; }
  }
  return true;
});

// 5d. a FÉ: a mão na oferenda acorda a procissão INTEIRA como corpo — e
// quebra o disfarce da túnica para sempre NA RUN (stats[29] cai e não volta)
const feTocada = scenario('fe tocada: mao na oferenda e a procissao inteira responde como corpo', () => {
  // a oferenda nasce ao lado do devoto e a geometria (piso vizinho) varia
  // com a planta/seed — o teste é da FÉ, não de um mapa: seeds fixas
  let offer = -1, from = null, ox = 0, oy = 0;
  for (const seed of [777, 1234, 4321, 9876, 24680]) {
    w.pfb_new_game(seed);
    w.pfb_debug_floor(6);
    ensureViews();
    offer = -1;
    for (let i = 0; i < Wd * Hd; i++) {
      if (wmap[i] !== 0xAA) continue;
      const fx = i % Wd, fy = (i / Wd) | 0;
      if (npcIndexAt(fx, fy) >= 0) continue; // devoto em cima: o passo não entra
      offer = i; break;
    }
    if (offer < 0) continue;
    ox = offer % Wd; oy = (offer / Wd) | 0;
    // jogador num vizinho andável; o passo nela toca a fé
    from = null;
    for (const [dx, dy] of [[0, -1], [0, 1], [-1, 0], [1, 0]]) {
      const nx = ox + dx, ny = oy + dy;
      if (nx < 0 || ny < 0 || nx >= Wd || ny >= Hd) continue;
      const p = w.pfb_debug_probe(nx, ny);
      if ((p & 1) && [46, 44, 0x3D].includes(wmap[ny * Wd + nx])) { from = { x: nx, y: ny }; break; } // água também é piso pisável
    }
    if (from) break;
  }
  if (offer < 0 || !from) return false;
  keepAwayFrom(offer);
  place(from.x, from.y);
  w.pfb_step(0); pump();
  if (stats[29] !== 1) return false; // disfarce intacto até a fé
  const dir = ox > from.x ? 8 : ox < from.x ? 4 : oy > from.y ? 2 : 1;
  w.pfb_step(dir); pump();
  if (stats[3] + stats[4] * Wd !== offer) return false; // o passo nela
  if (stats[29] !== 0) return false; // o disfarce quebrou PARA SEMPRE
  // a procissão inteira caça (st 2), disfarce ou não
  const nv = npcView();
  let cacando = 0, total = 0;
  for (let i = 0; i < 16; i++) {
    if (nv[i * STRIDE] !== 1 || nv[i * STRIDE + 1] !== 2) continue;
    total++;
    if (nv[i * STRIDE + 5] === 2) cacando++;
  }
  if (!(total >= 3 && cacando === total)) return false;
  // a fé quebrada VIAJA com a run: o piso novo NÃO re-veste o disfarce
  // (run-scoped: a procissão de outro andar é a mesma ordem)
  w.pfb_debug_floor(7);
  ensureViews();
  return stats[29] === 0;
});

// 5e. o BEIRA-RIO: colega de mãos vazias, caçador da sacola cheia, fugido
// ferido GRITA (o r15 do pânico) — e ELA ouve o grito
const beiraRio = scenario('beira-rio: colega vazio, cacador carregado, fuga ferida grita r15', () => {
  w.pfb_new_game(777);
  for (let k = 0; k < 40; k++) { w.pfb_step(0); pump(); }
  place(findCell((p) => (p & 1) && ((p >> 2) >= 14)).x, findCell((p) => (p & 1) && ((p >> 2) >= 14)).y);
  const spot = spawnSpotNear();
  if (!spot) { console.log('  br: sem spot'); return false; }
  keepAwayFrom(stats[3] + stats[4] * Wd);
  w.pfb_debug_npc(3, spot.x, spot.y);
  const i = npcIndexAt(spot.x, spot.y);
  if (i < 0) { console.log('  br: spawn falhou'); return false; }
  const nv = npcView();
  const st = () => npcView()[i * STRIDE + 5];
  // colega: sacola vazia, nem o olhar dele caça
  for (let k = 0; k < 30; k++) { w.pfb_step(0); pump(); if (st() === 2) { console.log(`  br: colega caca no passo ${k}`); return false; } }
  // caçador: 3+ slots em cima do ladrão
  w.pfb_debug_bag(3);
  for (let k = 0; k < 40 && st() !== 2; k++) { w.pfb_step(0); pump(); }
  if (st() !== 2) { console.log(`  br: carregado nao caca st=${st()}`); return false; }
  // ferido: foge GRITANDO (evento 37) — e o grito NÃO acorda ELA: na fase
  // 3 o dono da casa só é convocado pelo LADRÃO (o 'ela caça NPC por ruído'
  // é o gate da fase 4; o grito aqui é o ecossistema deles + o áudio)
  const s0 = evSeen[37] || 0, a0 = evSeen[10] || 0;
  w.pfb_debug_npc_hp(i, 1);
  let gritou = false, acordou = false;
  for (let k = 0; k < 12 && !gritou; k++) {
    w.pfb_step(0); pump();
    if ((evSeen[37] || 0) > s0) gritou = true;
    if ((evSeen[10] || 0) > a0) acordou = true;
  }
  if (!gritou) console.log('  br: ferido nao gritou');
  if (acordou) console.log('  br: o grito acordou ELA (fora de escopo na fase 3)');
  if (st() !== 3) console.log(`  br: ferido nao foge st=${st()}`);
  return gritou && !acordou && st() === 3;
});

// 5f. o DROP: o cova morto vira '¶' com a arma ao lado; pisar na '!' troca
// a arma (a anterior cai no tile) — e o frontal NÃO mata de uma vez
const dropPickup = scenario('drop: arma cai ao lado do morto e pisar troca (a anterior cai no tile)', () => {
  w.pfb_new_game(777);
  for (let k = 0; k < 40; k++) { w.pfb_step(0); pump(); }
  // o campo LIMPO: o teste é do mecanismo do drop — o ambiente vivo (a
  // casa habitada caça o ruído dos golpes do teste) entra no meio e o
  // aço dele não é do quadro; limpa e monta o próprio encontro
  for (let j = 0; j < 16; j++) w.pfb_debug_npc_hp(j, 0);
  // par encostado (o golpe frontal no cova de manto: dmg 1 — nada morre de uma vez)
  let spot = null;
  outer: for (let y = 2; y < Hd - 2; y++)
    for (let x = 2; x < Wd - 2; x++) {
      if (wmap[y * Wd + x] !== 46 || !(w.pfb_debug_probe(x, y) & 1)) continue;
      for (const [dx, dy, dir] of [[1, 0, 8], [0, 1, 2]]) {
        const nx2 = x + dx, ny2 = y + dy;
        if (wmap[ny2 * Wd + nx2] === 46 && (w.pfb_debug_probe(nx2, ny2) & 1)) {
          spot = { x, y, nx: nx2, ny: ny2, dir };
          break outer;
        }
      }
    }
  if (!spot) return false;
  keepAwayFrom(spot.y * Wd + spot.x);
  place(spot.x, spot.y);
  // o ambiente wandera para dentro do palco entre a escolha e o spawn:
  // o spawn falhando, procura palco FRESCO (a casa é viva)
  let i0 = -1;
  for (let tent = 0; tent < 4 && i0 < 0; tent++) {
    w.pfb_debug_npc(0, spot.nx, spot.ny);
    i0 = npcIndexAt(spot.nx, spot.ny);
    if (i0 >= 0) break;
    spot = null;
    outer2: for (let y = 2; y < Hd - 2; y++)
      for (let x = 2; x < Wd - 2; x++) {
        if (wmap[y * Wd + x] !== 46 || !(w.pfb_debug_probe(x, y) & 1)) continue;
        const ar2 = (cx2, cy2, r2) => {
          for (let dy2 = -r2; dy2 <= r2; dy2++) for (let dx2 = -r2; dx2 <= r2; dx2++) {
            const qx = cx2 + dx2, qy = cy2 + dy2;
            if (qx < 0 || qy < 0 || qx >= Wd || qy >= Hd) continue;
            if (npcIndexAt(qx, qy) >= 0) return false;
          }
          return true;
        };
        if (!ar2(x, y, 3)) continue;
        for (const [dx, dy, dir] of [[1, 0, 8], [0, 1, 2]]) {
          const nx2 = x + dx, ny2 = y + dy;
          if (wmap[ny2 * Wd + nx2] === 46 && (w.pfb_debug_probe(nx2, ny2) & 1)) { spot = { x, y, nx: nx2, ny: ny2, dir }; break outer2; }
        }
      }
    if (!spot) return false;
    keepAwayFrom(spot.y * Wd + spot.x);
    place(spot.x, spot.y);
  }
  if (i0 < 0) { console.log('  dr: spawn do cova falhou'); return false; }
  w.pfb_step(spot.dir); pump(); // vira para o cova (o passo nele não anda)
  // o cova vivo AGIU na virada (o alarme dele caça): re-pin no posto
  if (npcIndexAt(spot.nx, spot.ny) < 0) {
    for (let k = 0; k < 16; k++) { const nvk = npcView(); if (nvk[k * STRIDE] === 1 && nvk[k * STRIDE + 1] === 0) { w.pfb_debug_npc_hp(k, 0); break; } }
    w.pfb_debug_npc(0, spot.nx, spot.ny);
    i0 = npcIndexAt(spot.nx, spot.ny);
    if (i0 < 0) { console.log('  dr: repin do cova falhou'); return false; }
  }
  // O GOLPE NAS COSTAS mata de uma vez e barulha COMO UM PASSO (ITENS §2):
  // o teste inteiro fica silencioso — o frontal r6 chamava ELA ao meio
  w.pfb_debug_npc_dir(i0, spot.dir === 8 ? 3 : 1); // olhando NA DIREÇÃO do golpe
  w.pfb_step(ATK); pump();
  // o golpe fechou quando NENHUM cova vive (hp > 0) — o corpo e o drop
  // têm checagem própria abaixo
  {
    const v = npcView();
    for (let j = 0; j < 16; j++) {
      if (v[j * STRIDE] === 1 && v[j * STRIDE + 1] === 0 && v[j * STRIDE + 4] > 0) {
        console.log(`  dr: cova vive hp=${v[j * STRIDE + 4]} @${v[j * STRIDE + 2]},${v[j * STRIDE + 3]}`);
        return false;
      }
    }
  }
    if (!corpseAtJS(spot.nx, spot.ny)) { console.log('  dr: sem corpo'); return false; }
  // a arma '!' ao lado do corpo
  let wpn = -1;
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    const nx = spot.nx + dx, ny = spot.ny + dy;
    if (nx >= 0 && ny >= 0 && nx < Wd && ny < Hd && wmap[ny * Wd + nx] === 0x21) { wpn = ny * Wd + nx; break; }
  }
  if (wpn < 0) {
    let dg = '';
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = spot.nx + dx, ny = spot.ny + dy;
      if (nx >= 0 && ny >= 0 && nx < Wd && ny < Hd) dg += ` ${nx},${ny}=${wmap[ny * Wd + nx].toString(16)}`;
    }
    console.log(`  dr: sem '!' ao lado do corpo (${dg} )`);
    return false;
  }
  // PISAR na pá: troca — a pá entra na mão (o estilete cai no tile)
  const wx = wpn % Wd, wy = (wpn / Wd) | 0;
  let from = null;
  for (const [dx, dy] of [[0, -1], [0, 1], [-1, 0], [1, 0]]) {
    const nx = wx + dx, ny = wy + dy;
    if (nx < 0 || ny < 0 || nx >= Wd || ny >= Hd) continue;
    if ([46, 44].includes(wmap[ny * Wd + nx]) && (w.pfb_debug_probe(nx, ny) & 1)) { from = { x: nx, y: ny }; break; }
  }
  if (!from) return false;
  place(from.x, from.y);
  const dir = wx > from.x ? 8 : wx < from.x ? 4 : wy > from.y ? 2 : 1;
  const hpAntes = stats[24];
  w.pfb_step(dir); pump();
  if (stats[3] + stats[4] * Wd !== wpn) { console.log(`  dr: nao pisou no drop pl${stats[3]},${stats[4]} wpn${wx},${wy}`); return false; }
  const ok = stats[25] === 2 && stats[24] === hpAntes;
  if (!ok) console.log(`  dr: troca errada w=${stats[25]} hp=${stats[24]} antes=${hpAntes}`);
  return ok; // a pá na mão, a troca não custa
});

// 5g. o GOLPE NAS COSTAS do estilete: o aço entra na direção que o alvo
// OLHA e mata de UMA vez, com o ruído de um passo (a régua do plano)
const backstab = scenario('estilete de costas: mata de uma vez (o frontal fere e o golpe de frente nao mata)', () => {
  w.pfb_debug_codex_clear(); // a lore 15 do saque abaixo nasce limpa
  w.pfb_new_game(777);
  for (let k = 0; k < 40; k++) { w.pfb_step(0); pump(); }
  // par encostado com o beira-rio (arm 0: o frontal fere 1, sem armadura)
  let spot = null;
  outer: for (let y = 2; y < Hd - 2; y++)
    for (let x = 2; x < Wd - 2; x++) {
      if (wmap[y * Wd + x] !== 46 || !(w.pfb_debug_probe(x, y) & 1)) continue;
      for (const [dx, dy, dir] of [[1, 0, 8], [0, 1, 2]]) {
        const nx2 = x + dx, ny2 = y + dy;
        if (wmap[ny2 * Wd + nx2] === 46 && (w.pfb_debug_probe(nx2, ny2) & 1)) {
          spot = { x, y, nx: nx2, ny: ny2, dir };
          break outer;
        }
      }
    }
  if (!spot) { console.log('  bs: sem par'); return false; }
  keepAwayFrom(spot.y * Wd + spot.x);
  place(spot.x, spot.y);
  w.pfb_debug_npc(3, spot.nx, spot.ny);
  let i = npcIndexAt(spot.nx, spot.ny);
  if (i < 0) { console.log('  bs: spawn falhou'); return false; }
  // o FRONTAL: ele olhando PARA o jogador — o golpe fere, não mata
  w.pfb_debug_npc_dir(i, spot.dir === 8 ? 2 : 8);
  w.pfb_step(spot.dir); pump(); // vira (o passo nele não anda)
  i = npcIndexAt(spot.nx, spot.ny);
  if (i < 0) {
    // o NPC vivo AGIU na virada (o escape honesto dele andou pro lado):
    // repina — mata o slot e nasce outro no posto
    for (let k = 0; k < 16; k++) { const nvk = npcView(); if (nvk[k * STRIDE] === 1 && nvk[k * STRIDE + 1] === 3) { w.pfb_debug_npc_hp(k, 0); break; } }
    w.pfb_debug_npc(3, spot.nx, spot.ny);
    i = npcIndexAt(spot.nx, spot.ny);
    if (i < 0) { console.log('  bs: repin frontal falhou'); return false; }
  }
  const hp0 = npcView()[i * STRIDE + 4];
  const idx0 = i;
  w.pfb_step(ATK); pump();
  // o frontal FERE (hp0-1) e não mata — o ferido pode ter FUGIDO (o
  // beira-rio ferido foge; o personagem anda, o cenário lê o mundo)
  const v0 = npcView();
  const feridoVivo = v0[idx0 * STRIDE] === 1 && v0[idx0 * STRIDE + 4] === hp0 - 1;
  if (npcIndexAt(spot.nx, spot.ny) < 0 && !feridoVivo) {
    const v0b = npcView();
    let dump = '';
    for (let i = 0; i < 16; i++) if (v0b[i*STRIDE] === 1) dump += ` ${v0b[i*STRIDE+1]}@${v0b[i*STRIDE+2]},${v0b[i*STRIDE+3]}hp${v0b[i*STRIDE+4]}`;
    console.log(`  bs: frontal matou? hp0=${hp0} spot=${spot.nx},${spot.ny} npcs[${dump} ]`);
    return false;
  }
  if (v0[idx0 * STRIDE] === 1 && v0[idx0 * STRIDE + 4] !== hp0 - 1) { console.log('  bs: frontal nao feriu hp0=' + hp0 + ' hp=' + v0[idx0 * STRIDE + 4]); return false; }
  // o COSTAS: corpo novo, olhando NA DIREÇÃO do golpe — o primeiro mata.
  // O NPC vivo AGIU nos pumps (viu o ladrão a cheb 1, caçou e saiu): o
  // cenário repina o corpo no posto DEPOIS da virada, no passo do golpe
  w.pfb_debug_npc_hp(i, 0); // mata o slot (o ferido deixa o posto)
  w.pfb_debug_npc(3, spot.nx, spot.ny);
  i = npcIndexAt(spot.nx, spot.ny);
  if (i < 0) { console.log('  bs: respawn falhou'); return false; }
  w.pfb_step(spot.dir); pump(); // o jogador vira (o passo nele não anda)
  i = npcIndexAt(spot.nx, spot.ny);
  if (i < 0) {
    // fugiu na virada: repina (mata o slot e nasce outro, já de costas)
    for (let k = 0; k < 16; k++) {
      const nvk = npcView();
      if (nvk[k * STRIDE] === 1 && nvk[k * STRIDE + 1] === 3) { w.pfb_debug_npc_hp(k, 0); break; }
    }
    w.pfb_debug_npc(3, spot.nx, spot.ny);
    i = npcIndexAt(spot.nx, spot.ny);
    if (i < 0) { console.log('  bs: repin falhou'); return false; }
  }
  for (let k = 0; k < 2; k++) { w.pfb_step(0); pump(); } // o cooldown do frontal corre
  i = npcIndexAt(spot.nx, spot.ny);
  if (i < 0) {
    // o corpo wandera nos pumps: repina (mata o slot e nasce outro)
    for (let k = 0; k < 16; k++) {
      const nvk = npcView();
      if (nvk[k * STRIDE] === 1 && nvk[k * STRIDE + 1] === 3) { w.pfb_debug_npc_hp(k, 0); break; }
    }
    w.pfb_debug_npc(3, spot.nx, spot.ny);
    i = npcIndexAt(spot.nx, spot.ny);
    if (i < 0) { console.log('  bs: repin 2 falhou'); return false; }
  }
  w.pfb_debug_npc_dir(i, spot.dir === 8 ? 3 : spot.dir === 2 ? 1 : spot.dir === 4 ? 2 : 0); // NA DIREÇÃO do golpe: costas (convenção 0↑1↓2←3→)
  const d0 = evSeen[30] || 0;
  w.pfb_step(ATK); pump();
  const vivo = npcIndexAt(spot.nx, spot.ny) >= 0;
  if (vivo) {
    const v = npcView();
    console.log('  bs: costas nao matou hp=' + v[i * STRIDE + 4] + ' npcdir=' + v[i * STRIDE + 6] + ' spotdir=' + spot.dir);
    return false;
  }
  if (!corpseAtJS(spot.nx, spot.ny)) {
    const cv2 = new Uint8Array(w.memory.buffer, w.pfb_debug_corpse_ptr(), NC_MAX * NC_STRIDE);
    let dump = '';
    for (let i = 0; i < NC_MAX; i++) dump += ` [${cv2[i*NC_STRIDE]},${cv2[i*NC_STRIDE+1]},${cv2[i*NC_STRIDE+2]},${cv2[i*NC_STRIDE+3]},${cv2[i*NC_STRIDE+4]}]`;
    console.log(`  bs: sem corpo no chao spot=${spot.nx},${spot.ny} corpses${dump}`);
    return false;
  }
  if (!((evSeen[30] || 0) > d0)) { console.log('  bs: sem evento 30 d0=' + d0); return false; }
  // FASE 8: o corpo é registro+overlay — pisar o ¶ UMA vez larga a
  // armadura ao lado (o Beira-rio entrega os trapos, AR_THIEF) e a segunda
  // pisada não rende mais nada; a peça no chão abre a lore 15
  const lootavel = (x, y) => {
    const cv = new Uint8Array(w.memory.buffer, w.pfb_debug_corpse_ptr(), NC_MAX * NC_STRIDE);
    for (let k = 0; k < NC_MAX; k++)
      if (cv[k * NC_STRIDE] === 1 && cv[k * NC_STRIDE + 1] === x && cv[k * NC_STRIDE + 2] === y) return cv[k * NC_STRIDE + 4] === 1;
    return false;
  };
  w.pfb_step(spot.dir); pump(); // pisa o corpo
  if (lootavel(spot.nx, spot.ny)) { console.log('  bs: o corpo continua saqueavel'); return false; }
  let armTile = -1;
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    const nx = spot.nx + dx, ny = spot.ny + dy;
    if (nx < 0 || ny < 0 || nx >= Wd || ny >= Hd) continue;
    if (wmap[ny * Wd + nx] === 0x5D) { armTile = ny * Wd + nx; break; }
  }
  if (armTile < 0) { console.log('  bs: corpo sem armadura ao lado'); return false; }
  w.pfb_step(dirTo(spot.nx + spot.ny * Wd, armTile)); pump();
  if (stats[46] !== 15 || stats[26] !== 0) {
    console.log(`  bs: lore/trapos errados lore=${stats[46]} arm=${stats[26]}`);
    return false;
  }
  // a SEGUNDA pisada no corpo (agora voltando da peça) não rende nada
  w.pfb_step(dirTo(armTile, spot.nx + spot.ny * Wd)); pump();
  let armAfter = 0;
  for (let i = 0; i < Wd * Hd; i++) if (wmap[i] === 0x5D) armAfter++;
  if (armAfter !== 0 || lootavel(spot.nx, spot.ny)) {
    console.log(`  bs: segunda pisada rendeu (arm=${armAfter}, saqueavel=${lootavel(spot.nx, spot.ny)})`);
    return false;
  }
  return true;
});

// 5h. a ARMADURA CEDE (evento 29): a couraça amortece a clava — o golpe
// chega e a armadura engole a metade (o dano mínimo é a pele)
const armaduraCede = scenario('couraça cede: a clava amortece (evento 29, dano mínimo da pele)', () => {
  w.pfb_new_game(777);
  for (let k = 0; k < 40; k++) { w.pfb_step(0); pump(); }
  place(findCell((p) => (p & 1) && ((p >> 2) >= 14)).x, findCell((p) => (p & 1) && ((p >> 2) >= 14)).y);
  const spot = spawnSpotNear();
  if (!spot) return false;
  keepAwayFrom(stats[3] + stats[4] * Wd);
  w.pfb_debug_wear(3); // couraça afogada (abs 2)
  w.pfb_debug_npc(3, spot.x, spot.y); // a clava dos beira-rio (dano 2)
  const i = npcIndexAt(spot.x, spot.y);
  if (i < 0) return false;
  const a0 = evSeen[29] || 0;
  w.pfb_debug_bag(3); // carregado: o beira-rio CAÇA e chega no golpe
  let cedeu = false;
  for (let k = 0; k < 120 && !cedeu; k++) {
    w.pfb_step(0); pump();
    if ((evSeen[29] || 0) > a0) cedeu = true;
  }
  // o golpe chegou (a clava) e a couraça engoliu: 3 - 2 = a pele (1)
  return cedeu && stats[24] === 3;
});

// 5h-bis. o DUELO pesa o EQUIPAMENTO: a cova (pá, dano 2) devolve o golpe no
// mesmo tick — de mãos/estilete (dano 1) a troca é perdida (o ladrão
// morre de aço humano, motivo 3, com a cova de pé); de pá (dano 2) a
// troca fecha em 2 golpes com o ladrão de pé. A fuga segue sendo o
// caminho de mãos vazias (o estilete de costas mata de uma vez, cenário
// acima) — o que muda é a briga de frente.
const duelGear = scenario('o duelo pesa o equipamento: a pa fecha com o cova de pe, as maos morrem na troca', () => {
  const duelo = (seed, wpn) => {
    w.pfb_new_game(seed);
    for (let k = 0; k < 40; k++) { w.pfb_step(0); pump(); }
    // par encostado em terra CLARA (46): a cova em sombra acorda escondida
    let spot = null;
    outer: for (let y = 2; y < Hd - 2; y++)
      for (let x = 2; x < Wd - 2; x++) {
        if ((w.pfb_debug_probe(x, y) & 1) && (w.pfb_debug_probe(x + 1, y) & 1)
          && wmap[y * Wd + x] === 46 && wmap[y * Wd + x + 1] === 46) { spot = { x, y }; break outer; }
      }
    if (!spot) { console.log('  dg: sem par de terra clara'); return null; }
    place(spot.x, spot.y);
    keepAwayFrom(spot.y * Wd + spot.x); // ela longe: no raio de reação a cova esconde
    w.pfb_debug_hold(wpn);
    w.pfb_debug_wear(0); // roupas: o aço chega inteiro
    w.pfb_debug_npc(0, spot.x + 1, spot.y); // a cova (pá dano 2, HP 4)
    let i = npcIndexAt(spot.x + 1, spot.y);
    if (i < 0) { console.log('  dg: spawn falhou'); return null; }
    w.pfb_debug_npc_dir(i, 2); // encara OESTE: para o ladrão
    w.pfb_debug_bag(3); // carregado: a cova CAÇA (a sacola é o crime)
    for (let k = 0; k < 24; k++) {
      const vivo = npcIndexAt(spot.x + 1, spot.y) >= 0;
      w.pfb_step(vivo ? (128 | 8) : 0); pump(); // o golpe vai para LESTE (a cova)
      if (stats[0] !== 1 || !vivo) break;
    }
    return { state: stats[0], motivo: stats[1], hp: stats[24], npcVivo: npcIndexAt(spot.x + 1, spot.y) >= 0 };
  };
  const maos = duelo(777, 0);   // mãos: dano 1 — 4 golpes contra 2 aços dela
  const pa = duelo(888, 2);     // pá: dano 2 — 2 golpes fecham
  if (!maos || !pa) return false;
  const ok = maos.state === 2 && maos.motivo === 3 && maos.npcVivo
    && pa.state === 1 && !pa.npcVivo && pa.hp >= 1;
  if (!ok) console.log(`  dg: maos=${JSON.stringify(maos)} pa=${JSON.stringify(pa)}`);
  return ok;
});

// 5i. a CHEGADA na voz da cabeça: a primeira vista de cada grupo na run —
// a observação, nunca o nome (o nome vive no códice, fase 6)
const primeiraVista = scenario('primeira vista: a voz da cabeça observa o grupo (glifo, som e frase)', () => {
  w.pfb_new_game(777);
  for (let k = 0; k < 40; k++) { w.pfb_step(0); pump(); }
  const spot = spawnSpotNear();
  if (!spot) return false;
  keepAwayFrom(stats[3] + stats[4] * Wd);
  const ui = new Uint8Array(w.memory.buffer, w.pfb_ui_ptr(), 56 * 2);
  const bar = () => { let s = ''; for (let k = 0; k < 56; k++) { if (ui[k * 2] === 0) continue; s += String.fromCharCode(ui[k * 2]); } return s; };
  w.pfb_debug_npc(0, spot.x, spot.y); // a cova NA VISTA (LOS 3..5)
  console.log('pv spot', spot.x, spot.y, 'pl', stats[3], stats[4], 'bar', JSON.stringify(bar()));
  let viu = false;
  for (let k = 0; k < 10 && !viu; k++) { w.pfb_step(0); pump(); if (bar().includes('COVEIROS')) viu = true; }
  console.log('pv viu', viu);
  return viu;
});

// ---------- 6. fase 4: o ecossistema dela (prd-extracao-saqueadores-vida.md; canon SAQUEADORES §3) ----------

// espelho da mente dela (12 u32): [9]=HB o dono da caça, [10]=HI, [11]=NH_T
const aiv = () => new DataView(w.memory.buffer, w.pfb_debug_ai(), 48);

// 6a. ELA CAÇA O DONO DO RUÍDO: a briga da casa (o sabre da guarda no
// forasteiro) aponta a caça da besta para o BRIGÃO (AI_DBG[9]==1, o índice
// dele em [10]) — ela fecha, mata num toque, o corpo e o drop ficam ao lado
// e ela volta ao ofício. O ladrão longe: a caça não é dele
const cacadaNpc = scenario('fase 4: ela caca o npc pelo ruido, mata, dropa e volta a patrulha', () => {
  w.pfb_new_game(777);
  for (let k = 0; k < 40; k++) { w.pfb_step(0); pump(); }
  // a BRIGA no salão mais aberto (a guarda caça o forasteiro na vista e o
  // sabre barulha r10 — o dono do som), o LADRÃO na rota máxima (quem caça
  // não é ele) e ELA a 5-6 do brigão no mesmo salão (ouve; fora da reação 4)
  const ch = (x, y) => [46, 44].includes(wmap[y * Wd + x]);
  const chebT = (a, b) => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));
  let briga = null, melhor = -1;
  for (let y = 3; y < Hd - 3; y++)
    for (let x = 3; x < Wd - 3; x++) {
      if (!ch(x, y) || !ch(x, y + 1)) continue;
      let n = 0;
      for (let dy = -5; dy <= 5; dy++)
        for (let dx = -5; dx <= 5; dx++) {
          const tx = x + dx, ty = y + dy;
          if (tx < 0 || ty < 0 || tx >= Wd || ty >= Hd) continue;
          if (ch(tx, ty) && Math.max(Math.abs(dx), Math.abs(dy)) <= 5) n++;
        }
      if (n > melhor) { melhor = n; briga = { x, y }; }
    }
  if (!briga) return false;
  let lar = null, bd = -1;
  for (let y = 2; y < Hd - 2; y++)
    for (let x = 2; x < Wd - 2; x++) {
      if (!ch(x, y)) continue;
      const rd = routeDist(briga, { x, y });
      if (rd < 1 / 0 && rd > bd) { bd = rd; lar = { x, y }; }
    }
  if (!lar) return false;
  let dela = null;
  for (let y = 2; y < Hd - 2 && !dela; y++)
    for (let x = 2; x < Wd - 2 && !dela; x++) {
      if (!ch(x, y)) continue;
      const c = chebT({ x, y }, briga);
      if (c < 5 || c > 6) continue;
      const rd = routeDist(briga, { x, y });
      if (rd < 5 || rd > 9) continue;
      if (chebT({ x, y }, lar) <= 9) continue;
      dela = { x, y };
    }
  if (!dela) return false;
  place(lar.x, lar.y);
  w.pfb_debug_bas_place(dela.x, dela.y);
  w.pfb_debug_npc(1, briga.x, briga.y);     // a guarda
  w.pfb_debug_npc(0, briga.x, briga.y + 1); // o forasteiro ao lado
  const gi = npcIndexAt(briga.x, briga.y);
  if (gi < 0) return false;
  const nv = npcView();
  // a caça aponta para o BRIGÃO (HB=1, HI=guarda, BST=2) e a guarda FORMA
  let cacou = false, formou = false;
  for (let k = 0; k < 120 && !(cacou && formou); k++) {
    w.pfb_step(0); pump();
    const a = aiv();
    if (a.getUint32(36, true) === 1 && a.getUint32(40, true) === gi && a.getUint32(12, true) === 2) cacou = true;
    if (nv[gi * STRIDE + 5] === 5) formou = true;
  }
  if (!cacou || !formou) return false;
  // o toque: morta num toque; corpo e drop ficam ao lado
  let morta = false;
  for (let k = 0; k < 200 && !morta; k++) { w.pfb_step(0); pump(); if (nv[gi * STRIDE] === 0) morta = true; }
  if (!morta) return false;
  const cv = new Uint8Array(w.memory.buffer, w.pfb_debug_corpse_ptr(), 8 * 8);
  let corpo = false, drop = false;
  for (let i = 0; i < 8; i++) if (cv[i * 8] === 1) corpo = true;
  for (let i2 = 0; i2 < Wd * Hd; i2++) if (wmap[i2] === 0x21) drop = true;
  if (!corpo || !drop) return false;
  // volta ao ofício: a caça largou (HB=0) e a patrulha recomeça
  let patrulhou = false;
  for (let k = 0; k < 260 && !patrulhou; k++) {
    w.pfb_step(0); pump();
    const a = aiv();
    if (a.getUint32(36, true) === 0 && a.getUint32(12, true) === 0) patrulhou = true;
  }
  return patrulhou && stats[0] === 1;
});

// 6b. O ASSENTAMENTO: a procissão AJOELHA quando ela chega (o sino cala) e
// morre SEM um grito — um ¶ por devoto e a oferenda fica ao lado. Cada
// morte de devoto pelas mãos dela é um evento 31, nunca um baque
const assentamento = scenario('fase 4: a procissao ajoelha e morre em silencio (assentamento, sem grito)', () => {
  w.pfb_new_game(777);
  w.pfb_debug_floor(6);
  ensureViews();
  // o DEVOTO com vizinho livre de terra clara (a cabeça pode estar acercada
  // pela própria fila e pelo acervo): a reação é por raio, qualquer corpo
  // da procissão ajoelha quando ela chega
  const ch = (x, y) => x >= 0 && y >= 0 && x < Wd && y < Hd && [46, 44].includes(wmap[y * Wd + x]);
  const chebT = (a, b) => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));
  const nv0 = npcView();
  let vg = null, vc = null;
  for (let i = 0; i < 16 && !vg; i++) {
    if (nv0[i * STRIDE] !== 1 || nv0[i * STRIDE + 1] !== 2) continue;
    const dx0 = nv0[i * STRIDE + 2], dy0 = nv0[i * STRIDE + 3];
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = dx0 + dx, ny = dy0 + dy;
      if (!ch(nx, ny) || npcIndexAt(nx, ny) >= 0 || (stats[3] === nx && stats[4] === ny)) continue;
      if (!vg) { vg = { x: nx, y: ny }; break; }
    }
  }
  if (!vg) return false;
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    const nx = vg.x + dx, ny = vg.y + dy;
    if (ch(nx, ny) && npcIndexAt(nx, ny) < 0 && !(stats[3] === nx && stats[4] === ny)) { vc = { x: nx, y: ny }; break; }
  }
  if (!vc) return false;
  // o ladrão na rota máxima da cena (a procissão não morre por ele) e ELA
  // a 5-6 do brigão (ouve o sabre; fora da reação 4)
  let lar = null, bd = -1;
  for (let y = 2; y < Hd - 2; y++)
    for (let x = 2; x < Wd - 2; x++) {
      if (!ch(x, y)) continue;
      const rd = routeDist(vg, { x, y });
      if (rd < 1 / 0 && rd > bd) { bd = rd; lar = { x, y }; }
    }
  if (!lar) return false;
  let dela = null;
  for (let y = 2; y < Hd - 2 && !dela; y++)
    for (let x = 2; x < Wd - 2 && !dela; x++) {
      if (!ch(x, y)) continue;
      const c = chebT({ x, y }, vg);
      if (c < 5 || c > 6) continue;
      const rd = routeDist(vg, { x, y });
      if (rd < 5 || rd > 9) continue;
      if (chebT({ x, y }, lar) <= 9) continue;
      dela = { x, y };
    }
  if (!dela) return false;
  place(lar.x, lar.y);
  w.pfb_debug_bas_place(dela.x, dela.y);
  w.pfb_debug_npc(1, vg.x, vg.y);
  w.pfb_debug_npc(0, vc.x, vc.y);
  const nv = npcView();
  const nCorpoDevoto = () => {
    const c = new Uint8Array(w.memory.buffer, w.pfb_debug_corpse_ptr(), 8 * 8);
    let n = 0;
    for (let i = 0; i < 8; i++) if (c[i * 8] === 1 && c[i * 8 + 3] === 2) n++;
    return n;
  };
  const antes = { c: nCorpoDevoto(), e31: evSeen[31] || 0, e37: evSeen[37] || 0 };
  // a cena: a procissão ajoelha (estado 6 visto), morre em silêncio (¶ novo,
  // um evento 31 por morte, grito nenhum)
  let ajoelhou = false;
  for (let k = 0; k < 300; k++) {
    w.pfb_step(0); pump();
    for (let i = 0; i < 16; i++) {
      if (nv[i * STRIDE] === 1 && nv[i * STRIDE + 1] === 2 && nv[i * STRIDE + 5] === 6) ajoelhou = true;
    }
    if (nCorpoDevoto() > antes.c && ajoelhou) break;
  }
  if (!ajoelhou) return false;
  const mortos = nCorpoDevoto() - antes.c;
  const e31 = (evSeen[31] || 0) - antes.e31;
  const e37 = (evSeen[37] || 0) - antes.e37;
  console.log(`  assentamento: mortos=${mortos} ev31=${e31} grito=${e37}`);
  if (mortos < 1 || e31 !== mortos || e37 !== 0 || stats[0] !== 1) return false;
  // a oferenda FICA ao lado do ¶ (canon §3: ela não morre com o assentado)
  let oferenda = 0;
  for (let i = 0; i < Wd * Hd; i++) if (wmap[i] === 0xAA) oferenda++;
  return oferenda >= 1;
});

// 6c. A HISTERESE DO DONO DO RUÍDO (a régua do prd-extracao-saqueadores-vida.md: só troca se o novo
// ruído for claramente maior — +3): a caça funda no sabre da guarda (r10) e
// o GRITO do beira-rio ferido (r15, o som mais alto do castelo) ROUBA — e o
// sabre que segue NÃO rouba de volta
const histerese = scenario('fase 4: o grito maior rouba a caca (15 > 10+3) e o sabre nao rouba de volta', () => {
  w.pfb_new_game(778); // seed sem NPC natural no andar 1 (o teste é limpo)
  for (let k = 0; k < 40; k++) { w.pfb_step(0); pump(); }
  const ch = (x, y) => x >= 0 && y >= 0 && x < Wd && y < Hd && [46, 44].includes(wmap[y * Wd + x]);
  const chebT = (a, b) => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));
  // o salão mais aberto
  let c = null, melhor = -1;
  for (let y = 3; y < Hd - 3; y++)
    for (let x = 3; x < Wd - 3; x++) {
      if (!ch(x, y)) continue;
      let n = 0;
      for (let dy = -5; dy <= 5; dy++)
        for (let dx = -5; dx <= 5; dx++) {
          const tx = x + dx, ty = y + dy;
          if (tx < 0 || ty < 0 || tx >= Wd || ty >= Hd) continue;
          if (ch(tx, ty)) n++;
        }
      if (n > melhor) { melhor = n; c = { x, y }; }
    }
  if (!c) return false;
  // a guarda A a ROTA 5..7 com o forasteiro ao lado (o sabre r10 funda a
  // caça — a audição é por ROTA: a folga cobre o passo da patrulha dela) e
  // o beira-rio D a rota 5..8 e FORA do raio de reação (cheb >= 5 de c): o
  // grito dele vem da fuga FERIDA (hp 1), não da reação — sem corrida
  let a = null, d = null;
  for (let dy = -8; dy <= 8 && !a; dy++)
    for (let dx = -8; dx <= 8 && !a; dx++) {
      const tx = c.x + dx, ty = c.y + dy;
      if (!ch(tx, ty) || !ch(tx + 1, ty)) continue;
      const rd = routeDist(c, { x: tx, y: ty });
      if (rd < 5 || rd > 7) continue;
      if (Math.max(Math.abs(tx - c.x), Math.abs(ty - c.y)) < 5) continue;
      a = { x: tx, y: ty };
    }
  if (!a) return false;
  for (let dy = -9; dy <= 9 && !d; dy++)
    for (let dx = -9; dx <= 9 && !d; dx++) {
      const tx = c.x + dx, ty = c.y + dy;
      if (!ch(tx, ty)) continue;
      const rd = routeDist(c, { x: tx, y: ty });
      if (rd < 5 || rd > 8) continue;
      if (Math.max(Math.abs(tx - c.x), Math.abs(ty - c.y)) < 5) continue;
      if (chebT({ x: tx, y: ty }, a) < 4) continue;
      d = { x: tx, y: ty };
    }
  if (!d) return false;
  let vc = null;
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    const nx = a.x + dx, ny = a.y + dy;
    if (ch(nx, ny) && npcIndexAt(nx, ny) < 0) { vc = { x: nx, y: ny }; break; }
  }
  if (!vc) return false;
  let lar = null, bd = -1;
  for (let y = 2; y < Hd - 2; y++)
    for (let x = 2; x < Wd - 2; x++) {
      if (!ch(x, y)) continue;
      const rd = routeDist(c, { x, y });
      if (rd < 1 / 0 && rd > bd) { bd = rd; lar = { x, y }; }
    }
  if (!lar) return false;
  place(lar.x, lar.y);
  w.pfb_debug_bas_place(c.x, c.y);
  w.pfb_debug_npc(1, a.x, a.y);   // a guarda: o sabre r10
  w.pfb_debug_npc(0, vc.x, vc.y); // o forasteiro dela
  w.pfb_debug_npc(3, d.x, d.y);   // o beira-rio: o grito r15 da fuga ferida
  const ia = npcIndexAt(a.x, a.y), id = npcIndexAt(d.x, d.y);
  if (ia < 0 || id < 0) return false;
  // a caça funda na guarda (r10)...
  let cacou = false;
  for (let k = 0; k < 30 && !cacou; k++) {
    w.pfb_step(0); pump();
    const s = aiv();
    console.log(`S1 t${k} BST=${s.getUint32(12,true)} HB=${s.getUint32(36,true)} HI=${s.getUint32(40,true)} NH=${s.getUint32(44,true)} bas=${stats[5]},${stats[6]}`);
    if (s.getUint32(36, true) === 1 && s.getUint32(40, true) === ia) cacou = true;
  }
  if (!cacou) return false;
  // ...e o grito do beira-rio ferido (15 > 10+3) rouba para D
  w.pfb_debug_npc_hp(id, 1); // ferido: a fuga gritada é dele (fase 3, §2)
  let roubou = false;
  for (let k = 0; k < 40 && !roubou; k++) {
    w.pfb_step(0); pump();
    const s = aiv();
    if (s.getUint32(36, true) === 1 && s.getUint32(40, true) === id) roubou = true;
  }
  if (!roubou) return false;
  // e o sabre da guarda (10 > 15+3 falso) NÃO rouba de volta ENQUANTO a caça
  // de D vive: caída a caça do beira-rio (ela perde o fugitivo), o sabre
  // recomeça como dono novo legítimo — o som mais alto ATIVO do andar
  let voltou = false, caiu = false;
  for (let k = 0; k < 60 && !voltou; k++) {
    w.pfb_step(0); pump();
    const s = aiv();
    if (s.getUint32(36, true) === 0 || s.getUint32(12, true) !== 2) caiu = true;
    else if (!caiu && s.getUint32(40, true) !== id) voltou = true;
  }
  return !voltou && stats[0] === 1;
});

// 6d. RUÍDO IGUAL NÃO TROCA DE ALVO (a histerese segura) e o PRAZO corre:
// dois brigões de sabre (r10 e r10) — quem funda fica; e sem som novo o
// NH_T do espelho desce até a caça soltar (a expiração ~60 ticks da régua)
const histereseIgual = scenario('fase 4: ruido igual nao rouba (10 > 10+3 falso) e o prazo da caca corre', () => {
  w.pfb_new_game(778);
  for (let k = 0; k < 40; k++) { w.pfb_step(0); pump(); }
  const ch = (x, y) => x >= 0 && y >= 0 && x < Wd && y < Hd && [46, 44].includes(wmap[y * Wd + x]);
  const chebT = (a, b) => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));
  let c = null, melhor = -1;
  for (let y = 3; y < Hd - 3; y++)
    for (let x = 3; x < Wd - 3; x++) {
      if (!ch(x, y)) continue;
      let n = 0;
      for (let dy = -5; dy <= 5; dy++)
        for (let dx = -5; dx <= 5; dx++) {
          const tx = x + dx, ty = y + dy;
          if (tx < 0 || ty < 0 || tx >= Wd || ty >= Hd) continue;
          if (ch(tx, ty)) n++;
        }
      if (n > melhor) { melhor = n; c = { x, y }; }
    }
  if (!c) return false;
  // DUAS guardas a lados opostos (cada uma com o forasteiro: sabre r10 nos
  // dois) — a ROTA 5..7 de c e FORA do raio de reação (cheb >= 5)
  const cands = [];
  for (let dy = -9; dy <= 9; dy++)
    for (let dx = -9; dx <= 9; dx++) {
      const tx = c.x + dx, ty = c.y + dy;
      if (tx < 1 || ty < 1 || tx >= Wd - 1 || ty >= Hd - 1) continue;
      if (!ch(tx, ty)) continue;
      const rd = routeDist(c, { x: tx, y: ty });
      if (rd < 5 || rd > 7) continue;
      if (Math.max(Math.abs(dx), Math.abs(dy)) < 5) continue;
      cands.push({ x: tx, y: ty });
    }
  let ga = null, gb = null;
  for (let i = 0; i < cands.length && !gb; i++)
    for (let j = i + 1; j < cands.length; j++) {
      if (chebT(cands[i], cands[j]) >= 10) { ga = cands[i]; gb = cands[j]; break; }
    }
  if (!ga || !gb) return false;
  const viz = (p) => {
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = p.x + dx, ny = p.y + dy;
      if (ch(nx, ny) && npcIndexAt(nx, ny) < 0) return { x: nx, y: ny };
    }
    return null;
  };
  const va = viz(ga), vb = viz(gb);
  if (!va || !vb) return false;
  let lar = null, bd = -1;
  for (let y = 2; y < Hd - 2; y++)
    for (let x = 2; x < Wd - 2; x++) {
      if (!ch(x, y)) continue;
      const rd = routeDist(c, { x, y });
      if (rd < 1 / 0 && rd > bd) { bd = rd; lar = { x, y }; }
    }
  if (!lar) return false;
  place(lar.x, lar.y);
  w.pfb_debug_bas_place(c.x, c.y);
  w.pfb_debug_npc(1, ga.x, ga.y);
  w.pfb_debug_npc(0, va.x, va.y);
  w.pfb_debug_npc(1, gb.x, gb.y);
  w.pfb_debug_npc(0, vb.x, vb.y);
  const ia = npcIndexAt(ga.x, ga.y), ib = npcIndexAt(gb.x, gb.y);
  if (ia < 0 || ib < 0) return false;
  // quem funda primeiro fica: o 2º r10 NÃO rouba (10 > 10+3 falso) — e o
  // PRAZO corre: os forasteiros morrem, os brigões calam, e o NH_T do
  // espelho desce >= 4 sem som novo (a reação do brigão devolve o topo, por
  // isso o marco é a QUEDA do visto, não o 60 cru). A caça solta em algum
  // momento depois (dono morto pelo toque dela, rastro alcançado ou prazo)
  let primeiro = -1, nhVisto = -1, roubou = false, desceu = false, soltou = false;
  for (let k = 0; k < 150 && !(roubou || (desceu && soltou)); k++) {
    w.pfb_step(0); pump();
    const s = aiv();
    const hb = s.getUint32(36, true), hi = s.getUint32(40, true), nh = s.getUint32(44, true);
    if (primeiro < 0 && hb === 1) { primeiro = hi; nhVisto = nh; }
    if (hb === 1) {
      if (primeiro >= 0 && !soltou && hi !== primeiro) roubou = true; // o 2º r10 não rouba
      if (nh > nhVisto) nhVisto = nh;
      else if (nh < nhVisto - 3) desceu = true;
    } else if (primeiro >= 0) {
      soltou = true; // a caça caiu (dono morto, rastro ou prazo)
    }
  }
  return primeiro >= 0 && !roubou && desceu && soltou && stats[0] === 1;
});

// ---------- 4. fuzz bruto anti-trap ----------
let traps = 0;
try {
  for (let t = 0; t < 6000; t++) {
    w.pfb_step([0, 1, 2, 4, 8, 16, 128][(Math.random() * 7) | 0]);
    checkBody();
    if (stats[0] === 2 || stats[0] === 3) w.pfb_new_game(4242 + t);
  }
} catch (err) { traps++; console.error('TRAP fuzz:', err); }
console.log(traps === 0 ? 'PASS - fuzz 6000 ticks sem trap' : 'FAIL - fuzz');

const bodyProof = bodySeen || !!(evSeen[14] || evSeen[15] || evSeen[16]);
console.log(bodyProof
  ? 'PASS - corpo ficou visível em tela em algum momento (vislumbre OK)'
  : 'FAIL - corpo nunca ficou visível em tela');

console.log('\neventos vistos:', evSeen);
// ---------- fase 5: loadout e estante ----------
// espelho da estante do RT: [0..3] máscara LE das armas · [4..7] das
// armaduras · [8..15] relíquias por andar de origem (k = andar k+1)
const shv = () => new Uint8Array(w.memory.buffer, w.pfb_shelf_ptr(), 16);
const LMENU = { up: 1, down: 2, left: 4, right: 8, ok: 16, back: 64 };
// estante de teste: sabre(4)+clava(5) nas armas, manto(1)+couraça(3) na pele,
// relíquias: andar 1 ×1 · andar 4 ×2 · andar 6 ×1 (nibble k = andar k+1)
const T_W = (1 << 4) | (1 << 5), T_A = (1 << 1) | (1 << 3);
const T_R = 1 | (2 << 12) | (1 << 20);
const loadRow = (r) => { let s = ''; for (let x = 0; x < Wd; x++) { const c = grid[(r * Wd + x) * 2]; if (c) s += String.fromCharCode(c); } return s; };

// 5a. o menu completo: cursor nos três campos, a estante armando (só as
// peças dela aparecem), ESC volta ao título e ENTER sai com o padrão
const loadoutMenu = scenario('fase 5: menu do loadout — campos, ciclos da estante, ESC e confirmar', () => {
  w.pfb_init();
  ensureViews(); // a tela de loadout compõe no viewport 56x32
  // a estante CHEIA não pode ser cortada pela linha de 56: 4 tipos com 2
  // dígitos e 8 andares não cabem numa linha — a tela quebra em duas por
  // lista (rows 18/19 e 20/21)
  w.pfb_shelf_set(0b111111, 0b1111, 0xFFFFFFFF);
  w.pfb_loadout_open(1);
  const full = loadRow(18).includes('moeda 15') && loadRow(19).includes('osso 45')
    && loadRow(20).includes('1x15') && loadRow(21).includes('8x15');
  if (!full) return false;
  // estante VAZIA: o ciclo da PELE não inventa a couraça — sem peça, o
  // ciclo volta ao próprio (o bug: 3 passos de 0 paravam no id 3 e o
  // confirmar vestia uma armadura que a estante não tinha)
  w.pfb_shelf_set(0, 0, 0);
  w.pfb_loadout_open(2);
  w.pfb_menu(LMENU.down); // campo PELE
  for (let k = 0; k < 4; k++) w.pfb_menu(LMENU.right);
  if (!loadRow(13).includes('ROUPAS DE LADRAO')) return false;
  w.pfb_menu(LMENU.ok);
  if (stats[0] !== 1 || stats[26] !== 0) return false;
  w.pfb_shelf_set(T_W, T_A, T_R); // a estante de teste do menu (re-renderiza)
  w.pfb_loadout_open(1234);
  if (stats[0] !== 7) return false;
  const base = loadRow(10).includes('ESTILETE') && loadRow(13).includes('ROUPAS DE LADRAO')
    && grid[(16 * Wd + 18) * 2] === 0x2D; // '-' = carga zero
  // '>' anda pelos campos (rows 10/13/16), como o cursor da escolha de andar
  w.pfb_menu(LMENU.down);
  const f1 = grid[(13 * Wd + 8) * 2] === 0x3E && grid[(10 * Wd + 8) * 2] !== 0x3E;
  w.pfb_menu(LMENU.down);
  const f2 = grid[(16 * Wd + 8) * 2] === 0x3E;
  // ESC: de volta ao título
  w.pfb_menu(LMENU.back);
  const esc = stats[0] === 0;
  if (!(base && f1 && f2 && esc)) return false;
  // o LIMITE DE CARGA da tela: a estante só empresta 4 — 5 direitas param
  // em 4 (a régua "não carrega mais que a estante forneceu")
  w.pfb_loadout_open(1234);
  w.pfb_menu(LMENU.down); w.pfb_menu(LMENU.down);
  for (let k = 0; k < 5; k++) w.pfb_menu(LMENU.right);
  if (grid[(16 * Wd + 18) * 2] !== 0x34) return false; // '4'
  // de novo: 1 direita leva o estilete ao SABRE (o ciclo pula o que a
  // estante não fornece) e o confirmar nasce na run com ele na mão
  w.pfb_loadout_open(1234);
  w.pfb_menu(LMENU.right);
  if (!loadRow(10).includes('SABRE DA GUARDA')) return false;
  w.pfb_menu(LMENU.ok);
  return stats[0] === 1 && stats[25] === 4 && stats[26] === 0 && stats[22] === 0;
});

// 5b. a run nasce com o loadout escolhido e a CARGA da estante na sacola —
// com a ORIGEM de cada relíquia cravada (a rasa primeiro) e a estante
// MENOR enquanto o loadout está na mão; sair vivo devolve tudo ao lugar
const loadoutRun = scenario('fase 5: a run nasce com o loadout da estante e a carga com origem cravada', () => {
  w.pfb_init();
  ensureViews(); // a tela de loadout compõe no viewport 56x32
  w.pfb_shelf_set(T_W, T_A, T_R);
  w.pfb_loadout_open(1234);
  // arma: estilete → sabre (1 direita — o ciclo pula o que não há) · pele:
  // roupas → manto → couraça (2 direitas) · carga: 2 relíquias da estante
  w.pfb_menu(LMENU.right);
  w.pfb_menu(LMENU.down);
  w.pfb_menu(LMENU.right); w.pfb_menu(LMENU.right);
  w.pfb_menu(LMENU.down);
  w.pfb_menu(LMENU.right); w.pfb_menu(LMENU.right);
  w.pfb_menu(LMENU.ok);
  if (stats[0] !== 1) return false;
  const okLoad = stats[25] === 4 && stats[26] === 3 && stats[22] === 2
    && stats[30] === 1 && stats[31] === 4; // andar 1 primeiro, o 4 depois
  let s = shv();
  // o loadout SAIU da estante: sabre(4) e couraça(3) não estão mais lá;
  // as relíquias 1,4,6 → 0,1,1 (a carga foi entregue)
  const okShelf = s[8] === 0 && s[11] === 1 && s[13] === 1
    && (s[0] & (1 << 4)) === 0 && (s[4] & (1 << 3)) === 0;
  if (!(okLoad && okShelf)) return false;
  // --- o portão do térreo devolve o loadout e a carga à estante: tudo
  // volta com a MESMA origem, como se a run nunca tivesse saído dela
  const gate = findTile(0x3C);
  const gn = gate >= 0 ? walkNeighbor(gate) : null;
  if (!gn) return false;
  keepAwayFrom(gate);
  place(gn.x, gn.y);
  w.pfb_step(dirTo(stats[3] + stats[4] * Wd, gate)); pump();
  if (stats[0] !== 6) return false;
  s = shv();
  return s[0] === T_W && s[4] === T_A && s[8] === 1 && s[11] === 2 && s[13] === 1;
});

// 5c. o ciclo: extração enche a estante (relíquia COM origem e a peça de
// drop vestida ao sair), a morte queima a carga E o loadout e a estante
// sobrevive a ela
const estanteCiclo = scenario('fase 5: extração enche a estante, morte queima a carga e o loadout', () => {
  w.pfb_init();
  ensureViews();
  w.pfb_shelf_set(0, 0, 0); // estante vazia: só o próprio ladrão
  // --- extração: pega um ¢ de verdade (a origem crava), veste o drop
  // (dev tools no lugar do corpo da guarda) e sai pelo portão
  w.pfb_new_game(777);
  w.pfb_debug_floor(2);
  ensureViews();
  const at = findTile(0xA2);
  const nb = at >= 0 ? walkNeighbor(at) : null;
  if (!nb) return false;
  keepAwayFrom(at);
  place(nb.x, nb.y);
  w.pfb_step(dirTo(stats[3] + stats[4] * Wd, at)); pump();
  if (stats[22] !== 1 || stats[30] !== 2) return false; // origem: andar 2
  w.pfb_debug_hold(4); // o sabre vestido ao sair
  w.pfb_debug_wear(1); // o manto dos cova
  w.pfb_debug_floor(1);
  ensureViews();
  const gate = findTile(0x3C);
  const gn = gate >= 0 ? walkNeighbor(gate) : null;
  if (!gn) return false;
  keepAwayFrom(gate);
  place(gn.x, gn.y);
  w.pfb_step(dirTo(stats[3] + stats[4] * Wd, gate)); pump();
  if (stats[0] !== 6) return false;
  // a sacola não esconde a peça: o desfecho nomeia sabre e manto em linha
  // própria, além da relíquia
  const ex = gridText();
  if (!ex.includes('tambem saiu com voce:')) return false;
  if (!ex.includes('o sabre da guarda saiu com voce.')) return false;
  if (!ex.includes('o manto dos cova saiu com voce.')) return false;
  let s = shv();
  const grew = s[9] === 1 && s[0] === 16 && s[4] === 2; // ¢ do andar 2 · sabre · manto
  if (!grew) return false;
  // --- morte com CARGA e LOADOUT da estante: os dois saíram da estante,
  // o ladrão morreu — queima (princípio 6): nada volta, nem as relíquias
  // nem o sabre/manto que ele levou; a estante amanhece menor
  w.pfb_init();
  ensureViews();
  w.pfb_shelf_set(T_W, T_A, 3 | (1 << 4)); // sabre+clava · manto+couraça · andar 1 ×3 · andar 2 ×1
  w.pfb_loadout_open(4321);
  w.pfb_menu(LMENU.right); // arma: estilete → sabre
  w.pfb_menu(LMENU.down); w.pfb_menu(LMENU.right); // pele: roupas → manto
  w.pfb_menu(LMENU.down); w.pfb_menu(LMENU.right); w.pfb_menu(LMENU.right); // carga: 2
  w.pfb_menu(LMENU.ok);
  if (stats[0] !== 1 || stats[22] !== 2 || stats[25] !== 4 || stats[26] !== 1) return false;
  s = shv();
  const gearTaken = (s[0] & (1 << 4)) === 0 && (s[0] & (1 << 5)) !== 0 // o sabre saiu, a clava ficou
    && (s[4] & (1 << 1)) === 0 && (s[4] & (1 << 3)) !== 0;            // o manto saiu, a couraça ficou
  if (!gearTaken) return false;
  for (let k = 0; k < 40; k++) { w.pfb_step(0); pump(); }
  const c = findCell((p) => (p & 1) && ((p >> 2) === 1));
  if (!c) return false;
  place(c.x, c.y);
  w.pfb_step(0); pump();
  if (stats[0] !== 2) return false; // morreu com a sacola e o loadout da estante
  s = shv();
  // a carga queimou (andar 1 ficou com 1, o andar 2 nunca voltou) e o
  // loadout queimou junto (sabre/manto não voltam; o que ficou fica)
  const burned = s[8] === 1 && s[9] === 1
    && (s[0] & (1 << 4)) === 0 && (s[0] & (1 << 5)) !== 0
    && (s[4] & (1 << 1)) === 0 && (s[4] & (1 << 3)) !== 0;
  if (!burned) return false;
  // --- e a estante sobrevive à morte: nova run vê ela INTEIRA
  w.pfb_loadout_open(999);
  if (stats[0] !== 7) return false;
  s = shv();
  return s[8] === 1 && s[9] === 1;
});

// 5d. a VITÓRIA também absorve (win() chama shelf_absorb): a sacola com
// origem e a peça vestida voltam à estante, como na extração
const vitoriaEstante = scenario('fase 5: a vitória também devolve o loadout e a sacola à estante', () => {
  w.pfb_init();
  ensureViews();
  w.pfb_shelf_set(0, 0, 0);
  w.pfb_new_game(777);
  ensureViews();
  w.pfb_debug_hold(4); // sabre na mão
  w.pfb_debug_wear(1); // manto
  w.pfb_debug_bag(2);  // a origem crava no andar atual (1)
  w.pfb_debug_give_crown();
  const gate = findTile(0x3C); // '<' do térreo
  const gn = gate >= 0 ? walkNeighbor(gate) : null;
  if (!gn) return false;
  keepAwayFrom(gate);
  place(gn.x, gn.y);
  w.pfb_step(dirTo(stats[3] + stats[4] * Wd, gate)); pump();
  if (stats[0] !== 3) return false; // ST_WIN (a coroa)
  const s = shv();
  return (s[0] & (1 << 4)) !== 0 && (s[4] & (1 << 1)) !== 0 && s[8] === 2;
});

// 5d-b. a run do MODO DEBUG não LÊ nem ABSORVE a estante: a composição
// livre (clava, couraça, relíquias e coroa) não pode virar troféu no
// localStorage do jogador — o desfecho do debug é isolado
const debugEstante = scenario('modo debug: a composicao livre nao le nem absorve a estante', () => {
  w.pfb_init();
  ensureViews();
  w.pfb_shelf_set(1 << 4, 1 << 1, 1); // sabre + manto + 1 relíquia do andar 1
  const before = Array.from(shv());
  // clava + couraça + 1 moeda + 1 insígnia + coroa: se absorvesse, mudaria
  w.pfb_debug_start(5, 3, 1 | (1 << 5), 1, 2, 424242);
  ensureViews();
  if (stats[0] !== 1 || stats[25] !== 5 || stats[26] !== 3) return false;
  if (stats[22] !== 2 || stats[8] !== 1) return false;
  const gate = findTile(0x3C); // '<' do térreo
  const gn = gate >= 0 ? walkNeighbor(gate) : null;
  if (!gn) return false;
  keepAwayFrom(gate);
  place(gn.x, gn.y);
  w.pfb_step(dirTo(stats[3] + stats[4] * Wd, gate)); pump();
  if (stats[0] !== 3) return false; // ST_WIN
  // o desfecho não pode mentir: a tela avisa que a estante não recebe o saque
  if (!gridText().includes('nao recebe este saque')) return false;
  const afterWin = Array.from(shv());
  if (!before.every((v, i) => afterWin[i] === v)) return false;
  // a EXTRAÇÃO PARCIAL (sem coroa, com sacola) também pula o absorve e avisa
  w.pfb_debug_start(5, 3, 1, 1, 0, 424243);
  ensureViews();
  if (stats[0] !== 1 || stats[22] !== 1) return false;
  const gate2 = findTile(0x3C);
  const gn2 = gate2 >= 0 ? walkNeighbor(gate2) : null;
  if (!gn2) return false;
  keepAwayFrom(gate2);
  place(gn2.x, gn2.y);
  w.pfb_step(dirTo(stats[3] + stats[4] * Wd, gate2)); pump();
  if (stats[0] !== 6) return false; // ST_EXTRACT
  if (!gridText().includes('nao recebe este saque')) return false;
  const afterExtract = Array.from(shv());
  return before.every((v, i) => afterExtract[i] === v);
});

// 5e. o salto do KONAMI é uma RUN NOVA: a sacola da run anterior não
// atravessa e a estante fica (ela é entre runs)
const konamiNovo = scenario('fase 5: o salto do konami zera a run e preserva a estante', () => {
  w.pfb_init();
  w.pfb_shelf_set(1 << 4, 0, 1); // sabre + 1 relíquia do andar 1
  w.pfb_debug_bag(3); // sacola suja de uma "run anterior"
  w.pfb_menu(km.down); w.pfb_menu(km.ok); // CONTROLES
  for (const b of [km.up, km.up, km.down, km.down, km.left, km.right, km.left, km.right, km.b, km.a]) {
    w.pfb_menu(b);
  }
  if (stats[0] !== 5) return false; // a ESCOLHA DE ANDAR
  w.pfb_menu(km.down); // cursor no andar 2
  w.pfb_menu(km.ok);
  if (stats[0] !== 1 || stats[2] !== 2) return false;
  const s = shv();
  return stats[22] === 0 && s[0] === 16 && s[8] === 1;
});

// ================= fase 6: relíquias raras, exame e códice =================

// palco de piso COMUM e limpo (o drop/exame não pode cair em escada, item
// ou corpo): devolve o tile e um vizinho pisável, com a direção do passo
function plainPair() {
  for (let y = 2; y < Hd - 2; y++)
    for (let x = 2; x < Wd - 2; x++) {
      if (wmap[y * Wd + x] !== 46 || !(w.pfb_debug_probe(x, y) & 1)) continue;
      if (x === stats[3] && y === stats[4]) continue;
      if (npcAt(x, y)) continue;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = x + dx, ny = y + dy;
        if (nx < 1 || ny < 1 || nx >= Wd - 1 || ny >= Hd - 1) continue;
        if (wmap[ny * Wd + nx] !== 46 || !(w.pfb_debug_probe(nx, ny) & 1)) continue;
        if (npcAt(nx, ny)) continue;
        // a direção do passo é do VIZINHO de volta para o palco
        const dir = dx === 1 ? 4 : dx === -1 ? 8 : dy === 1 ? 1 : 2;
        return { x, y, nx, ny, dir };
      }
    }
  return null;
}

// a rara nasce 1-2 por run, SÓ nos andares que a seed sorteou
const rareSpawn = scenario('fase 6: a rara nasce 1-2 por run, nos andares do plano', () => {
  for (const seed of [111, 222, 333, 444]) {
    w.pfb_new_game(seed);
    ensureViews();
    let total = 0;
    const floors = [];
    for (let d = 1; d <= 8; d++) {
      w.pfb_debug_floor(d);
      ensureViews();
      let n = 0;
      for (let i = 0; i < Wd * Hd; i++) if (wmap[i] === 0x2A) n++;
      if (n > 1) return false;
      if (n === 1) { total++; floors.push(d); }
    }
    if (total < 1 || total > 2) return false;
    const flags = w.pfb_debug_rare_flags();
    const f0 = flags & 0xFF, f1 = (flags >>> 8) & 0xFF;
    const planned = [f0, f1].filter((f) => f !== 0);
    if (floors.length !== planned.length) return false; // o plano se realiza
    for (const d of floors) if (!planned.includes(d)) return false;
    for (const d of planned) if (!floors.includes(d)) return false;
  }
  // os tipos dos CANAIS (id 7) e do FUNDO (id 8) também passam pelo tile
  w.pfb_new_game(777);
  w.pfb_debug_codex_clear();
  w.pfb_debug_rare_plan(5, 8);
  w.pfb_debug_floor(5);
  ensureViews();
  w.pfb_debug_npc_clear();
  let at = findTile(0x2A);
  let nb = at >= 0 ? walkNeighbor(at) : null;
  if (!nb) return false;
  keepAwayFrom(at);
  place(nb.x, nb.y);
  w.pfb_step(dirTo(stats[3] + stats[4] * Wd, at)); pump();
  if (stats[46] !== 7) return false;
  w.pfb_debug_codex_clear();
  w.pfb_debug_floor(8);
  ensureViews();
  w.pfb_debug_npc_clear();
  at = findTile(0x2A);
  nb = at >= 0 ? walkNeighbor(at) : null;
  if (!nb) return false;
  keepAwayFrom(at);
  place(nb.x, nb.y);
  w.pfb_step(dirTo(stats[3] + stats[4] * Wd, at)); pump();
  return stats[46] === 8;
});

// o 'ª' do exame: a rara pisada abre o tipo do ANDAR (id 5 no térreo)
const rareTile = scenario('fase 6: pisar a rara abre o exame certo e consome o tile', () => {
  w.pfb_new_game(777);
  w.pfb_debug_codex_clear();
  w.pfb_debug_rare_plan(1, 0);
  w.pfb_debug_floor(1);
  ensureViews();
  w.pfb_debug_npc_clear(); // ninguém em cima do '*'
  const at = findTile(0x2A);
  const nb = at >= 0 ? walkNeighbor(at) : null;
  if (!nb) return false;
  keepAwayFrom(at);
  place(nb.x, nb.y);
  const ev0 = evSeen[32] || 0;
  w.pfb_step(dirTo(stats[3] + stats[4] * Wd, at));
  pump();
  const opened = stats[0] === 1 && stats[46] === 5 && stats[47] === 0
    && wmap[at] === 0x2E
    && (evSeen[32] || 0) > ev0
    && uiText().includes('o capitao da porta');
  // voltar ao andar não rebrota a cena (RARE_TAKEN): a rara lida fica lida
  w.pfb_debug_floor(1);
  ensureViews();
  return opened && findTile(0x2A) < 0;
});

// O OBJETO DA QUEDA: 1-2 por run, em andares sorteados pela seed (1..5);
// nenhum na Bocarra (6..8). A história humana desce junto com o jogador; o
// acervo dela não tem objeto de gente.
const storySpawn = scenario('fase 9: o objeto da queda nasce 1-2 por run, nos andares do plano', () => {
  for (const seed of [111, 222, 333, 444]) {
    w.pfb_new_game(seed);
    ensureViews();
    let total = 0;
    const floors = [];
    for (let d = 1; d <= 8; d++) {
      w.pfb_debug_floor(d);
      ensureViews();
      let n = 0;
      for (let i = 0; i < Wd * Hd; i++) if (wmap[i] === 0x3F) n++;
      if (n > 1) return false;
      if (n === 1) { total++; floors.push(d); }
    }
    if (total < 1 || total > 2) return false;
    const flags = w.pfb_debug_story_flags();
    const f0 = flags & 0xFF, f1 = (flags >>> 8) & 0xFF;
    const planned = [f0, f1].filter((f) => f !== 0);
    if (floors.length !== planned.length) return false;
    for (const d of floors) if (!planned.includes(d)) return false;
    for (const d of planned) if (!floors.includes(d)) return false;
  }
  return true;
});

// pisar o '?' abre o exame do ANDAR (19..23), consome o tile e deixa o bit
// no códice — sem sacola, sem pagar a saída.
// PORTAS: o '+' só nasce na boca da sala — um lado é sala e o outro é
// corredor, ou são duas salas diferentes. Pinch de corredor com corredor
// (o meio do caminho) não vira porta: era o bug dos corredores cheios de
// '+' do palácio e dos canais. O cenário relê o MESMO predicado do gen.rs
// (room_edge) do outro lado do ABI: prova que o grid publicado obedece ao
// invariante e que o palácio conserva portas — não é um segundo par de
// olhos independente do predicado em si. O '+' adjacente a '+' é reprovado:
// a porta não se repita colada na anterior da varredura.
const doorRooms = scenario('mapa: porta so na boca da sala, nunca no meio do corredor', () => {
  for (const seed of [111, 222, 333]) {
    w.pfb_new_game(seed);
    ensureViews();
    for (const d of [1, 4, 5]) {
      w.pfb_debug_floor(d);
      ensureViews();
      let doors = 0;
      for (let y = 1; y < Hd - 1; y++) {
        for (let x = 1; x < Wd - 1; x++) {
          if (wmap[y * Wd + x] !== 0x2B) continue; // '+'
          doors++;
          const up = wmap[(y - 1) * Wd + x];
          const down = wmap[(y + 1) * Wd + x];
          const left = wmap[y * Wd + x - 1];
          const right = wmap[y * Wd + x + 1];
          if (up === 0x2B || down === 0x2B || left === 0x2B || right === 0x2B) {
            return false; // porta colada em porta
          }
          let a, b;
          if (up === 0x23 && down === 0x23) {
            a = w.pfb_debug_room_of(x - 1, y);
            b = w.pfb_debug_room_of(x + 1, y);
          } else if (left === 0x23 && right === 0x23) {
            a = w.pfb_debug_room_of(x, y - 1);
            b = w.pfb_debug_room_of(x, y + 1);
          } else {
            return false; // porta que não é pinch
          }
          const edge = (a >= 0) !== (b >= 0) || (a >= 0 && b >= 0 && a !== b);
          if (!edge) return false;
        }
      }
      if (d === 1 && doors === 0) return false; // o palácio conserva as portas de sala
    }
  }
  return true;
});

const storyTile = scenario('fase 9: pisar o objeto abre o exame do andar e consome o tile', () => {
  w.pfb_new_game(778);
  w.pfb_debug_codex_clear();
  for (let d = 1; d <= 5; d++) {
    w.pfb_debug_story_plan(d, 0); // força o objeto no andar d
    w.pfb_debug_floor(d);
    ensureViews();
    w.pfb_debug_npc_clear();
    const at = findTile(0x3F);
    const nb = at >= 0 ? walkNeighbor(at) : null;
    if (!nb) return false;
    keepAwayFrom(at);
    place(nb.x, nb.y);
    w.pfb_step(dirTo(stats[3] + stats[4] * Wd, at)); pump();
    const id = 18 + d; // 19..23
    if (stats[46] !== id || wmap[at] !== 0x2E) return false;
    if (((w.pfb_codex_get() >>> id) & 1) !== 1) return false;
    w.pfb_debug_codex_clear();
  }
  // a trava da fila: um exame comum já aberto não pode engolir o bit do '?'
  // (o texto entra na fila; a saída antes da sessão não pode perder a história)
  w.pfb_new_game(781);
  w.pfb_debug_codex_clear();
  w.pfb_debug_story_plan(3, 0);
  w.pfb_debug_floor(3);
  ensureViews();
  w.pfb_debug_npc_clear();
  const atQ = findTile(0x3F);
  const nbQ = atQ >= 0 ? walkNeighbor(atQ) : null;
  if (!nbQ) return false;
  keepAwayFrom(atQ);
  place(nbQ.x, nbQ.y);
  w.pfb_debug_lore(1); // exame comum aberto: o '?' vai para a fila
  w.pfb_step(dirTo(stats[3] + stats[4] * Wd, atQ)); pump();
  const idQ = 21; // andar 3
  if (stats[46] === idQ) return false; // a fila ainda está no exame 1
  if (((w.pfb_codex_get() >>> idQ) & 1) !== 1) return false; // mas o bit já entrou
  return wmap[atQ] === 0x2E;
});

// A LISTA DO SERVO tem 4 páginas; a última é a lenda que põe o ladrão na
// pedra. O exame pagina sozinho, como o da rara.
const storyPages = scenario('fase 9: a lista do servo chega em 4 paginas, a ultima e a lenda', () => {
  w.pfb_new_game(779);
  ensureViews();
  w.pfb_debug_codex_clear();
  keepAwayFrom(stats[3] + stats[4] * Wd);
  w.pfb_debug_lore(20);
  if (stats[46] !== 20) return false;
  const pages = [uiText()];
  for (let k = 0; k < 100; k++) {
    keepAwayFrom(stats[3] + stats[4] * Wd);
    w.pfb_step(0); pump();
    if (stats[46] === 20 && stats[47] !== pages.length - 1) pages.push(uiText());
    if (stats[46] === 0) break;
  }
  return pages.length === 4
    && pages[0].includes('a lista de lugares')
    && pages[3].includes('a coroa ficou no castelo');
});

// O CÓDICE cresceu: a janela de 18 rola com W/S e os objetos da queda
// aparecem no fim da lista, com o texto do selecionado.
const codexWindow = scenario('fase 9: o códice rola a janela e mostra os objetos da queda', () => {
  w.pfb_new_game(780);
  ensureViews();
  w.pfb_codex_set(0);
  w.pfb_init();
  ensureViews();
  w.pfb_codex_set(0xFFFFFFFF);
  w.pfb_menu(2); w.pfb_menu(2); w.pfb_menu(16);
  if (stats[0] !== 8) return false;
  const g0 = gridText();
  if (!g0.includes('ESTILETE') || !g0.includes('ROUPAS DE LADRAO')) return false;
  // 18 descidas: do id 1 ao 19 (a taça); a janela acompanha
  for (let i = 0; i < 18; i++) w.pfb_menu(2);
  const g1 = gridText();
  if (!g1.includes('TACA DO BRINDE') || !g1.includes('LISTA DO SERVO')) return false;
  if (!g1.includes('a mesa so sai')) return false;
  // mais 4: id 23 (o prego); a janela mostra a cauda e o texto do prego
  for (let i = 0; i < 4; i++) w.pfb_menu(2);
  const g2 = gridText();
  return g2.includes('PREGO DE QUILHA') && g2.includes('o prego segurava');
});

// O EXAME NÃO PAUSA: a página vira, o jogador ANDA e o mundo continua. A pá
// quebrada (id 8) é a rara de 3 páginas — o texto inteiro chega na UIROW.
const examPages = scenario('fase 6: exame pagina inteiro e o mundo nao pausa', () => {
  w.pfb_new_game(777);
  ensureViews();
  w.pfb_debug_codex_clear();
  keepAwayFrom(stats[3] + stats[4] * Wd);
  w.pfb_debug_lore(8);
  if (stats[0] !== 1 || stats[46] !== 8 || stats[47] !== 0) return false;
  const pages = [uiText()];
  if (!pages[0].includes('a pa quebrou')) return false;
  // anda DURANTE a leitura: o tick não parou
  const from = stats[3] + stats[4] * Wd;
  let to = -1;
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    const nx = (from % Wd) + dx, ny = ((from / Wd) | 0) + dy;
    if (nx < 1 || ny < 1 || nx >= Wd - 1 || ny >= Hd - 1) continue;
    if (wmap[ny * Wd + nx] !== 46 || !(w.pfb_debug_probe(nx, ny) & 1)) continue;
    to = ny * Wd + nx;
    break;
  }
  if (to < 0) return false;
  w.pfb_step(dirTo(from, to)); pump();
  if (stats[3] + stats[4] * Wd !== to || stats[46] !== 8) return false;
  // as páginas 2 e 3 chegam sozinhas (o mundo corre junto)
  const waitPage = (pg) => {
    for (let k = 0; k < 40; k++) {
      keepAwayFrom(stats[3] + stats[4] * Wd);
      w.pfb_step(0); pump();
      if (stats[46] === 8 && stats[47] === pg) return true;
      if (stats[46] === 0) return false;
    }
    return false;
  };
  if (!waitPage(1)) return false;
  pages.push(uiText());
  if (!waitPage(2)) return false;
  pages.push(uiText());
  if (!(pages[1].includes('trinta metros') && pages[2].includes('riscos de unha'))) return false;
  // a última página fecha sozinha; o código guardou o id lido
  for (let k = 0; k < 40; k++) {
    keepAwayFrom(stats[3] + stats[4] * Wd);
    w.pfb_step(0); pump();
    if (stats[46] === 0) break;
  }
  return stats[46] === 0 && ((w.pfb_codex_get() >>> 8) & 1) === 1
    && stats[0] === 1 && stats[24] === 4;
});

// A FILA do exame: pegar um tipo NOVO enquanto a rara corre não rouba as
// páginas que faltam — a rara termina e o novo texto abre depois.
const examQueue = scenario('fase 6: a rara em curso nao e roubada por um texto novo', () => {
  w.pfb_new_game(777);
  ensureViews();
  w.pfb_debug_codex_clear();
  keepAwayFrom(stats[3] + stats[4] * Wd);
  w.pfb_debug_lore(8); // pá quebrada (3 páginas)
  if (stats[46] !== 8) return false;
  w.pfb_debug_lore(1); // a moeda chega na fila, não mata a rara
  if (stats[46] !== 8) return false;
  for (let k = 0; k < 90; k++) {
    keepAwayFrom(stats[3] + stats[4] * Wd);
    w.pfb_step(0); pump();
    if (stats[46] === 1) break;
    if (stats[46] !== 8) return false;
  }
  return stats[46] === 1 && stats[47] === 0
    && uiText().includes('rei gravado na moeda');
});

// a comum abre a lore UMA vez por tipo: a segunda moeda do térreo entra na
// sacola sem reabrir a página
const relicLore = scenario('fase 6: a comum abre a lore na primeira pega (uma vez por tipo)', () => {
  w.pfb_new_game(777);
  ensureViews();
  w.pfb_debug_codex_clear();
  for (let k = 0; k < 25; k++) { w.pfb_step(0); pump(); }
  w.pfb_debug_npc_clear(); // a casa não ocupa o '¢' do palco
  const at = findTile(0xA2);
  const nb = at >= 0 ? walkNeighbor(at) : null;
  if (!nb) return false;
  keepAwayFrom(at);
  place(nb.x, nb.y);
  w.pfb_step(dirTo(stats[3] + stats[4] * Wd, at)); pump();
  const first = stats[0] === 1 && stats[46] === 1 && stats[47] === 0
    && stats[22] === 1 && uiText().includes('rei gravado na moeda');
  for (let k = 0; k < 100; k++) { keepAwayFrom(at); w.pfb_step(0); pump(); if (stats[46] === 0) break; }
  if (stats[46] !== 0) return false;
  const at2 = findTile(0xA2);
  const nb2 = at2 >= 0 ? walkNeighbor(at2) : null;
  if (!nb2) return false;
  keepAwayFrom(at2);
  place(nb2.x, nb2.y);
  w.pfb_step(dirTo(stats[3] + stats[4] * Wd, at2)); pump();
  return first && stats[0] === 1 && stats[46] === 0 && stats[22] === 2;
});

// a primeira pega da arma/armadura do GRUPO abre a frase da peça; a segunda
// do MESMO tipo não reabre (o nome fica na placa do HUD, JS)
const gearLore = scenario('fase 6: a primeira pega da arma/armadura do grupo abre a frase', () => {
  w.pfb_new_game(777);
  ensureViews();
  w.pfb_debug_codex_clear();
  w.pfb_debug_npc_clear(); // o palco é do drop: a casa não atravessa o teste
  for (let k = 0; k < 20; k++) { w.pfb_step(0); pump(); }
  w.pfb_debug_hold(0); // de MÃOS: a peça anterior não existe e não deixa "fantasma"
  let spot = plainPair();
  if (!spot) return false;
  keepAwayFrom(spot.y * Wd + spot.x);
  w.pfb_debug_drop(spot.x, spot.y, 0, 2); // foice dos Devotos (id 3, lore 12)
  place(spot.nx, spot.ny);
  w.pfb_step(spot.dir); pump();
  const first = stats[25] === 3 && stats[46] === 12
    && uiText().includes('foice de procissao')
    && wmap[spot.y * Wd + spot.x] === 0x2E; // o tile ficou chão, sem estilete fantasma
  for (let k = 0; k < 80; k++) { keepAwayFrom(spot.y * Wd + spot.x); w.pfb_step(0); pump(); if (stats[46] === 0) break; }
  if (stats[46] !== 0) return false;
  // mesma foice de novo: não reabre
  spot = plainPair();
  if (!spot) return false;
  keepAwayFrom(spot.y * Wd + spot.x);
  w.pfb_debug_drop(spot.x, spot.y, 0, 2);
  place(spot.nx, spot.ny);
  w.pfb_step(spot.dir); pump();
  const second = stats[25] === 3 && stats[46] === 0;
  // manto dos Cova (armadura id 2, lore 17) também tem frase
  spot = plainPair();
  if (!spot) return false;
  keepAwayFrom(spot.y * Wd + spot.x);
  w.pfb_debug_drop(spot.x, spot.y, 1, 2); // túnica dos Devotos (armadura id 2, lore 17)
  place(spot.nx, spot.ny);
  w.pfb_step(spot.dir); pump();
  const arm = stats[26] === 2 && stats[46] === 17
    && uiText().includes('tunica palida');
  // a Guarda é a OUTRA ponta da troca: sabre (id 4, lore 13) e couraça
  // (id 3, lore 18) — o drop antigo dava foice/túnica a ela
  for (let k = 0; k < 80; k++) { keepAwayFrom(spot.y * Wd + spot.x); w.pfb_step(0); pump(); if (stats[46] === 0) break; }
  spot = plainPair();
  if (!spot) return false;
  keepAwayFrom(spot.y * Wd + spot.x);
  w.pfb_debug_drop(spot.x, spot.y, 0, 1);
  place(spot.nx, spot.ny);
  w.pfb_step(spot.dir); pump();
  const sabre = stats[25] === 4 && stats[46] === 13
    && uiText().includes('sabre da guarda');
  for (let k = 0; k < 80; k++) { keepAwayFrom(spot.y * Wd + spot.x); w.pfb_step(0); pump(); if (stats[46] === 0) break; }
  spot = plainPair();
  if (!spot) return false;
  keepAwayFrom(spot.y * Wd + spot.x);
  w.pfb_debug_drop(spot.x, spot.y, 1, 1);
  place(spot.nx, spot.ny);
  w.pfb_step(spot.dir); pump();
  const couraca = stats[26] === 3 && stats[46] === 18
    && uiText().includes('couraca afogada');
  return first && second && arm && sabre && couraca;
});

// O CÓDICE sobrevive à run perdida: o id lido vira bit, o new_game não
// apaga, e o reload simulado (set do espelho no boot) reabre o título com
// o nome e o texto inteiro. A tela do CODICE é do título (estado 8).
const codexPersist = scenario('fase 6: o códice persiste entre runs e o reload é o espelho', () => {
  // a máscara do espelho é só bits 1..23: lixo acima não entra no contador
  w.pfb_codex_set(0xFFFFFFFF);
  if ((w.pfb_codex_get() >>> 0) !== 0xFFFFFE) return false;
  // boot real: pfb_init primeiro, o load do localStorage depois
  w.pfb_codex_set(0);
  w.pfb_init();
  ensureViews();
  w.pfb_codex_set(0);
  // o próprio ladrão nasce no códice: estilete (10) + roupas (15) entram
  // em toda máscara publicada — não há "primeira pega" para elas
  const defaultMask = (1 << 10) | (1 << 15);
  if ((w.pfb_codex_get() >>> 0) !== defaultMask) return false;
  // a tela abre já com os dois textos do próprio e o do estilete selecionado
  w.pfb_menu(2); w.pfb_menu(2); w.pfb_menu(16);
  if (stats[0] !== 8) return false;
  const g0 = gridText();
  if (!g0.includes('ESTILETE') || !g0.includes('ROUPAS DE LADRAO')
      || !g0.includes('o estilete foi feito')) return false;
  w.pfb_menu(64);
  if (stats[0] !== 0) return false;
  // lê a insígnia do capitão (id 5, 4 páginas) em jogo — o teto do render
  w.pfb_new_game(777);
  ensureViews();
  w.pfb_debug_codex_clear();
  keepAwayFrom(stats[3] + stats[4] * Wd);
  w.pfb_debug_lore(5);
  for (let k = 0; k < 130; k++) {
    keepAwayFrom(stats[3] + stats[4] * Wd);
    w.pfb_step(0); pump();
    if (stats[46] === 0) break;
  }
  const mask = w.pfb_codex_get() >>> 0;
  if (((mask >>> 5) & 1) !== 1) return false;
  // run nova (sem reload): o códice fica
  w.pfb_new_game(888);
  ensureViews();
  if (((w.pfb_codex_get() >>> 5) & 1) !== 1) return false;
  // reload simulado: o RT perde os statics, o JS reinjeta o localStorage
  // na ordem real do boot (pfb_init -> loadCodice/pfb_codex_set)
  w.pfb_codex_set(0);
  w.pfb_init();
  ensureViews();
  w.pfb_codex_set(mask);
  w.pfb_menu(2); w.pfb_menu(2); w.pfb_menu(16);
  if (stats[0] !== 8) return false;
  const g = gridText();
  return g.includes('INSIGNIA DO CAPITAO')
    && g.includes('largou a insignia no degrau')
    && g.includes('fecha-la ate o fim')
    && g.includes('ESTILETE') // o próprio do ladrão sobrevive ao reload
    && g.includes('lidos:');
});


// O CÓDICE (história) e a ESTANTE (objeto) são memórias diferentes: o
// marcador '+' é o próprio do ladrão, '*' é a peça que está na estante, e
// sem marca é só a história que ficou — a clava lida e perdida/queimada
// aparece no códice e não na estante, e a tela precisa dizer isso.
const codexMarca = scenario('fase 6: o códice marca o próprio, a peça na estante e a história', () => {
  w.pfb_new_game(777); // reset_run_state zera o cursor do menu
  w.pfb_init();
  ensureViews();
  w.pfb_debug_codex_clear();
  w.pfb_codex_set(0); // boot: o próprio do ladrão volta (CODEX_DEFAULT)
  w.pfb_shelf_set(1 << 5, 0, 0); // a clava na estante
  w.pfb_debug_lore(14);          // a lore dela foi lida (o exame abriu)
  w.pfb_init();                  // a tela do códice é do título
  w.pfb_menu(2); w.pfb_menu(2); w.pfb_menu(16);
  if (stats[0] !== 8) return false;
  const g1 = gridText();
  const marked = g1.includes('CLAVA DOS BEIRA-RIO *')
    && g1.includes('ESTILETE +')
    && g1.includes('+ proprio · * na estante')
    && g1.includes('sem marca = so historia');
  if (!marked) return false;
  w.pfb_shelf_set(0, 0, 0); // a clava saiu da estante (perdida/queimada)
  w.pfb_new_game(778);      // cursor do menu de volta ao zero
  w.pfb_init();
  w.pfb_menu(2); w.pfb_menu(2); w.pfb_menu(16);
  const g2 = gridText();
  return stats[0] === 8 && g2.includes('CLAVA DOS BEIRA-RIO')
    && !g2.includes('CLAVA DOS BEIRA-RIO *') && g2.includes('ESTILETE +');
});


const all = [gaze, gazeFora, touch, alert, corridorHide, corridorSeen, trail, playthroughOK, dungeonDecor, caveDecor, pista, caveNet, farStairs, deadUi, bodyProof, traps === 0, menuOk, konami, debugModo, debugMatriz, hudBoxRT, fear, haunt, collapse, brake, trauma, sightOnly, ambient, calmWhisper, crownOK, sib, renderDiff, diffContract, thought, shardOK, shardPulseOK, pingFragmento, pingCoroa, relicSpawn, extractOK, bagFullOK, jingleOK, deathNoExtract, botExtract, attackKill, attackMiss, attackNoise, dummyFloor, deathToTitle, covaNeutra, guardaDupla, devotoProcissao, feTocada, beiraRio, dropPickup, backstab, armaduraCede, duelGear, primeiraVista, cacadaNpc, assentamento, histerese, histereseIgual, loadoutMenu, loadoutRun, estanteCiclo, vitoriaEstante, debugEstante, konamiNovo, rareSpawn, rareTile, storySpawn, storyTile, storyPages, codexWindow, doorRooms, examPages, examQueue, relicLore, gearLore, codexPersist, codexMarca, passoNaSombra, nascimentoCanon, paEmpurra, oferendaMorre].every(Boolean);
console.log(all ? 'SMOKE OK' : 'SMOKE FAILED');
process.exit(all ? 0 : 1);
