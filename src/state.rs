//! Estado global: TODAS as `static mut` em endereços estáveis — o layout daqui
//! é contrato documentado no ARCHITECTURE.md (mudou layout = muda doc no mesmo
//! commit).

use crate::*;

// ================= estado global =================

// ---- dimensões do andar atual (runtime): variam por tema. W()/H() (consts.rs) leem. ----
pub(crate) static mut DIMW: usize = W0;
pub(crate) static mut DIMH: usize = H0;

pub(crate) static mut GRID: [u8; N_MAX * 2] = [0; N_MAX * 2];
// STATS: 48 bytes — [18] medo (0..100), [19] nível do medo (0..4), [21] tema
// (índice de paleta JS 0..3), [22] sacola (0..16), [23] MAX_DEPTH da run,
// [24] HP, [25] arma, [26] armadura, [27] cooldown do golpe, [46] id do
// exame (0 = nenhum), [47] página do exame.
// Mudança ADITIVA: os índices [0..21] seguem idênticos; o JS só re-dimensiona
// a view (a janela [22..23] é o contrato da extração — prd-extracao-saqueadores-vida.md fase 1; a
// [24..27] é o da vida e do golpe — prd-extracao-saqueadores-vida.md fase 2; a [30..45] é o da
// ESTANTE — prd-extracao-saqueadores-vida.md fase 5; a [46..47] é a do EXAME — prd-extracao-saqueadores-vida.md fase 6).
pub(crate) static mut STATS: [u8; 48] = [0; 48];
pub(crate) static mut AUD: [u32; 16] = [0; 16];
pub(crate) static mut AUD_H: usize = 0;
pub(crate) static mut AUD_T: usize = 0;

pub(crate) static mut STATE: u8 = ST_TITLE;
pub(crate) static mut DEATH_R: u8 = 0; // motivos de morte REAL: 1 = olhar, 2 = toque
                            // (o medo nunca mata — veja fear_update)
pub(crate) static mut DEPTH: u8 = 1;
pub(crate) static mut CROWN: bool = false;
pub(crate) static mut SHARD: bool = false; // o Fragmento Sombrio: carrega-o e o SEU peito
                                           // pulsa com a distância dela (a coroa também liga)
pub(crate) static mut BAG: u8 = 0;         // a SACOLA: relíquias comuns carregadas (0..BAG_TOTAL;
                                           // cada 2 = passo +1 de raio — o jingle das moedas).
                                           // Morte queima; extração em STATS[22]
pub(crate) static mut MAX_DEPTH: u8 = 1;   // andar mais FUNDO alcançado na run (em STATS[23]):
                                           // o rastro da descida, queimado na morte como todo
                                           // o resto — a estante lista o saque por andar de
                                           // origem na tela de loadout, não o MAX_DEPTH
pub(crate) static mut BAG_O: [u8; BAG_TOTAL] = [0; BAG_TOTAL]; // o andar de ORIGEM de cada
                                               // relíquia da sacola (1..8; 0 = slot
                                               // vazio; STATS[30..45]) — cada tipo
                                               // de moeda tem contador próprio no HUD
                                               // (o contador é POR TEMA de origem:
                                               // moeda/insignia/cunha/osso) e a
                                               // estante lista o saque por origem:
                                               // a moeda do térreo e o botão da
                                               // Bocarra não são o mesmo troféu

// ---- fase 5: a ESTANTE (o que sobrevive entre runs; prd-extracao-saqueadores-vida.md) ----
// O RT guarda a estante da sessão como bytes puros (zero alocação); o JS
// publica o que veio do localStorage no boot e espelha de volta ao sair.
// Layout de SHELF (16 bytes, contrato ABI — mudou layout, muda doc):
//   [0..3]  máscara LE das ARMAS que a estante fornece (bit id = arma
//           extraída de drop e trazida viva; ids 2..5 — mãos e estilete são
//           o próprio ladrão e não moram aqui)
//   [4..7]  máscara LE das ARMADURAS (bit id; ids 1..3 — as roupas de
//           ladrão são o próprio ladrão)
//   [8..15] relíquias guardadas POR ANDAR DE ORIGEM (índice k = andar k+1;
//           teto 15 por andar)
pub(crate) static mut SHELF: [u8; 16] = [0; 16];
// acessores byte-a-byte da estante (o layout acima é contrato): máscaras LE
// e a contagem de relíquias do andar f (1..8)
#[inline] pub(crate) fn shelf_wmask() -> u32 { unsafe { u32::from_le_bytes([SHELF[0], SHELF[1], SHELF[2], SHELF[3]]) } }
#[inline] pub(crate) fn shelf_wmask_set(v: u32) { unsafe { SHELF[0..4].copy_from_slice(&v.to_le_bytes()); } }
#[inline] pub(crate) fn shelf_amask() -> u32 { unsafe { u32::from_le_bytes([SHELF[4], SHELF[5], SHELF[6], SHELF[7]]) } }
#[inline] pub(crate) fn shelf_amask_set(v: u32) { unsafe { SHELF[4..8].copy_from_slice(&v.to_le_bytes()); } }
#[inline] pub(crate) fn shelf_r(floor: usize) -> u8 { unsafe { SHELF[7 + floor] } } // índice k = andar k+1
#[inline] pub(crate) fn shelf_r_set(floor: usize, v: u8) { unsafe { SHELF[7 + floor] = v; } }
// estado da tela de loadout (ST_LOADOUT): campo do cursor (0 arma ·
// 1 armadura · 2 carga), a arma/armadura selecionada (ids) e a carga de
// relíquias que a sacola vai tirar da estante
pub(crate) static mut LO_SEL: u8 = 0;
pub(crate) static mut LO_WPN: u8 = W_STILETTO;
pub(crate) static mut LO_ARM: u8 = AR_THIEF;
pub(crate) static mut LO_BAG: u8 = 0;

// ---- fase 6: relíquias raras, exame e códice (prd-extracao-saqueadores-vida.md) ----
// O EXAME é uma sessão de leitura SEM pausar o tick: o mundo (ela, os
// grupos, o medo) continua enquanto a página está na linha da voz. Não é
// um STATE novo de propósito — game_step retorna cedo fora de ST_PLAY.
pub(crate) static mut EXAM_ON: bool = false; // há uma página na barra?
pub(crate) static mut EXAM_ID: u8 = 0;       // id da lore lida (STATS[46]; 0 = nada)
pub(crate) static mut EXAM_PG: u8 = 0;       // página corrente (STATS[47]; 0-based)
pub(crate) static mut EXAM_T: i32 = 0;       // ticks restantes da página
// A FILA do exame: pegar um '¢'/'!'/']' novo LENDO não pode roubar a rara
// (o tile dela já foi consumido). O que chega fica na fila e abre quando a
// sessão corrente fecha — no máximo 4; cheia, a mais antiga cai.
pub(crate) static mut EXAM_Q: [u8; 4] = [0; 4];
pub(crate) static mut EXAM_QN: usize = 0;
// O CÓDICE é a memória ENTRE RUNS: bits 1..23 dos textos lidos. A verdade
// entre sessões é o localStorage do JS; o RT recebe o espelho no boot
// (pfb_codex_set) e o devolve ao JS a cada leitura (pfb_codex_get) — a
// mesma disciplina da estante. A morte NÃO zera o códice (lore lida numa
// run perdida continua lida); só o navegador decide o que guardar.
pub(crate) static mut CODEX: u32 = 0;
// A RARA por run: até 2 andares sorteados pela seed (RARE_FL; 0 = vazio).
// RARE_TAKEN marca o andar cuja rara já foi lida — voltar ao andar não
// rebrota a mesma cena (o '¢' comum rebrota, o exame não).
pub(crate) static mut RARE_FL: [u8; 2] = [0; 2];
pub(crate) static mut RARE_TAKEN: u8 = 0; // bit (depth-1) do andar já lido
// O OBJETO DA QUEDA por run: até 2 andares sorteados pela seed (STORY_FL;
// 0 = vazio). A mesma régua da rara: a história se junta entre runs, e um
// achado por andar era frequente demais.
pub(crate) static mut STORY_FL: [u8; 2] = [0; 2];
// o cursor da tela do CODICE (1..23; 0 = nenhum texto lido)
pub(crate) static mut CODE_SEL: u8 = 0;

// ---- fase 2: vida e golpe melee (prd-extracao-saqueadores-vida.md) ----
pub(crate) static mut HP: i32 = HP_MAX;     // a vida do ladrão (HP_MAX = cheia): rege só
                                            // o combate entre humanos — ela não lê HP
pub(crate) static mut ATK_CD: i32 = 0;      // cooldown do golpe (ticks restantes)
pub(crate) static mut PD: u8 = 0;           // a direção OLHADA (0↑ 1↓ 2← 3→): virar é
                                            // grátis, o golpe sai nela
pub(crate) static mut WPN: u8 = W_STILETTO; // arma na mão (loadout fixo da fase 2: estilete)
pub(crate) static mut ARM: u8 = AR_THIEF;   // armadura vestida (idem: roupas de ladrão)
// o boneco de treino (dev tool do smoke): o alvo do golpe até a fase 3
// trazer os saqueadores — a mesma mecânica de HP/dano que eles usarão
pub(crate) static mut DUMMY_ON: bool = false;
pub(crate) static mut DUMMY_X: usize = 0;
pub(crate) static mut DUMMY_Y: usize = 0;
pub(crate) static mut DUMMY_HP: i32 = HP_MAX;
pub(crate) static mut DUMMY_DBG: [usize; 4] = [0; 4]; // espelho [on, x, y, hp] (pfb_debug_dummy_ptr)

// ---- fase 3: os saqueadores (prd-extracao-saqueadores-vida.md; canon SAQUEADORES.md) ----
// NPC em byte puro (stride NP_STRIDE): layout documentado no ARCHITECTURE
// [0]on [1]g [2]x [3]y [4]hp [5]st [6]dir [7]cd [8]tg [9]ti [10]tx [11]ty
// [12]wpn [13]arm [14]pair [15]ph [16]ft [17]stun [18]pvx [19]pvy
// [20]off_lo [21]off_hi [22]posto x [23]posto y — o off é o tile da
// oferenda ligada como x | y<<8 (0 = sem; (0,0) é parede, nunca oferta;
// morre com o devoto). O posto é onde a Guarda nasceu (o leash lê daqui).
pub(crate) static mut NPCS: [u8; NPC_MAX * NP_STRIDE] = [0; NPC_MAX * NP_STRIDE];
// drops '!'/'']' no chão: [on, x, y, kind (0 arma · 1 armadura), grupo, folga] —
// o glifo/carro é o tile do MAP, o REGISTRO é a identidade (a cor do grupo É
// a arma/armadura: C+2/C+1)
pub(crate) static mut DROPS: [u8; D_MAX * DR_STRIDE] = [0; D_MAX * DR_STRIDE];
// corpos saqueáveis UMA vez: [on, x, y, grupo, saqueável, folga] — o ¶ do
// acervo que ELA traz não mora aqui: nunca é saqueável
pub(crate) static mut CORPSES: [u8; NC_MAX * NC_STRIDE] = [0; NC_MAX * NC_STRIDE];
// alarme por grupo: 1 = o grupo INTEIRO caça o ladrão (a família dos Cova
// responde ao primeiro golpe; a fé dos Devotos responde ao toque — canon §2)
pub(crate) static mut ALARM: [u8; 4] = [0; 4];
// o DISFARCE da túnica: vestindo-a, os Devotos leem o ladrão como irmão —
// até a fé ser tocada (golpe num devoto ou mão na oferenda): quebra PARA
// SEMPRE na run (run-scoped; a procissão de outro andar é a mesma ordem)
pub(crate) static mut DISF: bool = true;
// stream PRÓPRIA do spawn dos grupos: nenhuma rolagem aqui desanda o rng do
// mundo (mesma disciplina do saque/achado — gen.rs)
pub(crate) static mut R_NPC: u32 = 1;
// atordoamento do LADRÃO (a clava dos beira-rio: o alvo para dois passos)
pub(crate) static mut P_STUN: i32 = 0;
// primeira vista de cada grupo NA RUN (a voz da cabeça observa uma vez —
// SAQUEADORES.md §4; o nome de grupo nenhum é dito, o ofício é)
pub(crate) static mut SEEN_G: [bool; 4] = [false; 4];

// ---- fase 4: o ecossistema dela (prd-extracao-saqueadores-vida.md; canon SAQUEADORES.md §3) ----
// A caça dela lê o DONO do ruído: o som mais alto do andar, seja quem for
pub(crate) static mut HB: u8 = 0;    // o dono da caça: 0 = o ladrão (a caça de
                                     // sempre, pelo olho) · 1 = um saqueador
pub(crate) static mut HI: usize = 0; // o NPC caçado (válido quando HB == 1)
pub(crate) static mut HN: i32 = 0;   // o raio do ruído que fundou a caça atual:
                                     // trocar de dono exige um ruído claramente
                                     // maior (histerese BAS_HYST)
pub(crate) static mut NH_T: i32 = 0; // o prazo da caça de NPC: ticks sem som do
                                     // dono; zerou, a farejada fica no lugar

pub(crate) static mut SHARD_FLOOR: u8 = 0; // o achado é ÚNICO no castelo: a semente guarda O
                                           // ANDAR que o brotou (0 = nenhum ainda). Nem
                                           // visto, nem pego: nenhum outro andar da run
                                           // o repete — e o andar de origem o re recreated
                                           // a cada regeneração (a semente morre só no
                                           // pfb_new_game de um destino novo)
pub(crate) static mut TICK: i32 = 0;
pub(crate) static mut GRACE: i32 = 0;
pub(crate) static mut ARRIV: i32 = 0; // tick de chegada no andar: o nome do piso anuncia-se

// ---- menu inicial ----
pub(crate) static mut MENU_SEL: u8 = 0; // cursor: 0 = INICIAR, 1 = CONTROLES
pub(crate) static mut SCHEME: u8 = 0;   // modo de teclas: 0 = WASD, 1 = SETAS
pub(crate) static mut START_REQ: u8 = 0; // menu pediu "Iniciar": o JS semeia o novo jogo

// ---- escolha de andar (o konami das controles, aberta pela RT) ----
pub(crate) static mut KONAMI_I: usize = 0; // progresso do código (0..10; 0 = novo)
pub(crate) static mut KONSEL: u8 = 0; // cursor da tela de escolha (0..7 = andar 1..8)

// ---- MODO DEBUG (ST_SELECT -> D; prd-extracao-saqueadores-vida.md): a composição da run nasce
// livre, sem a estante e sem o filtro do loadout. O andar continua em KONSEL.
// DBG_RUN marca a run como debug: a estante NÃO absorve o desfecho (validar
// uma composição não pode presentear/queimar o localStorage do jogador).
pub(crate) static mut DBG_SEL: u8 = 0;       // cursor 0..8 (andar/arma/pele/4 relíquias/flags)
pub(crate) static mut DBG_WPN: u8 = W_STILETTO;
pub(crate) static mut DBG_ARM: u8 = AR_THIEF;
pub(crate) static mut DBG_BAG: [u8; 4] = [0; 4]; // moeda, insignia, cunha, osso
pub(crate) static mut DBG_SHARD: bool = false;
pub(crate) static mut DBG_CROWN: bool = false;
pub(crate) static mut DBG_RUN: bool = false;

pub(crate) static mut SEEDS: [u32; FLOORS] = [0; FLOORS];
pub(crate) static mut MAP: [u8; N_MAX] = [0; N_MAX];
pub(crate) static mut SEEN: [u8; N_MAX * FLOORS] = [0; N_MAX * FLOORS];
pub(crate) static mut VIS: [u8; N_MAX] = [0; N_MAX];
pub(crate) static mut DOORS: [u64; N_MAX * FLOORS / 64] = [0; N_MAX * FLOORS / 64];

pub(crate) static mut PX: usize = 0;
pub(crate) static mut PY: usize = 0;
pub(crate) static mut BX: usize = 0;
pub(crate) static mut BY: usize = 0;
pub(crate) static mut BST: u8 = B_PATROL;
pub(crate) static mut BTICK: i32 = 0;
pub(crate) static mut LX: usize = 0; // última posição conhecida do jogador
pub(crate) static mut LY: usize = 0;
pub(crate) static mut NX: usize = 0; // alvo de investigação (ruído)
pub(crate) static mut NY: usize = 0;
pub(crate) static mut LOITER: i32 = 0;
pub(crate) static mut INV_T: i32 = 0;    // o prazo da farejada (ticks): uma investida
                                         // que nunca CHEGA (o BFS do ladrão
                                         // atravessa escombro, o dela não —
                                         // região atrás de beco era caça fantasma
                                         // eterna) expira na régua do plano
pub(crate) static mut MOVED: bool = false;
pub(crate) static mut LD: usize = 0; // última direção de patrulha
pub(crate) static mut CFREEZE: i32 = 0; // atordoamento do basilisco ao pegar a coroa

// ---- esconderijo de corredor: a prova de entrada ----
// 0 = fora de corredor (sala/escada); 1 = dentro, entrada SEM testemunha —
// ela não te viu entrar: lá dentro ela não te vê nem te mata com o olhar
// (só o toque e o barulho entregam); 2 = dentro, entrada VISTA (caça normal).
pub(crate) static mut CORR: u8 = 0;
pub(crate) static mut SEEN_LAST: bool = false; // o olho dela no tick anterior: o dash (2 tiles num tick) não livra de quem viu a corrida

// ---- novo sistema: passada, fôlego, escombro e patrulha por salas ----
pub(crate) static mut CSNEAK: bool = false; // passada silenciosa VÁLIDA neste tick
pub(crate) static mut SNEAKP: u32 = 0;      // cadência do meio-passo (move a cada 2 ticks)
pub(crate) static mut STAM: i32 = STAM_MAX; // fôlego
pub(crate) static mut NOISEL: u8 = 0;       // nível de ruído emitido neste tick (HUD: 0..3)
pub(crate) static mut RH: i32 = 0;          // prova fresca de escombro (timer): ela pode entrar
pub(crate) static mut ROOMT: usize = 0;     // sala-alvo da patrulha
pub(crate) static mut RTX: usize = 0;       // alvo de sala materializado (tile caminhável)
pub(crate) static mut RTY: usize = 0;
pub(crate) static mut PLOITER: i32 = 0;     // farejando a sala atual
pub(crate) static mut LOX: usize = 0;       // alvo da farejada atual (varre de propósito)
pub(crate) static mut LOY: usize = 0;
pub(crate) static mut EAR_CD: i32 = 0;      // "tempo de escuta": ruídos fracas não a acordam
// rastro de salas do jogador: ela caça ONDE VOCÊ ESTEVE — o passado cheira
pub(crate) static mut PHIST: [i32; 6] = [-1; 6];
pub(crate) static mut PHT: [i32; 6] = [0; 6];
pub(crate) static mut PH_HEAD: usize = 0;

// rastro do corpo: [0] = comprimento; depois pares (x, y), o mais recente primeiro
pub(crate) static mut BODYBUF: [u8; BODY_MAX * 2 + 1] = [0; BODY_MAX * 2 + 1];
pub(crate) static mut EV_CD: i32 = 0; // cooldown do evento "corpo visível"

// ---- medo e loucura ----
pub(crate) static mut FEAR: i32 = 0;     // 0..FEAR_MAX
pub(crate) static mut FEAR_PK: i32 = 0;  // pico histórico do medo — o trauma se mede por ele
pub(crate) static mut AMBF: i32 = 0;     // pavor ambiente acumulado (monótono na run)
pub(crate) static mut AMBT: i32 = 0;     // contador entre +1 de pavor ambiente
pub(crate) static mut CALM: i32 = 0;     // ticks consecutivos sem exposição
pub(crate) static mut DECAYT: i32 = 0;   // acumulador da queda lenta

// ---- alucinações (mentiras do RT: só existem no GRID de render) ----
pub(crate) static mut PH_ON: [bool; 4] = [false; 4]; // fantasmas 'o' — nunca no MAP/SEEN
pub(crate) static mut PH_X: [u8; 4] = [0; 4];
pub(crate) static mut PH_Y: [u8; 4] = [0; 4];
pub(crate) static mut PH_TTL: [i32; 4] = [0; 4];
pub(crate) static mut PH_O: [i32; 4] = [0; 4];       // cadência do passeio (anda 1 tile a cada 3-4)
pub(crate) static mut PH_FADE: [i32; 4] = [0; 4];    // >0: evaporando por N ticks
pub(crate) static mut FB_ON: bool = false;           // falso basilisco — breca paredes, pace de caça
pub(crate) static mut FB_X: usize = 0;
pub(crate) static mut FB_Y: usize = 0;
pub(crate) static mut FB_TTL: i32 = 0;
pub(crate) static mut FB_O: i32 = 0;
pub(crate) static mut FB_FADE: i32 = 0;
pub(crate) static mut PC_ON: bool = false;           // coroa-fantasma: estática, some ao se aproximar
pub(crate) static mut PC_X: usize = 0;
pub(crate) static mut PC_Y: usize = 0;
pub(crate) static mut PC_TTL: i32 = 0;
pub(crate) static mut PC_FADE: i32 = 0;
pub(crate) static mut PH_CD: i32 = 0;                // cooldown entre spawns de alucinação
pub(crate) static mut PANIC_CD: i32 = 0;             // cadência do vislumbre-fantasma no pânico

pub(crate) static mut DMAP: [u16; N_MAX] = [0; N_MAX];
pub(crate) static mut QUEUE: [u16; N_MAX] = [0; N_MAX];

// barra de UI (dica contextual + nome do andar + PENSAMENTOS): 1 linha fixa
// do viewport, composta pelo JS sobre a última linha da tela — segue a câmera
// no esgoto
pub(crate) static mut UIROW: [u8; W0 * 2] = [0; W0 * 2];

// ---- pensamentos (a voz da cabeça: produtor ui/thoughts.rs · consumidor JS
// via UIROW, attr A_THOUGHT) — a rotação é estado, não sorteio por frame ----
pub(crate) static mut TH_KIND: u8 = 0;  // canal: 0 nenhum · 1 susto · 2 volta · 3 pool · 4 beiras · 5 migalha · 6 caça · 7 investigação · 8 escombro
pub(crate) static mut TH_I: usize = 0;  // índice do pensamento corrente no pool
pub(crate) static mut TH_P: usize = 0;  // sub-pool corrente (susto: cauda/cabeça · volta: 0..3 · pool: 0..3)
pub(crate) static mut TH_CHG: i32 = 0;  // tick da última troca de pensamento
pub(crate) static mut TH_BEIR: u8 = 0;  // contador do fio das beiras (1 a cada TH_BEIR_EVERY)
pub(crate) static mut TH_MI: usize = 0; // rodízio das migalhas: todas aparecem, nenhuma repete em sequência
pub(crate) static mut R_THINK: u32 = 1; // xorshift PRÓPRIO dos pensamentos: a voz da cabeça não desgasta o rng do mundo
pub(crate) static mut R32: u32 = 1;

// ---- sibilo próximo (produtor: basilisk.rs · consumidor: JS, evento 22) ----
pub(crate) static mut SIB_T: i32 = -(SIB_MAX_MS / TICK_MS); // último sopro (tick); começa no fundo: entrar no raio dispara na hora
pub(crate) static mut R_SIB: u32 = 1;  // xorshift PRÓPRIO do sibilo: a fala dela não desgasta o rng do mundo

// ---- o pulso do fragmento (produtor: fear.rs · consumidor: JS, evento 24) ----
pub(crate) static mut HEART_T: i32 = 0; // ticks até o próximo pulso; 0 = bate já
pub(crate) static mut R_HEART: u32 = 1; // xorshift PRÓPRIO do pulso: o SEU coração também não
                                        // desgasta o rng do mundo (mesma seção do sibilo)

// ---- fase 7: o ping do que chia (produtor: basilisk.rs · consumidor: JS,
// evento 38) — o material entrega a SUA posição exata a ela em pulsos ----
pub(crate) static mut PING_T: i32 = 0; // ticks até o próximo ping (0 = dispara agora)
pub(crate) static mut PING_L: i32 = 0; // ticks de frescor do ping corrente (posição exata
                                       // viva); o heart_tick galopa enquanto PING_L > 0

// ---- HUD: a coluna de quadros (produtor: ui.rs `hud_boxes()` a cada pedido ·
// consumidor: JS via pfb_hud_boxes/pfb_hud_boxes_ptr). A derivação — o que o
// ladrão carrega e o que o códice dele já conhece — é decisão de jogo, então
// mora no RT; o glue lê o buffer e desenha. Layout (32 bytes = 8 quadros × 4,
// contrato ABI — mudou layout, muda doc no mesmo commit), por quadro:
//   [0] glifo: 0xA7 § coroa · 0xA4 ¤ fragmento · 0x21 '!' arma lida ·
//       0x5D ']' armadura lida · 0xA2 ¢ moeda (um quadro POR tipo de origem)
//   [1] kind em i8: -1 (0xFF) a matéria · -2 (0xFE) peça lida do códice ·
//       0..3 tipo de moeda (a cor no JS é a origem)
//   [2] attr: 5 o brilho vivo da matéria · 17..21 a cor do grupo (ITENS
//       §2/§3) · 0 moeda, que se pinta pelo kind
//   [3] contador (só moeda; 0 nas outras)
pub(crate) static mut HUD_BOXES: [u8; 32] = [0; 32];

// ---- diff de render: produtor Rust (ui.rs: diff_pass dentro de render()),
// consumidor JS (pfb_diff_ptr/pfb_diff_ack) — a comparação byte-a-byte que
// antes vivia em web/game.js nasceu aqui, ao lado do grid que muda ----
// Layout de DIFF (227 bytes, contrato ABI — mudou layout, muda doc no mesmo
// commit):
//   [0]  flags — bit0 = repinte integral (câmera/andar/tela mudaram);
//   [1]  camX, [2] camY — canto superior esquerdo da janela corrente;
//   [3..227] bitmap: bit si = célula de TELA si mudou [ch,attr] desde o
//          último pfb_diff_ack (OR de todos os renders entre acks; sticky).
pub(crate) static mut DIFF: [u8; 227] = [0; 227];
// cópia do viewport 56×32 (células [ch,attr]) diffrado por último
pub(crate) static mut DIFF_PREV: [u8; W0 * H0 * 2] = [0; W0 * H0 * 2];
// último STATE/DEPTH diffrado (0xFF = nunca: o primeiro render pede full)
pub(crate) static mut DIFF_ST: u8 = 0xFF;
pub(crate) static mut DIFF_DP: u8 = 0xFF;

// [DEBUG] espelho do estado da IA, atualizado a cada tick (leitura pelo smoke)
// — [8] = CORR (esconderijo de corredor: 0 fora · 1 entrada sem testemunha · 2 entrada vista)
// — [9] = HB (o dono da caça dela: 0 ladrão · 1 saqueador, o índice em [10]),
//   [11] = NH_T (o prazo restante da caça de NPC) — fase 4
// — [12] = PING_L (o frescor do ping), [13] = PING_T (ticks até o próximo),
//   [14]/[15] = LX/LY (a posição que ela recebeu — a prova do tile certo) — fase 7
pub(crate) static mut AI_DBG: [usize; 16] = [0; 16];
pub(crate) static mut AI_DBG_FEAR: [usize; 5] = [0; 5]; // [FEAR, nível, n fantasmas, fake B, coroa falsa]

pub(crate) static mut ROOMS: [i32; 64] = [0; 64]; // x0,y0,x1,y1 × 16
pub(crate) static mut RN: usize = 0;
