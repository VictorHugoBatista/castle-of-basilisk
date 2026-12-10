// Castle of Basilisk — glue JS: render (diff que o RUST produz), WebAudio
// sintetizado, loop de ticks. WASM ABI crua: lemos grid/stats/diff direto da memória exportada.

import { CUT_PAL, CUT_TEXT, CUT_W, CUT_H, CUT_SCENES, CUT_SOLID } from './cutscene.js';
// módulos de música versionados na URL (mesma filosofia do ?v= daqui):
// mudou trilha/maestro, bumpa os ?v= dos imports junto — senão o browser
// serve maestro/trilha velhos para o glue novo
import { initMusic, setMusic, musicCoda } from './music/conductor.js?v=18';

// viewport fixo da tela (câmera desliza por cima de mapas maiores)
const VW = 56, VH = 32, CELL_W = 12, CELL_H = 18;
const TICK_MS = 140;

// ---- bits de input (mesmos do WASM) ----
const IN_UP = 1, IN_DOWN = 2, IN_LEFT = 4, IN_RIGHT = 8, IN_WAIT = 16;
const IN_SNEAK = 32, IN_RUN = 64, IN_ATTACK = 128; // J/Z: o golpe melee (fase 2)

// ---- paletas por tema (mesmos índices de attr; o tema troca a referência) ----
const PAL_CASTLE = [
  '#6b4400', // 0 piso
  '#a87000', // 1 parede
  '#4a3400', // 2 sombra ,
  '#c98a00', // 3 porta +
  '#ffdd66', // 4 escadas (pulsa)
  '#ffe08a', // 5 coroa § (pulsa)
  '#ffd54d', // 6 jogador @
  '#ff2e00', // 7 basilisco B
  '#b57b00', // 8 UI
  '#ff5000', // 9 alerta
  '#ffb000', // 10 título
  '#bf1600', // 11 corpo do basilisco ~
  '#54421c', // 12 escombro %
  '#201500',
  '#c4b080', // 14 fantasma alucinação 'o' (pálido, ambar lavado)
  '#0a0600', // 15 vazio
  '#9c8c64', // 16 pensamento (a voz da cabeça: âmbar lavado, legível sem gritar)
  '#d9a53f', // 17 relíquia ¢ (o saque comum: âmbar do tema)
  '#8a5a28', // 18 cova 'c': terra do ofício (barro escuro, sobressai do âmbar)
  '#7a9ab8', // 19 guarda 'g': aço afogado (o frio na casa quente — o aço se lê)
  '#e8dcc0', // 20 devoto 'd': pálido da procissão (osso claro no castelo)
  '#3fb8a8', // 21 beira-rio 'r': verde da maré (turquesa: o rio é outro mundo)
  '#d8ccb0', // 22 oferenda 'ª': pálido lavado
  '#c8d2cc', // 23 relíquia rara '*' e exame: PÁLIDO FRIO (a lore não é
             // pensamento nem fé: um osso que lembra a água, não o âmbar)
];
const PAL_DUNGEON = [
  '#4d4304', '#7d6c10', '#38300a', '#9a8a1a', '#fff6a0', '#ffe08a', '#e8d25a',
  '#ff2e00', '#7a6a20', '#ff5000', '#a08a20', '#bf1600', '#3f3618',
  '#201500', '#b0a890', '#050300', // 14 = fantasma
  '#9c916a', // 16 pensamento
  '#c9b445', // 17 relíquia ¢ (âmbar do tema)
  '#c1873c', // 18 cova 'c': terra do ofício CLARA — o castanho escuro (6b4a1e)
             // tinha o brilho do piso oliva (4d4304) e o ofício sumia no chão
             // do próprio cenário; barro claro lê como gente no castanho
  '#8aa8c4', // 19 guarda 'g': aço afogado
  '#e0d8b8', // 20 devoto 'd': pálido da procissão
  '#2fb8a8', // 21 beira-rio 'r': verde da maré
  '#d0c8a8', // 22 oferenda 'ª': pálido lavado
  '#c8d2c0', // 23 relíquia rara/exame: pálido frio
];
const PAL_SEWER = [
  '#3e5228', // 0 piso (lodo)
  '#5d7a34', // 1 parede (pedra úmida)
  '#263215', // 2 sombra
  '#7d9a44', // 3 porta (raro, de pedra)
  '#cfe088', // 4 escadas
  '#ffe08a', // 5 coroa
  '#c3d667', // 6 jogador
  '#ff2e00', // 7 basilisco
  '#57603a', // 8 UI
  '#ff5000', // 9 alerta
  '#a8b25a', // 10 título
  '#bf1600', // 11 corpo
  '#43502a', // 12 escombro
  '#4a6a3a', // 13 água '=' (waves próprias em colorFor)
  '#8a9a7a', '#030500', // 14 = fantasma (lodo pálido) · 15 vazio
  '#8a936e', // 16 pensamento (voz lavada pelo lodo)
  '#b0a455', // 17 relíquia ¢ (âmbar do tema)
  '#5d4a26', // 18 cova 'c': terra do ofício (barro contra o lodo verde)
  '#c0d4e0', // 19 guarda 'g': aço afogado (o aço pálido se lê no verde)
  '#e8e0c8', // 20 devoto 'd': pálido da procissão
  '#40e0d0', // 21 beira-rio 'r': turquesa da maré (o verde-água no lodo oliva)
  '#d8d0b8', // 22 oferenda 'ª': pálido lavado
  '#b8ccc8', // 23 relíquia rara/exame: pálido frio (o lodo lavou o osso)
];
const PAL_CAVE = [
  '#3a2f26', // 0 piso (rocha úmida do acervo)
  '#5c4a36', // 1 parede (pedra respirando água)
  '#221b14', // 2 sombra
  '#6f5738', // 3 porta (não existe na Bocarra, mas a paleta é uma)
  '#d8caa0', // 4 escadas
  '#ffe08a', // 5 coroa
  '#cdbf9d', // 6 jogador (pálido acendido do acervo)
  '#ff2e00', // 7 basilisco
  '#4a3d2e', // 8 UI
  '#ff5000', // 9 alerta
  '#8a7a4a', // 10 título
  '#bf1600', // 11 corpo
  '#9a9178', // 12 osso: '¥' caveira e '¶' corpo do acervo
  '#1f3a42', // 13 água '=' (escura e fria — a umidade de 30 m de rio por cima)
  '#b0a890', '#060403', // 14 = fantasma · 15 vazio
  '#aaa08a', // 16 pensamento (a voz no acervo: osso lavado)
  '#cbb98a', // 17 relíquia ¢ (âmbar do tema)
  '#7a5830', // 18 cova 'c': terra do ofício (barro escuro contra o osso)
  '#7aa0c8', // 19 guarda 'g': aço afogado (o azul frio no covil quente)
  '#efe6cc', // 20 devoto 'd': pálido da procissão (osso claro)
  '#38c8b8', // 21 beira-rio 'r': turquesa da maré
  '#e0d8c0', // 22 oferenda 'ª': pálido lavado
  '#d8e0d8', // 23 relíquia rara/exame: pálido frio (o osso do acervo)
];
const PAL_BY_THEME = [PAL_CASTLE, PAL_DUNGEON, PAL_SEWER, PAL_CAVE];
let PAL = PAL_CASTLE;
const WATER_ATTR = 13;
const GHOST_ATTR = 14; // 'o': as mentiras do RT (alucinações do medo)
const THOUGHT_ATTR = 16; // a voz da cabeça (os pensamentos do RT — attr 16 é ADITIVO à paleta 0..15)
const LORE_ATTR = 23;    // a relíquia rara '*' e a página do exame (pálido frio)
const PULSE_ATTRS = new Set([4, 5, 7]);
// attrs "vivos": a cor respira no tempo (pulso/blink de attr, onda de lodo,
// fantasma pálido) — repintam TODO frame independente do diff (que compara
// bytes; cor viva não muda byte nenhum)
const ANIM_ATTRS = new Set([4, 5, 7, 9, 13, 14, 18, 19, 20, 21, 22, 23]);
const BLINK_ATTR = 9;
const DIM_FLAG = 0x80;

// ============================================================
// boot
// ============================================================
const canvas = document.getElementById('screen');
const ctx = canvas.getContext('2d');
ctx.font = 'bold 15px monospace';
ctx.textBaseline = 'middle';

const res = await fetch('./wasm/castle_of_basilisk.wasm', { cache: 'reload' }); // nunca serve wasm velho após rebuild
const { instance } = await WebAssembly.instantiate(await res.arrayBuffer(), {});
const w = instance.exports;
w.pfb_init();

// STATS: 48 bytes — [18] medo (0..100), [19] nível (0..4), [22] sacola
// (0..16), [23] MAX_DEPTH da run, [24] HP (3 = cheia), [25] arma, [26]
// armadura, [27] cooldown do golpe restante, [28] corpos da casa em pé,
// [29] o disfarce da túnica (1 intacto), [30..45] a ORIGEM de cada relíquia
// da sacola (cada tipo de moeda tem contador próprio no HUD, por tema de
// origem), [46] id do exame (0 = nenhum), [47] página do exame. O WASM
// publica o bloco; os [0..21] seguem idênticos ao contrato antigo (mudança
// ADITIVA — janela [22..23] da extração, prd-extracao-saqueadores-vida.md fase 1; [24..27] da vida
// e do golpe, prd-extracao-saqueadores-vida.md fase 2; [28..29] da casa habitada, prd-extracao-saqueadores-vida.md fase 3;
// [30..45] da estante, prd-extracao-saqueadores-vida.md fase 5; [46..47] do exame, prd-extracao-saqueadores-vida.md fase 6).
const stats = new Uint8Array(w.memory.buffer, w.pfb_stats_ptr(), 48);
const N_MAX = w.pfb_max_n();
const grid = new Uint8Array(w.memory.buffer, w.pfb_grid_ptr(), N_MAX * 2);
const uirow = new Uint8Array(w.memory.buffer, w.pfb_ui_ptr(), VW * 2);
// ---- HUD inferior: a placa mora no CANTO INFERIOR ESQUERDO, encostada na
// ÚLTIMA linha (junto do texto). Ela é TODA desenhada dentro do canvas,
// com margem própria — 100% visível, nada corta nem sobrepõe. O TEXTO da
// dica fica no espaço que SOBRA à direita dela na barra de UI: cabe →
// alinhado à esquerda; não cabe → rola em letreiro. A placa é de largura
// DINÂMICA: sem item ela abraça rótulos+réguas; com a coluna de contadores
// abre pra caber os quadros à DIREITA (como sempre foi). A largura/altura
// VIVAS saem do hudW()/hudH(): o render do texto e a própria placa leem a
// MESMA verdade.
const HUD_X = 2, HUD_MARGIN = 2;
const HUD_W_BASE = 78; // rótulos + réguas (o rótulo mora à ESQUERDA da régua)
const HUD_W_ITEM = 98; // + a coluna de contadores à direita
const GAP_TEXT = 12;   // o vão texto-placa: a dica nasce GAP_TEXT depois da borda
// a coluna de contadores (a mudança do dono: CADA MOEDA com o próprio
// contador): § coroa ou ¤ fragmento + um quadro POR TIPO de moeda carregada.
// O tipo é o TEMA de origem (moeda do térreo · insignia de cela · cunha de
// chumbo · botão de osso — STATS[30..45] carrega a origem de cada relíquia);
// o glifo é o mesmo ¢, a COR É a origem
const COIN_KIND_COL = [null, '#b8a888', '#9a9aa4', '#e8dcc0'];
function hudKinds() {
  const kinds = [0, 0, 0, 0];
  for (let k = 0; k < 16; k++) {
    const o = stats[30 + k];
    if (o >= 1 && o <= 8) kinds[o <= 1 ? 0 : o <= 3 ? 1 : o <= 5 ? 2 : 3]++;
  }
  return kinds;
}
// O CÓDICE (fase 6): bits 1..23 dos textos lidos. O espelho vem do RT
// (que recebeu o localStorage no boot); o HUD mostra a peça cuja lore o
// ladrão conhece — o glifo é o nome em jogo, a cor é o grupo. O próprio
// ladrão (estilete + roupas) já nasce conhecido, então os dois quadros
// aparecem desde a primeira run.
let codexMask = 0;
const codexHas = (id) => ((codexMask >>> id) & 1) === 1;
// a cor da peça é do GRUPO, não do id da peça (a ordem dos ids não é a
// ordem dos grupos: a foice é Devoto e o sabre é Guarda; ITENS §2/§3).
// 17 = material de ladrão (estilete/roupas); 18 Cova · 19 Guarda ·
// 20 Devoto · 21 Beira-rio.
const WPN_ATTR = [17, 17, 18, 20, 19, 21]; // mãos/estilete/pá/foice/sabre/clava
const ARM_ATTR = [17, 18, 20, 19];         // roupas/manto/túnica/couraça
function hudBoxes() {
  const list = [];
  if (stats[8] === 1) list.push({ g: 0xA7, kind: -1, a: 5 });       // § coroa
  else if (stats[20] === 1) list.push({ g: 0xA4, kind: -1, a: 5 }); // ¤ fragmento (enquanto é ELE)
  // fase 6: a arma/armadura equipada de cujo TIPO o ladrão já conhece a
  // frase (o estilete e as roupas entram desde a primeira run: CODEX_DEFAULT)
  const wpn = stats[25] || 0;
  if (wpn > 0 && codexHas(9 + wpn)) {
    list.push({ g: 0x21, kind: -2, a: WPN_ATTR[wpn] }); // '!'
  }
  const arm = stats[26] || 0;
  if (codexHas(15 + arm)) {
    list.push({ g: 0x5D, kind: -2, a: ARM_ATTR[arm] }); // ']' na cor do grupo
  }
  const kinds = hudKinds();
  for (let t = 0; t < 4; t++) if (kinds[t] > 0) list.push({ g: 0xA2, kind: t, n: kinds[t] });
  return list;
}
function hudW() {
  return hudBoxes().length ? HUD_W_ITEM : HUD_W_BASE;
}
// a coluna cresce quando os quadros não cabem na placa compacta (5 quadros
// de 13px + respiro) — nunca menor que as 4 réguas de sempre
function hudH() { return Math.max(57, hudBoxes().length * 15 + 7); }
const mapview = new Uint8Array(w.memory.buffer, w.pfb_debug_map_ptr(), N_MAX); // tiles do andar
// DIFF: o diferencial de render nasce no RUST (diff_pass no fim de render()):
// [0] flags (bit0 = repinte integral), [1] camX, [2] camY, [3..227] bitmap de
// células de TELA mudadas (sticky: os bits somam até o frame chamar
// pfb_diff_ack())
const diffView = new Uint8Array(w.memory.buffer, w.pfb_diff_ptr(), 227);

// ---- câmera: mapa do andar atual (stats[16]/[17]) desliza sob a viewport ----
// camX/camY NÃO se calculam aqui mais: nascem no RT (DIFF[1]/[2], o clamp
// fica lá onde o jogador mora); estas variáveis só leem
let MWd = VW, MHd = VH;
let camX = 0, camY = 0;

// ============================================================
// áudio sintetizado
// ============================================================
let AC = null;
let master = null;
let sfxBus = null; // SFX: a masmorra abafa tudo (o silêncio é ambiente)
let droneNodes = null;
let echoIn = null; // barramento do eco do castelo vazio
let ambGain = null; // bus da trilha ambiente contínua
let ambNodes = [];
let ambTimer = null;
let ambTheme = -1;
// Bocarra: corpo da "respiração do acervo" (os nós persistem só o tema
// vigente — a troca de trilha zera junto com os ambNodes)
let noiseCaveGain = null;
let noiseCaveFilter = null;
let noiseCaveBreath = -1;
let caveGen = 0; // geração do corpo do ar: corrente de timer velha morre nela

function audioOn() {
  if (AC) return;
  AC = new (window.AudioContext || window.webkitAudioContext)();
  master = AC.createGain();
  master.gain.value = 0.5;
  master.connect(AC.destination);
  sfxBus = AC.createGain();
  sfxBus.gain.value = 1.0;
  sfxBus.connect(master);
  // eco do castelo vazio: DelayNode com feedback curto — passos corridos
  // ecoam pelos corredores de pedra vazia
  echoIn = AC.createGain();
  echoIn.gain.value = 0.9;
  const dly = AC.createDelay(0.5);
  dly.delayTime.value = 0.17;
  const fb = AC.createGain();
  fb.gain.value = 0.33;
  const wet = AC.createGain();
  wet.gain.value = 0.55;
  echoIn.connect(dly);
  dly.connect(fb);
  fb.connect(dly);
  dly.connect(wet);
  wet.connect(master);
  ambGain = AC.createGain();
  ambGain.gain.value = 1;
  ambGain.connect(master);
  initMusic(AC, { amb: ambGain, sfx: sfxBus, master }); // o maestro acorda com o castelo
  startDrone();
}

// tema (índice 0..3: castelo · masmorra · esgoto · Bocarra) publicado NO RT
// (STATS[21] espelha theme(), consts.rs): os limites de andar não se re-derivam
// aqui — uma decisão, um lugar
function ambientTheme() {
  return stats[21];
}

// troca de trilha ao mudar de andar: fade das velhas, arranque das novas.
// Os MENUS (título 0, controles 4, escolha 5 e loadout 7) têm tema próprio:
// 4 = a música do título (receita em web/music/track-titulo.js, maestro em
// music/conductor.js) — atravessa tela em tela sem recomeçar; ao entrar no
// jogo ela passa de mão em mão para a trilha do TÉRREO (th 0, receita em
// web/music/track-terreo.js — o drone continua no mesmo D2, no fade)
function setAmbience(force) {
  if (!AC) return;
  const th = stats[0] === 1 ? ambientTheme() : (stats[0] === 2 || stats[0] === 3 ? -1 : 4);
  if (th === ambTheme && !force) return;
  ambTheme = th;
  if (ambTimer) { clearTimeout(ambTimer); ambTimer = null; }
  const now = AC.currentTime;
  for (const n of ambNodes) {
    try { n.gain.setTargetAtTime(0, now, 0.4); } catch (e) {}
    setTimeout(() => { try { n.stop ? n.stop() : n.disconnect(); } catch (e) {} }, 1600);
  }
  ambNodes = [];
  noiseCaveGain = null;
  noiseCaveFilter = null;
  noiseCaveBreath = -1; // a respiração re-agenda na PRÓXIMA visita ao acervo
  caveGen++; // nova geração: qualquer corrente de timer da visita velha morre
  PAL = PAL_BY_THEME[th < 0 || th === 4 ? 0 : th]; // o CRT respira a cor do lugar (menus vestem o térreo)
  needsFull = true;
  // a trilha: id escolhido UMA vez aqui — o maestro (music/conductor.js)
  // decide recomeçar ou não e mata a velha no fade. MENUS = 'titulo';
  // TÉRREO (o castelo) = 'terreo', a trilha fria que corre DEBAIXO do
  // vento; MASMORRA = 'masmorra', a trilha da cripta que corre DEBAIXO do
  // silêncio; ESGOTO = 'esgoto', a lenda aquática que corre DEBAIXO das
  // goteiras; BOCARRA = 'bocarra', os tambores de guerra do acervo que
  // MANDAM no salão (referência: Vikorra Doom — From the Realm of Dust
  // and Darkness); MORTE = 'derrota' e VITÓRIA = 'vitoria', as codas
  // one-shot dos fins — os motivos do título: a derrota os engole, a
  // vitória os resolve em ré maior (th −1 cobre os dois estados; o estado
  // em STATS[0] escolhe a coda)
  setMusic(th === 4 ? 'titulo' : th === -1 ? (stats[0] === 3 ? 'vitoria' : 'derrota') : th === 0 ? 'terreo' : th === 1 ? 'masmorra' : th === 2 ? 'esgoto' : th === 3 ? 'bocarra' : null, force);
  // SFX abafados na masmorra: o silêncio sepulcral contrasta qualquer som
  sfxBus.gain.setTargetAtTime(th === 1 ? 0.7 : 1.0, now, 0.5);
  if (th === 0) {
    // ---- TÉRREO: VENTO — corpo grave de ruído + assobio de fresta, puxado
    // por rajadas irregulares (sem LFO de amplitude periódico: aquilo soava
    // como ondas do mar chegando em intervalo constante). A TRILHA do
    // térreo mora em web/music/track-terreo.js (o maestro já recebeu o
    // pedido de 'terreo' lá em cima) e entra DEBAIXO deste vento: o dono
    // do salão é ele ----
    const g = AC.createGain();
    g.gain.value = 0;

    // buffer de ruído branco em loop (contínuo, sem emenda audível)
    const noiseSrc = () => {
      const buf = AC.createBuffer(1, Math.floor(AC.sampleRate * 4), AC.sampleRate);
      const ch = buf.getChannelData(0);
      for (let i = 0; i < ch.length; i++) ch[i] = Math.random() * 2 - 1;
      const s = AC.createBufferSource();
      s.buffer = buf;
      s.loop = true;
      s.start();
      return s;
    };

    // corpo do vento: ar canalizado grave — lowpass duplo em cascata dá a
    // densidade "marrom" do vento real (em vez do whoosh de bandpass)
    const bodyLo = AC.createBiquadFilter();
    bodyLo.type = 'lowpass';
    bodyLo.frequency.value = 300;
    bodyLo.Q.value = 0.4;
    const bodyHi = AC.createBiquadFilter();
    bodyHi.type = 'lowpass';
    bodyHi.frequency.value = 300;
    bodyHi.Q.value = 0.4;
    const body1 = noiseSrc();
    body1.connect(bodyLo); bodyLo.connect(bodyHi); bodyHi.connect(g);

    // assobio da fresta: faixa fina e aguda, volume baixo, deslizando devagar
    const wl = AC.createBiquadFilter();
    wl.type = 'bandpass';
    wl.frequency.value = 1750;
    wl.Q.value = 7;
    const wG = AC.createGain();
    wG.gain.value = 0.008;
    const wh = noiseSrc();
    wh.connect(wl); wl.connect(wG); wG.connect(g);

    // a fresta "muda de calibre": o assobio deriva de afinação devagar
    const drift = AC.createOscillator();
    drift.frequency.value = 0.05;
    const driftG = AC.createGain();
    driftG.gain.value = 240;
    drift.connect(driftG);
    driftG.connect(wl.frequency);
    drift.start();

    // rajadas irregulares: o vento chega em "feixes" imprevisíveis, duração
    // e espaçamento sorteados — nunca o mesmo intervalo duas vezes
    const gust = () => {
      if (ambTheme !== 0 || !AC) return;
      const t = AC.currentTime;
      const rise = 1.2 + Math.random() * 2.2;   // subida: 1.2-3.4 s
      const fall = 2.5 + Math.random() * 3.5;   // descida: 2.5-6.0 s
      const peak = 520 + Math.random() * 420;   // corpo abre (mais alto)
      const rest = 240 + Math.random() * 110;   // corpo fecha (mais grave)
      const gW = 0.013 + Math.random() * 0.016; // assobio cresce na rajada
      for (const f of [bodyLo, bodyHi]) {
        f.frequency.setTargetAtTime(peak, t, rise * 0.45);
        f.frequency.setTargetAtTime(rest, t + rise + 0.5, fall * 0.5);
      }
      wG.gain.setTargetAtTime(gW, t, rise * 0.45);
      wG.gain.setTargetAtTime(0.006, t + rise + 0.5, fall * 0.5);
      ambTimer = setTimeout(gust, (rise + fall) * 1000 * (0.7 + Math.random() * 0.9));
    };

    ambNodes.push(g, drift, body1, wh);
    g.connect(ambGain); // o vento precisa chegar ao master: sem isso ele toca num nó cego e o térreo fica mudo
    gust();
    g.gain.setTargetAtTime(0.06, now, 3);
  } else if (th === 4) {
    // ---- MENUS: A MÚSICA DO TÍTULO — a receita mora em
    // web/music/track-titulo.js (dungeon synth Berlin-School, Ré menor,
    // 66 bpm); o maestro (music/conductor.js) já recebeu o pedido de
    // 'titulo' lá em cima e segura registro, fade e geração
  } else if (th === 1) {
    // ---- MASMORRA: SILÊNCIO PERTURBADOR — quase nada; a cada 16-40s um
    // estalo mínimo de madeira/pedra, só para o ouvido ficar tenso. Por
    // baixo, a TRILHA da cripta (web/music/track-masmorra.js — o maestro
    // já recebeu o pedido de 'masmorra' lá em cima): o lugar assombrado
    // da prisão política — o coração fundo batendo e os sussurros dos
    // calados por dentro voltando ----
    schedSilence();
  } else if (th === 2) {
    // ---- ESCGOTO: GOTEIRAS — ping agudo com eco de cisterna, irregular.
    // Por baixo, a TRILHA da lenda aquática (web/music/track-esgoto.js —
    // o maestro já recebeu o pedido de 'esgoto' lá em cima): fora da
    // faixa do ping, com eco próprio moderado; as goteiras seguem donas
    // do alerta (param quando ELA caça perto)
    schedDrips();
  } else if (th === 3) {
    // ---- BOCARRA: O ACERVO RESPONDENDO — goteira densa e funda (30 m de
    // rio por cima: o ping chega gordo, com eco de lago) + a RESPIRAÇÃO do
    // acervo: um rumor que sobe e desce a cada 8-20 s, sempre em scheduler
    // irregular — nada de LFO de amplitude periódico (regra do glue). Tudo
    // prende quando ELA caça perto: a caverna guarda o ar
    schedCave();
  }
}

// agendador do silêncio da masmorra: é o que NÃO soa que educa o terror
// (a trilha da cripta, music/track-masmorra.js, corre por baixo dele —
// assombrada, mas nunca na frente)
function schedSilence() {
  if (ambTheme !== 1 || !AC) return;
  ambTimer = setTimeout(() => {
    // estalo mínimo, quase inaudível: pedra/lagem tremendo longe
    blip({ type: 'sawtooth', f0: 62 + Math.random() * 26, f1: 40, dur: 0.5, vol: 0.022 });
    noiseBurst({ dur: 0.4, vol: 0.012, f: 200 + Math.random() * 150, q: 2 });
    schedSilence();
  }, 16000 + Math.random() * 24000);
}

// agendador das goteiras do esgoto; o gotejar para quando ELA caça perto
function schedDrips() {
  if (ambTheme !== 2 || !AC) return;
  ambTimer = setTimeout(() => {
    const hunted = stats[0] === 1 && stats[7] === 2;
    if (!hunted) {
      const drop = () => blip({
        type: 'sine',
        f0: 1400 + Math.random() * 400,
        f1: 460,
        dur: 0.06,
        vol: 0.05,
        out: echoIn,
      });
      drop();
      if (Math.random() < 0.35) { // gota dupla escorrendo
        blip({ type: 'sine', f0: 1100, f1: 420, dur: 0.05, vol: 0.04, delay: 0.11, out: echoIn });
      }
    }
    schedDrips();
  }, 320 + Math.random() * 2600);
}

// agendador da BOCARRA: ping gordo e denso (a caverna é úmida, 30 m abaixo
// do leito) + a RESPIRAÇÃO do acervo — rumor grave que sobe e desce a cada
// 8-20 s, sempre em scheduler irregular. Nada de LFO de amplitude periódico
// (a regra de "ondas do mar" da seção 3 do AGENTS.md vale aqui por inteiro).
// Quando ELA caça perto, tudo emudece: a caverna prende a respiração.
function schedCave() {
  if (ambTheme !== 3 || !AC) return;
  ambTimer = setTimeout(() => {
    const hunted = stats[0] === 1 && stats[7] === 2;
    if (!hunted) {
      // ping denso: 1-2 gotas, f0 mais grave que o do esgoto, eco de lago
      blip({
        type: 'sine',
        f0: 900 + Math.random() * 300,
        f1: 240,
        dur: 0.09,
        vol: 0.055,
        out: echoIn,
      });
      if (Math.random() < 0.28) { // gota dupla escorrendo
        blip({ type: 'sine', f0: 760, f1: 210, dur: 0.07, vol: 0.04, delay: 0.14, out: echoIn });
      }
      if (Math.random() < 0.18) { // gota numa caveira: quase estalo
        noiseBurst({ dur: 0.05, vol: 0.02, f: 2200 + Math.random() * 900, q: 3, out: echoIn });
      }
    }
    schedCave();
  }, 240 + Math.random() * 1700);
  // o corpo do ar (vento + eco + dissonância + a respiração): nasce UMA
  // vez por visita; a troca de tema desliga tudo junto das trilhas velhas
  if (!noiseCaveGain) buildCaveAir();
  if (noiseCaveBreath !== ambTheme) {
    noiseCaveBreath = ambTheme;
    const gen = caveGen; // corrente presa à sua geração de corpo
    const breath = () => {
      if (ambTheme !== 3 || !AC) return;
      setTimeout(() => {
        if (ambTheme !== 3 || !AC || gen !== caveGen) return;
        if (!(stats[0] === 1 && stats[7] === 2) && noiseCaveGain) {
          const t = AC.currentTime;
          const f0 = 130 + Math.random() * 70;
          const peak = 0.020 + Math.random() * 0.014;
          noiseCaveFilter.frequency.setTargetAtTime(f0, t, 1.8);
          noiseCaveGain.gain.setTargetAtTime(peak, t, 1.8);          // inala
          noiseCaveGain.gain.setTargetAtTime(0.004, t + 3.4 + Math.random() * 1.6, 2.6); // expira
        }
        breath(); // agenda a próxima — enquanto a Bocarra respirar, soa
      }, 8000 + Math.random() * 12000);
    };
    breath();
  }
}

// o AR DO ACERVO: construído UMA vez por visita ao tema 3 — o TETO ALTO é
// a morada: (a) vento grave constante, sem LFO de ganho (o corpo do ruído
// é fixo; o único movimento é a respiração, que agenda por si), (b) a boca
// de eco de caverna (delay longo, feedback gordo — o som não acha parede
// nenhuma perto) e (c) a DISSONÂNCIA: dois pares de senoides desafinadas
// cujo BATIMENTO é o desconforto — gain fixo e discreto (a dissonância
// vive da frequência, nunca de amplitude pulsante; mesma regra do vento).
// Passa por caveIn: seco leve + wet do eco. Tudo entra em ambNodes, então
// a troca de tema desfaz o corpo inteiro (o agendador re-monta na volta).
function buildCaveAir() {
  // bus local da caverna: seco + o eco de teto alto de volta ao master
  const caveIn = AC.createGain();
  caveIn.gain.value = 1;
  caveIn.connect(ambGain);
  const echo = AC.createDelay(0.7);
  echo.delayTime.value = 0.38;
  const echoFb = AC.createGain();
  echoFb.gain.value = 0.45;
  const echoWet = AC.createGain();
  echoWet.gain.value = 0.5;
  caveIn.connect(echo);
  echo.connect(echoFb);
  echoFb.connect(echo);
  echo.connect(echoWet);
  echoWet.connect(ambGain);
  ambNodes.push(caveIn, echo, echoFb, echoWet);

  // vento do teto: corpo de ruído constante em lowpass bem grave, com
  // deriva lenta de afinação (o vento muda de calibre, como o do térreo)
  const buf = AC.createBuffer(1, Math.floor(AC.sampleRate * 4), AC.sampleRate);
  const ch = buf.getChannelData(0);
  for (let i = 0; i < ch.length; i++) ch[i] = Math.random() * 2 - 1;
  const wind = AC.createBufferSource();
  wind.buffer = buf;
  wind.loop = true;
  const windLo = AC.createBiquadFilter();
  windLo.type = 'lowpass';
  windLo.frequency.value = 120;
  windLo.Q.value = 0.4;
  const windGain = AC.createGain();
  windGain.gain.value = 0.011;
  wind.connect(windLo);
  windLo.connect(windGain);
  windGain.connect(caveIn);
  const drift = AC.createOscillator();
  drift.frequency.value = 0.03;
  const driftG = AC.createGain();
  driftG.gain.value = 45;
  drift.connect(driftG);
  driftG.connect(windLo.frequency);
  wind.start();
  drift.start();
  ambNodes.push(wind, windLo, windGain, drift, driftG);

  // ---- O VENTO GRANDE (o tamanho das cavernas): corpo gustado à RÉGUA DO
  // TÉRREO (ganho constante ~0.05 = o nível do vento da primeira fase) —
  // sempre POR caveIn: cada onda devolve eco de 0.38 s (é o tamanho da
  // boca que ele acha). Highpass embaixo para o rumble e a dissonância
  // NUNCA ficarem embaixo da brisa; rajadas por scheduler sorteado (nada
  // de LFO de ganho periódico) — o corpo abre até 460-740 Hz e o assobio
  // fino cresce; ELA caçando: a rajada não sai (o corpo fica grave, a
  // caverna prende o ar). Tudo morre com a troca de tema (ambNodes)
  const windBig = AC.createBufferSource();
  windBig.buffer = buf; // mesmo serviço de ruído fonte: leitura independente
  windBig.loop = true;
  const bigHp = AC.createBiquadFilter();
  bigHp.type = 'highpass';
  bigHp.frequency.value = 100;
  const bigLo = AC.createBiquadFilter();
  bigLo.type = 'lowpass';
  bigLo.frequency.value = 260;
  bigLo.Q.value = 0.4;
  const bigGain = AC.createGain();
  bigGain.gain.value = 0.05;
  windBig.connect(bigHp);
  bigHp.connect(bigLo);
  bigLo.connect(bigGain);
  bigGain.connect(caveIn);
  // assobio da caverna: faixa média-fina, quase nada — cresce na rajada
  const bigWhistle = AC.createBiquadFilter();
  bigWhistle.type = 'bandpass';
  bigWhistle.frequency.value = 720;
  bigWhistle.Q.value = 6;
  const bigWg = AC.createGain();
  bigWg.gain.value = 0.004;
  windBig.connect(bigWhistle);
  bigWhistle.connect(bigWg);
  bigWg.connect(caveIn);
  // deriva lenta de afinação: o vento muda de calibre sozinho, entre rajadas
  const drift2 = AC.createOscillator();
  drift2.frequency.value = 0.05;
  const drift2G = AC.createGain();
  drift2G.gain.value = 55;
  drift2.connect(drift2G);
  drift2G.connect(bigLo.frequency);
  windBig.start();
  drift2.start();
  ambNodes.push(windBig, bigHp, bigLo, bigGain, bigWhistle, bigWg, drift2, drift2G);
  // rajadas do vento grande: 5-15 s, sobe/desce a sorte — igual ao vento do
  // térreo (subida 1.0-2.8 s, descida 2.0-4.5 s), mas MAIS grave e sempre
  // com o eco do teto por trás. A corrente carrega a GERAÇÃO do corpo: um
  // vai-e-vem rápido de andar não ressuscita corrente velha (sem dobrar keu)
  const gen = caveGen;
  const gustBig = () => {
    if (ambTheme !== 3 || !AC) return;
    setTimeout(() => {
      if (ambTheme !== 3 || !AC || gen !== caveGen) return;
      if (noiseCaveGain === null) return; // corpo morto: remonta na volta
      if (!(stats[0] === 1 && stats[7] === 2)) { // ELA caçando: sem rajada
        const t = AC.currentTime;
        const rise = 1.0 + Math.random() * 1.8;
        const fall = 2.0 + Math.random() * 2.5;
        const peak = 460 + Math.random() * 280;
        bigLo.frequency.setTargetAtTime(peak, t, rise * 0.45);
        bigLo.frequency.setTargetAtTime(260, t + rise + 0.5, fall * 0.5);
        const wG = 0.009 + Math.random() * 0.007;
        bigWg.gain.setTargetAtTime(wG, t, rise * 0.45);
        bigWg.gain.setTargetAtTime(0.004, t + rise + 0.5, fall * 0.5);
      }
      gustBig();
    }, 5000 + Math.random() * 10000);
  };
  gustBig();

  // dissonância: o par grave bate devagar (~5/s — o ar "não afina"), o par
  // agudo bate rápido (~18/s — o chiado que coça o ouvido). Ganhos ínfimos
  for (const [f, v] of [[82, 0.006], [87.3, 0.006], [1740, 0.0022], [1758, 0.0022]]) {
    const o = AC.createOscillator();
    o.type = 'sine';
    o.frequency.value = f;
    const dg = AC.createGain();
    dg.gain.value = v;
    o.connect(dg);
    dg.connect(caveIn);
    o.start();
    ambNodes.push(o, dg);
  }

  // a respiração (que já existia) mora no bus da caverna agora: de lá ela
  // ganha o eco do teto junto com todo o resto do ar
  const buf2 = AC.createBuffer(1, Math.floor(AC.sampleRate * 4), AC.sampleRate);
  const ch2 = buf2.getChannelData(0);
  for (let i = 0; i < ch2.length; i++) ch2[i] = Math.random() * 2 - 1;
  const src = AC.createBufferSource();
  src.buffer = buf2;
  src.loop = true;
  noiseCaveFilter = AC.createBiquadFilter();
  noiseCaveFilter.type = 'lowpass';
  noiseCaveFilter.frequency.value = 150;
  noiseCaveGain = AC.createGain();
  noiseCaveGain.gain.value = 0.004;
  src.connect(noiseCaveFilter);
  noiseCaveFilter.connect(noiseCaveGain);
  noiseCaveGain.connect(caveIn);
  src.start();
  ambNodes.push(src);
}

function startDrone() {
  // fundo: duas ondas graves desafinadas + LFO lento — o "húmido" do castelo
  const g = AC.createGain();
  g.gain.value = 0.028;
  const lp = AC.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.value = 240;
  for (const f of [55, 58.3]) {
    const o = AC.createOscillator();
    o.type = 'triangle';
    o.frequency.value = f;
    o.connect(lp);
    o.start();
  }
  const lfo = AC.createOscillator();
  lfo.frequency.value = 0.09;
  const lfoG = AC.createGain();
  lfoG.gain.value = 0.012;
  lfo.connect(lfoG);
  lfoG.connect(g.gain);
  lfo.start();
  lp.connect(g);
  g.connect(master);
  droneNodes = g;
}

// blip genérico: oscilador + envelope + pan opcional
function blip({ type = 'square', f0 = 600, f1 = null, dur = 0.08, vol = 0.12,
                delay = 0, pan = 0, out = null }) {
  if (!AC) return;
  const t0 = AC.currentTime + delay;
  const o = AC.createOscillator();
  o.type = type;
  o.frequency.setValueAtTime(f0, t0);
  if (f1 !== null) o.frequency.exponentialRampToValueAtTime(Math.max(f1, 1), t0 + dur);
  const g = AC.createGain();
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.linearRampToValueAtTime(vol, t0 + 0.008);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  let node = g;
  if (pan !== 0 && AC.createStereoPanner) {
    const p = AC.createStereoPanner();
    p.pan.value = Math.max(-1, Math.min(1, pan));
    g.connect(p);
    node = p;
  }
  o.connect(g);
  node.connect(out || sfxBus);
  o.start(t0);
  o.stop(t0 + dur + 0.05);
}

function noiseBurst({ dur = 0.3, vol = 0.15, f = 3000, q = 2, delay = 0, pan = 0, out = null }) {
  if (!AC) return;
  const t0 = AC.currentTime + delay;
  const len = Math.floor(AC.sampleRate * dur);
  const buf = AC.createBuffer(1, len, AC.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  const src = AC.createBufferSource();
  src.buffer = buf;
  const bp = AC.createBiquadFilter();
  bp.type = 'bandpass';
  bp.frequency.value = f;
  bp.Q.value = q;
  const g = AC.createGain();
  g.gain.setValueAtTime(vol, t0);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  let node = g;
  if (pan !== 0 && AC.createStereoPanner) {
    const p = AC.createStereoPanner();
    p.pan.value = Math.max(-1, Math.min(1, pan));
    g.connect(p);
    node = p;
  }
  src.connect(bp); bp.connect(g);
  node.connect(out || sfxBus);
  src.start(t0);
}

// sons por evento (mesmos IDs do WASM)
function playEvent(ev, pan) {
  switch (ev) {
    case 1: { // passo: intensidade pelo medidor (stats[10]); o chão decide o timbre:
      // água respinga, ossuário do acervo estala (crack), carne do acervo
      // aperta e esborracha (mush molhado), chão seco é o clique de sempre
      const lvl = stats[10];
      const under = mapview[stats[3] + stats[4] * MWd];
      const onWater = under === 0x3D;  // T_WATER sob os pés
      const onBone = under === 0xA5;   // caveira '¥' do acervo
      const onCorpse = under === 0xB6; // corpo '¶' do acervo
      if (lvl === 1) {
        // silencioso: quase nada — um toque de dedo no chão
        if (onBone) blip({ type: 'square', f0: 520, f1: 300, dur: 0.02, vol: 0.014 });
        else if (onCorpse) blip({ type: 'sine', f0: 150, f1: 90, dur: 0.04, vol: 0.02 });
        else if (onWater) blip({ type: 'sine', f0: 640, f1: 260, dur: 0.05, vol: 0.03, out: echoIn });
        else blip({ type: 'square', f0: 460, dur: 0.02, vol: 0.018 });
      } else if (lvl === 3) {
        // corrida: bota batendo + eco a preencher o corredor vazio — e no
        // acervo, o osso FRATURA e a carne ESBORRACHA alto (o ruído
        // mecânico nasce já no WASM: correr nesses tiles entrega você)
        if (onBone) {
          // craque duplo: a costela cede e rola
          blip({ type: 'square', f0: 700, f1: 200, dur: 0.04, vol: 0.13, out: echoIn });
          noiseBurst({ dur: 0.05, vol: 0.11, f: 2800, q: 2.5, out: echoIn });
          noiseBurst({ dur: 0.04, vol: 0.07, f: 2200 + Math.random() * 500, q: 3, delay: 0.07, out: echoIn });
        } else if (onCorpse) {
          // mush molhado: a massa cede, o grude estopa e escorre
          blip({ type: 'sine', f0: 300, f1: 50, dur: 0.12, vol: 0.13, out: echoIn });
          noiseBurst({ dur: 0.12, vol: 0.11, f: 480, q: 0.8, out: echoIn });
          noiseBurst({ dur: 0.08, vol: 0.08, f: 320, q: 0.9, delay: 0.06, out: echoIn });
        } else if (onWater) {
          noiseBurst({ dur: 0.12, vol: 0.12, f: 1100, q: 1.1, out: echoIn });
          blip({ type: 'sine', f0: 820, f1: 180, dur: 0.12, vol: 0.1, out: echoIn });
        } else {
          blip({ type: 'square', f0: 520, dur: 0.05, vol: 0.12, out: echoIn });
          blip({ type: 'sine', f0: 120, f1: 70, dur: 0.1, vol: 0.11 });
        }
      } else {
        // andar: clique seco, bem discreto (respingo curto na água;
        // no acervo, o craque miudo e o grude molhado — sem exagero)
        if (onBone) {
          blip({ type: 'square', f0: 620, f1: 260, dur: 0.03, vol: 0.055, out: echoIn });
          noiseBurst({ dur: 0.03, vol: 0.04, f: 2500 + Math.random() * 500, q: 3 });
        } else if (onCorpse) {
          blip({ type: 'sine', f0: 230, f1: 60, dur: 0.09, vol: 0.07 });
          noiseBurst({ dur: 0.09, vol: 0.055, f: 430, q: 1.0 });
        } else if (onWater) {
          noiseBurst({ dur: 0.06, vol: 0.055, f: 1500, q: 1.4 });
          blip({ type: 'sine', f0: 760, f1: 300, dur: 0.05, vol: 0.055 });
        } else {
          blip({ type: 'square', f0: 700, dur: 0.03, vol: 0.045 });
        }
      }
      break;
    }
    case 2: // você abriu uma porta: rangido de madeira
      blip({ type: 'sawtooth', f0: 190, f1: 110, dur: 0.22, vol: 0.14 });
      noiseBurst({ dur: 0.12, vol: 0.05, f: 900, q: 3 });
      break;
    case 3: // descendo
      blip({ type: 'square', f0: 420, dur: 0.1, vol: 0.12 });
      blip({ type: 'square', f0: 300, dur: 0.1, vol: 0.12, delay: 0.1 });
      blip({ type: 'square', f0: 210, dur: 0.16, vol: 0.12, delay: 0.2 });
      break;
    case 4: // subindo
      blip({ type: 'square', f0: 210, dur: 0.1, vol: 0.12 });
      blip({ type: 'square', f0: 330, dur: 0.1, vol: 0.12, delay: 0.1 });
      blip({ type: 'square', f0: 460, dur: 0.16, vol: 0.12, delay: 0.2 });
      break;
    case 5: // ELA TE VIU: stinger rasgado
      blip({ type: 'sawtooth', f0: 950, f1: 130, dur: 0.4, vol: 0.3 });
      blip({ type: 'sawtooth', f0: 955, f1: 127, dur: 0.4, vol: 0.2, delay: 0.03 });
      noiseBurst({ dur: 0.18, vol: 0.12, f: 2400, q: 1.5 });
      break;
    case 6: // a coroa e sua: sino feio, duplo
      blip({ type: 'sine', f0: 1174, dur: 0.5, vol: 0.16 });
      blip({ type: 'sine', f0: 1760, dur: 0.6, vol: 0.11, delay: 0.07 });
      blip({ type: 'triangle', f0: 175, f1: 160, dur: 0.5, vol: 0.18, delay: 0.05 });
      break;
    case 7: // morte: baque grave + estática
      blip({ type: 'sine', f0: 110, f1: 28, dur: 0.9, vol: 0.45 });
      noiseBurst({ dur: 0.5, vol: 0.2, f: 300, q: 0.7, delay: 0.05 });
      break;
    case 8: // vencer: arpejo de fuga
      [523, 659, 784, 1047].forEach((f, i) =>
        blip({ type: 'square', f0: f, dur: 0.16, vol: 0.13, delay: i * 0.12 }));
      break;
    case 10: // ela ouviu algo: 'toc' surdo longe
      blip({ type: 'square', f0: 180, f1: 120, dur: 0.14, vol: 0.16, pan });
      break;
    case 11: // ela perdeu você: expiração de alívio
      blip({ type: 'triangle', f0: 320, f1: 150, dur: 0.35, vol: 0.09 });
      break;
    case 12: // sibilância distante: chiado filtrado panlado
      noiseBurst({ dur: 0.7, vol: 0.07, f: 3200, q: 4, pan });
      break;
    case 13: // A BESTA rasgou uma porta: madeira crocante
      noiseBurst({ dur: 0.25, vol: 0.14, f: 700, q: 1.2, pan });
      blip({ type: 'sine', f0: 90, f1: 60, dur: 0.2, vol: 0.2, delay: 0.05, pan });
      break;
    case 14: // escamas visíveis: arrasto grave de pedra (centro)
      bodyRumble(0);
      break;
    case 15: // escamas à esquerda
      bodyRumble(-0.8);
      break;
    case 16: // escamas à direita
      bodyRumble(0.8);
      break;
    case 17: // ofego: o fôlego dos esforços inclementes
      noiseBurst({ dur: 0.09, vol: 0.055, f: 480, q: 1.3 });
      noiseBurst({ dur: 0.08, vol: 0.04, f: 640, q: 1.5, delay: 0.13 });
      break;
    case 18: { // EV_WHISPER: bafarra da mente — sussurro sem fonte, pan sorteado
      const ph = (Math.random() - 0.5) * 1.4;
      noiseBurst({ dur: 0.45, vol: 0.055, f: 760 + Math.random() * 240, q: 7, pan: ph });
      blip({ type: 'triangle', f0: 590 + Math.random() * 130, f1: 170, dur: 0.35, vol: 0.035, pan: ph });
      break;
    }
    case 19: { // EV_WHELP: soluço involuntário — o corpo trai o medo
      noiseBurst({ dur: 0.12, vol: 0.05, f: 420, q: 2.2 });
      blip({ type: 'sine', f0: 165, f1: 105, dur: 0.12, vol: 0.05 });
      break;
    }
    case 20: // EV_VANISH: alucinação evaporou de perto — "exalação" invertida
      blip({ type: 'sine', f0: 180, f1: 540, dur: 0.26, vol: 0.075 });
      noiseBurst({ dur: 0.2, vol: 0.03, f: 1600, q: 3, delay: 0.04 });
      break;
    case 21: { // EV_VANISH_C: a coroa mentiu — sino de sobreposição dissonante
      blip({ type: 'sine', f0: 1174, dur: 0.34, vol: 0.1 });
      blip({ type: 'sine', f0: 1108, dur: 0.45, vol: 0.1, delay: 0.02 }); // batimento áspero
      blip({ type: 'sine', f0: 87, f1: 62, dur: 0.4, vol: 0.12, delay: 0.05 });
      break;
    }
    case 22: { // EV_SIBILO: o sopro DE PERTO — decisão no RT (Rust), som aqui
      // o RT já decidiu QUANDO ela sopra e se cala de propósito; daqui
      // nasce só a voz: vol/pan/brilho pela proximidade
      const dx = stats[5] - stats[3];
      const dy = stats[6] - stats[4];
      const dist = Math.max(Math.abs(dx), Math.abs(dy));
      const closeness = Math.max(0, Math.min(1, 1 - dist / 7));
      const vol = 0.05 + closeness * 0.16;
      const pan = Math.max(-1, Math.min(1, dx / 6));
      const bright = 3400 + closeness * 2200; // perto = "ssssss" mais agudo e rasante
      // o "ssssss" mesmo: dois sopros emendados — prato de ~2.3s que quase encosta
      // no próximo (de perto soa CONTÍNUO; é o gap dela que te esquenta a nuca)
      noiseBurst({ dur: 1.1, vol, f: bright, q: 1.0, pan });
      noiseBurst({ dur: 1.2, vol: vol * 0.85, f: bright * 1.05, q: 1.0, delay: 0.9, pan });
      // a língua no fim do sopro: ponta "sss" rarefeita e aguda, a boca fechando
      noiseBurst({ dur: 0.7, vol: vol * 0.65, f: bright * 1.7, q: 5, delay: 1.6, pan });
      break;
    }
    case 23: // EV_SHARD: o achado — açoite frio do metal antigo, dissonante e curto
      blip({ type: 'sine', f0: 2620, f1: 1540, dur: 0.16, vol: 0.1 });
      noiseBurst({ dur: 0.06, vol: 0.05, f: 4300, q: 6 });
      break;
    case 24: { // EV_HEART: um pulso do SEU coração — intervalo decidido no RT
      // (heart_tick, pela distância até ela); daqui nasce só o lub-dub.
      // CONTÍNUO no RT: nunca mais devagar que ~1.7s (teto de 12 ticks) —
      // o pulso é batida DE FRENTE do vento, o despertador do castelo.
      // O PEITO É O SOM DO SEU CORPO — NÃO PEDE SUBWOOFER: em laptop o
      // 50-74 Hz fisicamente não sai; o batido que OUVIR EM QUALQUER
      // ALTO-FALANTE mora na banda da pele de tambor (~165-380 Hz — acima
      // do rumble, abaixo do silbo). O sub-senoide fica como tranco para
      // quem tem caixa de verdade. Volume piso 0.13, pico 0.36.
      const dx = stats[5] - stats[3];
      const dy = stats[6] - stats[4];
      const dist = Math.max(Math.abs(dx), Math.abs(dy));
      const closeness = Math.max(0, Math.min(1, 1 - dist / 24));
      const vol = 0.13 + closeness * 0.23;
      const pan = Math.max(-1, Math.min(1, dx / 8));
      const thump = (delay, v) => {
        // a PELE do batido (o que você OUVIR de fato): baque curto de
        // band-noise na banda da pele de tambor — o ataque que nem a
        // rajada grande engole
        noiseBurst({ dur: 0.05, vol: v * 0.55, f: 380 - closeness * 90, q: 1.2, delay, pan });
        // o CORPO do batido: "bomp" em 168 Hz longe (124 colado) com
        // caída até 72 — a massa que carrega o lub-dub acima do drone
        blip({ type: 'square', f0: 168 - closeness * 44, f1: 72, dur: 0.11, vol: v * 0.5, delay, pan });
        // o TRANCO (para caixas com grave): sub-senoide pesando o chão
        blip({ type: 'sine', f0: 74 - closeness * 24, f1: 28, dur: 0.15, vol: v * 0.8, delay, pan });
      };
      thump(0, vol);
      thump(0.11, vol * 0.6);
      break;
    }
    case 25: { // EV_RELIC: o ¢ entra na sacola — o jingle pequeno do metal de ladrão
      blip({ type: 'triangle', f0: 1560, dur: 0.07, vol: 0.07 });
      blip({ type: 'triangle', f0: 2080, dur: 0.09, vol: 0.05, delay: 0.05 });
      noiseBurst({ dur: 0.03, vol: 0.03, f: 5200, q: 5, delay: 0.02 });
      break;
    }
    case 26: { // EV_BAG_FULL: sacola cheia — o pegar FALHA: baque surdo de slot negado
      blip({ type: 'sine', f0: 150, f1: 90, dur: 0.12, vol: 0.09 });
      noiseBurst({ dur: 0.06, vol: 0.04, f: 700, q: 2, delay: 0.03 });
      break;
    }
    case 27: { // EV_HIT: o golpe ACERTA — o estilete rasga: metal curto e agudo
      blip({ type: 'square', f0: 2100, f1: 860, dur: 0.07, vol: 0.09 });
      noiseBurst({ dur: 0.05, vol: 0.06, f: 3600, q: 4, delay: 0.01 });
      break;
    }
    case 28: { // EV_MISS: o golpe erra — só o ar: whoosh curto, o eco que ELA ouve
      noiseBurst({ dur: 0.16, vol: 0.05, f: 620, q: 0.8 });
      blip({ type: 'sine', f0: 260, f1: 140, dur: 0.1, vol: 0.04, delay: 0.02 });
      break;
    }
    case 29: { // EV_ARM: a armadura cede — o metal amortece e rasga: couro + aço
      noiseBurst({ dur: 0.09, vol: 0.07, f: 900, q: 1.2 });
      blip({ type: 'square', f0: 480, f1: 210, dur: 0.12, vol: 0.08, delay: 0.02 });
      break;
    }
    case 30: { // EV_NPDIE: o baque do corpo — peso dobrado no chão, o ofício caiu
      thump(0, 0.13);
      thump(0.09, 0.09);
      break;
    }
    case 31: { // EV_ASSENT: o assentamento — um fôlego longo e um tom baixo que
               // resolve (o OPOSTO do stinger): o devoto ajoelhado morreu, e o
               // castelo inteiro fica mais silencioso por isso
      noiseBurst({ dur: 0.75, vol: 0.045, f: 480, q: 0.6 });
      blip({ type: 'sine', f0: 108, f1: 54, dur: 1.5, vol: 0.09, delay: 0.06 });
      blip({ type: 'sine', f0: 54, f1: 40, dur: 1.1, vol: 0.05, delay: 0.2 });
      break;
    }
    case 32: { // EV_EXAM: o exame abre — o pálido acorda sem susto: um vidro
               // fino e uma respiração de papel (a lore não é pensamento)
      blip({ type: 'triangle', f0: 980, f1: 1320, dur: 0.22, vol: 0.045 });
      blip({ type: 'sine', f0: 1960, dur: 0.4, vol: 0.02, delay: 0.03 });
      noiseBurst({ dur: 0.18, vol: 0.022, f: 5200, q: 8, delay: 0.02 });
      break;
    }
    case 33: { // EV_PAGE: a página virou — papel seco/ pedra raspando, curto
      noiseBurst({ dur: 0.06, vol: 0.03, f: 2600, q: 2.2 });
      blip({ type: 'triangle', f0: 1380, f1: 1200, dur: 0.045, vol: 0.018 });
      break;
    }
    case 34: { // EV_DIG: a pá na terra — o "toc" seco do ferro entrando no barro
      noiseBurst({ dur: 0.07, vol: 0.06, f: 380, q: 1.5 });
      blip({ type: 'sine', f0: 190, f1: 120, dur: 0.06, vol: 0.05, delay: 0.01 });
      break;
    }
    case 35: { // EV_PLATE: a passada de couraça — o peso da placa range no passo
      thump(0, 0.055);
      noiseBurst({ dur: 0.05, vol: 0.03, f: 1400, q: 6, delay: 0.015 });
      break;
    }
    case 36: { // EV_BELL: o sino da procissão — litúrgico e triste, dois parciais dissonantes
      blip({ type: 'sine', f0: 620, dur: 0.9, vol: 0.05 });
      blip({ type: 'sine', f0: 930, dur: 0.7, vol: 0.03, delay: 0.02 });
      blip({ type: 'sine', f0: 1240, dur: 0.4, vol: 0.02, delay: 0.05 });
      break;
    }
    case 37: { // EV_SHRIEK: o grito de fuga — agudo rasgado que cai, o pânico alheio
      noiseBurst({ dur: 0.22, vol: 0.07, f: 2600, q: 2.5 });
      blip({ type: 'sawtooth', f0: 1450, f1: 640, dur: 0.24, vol: 0.06, delay: 0.01 });
      break;
    }
    case 38: { // EV_PING: o material chia — a sua posição exata foi entregue a ela
      // (fase 7). Curto, frio e metálico: o chiado não é seu, é da peça. O
      // coração galopa no mesmo tick (o peito acelera junto com o traidor).
      blip({ type: 'sine', f0: 2480, f1: 1660, dur: 0.1, vol: 0.06 });
      noiseBurst({ dur: 0.05, vol: 0.035, f: 6400, q: 8, delay: 0.01 });
      blip({ type: 'triangle', f0: 430, f1: 180, dur: 0.28, vol: 0.035, delay: 0.04 });
      break;
    }
  }
}

// arrastar de escamas sobre pedra: ruído filtrado grave + sub-sine que afunda
function bodyRumble(pan) {
  noiseBurst({ dur: 0.55, vol: 0.11, f: 160, q: 0.8, pan });
  noiseBurst({ dur: 0.3, vol: 0.05, f: 420, q: 1.6, pan, delay: 0.08 });
  blip({ type: 'sine', f0: 65, f1: 40, dur: 0.5, vol: 0.16, pan });
}

// ============================================================
// input
// ============================================================
let held = new Set();
let lastDir = 0;

const KEYMAP = {
  ArrowUp: IN_UP, KeyW: IN_UP,
  ArrowDown: IN_DOWN, KeyS: IN_DOWN,
  ArrowLeft: IN_LEFT, KeyA: IN_LEFT,
  ArrowRight: IN_RIGHT, KeyD: IN_RIGHT,
};
// correr = X ou K, SEMPRE — como WASD e setas coexistem: as duas respondem
// em qualquer modo (Ctrl+W fecharia o navegador, por isso não existe W de corrida).
// Shift é passada silenciosa; correr é "você e o eco contra a pedra".
const RUN_CODES = ['KeyX', 'KeyK'];
// golpe = J ou Z, SEMPRE — mesma disciplina das duas de correr: a mão que
// descansa no Z não precisa atravessar o teclado até o J a cada balanço
const ATTACK_CODES = ['KeyJ', 'KeyZ'];
const runHeld = new Set(); // por tecla: soltar uma não derruba a corrida da outra
const attackHeld = new Set(); // idem no golpe: soltar o J não corta o Z segurado

// bits de input das telas de menu (mesmos números do WASM):
// 1 UP, 2 DOWN, 4 LEFT, 8 RIGHT, 16 CONFIRMAR, 64 VOLTAR — e as letras do
// KONAMI: B=32 e A=512. O rastreio do código ↑↑↓↓←→←→B A vive na RT
// (pfb_menu consome os passos certos e abre a ESCOLHA DE ANDAR; o A solto
// nas CONTROLES segue alternando o esquema — comportamento RT)
const MENU_CODES = {
  KeyW: 1, ArrowUp: 1,
  KeyS: 2, ArrowDown: 2,
  KeyA: 512, ArrowLeft: 4,
  KeyD: 8, ArrowRight: 8,
  Enter: 16, Space: 16,
  Escape: 64,
  KeyB: 32,
};

// ---- A ESTANTE (fase 5): o que você extraiu e sobreviveu para contar.
// O localStorage guarda o espelho; o RT recebe no boot e passa a ser a
// verdade da sessão (o confirmar da tela de loadout CONSOME o que saiu
// dela, a extração e a vitória DEVOLVEM com a origem de cada relíquia) —
// e o espelho volta para o navegador a cada mudança dele. Máscaras de
// armas (ids 2..5) e armaduras (1..3) + relíquias por andar de origem
// (nibble k = andar k+1).
const ESTANTE_KEY = 'cob_estante';
function loadEstante() {
  let e = null;
  try { e = JSON.parse(localStorage.getItem(ESTANTE_KEY) || 'null'); } catch (err) {}
  const mW = (e && (e.w | 0)) || 0, mA = (e && (e.a | 0)) || 0;
  const r = e && Array.isArray(e.r) ? e.r : [0, 0, 0, 0, 0, 0, 0, 0];
  let rels = 0;
  for (let k = 0; k < 8; k++) rels |= ((r[k] | 0) & 15) << (k * 4);
  w.pfb_shelf_set(mW & 0b111111, mA & 0b1111, rels);
}
function saveEstante() {
  try {
    const s = new Uint8Array(w.memory.buffer, w.pfb_shelf_ptr(), 16);
    const dv = new DataView(s.buffer, s.byteOffset, 16);
    localStorage.setItem(ESTANTE_KEY, JSON.stringify({
      w: dv.getUint32(0, true) & 0b111111,
      a: dv.getUint32(4, true) & 0b1111,
      r: Array.from(s.slice(8, 16)),
    }));
  } catch (err) {}
}
loadEstante(); // a estante amanhece com o que as runs de antes deixaram

// ---- O CÓDICE (fase 6): o que o ladrão leu não sai dele. ----
// O RT entrega o id lido (STATS[46]/[47]); o JS acumula no localStorage e
// devolve o espelho ao RT no boot — a mesma disciplina da estante (o Rust
// é a verdade da sessão, o navegador é a memória entre sessões). A relíquia
// lida numa run PERDIDA continua no códice: a morte não passa por aqui.
const CODEX_KEY = 'cob_codice';
const CODEX_MASK = 0xfffffe; // bits 1..23 (LORE_COUNT 24; o 0 não é texto)
function loadCodice() {
  let m = 0;
  try { m = (parseInt(localStorage.getItem(CODEX_KEY) || '0', 10) | 0) >>> 0; } catch (err) {}
  codexMask = m & CODEX_MASK;
  w.pfb_codex_set(codexMask);
  // o RT devolve a máscara da SESSÃO: ele liga os bits do próprio ladrão
  // (estilete + roupas) que nascem conhecidos; o HUD lê esta cópia
  codexMask = (w.pfb_codex_get() >>> 0) & CODEX_MASK;
}
function saveCodice() {
  try {
    codexMask = (w.pfb_codex_get() >>> 0) & CODEX_MASK;
    localStorage.setItem(CODEX_KEY, String(codexMask));
  } catch (err) {}
}
loadCodice(); // o título já nasce sabendo o que foi lido antes

// a ESTANTE acabou de abrir: o ENTER que abriu a tela (ou o repeat dele)
// não pode confirmar o loadout sem o jogador ver a estante — a tecla tem
// que ser SOLTA antes do próximo confirmar
let loadoutWaitRelease = false;

function openLoadout() {
  held.clear();
  runHeld.clear();
  attackHeld.clear();
  loadoutWaitRelease = true; // soltar o ENTER que abriu a estante
  w.pfb_loadout_open((Date.now() & 0x7fffffff) | 1); // deterministic xorshift32 seed
}

function menuStep(e) {
  const code = MENU_CODES[e.code];
  if (code === undefined) return false;
  if (stats[0] === 7 && code === 16 && loadoutWaitRelease) {
    e.preventDefault();
    return true; // o ENTER de abertura não escolhe: solte e aperte de novo
  }
  w.pfb_menu(code);
  if (stats[13] === 1) openLoadout(); // menu confirmou "Iniciar": a estante arma o ladrão antes
  forceRedraw();
  e.preventDefault();
  return true;
}

// o castelo acorda no PRIMEIRO gesto de qualquer tipo: tecla, clique ou
// toque. O navegador proíbe som antes de um gesto (a página não pode cantar
// sozinha ao carregar) — então o primeiro gesto possível e a trilha nasce nele
let wakeRetry = null; // o retry do despertar (ver abaixo)
function wakeAudio() {
  try {
    audioOn();
  } catch (e) {
    // o castelo TENTA acordar com som, mas não DEPENDE dele: ambiente onde
    // o AudioContext nem nasce (webview sem áudio, API ausente) não pode
    // matar o gesto aqui — a logo não tem skip e o jogador ficaria preso
    // nela para sempre. Segue mudo; o fallback de LOGO_MAX_WAIT entrega a
    // intro sem trilha, que é melhor que jogo inalcançável
    console.warn('[game] o som não acordou:', e);
  }
  if (AC && AC.state !== 'running') {
    AC.resume().catch(() => {});
    // o Chrome às vezes IGNORA o resume feito no mesmo task da criação do
    // contexto (ele fica suspenso até a interação seguinte — a trilha nasce
    // muda e só "acorda" na 2a tecla, intermitente). A ativação do usuário
    // fica GRUDADA na página depois do primeiro gesto (sticky activation),
    // então o retry curto abre o contexto sozinho, sem esperar o jogador
    // tocar de novo
    if (!wakeRetry) {
      let tries = 0;
      wakeRetry = setInterval(() => {
        if (!AC || AC.state === 'running' || ++tries > 40) {
          clearInterval(wakeRetry);
          wakeRetry = null;
          return;
        }
        AC.resume().catch(() => {});
      }, 250);
    }
  }
  if (logoActive) {
    // na logo: a trilha da abertura nasce NO PRIMEIRO GESTO — a música já
    // está tocando ANTES da intro começar (id === current adiante não
    // recomeça: ela atravessa logo → cutscene sem costura). O GESTO marca
    // logoWoken mesmo se o áudio falhar: a entrega não pode depender do som
    logoWoken = true;
    logoWokenAt = performance.now();
    setMusic('abertura');
  } else if (!cutActive) setAmbience(); // menus/jogo: trilha pela troca de andar
  else setMusic('abertura'); // na cutscene: a trilha da abertura nasce no MESMO gesto que acorda o castelo (id === current sem force: repetir tecla não recomeça)
}

window.addEventListener('keydown', (e) => {
  wakeAudio();
  // tela da logo: tecla nenhuma age — o primeiro gesto só desperta o som;
  // a trilha conta o próprio tempo (LOGO_HOLD) e entrega à intro sozinha
  if (logoActive) {
    e.preventDefault();
    return;
  }
  // cutscene: enter/espaço avançam o texto, esc pula tudo (antes do
  // menuStep, senão a tecla vaza pro menu que está por baixo) — sempre
  // depois da graça: no primeiro segundo, tecla nenhuma faz nada
  if (cutActive) {
    if (cutSkipReady(performance.now())) {
      if (e.code === 'Enter' || e.code === 'Space') cutAdvance(performance.now());
      else if (e.code === 'Escape') endCutscene();
    }
    e.preventDefault();
    return;
  }
  // telas de menu (titulo 0, controles 4, escolha 5, loadout 7, CODICE 8 e o
  // MODO DEBUG 9): as teclas vao direto pro WASM — nas CONTROLES, o próprio RT
  // rastreia o KONAMI (B/A são bits de menu); no loadout/debug, o A muda a
  // escolha junto
  if (stats[0] === 0 || stats[0] === 4 || stats[0] === 5 || stats[0] === 7 || stats[0] === 8 || stats[0] === 9) {
    if (menuStep(e)) return;
  }
  // morte: ENTER volta ao TÍTULO (fase 2: a run queimou — loadout e sacola
  // vão com os ossos; o extraído persiste na estante da fase 5)
  if (stats[0] === 2 && e.code === 'Enter') { w.pfb_menu(16); forceRedraw(); e.preventDefault(); return; }
  // vitória/extração: ENTER abre o loadout — "OUTRO DESTINO" nasce da
  // estante que o desfecho acabou de alimentar (o RT já absorveu: as
  // relíquias da sacola voltaram com a origem, a peça de drop entrou)
  if ((stats[0] === 3 || stats[0] === 6) && e.code === 'Enter') {
    openLoadout();
    forceRedraw();
    e.preventDefault();
    return;
  }
  const bit = KEYMAP[e.code];
  if (bit !== undefined) { held.add(bit); lastDir = bit; e.preventDefault(); return; }
  if (e.code === 'Space') { held.add(IN_WAIT); e.preventDefault(); return; }
  if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') { held.add(IN_SNEAK); return; }
  if (RUN_CODES.includes(e.code)) { runHeld.add(e.code); e.preventDefault(); return; }
  // golpe (fase 2): J ou Z segurado balança no ritmo do cooldown (a RT decide)
  if (ATTACK_CODES.includes(e.code)) { attackHeld.add(e.code); e.preventDefault(); return; }
});
window.addEventListener('pointerdown', wakeAudio); // o clique que foca a página também acorda o castelo
window.addEventListener('keyup', (e) => {
  // soltar o confirmar libera o ENTER da estante (o de abertura não escolhe)
  if (e.code === 'Enter' || e.code === 'Space') loadoutWaitRelease = false;
  const bit = KEYMAP[e.code];
  if (bit !== undefined) { held.delete(bit); return; }
  if (e.code === 'Space') held.delete(IN_WAIT);
  if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') held.delete(IN_SNEAK);
  if (RUN_CODES.includes(e.code)) runHeld.delete(e.code);
  if (ATTACK_CODES.includes(e.code)) attackHeld.delete(e.code);
});

function inputBits() {
  let b = 0;
  if (held.has(IN_UP)) b = IN_UP;
  else if (held.has(IN_DOWN)) b = IN_DOWN;
  else if (held.has(IN_LEFT)) b = IN_LEFT;
  else if (held.has(IN_RIGHT)) b = IN_RIGHT;
  else if (held.has(IN_WAIT)) b = IN_WAIT;
  if (held.has(IN_SNEAK)) b |= IN_SNEAK;
  if (runHeld.size > 0) b |= IN_RUN; // X e/ou K: um solto, o outro segue correndo
  if (attackHeld.size > 0) b |= IN_ATTACK; // J e/ou Z: o golpe (bit 128)
  return b;
}

// ============================================================
// tela da logo: o cartão de entrada, antes da pedra
// ============================================================
// Também apresentação pura — o WASM não sabe que ela existe (mesma decisão
// da cutscene: sem estado novo no RT, sem ABI, sem smoke). Nasce ATIVA no
// boot: fundo preto, a marca VHB no centro e nada mais. O primeiro gesto
// (tecla/clique/toque) acorda o AudioContext — exigência dos navegadores —
// e a TRILHA DA ABERTURA nasce já AQUI: a música não espera a intro. Passado
// LOGO_HOLD ms de trilha soando DE VERDADE (AC.state === 'running'), a logo
// entrega a tela para a cutscene sem reiniciar a música (setMusic com o
// mesmo id não recomeça — o maestro deixa a mesma corrente viva).
const LOGO_ART = [
  '\\  |  |¯)',
  ' \\ |--|-',
  '  \\|  |_)',
];
const LOGO_FADE_IN = 1400; // a marca acorda do preto
const LOGO_HOLD = 3400;    // música tocando na logo antes de entregar à intro
                           // (o rasgo precisa caber dentro dele: o clique
                           // rápido também merece ver o sinal soltar)
const LOGO_COLOR = '#ffb000';
const LOGO_DIM = '#8a5f00';
// o glitch suave da marca: raro, curto e FORA do metrônomo (a régua
// irregular do glue — nada de intervalo fixo). Só a MARCA sofre a
// interferência: o convite é texto de sistema e fica de fora
const LOGO_GLITCH_EVERY_MIN = 3800; // respiro entre glitches
const LOGO_GLITCH_EVERY_MAX = 9500;
const LOGO_GLITCH_DUR_MIN = 160;    // duração do rasgo
const LOGO_GLITCH_DUR_MAX = 420;
const LOGO_MAX_WAIT = 12000;        // gesto sem 'running' depois disso (o
                                    // retry do despertar desiste em 10s):
                                    // entrega a intro MUDA — splash eterna
                                    // é pior que intro sem música

let logoActive = true;  // o cartão vem antes de tudo
let logoT0 = 0;         // performance.now() do primeiro frame da logo
let logoWoken = false;  // o primeiro gesto já saiu (COM ou SEM som: o
                        // despertar do áudio não pode sequestrar o cartão)
let logoWokenAt = 0;    // quando o gesto saiu (base do fallback)
let logoMusicAt = 0;    // quando a trilha começou a soar de verdade
let logoGlitchUntil = -1; // agora < until: o sinal está rasgando
let logoGlitchNext = 0;   // 0 = ainda não agendou (só depois de assentar)

function endLogo() {
  logoActive = false;
  cutActive = true;
  cutStarted = false; // o relógio da pedra nasce no primeiro frame DELA
  forceRedraw();
}

function logoFrame(nowMs) {
  if (!logoT0) logoT0 = nowMs;
  const t = nowMs - logoT0;
  ctx.fillStyle = '#050200';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // a marca VHB, centrada: acende do preto no ritmo do fade, com halo ambar.
  // Célula a célula num GRID PRÓPRIO (advance real da fonte, medido uma vez,
  // cada glifo na sua coluna): centrar linha a linha com textAlign='center'
  // fazia cada linha flutuar pelo próprio comprimento e as colunas do
  // desenho — as barras do H, o V, o bojo do B — não casavam entre linhas
  const alpha = Math.min(1, t / LOGO_FADE_IN);
  const lh = 56; // entrelinha da marca (fonte 46px monospace)
  const cy = canvas.height / 2 - lh; // centro vertical do bloco de 3 linhas
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.textAlign = 'left';
  ctx.font = 'bold 46px monospace';
  const adv = ctx.measureText('M').width; // a coluna do grid é o advance REAL
  const startX = Math.round(canvas.width / 2 - (LOGO_ART[0].length * adv) / 2);

  // ---- o estado do glitch suave: logo depois da marca assentar (o
  // fade-in não nasce quebrado e o clique rápido AINDA pega o rasgo — o
  // primeiro vem no assentar, não minutos depois); os próximos voltam ao
  // respiro sorteado, nunca o mesmo intervalo duas vezes
  const settled = t > LOGO_FADE_IN + 200;
  if (settled && !logoGlitchNext) {
    logoGlitchNext = nowMs + 100 + Math.random() * 600;
  }
  if (settled && nowMs >= logoGlitchNext) {
    logoGlitchUntil = nowMs + LOGO_GLITCH_DUR_MIN
      + Math.random() * (LOGO_GLITCH_DUR_MAX - LOGO_GLITCH_DUR_MIN);
    logoGlitchNext = nowMs + LOGO_GLITCH_EVERY_MIN
      + Math.random() * (LOGO_GLITCH_EVERY_MAX - LOGO_GLITCH_EVERY_MIN);
  }
  const gOn = nowMs < logoGlitchUntil;

  ctx.shadowColor = 'rgba(255,176,0,0.55)';
  ctx.shadowBlur = 18;
  ctx.fillStyle = LOGO_COLOR;
  if (gOn) ctx.globalAlpha = alpha * 0.82; // o sinal afrouxa um pouco no rasgo
  // o FANTASMA permanente do CRT: aberração cromática vermelho/azul SEMPRE
  // viva, bem suave — o âmbar nunca fica sozinho no vidro (o desgaste
  // deriva devagar, sem metrônomo); no rasgo ela engorda e desloca mais
  const wob = Math.sin(nowMs * 0.0013) * 0.6; // deriva lenta do desgaste
  const gox = gOn ? 2 : 1;                    // deslocamento do ghost
  const gcA = gOn ? 0.30 : 0.10;              // azul (ciano)
  const grA = gOn ? 0.26 : 0.09;              // vermelho
  for (let i = 0; i < LOGO_ART.length; i++) {
    const line = LOGO_ART[i];
    const y = cy + i * lh;
    for (let j = 0; j < line.length; j++) {
      const ch = line[j];
      if (ch === ' ') continue; // vazio: o fundo já está lavado
      const x = startX + Math.round(j * adv);
      ctx.shadowBlur = 0;
      ctx.globalCompositeOperation = 'lighter';
      ctx.fillStyle = `rgba(0,255,204,${gcA})`;
      ctx.fillText(ch, x - gox, y + wob);
      ctx.fillStyle = `rgba(255,0,0,${grA})`;
      ctx.fillText(ch, x + gox, y - wob);
      ctx.globalCompositeOperation = 'source-over';
      ctx.shadowBlur = 18;
      ctx.fillStyle = LOGO_COLOR;
      ctx.fillText(ch, x, y);
    }
  }
  ctx.shadowBlur = 0;

  // fatias horizontais CONTIDAS na caixa da marca: o rasgo é dela, nada do
  // resto da tela entra — o convite embaixo fica intacto. Cópia opaca
  // (globalAlpha 1): o deslocamento rasga de verdade, não esfumaça
  if (gOn) {
    const bx = Math.max(0, startX - 26);
    const bw = Math.min(canvas.width - bx, LOGO_ART[0].length * adv + 52);
    const by = Math.max(0, cy - 28);
    const bh = LOGO_ART.length * lh + 56;
    ctx.globalAlpha = 1;
    for (let i = 0; i < 3; i++) {
      const yy = Math.min(by + Math.random() * bh, by + bh - 18);
      const hh = 4 + Math.random() * 14;
      const dx = (Math.random() - 0.5) * 20;
      ctx.drawImage(canvas, bx, yy, bw, hh, bx + dx, yy, bw, hh);
    }
    ctx.globalAlpha = alpha; // o frame seguinte nasce limpo do afrouxamento
  }
  ctx.font = 'bold 15px monospace';
  // o convite: só depois da marca assentar — o clique de foco da aba não
  // vê convite nenhum no primeiro segundo
  if (t > LOGO_FADE_IN + 300) {
    ctx.fillStyle = LOGO_DIM;
    ctx.globalAlpha = alpha * (0.55 + 0.45 * Math.sin(nowMs * 0.004));
    ctx.textAlign = 'center';
    ctx.fillText('pressione qualquer tecla', canvas.width / 2, cy + LOGO_ART.length * lh + 44);
  }
  ctx.restore();
}

// ============================================================
// cutscene de abertura: a porta antes do título
// ============================================================
// Só apresentação — o WASM não sabe que ela existe (decisão no
// ARCHITECTURE.md). Roda ANTES do título: stats[0]===0 o tempo
// todo, e o frame() desenha a cutscene por cima do menu adormecido.
// A TRILHA DA ABERTURA mora em web/music/track-abertura.js (referência:
// Cimerion & Oublieth, "Arcanes" — Ré menor como o título, que ela
// ensaia) e nasce quando o som acorda no meio dela (primeiro gesto:
// exigência dos navegadores); a trilha do título entra em endCutscene,
// e o maestro faz a passagem no fade.
//
// O texto vive numa CAIXA DE DIÁLOGO estilo RPG (borda ambar, 3
// linhas datilografadas sobre as rows 23..31): ENTER/espaço avançam
// o texto (revela a página; na próxima tecla, vira a cena) e ESC
// pula a cutscene inteira — todos depois da graça.
const CUT_AREA_H = 22;     // linhas de arte; rows 23..31 são a caixa de texto
const CUT_BOX_TOP = 23;    // primeira row da caixa
const CUT_BOX_BOTTOM = 31; // última row da caixa (borda inferior)
const CUT_FADE_IN = 900;   // a primeira cena acorda do preto
const CUT_FADE_CUT = 450;  // virada entre cenas
const CUT_FADE_END = 700;  // a última cena afunda de volta
const CUT_CPS = 28;        // caracteres/s do texto datilografado
const CUT_TEXT_DELAY = 600; // a página espera a cena assentar antes de falar
const CUT_SKIP_GRACE = 2500; // a pedra exige 2.5s de exibição antes de aceitar
                             // tecla: o clique de foco da aba e o enter reflexo
                             // de "começar" matavam a abertura no primeiro segundo
const CUT_CODA_S = 6.5;      // faltando isso na última cena, o maestro avisa a
                             // trilha e ela executa a coda escrita — a tônica
                             // acha o chão junto com o afundar no breu

let cutActive = false;     // nasce DORMINDO: a logo vem antes (endLogo acorda)
let cutCodaDone = false;   // o aviso de fim já saiu (uma vez só)
let cutScene = 0;
let cutT0 = 0;             // performance.now() do começo da cutscene
let cutSkip = 0;           // soma dos durs das cenas já viradas
let cutStarted = false;
let cutRevealDone = false; // a página corrente já foi revelada inteira
let cutRevealScene = -1;
let cutEyes = null;        // mapa (x,y) -> ms de acendimento da cena de olhos
let cutEyesScene = -1;

function cutLoadEyes(sc) {
  if (!sc.eyes) return null;
  const m = new Map();
  for (const [x, y, t] of sc.eyes) m.set(y * CUT_W + x, t);
  return m;
}

function endCutscene() {
  cutActive = false;
  cutEyes = null;
  forceRedraw();
  setAmbience(); // a trilha do título entra no fim e a da abertura morre no fade (se o AC já acordou)
}

// o skip só vale depois da graça: antes disso, tecla/clique não faz
// nada (só acordam o som) — a abertura é inpulável no nascer do dia
function cutSkipReady(nowMs) {
  return cutStarted && nowMs - cutT0 >= CUT_SKIP_GRACE;
}

// ENTER/espaço na caixa de diálogo: revela a página inteira; na
// tecla seguinte, vira a cena (ou encerra, na última)
function cutAdvance(nowMs) {
  if (!cutSkipReady(nowMs)) return;
  if (!cutRevealDone) { cutRevealDone = true; return; }
  if (cutScene === CUT_SCENES.length - 1) { endCutscene(); return; }
  cutSkip = nowMs - cutT0; // a cena vira COM t=0 (o resto o while consome)
  cutScene++;
}

// o que já acendeu nesta cena (fx declarado em web/cutscene.js)
function cutVisible(sc, x, y, t) {
  switch (sc.fx) {
    case 'dissolve': {
      const h = ((x * 73 + y * 131) % 97) / 97; // ruído determinístico
      return t >= h * 1400;
    }
    case 'up':   return t >= (1 - y / CUT_AREA_H) * 1100; // acende do rio pra cima
    case 'down': return t >= (y / CUT_AREA_H) * 1100;     // desce a muralha
    case 'eyes': {
      // só as células de OLHO são cronometradas; o resto da cena
      // é sempre visível (o ?? Infinity apagava o túnel inteiro)
      const t0 = cutEyes?.get(y * CUT_W + x);
      return t0 === undefined ? true : t >= t0;
    }
    default:     return true;
  }
}

// a nuvem de sombra que passa sobre a planta (cena 1): só escurece,
// nunca ilumina — o mundo morto não tem sol propremente dito
function cutSweepDim(x, t) {
  const cx = (t * 0.0035 * CUT_W) % (CUT_W * 2);
  let d = Math.abs(x - cx);
  if (d > CUT_W) d = CUT_W * 2 - d;
  return d < 7;
}

function cutFrame(nowMs) {
  if (!cutStarted) { cutStarted = true; cutT0 = nowMs; }
  let t = nowMs - cutT0 - cutSkip;
  while (cutScene < CUT_SCENES.length - 1 && t >= CUT_SCENES[cutScene].dur) {
    cutSkip += CUT_SCENES[cutScene].dur;
    cutScene++;
    t = nowMs - cutT0 - cutSkip;
  }
  const sc = CUT_SCENES[cutScene];
  if (cutScene === CUT_SCENES.length - 1 && t >= sc.dur) { endCutscene(); return; }
  if (cutEyesScene !== cutScene) { cutEyes = cutLoadEyes(sc); cutEyesScene = cutScene; }
  if (cutRevealScene !== cutScene) { cutRevealDone = false; cutRevealScene = cutScene; }
  // o fim composto: na última cena, quando faltam CUT_CODA_S segundos, o
  // maestro avisa a trilha (musicCoda) e ela escreve a própria cadência —
  // a tônica acha o chão junto com o fade. Pulo (esc/enter na última
  // página) não tem coda: quem pula abre mão do amanhecer
  if (cutScene === CUT_SCENES.length - 1 && !cutCodaDone && sc.dur - t <= CUT_CODA_S * 1000) {
    cutCodaDone = true;
    musicCoda();
  }

  // a paleta da cutscene veste o colorFor() por um frame (a cena usa
  // os mesmos attrs "vivos": coroa pulsa, água ondula, pálido respira)
  const prevPal = PAL;
  PAL = CUT_PAL;
  ctx.fillStyle = PAL[15];
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.font = 'bold 15px monospace';
  for (let y = 0; y < CUT_AREA_H; y++) {
    const line = sc.art[y] || '';
    for (let x = 0; x < CUT_W; x++) {
      const ch = line.charCodeAt(x);
      if (!(ch > 32)) continue; // vazio/fora: o fundo já está lavado
      if (!cutVisible(sc, x, y, t)) continue;
      let attr = sc.map[String.fromCharCode(ch)] ?? sc.def;
      if (sc.sweep && cutSweepDim(x, t)) attr |= DIM_FLAG;
      ctx.fillStyle = colorFor(ch, attr, nowMs);
      if (CUT_SOLID.has(String.fromCharCode(ch))) {
        // os sólidos pintam a célula INTEIRA: pixel de verdade — o glifo
        // (9px na célula de 12px) rachava a alvenaria em listras
        ctx.fillRect(x * CELL_W, y * CELL_H, CELL_W, CELL_H);
      } else {
        ctx.fillText(String.fromCharCode(ch), x * CELL_W + 1, y * CELL_H + CELL_H / 2 + 1);
      }
    }
  }
  PAL = prevPal;

  // ---- a caixa de diálogo (rows 23..31): borda na régua do título ----
  ctx.fillStyle = CUT_PAL[0];
  ctx.fillRect(0, CUT_BOX_TOP * CELL_H, canvas.width, (CUT_BOX_BOTTOM - CUT_BOX_TOP + 1) * CELL_H);
  ctx.fillStyle = CUT_PAL[1];
  ctx.fillText('+', 1, CUT_BOX_TOP * CELL_H + 14);
  ctx.fillText('+', (CUT_W - 1) * CELL_W + 1, CUT_BOX_TOP * CELL_H + 14);
  ctx.fillText('+', 1, CUT_BOX_BOTTOM * CELL_H + 14);
  ctx.fillText('+', (CUT_W - 1) * CELL_W + 1, CUT_BOX_BOTTOM * CELL_H + 14);
  for (let x = 1; x < CUT_W - 1; x++) {
    ctx.fillText('-', x * CELL_W + 1, CUT_BOX_TOP * CELL_H + 14);
    ctx.fillText('-', x * CELL_W + 1, CUT_BOX_BOTTOM * CELL_H + 14);
  }
  for (let y = CUT_BOX_TOP + 1; y < CUT_BOX_BOTTOM; y++) {
    ctx.fillText('|', 1, y * CELL_H + 14);
    ctx.fillText('|', (CUT_W - 1) * CELL_W + 1, y * CELL_H + 14);
  }

  // ---- o texto datilografado: 3 linhas, orçamento de caracteres ----
  ctx.fillStyle = CUT_PAL[8];
  const page = CUT_TEXT[cutScene] ?? [];
  let budget = cutRevealDone ? Infinity
    : Math.max(0, Math.floor(((t - CUT_TEXT_DELAY) / 1000) * CUT_CPS));
  for (let i = 0; i < page.length; i++) {
    const line = page[i] ?? '';
    const vis = Math.min(line.length, budget);
    if (vis > 0) ctx.fillText(line.slice(0, vis), 24, (25 + i * 2) * CELL_H + 14);
    budget -= vis;
  }
  // a dica de teclas: apagadinha no canto da caixa (só depois da graça)
  if (cutSkipReady(nowMs)) {
    ctx.fillStyle = shade(CUT_PAL[1], 0.95);
    ctx.textAlign = 'right';
    ctx.fillText('enter avança · esc pula', canvas.width - 24, (CUT_BOX_BOTTOM - 1) * CELL_H + 14);
    ctx.textAlign = 'left';
  }

  // fades: acordar da primeira cena, viradas, afundar no fim
  let alpha = 0;
  if (cutScene === 0) alpha = Math.max(alpha, 1 - Math.min(1, t / CUT_FADE_IN));
  const rem = sc.dur - t;
  if (cutScene < CUT_SCENES.length - 1) {
    if (t < CUT_FADE_CUT) alpha = Math.max(alpha, 1 - t / CUT_FADE_CUT);
    if (rem < CUT_FADE_CUT) alpha = Math.max(alpha, 1 - rem / CUT_FADE_CUT);
  } else if (rem < CUT_FADE_END) {
    alpha = 1 - rem / CUT_FADE_END;
  }
  if (alpha > 0.001) {
    ctx.fillStyle = `rgba(5,2,0,${alpha.toFixed(3)})`;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }
}

// ============================================================
// render: diff de grid byte a byte
// ============================================================

// os olhos dela (na tela de título: os únicos '#' com attr 7 sem dim) fecham
// de vez em quando — janelas IRREGULARES dentro de um ciclo longo: uma
// piscada comprida e uma dupla desconfiada, nunca metrônomo. Fechou, ela
// some no escuro (a cor vira o vazio) — e abre de novo quando quer.
function eyesClosed(nowMs) {
  const t = nowMs % 11300;
  return (t >= 9400 && t < 9860)   // a piscada comprida: ela se permite fechar
      || (t >= 4100 && t < 4320)   // a dupla rápida: não confia em você
      || (t >= 4660 && t < 4880);
}

function colorFor(ch, attr, nowMs) {
  const dim = (attr & DIM_FLAG) !== 0;
  const a = attr & 0x7f;
  let col = PAL[a] || PAL[0];
  if (a === GHOST_ATTR) {
    // presença do lado de fora do tempo: o brilho quase DESLIGA — nunca
    // fica sólido. Duas senoidas fora de fase: batimento irregular.
    const p = 0.62 + 0.25 * Math.sin(nowMs * 0.0021) + 0.13 * Math.sin(nowMs * 0.011);
    col = shade(col, Math.max(0.35, Math.min(1.0, p)));
  } else if (a === 5) {
    // a COROA e o FRAGMENTO SOMBRIO brilham forte (a MESMA matéria — attr 5
    // por construção): duas ondas fora de fase, pico ~1.4 (o amarelo
    // sangra até perto do branco) e vale MINIMO 0.6 — nunca apaga. No acervo
    // o '¶' osso é estático e baixo (attr 12): é o contraste que salva §
    // da cama de corpos. A coroa-fantasma desenha com o MESMO attr (o RT
    // menti com a mesma criança): a mentira segue o padrão por construção
    const p = 1.0 + 0.25 * Math.sin(nowMs * 0.0055) + 0.15 * Math.sin(nowMs * 0.0131);
    col = shade(col, p);
  } else if (a === WATER_ATTR) {
    // ondulação lenta de lodo: cada célula corrói o brilho no tempo
    const p = 0.78 + 0.22 * Math.sin(nowMs * 0.0028);
    col = shade(col, p);
  } else if (a >= 18 && a <= 22) {
    // os saqueadores são VIVOS: o corpo respira devagar (0.82..1.0) — um
    // 'c' parado no escuro nunca vira o piso; a oferta respira com eles
    const p = 0.9 + 0.1 * Math.sin(nowMs * 0.0023 + a * 1.7);
    col = shade(col, p);
  } else if (a === THOUGHT_ATTR) {
    // a voz da cabeça: respira devagar e na faixa ALTA (0.78..0.92) —
    // murmura, mas se lê de primeira (o texto foi encurtado para nunca
    // rolar em letreiro; a legibilidade é do texto E do contraste)
    const p = 0.78 + 0.14 * Math.sin(nowMs * 0.0019);
    col = shade(col, p);
  } else if (a === LORE_ATTR) {
    // a lore: um pulso PÁLIDO e mais lento que o pensamento (0.68..0.90) —
    // o objeto lido respira no frio; a página lê sem piscar
    const p = 0.68 + 0.22 * Math.sin(nowMs * 0.0026);
    col = shade(col, p);
  } else if (PULSE_ATTRS.has(a)) {
    // brilho respirando — na tela de título, o '#' com attr 7 é OLHO dela:
    // SEM pulso (o vermelho é firme; a única vida deles é o piscar) —
    // fechou, a cor é o próprio vazio, a célula nasce limpa
    if (stats[0] === 0 && ch === 0x23) {
      if (eyesClosed(nowMs)) col = PAL[15];
    } else {
      const p = 0.75 + 0.25 * Math.sin(nowMs * 0.006);
      col = shade(col, p);
    }
  } else if (a === BLINK_ATTR) {
    if (Math.floor(nowMs / 320) % 2 === 1) col = '#3a1000';
  }
  if (dim) col = shade(col, 0.42);
  return col;
}

function shade(hex, k) {
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  return `rgb(${(r * k) | 0},${(g * k) | 0},${(b * k) | 0})`;
}

// ============================================================
// a serpente: sombra 3D, halo, onda no corpo, tremor, glitch
// ============================================================
const SERPENT_ATTRS = new Set([7, 11]);
let glitchUntil = -1e9;
let prevGlitchOn = false;
let prevSerp = new Map();
let droneUp = false;

function redrawWorldCell(si, wi, nowMs) {
  const x = (si % VW) * CELL_W;
  const y = ((si / VW) | 0) * CELL_H;
  ctx.fillStyle = PAL[15];
  ctx.fillRect(x, y, CELL_W, CELL_H);
  const ch = grid[wi * 2];
  const attr = grid[wi * 2 + 1];
  if (ch !== 0 && ch !== 32) {
    // mesmo halo do loop principal: a coroa/fragmento (real ou fantasma)
    // nunca perde o brilho nem quando a serpente passa ao lado (repasse da
    // vizinhança) — e tile LEMBRADO (DIM) não tem halo: a memória não ilumina
    if ((attr & 0x7f) === 5 && (attr & DIM_FLAG) === 0) {
      ctx.shadowColor = 'rgba(255,224,138,0.6)';
      ctx.shadowBlur = 9;
    }
    ctx.fillStyle = colorFor(ch, attr, nowMs);
    ctx.fillText(String.fromCharCode(ch), x + 1, y + CELL_H / 2 + 1);
    ctx.shadowBlur = 0;
  }
}

// attr de uma célula DO MUNDO (a serpente consulta vizinhança fora da telha)
function worldAttr(wx, wy) {
  if (wx < 0 || wy < 0 || wx >= MWd || wy >= MHd) return 0;
  return grid[(wy * MWd + wx) * 2 + 1];
}

function drawSerpentCell(si, wi, nowMs) {
  const x = (si % VW) * CELL_W;
  const y = ((si / VW) | 0) * CELL_H;
  const wx = wi % MWd, wy = (wi / MWd) | 0;
  const ch = grid[wi * 2];
  const c = String.fromCharCode(ch);
  const isHead = (grid[wi * 2 + 1] & 0x7f) === 7;
  const on = nowMs < glitchUntil;

  // fundo limpo sob e ao redor (o halo vaza pra fora da célula)
  ctx.fillStyle = PAL[15];
  ctx.fillRect(x - 4, y - 4, CELL_W + 8, CELL_H + 8);
  for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
    const nx = wx + dx, ny = wy + dy;
    if (nx < 0 || ny < 0 || nx >= MWd || ny >= MHd) continue;
    if (SERPENT_ATTRS.has(worldAttr(nx, ny))) continue; // o passada da serpente cuida
    const nsi = (ny - camY) * VW + (nx - camX);
    if (nsi < 0 || nsi >= VW * VH) continue;
    redrawWorldCell(nsi, ny * MWd + nx, nowMs);
  }

  // cor: cabeça pulsa quente; corpo tem onda de brilho viajando do pescoço pra cauda
  let col;
  if (isHead) {
    col = shade('#ff2e00', 0.8 + 0.35 * Math.sin(nowMs * 0.009));
  } else {
    const dx = wx - stats[5], dy = wy - stats[6];
    const dist = Math.sqrt(dx * dx + dy * dy);
    const wave = 0.62 + 0.5 * Math.sin(nowMs * 0.005 + dist * 0.55);
    col = shade('#bf1600', Math.min(1.3, wave));
  }

  // sombra deslocada: o peso dela SALTANDO do vidro do CRT
  ctx.fillStyle = 'rgba(20,1,0,0.92)';
  ctx.fillText(c, x + 3, y + CELL_H / 2 + 4);

  // halo vermelho
  ctx.shadowColor = 'rgba(255,26,0,0.9)';
  ctx.shadowBlur = isHead ? (on ? 16 : 11) : (on ? 14 : 8);

  // tremor sub-clínico + ondulação de deslizamento no corpo
  const jx = (Math.random() - 0.5) * (isHead ? 1 : 1.6);
  const wob = isHead ? 0 : Math.sin(nowMs * 0.003 + wx * 0.8) * 1.2;
  ctx.fillStyle = col;
  ctx.fillText(c, x + 1 + jx, y + CELL_H / 2 + 1 + wob);
  ctx.shadowBlur = 0;

  // ghost cromático da cabeça durante o glitch (interferência de sinal)
  if (on && isHead) {
    ctx.fillStyle = 'rgba(0,255,204,0.5)';
    ctx.fillText(c, x - 2, y + CELL_H / 2 + 1);
    ctx.fillStyle = 'rgba(255,0,0,0.45)';
    ctx.fillText(c, x + 4, y + CELL_H / 2 + 1);
  }
}

// fatias horizontais deslocadas: o mundo inteiro "solta" por um instante
function glitchSlices() {
  for (let i = 0; i < 3; i++) {
    const yy = Math.random() * (canvas.height - 26);
    const hh = 6 + Math.random() * 18;
    const dx = (Math.random() - 0.5) * 26;
    ctx.drawImage(canvas, 0, yy, canvas.width, hh, dx, yy, canvas.width, hh);
  }
}

let needsFull = true;
function forceRedraw() { needsFull = true; }

function render(nowMs) {
  const inPlay = stats[0] === 1;
  // ---- câmera + diff: nascem no RT (pfb_diff_ptr). bit0 = remontagem
  // integral (mudou câmera/andar/tela); bitmap = cada célula de TELA cujo
  // [ch,attr] mudou desde o último ack. É o diff byte-a-byte que era do JS.
  MWd = inPlay ? stats[16] : VW;
  MHd = inPlay ? stats[17] : VH;
  camX = inPlay ? diffView[1] : 0;
  camY = inPlay ? diffView[2] : 0;
  if (diffView[0] & 1) needsFull = true;

  const full = needsFull;
  if (full) {
    ctx.fillStyle = PAL[15];
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    needsFull = false;
  }
  const serp = new Map(); // si (tela) -> wi (mundo)
  for (let si = 0; si < VW * VH; si++) {
    const wi = (camY + ((si / VW) | 0)) * MWd + camX + (si % VW);
    const ch = grid[wi * 2];
    const attr = grid[wi * 2 + 1];
    if (inPlay && SERPENT_ATTRS.has(attr & 0x7f)) {
      serp.set(si, wi);
      continue;
    }
    // não mudou (bitmap do Rust zero) e não é attr vivo: nada a pintar.
    // Attr vivo repinta todo frame: a cor respira e não anda no bitmap.
    if (!full && !(diffView[3 + (si >> 3)] & (1 << (si & 7))) && !ANIM_ATTRS.has(attr & 0x7f)) continue;
    const x = (si % VW) * CELL_W;
    const y = ((si / VW) | 0) * CELL_H;
    // limpa célula
    ctx.fillStyle = PAL[15];
    ctx.fillRect(x, y, CELL_W, CELL_H);
    const c = String.fromCharCode(ch);
    if (ch !== 0 && c !== ' ') {
      // a COROA e o FRAGMENTO têm halo próprio (attr 5 real OU fantasma: a
      // mentira brilha igual, e o '¤' guarda da coroa a mesma luz) — o osso
      // '¶' ao redor não tem brilho nenhum: § não se perde.
      // tile LEMBRADO (DIM) não tem halo: a névoa escurece e o glow não
      // vaza além da célula (a memória não ilumina)
      if ((attr & 0x7f) === 5 && (attr & DIM_FLAG) === 0) {
        ctx.shadowColor = 'rgba(255,224,138,0.6)';
        ctx.shadowBlur = 9;
      }
      ctx.fillStyle = colorFor(ch, attr, nowMs);
      ctx.fillText(c, x + 1, y + CELL_H / 2 + 1);
      ctx.shadowBlur = 0;
    }
  }

  // passada da serpente: cada célula desenhada com sombra/halo/onda;
  // células onde ela ESTEVA no frame anterior são limpas e remontadas
  if (serp.size || prevSerp.size) {
    const dirty = new Set([...prevSerp.keys(), ...serp.keys()]);
    const touched = new Set();
    for (const si of dirty) {
      const wi = serp.get(si) ?? prevSerp.get(si);
      const wx = wi % MWd, wy = (wi / MWd) | 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const nx = wx + dx, ny = wy + dy;
        if (nx < 0 || ny < 0 || nx >= MWd || ny >= MHd) continue;
        if (SERPENT_ATTRS.has(worldAttr(nx, ny))) continue;
        const nsi = (ny - camY) * VW + (nx - camX);
        if (nsi < 0 || nsi >= VW * VH) continue;
        touched.add(nsi);
      }
    }
    const scrToWorld = (si) => (camY + ((si / VW) | 0)) * MWd + camX + (si % VW);
    for (const t of touched) {
      if (serp.has(t)) continue;
      redrawWorldCell(t, scrToWorld(t), nowMs);
    }
    for (const [si, wi] of serp) drawSerpentCell(si, wi, nowMs);
  }
  prevSerp = serp;

  // barra de UI: dica contextual na ÚLTIMA LINHA da tela — agora no ESPAÇO
  // QUE SOBRA à direita da placa do HUD inferior. Cabe → alinhado à esquerda
  // (o texto ocupa o restante da linha); não cabe → rola em letreiro
  // contínuo (2 células/s), recomeçando quando o rabo sai da região.
  if (inPlay) {
    const uiY = (VH - 1) * CELL_H;
    const x0 = HUD_X + hudW() + GAP_TEXT, x1 = canvas.width - 4;
    // o chão é repintado TODO frame desde a BORDA ESQUERDA: nenhuma costura
    // sobra — nem o rastro do letreiro (a posição dos glifos muda a cada
    // frame sem "mudar" bytes no diff do Rust), nem o fantasma da msg
    // anterior quando a placa abre/fecha, nem a faixa de MAPA que vazava
    // vazando entre o fim da placa (48) e a região do texto (60) com o x
    // antigo. O que o chão pinta a mais a placa cobre por cima na frame.
    ctx.fillStyle = PAL[15];
    ctx.fillRect(HUD_X, uiY, x1 - HUD_X, CELL_H);
    let msg = '';
    const attrs = [];
    // a dica nasce CENTRALIZADA no buffer (write_ui_center): pular os zeros
    // à esquerda antes de ler — quebrar no byte 0 apagava a barra inteira
    let s0 = 0;
    while (s0 < VW && uirow[s0 * 2] === 0) s0++;
    for (let i = s0; i < VW; i++) {
      const ch = uirow[i * 2];
      if (ch === 0) break;
      msg += String.fromCharCode(ch);
      attrs.push(uirow[i * 2 + 1]);
    }
    if (msg) {
      const region = x1 - x0;
      const wpx = msg.length * CELL_W;
      let ox = 0;
      if (wpx > region) {
        // letreiro: desliza para a esquerda até o rabo + respiro de 2 células
        // saírem, e recomeça — mensagem nenhuma é cortada em silêncio
        const span = wpx - region + CELL_W * 2;
        ox = -((nowMs * 0.024) % span);
      }
      // medo nível 3+: a voz da cabeça TEME junto com o corpo — o pensamento
      // treme no mesmo ritmo da régua do HUD (o que ele diz também perde o chão)
      const vozTreme = stats[19] >= 3;
      ctx.save();
      ctx.beginPath();
      ctx.rect(x0, uiY, region, CELL_H);
      ctx.clip();
      const bx0 = Math.round(x0 + ox);
      for (let k = 0; k < msg.length; k++) {
        const px = bx0 + k * CELL_W;
        if (px > x1 || px + CELL_W < x0) continue;
        let dy = 0;
        if (vozTreme && (attrs[k] & 0x7f) === THOUGHT_ATTR) {
          const j = (Math.floor(nowMs / 110) + k) % 3;
          dy = j === 0 ? -1 : j === 2 ? 1 : 0;
        }
        ctx.fillStyle = colorFor(msg.charCodeAt(k), attrs[k], nowMs);
        ctx.fillText(msg[k], px + 1, uiY + CELL_H / 2 + 1 + dy);
      }
      ctx.restore();
    }
  }

  // glitch: fatias deslocadas por alguns frames; ao terminar, remonta a tela
  const gOn = nowMs < glitchUntil;
  if (gOn && Math.random() < 0.7) glitchSlices();
  if (prevGlitchOn && !gOn) { needsFull = true; }
  prevGlitchOn = gOn;

  // consumido: o Rust zera flags + bitmap — o próximo render marca de novo
  w.pfb_diff_ack();
}

// HUD: medidor de SOM (o "quanto te ouviam agora") + FÔLEGO + MEDO (terceira
// régua: sobe a cada vislumbre, DESCE devagar demais — e piso 4 não existe:
// em 100 você morre antes de ver a barra cheia) + VIDA (quarta régua, a do
// combate entre humanos) + a FAIXA DE CONTADORES (cada moeda com o próprio
// contador, §/¤ com os seus).
// A placa mora no CANTO INFERIOR ESQUERDO, junto da barra de texto, com
// margem própria (2px) — 100% visível dentro do canvas, nada a corta.
// CADA RÉGUA LEVA O RÓTULO dela em 8px (a indicação que faltava: sem saber
// o que a barra mede, ela é só decoração).
function drawHUD() {
  if (stats[0] !== 1) return;
  const now = performance.now();
  const lvl = stats[10];
  const fear = stats[18] || 0;
  const fl = stats[19] || 0;

  // ---- placa: ancorada no canto inferior esquerdo, largura/altura
  // DINÂMICAS (hudW/hudH): sem item ela é compacta; com a coluna, abre ----
  const hh = hudH();
  const hx = HUD_X, hy = canvas.height - hh - HUD_MARGIN;
  const pw = hudW();
  ctx.fillStyle = 'rgba(5,2,0,0.80)';
  ctx.fillRect(hx, hy, pw, hh);
  ctx.strokeStyle = 'rgba(138,95,0,0.6)';
  ctx.lineWidth = 1;
  ctx.strokeRect(hx + 0.5, hy + 0.5, pw - 1, hh - 1);
  // o rótulo da régua: 8px âmbar VIVO, à ESQUERDA da régua dele, alinhado à
  // direita (encosta na régua — o olho lê o nome antes da medida). O
  // save/restore devolve o alinhamento do contexto: o render por células do
  // frame seguinte conta com textAlign 'left' (sem isso, todo glifo do grid
  // era puxado para a esquerda e invadia a célula vizinha)
  const label = (s, y) => {
    ctx.save();
    ctx.font = 'bold 8px monospace';
    ctx.fillStyle = '#ffb000';
    ctx.textAlign = 'right';
    ctx.fillText(s, 34, y);
    ctx.restore();
  };

  // ---- SOM: 3 casas grossas, acende com o nível (o quanto te ouviam AGORA) ----
  const bw = 10, bh = 12, gap = 2, bx = 38, by = hy + 6;
  label('SOM', by + bh / 2);
  for (let k = 0; k < 3; k++) {
    const x = bx + k * (bw + gap);
    // moldura da casa (sempre visível: lê-se o envelope mesmo apagado)
    ctx.strokeStyle = 'rgba(138,95,0,0.70)';
    ctx.strokeRect(x + 0.5, by + 0.5, bw - 1, bh - 1);
    if (k < lvl) {
      // cheia: cor por nível — calar (discreto), andar (âmbar), correr (perigo)
      let col = k === 0 ? '#c98a00' : k === 1 ? '#ffb000' : '#ff5000';
      if (lvl === 3) {
        // fúria: piscada rápida — o nível máximo não passa despercebido
        col = shade(col, 0.55 + 0.45 * Math.sin(now * 0.02));
      }
      ctx.fillStyle = col;
      ctx.fillRect(x + 2, by + 2, bw - 4, bh - 4);
    } else {
      ctx.fillStyle = 'rgba(107,68,0,0.18)';
      ctx.fillRect(x + 2, by + 2, bw - 4, bh - 4);
    }
  }

  // ---- FÔLEGO: régua fina, mesma largura do medidor ----
  const fx = bx, fy = by + bh + 5, fw = bw * 3 + gap * 2;
  label('FOLEGO', fy + 2);
  ctx.fillStyle = 'rgba(107,68,0,0.35)';
  ctx.fillRect(fx, fy, fw, 4);
  ctx.fillStyle = stats[11] < 25 ? '#ff5000' : '#8a5f00';
  ctx.fillRect(fx, fy, Math.max(2, Math.round(fw * stats[11] / 100)), 4);

  // ---- MEDO: régua trêmula — quanto maior o nível, mais a barra VIBRA ----
  const mfy = fy + 11;
  label('MEDO', mfy + 2.5);
  ctx.fillStyle = 'rgba(107,68,0,0.35)';
  ctx.fillRect(fx, mfy, fw, 5);
  if (fear > 0) {
    const FEAR_COL = ['#8a5f00', '#c98a00', '#ff7a00', '#ff2000', '#ff2000'][fl];
    let mcol = FEAR_COL;
    if (fl >= 3) {
      // pânico/colapso: a barra tremula fora de tempo — e desloca ±1px
      mcol = shade(FEAR_COL, 0.6 + 0.4 * Math.sin(now * (fl === 3 ? 0.017 : 0.035)));
    }
    const jx = fl >= 2 ? Math.round((Math.random() - 0.5) * (fl >= 3 ? 3 : 1.2)) : 0;
    const jy = fl >= 3 ? Math.round((Math.random() - 0.5) * 1.4) : 0;
    ctx.fillStyle = mcol;
    ctx.fillRect(fx + jx, mfy + jy, Math.max(2, Math.round(fw * fear / 100)), 5);
  }

  // ---- VIDA: a régua do ladrão (stats[24], 3 = cheia) — sangue na placa:
  // cheia é vermelho calmo; a 1 ela pulsa (o corpo sabe que é a última).
  // Ela NÃO lê esta régua: o toque e o olhar dela não negociam com ela
  const vfy = mfy + 12;
  label('VIDA', vfy + 2.5);
  ctx.fillStyle = 'rgba(107,68,0,0.35)';
  ctx.fillRect(fx, vfy, fw, 5);
  const hpv = stats[24] || 0;
  if (hpv > 0) {
    let vcol = '#bf1600'; // o mesmo vermelho do corpo dela: sangue é sangue
    if (hpv === 1) vcol = shade('#bf1600', 0.6 + 0.4 * Math.sin(now * 0.035));
    ctx.fillStyle = vcol;
    ctx.fillRect(fx, vfy, Math.max(2, Math.round(fw * hpv / 3)), 5);
  }

  // ---- a COLUNA DE CONTADORES (à direita, como sempre foi): cada moeda
  // com o PRÓPRIO contador ----
  // um quadro por tipo de moeda (a COR É a origem: âmbar do tema = moeda
  // do térreo, pálido = insignia de cela, chumbo = cunha, osso claro =
  // botão de osso) com o contador dele no canto; § coroa e ¤ fragmento
  // com os seus quadros (a mesma matéria, brilho vivo do attr 5). Só o
  // que existe: sem item coletado, caixa nenhuma (nada de envelope
  // fantasma). O HUD não mente — STATS[8]/[20]/[30..45] são o espelho
  // honesto da cerca do heart_tick e da sacola.
  const boxes = hudBoxes();
  if (boxes.length) {
    const n = boxes.length;
    const ix = hx + pw - 17; // o quadro (12px) encosta na borda direita com folga de 5
    // a coluna CENTRALIZA na altura da placa (5 quadros não cabem nas 57
    // de sempre — a placa cresce no hudH e os quadros respiram no meio)
    const iy0 = hy + Math.max(5, (hh - (n * 15 - 2)) / 2);
    for (let i = 0; i < n; i++) {
      const b = boxes[i];
      const iy = iy0 + i * 15; // quadro 13 + vão 2
      ctx.strokeStyle = 'rgba(138,95,0,0.70)';
      ctx.strokeRect(ix + 0.5, iy + 0.5, 12, 12);
      ctx.fillStyle = 'rgba(107,68,0,0.18)';
      ctx.fillRect(ix + 2, iy + 2, 9, 9);
      ctx.save();
      ctx.textAlign = 'center';
      ctx.font = 'bold 10px monospace';
      if (b.kind < 0) {
        // §/¤: o brilho vivo da matéria (attr 5 por construção); a arma/
        // armadura lida (fase 6) usa a cor do grupo e o glifo do drop
        ctx.fillStyle = colorFor(b.g, b.a != null ? b.a : 5, now);
        ctx.fillText(String.fromCharCode(b.g), ix + 6.5, iy + 6.5);
      } else {
        ctx.fillStyle = b.kind === 0 ? colorFor(0xA2, 17, now) : shade(COIN_KIND_COL[b.kind], 0.92);
        ctx.fillText('¢', ix + 6, iy + 6);
        // o contador do tipo: canto inferior direito do quadro
        ctx.textAlign = 'right';
        ctx.font = 'bold 7px monospace';
        ctx.fillStyle = 'rgba(5,2,0,0.95)';
        ctx.fillText(String(b.n), ix + 11.5, iy + 11.5);
      }
      ctx.restore();
    }
  }
  ctx.textAlign = 'left'; // o render por células do próximo frame conta com ele
  ctx.font = 'bold 15px monospace'; // restaura: o render por células conta com ele
}

// ============================================================
// os efeitos do medo na PELE (fora do grid: CSS puro)
// ============================================================
// Não é informação do jogo (o RT nunca mente — alucinação nenhuma vaza lógica):
// é o SEU corpo à beira de quebrar. O mundo treme (duas senoides desafinadas,
// nada de tremor uniforme) e a vinheta vermelha fecha nos pulsos do medo.
const wrapEl = document.getElementById('wrap');
const fearv = document.getElementById('fearv');
const wrapBaseTransform = ''; // sempre limpa: nenhum outro transform usa o wrap
function fearScreen(nowMs) {
  let lvl = 0;
  if (stats[0] === 1) lvl = stats[19] || 0;
  if (lvl < 2) { restoreWrapped(); return; }
  const t = nowMs / 1000;
  // duas frequências irreducíveis: o mundo "respira errado" sob o medo
  const tx = Math.sin(t * 41.0) + Math.sin(t * 23.7) * 0.6;
  const ty = Math.cos(t * 33.3) + Math.sin(t * 19.1) * 0.5;
  const amp = lvl >= 3 ? 2.6 : 1.4;
  wrapEl.style.transform = `translate(${(tx * amp).toFixed(1)}px, ${(ty * amp * 0.7).toFixed(1)}px)`;
  // vinheta pulsando no ritmo do pânico (fecha mais rápido em nível alto)
  const beat = Math.sin(t * (lvl >= 3 ? 5.2 : 3.4));
  const base = lvl >= 3 ? 0.30 : 0.12;
  const wave = lvl >= 3 ? 0.10 : 0.06;
  fearv.style.opacity = (base + wave * beat).toFixed(3);
}
function restoreWrapped() {
  if (wrapEl.style.transform) wrapEl.style.transform = wrapBaseTransform;
  if (fearv.style.opacity !== '0') fearv.style.opacity = '0';
}

// ============================================================
// loop principal
// ============================================================
let acc = 0;
let lastT = performance.now();
let lastState = 0;

function frame(nowMs) {
  const dt = nowMs - lastT;
  lastT = nowMs;
  acc += dt;

  // tela da logo: o resto do loop dorme (mesma regra da cutscene). A
  // entrega para a intro só acontece com a trilha soando DE VERDADE
  // (AC.state === 'running'): LOGO_HOLD ms de música no cartão, sem
  // costura — o maestro não recomeça a trilha que já é vigente
  if (logoActive) {
    acc = 0;
    lastState = stats[0];
    safe(() => logoFrame(nowMs), 'logo');
    if (logoWoken) {
      if (AC && AC.state === 'running') {
        if (!logoMusicAt) logoMusicAt = nowMs;
        else if (nowMs - logoMusicAt >= LOGO_HOLD) endLogo();
      } else if (nowMs - logoWokenAt >= LOGO_MAX_WAIT) {
        // gesto sem 'running' de verdade após o teto (o retry do despertar
        // já desistiu): entrega a intro muda — a splash NUNCA é o fim
        endLogo();
      }
    }
    requestAnimationFrame(frame); // SEMPRE re-agenda: 1 erro não congela os controles
    return;
  }

  // cutscene: o resto do loop dorme — sem tick, sem HUD, sem medo;
  // o menu de título fica por baixo, intacto, esperando o fim dela
  if (cutActive) {
    acc = 0;
    lastState = stats[0];
    safe(() => cutFrame(nowMs), 'cutscene'); // closure: o safe chama fn() seco — sem arg
    requestAnimationFrame(frame); // SEMPRE re-agenda: 1 erro não congela os controles
    return;
  }

  const st = stats[0];
  if (st === 1) {
    while (acc >= TICK_MS) {
      acc -= TICK_MS;
      // o tick sempre avança — imóvel também é uma ação (esconderijo)
      w.pfb_step(inputBits());
      safe(drainEvents, 'eventos');
      if (stats[0] !== 1) break;
    }
    safe(() => setAmbience(false), 'ambiente'); // troca de andar => troca de trilha
    safe(droneSwell, 'drone');
  } else {
    acc = 0; // menus: fluxo em tempo real não roda
    safe(droneSwell, 'drone'); // garante que o drone volta ao normal fora do jogo
    if (st !== lastState) {
      safe(drainEvents, 'eventos'); // garantir que eventos finais (morte/vitória) soam
      safe(() => setAmbience(false), 'ambiente'); // morte/vitória: o corpo do ar morre — a coda ('derrota'/'vitoria') fica com a tela
    }
  }
  // o CÓDICE (fase 6): a leitura abre no MEIO da run — o bit novo no RT
  // vai para o localStorage JÁ (o par id/página em STATS[46]/[47] pode até
  // nascer e fechar dentro do mesmo frame; o espelho de bits não perde).
  // Morte e extração não são o gatilho: a lore lida já está guardada.
  const cm = w.pfb_codex_get() >>> 0;
  if (cm !== codexMask) safe(saveCodice, 'codice');
  // a estante fala com o navegador: o RT é a verdade da sessão (o confirmar
  // do loadout CONSOME o que saiu dela, o desfecho sobrevivido DEVOLVE) —
  // o espelho vai para o localStorage nas transições onde ele mudou. O
  // estado lido é o do FIM do frame: a extração/vitória nasce DENTRO do
  // passo (no topo do frame ainda é 1) e o absorve tem que persistir JÁ
  // neste frame — senão recarregar na tela do desfecho perde o saque
  const stEnd = stats[0];
  if (stEnd !== lastState && (stEnd === 1 || stEnd === 3 || stEnd === 6)) safe(saveEstante, 'estante');
  lastState = stEnd;

  safe(() => render(nowMs), 'render');
  safe(() => fearScreen(nowMs), 'tremor do medo');
  safe(drawHUD, 'HUD');
  requestAnimationFrame(frame); // SEMPRE re-agenda: 1 erro não congela os controles
}

// se algo lançar NESTE frame, o loop sobrevive. Sem try/catch, o rAF morre
// e o input morre junto — o pior bug de UX possível (tela congelada é
// indistinguível de jogo quebrado; foi o bug real do HUD, morto em 1 frame).
function safe(fn, label) {
  try {
    fn();
  } catch (err) {
    if (!safe.silenced.has(label)) {
      safe.silenced.add(label);
      console.warn(`[game] ${label} falhou:`, err);
    }
  }
}
safe.silenced = new Set();

function drainEvents() {
  let e;
  const dx = stats[5] - stats[3];
  const dy = stats[6] - stats[4];
  const dist = Math.max(Math.abs(dx), Math.abs(dy));
  const pan = Math.max(-1, Math.min(1, dx / 8));
  while ((e = w.pfb_pop_event()) !== 0) {
    if (e === 5 || (e >= 14 && e <= 16)) glitchUntil = performance.now() + 280; // vislumbre: o sinal "solta"
    // eventos 18+ acontecem DENTRO da sua cabeça: sem pan da posição real
    const mental = e >= 18;
    playEvent(e, mental ? 0 : ((e === 12 || e === 13) ? pan : (e >= 10 && dist > 2 ? pan * 0.6 : 0)));
  }
}

// drone do castelo engordando enquanto o corpo dela enche o seu campo de visão
function droneSwell() {
  if (!AC || !droneNodes) return;
  const up = stats[0] === 1 && stats[9] > 0;
  if (up !== droneUp) {
    droneUp = up;
    droneNodes.gain.setTargetAtTime(up ? 0.045 : 0.028, AC.currentTime, 0.25);
  }
}

// redesenha tudo ao carregar
drainEvents();
forceRedraw();
requestAnimationFrame(frame);
