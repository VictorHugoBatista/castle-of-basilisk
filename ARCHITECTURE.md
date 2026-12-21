# visão geral de arquitetura

Documento vivo: reúne TODAS as decisões arquiteturais do Castle of Basilisk,
racional incluído, para que qualquer dev (ou agente) entenda e contribua no
mesmo dia. Atualize a cada mudança de contrato (exports, layout de memória,
regras de jogo). O gameplay em si está detalhado no README.

## 1. estrutura do projeto

```
castle-of-basilisc/
├── src/
│   ├── lib.rs              # Glue: declara os módulos e re-exporta o namespace flat
│   ├── consts.rs           # Constantes tunáveis: temas, tiles, attrs, balance
│   ├── state.rs            # Estado global: TODAS as `static mut` (layout documentado)
│   ├── rng.rs              # XORSHIFT32, seed por andar
│   ├── grid.rs             # Helpers de grid, linha de visão, fila de eventos de áudio
│   ├── gen.rs              # Geração procedural dos 8 andares + BFS
│   ├── basilisk.rs         # IA da besta: rastro, cone, turnos, ruído por rota
│   ├── fear.rs             # Medo/loucura e alucinações
│   ├── flow.rs             # Fluxo do tick: jogador, subir/descer, morte, vitória
│   ├── thoughts.rs         # A VOZ DO PERSONAGEM: tabelas de pensamento por contexto/medo/volta + rotação
│   ├── lore.rs             # Relíquias raras e códice: tabela de textos + exame paginado
│   ├── ui.rs               # Barra de UI, FOV e render
│   └── exports.rs          # ABI `#[no_mangle]` pub extern "C" + dev tools do smoke
├── web/
│   ├── index.html          # Canvas 672x576 + filtro CRT 100% CSS
│   ├── cutscene.js         # Dados da abertura: cenas ASCII, paleta, texto rolando
│   ├── game.js             # Glue JS: tick de 140ms, camera, render diff, WebAudio
│   ├── music/              # Trilhas modulares: conductor.js (maestro) + track-*.js (receitas)
│   └── wasm/
│       └── castle_of_basilisk.wasm   # Binario compilado (~105 KB), comitado
├── scripts/
│   ├── smoke.mjs           # Gate de testes headless (so merge com "SMOKE OK")
│   ├── debug6.mjs          # Bancada do bot playthrough (mede taxa de vitoria)
│   ├── fear_bench.mjs      # Bancada do MEDO: telemetria de niveis/alucinacoes
│   ├── js2rust.mjs          # Auditoria JS->RUST: candidatos de migracao, decisão do mantenedor
│   └── cutscene_preview.mjs # A lente de autoria da cutscene (imprime no terminal)
├── build.sh                # cargo build release + copia para web/wasm
├── Cargo.toml              # cdylib, zero dependencias
├── README.md               # Como jogar
├── .gitignore              # target/ e lixo local
└── ARCHITECTURE.md         # Este documento
```

Decisao: **o Rust vive em modulos por dominio** (src/lib.rs e' o glue que declara
os modulos e re-exporta o namespace flat — o codigo continua achatado como era
so com um arquivo; cada modulo abre com `use crate::*;`). Racional: o arquivo
unico cresceu a ~2900 linhas e toda tunagem de balance virava Ctrl+F em montanha;
os cortes seguem as costuras que ja existiam nas secoes commentadas (estado, rng,
geracao, basilisco, medo, render, exports). Custos de runtime ZERO: com
lto=true + codegen-units=1 o LLVM otimiza atraves dos modulos como se fosse um
arquivo so — o .wasm resultante e identico em comportamento (gate: smoke verde)
e ~76 bytes maiores no total. Nada de crates: a regra de zero dependencias e
zero alocacao se mantem.

## 2. diagrama do sistema

```
[Usuario]
   v  keyboard (WASD/setas/ESPACO/ENTER)
[game.js] --fetch--> [castle_of_basilisk.wasm] --instantiate--> memoria linear
   ^  ^                    |  exports: pfb_init/new_game/step/diff/ack/pop_event/...
   |  | rAF loop           |  memoria: grid (88x48 MAX x2B, dims por andar) | stats (48B)
   |  +--- tick 140ms ---->|  eventos: ring buffer u32[16]   · diff: bitmap 224B
   |
[CRT CSS]  <--- canvas --- render diff por celula
[WebAudio] <--- eventos -- efeitos sintetizados + sibilo por proximidade
```

Nao existe server, banco de dados ou rede. O jogo roda inteiro no navegador;
todo o estado vive na memoria linear do WASM.

## 3. componentes do núcleo

### 3.1. núcleo do jogo (WASM)

O núcleo é `src/*.rs`, compilado para `castle_of_basilisk.wasm`. Gera os
andares, roda a IA do basilisco, processa input, calcula FOV, desenha o grid
ASCII e publica eventos de áudio. Nada de I/O: sem alocação dinâmica, sem
pânico, sem chamadas de sistema. Rust 1.99, target `wasm32-unknown-unknown`.

Decisões-chave:
- **ABI crua** — `#[no_mangle] pub extern "C"`. Nao usa wasm-bindgen/wasm-pack.
  Racional: zero crates = build em segundos, binario de ~105 KB, controle total
  do layout de memoria. As estruturas (grid, stats, eventos) sao `static mut`
  em enderecos estaveis; o JS cria as views `Uint8Array` UMA vez sobre essas
  regioes e as reutiliza para sempre.
- **WASM nunca cresce a memoria** -> as views fixas sao seguras.
- `opt-level = "z"`, `lto = true`, `panic = "abort"`, 1 codegen unit.

Exports (contrato publico — nao quebrar):

| export          | assinatura                   | papel |
|-----------------|------------------------------|-------|
- `pfb_init`      | `() ()`                      | desenha tela de titulo |
| `pfb_new_game`  | `(seed: u32)`                | novo jogo deterministico — o CAMINHO DIRETO (dev tools, smoke, bench): nasce já em jogo com o loadout fixo de sempre (estilete + roupas de ladrão, sacola vazia). O JOGADOR nasce pela `pfb_loadout_open` |
| `pfb_loadout_open` | `(seed: u32)`             | reset completo de run pendente + a TELA DE LOADOUT (estado 7): a estante arma o ladrão, o confirmar semeia a run com a semente guardada |
| `pfb_shelf_set` | `(wmask: u32, amask: u32, rels: u32)` | a ESTANTE (fase 5): o JS publica o que o localStorage guardou — bit id = peça que ela fornece (armas 2..5 · armaduras 1..3) e 8 nibbles de relíquias por andar de origem (nibble k = andar k+1, teto 15) |
| `pfb_shelf_ptr` | `() u32`                     | espelho da estante (u8[16]: [0..3] máscara LE das armas · [4..7] das armaduras · [8..15] relíquias por andar) para o JS persistir |
| `pfb_codex_set` | `(mask: u32)`                | o CÓDICE (fase 6): o JS publica no boot o que o localStorage guardou — bits 1..23 dos textos lidos; o RT força os bits do próprio ladrão (estilete/roupas, `CODEX_DEFAULT`) e usa o espelho para a tela do título e para não repetir a primeira leitura de uma peça/comum já conhecida |
| `pfb_codex_get` | `() u32`                     | espelho do códice para o JS persistir (bits 1..23; a verdade entre sessões é o localStorage) |
| `pfb_hud_boxes` | `() u32`                     | quantos quadros o HUD mostra (recalcula ao ser chamado) — a derivação (matéria §/¤, peça lida `!`/`]`, moeda por tipo de origem) é decisão de jogo e nasce no RT (ui.rs `hud_boxes`) |
| `pfb_hud_boxes_ptr` | `() u32`                 | ponteiro de HUD_BOXES (8 quadros × 4 bytes: glifo, kind em i8, attr, contador — layout no state.rs) |
| `pfb_step`      | `(input: u32)`               | um tick (bits: 1 UP, 2 DOWN, 4 LEFT, 8 RIGHT, 16 WAIT, 32 SNEAK, 64 RUN, **128 ATACAR — o golpe consome o tick quando dispara; o cooldown conta no RT**) |
| `pfb_menu`      | `(input: u32)`               | teclado dos menus (bits: 1 UP, 2 DOWN, 4 LEFT, 8 RIGHT, 16 OK, 64 BACK, 32 B, 512 A — o KONAMI ↑↑↓↓←→←→B A é rastreado aqui, NAS CONTROLES: consumido abre ST_SELECT; o A solto alterna o esquema; **na MORTE (estado 2), o mesmo 16 de confirmar volta ao TÍTULO — a fase 2 não reinicia por cima da run queimada**; no CODICE (estado 8), W/S andam SÓ entre os textos conhecidos e ESC volta — o ENTER que abriu a tela pode repetir e não pode virar toggle; no MODO DEBUG (estado 9), W/S escolhe o campo e A/D muda — D/→ na ESCOLHA DE ANDAR abre a mesa) |
| `pfb_state`     | `() u32`                     | 0 titulo, 1 jogo, 2 morte, 3 vitoria, 4 controles, 5 escolha de andar, 6 extração parcial (o portão do térreo com saque, rara lida na run ou peça que não seja o próprio do ladrão; a vitória continua só a coroa), 7 loadout (a tela da estante), 8 códice (a memória do que foi conhecido), 9 modo debug (a mesa livre do konami) |
| `pfb_debug_start` | `(wpn: u32, arm: u32, rels: u32, depth: u32, flags: u32, seed: u32)` | o MODO DEBUG por ABI: arma 0..5, armadura 0..3, `rels` com quatro contadores de 5 bits (bits 0..4 moeda, 5..9 insignia, 10..14 cunha, 15..19 osso; a soma respeita 16), `flags` bit0 fragmento · bit1 coroa, `depth` 1..8; a run nasce com `DBG_RUN` (a estante não é lida nem absorvida) |
| `pfb_grid_ptr`  | `() u32`                     | ponteiro do grid de render (dims atuais em STATS[16]/[17]) |
| `pfb_max_n`     | `() u32`                     | tamanho MAXIMO do grid (W_MAX*H_MAX = 3520): o JS dimensiona as views |
| `pfb_ui_ptr`    | `() u32`                     | barra de UI fabricada (W0 celulas x [char,attr]): dica contextual / nome do andar / pensamentos (attr 16) / página do exame (attr 23) |
| `pfb_stats_ptr` | `() u32`                     | ponteiro do bloco de stats |
| `pfb_pop_event` | `() u32`                     | consome fila de audio (0 = vazia) |
| `pfb_diff_ptr`  | `() u32`                     | diff de render (bit0 = repinte integral, [1] camX, [2] camY, [3..227] bitmap de celulas de TELA mudadas) |
| `pfb_diff_ack`  | `()`                         | confirmacao do consumo: zera flags + bitmap |
| `pfb_debug_*`   | place/map/**dmap**/probe/body_ptr/ai/give_crown/give_shard/shard_reset/**bag**/**dummy**/**npc**/npc_ptr/**npc_clear**/fear/fear_ptr/floor/**rare**/rare_plan/rare_flags/**pill**/story_plan/story_flags/lore/codex_clear/**drop** | somente para testes headless (`pfb_debug_dummy(x,y)` põe o boneco de treino HP 4 no tile — o alvo do golpe nos cenários pré-fase 3; `pfb_debug_dummy_ptr` espelha `[on, x, y, hp]`; `pfb_debug_npc(g,x,y)` nasce um saqueador do grupo dado num tile pisável e livre — o smoke é dono da geometria, porque a hostilidade de cada grupo depende de ONDE cada um está; guarda de dev tool encostada em guarda nasce em DUPLA e devoto ganha a oferenda ao lado; `pfb_debug_npc_ptr` devolve o endereço do array `NPCS`; `pfb_debug_npc_clear` limpa a casa inteira; `pfb_debug_rare(x,y)` põe a rara no tile, `pfb_debug_rare_plan(f0,f1)` força os andares do plano, `pfb_debug_story_plan(f0,f1)` força os objetos da queda, `pfb_debug_pill(x,y)` põe o objeto do andar, `pfb_debug_lore(id)` abre um exame, `pfb_debug_drop(x,y,kind,g)` planta arma/armadura do grupo) |

Layout de memoria:
- **Grid**: buffer maximo `W_MAX x H_MAX` (88x48) celulas x `[char: u8, attr: u8]`,
  dimensoes REAIS do andar atual publicadas em `STATS[16]/[17]` (funcoes `W()`/`H()`
  leem `DIMW/DIMH`: castelo 56x32, masmorras 64x36, esgotos 80x44, BOCARRA
  (acervo dela) 88x48). Char da tabela ASCII; coroa = byte `0xA7` ('§'
  latin-1), agua = `'='` (0x3D), caveira = `0xA5` ('¥'), corpo do acervo =
  `0xB6` ('¶'), fundura = `0xF7` ('÷'), fragmento sombrio = `0xA4` ('¤',
  pega-se ao pisar), relíquia comum do saque = `0xA2` ('¢', um tipo por
  tema — ITENS.md §4; pega-se ao pisar para a sacola), relíquia rara =
  `0x2A` ('*', 1-2 por run — pisar abre o exame de lore, ITENS.md §5),
  objeto da queda = `0x3F` ('?', 1-2 por run, andares 1..5 — pisar abre o exame e
  o texto entra no CÓDICE, ITENS.md §9; não ocupa a sacola). Attr
  = indice da paleta (0..23) OU `0x80 | indice` quando o tile e "lembrado"
  (fog of war) e escurece no render. O 16 (`A_THOUGHT`) e aditivo e mora SO
  na UIROW — o pensamento nunca desenha no grid. O 17 (`A_RELIC`) e aditivo
  no GRID (âmbar do tema: uma entrada 17 em cada uma das 4 paletas JS). O
  23 (`A_LORE`) é o pálido frio da rara e da página do exame (uma entrada
  23 em cada paleta JS).
- **Stats** (u8[48]): `[0] estado`, `[1] motivo de morte (1 olhar, 2 toque —
  o medo nunca mata)`,
  `[2] profundidade`, `[3] px`, `[4] py`, `[5] bx`, `[6] by`,
  `[7] estado da IA (0 patrol, 1 invest, 2 hunt)`, `[8] coroa`,
  `[9] segmentos do corpo visíveis` (o JS usa para "engordar" o drone),
  `[10] nivel de ruido do tick (0..3, alimenta o HUD)`, `[11] folego (0..100)`,
  `[12] jogador esta em escombro (0/1)`, `[13] pedido de iniciar (menu -> JS
  abre o loadout e limpa)`, `[14] cursor do menu (0 INICIAR, 1 CONTROLES,
  2 CODICE)`,
  `[15] modo de teclas (0 WASD, 1 SETAS — o J S usa para filtrar a tecla de
  corrida X/K)`, `[16] largura do andar atual`, `[17] altura do andar atual`,
  `[18] medo (0..100)`, `[19] nivel do medo (0..4; 4 = COLAPSO, efeitos
  máximos — e o medo nunca mata)`, `[20] o pulso (0/1 — 1 = carrega o que
  chia: o fragmento sombrio OU a coroa, a mesma matéria; espelho da cerca
  do heart_tick, evento 24)`,
  `[21] tema do andar (índice de paleta JS 0..3 — espelho de theme() de
  consts.rs: os limites de andar são decisão do RT; o glue não re-deriva)`,
  `[22] sacola (0..16: relíquias comuns '¢' carregadas — CADA TIPO de moeda
  tem contador próprio no HUD e o pegar só falha no teto físico de 16
  (BAG_TOTAL, baque surdo evento 26); cada 2 = passo +1 de raio, teto +2,
  o jingle das moedas; morte queima, extração entrega)`,
  `[23] MAX_DEPTH da run (1..8: o andar mais fundo alcançado; queima na
  morte como todo o resto, sobe na extração — a estante lista o saque por
  andar de origem)`,
  `[24] HP do ladrão (0..4; 4 = cheia — rege SÓ o combate entre humanos: o
  toque e o olhar dela não leem HP, morte num toque é identidade)`,
  `[25] arma na mão (0 mãos, 1 estilete — o loadout fixo da fase 2; os drops
  nomeiam os próprios ids no commit da fase 3, ITENS.md §2)`,
  `[26] armadura vestida (0 roupas de ladrão — ITENS.md §3)`,
  `[27] cooldown do golpe restante (ticks; o golpe dispara com 0)`,
  `[28] corpos da casa habitada em pé no andar (0..8: o playthrough do bot
  e o HUD leem a casa sem abrir o array de NPC)`,
  `[29] o disfarce da túnica (1 intacto — a fé tocada quebra PARA SEMPRE na
  run; o JS toca o sino da fé, o RT acorda a procissão)`,
  `[30..45] o ANDAR DE ORIGEM de cada relíquia da sacola (1..8; 0 = slot
  vazio; 16 slots, BAG_O — o HUD agrega o contador POR TEMA de origem
  (moeda/insignia/cunha/osso, um quadro por tipo) e a estante absorve por
  origem: a moeda do térreo e o botão da Bocarra não são o mesmo troféu;
  a cravação é no pegar, a entrega é no absorve da extração/vitória)`,
  `[46] id do texto do exame sendo lido (0 = nenhum; 1..23 = tabela de
  lore.rs) e [47] página corrente (0-based) — o JS persiste o espelho de
  bits do CÓDICE (`pfb_codex_get`); o par id/página é a telemetria do
  smoke e o som vem dos eventos 32/33. O WORLD continua correndo: o exame
  não é um STATE`.
  **REGRA DE OURO**: qualquer funcao que mude estado (morte/vitoria/eventos)
  DEVE chamar `sync_stats()`. (Dois bugs ja nasceram de stats obsoletos —
  o terceiro: `return` cedo apos descer de andar deixava o bot do smoke
  replanejando com posicao velha sob mapa novo; sincronizar OU seguir o fluxo
  normal do tick.)
- **Eventos**: ring buffer `u32[16]`, produtor (Rust) / consumidor (JS).
  `22` EV_SIBILO (o sopro DE PERTO: decisao no RT — basilisk.rs `sibilo_tick()`
  decide quando ela sopra e se cala de proposito; vol/pan/brilho pela
  proximidade ficam no JS, caso 22 do playEvent). `18` EV_WHISPER (sussurro:
  nasceu alucinacao) · `19` EV_WHELP (soluco involuntario do medo) ·
  `20` EV_VANISH (alucinacao evaporou de perto) · `21` EV_VANISH_C (a
  coroa-fantasma evaporou). `23` EV_SHARD (o achado: o acoite frio do metal
  antigo) · `24` EV_HEART (um pulso do SEU coracao: o QUANDO e do RT —
  `heart_tick` em fear.rs pela distancia chebyshev ate ela, piso ~0.6 s
  (4 ticks), teto contínuo ~1.7 s (12 ticks), stream propria `rheart`,
  gate = fragmento OU coroa; o
  lub-dub, volume e pan sao do JS, case 24). `25` EV_RELIC (o '¢' entra
  na sacola: o jingle pequeno do metal de ladrão, case 25) · `26`
  EV_BAG_FULL (sacola cheia: o pegar FALHA, o '¢' fica no tile, case 26).
  `27` EV_HIT (o golpe ACERTA um alvo humano — saqueador ou boneco do dev
  tool) · `28` EV_MISS (o golpe erra: só
  o eco — o ruído por arma é igual nos dois, porque nasce no braço, não
  no alvo). `29` EV_ARM (a armadura do ladrão cede: amortece cada golpe
  humano e nunca quebra — toca a cada golpe absorvido) · `30` EV_NPDIE
  (morte de NPC por qualquer causa; na fase 4 o ruído do dono É LIDO por
  ela — e o assentamento do devoto, morto POR ELA, tem id próprio e
  silêncio) · `31` EV_ASSENT (o assentamento: o devoto ajoelhado morre sem
  um som — um fôlego longo e um tom baixo que resolve, case 31, o OPOSTO
  do stinger) · `32` EV_EXAM (o exame da rara abre: um vidro fino e uma
  respiração de papel, case 32 — a lore não é pensamento) · `33` EV_PAGE
  (a página virou: papel seco/pedra raspando, case 33; a virada é
  automática a cada 24 ticks para o mundo não parar). `34` livre (a pá
  da Cova saiu do passo: tocava todo tile e virava tambor contínuo) ·
  `35` EV_PLATE (a passada de couraça: a Guarda) ·
  `36` EV_BELL (o sino da FÉ tocada: mão na oferenda ou golpe num devoto,
  um toque só — a procissão inteira responde) · `37` EV_SHRIEK (o grito de
  fuga: o Beira-rio ferido corre r15). Os sons da casa são os olhos do
  ladrão: a Guarda anuncia a couraça, o Beira-rio o grito, e o sino só
  toca na fé. `38` EV_PING (fase 7: o ping do que chia — o fragmento ou a
  coroa entrega a sua posição EXATA a ela; o som é o chiado curto do
  metal, case 38, e o coração galopa no mesmo tick).

- **Diff de render** (DIFF 227 bytes via `pfb_diff_ptr`): a comparacao
  byte-a-byte `[ch,attr]` do viewport 56x32 nasce no Rust (ui.rs `diff_pass`,
  no fim de `render()`) — o JS pinta so o marcado (+ os attrs animados, que
  repintam todo frame: cor viva nao muda byte nenhum no bitmap) e confirma
  com `pfb_diff_ack()`.

- **HUD_BOXES** (32 bytes via `pfb_hud_boxes_ptr`): a lista de quadros da
  coluna de contadores, derivada no RT (`hud_boxes` em ui.rs, leitura lazy —
  o JS pede com `pfb_hud_boxes()`, que recalcula e devolve a contagem).
  Por quadro: glifo, kind em i8 (-1 matéria, -2 peça lida, 0..3 moeda),
  attr (5 a matéria, 17..21 a cor do grupo) e contador (só moeda). O glue
  desenha; a régua de quadro muda num lugar só.

RNG: xorshift32 com seed POR ANDAR (`SEEDS[FLOORS]`, FLOORS=8), definida em
`pfb_new_game`. Subir e descer NAO regenera o mapa: o mesmo seed reproduz o
mesmo andar.

A casa habitada (fase 3) tem memória própria, tudo byte puro e layout fixo
(nada de alloc — AGENTS §3):
- **`NPCS: u8[NPC_MAX * 24]`** (NPC_MAX 16, stride 24): `[0]on [1]grupo
  (0 Cova · 1 Guarda · 2 Devoto · 3 Beira-rio) [2]x [3]y [4]hp [5]estado
  (0 patrulha · 1 investigação · 2 caça · 3 fuga beira-rio · 4 escondida ·
  5 formada · 6 ajoelhada — os três últimos são as REAÇÕES da fase 4) [6]direção própria [7]cooldown de
  golpe [8]alvo (0 nada · 1 ladrão · 2 outro NPC · 3 drop) [9]índice do
  alvo [10]tx [11]ty [12]arma [13]armadura [14]par (índice+1; 0 = só)
  [15]fase do par [16]fôlego do estado [17]atordoado [18]pvx [19]pvy
  [20]off_lo [21]off_hi [22]posto x [23]posto y — o tile onde a Guarda
  nasceu; o leash (`GUARD_LEASH`) mede a caça a partir dele e, passado o
  limite, a Guarda LARGA a caça e volta a patrulhar dali (não ruma de
  volta: a patrulha recomeça onde ela parou). O off é o tile da oferenda
  ligada como `x | y<<8` (0 = sem; (0,0) é parede, nunca oferta; morre com
  o devoto). O par da Guarda é o mesmo byte nos dois (a caça de um é a
  caça do outro).
- **`DROPS: u8[D_MAX * 6]`**: `[on, x, y, kind (0 arma · 1 armadura),
  grupo, folga]` — o glifo no MAP é o chão, o REGISTRO é a identidade (a
  cor do grupo É a arma/armadura).
- **`CORPSES: u8[NC_MAX * 8]`**: `[on, x, y, grupo, saqueável, folga]` —
  o corpo de um NPC morto é REGISTRO + overlay (o render desenha o `¶` de
  `CORPSES`; o MAP não muda). O passo no tile saca UMA vez (`corpse_loot`
  no `game_step`, fase 8): a armadura cai ao lado (a arma já caiu na morte)
  e o registro vira decoração — em qualquer chão (piso, sombra, água,
  escombro, item), sem apagar o que estava ali. Antes da fase 8 o passo
  nunca sacava: o `¶` era só overlay e nenhum tile chamava o saque.
  O `¶` do acervo que ELA traz nunca mora aqui (não é saqueável).
- **`ALARM: u8[4]`**: o alarme POR GRUPO — a família dos Cova responde ao
  primeiro golpe, a fé dos Devotos ao toque da oferenda (canon §2). Run-scoped.
- **`DISF`**: o disfarce da túnica — vestindo-a, os Devotos leem o ladrão
  como irmão, até a fé ser tocada; quebra PARA SEMPRE na run (a procissão
  de outro andar é a mesma ordem).
- **`R_NPC`**: stream de rng PRÓPRIA do spawn e do wander dos grupos —
  nenhuma rolagem aqui desanda o rng do mundo (a disciplina do saque:
  o spawn da casa não muda o mapa nem o basilisco de quem carrega a seed).
- **`P_STUN`**: o atordoamento do ladrão (a clava do Beira-rio: o alvo
  para dois passos).
- **`SEEN_G: [bool; 4]`**: a primeira vista de cada grupo NA RUN observa
  UMA vez (a voz da cabeça nomeia o ofício, nunca o nome do grupo).

### 3.1.1. o ecossistema dela (fase 4)

A caça da besta lê o DONO do ruído (canon SAQUEADORES §3): o som mais alto
do andar, seja quem for, é o alvo — e a casa reage à chegada dela.

- **`HB/HI/HN/NH_T`** (state.rs): o dono da caça (0 = o ladrão, a caça pelo
  olho de sempre; 1 = um saqueador, índice em `HI`), o raio do ruído que
  fundou a caça (a histerese: trocar de dono exige um ruído claramente
  maior — `BAS_HYST` +3) e o prazo da caça de NPC (`BAS_NPC_HUNT_T` 60
  ticks sem som do dono e ela desiste). O olho dela funda a caça do LADRÃO
  com `HN 0`: qualquer briga da casa mais alta que um passo rouba a caça —
  é a janela real de passagem. Reset por andar (`place_basilisk`).
- **`noise()` lê o dono** (basilisk.rs): som forte de NPC (`loud || eff>=10`)
  que chega até ela funda/renova a caça apontada para quem o fez; o MESMO
  dono renova rastro e prazo; ruído de dono MORTO (o baque) rende só a
  farejada do lugar — e não distrai uma caça em curso (cadáver não se caça;
  quem ela caça é o brigão vivo). O passo do ofício nunca chega aqui: o
  fundo sonoro da casa é cenário (evento no ring, ninguém acorda).
- **O toque dela mata NPC num toque** (HP nenhum negocia — princípio 1),
  em caça e farejada; na PATRULHA não: a casa sobrevive à ronda (quem vive
  no mesmo castelo conhece os passos de sempre). O alvo da caça primeiro;
  quem mais encostar, também não é poupado.
- **As reações** (`npc_react`, BAS_REACT_R 4, só com ela em caça/farejada;
  reação VIVA — ela longe, o ofício volta): a **Cova esconde** (`N_HIDE`:
  pisa na sombra vizinha, imóvel), a **Guarda forma** (`N_FORM`: para,
  encara, sabre alto — o golpe fútil é o som da própria morte, EV_MISS +
  ruído do sabre), o **Beira-rio foge GRITANDO** (`N_FLEE` dela: a fuga é
  o som mais alto do castelo e o grito — r15, dono NPC — o entrega), o
  **Devoto ajoelha calado** (`N_KNEEL`: a cabeça baixa, sem som).
- **O assentamento** (`bas_kill_npc`): devoto morto POR ELA é a cena mais
  silenciosa do jogo — nenhum grito, nenhum baque: **evento 31**
  (`EV_ASSENT`, fôlego longo + tom baixo que resolve no JS, case 31 — o
  OPOSTO do stinger), o `¶` em postura de entrega e A OFERENDA FICA ao
  lado (não morre com ele). Os outros morrem com o baque de sempre
  (EV_NPDIE + ruído).
- **Telemetria**: `pfb_debug_ai()` agora entrega 16 u32 — `[9]` HB (o dono
  da caça), `[10]` HI, `[11]` NH_T; `[12]` PING_L (o frescor do ping),
  `[13]` PING_T (ticks até o próximo), `[14]/[15]` LX/LY (a posição exata
  que ela recebeu — a prova do tile certo da fase 7). O `fear_bench` mede
  "caça dela apontada para NPC" com isso (o gate do prd-extracao-saqueadores-vida.md: os ticks têm
  de subir).

### 3.1.2. a estante e o loadout (fase 5)

O que você leva é decisão e o que extraiu vira memória (prd-extracao-saqueadores-vida.md fase 5).

- **A estante mora no RT como bytes** (`SHELF: u8[16]`, layout no comentário
  de state.rs e no ABI: máscaras LE de armas/armaduras + relíquias por andar
  de origem, teto 15 por andar — zero alocação). O JS publica o que o
  `localStorage` (`cob_estante`) guardou no boot (`pfb_shelf_set`) e
  persiste o espelho (`pfb_shelf_ptr`) a cada mudança dele: o RT é a
  verdade da SESSÃO, o navegador é a memória entre sessões.
- **O ciclo**: o confirmar da tela de loadout tira da estante TUDO que o
  ladrão vai levar — a arma e a armadura escolhidas e a CARGA de relíquias
  (do andar mais RASO primeiro, determinístico) — e crava a origem de cada
  relíquia em `BAG_O`. A extração e a vitória DEVOLVEM o que estava na
  sacola (com a origem de cada uma) e a peça na mão ao sair — a da estante
  ou o DROP que ele vestiu no caminho — (`shelf_absorb`). O desfecho de
  morte não passa por lá: a carga e o loadout queimaram, e a estante
  amanhece menor (princípio 6: morte queima o loadout da run). As peças
  PRÓPRIAS do ladrão (mãos, estilete, roupas de ladrão) nunca moram na
  estante: ele sempre as tem — por isso a estante de primeira viagem ainda
  arma.
- **A tela de loadout** (`ST_LOADOUT` 7, `render_loadout`): três campos com
  cursor igual ao da escolha de andar (ARMA · PELE · CARGA), os ciclos
  girando ENTRE as peças disponíveis (o próprio sempre; o que a estante
  fornece quando fornece), uma linha de lore por peça (ITENS.md §2/§3) e a
  LISTA da estante em até duas linhas por lista — por tema com nome e por
  andar de origem (a estante cheia não cabe numa linha de 56; a pedido do
  dono, a LISTA da estante fala SÓ nesta tela — o título ganhou o CODICE na
  fase 6, mas a estante continua sem lista lá). A linha `na estante: armas
  N · peles N` mostra as PEÇAS guardadas (o campo acima só mostra a
  escolhida) e o `a estante tem` não diz mais `nada` quando só há peça.
  A sacola não carrega mais que a estante
  forneceu — sair pesado é sair barulhento (a régua do prd-extracao-saqueadores-vida.md: o jingle das
  moedas nasce no primeiro passo).
- **`pfb_new_game` continua o caminho direto** (smoke/bench/dev tools) com
  o loadout fixo de sempre: a bench e os cenários de gate de antes não
  mudam um byte de comportamento (a ORDEM das rolagens é a mesma —
  `reset_run_state` + `start_run` reproduzem o prologue de sempre).

### 3.1.3. as relíquias raras e o códice (fase 6)

A lore vira saque que ninguém tira (prd-extracao-saqueadores-vida.md fase 6). Nada aloca: a tabela
de textos é `const [&[&str]; 19]` em `src/lore.rs` (o mesmo padrão de
`thoughts.rs`), o estado é `static mut` e o exame não cria STATE novo.

- **A rara** é o tile `*` (`T_RARE`, 0x2A) com `A_LORE` (attr 23, pálido
  frio — a lore não é pensamento nem fé; uma entrada 23 em cada paleta JS).
  Nasce 1–2 por run, em andares sorteados por `rare_plan(seed)` (`RARE_FL`:
  até duas categorias distintas — térreo, masmorras 2–3, canais 4–5,
  Bocarra 8). `spawn_rare` roda depois do `¢` e usa stream própria, zona
  3×3, rota ≥ 6 e as salas de escada fora quando há escolha. `RARE_TAKEN`
  marca o andar cuja rara já foi lida: voltar ao andar não rebrota a cena
  (o `¢` comum rebrota).
- **A saída**: a rara lida na run também paga o `<` do térreo — o
  `T_UP` aceita `BAG > 0 || RARE_TAKEN != 0 || WPN >= 2 || ARM >= 1`. A
  rara continua fora de `BAG`/`BAG_O` e a estante não a recebe: o objeto
  fica, a história sai. A peça que não é o próprio do ladrão (o drop do
  grupo ou a que a estante emprestou, ids 2..5 de arma / 1..3 de armadura)
  também paga a fuga e o `shelf_absorb` a devolve à estante; o estilete, as
  mãos e as roupas (ids 1/0/0) não pagam — o ladrão já nasce com eles.
  O id da rara entra no CÓDICE já na pega (mesmo que o exame fique na
  fila), então a saída antes de a sessão abrir não leva uma história que o
  código não tem. A tela de extração separa os casos (sacola, história,
  peça, mãos vazias) e nomeia a peça que pagou a fuga, mesmo quando a
  sacola ou a rara também saiu.
- **O exame** abre ao pisar (`flow.rs`, branch `T_RARE`), consome o tile e
  começa a sessão `EXAM_ON`/`EXAM_ID`/`EXAM_PG`/`EXAM_T`. O tick NÃO para:
  `exam_tick()` roda no topo de `game_step`, a página vira sozinha a cada
  24 ticks de hold (a virada cai no tick seguinte, ~3.5 s) e o mundo (ela,
  grupos, medo) continua. O render dá prioridade à página sobre o anúncio
  de andar e a voz da cabeça; a página sai em `pfb_ui_ptr` com `A_LORE`.
  Eventos 32 (abre) e 33 (vira). Se um texto NOVO chega enquanto a sessão
  corre (um `¢`/`!`/`]` pego lendo), ele entra na fila `EXAM_Q` (até 4) e
  abre quando a sessão fecha — a rara nunca perde as páginas que faltam.
- **A primeira pega** de uma comum (`¢`), de uma arma dropada (`!`) ou de
  uma armadura dropada (`]`) abre a frase do tipo — `lore_open_new` só
  abre se o id ainda não está no CÓDICE nem na fila. As peças do próprio
  ladrão (estilete 10 e roupas 15) não têm primeira pega: `CODEX_DEFAULT`
  as liga em toda máscara publicada por `codex_set`, então o código e o
  HUD as mostram desde o boot. A partir daí o glifo da peça equipada mora
  na placa do HUD (`!`/`]` na cor do grupo — o quadro nasce no RT,
  `HUD_BOXES`), e o nome em palavras fica no códice.
- **O CÓDICE** é a memória entre runs: bits 1..23 dos textos lidos. O JS
  guarda em `localStorage` (`cob_codice`), publica o espelho no boot
  (`pfb_codex_set`) e persiste o espelho de bits (`pfb_codex_get`) quando
  ele muda — a morte e o reload não apagam a lore lida. O RT força os bits
  do próprio ladrão na leitura do espelho (`CODEX_DEFAULT`) e o JS relê a
  máscara resultante só para persistir (o HUD não a lê: os quadros vêm
  derivados no `HUD_BOXES`). `STATS[46]/[47]`
  (id/página) são a telemetria do smoke. O RT usa o espelho para a tela
  `ST_CODEX` (8, item CODICE no título): lista os nomes conhecidos em duas
  colunas de 9 (uma JANELA de 18; W/S anda e a janela rola quando o total
  passa de 18, com `^`/`v` nas bordas) e mostra o texto inteiro do
  selecionado, até 4 páginas (ITENS §10: nome + texto inteiro). O cursor
  anda SÓ entre os conhecidos; ESC volta. O marcador `+` é o próprio do
  ladrão (sempre com ele), `*` é a peça que está na estante agora e a
  ausência de marca é **só a história** — o código não é inventário: a
  clava lida numa run perdida continua listada e não vira arma selecionável.
- **Os objetos da queda (fase 9).** O `?` (`T_PILL`, 0x3F, attr 17) é um
  dos cinco objetos da história, 1-2 por run em andares sorteados (1..5)
  (`spawn_story`, depois da
  rara, em piso comum longe da entrada): taça do brinde (1), lista do servo
  (2), folha do tratado (3), coroa de festa (4), prego de quilha (5). Pisar
  consome o tile, abre o exame do andar (`lore_pill_id`, ids 19..23) e marca
  o CÓDICE — não ocupa a sacola, não paga a saída, e o texto é o valor. A
  `LISTA DO SERVO` é o item que o servo deixou cair; a última das suas 4
  páginas é a lenda de que a coroa ainda está no castelo.
- **Textos**: ASCII sem acento (LORE §9.3), 3 páginas para as comuns,
  3–4 para as raras, 2 para a peça, 3–4 para os objetos da queda (a lista
  do servo em 4); o `assert!` de `lore.rs` quebra o build
  se alguma página nascer vazia, torta ou fora das 54 colunas. A legenda
  da estante (`WPN_LORE`/`ARM_LORE`) é uma frase fechada do menu; o exame
  da peça abre o texto de duas páginas de `LORE_PAGES`.
- **Fase 8 (dívida paga)**: o loadout INICIAL do NPC passa a ser o canon —
  `npc_spawn` usa `drop_wpn` (Cova pá · Guarda sabre · Devoto foice ·
  Beira-rio clava), os MESMOS ids que o DROP entrega, e `drop_arm` segue
  manto/couraça/túnica (o Beira-rio cai no `AR_THIEF`: o corpo entrega as
  roupas gastas e a clava — é o caminho natural da lore 15). O sabre de
  alcance 2/dano 2 na Guarda derrubava o playthrough do bot; o reequilíbrio
  da fase 8 foi o **leash da Guarda 10 → 6** — a leva de plantão não
  persegue o forasteiro além do posto (`GUARD_LEASH`), e o gate voltou verde
  (o bench está na §3.6). A lore da fase 6 lê o drop, então o jogador pega o
  tipo certo; agora o NPC carrega o tipo certo também.
- **O duelo pesa o equipamento**: a troca de frente era decidida por quem
  golpeia primeiro (todo NPC nascia com HP 3, igual ao ladrão — a bancada
  pareada de 400 seeds mostrava mãos 12/400 contra clava 13/400, McNemar
  z máx 1,63: arma nenhuma saía do empate). A régua nova dá VIDA POR GRUPO
  (`NPC_HP` em `consts.rs`: Cova 4 · Guarda 5 · Devoto 3 · Beira-rio 4),
  sobe o ladrão para HP 4 e dá dano 3 à clava. O aço fraco (dano 1) perde
  a troca de qualquer jeito; a arma de briga corta as mortes por aço humano
  de 157/400 (mãos) para 57/400 e o winrate de mãos cai 12 → 10/400 (o
  sorrateiro segue possível, e o estilete de costas mata de uma vez),
  enquanto a clava sobe 13 → 17/400 (z 2,65). A couraça soma em cima
  (clava+couraça 14 → 20/400, aço 145 → 44/400) e não salva o braço fraco
  (mãos+couraça 9 → 8/400). O smoke ganhou o cenário `duelGear` (a pá fecha
  com o cova de pé, as mãos morrem na troca).

### 3.1.4. o ping do que chia (fase 7)

O material errado custa dos dois lados (prd-extracao-saqueadores-vida.md fase 7): o fragmento já
pulsava no peito; agora ele também entrega a sua posição a ela — em pings,
não em GPS contínuo. A coroa, que era um farol contínuo, vira o mesmo pulso,
com o dobro da cadência: o topo do custo continua sendo ela.

- **O relógio** (`ping_tick`, `src/basilisk.rs` — o `src/ai.rs` do plano não
  existe; a IA dela mora aqui): `PING_T` conta até o próximo ping e `PING_L`
  é o frescor do corrente. O ping LIGA no achado (`PING_T = 0` no `T_SHARD`,
  no `T_CROWN` e nos dev tools) e a cadência é do material: fragmento
  `PING_EVERY` 90 ticks (~12.6 s), coroa `PING_EVERY_CROWN` 45 (~6.3 s),
  frescor `PING_LIFE` 30 (~4.2 s) — "por dezenas de ticks". Sem material,
  `ping_tick` zera os dois e o peito cala.
- **A entrega** é a percepção de sempre: `smell = PING_L > 0 && (SHARD ||
  (CROWN && !hidden))` alimenta `sees` e a caça (`LX/LY = PX/PY`). O
  fragmento é o material ERRADO e chia ONDE ESTÁ — a sombra não o cala; a
  coroa respeita o esconderijo de sempre (imóvel em sombra/escombro, o farol
  se apaga e ela persegue onde você ESTAVA). Com o ping, a posição pode
  envelhecer entre os pulsos: `lost_track` virou `at_lk && !sees` para os
  dois — a coroa solta o rastro ao chegar e o próximo ping re-acende (a
  caçada é eterna; o GPS é que virou pulso).
- **O coração acelera junto** (`heart_tick`, `src/fear.rs`): enquanto
  `PING_L > 0`, o período desce ao piso (`HEART_MIN_T` 4 ticks) e o disparo
  do ping zera `HEART_T` — a primeira batida é a do ping. O chiado do metal
  é o evento 38 (JS); o `STATS[20]` continua sendo o gate do pulso.
- **Gate**: o smoke prova o ping do fragmento (liga, entrega o tile exato
  com o jogador imóvel numa sombra, dura, expira, e o coração galopa) e o da
  coroa (cadência no dobro, tile exato, re-acende a caçada no ping seguinte
  e a sombra cala); o cenário de silêncio existente revalida "sem material,
  sem ping". A régua da cadência do pulso ignora as batidas forçadas do ping
  (só as janelas quietas medem a distância).
- **Números**: bench 40 jogos antes → depois — normal 0/40 vitórias, 28 →
  27 mortes {12,9,7} → {13,8,6}, 12 → 13 travados, nv2+ 14/40 → 14/40;
  extrator 21/40 → 20/40 extrações, 12 → 12 mortes, 7 → 8 travados (o
  fragmento agora cobra no caminho; a fase 8 rebalanceia).

### 3.2. front-end web

O front é `web/index.html` + `web/game.js`: canvas de 56x32 células (12x18
px), loop `requestAnimationFrame` com acumulador de tick fixo (140 ms),
render por diff byte-a-byte e áudio sintetizado disparado pelos eventos do
WASM. JS puro (ES module), Canvas 2D, WebAudio e CSS, servido estático
(GitHub Pages ou `python3 -m http.server -d web 8000`). As decisões:
- **`type="module"` no script** — o boot usa top-level `await` para carregar WASM.
- **Tick por acumulador de passo fixo**: a cada 140 ms roda um `pfb_step` com
  o input atual; ficar sem input TAMBEM gera tick — imovel e uma acao
  (esconder), e o mundo continua vivo quando o jogador para.
- **Diff de render nasce no Rust** (desde a migracao): `diff_pass()` roda no
  fim de `render()` e publica `DIFF` (bit0 = repinte integral; bitmap de
  celulas de TELA mudadas, sticky ate o ack). O JS pergunta `pfb_diff_ptr()`,
  repinta o marcado e os attrs animados (pulso/blink/tosca/agua/fantasma,
  que sao COR NO TEMPO e nao mudam byte), confirma com `pfb_diff_ack()` e
  nunca compara byte nenhum: o `prevGrid` morreu.
- **Camera segue-jogador nasce no RT**: viewport FIXA 56x32 (o canvas de
  sempre); `cam()` clampa `PX/PY` nas bordas do andar e publica `DIFF[1]/[2]`
  — mudou andar/dims/janela => bit0 (repinte integral). Mapas maiores
  (esgoto 80x44) deslizam sob ela. A VOZ na última linha da tela (a da
  cabeça, os pensamentos) mora na UIROW exportada pelo WASM: com a camera,
  a ultima linha do mapa nem sempre esta visivel.
- **Paletas por tema** (`PAL_CASTLE/PAL_DUNGEON/PAL_SEWER/PAL_CAVE`, mesmos
  indices de
  attr): a troca de andar troca a referencia de paleta + `needsFull` — o CRT
  veste a cor do lugar (ambar rico / ambar seco / verde-lodo / pedra umida de
  caverna).
- **Tela da logo mora INTEIRA no JS** (`logoFrame` em `game.js`): o cartão
  de entrada VHB antes da cutscene, e o WASM também não sabe que ela
  existe — sem estado novo no RT, sem ABI, sem smoke. Nasce ATIVA no boot
  (`logoActive`); fundo preto, a marca ASCII no centro (fonte 46px, halo
  ambar, fade-in 1.4 s) e o convite só depois da marca assentar. O
  AudioContext só desperta num gesto: o PRIMEIRO gesto da página acontece
  AQUI — e a trilha da abertura nasce na logo, não na cutscene (o cartão
  entrega a tela só depois de `LOGO_HOLD` 3.4 s com `AC.state ===
  'running'`; `setMusic('abertura')` com o mesmo id não recomeça, então a
  música atravessa logo → intro sem costura). Tecla nenhuma age na logo:
  ela engole input para não vazar no menu adormecido, e não há skip —
  o cartão é curto e a música garante o mínimo de exibição. A entrega
  NÃO depende do som: o despertar do áudio falhou (webview sem Web
  Audio, API ausente) não prende o jogador — `LOGO_MAX_WAIT` 12 s após
  o gesto entrega a intro muda (o retry do despertar desiste em 10 s).
  A marca vive
  com um FANTASMA cromático permanente (vermelho/azul em `lighter`, bem
  suave, deriva lenta do desgaste) e tem GLITCH SUAVE próprio (régua
  irregular, raro e curto: 160-420 ms a cada 3.8-9.5 s; o primeiro rasgo
  nasce logo no assentar da marca — o clique rápido também o pega):
  no rasgo o fantasma engorda e fatias horizontais de `drawImage`
  CONTIDAS na caixa da marca rasgam o sinal — o convite "pressione
  qualquer tecla" é texto de sistema e não sofre a interferência.
- **Cutscene de abertura mora INTEIRA no JS** (`web/cutscene.js` = dados;
  engine em `game.js`): apresentação pura, o WASM não sabe que ela existe —
  sem estado novo no RT, sem ABI, sem smoke. Roda ANTES do título
  (`stats[0]===0` o tempo todo; o menu fica por baixo, adormecido).
  **Interação:** ENTER/espaço revelam a página da caixa de diálogo e, na
  tecla seguinte, viram a cena; ESC pula tudo — sempre depois de uma graça
  de 2.5s (o clique de foco da aba e o enter reflexo de "começar" matavam
  a abertura no primeiro segundo; bug real, morto com prova). As cenas são
  pixel-art sombreada 56×22 — a CÉLULA é o pixel (12×18), dithering Bayer
  faz o degradê e meios-blocos (█▓▒░●) são os tons — com paleta própria
  (`CUT_PAL`, mesmos índices de attr) reusando `colorFor()`: coroa pulsa,
  água ondula, pálido respira, olho vermelho pisca DE GRAÇA, porque é a
  mesma régua da tela de título. O texto da lore é a única voz narrativa
  em tela que conta história — e mesmo assim só cheira: a verdade de
  bastidor vive no LORE.md (§10), o tabu em tela (§9.3) vale pra ela.
  Autoria: a mesma arte imprime no terminal (`scripts/cutscene_preview.mjs`),
  browser é a conferência final.
- **CRT em CSS puro** (scanlines `repeating-linear-gradient`, vinheta
  `radial-gradient`, flicker por keyframes): custo ZERO de runtime vs shaders.
- **Paleta monocromatica (familia #ffb000) sobre #050200**; a EXCECAO e a
  serpente, em vermelho para saltar do monocromo: cabeca `B` `#ff2e00`, corpo
  `~` (attr 11) `#bf1600`; escadas pulsam; attr 9 pisca. A COROA (attr 5)
  brilha forte: duas ondas de brilho fora de fase, pico ~1.4 (o amarelo
  beira o branco) com minimo 0.6 (nunca apaga) + HALO ambar no canvas
  (shadowBlur 9) — no acervo ela nao se confunde com o osso '¶' (attr 12,
  estatico e baixo). Tile LEMBRADO (DIM) nao tem halo: a memoria nao
  ilumina. A coroa-fantasma das alucinacoes usa o MESMO attr 5: a mentira
  herda o brilho por construcao (indistinguivel do real).
  - **Serpente em 3 efeitos JS** (baratos: ~25 glyphs/frame, so quando visivel):
    sombra de glyph deslocada (+3px quase-preta = "saltando do CRT"), halo
    `shadowBlur` vermelho e onda de brilho que percorre os anéis a partir da
    cabeca (+ tremor sub-clinico de ±1px). O corpo/cabeca entram no grupo
    "repinta todo frame" do diff.
  - **Glitch raro e curto** (eventos 5/14/15/16): ~0.25 s de fatias horizontais
    deslocadas (`drawImage` de si mesmo) + ghost cromatico da cabeca; ao
    terminar, remontagem total (`prevGrid.fill(0)` + `needsFull`).
- **`AudioContext` so no primeiro gesto do usuario** (exigencia dos
  navegadores). Drone grave (55/58,3 Hz triangle + lowpass) e o "hum" do castelo.
- **Ambiente sonoro por tema** (`setAmbience`): troca de andar => fade das
  trilhas velhas + arranque das novas. A MÚSICA mora em
  arquivos próprios tocados pelo MAESTRO `web/music/conductor.js`
  (registro de trilhas + fade 0.4 s + geração que mata correntes de scheduler
  velhas; o glue só mapeia estado de jogo → id e chama `setMusic`):
  `track-titulo.js` (título/controles/escolha de andar), `track-abertura.js`
  (a cutscene da porta — nasce no primeiro gesto NA LOGO, a tela que abre a
  página, já que o `AudioContext` só desperta em gesto, e atravessa logo →
  cutscene sem recomeçar; `endCutscene` troca para o título, no fade). A
  abertura tem FIM COMPOSTO: faltando ~6.5 s da última cena, o
  glue chama `musicCoda()` e a trilha executa a cadência escrita que acha
  a tônica junto com o fade (trilha pode expor `coda` no handle,
  opcionalmente — o título não tem). O TÉRREO também tem trilha do
  maestro: `track-terreo.js` (dungeon synth nórdico SEM pulso, Ré menor
  contínuo com o título — o drone nasce no mesmo D2 e a tônica passa no
  fade da entrada no jogo), mapeada em `th === 0`, e a MASMORRA também:
  `track-masmorra.js` (dark ambient de descida ASSOMBRADO — a prisão
  política da era que caiu: o coração fundo batendo e os sussurros dos
  calados por dentro voltando, por baixo do SILÊNCIO PERTURBADOR; a
  tônica desce de andar em andar), mapeada em
  `th === 1`, e o ESGOTO também: `track-esgoto.js` (dungeon synth
  aquático e ESTRANHO — a lenda antiga da água: coro pela cor de
  Phrygia, Eb/Cm por dentro do Dm, melodia que escorrega pra nota e
  ECO moderado de canal, delay 0.38 s — o gotejar do glue usa o eco do
  castelo, 0.17 s), mapeada em
  `th === 2`, e a BOCARRA também: `track-bocarra.js` (war dungeon synth de
  TAMBORES NA FRENTE — referência Vikorra Doom, "From the Realm of Dust and
  Darkness": o acervo é campo de batalha antigo que a criatura recolheu,
  os tambores de guerra mandam no salão com membrana/couro/sombra
  sintetizados por compasso em scheduler, drone de poeira funda embaixo e
  corno raro e curto por cima; anti-massa: três camadas com faixa e ganho
  próprios), mapeada em
  `th === 3`; e os FINS também têm trilha do maestro: `track-derrota.js`
  (a coda da morte, mapeada em `th === -1` com estado 2 — os motivos do
  título RECONHECIDOS e depois ENGOLIDOS: o mesmo drone D2+A2+D3 com o
  lowpass afundando 380→95 Hz, o ostinato do título inteiro e depois um tom
  abaixo com os passos esticando até tombar em D3, a frase da flauta que sobe
  e não resolve, o sino rachado, o tambor fundo fechando; peça one-shot
  ~22 s que termina em silêncio) e `track-vitoria.js` (a coda da vitória,
  `th === -1` com estado 3 — os mesmos motivos RESOLVIDOS em ré maior, a
  tierce de Picardie: o lowpass ABRE 380→1100 Hz, o ostinato repete com F# e
  cadencia com C# até D4, a flauta canta a frase 1 do título inteira e
  responde com a frase 3 virando o Bb em F#, os sinos tocam a tríade D5-F#5-A5
  e o acorde maior assenta no drone; one-shot ~30 s que assenta e apaga suave
  no fim — a tela fica muda até o ENTER, igual à da morte).
  As codas são peças de timeline único (tudo agendado no `start`, nada
  re-agenda — `timers: []`): o ENTER que reinicia mata o que estiver vivo no
  fade do maestro; a peça do térreo mora DEBAIXO do
  vento (camadas mais baixas que o título, nenhuma voz na faixa do
  assobio da fresta). Primeiro passo da modularização do
  glue por domínio; trilha
  nova = arquivo em `web/music/` + 1 linha no `TRACKS` do maestro. A
  ambiência de andar (vento/
  goteiras/acervo) segue inline no glue — extração vem depois.
  Terreo: VENTO (corpo grave de ruído em lowpass duplo em cascata +
  assobio de fresta em bandpass 1750 Hz, rajadas irregulares sem LFO de
  ganho algum; a trilha do maestro entra por baixo). Masmorra: SILÊNCIO PERTURBADOR
  (estalo de pedra a cada 16-40 s; SFX abafados a 0.7 no bus `sfxBus` — o
  silencio sepulcral contrasta com qualquer barulho; a trilha da cripta
  corre por baixo dele — assombrada (os sussurros dos calados por
  dentro), mas nunca na frente). Esgoto: GOTEIRAS (ping
  agudo com eco de cisterna, gota dupla ocasional), que PARAM quando ela esta
  de caca perto — a trilha da lenda aquática corre por baixo, fora da
  faixa do ping (o eco dela é próprio e moderado: o canal não é
  catedral). BOCARRA: a morada do TETO ALTO (bus `buildCaveAir`, uma
  vez por visita; tudo morre com a troca de tema e as correntes de timer
  carregam GERACAO — um vai-e-vem rapido de andar nao ressuscita corpo
  velho) — ping gordo (gota grave
  e densa com eco de lago), vento grave constante com deriva de afinacao
  (lowpass 120 Hz, sem LFO de ganho algum), eco de caverna propria
  (delay 0.38 s, feedback 0.45 — o som nao acha parede nenhuma), a
  RESPIRACAO do acervo (rumor grave a cada 8-20 s em scheduler sorteado,
  swell one-shot) e a DISSONANCIA: dois pares de senoides desafinadas
  (82/87.3 Hz batendo ~5/s e 1740/1758 Hz batendo rapido) em ganho fixo e
  discreto — o desconforto vive do batimento de frequencias, nunca de
  amplitude pulsante (a mesma regra do vento). E o VENTO GRANDE (o tamanho
  das cavernas): corpo gustado ao nivel do vento do TERREO (gain ~0.05,
  highpass 100 para o fundo rum/dissonancia seguirem audiveis), rajadas
  5-15 s que abrem o corpo a 460-740 Hz e crescem o assobio 720 Hz — cada
  onda por caveIn devolve o eco de 0.38 s; ELA cacando, a rajada nao sai.
  Por baixo do ar, a TRILHA do acervo (track-bocarra.js): os tambores de
  guerra mandam no salao (quase secos: eco proprio wet 0.2) e moram fora
  do ping das gotas. Gota/respiracao prendem quando ela
  caça. Passos respingam na agua (`T_WATER` sob os pes); no acervo, passo
  em osso soa CRAQUE (o osso cede e rola) e passo em corpo soa MUSH
  molhado (a carne cede, o grude estopa) — o tile sob os pes decide
  (0xA5/0xB6 via mapview), e correndo o WASM delata em paralelo (r=16/17).
- **Todos os sons sao sintetizados**: oscillator + gain envelope + StereoPanner.
  Zero samples (binario web leve). Coracao (o pulso do fragmento OU da
  coroa, decidido no RT —`heart_tick`, evento 24): intervalo/volume/pitch
  pela distancia chebyshev; pan pelo sinal de dx (direita/esquerda). O
  lub-dub corta o ar de teto alto do fundo por camada: o corpo AUDIVEL
  mora na banda da pele de tambor (acima do rumble, abaixo do silbo) —
  baque curto de band-noise (380 -> 290 Hz, deriva por proximidade) +
  "bomp" de square (168 -> 72 Hz colado); o sub-senoide (74 -> 50 Hz)
  apenas pesa, para quem tem caixa com grave (em laptop os 50-74 Hz
  fisicamente nao saem — por isso o batido mora no MEIO). Volume piso
  0.11 a pico 0.32: o coracao e o som DO seu corpo, nao pesa sobre o
  marketplace do lugar.

### 3.3. testes headless

Os testes rodam em `scripts/smoke.mjs` (gate), `scripts/debug6.mjs` (bancada
de vitória), `scripts/fear_bench.mjs` (bancada do medo),
`scripts/winrate_bench.mjs` (bancada da vitória por loadout) e
`scripts/js2rust.mjs` (auditoria JS->RUST). Eles rodam o MESMO binário do
navegador direto no Node. O smoke valida regras por cenário e um bot joga do
zero até vencer. Bot: BFS que EVITA a zona de perigo (LOS<=9 ou dist<=3),
replanejamento a cada 6 passos, esquiva geométrica com eixo travado, desvio do
tile quando o alvo está sob os pés.

O fear_bench roda o mesmo bot com telemetria por tick do medo (nivel, pico,
alucinacoes nascidas/evaporadas) — e a prova numerica de que um ajuste de
balance torna o medo VISIVEL sem matar o bot (ver secao 3.6). Desde a fase 8
ele tem cinco cenarios: `normal` (o playthrough da coroa), `extrator` (o loop
da extracao parcial), `cacado` (o extrator que luta todo NPC encostado),
`briga` (a Guarda x Cova chamando ELA) e `exame` (o leitor da rara) —
`node scripts/fear_bench.mjs 40 <modo>`.

O `difficulty_bench` mede a RAMPA por fase: a IDA (do primeiro andar do tema
ate o fim dele; na Bocarra, a coroa) e a VOLTA com a coroa (do ultimo andar
do tema ate sair dele), com o mesmo bot, as mesmas seeds e duas sacolas
(`bag=0` e `bag=4` — os Cova e o Beira-rio mudam de presa com a carga). E
relatorio, nao gate: `node scripts/difficulty_bench.mjs [n] [wasm=path]
[bag=0,4]`. Medida de 160 seeds com a sacola do perfil real (castelo 0,
masmorra/canais/bocarra 4): ida 74% · 65% · 47% · 44%; a volta com a coroa
e 100% no portao, 51% na masmorra, 69% nos canais e 36% na Bocarra — o
trecho mais mortal do jogo. A regua e a ORDEM, nao o numero absoluto (o bot
e cego e sem estante): a ida cai ~9-18 pontos nas duas primeiras pernas e
so ~3 na ultima (canais -> Bocarra), a mais plana da rampa.

O `winrate_bench` fixa o loadout pelo MODO DEBUG (`pfb_debug_start`: arma,
armadura, sacola, fragmento, coroa e andar) e mede a tentativa da coroa —
pegar o `§` no acervo e voltar ao portão do térreo vivo. Todas as células
rodam as MESMAS seeds (ímpares: `pfb_debug_start` faz `seed|1`), então a
comparação é pareada e o McNemar da célula contra a primeira é o que separa
efeito de ruído: com a taxa de ~5% e 400 seeds, nenhuma diferença de loadout
passa do ruído; com 2000 pareadas, a sacola já mostra a dose-resposta.

Nota sobre o cenario do sibilo (evento 22): a GEOMETRIA E COMANDADA por
design — teletransporte discreto dela a 3 tiles (debug_bas_place nao ticka o
jogo) porque ela raramente re-entra no raio de PERTO por passeio natural numa
janela curta. A fidelidade da cadencia (períodos, silencio proposital de 38%)
vem da DISTRIBUICAO por seed (40 tentativas, padrao dos cenarios brake/
playthrough), nao do passeio organico. O lado negativo (fala com d > 6 = gate
do raio quebrado) e checado tick a tick.

Notas sobre a auditoria JS->RUST (`scripts/js2rust.mjs`): varre o glue
estaticamente (zero deps) e apresenta o que NELE toca decisão de jogo —
duplicatas de `theme()` (limiares de andar), entropia de browser alimentando
`pfb_*`, e qualquer escrita do JS em `stats[]` (violação dura: o estado é do
RT). Cada candidato recebe veredito sugerido com racional, e a decisão é do
MANTENEDOR (`--decidir` / `--responder`), registrada em
`scripts/js2rust_decisions.json`; `--aplicar` só executa RECEITA VERIFICADA
(padroes conferidos antes de qualquer escrita — código mudou por baixo, falha
limpa sem editar nada), e `--gate` devolve 1 se houver candidato sem decisão.
Funções de apresentação (áudio/input/render/cutscene) nascem VERDES por
contrato — o que é glue legítimo mora na KB da ferramenta com o porquê.

O mesmo WASM serve os dois universos — bug de navegador reproduz no node (e
vice-versa) — então o gate é real, não simulado.

### 3.4. sistema de suspense e furtividade

O suspense e a furtividade são subsistemas de `src/basilisk.rs` (IA, ruído,
escombro) mais HUD e eco em `web/game.js`. O basilisco deixa de ser
"perseguidor sempre colado" e vira predadora de imprevisibilidade: patrulha
por salas, caça o seu PASSADO (não você), ouve por rota (paredes importam), e
o jogador ganha passada silenciosa, corrida com fôlego e esconderijos de
escombro. Os pilares (constantes tunáveis no topo de `src/consts.rs`):

- **Patrulha por salas** (`pick_next_room`): o mapa se divide nos rects de
  sala da geracao; ela rota sala a sala, fareja (PLOITER) e escolhe a
  proxima. O sorteio soma o RASTRO do jogador: `PHIST[6]` e um anel de salas
  visitadas com carimbo de tick; a sala visitada recentemente vale
  `trail_weights()` por TEMA (castelo 7/2 · masmorra 14/5 · esgoto 21/8) —
  sala ha 20..140 ticks usa o peso "recente", ha 140..260 o "velho" (janela
  total: TRAIL_SCENT=260); a sala onde voce esta AGORA nunca e sorteavel.
  Daqui nasce o momento "entrei no quarto e ela acabou de sair": ela caca o
  seu passado, nao o seu presente. E `ear_cool()`: apos investigar, barulhos
  fracos sao ignorados por um tempo (impede a cola eterna passo por passo),
  por tema castelo 60 · masmorra 42 · esgoto 30 — nos esgotos ela acorda na
  hora. A farejada (PLOITER) e um SWEEP por pontos da sala (deliberadamente
  >= 4 tiles da cabeca, `pick_loiter_point`) com anti-retrocesso na patrulha
  (`bas_step_patrol`): mata o ping-pong de corredor.
- **Sibilo de perto** (`sibilo_tick`, basilisk.rs; EV_SIBILO=22): a fala dela
  num raio de 6 tiles (`SIB_R`) e decisao DO RT — periodos por coroa/medo
  (`SIB_PATROL_MS` 2400+d*180 · caça com coroa 1500+d*140 · clamp 1000..5200,
  o medo −140 ms/nivel piso 900). O relógio MIGROU junto: no JS era rAF
  (~16 ms de granularidade, `Math.random()` de browser), agora e o TICK do
  jogo (`ms / TICK_MS`) — deltas honestos da troca: a travessia do raio
  dispara no tick seguinte (atraso maximo <= 140 ms) e o piso de medo de
  900 ms vira 6 ticks = 840 ms; imperceptivel contra um sopro de ~2.3 s.
  E o SILENCIO DE PROPÓSITO: ~1 sopro em 3 nao sai (`SIB_GAP_PCT=38`, fora da
  caça com coroa), sorte no stream propria `rsib()` — a fala dela nao
  desgasta o rng do mundo. Vol/pan/brilho pela proximidade ficam no JS (a
  voz: dois sopros emendados + a "lingua" no fim, caso 22 do playEvent).
- **Cone de visao** (`in_cone`): ~120 graus na direcao do ultimo passo dela.
  O olhar letal e DIRECIONADO e o gate da morte e UNICO: `death(1)` exige o
  MESMO `eyes` da percepcao (raspa d<=2 / cone + LOS dentro de `sight_range`,
  com `hidden` e CORR!=1 engolindo o olho) MAIS a LOS VIGENTE pos-passo
  (`have_los` do master: a visao que o proprio passo dela quebrou nao mata,
  nem na raspa). O que caiu fora e o LOS bruto de quem o modelo ja considera
  invisivel — sombra parada a 3-4 e corredor entrado sem testemunha. Passar
  ATRAS dela nao mata — premia o flanco e atravessadas dramaticas.
- **Corredor escondido** (CORR, prova de entrada): pisar em corredor
  (`room_of < 0`, com `RN > 0`) registra se ELA viu entrar — o olho dela
  NESTE passo ou no anterior (`SEEN_LAST`: o dash de 2 tiles nao livra de
  quem viu a corrida). Entrou sem testemunha = CORR 1: la dentro o olho nao
  alcaca (`eyes = false`) — sem raspa, sem vislumbre, sem morte por olhar;
  so o toque (d<=1, sempre) e o barulho entregam. Entrada vista = CORR 2:
  caça normal. Voltar para sala zera (CORR 0). Com a coroa o cheiro segue
  dando a posicao — em PULSOS (fase 7, `smell` separado do `eyes`): ela
  CAÇA ate o toque, mas o olhar continua morto — farol, nao raio-X. Andar
  sem salas registradas (`RN == 0`) nao tem corredor para esconder. Espelho
  em `AI_DBG[8]`.
- **Ruido por rota** (`noise`): BFS no mapa real dela ATE a fonte (distancia
  de rota, nao chebyshev); cada porta fechada na linha engole -3 (max 2) e
  escombro engole -3. Ruido ALTO (correr r=15, abrir porta r=12, ou
  efeito>=10) entrega coordenada exata; ruido curto entrega so a VIZINHANCA:
  o centro da sala mais proxima — e em CORREDOR, a BOCA: o tile caminhavel
  da sala mais proxima ao som (minimo do DMAP no interior dela; andar sem
  salas cai no tile exato, como antes). O corredor escondido nao vira GPS
  por um passo manso. Ruido alto acorda ela sempre; ruido curto
  respeita o EAR_COOL. **Fase 4**: o som forte de NPC aponta o DONO —
  a caça dela vira dele, com histerese +3 e prazo ~60 ticks (seção 3.1.1).
- **Escombro** (`'%'`, T_RUBBLE / attr 12 cor `#54421c`): becos-sem-saida de
  2-4 tiles escavados em parede de corredor (`dig_pockets`, 1-3 por andar;
  regra de construcao one-way: vizinhanca lateral de parede, nunca encurta
  rota nem quebra conectividade). Andavel por VOCE; para ELA o BFS barra,
  exceto com prova fresca (RUB_EVIDENCE=30 ticks quando ela TE VE entrar ou
  ouve ruido alto vindo dali). Imovel ali, voce praticamente some
  (SIGHT_RUB_STILL=1).
- **Passada e folego**: SHIFT = sneak (anda a cada 2 ticks, ruido r=1);
  X/K = correr (dash de 2 tiles, ruido r=15, custo RUN_COST=6 por passo) com
  STAM (max 100) regenerando 2/tick; abaixo de PANT_AT=25: sem correr e
  ofego involuntario (evento 17 EV_PANT, ruido r=8 a cada 5 ticks). E o
  ACREVO DELATA: no acervo (tiles '¥'/'¶' da Bocarra), CORRER sobre osso
  emite ruido `BONE_CRACK_NOISE` (r=16) e sobre carne `CORPSE_MUSH_NOISE`
  (r=17), ambos `loud=true` — coordenada exata e alcance um tile alem da
  bota (andar/sneak em osso/carne e SO CENARIO: som no playEvent 1, sem
  noise() nenhum — o bot, que nunca corre, nao muda de jogo).
- **HUD**: no CANTO INFERIOR ESQUERDO, encostado na barra de UI, largura
  DINÂMICA (sem item abraça rótulos+réguas; com a coluna de contadores
  abre pra caber os quadros à direita, como sempre foi): cada régua leva
  o RÓTULO dela À ESQUERDA, em 8px âmbar VIVO alinhado à direita (a
  indicação que faltava — SOM / FOLEGO / MEDO / VIDA; sem saber o que a
  barra mede, ela é só decoração), medidor de
  SOM (3 casas grossas em placa escura com moldura, stats[10] — calar
  discreto/andar ambar/correr laranja PISCANDO no nivel maximo), barra de
  folego (stats[11]), barra de medo (stats[18], treme em nivel alto),
  régua da VIDA (stats[24], 0..3 — a do combate ENTRE HUMANOS; cheia é o
  vermelho do sangue e a 1 pulsa; ela nunca a lê: o toque e o olhar dela
  não negociam) e a
  COLUNA DE CONTADORES (a mudança do dono: CADA MOEDA com o próprio
  contador — um quadro por TIPO de moeda carregada, o glifo é o mesmo ¢
  e a COR É a origem: âmbar do tema/pálido/chumbo/osso, o contador no
  canto; § coroa ou ¤ fragmento com os seus quadros; a LISTA de quadros
  nasce no RT — `HUD_BOXES` via `pfb_hud_boxes`: o que o ladrão carrega
  e o que o códice dele conhece é decisão de jogo, o JS lê o buffer e
  desenha;
  a coluna CENTRALIZA na altura da placa e a placa CRESCE quando os
  quadros não cabem nas 57 de sempre; quadro nenhum quando não carrega
  nada) —
  desenhados no canvas (fundo do jogo, `drawHUD`), 100% dentro do canvas com
  margem própria. A dica contextual (uirow) mora no ESPAÇO QUE SOBRA da
  última linha à direita da placa: cabe, fica alinhada à esquerda; maior
  que a região, rola em letreiro (SÓ o render: o WASM continua entregando
  a barra inteira centralizada).
- **Echo do castelo** (JS): bus `echoIn` (GainNode) -> DelayNode de 170 ms
  com feedback 0.33 e wet 0.55 manda os passos corridos de volta ao master:
  voce OUVE seus proprios passos repetidos nos corredores vazios. O som do
  passo tem 3 intensidades (silencioso/andar/correr) dirigidas pelo medidor
  de ruido (e RESPINGA se os pes estao na agua do esgoto).

### 3.5. oito andares temáticos

Os oito andares nascem de `theme()` mais geração parametrizada e temperamento
(subsistemas de `src/consts.rs` e `src/gen.rs`). O castelo inteiro com IA
idêntica é uma escadaria; os temas dão geografia e curva de tensão: começa
fácil (térreo, fora do habitat dela), sofre na masmorra, vira sobrevivência
pura na cloaca, e a BOCARRA é o acervo, a casa da casa, com medo cravado e ela
mais voraz ainda. A coroa desce para o andar 8 (cama de corpo, no fundo da
Bocarra) e a vitória segue sendo escapar pelo `<` do térreo.

| # | tema | mapa | geracao | a besta |
|---|------|------|---------|---------|
| 1 | TH_CASTLE (Ruinas do castelo) | 56x32 | saloes amplos + pilares | quase adormecida: patrol 6/invest 4/hunt 3, ouvido 60, sibilo 1/90, rastro 7/2, olhar 3 (GAZE_R-1 — o tutorial ve de mais perto) |
| 2-3 | TH_DUNGEON (Masmorras) | 64x36 | ala de celas: 3 galerias de corredor largo empilhadas, celas 2x2 dos lados (trancada/aberta/meia/lacrada), 3-5 corredores de servico sorteados, descida em galeria/coluna sorteadas (a coluna re-rollada ate o campo de distancia desde o '<' dar a conta — ver "escada longe"), pocas rasas no andar 3; os Cova: 4-5 por andar (era 1-2 — a fase do meio nao podia ser a mais facil para quem carrega sacola) | a cacadora de sempre: 4/3/2, ouvido 42, sibilo 1/47, rastro 14/5 |
| 4-5 | TH_SEWER (Canais Envenenados) | 80x44 | 1-2 canais imperiais verticais (teto a fundo, largura/posicao sorteadas) com desabamentos (0-2 pedras por canal) e funduras '÷' (1-2 trechos, nao atravesaveis nem por ela); cavernas-bacia cortando o rio (uma garantida por canal, seca sobre a agua) + bacias/cisternas fora dos leitos; a Guarda: dupla no canal fundo e um guarda no primeiro (era dupla nos dois), a mare 1 em 3 (era 1 em 2) | CASA dela: 3/2/2, ouvido 30, sibilo 1/23, rastro 21/8, GAZE_R+1 |
| 6-8 | TH_CAVE (Bocarra Diabolica) | 88x48 | BLOB: 9-12 camaras irregulares (circulo desdentado, centro garantido=piso; separacao curta, a caverna le como rede) ligadas por TUNEIS TORTOS de random-walk com carimbo 2x2 (passagem estreita de 2 tiles, nunca fio de cabelo; 70% passo rumo ao alvo, 30% vaga; emergencia carve reto). REGRA DA REDE: depois da arvore que garante a conectividade, toda camara que ficou com UMA boca ganha a segunda (a mais perto ainda nao ligada) e 1-2 atalhos ligam o par de câmaras cuja rota mais contorna a distancia real — nenhum tunel unico separa a entrada da saida; no andar da COROA (8) os atalhos caem a 0 (6-7 mantem 1-2). Pocas/linguas de agua '=' do fundo; o ACERVO tem gradiente: 6-7 ~15% do chao em '¥'/'¶' (nucleos 42-53), e no 8 a densidade por tile CRESCE rumo a sala da coroa (12% longe -> ~58% perto; a cama 7x7 e os nucleos/avrelho fecham os 71-82% medidos perto do Ferro), nucleos 20-31 — a coroa no 8 dorme no MEIO DO MONTE (quadrado 7x7 = 48 tiles de '¶') | A CASA DA CASA: 2/2/2, ouvido 20, sibilo 1/10, rastro 28/12, GAZE_R+2, ganho de medo x1.5, MEDO CRAVADO em 100 na entrada — e não decai lá embaixo |

- **Mapas por tema** (`floor_dims`): castelo 56x32, masmorras 64x36, esgoto
  80x44, BOCARRA 88x48; todos os buffers
  em `N_MAX`, dims reais publicadas em `STATS[16]/[17]`, camera no JS.
  **REGRA DE UI**: as telas FORA de jogo (titulo/controles/morte/vitoria)
  sao compostas SEMPRE no viewport padrao 56x32 — `render()` volta `DIMW/DIMH`
  para `W0/H0` quando `STATE != ST_PLAY` (o JS fora de jogo le o grid como
  56 colunas; morrer no esgoto com stride 80 rasgava a tela em diagonal).
  `gen_once` restaura as dims do andar quando ele regenera.
- **A versão no título** (`render_title`): a dica de teclas fica na última
  linha interna (`H()-3`) e a versão fica ABAIXO da moldura (`H()-1`,
  `A_UI | DIM`), fora da linha pontilhada de baixo — sem disputar espaço com
  o menu nem com a dica. `VERSION` nasce de `env!("CARGO_PKG_VERSION")` em
  `consts.rs`: o `Cargo.toml` é a fonte única e a string é literal de build
  (zero alocação). O smoke lê o `Cargo.toml` e cobra a mesma string na
  linha 31 do grid.
- **Escada longe** (`lim_descida` + campo desde `'<'`): a descida `>` (ou a
  coroa `§`) NUNCA nasce colada na escada de entrada. Um `bfs` roda desde o
  `<` imediatamente apos o terreno ficar completo, e o LIM por tema (palacio/
  masmorra 16, esgoto 20, Bocarra 22 passos de ROTA) adjudica o lugar: a
  ultima sala mantem preferencia, mas se o campo a julga perto (ou
  inancavel: centro caiu em pilar), migra para a sala mais afastada
  registrada no campo; na masmorra, a coluna da galeria sorteada re-rola
  (12 sorteios no maximo) ate dar a distancia. Soft: sem candidato ao
  limiar, a ultima sala FICA ONDE ESTA (não migra para a melhor) — nunca
  trava a planta nem regenera andar por causa disso. O ACERVO da Bocarra enche DEPOIS da escolha da
  coroa (a ancara do gradiente e a coroa de verdade, migrada ou nao).
  Seeds antigas compram plantas novas (RNG reciclado em lugar diferente);
  gate de regressao no smoke ("escada longe") varre seeds x andares.
- **Bocarra em rede** (regra de construcao da TH_CAVE): a arvore de tuneis
  liga todas as camaras (a conectividade e requisito), e em seguida cada
  camara que ficou com UMA boca so ganha a segunda, ligada a mais perto que
  ainda nao e vizinha; 1-2 atalhos extras ligam o par de camaras cuja rota
  mais contorna a distancia real. O efeito mede-se em fluxo: entre `'<'` e
  `'>'`/`§` ha sempre dois caminhos de tiles disjuntos (bancada de 120
  mapas: corte minimo 2-4; a arvore antiga dava 1 em todos). O gate "bocarra
  em rede" roda 8 seeds x 3 andares e reprova qualquer tile unico que corte
  a entrada da saida. A regra existe pela fuga: com a besta numa boca, a
  camara ainda tem a outra.
- **Fragmento sombrio** (`¤` = 0xA4, attr 5 — o MESMO attr da coroa: o
  MESMO brilho = a MESMA matéria, por construção): o achado da run. **O
  castelo inteiro guarda NO MÁXIMO UM por run** (`SHARD_FLOOR` em
  state.rs: o u8 guarda O ANDAR que o brotou — 0 = nenhum; a semente
  morre só no `pfb_new_game` de um destino novo): após o broto, nenhum
  outro andar o repete — e a semente não olha SEEN: nem visto nem pego,
  a regra é do broto mesmo. O andar de origem o REBROTA idêntico a cada
  regeneração; o rebrote desconsidera a raridade — é o MESMO achado de
  volta — e isso cura o retry da gen_floor, que descartava o mapa de
  uma tentativa já cravada. Nasce no FIM de `gen_once`, na stream
  PRÓPRIA do achado
  (`shard_roll`, seed do andar + sal — nenhum rolagem do mundo desanda; e
  a stream aquece: os 3 primeiros draws são descartados pois o 1º roll do
  xorshift é função LINEAR do seed em GF(2) — seeds vizinhas saíam
  casadas, a varredura contígua do gate mediu ~2x a taxa real),
  com raridade escadinha nos andares 1-4: 1/4 no térreo · 2/5 no 2 · 1/2
  no 3 · COBERTO no 4 (um, e um só — se nada brotou antes: TODAS as runs
  do gate saem com o seu um, 48/48); dos 5 para baixo NUNCA (o fundo já
  pulsa por si — a coroa é a matéria toda). Posição em duas caras de
  aleatoriedade: a ZONA é uma grade 3x3 do mapa (uniforme, 1/9 cada — a
  REGIÃO de spawn é sorteada por broto e o tile sai de dentro dela; o
  par de bandas de rota pintava um anel em volta da entrada: 58% à
  esquerda-alta no andar 4, 1% no canto oposto — pós-zona: 9/9 zonas
  vivas no gate, share por zona 7-16%) — e a rota >= 10 do '<' é lida no
  CAMPO FINAL (o gen_once re-corre o bfs depois de dig_pockets: os
  becos abrem atalhos andáveis e o campo da ordem era rascunho — a
  regra é sobre o mapa que fica). O tier limpo proíbe as salas de
  entrada, de descida/coroa e de nascimento DELA (o item não nasce sob
  a boca da guarda); piso seco em rota sempre (`T_FLOOR`; escada
  [zona·limpa, limpa, zona, 10+, 0] de fallback). Prova em gate +
  bancada (480 seeds espalhadas): presença 22.3/39.8/49.8/100%. NINGUÉM
  nasce sobre ele (`spawn_clear` em grid.rs: nem ela (place_basilisk,
  com varredura inteira de último recurso), nem fantasma, nem falso B,
  nem coroa-fantasma — o achado é do ladrão; ela ATRAVESSA o '¤' em jogo
  normalmente e as mentiras
  mentem só de longe). `near_tile` já o conta entre os tiles especiais
  (trava de ordem: dig_pockets roda antes, mas a lista protege).
  Pisar no `¤` pega-o: `SHARD = true` +
  `EV_SHARD` + o pulso `heart_tick` liga (mesmo efeito da coroa).
  `STATS[20]` expõe "carrega o que chia" (fragmento OU coroa).
- **Agua** (tile `'='` / attr 13, e fundura `'÷'`= 0xF7 / attr 13): nos CANAIS
   IMPERIAIS do esgoto sao 1-2 rios verticais de teto a fundo: leito de 1 a 5
  de largura com MARGENS SECAS de alvenaria (1-3 de cada lado, pisaveis) e
  lados que meandram devagar (o leito nao e reta de regua); os corredores que
  os cruzam mantem o leito (ponte molhada). O grafo de caminhabilidade nao
  muda — agua e pisavel — mas caminhar nela acelera ELA (`speed_now`: -1 no
  periodo => 1/1 tick na agua) e respinga o passo do jogador. FUNDURAS (`÷`)
  nao sao pisaveis NEM por ela e afundam a GALERIA INTEIRA (margens incluidas:
  a seca nao da a volta); desabamentos (pedra) fecham margem e leito juntos
  em MONTINHO IRREGULAR: cada linha sela o leito que meandrou nela, borda
  escalonada a sorte e cacos de '%' fora do monte, partindo cada rio em
  pedacos que se religam pelas cavernas-cortadoras.
- **Temperamento por tema** (tabelas `speed_patrol/invest/hunt`, `ear_cool`,
  `hiss_mod`, `trail_weights`, `gaze_r`): um lugar = uma besta diferente;
  fora do habitat (terreo) ela e quase decorativa, na casa dela (esgoto)
  mortifera.
- **Nomes de andar** (`floor_name` + `ARRIV`): ao chegar num piso novo, o
  nome ("RUINAS DO CASTELO", "CANAIS ENVENENADOS"...) fala na barra de UI por
  18 ticks; depois a voz da cabeça toma o lugar (pensamentos — seção 3.7).

O contrato de balanceamento é o `node scripts/smoke.mjs`: o bot joga com a
MESMA IA que o humano enfrenta, então qualquer tunagem de constante precisa
passar no gate.

### 3.6. medo e loucura

O medo é o subsistema de `src/fear.rs` (`fear_update`, `fear_haunt`,
`phantoms_tick`, `render_phantoms`) mais HUD e áudio em `web/game.js`.
Exposição à besta sobe o medo; ausência desce, mas devagar, e quanto mais alto
o nível, mais lenta a queda (histerese do susto). O medo tem dois CHÕES que ele
jamais desce abaixo (regra "o susto fica preso no corpo"): o TRAUMA (metade do
pico histórico da run, `FEAR_PK/2`) e o PAVOR AMBIENTE (`AMBF`, teto por
profundidade). E o **TOPO NÃO MATA**: em 100 de medo nada acontece além do
próprio teatro do pavor no máximo (`COLAPSO` — decisão de design: o medo
atrapalha e fascina; a morte é trabalho dela, `DEATH_R` 1/2).

Os pilares (constantes tunáveis no topo de `src/consts.rs`, prefixo
`FEAR_`/`PH_`):

- **Exposição**: visao mutua sobe por faixa (d<=3: +7, d<=8: +3, d<=12: +1;
  sem LOS mas d<=3 "halito de costas": +2; escamas visiveis +2; EV_STINGER
  pico +15). Nos habitats dela (esgoto e BOCARRA) ganho x1.5.
- **Queda**: 8 ticks calado comecam a acalmar; nivel 0: -2/2 ticks · nivel 1:
  -1/2 · nivel 2: -1/3 · nivel 3: -1/5 · nivel 4 (COLAPSO): -1/6, a mais lenta
  de todas — desce sempre mais lento do que sobe; e para no chão (trauma
  ou pavor ambiente, o que for maior).
- **Trauma (`FEAR_PK`)**: todo ganho marca o pico; a queda NUNCA leva o medo
  abaixo de METADE dele. Uma caçada até 60 deixa o jogador assombrado (30)
  para sempre — cicatriz, não sentença — e a espiral de terror acumula entre
  andares.
- **Pavor ambiente (`AMBF`/`AMBT`)**: sem exposição, o medo rasteja +1 a cada
  `FEAR_AMB_N` ticks até o teto `FEAR_AMB_CAP` da profundidade (terreo 6 ·
  masmorras 12/18 · esgoto 24/30 · BOCARRA 50). Monótono na run: voltar ao
  térreo não desaprende o que o fundo ensinou. E a BOCARRA CRACA — pisar no
  acervo (6-8) publica `FEAR = FEAR_MAX` e `FEAR_PK = FEAR_MAX` direto
  (flow.rs `enter_floor`): o nivel 4 nasce na chegada e o chão de queda lá
  embaixo é `FEAR_MAX` (fear.rs — o medidor não decai no fundo do fundo). Ao
  subir de volta, a cicatriz é METADE do pico (50): o teto ambiente do acervo
  fica em 50 de propósito — o horror da descida marca a volta em 50, não
  envenena o resto da run em COLAPSO inteiro. O medo nunca mata.
- **Freio do limiar (`fear_absorb`)**: lá em cima TODO susto rende menos —
  72+: metade, 86+: um quarto; e susto MIUDO (creep sem LOS d<=3, escamas do
  rastro: gain < 3) NÃO empurra o topo de jeito nenhum. O COLAPSO só avança
  por aquilo que o jogador VÊ — chegar a 100 exige vê-la de novo e de novo
  ao longo da run (de ~7 ticks no rosto dela para uns 16+, intercalados por
  andares). Aplicado nos dois caminhos de ganho (exposição e spike do
  EV_STINGER).
- **Niveis** (0..4): 30 assombrado · 55 paranoico · 75 panico · 100 COLAPSO
  (NAO mata — teatro máximo: FOV raio 6, soluco sem parar (ruido r=2),
  glitch-fantasma (EV_BODY sem corpo em tela), tudo tremendo). A decisão
  central: o medo é a DECORAÇÃO do horror; a morte é trabalho dela.
- **Pele (CSS, `fearScreen` em game.js)**: o #wrap inteiro treme (duas
  senoides desafinadas; amp 1.4px nv2, 2.6px nv3) e a vinheta #fearv(vermelho
  radial) fecha pulsando com o batimento (nv2 0.12+-0.06, nv3 0.30+-0.10).
  Fora do grid de propósito: complexidade nenhuma no WASM, efeitos nenhuma na
  logica — e sobrevive ao render incremental (overlay, nao celulas).
- **Alucinacoes — rendem no GRID de render, NUNCA em MAP/SEEN** (a logica,
  BFS/IA/gaze, jamais as ve; os fantasmas nao bloqueiam nem entregam nada):
  fantasma 'o' (attr 14, A_GHOST: trespassa paredes, evapora a d<=2, fora do
  VIS escurece como tile lembrado; TTL longo e 50% dos passos vem NA DIRECAO
  do jogador — eles assombram VOCE, mas evaporam antes de alcançar), falso 'B'
  (attr 7 do real: o sibilo dele nao responde, nao gera glitch de corpo, nasce
  so com a real a >12 tiles), coroa-fantasma (T_CROWN com attr 5 real, estatica,
  a 8..14 tiles em corredor LEMBRADO — spawn exige SEEN==1 e fora do VIS, senao
  o render a desenharia num buraco nunca visto; evapora a d<=2 — a ilusao de
  vitoria custa folego e ruido r=15 se voce correr atras, fechando a espiral
  com a IA dela).
- **Cadencia de spawn** (tabelas PH_*): fantasma 1/30 · 1/18 · 1/12 · 1/9 por
  nivel — paranoia Lenta e presente desde o grau baixo (max 2/3/4 em tela;
  NV1-2: 1 em 4 nascimentos entra A LUZ, o vislumbre no seu campo); falso B
  entra ja no nv1 rarefeito e sobe: 1/120 · 1/25 · 1/18 · 1/13; coroa
  1/45 · 1/30 · 1/22 (NV 2+); bafarra (EV_WHISPER sem fantasma) 1/240 ·
  1/25 · 1/20 · 1/14 · 1/10 — no CALMO ela e o "foi impressao minha?"; corpo
  falso (EV_BODY center-pan: arrasto separado de lugar nenhum) 1/240 ·
  1/150 · 1/60 · 1/40, metade sorteada: passos que nao existem. Tudo isso e
  APRESENTACAO: nenhuma restrutura na IA — o bot segue vencendo igual.
  PH_CD=10 espaça os nascimentos; cores no attr 14 da paleta por tema (JS).
- **Bancada de balance** (`scripts/fear_bench.mjs`): 40 jogos do bot surdo do
  debug6 com telemetria do medo (ticks por nivel, pico, alucinacoes nascidas).
  Evolução do ajuste, 40 jogos SEMPRE com 16/40 vitorias: baseline 94% dos
  ticks no nv0, 3/40 com alucinação, coroa 0/40 → trauma+pavor (19/40
  alucinando) → cadencias+freio do limiar (23/40) → terço do pico + "só a
  visão empurra o topo" (23/40, 102 fantasmas) → paranoia do grau baixo + "o
  TOPO NAO MATA": 33/40 jogos alucinando; nos jogos RESOLVIDOS (36), o medo
  mora em 81% no nivel 0 e teatraliza ~19% do tempo (nv1-4), o COLAPSO
  propriamente dito e 1.0% — decoracao dramática, nunca carcere. As mortes do
  bot sao exclusivamente dela (gaze/toque; o motivo 3 foi removido: o medo
  nunca mata). 4 jogos ficam TRAVADOS no dodge infinito do bot surdo (bancada
  apenas: o contador `travados` os segrega — o jogador humano não os vê).

- **A bancada da fase 8** (os cenários novos, 40 jogos cada no binário
  atual — depois da rampa progressiva e do duelo com gear): `normal` 0/40,
  32 mortes {19 olhar, 6 toque, 7 aço}, 8 travados, nv2+ 15/40, pico
  mediano 35; `extrator` 17/40 extrações, 14 mortes {6 olhar, 8 aço},
  9 travados; `cacado` 17/40 extrações, 16 mortes {7 olhar, 1 toque,
  8 aço}, 7 travados — a régua "lutar no caminho custa mais" segue sem
  confirmação limpa (a extração empata em 17/40 e ele morre 2 a mais; o
  bot de estilete/roupas não usa gear), fica para o ajuste fino do dono;
  `briga` (Guarda x Cova no salão mais aberto, o ladrão a 7–9 de rota) ela
  escolhe o brigão em 22/40, chega (cheb ≤ 4) em 18/40, chegada mediana
  16 ticks, 55 mortes de NPC e pico de medo mediano 94 — a régua do susto
  (≥ 1 nível) e da janela de 10–40 ticks se confirma; `exame` (a rara a
  6–10 de rota dela) abre 40/40, lê todas as páginas em 28/40 e 12 mortes
  de leitor — ler parado na casa em movimento custa.
  O ruído de passo da fase 8 (sombra r3 · porta r12 · passo claro r5) e o
  nascimento canônico do NPC têm cenário próprio no smoke (`passoNaSombra`,
  `nascimentoCanon`).

- **O pulso** (`heart_tick`, fear.rs; EV_HEART=24): o SIÊNCIO é a linha de
  base do castelo — sem artefato (`SHARD || CROWN`), nenhum pulso NUNCA.
  Com o que chia (e a coroa é da mesma matéria, então ela também liga), o
  coração do LADRÃO bate com a distância chebyshev até ela — e é
  CONTÍNUO: período em ticks entre HEART_MIN_T (4 ticks de 140 ms ≈
  0.6 s no colo, a régua do tick acertando o piso de 600 ms de
  intenção) e HEART_MAX_T (12 ticks ≈ 1.7 s em d >= HEART_FAR_D = 22) —
  o teto é um coração descansado: nunca desacelera além disso, o batido
  fica sempre na frente do vento (o teto antigo de 33 ticks/4.5 s
  engolia o pulso nos andares grandes). Sorte miúda (±1 tick) na
  stream própria `rheart`. A DECISÃO é do RT
  (`game_step` a chama depois de `sibilo_tick`); o SOM é do JS (case 24 do
  playEvent: lub-dub sintetizado, volume/pan pela proximidade). Um draw de
  `rnd`/`rndn` aqui moveria TODA a aleatoriedade do mundo a partir do
  pulso — no gate, a bancada fear_bench desandou de 4/40 para 1/40 de
  vitórias até o remédio (a MESMA stream própria do sibilo) entrar.
  `STATS[20] = SHARD || CROWN` é o espelho pro HUD/testes. **Fase 7**: o
  pulso galopa enquanto o ping do material está fresco (`PING_L > 0`,
  `HEART_MIN_T` 4 ticks) — o disparo do ping zera `HEART_T`, então a
  primeira batida é a do ping; entre os pulsos o coração volta à cadência
  pela distância (seção 3.1.4).

### 3.7. a voz do personagem (os pensamentos)

A voz da cabeça é o subsistema de `src/thoughts.rs` (tabelas + rotação), o
slot da barra em `ui.rs` e a cor/tremor em `web/game.js`. A barra de UI fala
**SÓ** com a voz da cabeça dele (`UIROW`, attr `A_THOUGHT` = 16). Não existem
mais dicas fixas: o susto (ela na vista), a caça (ela atrás de você), a
investigação (ela ouviu algo), o escombro sob os pés e a volta (a matéria na
mão) também são pensamentos. O texto é todo tabelado em `src/thoughts.rs` —
alterar a voz é editar as tabelas lá e recompilar; a cor e o tremor são os
únicos acoplamentos no JS.

Cadeia de prioridade (quem fala quando dois assuntos batem):

1. **Susto** — cabeça ou cauda dela visível e ela NÃO caçando (pools
   próprios para cauda e cabeça; a cabeça fala mais alto);
2. **Caça** (`B_HUNT`) — o pânico dele; o JS veste com `A_ALERT` (pisca
   vermelho): é o pensamento entrando em pânico, não uma placa;
3. **Investigação** (`B_INVEST`) — a voz de ficar imóvel;
4. **Volta** (`SHARD`/`CROWN`) — visão de túnel: nenhum pool de contexto
   existe, só VOLTA (calma) / PANICO (fear >= 75). Ver a cauda não
   interrompe: o susto está no corpo (medo), não na voz;
5. **Escombro** sob os pés — o esconderijo pensado;
6. **Rotação comum** — o ar do andar (pools por tema), o chão que fala
   (T_WATER → canais; T_SKULL/T_CORPSE → lar dela), o fio das beiras
   (1 em ~6) e as migalhas de lore (1 em 10, só de cabeça sã, em rodízio —
   lore é o que ele lembra quando está bem).

Por que cada decisão existe:

- **Faixa de voz, não de assunto** (`faixa` sobre `fear_level`): [0] lúcido ·
  [1] invasão · [2] delírio. A sanidade NÃO muda o que ele pensa — muda quem
  fala e em que temperatura. As tabelas indexam por faixa (e os pools por
  tema: castelo/masmorra/canais/lar da criatura).
- **A poça rasa da masmorra funda usa o MESMO byte '=' da água e molha
  igual** (mesmo pool, de propósito).
- **Sem glifo de interface nos pensamentos**: o '<' é a voz do jogo com o
  jogador; a cabeça dele fala de escada, de descer, de baixo.
- **Legibilidade como contrato**: frases curtas (~40 chars — nunca rolam em
  letreiro com largura nenhuma de placa) e a cor respira na faixa alta
  (0.78..0.92): murmura, mas se lê de primeira.
- **Rotação com assento** (`TH_HOLD_T` = 150 ticks ≈ 21 s; susto/caça/
  investigação 48 ≈ 7 s): o pensamento que começou no chão limpo termina
  mesmo que os pés já estejam na água. Urgência (caça/investigação) troca
  mais rápido que ruminação.
- **Stream própria `rthink`** (padrão do sibilo/pulso): nenhum sorteio do
  mundo muda por ele pensar.
- **Attr 16 aditivo**: entrada nova nas 4 paletas JS (âmbar lavado por tema);
  o pensamento nunca desenha no grid. No COLAPSO (nível 3+) o JS faz a voz
  tremer no mesmo ritmo da régua do HUD.

Delta de contrato da barra (deliberado, vale como registro):

- TODAS as dicas fixas saíram de cena ("A COROA E SUA...", "ELA TE VIU.
  CORRA...", "ELA OUVIU ALGO...", "ESCOMBROS...", "ALGO RONDA O CASTELO...",
  "UM TOQUE MATA..."): a informação que elas carregavam sobrevive NA VOZ DELE
  (pools de caça, investigação, escombro e volta). Só o NOME do andar na
  chegada (18 ticks) continua sendo voz de fora — o lugar fala, a cabeça
  responde.

O contrato de balanceamento é o `node scripts/smoke.mjs`, no cenário
"pensamentos: a voz muda com o medo; na volta, só fuga (attr 16)".

## 4. armazenamento

A **ESTANTE** da fase 5 persiste em `localStorage` (`cob_estante`): o JS
publica no boot (`pfb_shelf_set`) e espelha o `SHELF` (16 bytes) nas
transições de estado 1/3/6 (`pfb_shelf_ptr`). O estado da RUN em si
(grid/stats/seeds) **não** persiste: morrer ou recarregar no meio queima a
run como sempre — a estante é a única memória entre runs. No futuro, se o
save completo da run entrar, serializar o estado num `ArrayBuffer` e
guardar no mesmo `localStorage` (seção 9).

## 5. o que vem de fora

Nada. Sem rede, sem APIs de terceiros. Áudio e fonte (monospace do sistema)
vêm do browser.

## 6. onde roda

O jogo é estático. `web/` é auto-contido (o .wasm é comitado, então o GitHub
Pages serve sem build) e o MIME do .wasm é `application/wasm`, que o Pages
entrega. O CI é o `.github/workflows/ci.yml` (build + smoke a cada push na
master e em todo PR) e o build local é `./build.sh`.

**Peculiaridade do ambiente**: os proxies do rustup estão quebrados neste
host (argv[0] vira `orca-linux`); o build.sh aponta `RUSTC` para os binários
diretos da toolchain (~/.rustup/toolchains/...). Remover o workaround se o
host mudar.

## 7. superfície de ataque

Sem rede, sem auth, sem dados de usuario. A unica entrada externa e o .wasm
carregado do proprio host — use HTTPS em producao (Pages entrega TLS). Inputs
do jogador sao bits de direcao mapeados por constantes; nada de entrada se
transforma em codigo.

## 8. build e gate

O setup é rustup stable com o target `wasm32-unknown-unknown` e Node >= 20
para os testes. O build é `./build.sh`; o teste é `node scripts/smoke.mjs`
(espera-se `SMOKE OK`). O CI roda o gate inteiro sozinho
(`.github/workflows/ci.yml`: build + smoke a cada push na master e em todo
PR) — o smoke de lá testa o wasm que o próprio runner compila, o mesmo
critério do deploy no Pages.

Cenarios cobertos: morte por gaze (exigindo o CONE de visao dela), morte por
toque, IA investiga ruido, rastro de escamas do corpo, playthrough completo
por bot (ATE OS 8 ANDARES: desce, pega a coroa no acervo e escapa; os bots
incluem a agua `=` e o acervo (`¥`/`¶`) entre os tiles passaveis),
"BOCARRA DECORADA" (massa de corpos/caveiras/agua nos 6-8 presente) e
"A PISTA NAO CONTADA" (`pfb_debug_floor(8)`: a densidade do acervo proxima
da coroa d<=10 vs d>=25 tem que vencer a distante por 1.8x, com >65% de
osso/carne perto e <=40% longe — o gradiente provado em gate),
"ESCADA LONGE" (varredura seeds x andares: a rota '<' -> '>'/§ nunca
abaixo do LIM por tema — a regra da descida distante provada em gate),
"BOCARRA EM REDE" (8 seeds x 3 andares: max-flow por vertice clivado entre
'<' e '>'/§ — nenhum tile unico separa a entrada da saida; a arvore de
tuneis antiga reprovava em todos),
"O FRAGMENTO SOMBRIO" (varredura 24 seeds x 8 andares: raridade pelo
contrato — 1/4 no térreo, 2/5 e 1/2 na masmorra, COBERTO e ÚNICO no 4,
ZERO do 5 para baixo; todo '¤' em piso pisável) e
"O PULSO" (o bot pega o '¤' andando até ele; o pulso nasce no tick do
pega; a MEDIANA do intervalo entre batidas colada ~7-8t vs longe
12-13t (contínuo: nunca para);
CALADO sem artefato nenhum; a COROA sozinha liga o mesmo pulso),
"os QUADROS DO HUD NO RT" (a coluna derivada em `pfb_hud_boxes`: a peça
lida desde o boot, a matéria §/¤, a moeda por tipo de origem com o
contador em cada quadro e a peça DESCONHECIDA de fora até a frase ser
lida), fuzz de 6000 ticks contra
estados impossiveis.

## 9. o que falta

- **Jogo grande** (o objetivo real): itens de "ruido falso", basilisco que
  aprende padroes de fuga, salas com rachaduras de teto, final que explique
  por que uma besta protege um rei morto.
- Ajuste fino da trilha ambiente por tema (volume do vento/goteiras, stinger
  proprio ao entrar no esgoto).
- Modularizar `game.js` por dominio (audio/render/input), como ja feito no
  Rust (ver secao 1).
- Save do estado da RUN em localStorage (a estante já persiste — seção 4).
- `wasm-opt` (binaryen) se o binario crescer; strip ja vem do cargo.

## 10. ficha do projeto

Castle of Basilisk, no diretório `castle-of-basilisc` (typo histórico mantido
de propósito; o repo GitHub usa a grafia correta). Repo:
<https://github.com/VictorHugoBatista/castle-of-basilisk>. Owner: Victor Hugo
Batista. Última atualização: 2026-12-15.

## 11. glossário

- **Gaze**: linha de visao mutua entre basilisco e jogador dentro de
  `gaze_r()`: 4 tiles (5 nos esgotos, 6 na Bocarra). Mata instantaneamente —
  e so o que o OLHO dela alcancou no inicio do tick (`eyes`: percepcao com
  cone, alcance e esconderijos) E que ela ainda ve depois do proprio passo
  (LOS vigente pos-passo). Pilar/porta
  fechada bloqueia o olhar.
- **CORR (prova de entrada do corredor)**: 0 fora de corredor · 1 entrou SEM
  testemunha (la dentro ela nao ve nem olha; toque e barulho entregam) ·
  2 entrou VISTA (caça normal). Espelhado em `AI_DBG[8]` para o smoke.
- **GRACE**: 14 ticks de imunidade apos cada troca de andar (evita morte
  injusta ao emergir na escada).
- **Rastro do corpo**: ultimas ~24 posicoes da cabeca (`BODYBUF`, via
  `pfb_debug_body_ptr`), atualizadas a cada passo real dela (abrir porta gasta
  turno SEM avancar o corpo — ela esta "enrolada"). Visual/audio apenas:
  encostar no corpo nao mata e nao alerta; tile `~`, attr 11, eventos 14/15/16
  (centro/esquerda/direita do segmento visivel mais proximo, cooldown 10 ticks).
- **CFREEZE**: 15 ticks de atordoamento do basilisco quando a coroa e roubada.
- **ATTR**: segundo byte do grid; indice da paleta JS + flag `0x80` de
  "lembrado" (fog of war).
- **Bot**: jogador automatico headless dos testes. E "surdo" (nao ouve o
  sibilo), portanto e o pior caso do gameplay: se o bot vence, humano vence.
- **Sombra** (`,`) — tile que esconde: imovel = visao dela 2 tiles; andando = 4;
  no claro = 8. Com a coroa: andar em sombra = farol; imovel em sombra = o
  basilisco persegue sua ultima posicao conhecida, nao voce. Na fase 7 o
  farol virou PING: durante o frescor (`PING_L`) a posicao exata e entregue;
  entre os pulsos ela caca onde voce estava. O fragmento nao respeita a
  sombra (o material errado chia onde esta); a coroa respeita (secao 3.1.4).
- **Falso `B` / coroa-fantasma / fantasma** (`o`): alucinações do medo (seção
  3.6) — rendem apenas no GRID de render; `pfb_debug_fear(f)` injeta medo e
  `pfb_debug_fear_ptr()` publica o espelho `[FEAR, nivel, n fantasmas, fake B,
  coroa falsa]` para o smoke.
- **EV_18..21**: eventos mentais (sussurro / soluço / evaporou / coroa mentiu).
  Esses eventos não seguem o pan da besta: acontecem dentro da cabeça.
- **EV_23/24 e STATS[20]**: borda do FRAGMENTO SOMBRIO — `EV_SHARD` (o
  achado) e `EV_HEART` (o pulso do ladrão pela distância dela; decisão no
  RT, `heart_tick` de fear.rs). **Fragmento sombrio** (`¤`, `T_SHARD`,
  attr 5): o achado da matéria da coroa — como a coroa-fantasma, o
  brilho é herdado por construção; um por run (`SHARD_FLOOR`: o u8 da
  semente guarda o andar que o brotou — os demais ficam vazios, e o
  andar de origem o rebrota idêntico quando regenera;
  `pfb_debug_shard_reset` apaga a semente para a varredura por andar do
  smoke). Raridade: 1/4 · 2/5 · 1/2 · coberto no 4 (se nada brotou
  antes); nunca dos 5 para baixo.
- **EV_22 / DIFF**: borda da migração de glue para RT — `EV_SIBILO` é a
  decisão de fala dela (basilisk.rs; a voz é toda do JS) e `DIFF`
  (`pfb_diff_ptr`) é o bitmap de render diff que o Rust produz e o JS pinta
  (sticky até `pfb_diff_ack`).
- **O golpe e o HP (fase 2, `src/combat.rs`)**: o HP do ladrão (4), a vida
  por grupo dos NPCs (`NPC_HP`: Cova 4 · Guarda 5 · Devoto 3 · Beira-rio 4)
  e a armadura regem SÓ o combate ENTRE HUMANOS — o toque e o olhar dela
  não leem HP nem absorção (morte num toque é identidade, smoke prova com
  HP cheio). O
  golpe (bit 128) consome o tick quando dispara e é RUÍDO por arma
  (`WPN_NOISE`): errar acorda igual, porque o eco nasce no braço — lutar
  continua sendo a pior decisão possível. A direção OLHADA (`PD`) vira
  grátis em qualquer tentativa de passo; o golpe sai nela. O boneco de
  treino (`DUMMY_*`, `pfb_debug_dummy`) é a costura do smoke: a mesma
  mecânica de HP/dano que os saqueadores usam na fase 3.
- **O golpe nas costas (fase 3, `src/combat.rs`)**: o NPC carrega direção
  própria desde a patrulha — golpeado na direção que ELE olha
  (`PD == npc_dir`: o ladrão atrás dele, os dois olhando para o mesmo
  lado), o estilete mata de UMA vez (`npc_die`) e barulha COMO UM PASSO
  (`WALK_NOISE`) — o assassinato silencioso é a régua do plano (ITENS §2).
  De frente é dano 1 com ruído de arma e o aço devolve: de mãos vazias a
  troca não é jogável de propósito — com a régua do duelo pesando o
  equipamento (§3.1.3, o duelo pesa o equipamento), arma pesada e couraça é
  que a fecham. A armadura do LADRÃO (`ARM_ABS`) amortece cada golpe
  humano (nunca anula: o mínimo é a pele) e o evento 29 toca a cada golpe
  amortecido.
- **A casa habitada (fase 3, `src/groups.rs`)**: os quatro grupos (canon
  SAQUEADORES.md §2) vivem num array fixo `[NPC; NPC_MAX]` sem alloc. IA:
  os mesmos 3 estados do basilisco (patrulha/invest/caça) com alvo próprio
  (`NT_*` no byte [8]). A HOSTILIDADE é a decisão do jogo: a Cova caça
  carregado (BAG > 0) ou com a família no alarme; a Guarda corta na vista
  (6 na terra clara, 3 na sombra); o Devoto só vira aço com a fé tocada;
  o Beira-rio leia a SACOLA (0 = colega, 3+ = caçador). ELA SÓ LÊ O
  LADRÃO: o ruído de NPC carrega dono (`noise(..., src)`) e `npc_hear_all`
  distribui aos ouvidos da casa DENTRO do mesmo BFS — o dono do som mais
  alto do andar ser alvo dela é o gate da FASE 4 (o ecossistema), não
  desta. A farejada DELE ganhou prazo (`INV_T` 60): a investida que nunca
  CHEGA (região atrás de escombro — o BFS dela não atravessa) expira para
  patrulha; sem o prazo ela caçava fantasma pelo andar inteiro (e o jogo
  inteiro da fase 2 vivia de um basilisco congelado — o conserto devolveu
  a ela o ofício de senhorio, e o smoke o prova).
- **tick**: ciclo de jogo de 140 ms. O basilisco move a cada N ticks por
  tema (`speed_patrol/invest/hunt`): castelo 6/4/3, masmorra 4/3/2, esgoto
  3/2/2, BOCARRA 2/2/2 — e 1/1 NA AGUA do esgoto e da caverna (`speed_now`).
  Com a coroa ela caça 1
  periodo mais lento ainda.
- **Tema** (`theme(depth)`): TH_CASTLE (andar 1), TH_DUNGEON (2-3),
  TH_SEWER (4-5), TH_CAVE (6-8, a BOCARRA). Dirige geracao de salas, mapa
  (56x32 · 64x36 · 80x44 · 88x48), agua e TODAS as tabelas de temperamento do
  basilisco.
- **Agua** (`'='`, 0x3D, attr 13): tile do esgoto E da BOCARRA, andavel por
  ambos — mas e o meio nativo dela (1/1 tick) e respinga o passo do jogador.
- **Corpo do acervo (`'¶'`, 0xB6, attr 12/osso)**: corpos do acervo (Bocarra) —
  caminhavel, decoracao: ela trouxe; a coroa (andar 8) dorme numa cama deles.
- **Cama de corpo**: ao redor de `§` (andar 8), todo piso a 2 tiles vira `¶`.
- **UIROW**: barra de UI fabricada pelo WASM (W0 celulas x [char,attr], via
  `pfb_ui_ptr`): dica contextual, nome do andar e pensamentos (a voz da
  cabeça, attr 16 — seção 3.7), fixa na ULTIMA LINHA DA TELA (seguem a
  camera, nao o mapa).
- **ESCOLHA DE ANDAR (ST_SELECT, estado 5)**: o konami é rastreado em
  `pfb_menu` (bits 32/512 para as letras; o progresso mora em `KONAMI_I`,
  zero no `reset_run_state` — o prologue comum do new_game direto e do
  loadout): passos do código são CONSUMIDOS (as setas dele
  não alternam o esquema; o A solto FORA do código segue alternando p/
  WASD), o final abre o menu — 8
  andares; CONFIRMAR faz uma **RUN NOVA** (`reset_run_state`) e salta por
  `jump_floor(N)`: seeds por andar, GRACE e o CRACO do medo valem
  (pousar no 8 nasce em COLAPSO), a sacola/HP/estados da run anterior não
  atravessam e a estante fica (o salto NÃO veste a estante: o ladrão
  nasce com o próprio). O `pfb_debug_floor` continua o salto de estado
  (dev tool). Cursor em `KONSEL`, envolve (8 -> 1);
  ESC volta às CONTROLES. A abertura SÓ nas CONTROLES (fora, o rastro não
  anda — e os passos errados resetam no próprio lugar).
- **MODO DEBUG (ST_DEBUG, estado 9)**: na ESCOLHA DE ANDAR, `D/→` abre a
  mesa livre do konami. Nove campos: andar (`KONSEL` 0..7, exibido como
  1..8), arma (0..5), armadura (0..3), quatro contadores de relíquia por
  tipo (moeda, insígnia, cunha, osso; soma ≤ `BAG_TOTAL`=16) e os flags
  Fragmento/Coroa. Arma e armadura giram nos intervalos COMPLETOS — esta
  tela não usa `loadout_cycle` nem as máscaras da estante; qualquer arma
  combina com qualquer armadura, inclusive mãos (0) e roupas de ladrão (0).
  As relíquias ganham a origem do primeiro andar do tipo (`rel_kind`): moeda
  1 · insígnia 2 · cunha 4 · osso 6. O Fragmento na mão suprime o `¤`
  natural do gerador; a Coroa na mão NÃO remove o `§` do andar 8 — ele é o
  tile exigido do fim do mapa (pegar de novo só reafirma a flag). O `ENTER`
  chama `debug_start`, que faz o reset da
  run, injeta `WPN`/`ARM`/`BAG`/`BAG_O`/`SHARD`/`CROWN` direto e salta por
  `jump_floor`. A flag `DBG_RUN` marca a run: `shelf_absorb` não absorve o
  desfecho (vitória/extração) e o modo não lê a estante — validar uma
  composição não altera a estante do jogador (o códice continua como
  sempre: ler uma lore no debug marca o texto). A semente da tela é `R32|1`
  (o salto do konami); a ABI `pfb_debug_start` aceita semente explícita
  para reprodutibilidade.
- **ARRIV**: tick da chegada no andar; os primeiros 18 ticks exibem
  `floor_name` ("MASMORRA ASSOMBRADA", "CANAIS ENVENENADOS") na barra de UI.
