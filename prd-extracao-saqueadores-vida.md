# prd-extracao-saqueadores-vida.md — o jogo grande: extração, saqueadores e vida

> Plano vivo das mecânicas novas, dividido em fases. Cada fase entra por
> branch própria, smoke verde e PR (AGENTS.md vale integralmente). A lore
> do universo novo é canon em
> [`worldbuilding/SAQUEADORES.md`](worldbuilding/SAQUEADORES.md)
> (status: canon) — nada entra em tela contra o tabu de `LORE.md` §9.
>
> Status: fases 1–9 implementadas; os caminhos 2 e 3 da história no jogo
> seguem como futuro. Os números abaixo são a régua medida no wasm atual,
> com os ajustes de balanço posteriores à fase 8 (rampa progressiva e
> duelo com gear) — e os cenários de smoke de cada fase são o gate, não a
> garantia.

---

## princípios (não se negociam)

1. **O basilisco mata num toque e num olhar** — o olhar segue a regra de
   sempre (LOS, raios por tema). A vida nova não o afeta: o HP rege só o
   combate entre humanos.
2. **Todo golpe é ruído; todo ruído alto é convite para ELA.** O combate
   deixa de ser resposta fácil para virar a pior decisão possível — o
   jogo de esconderijo fica intacto porque a luta chama o dono da casa.
3. **Ela nunca poupa ninguém**: caça o dono do som mais alto do andar,
   seja quem for — jogador ou grupo (SAQUEADORES.md §3).
4. **O ladrão não fala** (LORE §9.2); **tabu em tela** (LORE §9.3); o
   ladrão sabe pouco e vê menos.
5. **WASM não aloca**: itens são tiles (`[char][attr]` no grid), carregáveis
   em `static mut`, drops nascem da mecânica já provada de `§`/`¤`
   (`src/flow.rs` — item vira `T_FLOOR` ao pisar).
6. **Morte queima o loadout da run** — sacola incluída. Só o que foi
   extraído em runs anteriores persiste (`localStorage` no JS: o Rust
   entrega o resultado da extração, o JS decide guardar).

## régua de números

- **Vida**: ladrão 4; NPCs por grupo — Cova 4, Guarda 5, Devoto 3,
  Beira-rio 4 (`NPC_HP`) — "poucos golpes matam". Cooldown de golpe: 2
  ticks (foice dos Devotos: 1).
- **Ruído**: passo claro r5 · sombra r3 · porta r12 · corrida r15 (os
  valores existentes não mudam). Golpes: r6–r14 conforme arma.
- **Armas**: dano 1 (mãos, estilete, foice) / 2 (pá, sabre) / 3 (clava);
  alcance 1, sabre 2. Estilete:
  golpe nas costas mata de uma vez, com ruído de passo (o "dormindo" da
  régua espera um estado de descanso que nenhum grupo tem — só as costas
  existem hoje).
- **Armaduras**: absorção 0/1/2; a armadura amortece cada golpe humano até
  o mínimo 1 (nunca anula — evento 29 a cada golpe). A couraça (2) paga
  passos +1 de raio; a túnica é armadura SOCIAL (os Devotos te lerem como
  irmão; ela mata com ela vestida igual).
- **Sacola**: cada **tipo de relíquia comum tem contador próprio** (o pegar
  de um tipo nunca trava o outro — mudança do dono na fase 5: o poço único
  de 4 travava o pegar depois da primeira); o teto físico é **16** — o
  pegar falha no teto, baque surdo. Cada 2 relíquias carregadas = passo
  +1 de raio (teto +2) — o jingle das moedas. A carga da estante segue
  limitada a 4.
- **Beira-rio**: 0 slots de saque = colega; 3+ slots em cima do jogador
  = caçadores.
- **Caça por NPC**: histerese de +3 de raio para trocar de alvo;
  expiração ~60 ticks sem som.
- **NPCs**: patrulha 1 tile a cada 2 ticks, caça 1/tick, **nunca correm**
  (fugir deles é correr — r15 — e correr é convite para ELA).
- **Validação final (fase 8)**: todo combate aberto custa, em média,
  ≥ 1 susto de medo e ela chega em 10–40 ticks (confirmado no cenário
  `briga`); o bot "extrator caçado" ainda não escapa mais caro quando luta
  no caminho — a extração empata com o extrator e ele morre mais (ver
  fase 8).

---

## fase 1 — o loop de extração

**Objetivo**: entrar e sair vivo vale alguma coisa, mesmo sem a coroa —
a fuga parcial vira desfecho.

- O portão `<` do térreo aceita sair com **qualquer saque** (e, desde a
  revisão da fase 6, com a **rara lida na run**; e, desde a revisão do
  portão, com uma **peça de arma/armadura que não seja o próprio do
  ladrão**, na mão ou no corpo): estado novo de extração (a vitória
  continua sendo só a coroa — `src/flow.rs`, condição atual em
  `pfb_state()`).
- `MAX_DEPTH` alcançado na run: `static mut` + campo em STATS — hoje só
  existe o andar atual (`STATS[2]`).
- Saque comum por tema: 1 tipo de relíquia por andar/tema (tile novo,
  spawn na geração como o `¤`, valor cresce com a profundidade).
- Sacola com limite físico de 16 relíquias (a CARGA que a estante empresta
  na tela de loadout segue limitada a 4 — a revisão da fase 5, a pedido do
  dono: cada tipo de moeda tem contador próprio); cada 2 relíquias = passo
  +1 raio.
- **ABI/STATS**: janela aditiva `STATS[22..31]` (sacola, MAX_DEPTH);
  2 eventos novos no ring buffer (`AUD`).
- **Gate**: smoke — extração parcial encerra a run com estado próprio;
  morte não extrai; bot pega o saque mais próximo e volta;
  `fear_bench` com o cenário "extrator parcial".
- **Lore**: relíquias comuns entram como objetos de tela sem texto —
  a lore deles é da fase 6.

## fase 2 — vida e combate melee

**Objetivo**: humanos podem se ferir; o ladrão pode responder — caro.

- HP 4 no jogador; **bit de ataque 128** em `pfb_step` (128 está livre):
  golpe de 1 tile na direção olhada, cooldown 2 ticks, ruído por arma.
- Tabelas de arma/armadura como dados estáticos (const em Rust):
  dano, ruído do golpe, alcance, absorção.
- Loadout fixo nesta fase (estilete + roupas de ladrão) — a tela de
  escolha é da fase 5.
- Morte do jogador → volta à tela de título (hoje: tela de morte com
  reinício). Perde o loadout e a sacola; o extraído persiste.
- **ABI/STATS**: bit novo de input; HP/arma/armadura em STATS — o buffer
  de 32 bytes cresce **no mesmo commit** da doc do layout (AGENTS §3).
- **Gate**: smoke — 4 golpes matam; golpe erra sem alvo; golpe faz o
  ruído certo; **o basilisco mata num toque com HP cheio** (cenário de
  identidade — não silenciar nada para fazê-lo passar); morte volta ao
  título.

## fase 3 — os saqueadores

**Objetivo**: a casa habitada (canon: SAQUEADORES.md §2).

- 4 grupos em array fixo `[NPC; N_MAX]` (1 a 5 corpos por andar, e há piso
  sem ninguém): Cova `c`
  (andares 2–3, neutra), Guarda Afogada `g` (4–5, hostil: dupla no canal
  fundo e um guarda no primeiro), Devotos `d` (6–8, procissão), Beira-rio
  `r` (1–8, hostilidade dinâmica pela sacola).
- IA: os 3 estados existentes (patrulha/invest/caça) com alvo novo
  (jogador, basilisco, outro grupo, drop).
- O golpe nas costas do estilete (ITENS §2, régua de números): o NPC carrega
  direção própria desde a patrulha (o mesmo `PD` do ladrão, na struct) —
  golpeado de COSTAS, morre de uma vez, com ruído de passo. "Dormindo"
  aguarda um estado de descanso que nenhum grupo tem ainda; a regra de
  costas já é testável contra o alvo vivo.
- Hostilidade: matriz por grupo + regra dinâmica dos Beira-rio
  (0 slots = colega; 3+ = caçador).
- Drops: NPC morto vira `¶` com attr do grupo + arma/armadura ao lado
  (`!` / `]` na cor do grupo); corpo saqueável uma vez.
- Sons por grupo: passada de couraça, sino da fé tocada, grito de fuga
  (r15). A pá da Cova saiu do passo (virava tambor contínuo); o sino deixou
  de acompanhar a caminhada e toca só na fé.
- **ABI/STATS**: array de NPC + eventos de golpe/NPC morto; STATS com o
  estado dos grupos em tela (view JS redimensiona — mudança aditiva).
- **Gate**: smoke — Cova ignora de mãos vazias e caça carregado; Guarda
  forma e luta; procissão de Devotos caminha e não saqueia; Beira-rio
  grita ao fugir; drop + pickup de arma/armadura; estilete de costas
  mata de uma vez (e de frente custa a saúde inteira — 4 HP).

## fase 4 — o ecossistema dela

**Objetivo**: o som mais alto do andar vira o alvo dela, quem quer que
o faça (canon: SAQUEADORES.md §3).

- Dono do ruído: cada som carrega quem o fez (byte no registro de
  ruído); a caça aponta para o dono do maior ruído recente.
- Histerese (+3 de raio para trocar de alvo) e expiração (~60 ticks).
- Reações por grupo: Cova esconde e espera; Guarda forma e morre
  lutando; Beira-rio corre e grita; Devoto ajoelha e morre em silêncio.
- O **assentamento**: evento de áudio próprio (fôlego longo + tom baixo
  que resolve — o oposto do stinger); `¶` devoto em postura de entrega;
  procissão inteira morta sem um grito.
- Ela mata NPCs num toque; o drop fica ao lado.
- **ABI/STATS**: sem byte novo em STATS — o estado da caça dela mora em
  `HB/HI/HN/NH_T` (state.rs) com o espelho no fim de `pfb_debug_ai()`
  (12 u32: [9] dono da caça, [10] NPC caçado, [11] prazo); 1 evento novo
  (31, o assentamento).
- Notas do que foi implementado: o toque dela mata NPC em caça E
  farejada — na PATRULHA não: o passo do ofício é cenário de gente que
  vive no mesmo castelo há um século (a casa sobrevive à ronda, e o
  gate da fase 3 da procissão não quebra). O baque de dono MORTO rende
  só a farejada do lugar e não distrai caça em curso (cadáver não se
  caça; quem ela caça é o brigão vivo). A reação é VIVA: ela longe de
  novo, o ofício volta (a procissão ajoelha na chegada e retoma o
  peregrinar quando ela vai embora).
- **Gate**: smoke — ela caça NPC por ruído, mata, dropa e volta à
  patrulha; briga de NPCs abre janela real de passagem (bench: ticks de
  caça dela apontados para NPC deve subir de forma provável); procissão
  morta em silêncio. **Rodou**: smoke +4 cenários (a caçada do brigão com a
  Guarda formando; o assentamento sem grito nenhum — ev31 == mortos, grito
  0, a oferenda fica; a HISTERESE da régua — o grito r15 rouba do sabre r10
  e o r10 igual não rouba de volta; o PRAZO correndo — o NH_T desce sem som
  novo); bench 40 jogos: normal inalterado (0/40, mortes 28
  {12 olhar, 9 toque, 7 aço}, 12 travados, nv2+ 14-15/40 — baseline 0/40,
  28 mortes, 12 travados, nv2+ 15/40) e extrator levemente a favor
  (21/40 extrações, 12 mortes — baseline 20/40, 15 mortes); a caçada
  dela apontada para NPC subiu de 0 para ~2.8% da caçada (32/1162 ticks
  no modo normal, 24/86 = 27.9% no extrator — a casa brigando entre si
  é rara por desenho: os saqueadores são raros).

## fase 5 — loadout e estante

**Objetivo**: o que você leva é decisão, e o que extraiu vira memória.

- Tela de seleção no início (estado novo — este documento falava "estado 6", mas o
  6 já nasceu do ST_EXTRACT da fase 1: o 7 é o `ST_LOADOUT`; cursor igual ao
  da escolha de andar do KONAMI): arma + armadura da estante, uma linha
  de lore por peça.
- Estante: o extraído persiste em `localStorage` no JS; a tela de loadout
  lista o saque acumulado por andar de origem (o título ficou limpo, a
  pedido do dono).
- Limite de carga na tela: a sacola não carrega mais que a estante
  forneceu — sair pesado é sair barulhento (réguas acima).
- **Gate**: smoke — menu completo (cursor, confirmação, ESC), run nasce
  com o loadout escolhido, morte queima o que estava nele, estante
  sobrevive à morte.
- Notas do que foi implementado: a estante mora no RT como `SHELF` (16
  bytes: máscaras de arma/armadura + relíquias POR ANDAR DE ORIGEM) e o
  JS espelha com `localStorage` (`pfb_shelf_set` no boot,
  `pfb_shelf_ptr` na saída) — o RT é a verdade da sessão, o navegador
  guarda. A ORIGEM de cada relíquia crava no pegar (`BAG_O`,
  STATS[30..45]) e volta no absorve (`shelf_absorb`: extração e vitória
  devolvem a sacola e a peça na mão ao sair — a da estante ou o drop
  vestido no caminho; a morte não passa por lá — a carga E o loadout
  queimam e a estante amanhece menor; princípio 6). As peças PRÓPRIAS
  do ladrão (mãos, estilete, roupas) nunca moram na estante: ele sempre
  as tem. O `pfb_new_game` segue o caminho direto (loadout fixo) para o
  smoke/bench/dev tools: a ordem das rolagens é a mesma de sempre. A
  CARGA (sair da estante já carregado) sobe do andar mais RASO primeiro.
  A LISTA da estante mora SÓ na tela própria (a pedido do dono: o título
  ficou limpo e o menu do título voltou às rows 22/24 — a tela de loadout
  lista por tema e por andar de origem). E CADA MOEDA ganhou o contador
  próprio (a segunda mudança do dono, do bug "já pegou uma, não pega
  mais"): o teto único de 4 virou TETO FÍSICO de 16 (BAG_TOTAL; BAG_O
  dimensiona 16 origens — STATS 36→48 com [30..45]) e o HUD mostra um
  quadro por tipo de moeda com o contador dele (a cor É a origem); o
  jingle da régua segue sobre o total carregado.
  **Rodou**: smoke +3 cenários (o menu completo — campos, ciclos
  pulando o que não há, ESC e confirmar, e a estante CHEIA sem corte
  com as duas linhas por lista; a run nascendo com o loadout da estante
  — a peça SAI da estante — e a carga com origem cravada, e o portão
  devolvendo arma, armadura e relíquias com a mesma origem; o ciclo —
  extração enche a estante com origem e drop, morte queima a carga E o
  loadout e ela sobrevive a ela).

## fase 6 — relíquias raras e lore

**Objetivo**: a lore vira saque que ninguém tira.

- Relíquia rara por tema: spawn do molde do `¤` (1–2 por run, andar
  sorteado por seed).
- **Exame**: pisar abre texto de lore em 3–4 páginas pela linha da voz
  da cabeça (`pfb_ui_ptr`) — **sem pausar o tick**: o mundo continua,
  o basilisco continua, ler no fundo da Bocarra é o gênero puro. Attr
  próprio (brilho pálido — lore não é pensamento).
- Lore nas armas por grupo: primeira vez que pega o tipo abre um texto
  de duas páginas (a legenda da estante continua uma frase fechada no
  menu); depois, o nome fica na placa do HUD (mesmo quadro de `§`/`¤`).
- **Códice**: todo texto lido acumula no título via `localStorage`
  (o Rust entrega só o id lido em STATS); relíquia lida numa run
  perdida *continua* no códice.
- **Tabu em tela**: todos os textos seguem LORE §9.3; as pílulas
  candidatas são as de SAQUEADORES.md §5.
- **ABI/STATS**: id do texto sendo lido; 2 eventos (exame aberto,
  página virada).
- **Gate**: smoke — exame abre e o texto chega paginado inteiro na UI;
  o bot continua vivo lendo; códice persiste entre runs (simulação de
  reload no teste).
- Notas do que foi implementado: a rara é o tile `*` com attr 23
  (`A_LORE`, pálido frio) e `rare_plan(seed)` sorteia 1–2 andares por run
  (categorias distintas; `RARE_TAKEN` impede rebrotar a cena já lida). O
  exame é uma sessão (`EXAM_ON/ID/PG/T`) que roda DENTRO de `game_step`:
  página automática a cada 24 ticks, o mundo nunca pausa, a linha da voz
  tem prioridade sobre o anúncio de andar e o pensamento. A tabela de
  textos mora em `src/lore.rs` (ids 1..23: 4 comuns, 4 raras, 6 armas,
  4 armaduras e os 5 objetos da queda da fase 9) com assert de compilação
  de tamanho/páginas; as comuns
  abrem na primeira pega e as peças dropadas na primeira pega do tipo
  (`lore_open_new`), e o glifo da peça equipada entra na placa do HUD
  depois disso. O CÓDICE é um u32 de bits 1..23: o JS guarda em
  `localStorage` (`cob_codice`), publica no boot (`pfb_codex_set`) e
  persiste o retorno (`pfb_codex_get`) no instante da leitura; a tela
  `ST_CODEX` (8, item CODICE no título) lista o lido (e o próprio do
  ladrão — estilete e roupas, `CODEX_DEFAULT`, que ele nasce sabendo) em
  janela de 18 e mostra o texto inteiro do selecionado (até 4 páginas). O
  marcador `+` é o próprio,
  `*` é a peça que está na estante e sem marca é só a história (o código
  não é inventário). Eventos 32 (exame) e 33 (página); STATS[46]/[47] carregam
  id/página. **Rodou**: smoke +7 cenários (a rara 1–2 por run nos andares
  do plano; o tile abre o tipo do andar e consome; as 3 páginas da pá
  quebrada chegam com o jogador ANDANDO e o mundo vivo; um texto novo
  pego LENDO fica na fila e não rouba as páginas da rara; a comum abre
  uma vez por tipo; a arma/armadura do grupo abre na primeira pega e não
  reabre; o códice sobrevive à run nova e ao reload simulado com a tela
  do título). **Dívida da fase 8**: o loadout INICIAL dos NPCs ainda usa
  a ordem antiga (Guarda foice · Devoto sabre) — o DROP e a armadura já
  são o canon (pá/sabre/foice/clava; manto/couraça/túnica), mas o sabre
  de alcance 2/dano 2 no spawn derruba o playthrough do bot até a régua
  final.
  **Revisão (o portão)**: a rara lida na run passou a pagar a extração
  parcial com a sacola vazia — o `T_UP` do térreo aceita
  `BAG > 0 || RARE_TAKEN != 0 || WPN >= 2 || ARM >= 1`. A rara continua
  fora de `BAG`/`BAG_O` e da estante (o objeto fica, a história sai) e a
  tela do desfecho ganhou a linha `a reliquia ficou. a historia saiu com
  voce.`. A peça que não é o próprio do ladrão (o drop do grupo ou a que a
  estante emprestou) também paga a saída e volta à estante no absorve; a
  tela NOMEIA a peça (`a clava dos beira-rio saiu com voce.`); quando a
  sacola ou a rara também saiu, a peça ganha a linha própria
  `tambem saiu com voce:` para a conferência. O id da rara entra
  no código já na pega (a fila de outro exame não perde a história na
  saída). Smoke: a rara no portão com `BAG=0` abre o estado 6 e a estante
  segue byte a byte idêntica; a clava sozinha e o manto sozinho também
  abrem, e o estilete + roupas (o próprio) continuam não abrindo.

## fase 7 — o debuff do fragmento (e o ping da coroa)

**Objetivo**: o material errado custa dos dois lados.

- Com `¤` carregado: **ping periódico** (~90 ticks) da posição exata do
  jogador para ela, por dezenas de ticks — o coração acelera junto com
  o próprio traidor.
- Coroa: a caçada eterna vira caçada com **posição exata** (o farol por
  movimento vira ping) — o topo do custo continua sendo a coroa.
- Custo pequeno: poucas linhas em `src/ai.rs` + 1 evento.
- **Gate**: smoke — ping liga, dura, expira e ela recebe o tile certo;
  coroa idem; sem item nenhum o peito cala (cenário já existente,
  revalidado).
- Notas do que foi implementado: o `src/ai.rs` do plano não existe — a IA
  dela mora em `src/basilisk.rs`, e o relógio do ping nasceu lá
  (`ping_tick`): `PING_T`/`PING_L` em `state.rs`, cadências em `consts.rs`
  (fragmento 90 ticks · coroa 45 · frescor 30) e o evento 38 (`EV_PING`).
  A entrega é a percepção de sempre (`smell` exige `PING_L > 0`): o
  fragmento não respeita a sombra (o material errado chia onde está) e a
  coroa respeita o esconderijo de sempre. Com o ping, a posição pode
  envelhecer entre os pulsos — `lost_track` virou `at_lk && !sees` para os
  dois (a coroa solta o rastro ao chegar e o próximo ping re-acende: a
  caçada é eterna, o GPS é que virou pulso). O `heart_tick` desce ao piso
  enquanto o ping está fresco e o disparo zera `HEART_T` (a primeira
  batida é a do ping). `AI_DBG` cresceu de 12 para 16 u32 (`[12]` PING_L,
  `[13]` PING_T, `[14]/[15]` LX/LY) para o smoke provar o tile certo.
  **Rodou**: smoke +2 cenários (o fragmento liga, entrega o tile exato com
  o jogador imóvel numa sombra, dura, expira e o coração galopa; a coroa
  pinga no dobro, entrega o tile, re-acende a caçada no ping seguinte e a
  sombra a cala) e o cenário de silêncio existente revalidado (sem
  material, sem ping); a régua da cadência do pulso ignora as batidas
  forçadas do ping. Bench 40 jogos: normal 0/40, mortes 28 → 27
  {12,9,7} → {13,8,6}, travados 12 → 13, nv2+ 14/40 → 14/40; extrator
  21/40 → 20/40 extrações, 12 → 12 mortes, travados 7 → 8 (o fragmento
  cobra no caminho; a fase 8 rebalanceia).

## fase 8 — balanceamento final e docs

**Objetivo**: os números provam as réguas — e o repo fica coeso.

- `fear_bench` com os cenários novos: extrator parcial, extrator
  caçado, briga de NPCs, leitor de exame.
- Ajuste fino de raios de ruído / dano / HP / hostilidade para as
  réguas deste arquivo; números antes → depois no commit e no PR.
- README + ARCHITECTURE acompanham ABI/STATS/IDs de evento **no mesmo
  commit** das mudanças (AGENTS §3/§5); SAQUEADORES.md sai de
  `pendente` para `canon` quando a última tela dele existir.
- **Done when**: smoke verde inteiro, bench com números no PR, canon
  sem contradição em tela.

- Notas do que foi implementado: o bench ganhou os 5 modos (`normal`,
  `extrator`, `cacado`, `briga`, `exame`) — o `briga` monta a Guarda x Cova
  no salão mais aberto e mede o susto e a chegada dela; o `exame` pisa a
  rara a 6–10 de rota e lê com o mundo vivo; o `cacado` golpeia todo NPC
  encostado em vez de desviar. O ruído de passo foi acertado na régua: a
  sombra engole o eco (`SHADOW_NOISE` r3) e a porta virou r12 (era 13).
  O loadout de NASCIMENTO do NPC virou o canon (`drop_wpn`: Guarda sabre,
  Devoto foice) — a dívida da fase 6; o sabre de alcance 2 derrubava o
  playthrough do bot e o reequilíbrio foi o **leash da Guarda 10 → 6**
  (`GUARD_LEASH`: a leva de plantão não persegue além do posto). O corpo
  do Beira-rio continua entregando as roupas gastas (o `AR_THIEF`): é o
  caminho natural da lore 15 ("roupas de ladrão") e o canon foi acertado a
  isso — "não têm armadura de guerra: o corpo entrega a clava e as roupas
  gastas que ele vestia". O `corpse_spawn` grava o registro e o passo passou
  a sacar pelo `corpse_loot` no `game_step` (o `¶` era só overlay e pisar num
  corpo morto não largava armadura nenhuma — em chão nenhum; o cenário do
  estilete agora pisa o ¶, prova a armadura ao lado, a segunda pisada sem
  nada e a lore 15 abrindo na peça). O bench final (40 jogos, wasm atual —
  depois da rampa progressiva e do duelo com gear) dá: `normal` 0/40
  vitórias, 32 mortes {19 olhar, 6 toque, 7 aço}, 8 travados, nv2+ 15/40,
  pico mediano 35; `extrator` 17/40 extrações, 14 mortes {6 olhar, 8 aço},
  9 travados; `cacado` 17/40 extrações, 16 mortes {7 olhar, 1 toque,
  8 aço}, 7 travados — a régua "lutar custa mais" segue sem confirmação
  limpa (empata em 17/40 extrações e morre 2 a mais; o bot de
  estilete/roupas não usa gear); `briga` ela
  escolhe o brigão em 22/40, chega em 18/40, chegada mediana 16 ticks,
  55 mortes de NPC e pico mediano 94 (a régua do susto e da janela 10–40
  confirma); `exame` abre 40/40, lê tudo em 28/40 e tem 12 mortes. No
  fechamento da fase 8 os números eram outros (normal 28 mortes {13,7,8},
  12 travados, nv2+ 13/40; extrator 22/40, 12 mortes; cacado 23/40,
  11 mortes; exame 8 mortes); a rampa progressiva e os ajustes seguintes
  (Cova 4–5, guarda dividida, HP do ladrão 4, `NPC_HP` por grupo, clava
  dano 3) moveram o resultado. Smoke +2
  cenários (`passoNaSombra`, `nascimentoCanon`). **SAQUEADORES.md** virou
  canon com o texto acertado ao que roda (os cinco pontos que o
  contradiziam: o códice não tem página de grupo, o Beira-rio não disputa
  drop, só a Guarda inicia briga, o sino CALA em vez de morrer de longe
  para perto, e as pílulas 1/2/3 ganharam a forma que o jogo entrega — a 4
  não entrou no jogo).

---

## fase 9 — os objetos da queda (implementada)

O caminho 1 da análise da história no jogo: **cinco objetos `?`**, **1-2 por
run**, em andares sorteados (1..5), cada um abrindo uma entrada do códice
(ids 19..23) — a taça do
brinde, a lista do servo, a folha do tratado, a coroa de festa e o prego de
quilha. A **lista do servo** é o item que ele deixou cair; a última página
é a lenda de que a coroa ainda está no castelo. O objeto não ocupa a sacola
e não paga a saída; o exame não pausa o tick; o códice persiste. Os textos
moram em `src/lore.rs`; o spawn em `spawn_story`; o formato da tela em
ITENS.md §9. O smoke cobre o spawn 1-2 por run, o exame certo, as quatro
páginas da lista e a janela do códice.

## futuro (não implementado) — a história no jogo

### caminho 2 — o salão do banquete

Uma **sala rara no palácio**: mesas compridas, cadeiras caídas, pratos
frios, sangue seco, a porta de serviço e a cama do regente. Uma ou duas
pílulas, sem diálogo. É o complemento visual dos objetos e do códice: o
lugar onde a história aconteceu, não um texto novo.

### caminho 3 — a visão da coroa

Na primeira extração da coroa, **1–2 cenas curtas na cutscene**: a mesa do
banquete, o rei seguindo a "menina" para a água e o servo na porta. Duas ou
três linhas, no máximo. É recompensa de primeira vitória, nunca veículo
principal: custo alto em arte e risco de contar demais o que o jogo ganha
em dúvida. Só depois dos caminhos 1 e 2.

---

## dependências (ordem dos prs)

```
1 → 2 → 3 → 4
5 depende de 1 (estante) e 2 (morte → título)
6 depende de 3 (lore das armas) e 5 (códice)
7 é independente desde 1
8 fecha o ciclo
```
