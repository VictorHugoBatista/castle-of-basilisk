//! Constantes: dims, temas, tiles, atributos, eventos de áudio e as
//! tabelas de balance/temperamento (tunáveis no topo do crate).

use crate::*;

pub const W0: usize = 56;  // castelo: o mapa de sempre
pub const H0: usize = 32;
pub const W_BANK: usize = 64; // masmorras: a ala de celas — maior que o palácio,
pub const H_BANK: usize = 36; // menor que a cloaca
pub const W_SEWER: usize = 80; // esgotos: a rede imperial, consideravelmente maior
pub const H_SEWER: usize = 44;
pub const W_MAX: usize = 88; // Bocarra Diabólica: a caverna dela, abaixo dos rios —
pub const H_MAX: usize = 48; // o MAPA MAIOR do jogo (o buffer dimensiona por ela)
pub const N_MAX: usize = W_MAX * H_MAX;
pub const FLOORS: usize = 8; // 1 = térreo · 2-3 = masmorras · 4-5 = esgotos · 6-8 = bocarra

// a versão do produto: o Cargo.toml é a fonte única (env! resolve no build,
// sem alocar string em runtime). A tela de título mostra no rodapé.
pub(crate) const VERSION: &str = concat!("v", env!("CARGO_PKG_VERSION"));

// ---- temas de andar ----
pub(crate) const TH_CASTLE: u8 = 1;
pub(crate) const TH_DUNGEON: u8 = 2;
pub(crate) const TH_SEWER: u8 = 3;
pub(crate) const TH_CAVE: u8 = 4; // Bocarra Diabólica: o ACERVO dela, casa da casa

pub(crate) fn theme(depth: u8) -> u8 {
    if depth <= 1 { TH_CASTLE } else if depth <= 3 { TH_DUNGEON } else if depth <= 5 { TH_SEWER } else { TH_CAVE }
}

// o nome do piso, escrito na barra de UI ao chegar: o lugar fala
pub(crate) fn floor_name(depth: u8) -> &'static str {
    match depth {
        1 => "RUINAS DO CASTELO",
        2 => "MASMORRA ASSOMBRADA",
        3 => "MASMORRA ASSOMBRADA",
        4 => "CANAIS ENVENENADOS",
        5 => "CANAIS ENVENENADOS",
        _ => "BOCARRA DIABOLICA",
    }
}

/// largura do mapa atual (nome curto para byte-a-byte: o W de W_MAX não cabe aqui);
/// DIMW/DIMH moram em state.rs — o lugar de TODA static mut
#[inline]
#[allow(non_snake_case)]
pub(crate) fn W() -> usize { unsafe { DIMW } }

#[inline]
#[allow(non_snake_case)]
pub(crate) fn H() -> usize { unsafe { DIMH } }

// ---- tiles (bytes) ----
pub(crate) const T_WALL: u8 = b'#';
pub(crate) const T_FLOOR: u8 = b'.';
pub(crate) const T_SHADOW: u8 = b',';
pub(crate) const T_PILLAR: u8 = b'0';
pub(crate) const T_DOOR: u8 = b'+';
pub(crate) const T_DOWN: u8 = b'>';
pub(crate) const T_UP: u8 = b'<';
pub(crate) const T_CROWN: u8 = 0xA7; // '§' latin-1
pub(crate) const T_RUBBLE: u8 = b'%'; // becos de escombro: transitáveis por você, evitados por ela
pub(crate) const T_WATER: u8 = b'=';  // esgoto: canais imperiais — caminháveis, mas o lar dela
pub(crate) const T_BARS: u8 = b'|';   // masmorra: grade de cela — bloqueia passagem, a LUZ atravessa
pub(crate) const T_SKULL: u8 = 0xA5;  // masmorra: caveira '¥' restada nas celas abertas (transitável)
pub(crate) const T_CORPSE: u8 = 0xB6; // bocarra: corpo '¶' trazido pela criatura para o acervo (transitável)
pub(crate) const T_SHALLOW: u8 = b'='; // masmorra funda: poça rasa — MESMO glifo da água, mas rasa:
                            // não é o habitat dela, e os pés dela não ganham maré
pub(crate) const T_DEEP: u8 = 0xF7;   // esgoto: '÷' fundura — água demais até para ela: não se passa
pub(crate) const T_SHARD: u8 = 0xA4;  // lat-1 '¤' — o FRAGMENTO SOMBRIO: pedaço bruto de metal
                            // antigo, marcas indecifráveis (pega-se ao pisar — e o attr de coroa:
                            // o MESMO brilho = o MESMO material, por construção)
pub(crate) const T_RELIC: u8 = 0xA2;  // lat-1 '¢' — o SAQUE COMUM: um tipo por tema
                            // (moeda velha / insígnia de cela / cunha de chumbo /
                            // botão de osso — ITENS.md §4), pega-se ao pisar para
                            // a sacola; a lore dele entra no CODEX ao pegar (fase 6)
pub(crate) const T_RARE: u8 = b'*';   // a RELÍQUIA RARA (fase 6): 1-2 por run, nasce
                            // no mapa (nunca em corpo); pisar abre o EXAME paginado
                            // na linha da voz — sem pausar o tick. O glifo '*' foi
                            // conferido livre contra o charset dos tiles
pub(crate) const T_PILL: u8 = b'?';   // o OBJETO DA QUEDA (fase 9): 1-2 por
                            // run, em andares sorteados (1..5: taça, lista
                            // do servo, tratado, coroa de festa, prego de
                            // quilha); pisar abre o exame e o texto entra no
                            // CÓDICE. O '?' é o achado que o jogador ainda não
                            // sabe o que é — a história é o valor, como na
                            // rara; não ocupa a sacola.

// ---- fase 3: drops dos saqueadores e a oferenda (ITENS.md §7) ----
pub(crate) const T_WEAPON: u8 = b'!'; // arma no chão: pisar troca a arma (a anterior
                            // cai no tile). A identidade (qual arma) mora no
                            // registro DROPS — o glifo é um só, o attr é a cor
                            // do grupo de origem (Cova pá · Devoto foice ·
                            // Guarda sabre · Beira-rio clava)
pub(crate) const T_ARMOR: u8 = b']';  // armadura no chão: pisar troca (trocar é
                            // dropar). Idem: identidade no registro DROPS
                            // (Cova manto · Devoto túnica · Guarda couraça)
pub(crate) const T_OFFER: u8 = 0xAA;  // lat-1 'ª' — a OFERENDA dos Devotos: nasce
                            // ao lado do devoto vivo e morre com ele; pisa nela
                            // é tocar a fé — a procissão inteira responde como
                            // corpo. O glifo 'ª' era provisório em ITENS.md §7
                            // e é CONFIRMADO definitivo aqui (o 'o' é do
                            // fantasma; nenhum outro byte do charset sobrou
                            // que leia como fardo de procissão)

// ---- atributos (índice da paleta em JS) ----
pub(crate) const A_FLOOR: u8 = 0;
pub(crate) const A_WALL: u8 = 1;
pub(crate) const A_SHADOW: u8 = 2;
pub(crate) const A_DOOR: u8 = 3;
pub(crate) const A_STAIR: u8 = 4;
pub(crate) const A_CROWN: u8 = 5;
pub(crate) const A_PLAYER: u8 = 6;
pub(crate) const A_BAS: u8 = 7;
pub(crate) const A_BODY: u8 = 11; // corpo do basilisco '~' — vermelho na paleta JS
pub(crate) const A_UI: u8 = 8;
pub(crate) const A_ALERT: u8 = 9;
pub(crate) const A_TITLE: u8 = 10;
pub(crate) const A_VOID: u8 = 15;
pub(crate) const A_RUBBLE: u8 = 12; // escombro '%' — cor da paleta 12 em JS
pub(crate) const A_WATER: u8 = 13;  // água '=' — cor da paleta 13 em JS (lodo)
pub(crate) const A_GHOST: u8 = 14;  // fantasma alucinação 'o' — pálido e pulsante em JS
pub(crate) const A_THOUGHT: u8 = 16; // pensamento (a voz da cabeça): âmbar lavado, quase apagado — paleta 16 JS. OS ATRIBUTOS 0..15 SÃO DA PALETA ORIGINAL: o 16 é aditivo (basta a entrada 16 nas 4 paletas JS)
pub(crate) const A_RELIC: u8 = 17;  // saque comum '¢': âmbar do tema — paleta 17 JS
                            // (ADITIVO: uma entrada 17 em cada uma das 4 paletas;
                            // osso do acervo é o 12, coroa é o 5 — o ¢ não é
                            // nem um nem outro: é material de ladrão, não de rei)

// ---- fase 3: os saqueadores (ADITIVO: entradas 18..22 nas 4 paletas JS) ----
pub(crate) const A_COVA: u8 = 18;   // os Cova 'c': terra do ofício
pub(crate) const A_GUARDA: u8 = 19; // a Guarda Afogada 'g': aço afogado
pub(crate) const A_DEVOTO: u8 = 20; // os Devotos 'd': pálido da procissão
pub(crate) const A_BEIRA: u8 = 21;  // os Beira-rio 'r': verde da maré
pub(crate) const A_OFFER: u8 = 22;  // a oferenda 'ª': pálido lavado (a fé não é pensamento)
pub(crate) const A_LORE: u8 = 23;  // a relíquia rara '*' e o exame: PÁLIDO FRIO, o
                            // brilho de quem lê (a lore não é pensamento nem fé —
                            // paleta 23 ADITIVA nas 4 paletas JS)
pub(crate) const DIM: u8 = 0x80; // lembrado (não visível agora): escurece em JS

// ---- eventos de áudio ----
pub const EV_STEP: u32 = 1;
pub const EV_DOOR: u32 = 2;
pub const EV_DOWN: u32 = 3;
pub const EV_UP: u32 = 4;
pub const EV_STINGER: u32 = 5; // ela te VIU
pub const EV_CROWN: u32 = 6;
pub const EV_DEATH: u32 = 7;
pub const EV_WIN: u32 = 8;
pub const EV_ALERT: u32 = 10; // ela ouviu algo
pub const EV_LOST: u32 = 11; // ela perdeu você
pub const EV_HISS: u32 = 12; // sibilância distante
pub const EV_DOOR_B: u32 = 13; // A BESTA abriu uma porta
pub const EV_PANT: u32 = 17; // fôlego curto: o ofego de quem correrou demais

pub const EV_BODY: u32 = 14; // escamas visíveis (à frente/centro)
pub const EV_BODY_L: u32 = 15; // escamas visíveis à esquerda
pub const EV_BODY_R: u32 = 16; // escamas visíveis à direita

// ---- medo: os eventos que só existem dentro da sua cabeça ----
pub const EV_WHISPER: u32 = 18;  // bafarra da mente: nasceu uma alucinação
pub const EV_WHELP: u32 = 19;    // soluço involuntário: o corpo trai o medo
pub const EV_VANISH: u32 = 20;   // uma alucinação evaporou de perto
pub const EV_VANISH_C: u32 = 21; // a coroa mentiu: a § falsa evaporou

// ---- sibilo próximo: a fala dela DE PERTO ----
// Decisão inteira no RT (basilisk.rs: quando ela sopra, se cala de propósito);
// o SOM é do JS (caso 22 do playEvent: vol/pan/brilho derivam da proximidade).
pub const EV_SIBILO: u32 = 22;

// ---- o Fragmento Sombrio: o achado e o pulso que ele liga no SEU peito ----
pub const EV_SHARD: u32 = 23; // o achado: o açoite frio do metal antigo
pub const EV_HEART: u32 = 24; // um pulso: intervalo decidido no RT pela distância DELE até ela

// ---- o loop de extração: a sacola do ladrão (ITENS.md §4/§8) ----
pub const EV_RELIC: u32 = 25;    // o '¢' entra na sacola: jingle de metal pequeno
pub const EV_BAG_FULL: u32 = 26; // sacola cheia: o pegar FALHA — o item fica no tile

// ---- fase 2: o golpe (ITENS.md §8) ----
pub const EV_HIT: u32 = 27;  // o golpe ACERTA um alvo humano
pub const EV_MISS: u32 = 28; // o golpe erra: só o eco (o ruído por arma é igual)

// ---- fase 3: os saqueadores (ITENS.md §8, ids 25+) ----
pub const EV_ARM: u32 = 29;    // armadura cede: o golpe humano chegou e foi
                               // amortecido (a couraça pesa, o couro engole)
pub const EV_NPDIE: u32 = 30;  // morte de NPC (qualquer causa; o assentamento
                               // do devoto, morto POR ELA, ganha id próprio na
                               // fase 4 — nesta fase ninguém mata devoto além
                               // dos humanos)
pub const EV_ASSENT: u32 = 31; // o assentamento (o devoto ajoelhado morre em
                               // silêncio — um fôlego longo e um tom baixo que
                               // resolve, o OPOSTO do stinger; canon
                               // SAQUEADORES §3)
pub const EV_EXAM: u32 = 32;   // o EXAME abre: a lore pálida começa a falar
pub const EV_PAGE: u32 = 33;   // a página virou: o exame avança um passo
// 34 ficou livre: a pá da Cova saiu do passo (virou tambor contínuo)
pub const EV_PLATE: u32 = 35;  // passada de couraça (a Guarda anda em dupla)
pub const EV_BELL: u32 = 36;   // o sino da FÉ tocada (a procissão responde; um toque)
pub const EV_SHRIEK: u32 = 37; // o grito de fuga (os Beira-rio correm r15)
pub const EV_PING: u32 = 38;   // fase 7: o ping do que chia — o material entrega
                               // a SUA posição exata a ela (fragmento ou coroa);
                               // o som é o chiado curto do metal no JS (case 38)

// ---- estados do jogo: o desfecho do ladrão ----
// ST_EXTRACT: sair pelo portão do térreo com QUALQUER saque — ou com a rara
// lida na run (o objeto fica, a história sai) — a fuga parcial vira desfecho
// próprio. A VITÓRIA continua sendo só a coroa (ST_WIN intacto).
pub const ST_EXTRACT: u8 = 6;
// ST_LOADOUT: a tela de seleção no início da run (fase 5). O prd-extracao-saqueadores-vida.md falava
// "estado 6", mas o 6 já nasceu do ST_EXTRACT (fase 1): o 7 é o estado
// aditivo dela. Aqui o ladrão arma-se com o que a ESTANTE guarda e escolhe
// a CARGA de relíquias que sai na sacola — sair pesado é sair barulhento.
pub const ST_LOADOUT: u8 = 7;
// ST_CODEX (fase 6): o que o ladrão leu vira memória entre runs. O título
// acumula os ids lidos (localStorage no JS) e esta tela os lista — o nome e
// o texto inteiro do selecionado, até 4 páginas (ITENS.md §10).
pub const ST_CODEX: u8 = 8;

// a leitura é automática para o mundo NÃO parar (o bot lê andando): cada
// página fica EXAM_HOLD ticks de hold e a virada cai no tick seguinte
// (~3.5 s por página)
pub(crate) const EXAM_HOLD: i32 = 24;

// ---- fase 5: nomes e a LEGENDA DA ESTANTE das peças (ITENS.md §2/§3; tabu
// LORE §9.3). O texto do exame/códice mora em lore.rs (ids 9..18): o menu
// pede uma frase fechada; o códice pede o parágrafo de duas páginas. ----
pub(crate) const WPN_NAMES: [&str; 6] =
    ["MAOS", "ESTILETE", "PA DOS COVA", "FOICE DOS DEVOTOS", "SABRE DA GUARDA", "CLAVA DOS BEIRA-RIO"];
pub(crate) const WPN_LORE: [&str; 6] =
    ["o que sobra quando tudo falta.",
     "feito para o que nao se conta.",
     "pa de cova. cava e empurra o osso.",
     "foice de procissao. colhe o que nao e trigo.",
     "sabre de guarda. alcance de quem nao chega perto.",
     "clava de beira. o atordoado para dois passos."];
pub(crate) const ARM_NAMES: [&str; 4] =
    ["ROUPAS DE LADRAO", "MANTO DOS COVA", "TUNICA DOS DEVOTOS", "COURACA AFOGADA"];
pub(crate) const ARM_LORE: [&str; 4] =
    ["roupa de ladrao. seca. silenciosa.",
     "manto de terra. cheira a cova vazia.",
     "tunica palida. os irmaos nao olham duas vezes.",
     "couraca afogada. pesa o peito e o passo."];
// a linha do DESFECHO de extração: a peça que pagou a saída, pelo NOME — o
// jogador tem que saber o que saiu com ele (a tela antiga dizia só "a peça";
// quem trocou de arma no caminho não tinha como conferir o que levou).
pub(crate) const WPN_OUT: [&str; 6] =
    ["as maos voltaram vazias.",
     "o estilete saiu com voce.",
     "a pa dos cova saiu com voce.",
     "a foice dos devotos saiu com voce.",
     "o sabre da guarda saiu com voce.",
     "a clava dos beira-rio saiu com voce."];
pub(crate) const ARM_OUT: [&str; 4] =
    ["as roupas de ladrao sairam com voce.",
     "o manto dos cova saiu com voce.",
     "a tunica dos devotos saiu com voce.",
     "a couraca afogada saiu com voce."];
// o write_center corta acima de W0=56; a régua das linhas de tela é 54
// (o mesmo teto dos pensamentos e do exame) — o build quebra se voltar
const fn tela_cabe(lines: &[&str]) -> bool {
    let mut k = 0;
    while k < lines.len() {
        if lines[k].is_empty() || lines[k].len() > 54 { return false; }
        k += 1;
    }
    true
}
const _: () = assert!(tela_cabe(&WPN_LORE) && tela_cabe(&ARM_LORE)
    && tela_cabe(&WPN_OUT) && tela_cabe(&ARM_OUT));
// nome da relíquia por tema (moeda 1 · insígnia 2-3 · cunha 4-5 · botão de
// osso 6-8 — ITENS §4) na linha da estante na tela de loadout
pub(crate) const REL_NAME: [&str; 4] = ["moeda", "insignia", "cunha", "osso"];
pub(crate) fn rel_kind(floor: u8) -> usize {
    if floor <= 1 { 0 } else if floor <= 3 { 1 } else if floor <= 5 { 2 } else { 3 }
}

// ---- a sacola: cada tipo de moeda com o PRÓPRIO contador (a mudança do
// dono: o poço único de 4 travava o pegar — "já pegou uma, não pega mais").
// O pegar falha SÓ no teto físico da sacola (BAG_TOTAL); o jingle continua
// na régua do prd-extracao-saqueadores-vida.md sobre o total carregado (cada 2 = passo +1, teto +2) —
// sair pesado é sair barulhento, não sair mudo
pub(crate) const BAG_TOTAL: usize = 16;  // o teto físico da sacola (BAG_O dimensiona)
pub(crate) const BAG_MAX: usize = 4;     // a CARGA que a estante empresta na tela
                                         // de loadout (a régua "não carrega mais
                                         // que a estante forneceu")
pub(crate) const JINGLE_MAX: i32 = 2;    // teto do passo +1 de raio (a régua: +1 por 2 relíquias)

// ---- fase 2: vida e golpe melee (prd-extracao-saqueadores-vida.md; catálogo ITENS.md §2/§3) ----
// O HP rege SÓ o combate ENTRE HUMANOS: o toque e o olhar DELA não leem
// HP (princípio 1 — a morte num toque é identidade, o smoke prova com HP
// cheio). A armadura absorve só o golpe humano — o dela não negocia.
pub(crate) const HP_MAX: i32 = 4; // "poucos golpes matam" — a régua do plano (o duelo
                                  // humano precisa de troca para o EQUIPAMENTO decidir:
                                  // com 3, quem golpeia primeiro mata, arma nenhuma pesa —
                                  // winrate_bench 400 seeds: mãos 12/400, clava 13/400)
// o golpe: 1 tile na direção olhada, cooldown e ruído POR ARMA (todo golpe
// é ruído; todo ruído alto é convite para ELA — princípio 2). Tabelas
// estáticas, índice = id da arma:
// [mãos, estilete, pá dos cova, foice dos devotos, sabre da guarda, clava dos beira-rio]
// — o loadout da fase 2 é o ESTILETE (W_STILETTO); os drops entram na fase 3
pub(crate) const WPN_DMG:   [i32; 6] = [1, 1, 2, 1, 2, 3]; // a clava esmaga (3): a arma
                                                           // de briga dos beira-rio
pub(crate) const WPN_NOISE: [i32; 6] = [0, 6, 12, 8, 10, 14]; // mãos: r0 = só o passo
pub(crate) const WPN_REACH: [i32; 6] = [1, 1, 1, 1, 2, 1];    // o sabre alcança 2
pub(crate) const WPN_CD:    [i32; 6] = [2, 2, 2, 1, 2, 2];    // a foice golpeia todo tick
// ids: 0 mãos · 1 estilete · 2 pá dos cova · 3 foice dos devotos ·
// 4 sabre da guarda · 5 clava dos beira-rio
pub(crate) const W_STILETTO: u8 = 1; // estilete de ladrão: o loadout da fase 2
pub(crate) const W_CLAVA: u8 = 5;    // clava dos beira-rio: o golpe atordoa
// absorção por armadura: [roupas de ladrão, manto dos cova, túnica dos
// devotos, couraça afogada] — o CONSUMIDOR (dano humano chegando no ladrão)
// nasce com os ataques dos grupos (fase 3): nesta fase veste-se roupas de
// ladrão e ninguém humano dá golpe
pub(crate) const ARM_ABS: [i32; 4] = [0, 1, 1, 2];
// ids: 0 roupas de ladrão · 1 manto dos cova · 2 túnica dos devotos ·
// 3 couraça afogada
pub(crate) const AR_THIEF: u8 = 0; // roupas de ladrão: o loadout da fase 2

// ---- fase 3: os saqueadores (prd-extracao-saqueadores-vida.md; canon SAQUEADORES.md §2) ----
// As drops NOMEIAM os ids no `drop_wpn`/`drop_arm` (groups.rs) — a ordem
// dos GRUPOS não é a das armas (pá, foice, sabre, clava) e o spawn de
// nascimento usa a MESMA tabela desde a fase 8. O tile '!'/']' no chão
// carrega SÓ a cor do grupo, e a cor É a identidade do item.
pub(crate) const G_COVA: u8 = 0;    // 'c' · andares 2-3 · neutra (agravada por golpe;
                                    // caça o ladrão carregado) · pá + manto
pub(crate) const G_GUARDA: u8 = 1;  // 'g' · andares 4-5 · hostil sempre · patrulha
                                    // em DUPLA · sabre + couraça
pub(crate) const G_DEVOTO: u8 = 2;  // 'd' · andares 6-8 · de fé: não caça, não
                                    // saqueia; a fé tocada (golpe num devoto ou
                                    // mão na oferenda) responde como CORPO ·
                                    // foice + túnica
pub(crate) const G_BEIRA: u8 = 3;   // 'r' · andares 1-8 · dinâmica pela sacola:
                                    // 0 slots = colega; 3+ = caçador · clava
// a VIDA por grupo (npc_spawn): o duelo humano pesa o EQUIPAMENTO, não a
// sorte do primeiro golpe — quem entra de mãos/estilete (dano 1) precisa de
// 4-5 golpes (6-8 ticks) e morre no caminho; quem entra de pá/sabre (2) ou
// clava (3) fecha a troca. A Guarda é a mais dura (5): sabre de alcance 2 +
// couraça no corpo dela — o duelo dela sem couraça no LADRÃO é perdido
// (4 -> 2 -> 0 nos dois aços dela antes do 3º golpe); com couraça (abs 2,
// mínimo da pele 1), vence a 3 golpes com HP sobrando. Bench 400 seeds
// (winrate_bench, pareado): antes do ajuste arma nenhuma saía do empate com
// as mãos (McNemar z máx 1,63).
pub(crate) const NPC_HP: [i32; 4] = [4, 5, 3, 4]; // [cova, guarda, devoto, beira-rio]
pub(crate) const NPC_MAX: usize = 16; // ate 5 por andar (Cova 4-5) sobra folga para o dev tool
// a identidade do NPC em byte: [on, grupo, x, y, hp, estado, direção, cooldown,
// tipo de alvo, índice do alvo, alvo x, alvo y, arma, armadura, parceiro de
// dupla, fase de cadência, fuga, atordoamento, pos anterior x/y, oferenda
// lo/hi, 2 de folga] — stride 24, documento no ARCHITECTURE no mesmo commit
pub(crate) const NP_STRIDE: usize = 24;
// estados do NPC (os MESMOS 3 estados dela + a fuga do beira-rio)
pub(crate) const N_PATROL: u8 = 0;
pub(crate) const N_INVEST: u8 = 1;
pub(crate) const N_HUNT: u8 = 2;
pub(crate) const N_FLEE: u8 = 3; // só o Beira-rio: foge GRITANDO (o r15 do pânico)
// ---- fase 4: as reações da casa quando ELA chega (canon SAQUEADORES §3) ----
pub(crate) const N_HIDE: u8 = 4;  // a Cova escondida: sombra, imóvel, espera de geração
pub(crate) const N_FORM: u8 = 5;  // a Guarda formada: sabre alto, morre lutando
pub(crate) const N_KNEEL: u8 = 6; // o Devoto ajoelhado: o sino cala, espera o toque
// tipos de alvo (o tg do NPC)
pub(crate) const NT_NONE: u8 = 0;
pub(crate) const NT_PLAYER: u8 = 1;
pub(crate) const NT_NPC: u8 = 2;
pub(crate) const NT_DROP: u8 = 3; // o drop alheio: só os Cova saqueiam
// percepção e tempêramento (alvos de balanceamento — a fase 8 revisa com bench)
pub(crate) const NPC_SIGHT: i32 = 6;   // vista de humano em terra clara (LOS importa)
pub(crate) const NPC_SIGHT_DARK: i32 = 3; // na sombra/e no escombro: meio olho
pub(crate) const NPC_EAR_COVA: i32 = 2; // ouvido fraco: cova é paciência
// o couro amortece, não anula: golpe humano NUNCA rende menos que 1 — sem
// isso o estilete (dano 1) não fere manto (abs 1) nenhuma vez e o frontal
// vira impossível (o custo da armadura é o ruído do alvo pesado, não a
// invulnerabilidade)
pub(crate) const MIN_HUMAN_DMG: i32 = 1;
// cadência: patrulha 1 tile a cada 2 ticks, caça 1/tick — NPCs NUNCA correm
// (fugir deles é correr r15, e correr é convite para ELA: a régua do plano)
pub(crate) const NPC_PATROL_EVERY: i32 = 2;
pub(crate) const NPC_FLEE_T: i32 = 10;  // ticks de fuga do beira-rio ferido
pub(crate) const SHRIEK_EVERY: i32 = 3; // o grito rasga a cada 3 ticks de fuga
// os sons por grupo (SAQUEADORES §4) viraram CENÁRIO no JS (evento no ring,
// ninguém acorda no RT); o que acorda é briga — golpes/grito/morte, todos
// loud, por noise(). O grito de fuga É o r15 do pânico (RUN_NOISE)
// a morte de NPC é ruído alto (briga chama o dono da casa — princípio 2)
pub(crate) const NPC_N_DEATH: i32 = 10;
// ---- fase 4: o ecossistema dela (prd-extracao-saqueadores-vida.md; canon SAQUEADORES.md §3) ----
// A caça dela lê o DONO do ruído: o som mais alto do andar, seja quem for.
// Trocar de dono exige um ruído claramente maior (histerese +3 de raio);
// sem som novo do dono em ~60 ticks, ela desiste (a régua do plano)
pub(crate) const BAS_HYST: i32 = 3;        // a histerese: +3 de raio para trocar de alvo
pub(crate) const BAS_NPC_HUNT_T: i32 = 60; // o prazo da caça de NPC (ticks sem som)
// o raio de chegada: dentro dele a casa REAGE à caça dela (Cova esconde,
// Guarda forma, Beira-rio foge gritando, Devoto ajoelha)
pub(crate) const BAS_REACT_R: i32 = 4;
// expiração da caça de NPC: ~24 ticks sem re-achar o alvo e a guarda larga
// (a mesma paciência dela tem prazo; a FÉ não — a régua do plano dá ~60
// ticks PARA ELA na fase 4)
pub(crate) const NPC_HUNT_T: i32 = 24;
// o leash da guarda: até onde ela segue o forasteiro antes de voltar ao
// posto (SAQUEADORES §2 — a leva de plantão não persegue pelo andar inteiro)
pub(crate) const GUARD_LEASH: i32 = 6;
// o prazo da FAREJADA de NPC (invest): sem chegar (ou sem o alvo chegar a
// ele) em ~20 ticks, larga — e o piso de farejo no ponto é 8 ticks
pub(crate) const NPC_INVEST_T: i32 = 20;
pub(crate) const NPC_LOITER_T: i32 = 8;
// a clava dos beira-rio atordoa: o alvo para dois passos (ITENS.md §2)
pub(crate) const STUN_TICKS: i32 = 2;
pub(crate) const W_SABRE: u8 = 4; // o sabre da guarda: alcance 2 (a tabela WPN_* já nasceu nele)
// registros fixos (nada de alocação): os itens caídos e os corpos saqueáveis
pub(crate) const D_MAX: usize = 16;  // drops '!'/'']' no andar
pub(crate) const DR_STRIDE: usize = 8; // [on, x, y, kind (0 arma · 1 armadura),
                                       //  grupo, 3 de folga]
pub(crate) const NC_MAX: usize = 8;   // corpos '¶' saqueáveis UMA vez
pub(crate) const NC_STRIDE: usize = 8; // [on, x, y, grupo, saqueável, 3 de folga]

pub(crate) const SIB_R: i32 = 6; // raio do sopro: acima de 6 tiles nada dela te alcança

// cadência do sopro (migrada de web/game.js para o RT): períodos em MS
// convertidos para ticks (TICK_MS) — o relógio de rAF (~16 ms) virou tick
// de JOGO (140 ms). Deltas honestos: travessia do raio dispara no tick
// seguinte (<= 140 ms de atraso) e o piso de medo (SIB_FLOOR_MS=900) vira
// 6 ticks = 840 ms — imperceptível contra um sopro de ~2.3 s
pub(crate) const SIB_PATROL_MS: i32 = 2400;  // + dist*180: a patrulha respira devagar
pub(crate) const SIB_PATROL_D_MS: i32 = 180;
pub(crate) const SIB_CROWN_MS: i32 = 1500;   // + dist*140: caça com coroa não pára
pub(crate) const SIB_CROWN_D_MS: i32 = 140;
pub(crate) const SIB_MIN_MS: i32 = 1000;     // clamp: sopro nunca mais rápido que 1 s
pub(crate) const SIB_MAX_MS: i32 = 5200;     // nem mais lento que 5.2 s
pub(crate) const SIB_FLOOR_MS: i32 = 900;    // o medo aperta o sopro até este piso (−140 ms/nível)
pub(crate) const SIB_GAP_PCT: u32 = 38;      // ~1 sopro em 3 não sai (fora da caça com coroa)

// cadência do PULSO (o coração de quem carrega o que chia: o fragmento ou
// a coroa — a mesma matéria). CONTÍNUO: enquanto você carrega, o batido
// NUNCA para — perto desliza até o piso (~0.6 s; 4 ticks é a régua do tick
// de 140 ms acertando o piso de 600 ms de intenção) e longe NUNCA passa do
// teto de ~1.7 s (12 ticks, um coração descansado): sempre audível, na
// frente do vento, o cadenciador do castelo o tempo todo
pub(crate) const HEART_MIN_T: i32 = 4;   // piso: 600/140 → 4 ticks (~0.6 s reais)
pub(crate) const HEART_MAX_T: i32 = 12;  // teto contínuo: 12 ticks (~1.7 s)
pub(crate) const HEART_FAR_D: i32 = 22;  // d >= 22: o pulso fica no teto (mapa máximo: 88x48)

// ---- fase 7: o ping do que chia (prd-extracao-saqueadores-vida.md) ----
// Carregar o fragmento (ou a coroa) entrega a sua posição EXATA a ela em
// pulsos: o ping liga no achado, fica fresco PING_LIFE ticks e expira — e o
// coração acelera junto com o próprio traidor (heart_tick lê PING_L). A
// coroa pinga no DOBRO da cadência do fragmento: o topo do custo continua
// sendo ela. O fragmento é o material ERRADO: o ping dele não respeita a
// sombra (o que chia não se esconde); o da coroa respeita o esconderijo de
// sempre (imóvel na sombra/escombro = o farol se apaga).
pub(crate) const PING_EVERY: i32 = 90;       // fragmento: ~12.6 s entre pings
pub(crate) const PING_EVERY_CROWN: i32 = 45; // coroa: ~6.3 s (o topo do custo)
pub(crate) const PING_LIFE: i32 = 30;        // a posição fica fresca por ~4.2 s

// duração de um tick na fronteira WASM↔JS: o loop de web/game.js roda a este
// passo fixo — o sibilo nasce em ms no RT e vira ticks aqui
pub(crate) const TICK_MS: i32 = 140;

// estados do jogo
pub const ST_TITLE: u8 = 0;
pub const ST_PLAY: u8 = 1;
pub const ST_DEAD: u8 = 2;
pub const ST_WIN: u8 = 3;
pub const ST_CONTROLS: u8 = 4; // tela de controles (menu inicial)
pub const ST_SELECT: u8 = 5;   // tela de ESCOLHA DE ANDAR (o konami, nas controles)
pub const ST_DEBUG: u8 = 9;    // o MODO DEBUG do konami (ST_SELECT -> D): arma,
                               // armadura, reliquias, fragmento e coroa livres
                               // para a run — sem passar pela estante

// estados da IA do basilisco
pub const B_PATROL: u8 = 0;
pub const B_INVEST: u8 = 1;
pub const B_HUNT: u8 = 2;

pub(crate) const GAZE_R: i32 = 4; // olhar mútuo a <= 4 tiles = morte
pub(crate) const SIGHT_OPEN: i32 = 8;
pub(crate) const SIGHT_SHADOW_MOVE: i32 = 4;
pub(crate) const SIGHT_SHADOW_STILL: i32 = 2;
pub(crate) const SIGHT_SHADOW_SNEAK: i32 = 3; // passada silenciosa na sombra: quase tão oculta quanto imóvel
pub(crate) const SIGHT_RUB: i32 = 3;         // andando nos escombros: quase nada visível
pub(crate) const SIGHT_RUB_STILL: i32 = 1;   // imóvel no escombro: desaparece
pub(crate) const BODY_MAX: usize = 24; // comprimento do rastro: anéis de escamas

// ---- bits extras de input (sneak/run/golpe) ----
pub const IN_SNEAK: u32 = 32;  // Shift: passada de sombra — lenta e muda
pub const IN_RUN: u32 = 64;    // correr: o eco do castelo te denuncia
pub const IN_ATTACK: u32 = 128; // J/Z: o golpe melee — 1 tile na direção olhada

// ---- bits de input das telas de menu (pfb_menu) ----
// mesmos valores dos bits de jogo: o JS reusa o mesmo codec de teclado.
pub const IN_UP: u32 = 1;
pub const IN_DOWN: u32 = 2;
pub const IN_LEFT: u32 = 4;
pub const IN_RIGHT: u32 = 8;
pub const IN_CONFIRM: u32 = 16; // ENTER/ESPACO: confirmar a opcao
pub const IN_MENU_BACK: u32 = 64; // ESC: voltar para o menu
// letras do KONAMI (↑↑↓↓←→←→B A na tela de CONTROLES abre ST_SELECT): o
// rastreio do código vive na RT (KONAMI_I), então o glue mapeia B/A para
// bits próprios — o A das letras NÃO é o A do esquema (que era o IN_LEFT):
// no menu normal da controls, IN_MENU_A continua alternando o esquema p/ WASD
pub const IN_MENU_B: u32 = 32;
pub const IN_MENU_A: u32 = 512;
pub(crate) const KONAMI: [u32; 10] =
    [IN_UP, IN_UP, IN_DOWN, IN_DOWN, IN_LEFT, IN_RIGHT, IN_LEFT, IN_RIGHT, IN_MENU_B, IN_MENU_A];

// ---- ruído: o eco do castelo vazio ----
pub(crate) const RUN_NOISE: i32 = 15;   // correr: ouvida de quase todo o andar
pub(crate) const WALK_NOISE: i32 = 5;
pub(crate) const SHADOW_NOISE: i32 = 3; // passo no claro r5; a sombra engole o eco (r3)
pub(crate) const SNEAK_NOISE: i32 = 1;
pub(crate) const DOOR_NOISE: i32 = 12;  // abrir porta: barulho forte e exato
pub(crate) const PANT_NOISE: i32 = 8;   // falta de fôlego: rugido involuntário
pub(crate) const DOOR_PENALTY: i32 = 3; // cada porta fechada entre você e ela engole som
pub(crate) const RUB_PENALTY: i32 = 3;  // o escombro também engole
pub(crate) const STAM_MAX: i32 = 100;
pub(crate) const RUN_COST: i32 = 6;     // fôlego por passo corrido
pub(crate) const STAM_REGEN: i32 = 2;   // recuperação por tick sem correr
pub(crate) const PANT_AT: i32 = 25;     // abaixo disso: ofego audível e sem corrida
pub(crate) const RUB_EVIDENCE: i32 = 30; // ticks de prova fresca para ela entrar no escombro
// o acervo DELATA quem corre em cima dele: o craque do osso e o mush molhado
// da carne gritam MAIS que a bota (coordenada exata — loud=true). Só no
// acervo (tiles ¥/¶ da Bocarra); andar/sneak por lá é só cenário.
pub(crate) const BONE_CRACK_NOISE: i32 = 16;
pub(crate) const CORPSE_MUSH_NOISE: i32 = 17;
pub(crate) const EAR_COOL: i32 = 42;     // após uma investigação, ela desconcentra (ticks)
pub(crate) const TRAIL_SCENT: i32 = 260; // por quanto tempo uma sala visitada ainda "cheira"
pub(crate) const TRAIL_W_RECENT: i32 = 14; // peso de sala visitada a 20..140 ticks (masmorra)
pub(crate) const TRAIL_W_OLD: i32 = 5;     // peso de sala visitada a 140..260 ticks (masmorra)

// ---- medo e loucura: a besta vive no RT; o medo vive no SEU peito ----
// Exposição (visão mútua) sobe rápido; longe dela desce DEVAGAR — e quanto
// mais alto o nível, mais lenta a queda: o susto fica preso no corpo.
// Dois freios contra o "medo que nunca aparece" (bancada fear_bench: 94% dos
// ticks no nível 0, coroa-fantasma 0/40 jogos): o TRAUMA (metade do pico
// histórico nunca decai — quase-morte deixa cicatriz, não sentença) e o PAVOR
// AMBIENTE (o castelo respira: sem exposição nenhuma, o medo rasteja até um
// teto por profundidade — no habitat dela você nunca fica são por muito tempo).
pub(crate) const FEAR_MAX: i32 = 100;
pub(crate) const FEAR_CALM_NEED: i32 = 8;     // ticks sem vê-la para começar a se acalmar
// o freio do limiar: o topo da escalada é a DESCIDA dramática — lá em cima o
// corpo para de absorver susto fácil (cada ponto rende menos), então o COLAPSO
// exige exposição LONGA: é o tempo em que o mundo inteiro quebra na tela, com
// você ainda respirando (o pavor atrapalha, jamais mata). No 45→100 do rosto
// dela: de ~8 ticks para ~20.
pub(crate) const FEAR_WORRY_LO: i32 = 72;
pub(crate) const FEAR_WORRY_HI: i32 = 86;
pub(crate) const FEAR_GAIN_HUG: i32 = 7;      // d<=3: o hálito dela no seu rosto
pub(crate) const FEAR_GAIN_CLOSE: i32 = 3;    // d<=8: no campo aberto
pub(crate) const FEAR_GAIN_FAR: i32 = 1;      // vislumbre distante (d<=12)
pub(crate) const FEAR_GAIN_CREEP: i32 = 2;    // sem LOS, d<=3: você logo SABE que ela está ali
pub(crate) const FEAR_GAIN_BODY: i32 = 2;     // escamas do rastro visíveis
pub(crate) const FEAR_GAIN_SPOTTED: i32 = 15; // EV_STINGER: ela TE VIU — pico de pânico
pub(crate) const FEAR_WHELP_AT: [i32; 5] = [0, 30, 18, 9, 9]; // soluço involuntário por nível (cadência)
// pavor ambiente por PROFUNDIDADE (1..8; [0] é pad): teto do medo que o lugar
// impõe e ticks entre cada +1 — monótono na run: subir de volta não desaprende.
// Na BOCARRA o teto fica em METADE (50): o acervo marca (o chão lá embaixo é
// FEAR_MAX, fear.rs — o medo cravado na entrada não decai no fundo), mas NÃO
// envenena a volta: o chão dos andares de cima é o trauma (metade do pico),
// então a escada de volta respira no 50, não em COLAPSO inteiro
pub(crate) const FEAR_AMB_CAP: [i32; 9] = [0, 6, 12, 18, 24, 30, 50, 50, 50];
pub(crate) const FEAR_AMB_N: [i32; 9] = [0, 44, 38, 32, 26, 22, 18, 16, 14];
// alucinações: chance 1/N ticks por NÍVEL (0..4); cadências sobem do calmo
// para a paranoia LENTA mas presente — graça = menos morte, mais pavor
pub(crate) const PH_GHOST_N: [usize; 5] = [1, 30, 18, 12, 14];
pub(crate) const PH_GHOST_MAX: [usize; 5] = [0, 2, 3, 4, 4];
pub(crate) const PH_FAKE_N: [usize; 5] = [1, 120, 25, 18, 13];   // falso `B` (attr 7 — indistinguível)
pub(crate) const PH_CROWN_N: [usize; 5] = [1, 1, 45, 30, 22];    // coroa-fantasma: § onde não existe coroa
pub(crate) const PH_WHISP_N: [i32; 5] = [240, 25, 20, 14, 16];   // bafarra: no CALMO é "foi impressão minha?"
pub(crate) const PH_BODY_N: [i32; 5] = [0, 240, 150, 60, 55];    // passos que não existem: o coração salta
pub(crate) const PH_FADE_T: i32 = 2;      // ticks de evaporação
pub(crate) const FAKE_B_MIN: i32 = 12;    // o falso B nasce com a real fora do raio de morte — mais perto
                               // que isso e ele denuncia a real por contraste (radar grátis)
pub(crate) const PH_CD_MAX: i32 = 10;     // cooldown entre spawns: não enxameia num tick só

// ---- temperamento por tema: fora do habitat ela é quase adormecida; na
// masmorra, a besta de sempre; nos esgotos, mortífera; na BOCARRA (a casa
// da casa) o ofício dela a cada tick: lenta na patrulha que NUNCA dorme,
// e o olhar que raspa o fundo do acervo ----
#[inline]
pub(crate) fn speed_patrol() -> i32 { match theme(unsafe { DEPTH }) { TH_CASTLE => 6, TH_DUNGEON => 4, TH_CAVE => 2, _ => 3 } }
#[inline]
pub(crate) fn speed_invest() -> i32 { match theme(unsafe { DEPTH }) { TH_CASTLE => 4, TH_DUNGEON => 3, TH_CAVE => 2, _ => 2 } }
#[inline]
pub(crate) fn speed_hunt() -> i32 { match theme(unsafe { DEPTH }) { TH_CASTLE => 3, TH_DUNGEON => 2, TH_CAVE => 2, _ => 2 } }
#[inline]
pub(crate) fn ear_cool() -> i32 { match theme(unsafe { DEPTH }) { TH_CASTLE => 60, TH_DUNGEON => EAR_COOL, TH_CAVE => 20, _ => 30 } }
#[inline]
pub(crate) fn hiss_mod() -> u32 { match theme(unsafe { DEPTH }) { TH_CASTLE => 90, TH_DUNGEON => 47, TH_CAVE => 10, _ => 23 } }
// peso do rastro do jogador no sorteio de salas: no térreo o passado cheira
// pouco; na casa dela o cheiro de VOCÊ é a única luz que ela segue
#[inline]
pub(crate) fn trail_weights() -> (i32, i32) {
    match theme(unsafe { DEPTH }) { TH_CASTLE => (7, 2), TH_DUNGEON => (TRAIL_W_RECENT, TRAIL_W_OLD), TH_CAVE => (28, 12), _ => (21, 8) }
}
// o olhar dela é mais letal no habitat: a Cloaca engole luz e pessoas —
// e no acervo, o fundo do fundo, o fundo olha de volta mais longe
#[inline]
pub(crate) fn gaze_r() -> i32 {
    match theme(unsafe { DEPTH }) {
        // o tutorial: o olhar dela ainda mata, mas de mais perto — a licao e
        // aprender a se esconder, nao decorar o corredor
        TH_CASTLE => GAZE_R - 1,
        TH_SEWER => GAZE_R + 1,
        TH_CAVE => GAZE_R + 2,
        _ => GAZE_R,
    }
}
// bônus de habitat: na água ela anda a CADA TICK — é o meio nativo dela
#[inline]
pub(crate) fn speed_now(base: i32) -> i32 {
    unsafe {
        if tile_at(BX, BY) == T_WATER && base > 1 { base - 1 } else { base }
    }
}
