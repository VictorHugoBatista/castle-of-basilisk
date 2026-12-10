//! A LORE DA FASE 6: relíquias raras, exame paginado e o códice.
//!
//! Todo texto de tela mora AQUI (ASCII, sem acento — LORE §9.3): o exame
//! das raras (3-4 páginas), a lore das comuns (3) e o texto da primeira
//! pega de arma/armadura (2). O runtime não aloca: tabelas `const` de
//! `&str`/`&[&str]` no segmento de dados, como os pensamentos.
//!
//! O exame NÃO pausa o tick (prd-extracao-saqueadores-vida.md fase 6): `exam_tick()` roda no topo
//! de `game_step` e o `render()` dá prioridade à página sobre o anúncio de
//! andar e a voz da cabeça. O mundo continua — e no fundo da Bocarra ler é
//! o gênero puro.

use crate::*;

// ================= a tabela (id -> nome + páginas) =================

// Ids 1..23 (0 = nenhum). A ordem é contrato do CODEX (bits do u32).
//   1..4   relíquias comuns (um tipo por tema; ITENS §4)
//   5..8   relíquias raras (3-4 páginas; ITENS §5)
//   9..14  armas (mãos/estilete/pá/foice/sabre/clava; ITENS §2)
//   15..18 armaduras (roupas/manto/túnica/couraça; ITENS §3)
//   19..23 os objetos da queda (3-4 páginas; a história no chão, ITENS §9)
pub(crate) const LORE_COUNT: usize = 24;
// bits 1..23 (o 0 não é texto) — o espelho do JS usa a MESMA máscara
pub(crate) const CODEX_MASK: u32 = (1u32 << LORE_COUNT as u32) - 2;

pub(crate) const LORE_NAMES: [&str; LORE_COUNT] = [
    "",
    "MOEDA VELHA",
    "INSIGNIA DE CELA",
    "CUNHA DE CHUMBO",
    "BOTAO DE OSSO",
    "INSIGNIA DO CAPITAO",
    "COLHER DE RACAO",
    "SINO SEM BADALO",
    "PA QUEBRADA",
    "MAOS",
    "ESTILETE",
    "PA DOS COVA",
    "FOICE DOS DEVOTOS",
    "SABRE DA GUARDA",
    "CLAVA DOS BEIRA-RIO",
    "ROUPAS DE LADRAO",
    "MANTO DOS COVA",
    "TUNICA DOS DEVOTOS",
    "COURACA AFOGADA",
    "TACA DO BRINDE",
    "LISTA DO SERVO",
    "FOLHA DO TRATADO",
    "COROA DE FESTA",
    "PREGO DE QUILHA",
];

// A pílula confirma imagem, jamais mecanismo (LORE §7) — o mesmo cuidado do
// ITENS.md. Comuns e raras seguem a linha da voz da cabeça (LORE §9.2: o
// ladrão não fala, a cabeça observa), mas com a frase atravessando a virada:
// a página 2 continua a ideia da 1, não começa outra. Nas peças, a legenda
// fechada da estante (WPN_LORE/ARM_LORE) fica no menu; o exame abre o texto
// de duas páginas daqui — o menu pede frase curta, o códice pede parágrafo.
pub(crate) const LORE_PAGES: [&[&str]; LORE_COUNT] = [
    &[],
    // 1 moeda velha (térreo)
    &[
        "o rei gravado na moeda nao esta mais vivo faz tempo.",
        "nem sabia o que o olhava das profundezas",
        "enquanto defendia um reino que ja estava condenado.",
    ],
    // 2 insígnia de cela (masmorras)
    &[
        "a insignia nao tem numero: a cela nao tinha nome.",
        "o nome era o dia que corria na parede,",
        "e o dia acabava quando a racao nao vinha.",
    ],
    // 3 cunha de chumbo (canais)
    &[
        "a cunha carimba um oficio que ninguem vivo sabe ler.",
        "a guarda ainda confere o selo na porta,",
        "como se a ordem antiga pudesse acordar com o barulho.",
    ],
    // 4 botão de osso (Bocarra)
    &[
        "o botao e de osso, do tamanho de um dedo.",
        "a roupa ficou sem dono porque o dono ajoelhou,",
        "e a procissao nao espera quem para no meio do caminho.",
    ],
    // 5 insígnia do capitão da porta (térreo)
    &[
        "o capitao da porta largou a insignia no degrau.",
        "o alfinete ficou aberto, como quem nao tinha pressa,",
        "e a porta ficou aberta tempo demais",
        "para quem tinha jurado fecha-la ate o fim.",
    ],
    // 6 colher de ração (masmorras)
    &[
        "a colher de racao e de bronze e nao tem marca de boca.",
        "na cela, a racao era contada em voz baixa,",
        "para que o prisioneiro seguinte nao soubesse",
        "que a fome ja tinha chegado antes dele.",
    ],
    // 7 sino sem badalo (canais)
    &[
        "o sino de procissao nao tem badalo e nunca vai ter.",
        "quem o pendurou no canal quis que ele nao soasse mais,",
        "e agora os devotos param embaixo para escutar o nada.",
    ],
    // 8 pá quebrada (Bocarra funda)
    &[
        "a pa quebrou no ponto exato em que o dono parou.",
        "a saida era trinta metros de pedra acima,",
        "e os riscos de unha na parede continuam para baixo.",
    ],
    // 9..14 armas
    &[
        "as maos sao o que sobra quando o castelo levou tudo.",
        "e a unica arma que ele nao consegue tomar de volta.",
    ],
    &[
        "o estilete foi feito para o que nao se conta.",
        "a lamina nao brilha, e o punho conhece a mao.",
    ],
    &[
        "a pa dos cova cava fundo e empurra o osso para o lado.",
        "cavam onde o turno manda e nunca acharam o cemiterio.",
    ],
    &[
        "a foice de procissao colhe o que nao e trigo,",
        "e a lamina canta baixo quando a procissao anda.",
    ],
    &[
        "o sabre da guarda alcanca quem nao chega perto,",
        "porque o posto nao acabou quando a ordem acabou.",
    ],
    &[
        "a clava de beira e de madeira com sal e sangue antigo,",
        "e quem a levanta ainda ouve o grito de quem correu.",
    ],
    // 15..18 armaduras
    &[
        "a roupa de ladrao e seca, silenciosa e foi remendada",
        "na medida de uma mao que entrou aqui antes da sua.",
    ],
    &[
        "o manto dos cova cheira a terra e a cova vazia,",
        "e o barro secou no ombro de quem cavava.",
    ],
    &[
        "a tunica palida faz os irmaos nao olharem duas vezes,",
        "e a barra gasta conta quantas vezes o dono ajoelhou.",
    ],
    &[
        "a couraca afogada pesa o peito e o passo,",
        "e por dentro a agua entrou e nunca mais saiu.",
    ],
    // 19 taça do brinde (andar 1) — a voz do rei no banquete sem fim
    &[
        "a mesa so sai quando a paz estiver assinada.",
        "sentei as tres casas lado a lado. era o meu trunfo.",
        "quem come junto nao corta junto. o sangue e a divida.",
    ],
    // 20 lista do servo (andar 2) — o objeto que ele deixou cair; a
    // última página é a lenda que põe o ladrão na pedra
    &[
        "a lista de lugares caiu no corredor de servico.",
        "eu escrevi cada casa e cada nome. o rei mudou tudo.",
        "quando a agua parou de pingar, eu risquei a saida.",
        "a coroa ficou no castelo. eu voltei para os meus.",
    ],
    // 21 folha do tratado (andar 3) — três assinaturas e o branco
    &[
        "tres assinaturas. um espaco em branco.",
        "a tinta secou antes do sangue.",
        "o nome que falta nao e de nenhuma das casas.",
    ],
    // 22 coroa de festa (andar 4) — o ouro que o regente usou
    &[
        "a coroa de ouro pesa menos que a de ferro.",
        "o rei a usou no brinde. todos riram.",
        "a de juramento ficou na agua, com o rei morto.",
    ],
    // 23 prego de quilha (andar 5) — a travessia, sem nome
    &[
        "o prego segurava a quilha de um navio que nao voltou.",
        "as frotas vieram de longe. as casas ja se odiavam.",
        "a costa era de alguem. ninguem perguntou.",
    ],
];

// ---- build quebra se uma página nascer torta, vazia ou fora da régua ----
const MAX_LORE_C: usize = 54;
const fn lore_cabe(pages: &[&str]) -> bool {
    if pages.is_empty() { return false; }
    let mut k = 0;
    while k < pages.len() {
        if pages[k].is_empty() || pages[k].len() > MAX_LORE_C { return false; }
        k += 1;
    }
    true
}
const fn lore_pages_ok() -> bool {
    let mut id = 1;
    while id < LORE_COUNT {
        if !lore_cabe(LORE_PAGES[id]) { return false; }
        id += 1;
    }
    true
}
// A régua do texto-prosa: comuns em 3 páginas, raras em 3-4 (a pá quebrada
// fica em 3), peças em 2. O menu usa WPN_LORE/ARM_LORE (frase fechada); o
// exame das peças é maior de propósito.
const fn lore_len_ok() -> bool {
    let mut c = 1;
    while c <= 4 { if LORE_PAGES[c].len() != 3 { return false; } c += 1; }
    let mut id = 5;
    while id <= 8 { if LORE_PAGES[id].len() < 3 || LORE_PAGES[id].len() > 4 { return false; } id += 1; }
    let mut g = 9;
    while g <= 18 { if LORE_PAGES[g].len() != 2 { return false; } g += 1; }
    let mut s = 19;
    while s < LORE_COUNT { if LORE_PAGES[s].len() < 3 || LORE_PAGES[s].len() > 4 { return false; } s += 1; }
    true
}
const _: () = assert!(lore_pages_ok() && lore_len_ok());

// ================= os ids por origem =================

// A rara é por tema/andar (ITENS §5). Andares 6-7 não têm rara própria:
// a pá quebrada é do fundo do fundo (8) e o sino é dos canais (4-5).
pub(crate) fn lore_rare_id(depth: u8) -> u8 {
    match depth {
        1 => 5,       // insígnia do capitão da porta
        2 | 3 => 6,   // colher de ração
        4 | 5 => 7,   // sino sem badalo
        8 => 8,       // pá quebrada
        _ => 0,
    }
}

// A comum é UM tipo por tema — a mesma régua do rel_kind (ITENS §4).
pub(crate) fn lore_common_id(depth: u8) -> u8 { 1 + rel_kind(depth) as u8 }

#[inline]
pub(crate) const fn lore_wpn_id(w: u8) -> u8 { 9 + if w > 5 { 5 } else { w } }
#[inline]
pub(crate) const fn lore_arm_id(a: u8) -> u8 { 15 + if a > 3 { 3 } else { a } }

// O OBJETO DA QUEDA: o id por andar (1..5), na ordem em que a história
// desce — o plano da run (STORY_FL) escolhe 1-2 desses andares.
// a taça do rei, a lista do servo, o tratado, a coroa de festa e o prego da
// travessia. Os andares 6-8 não têm objeto humano: lá é o acervo dela.
pub(crate) const fn lore_pill_id(depth: u8) -> u8 {
    match depth {
        1 => 19,
        2 => 20,
        3 => 21,
        4 => 22,
        5 => 23,
        _ => 0,
    }
}

// As peças PRÓPRIAS do ladrão não têm "primeira pega": ele nasce com elas.
// O CÓDICE as conhece desde o boot — os bits 10 (estilete) e 15 (roupas)
// entram em toda máscara publicada pelo JS, e o HUD mostra o próprio
// equipamento desde a primeira run. A frase delas nunca reabre numa troca de
// drop (já estão lidas), e a legenda continua sendo a da estante.
pub(crate) const CODEX_DEFAULT: u32 =
    (1u32 << lore_wpn_id(W_STILETTO)) | (1u32 << lore_arm_id(AR_THIEF));

// ================= leitura =================

#[inline]
pub(crate) fn lore_name(id: u8) -> &'static str {
    let id = id as usize;
    if id > 0 && id < LORE_COUNT { LORE_NAMES[id] } else { "" }
}

#[inline]
pub(crate) fn lore_pages(id: u8) -> &'static [&'static str] {
    let id = id as usize;
    if id > 0 && id < LORE_COUNT { LORE_PAGES[id] } else { &[] }
}

#[inline]
pub(crate) fn lore_seen(id: u8) -> bool {
    id > 0 && id < LORE_COUNT as u8 && unsafe { CODEX & (1u32 << id) != 0 }
}

// A rara marca o CÓDICE já na pega (o tile é a cena): se o exame dela entrar
// na fila de outro texto, o id não se perde no desfecho — a saída com a rara
// pode acontecer antes de a sessão dela começar.
pub(crate) fn lore_mark(id: u8) {
    if id > 0 && id < LORE_COUNT as u8 {
        unsafe { CODEX |= 1u32 << id; }
    }
}

// Abre o exame na primeira página. O id entra no CODEX NA HORA (a página
// aparece no render do mesmo tick; a morte depois não apaga o que foi lido).
// Se JÁ há uma sessão, o texto novo entra na FILA: pegar um '¢'/'!'/']'
// lendo nunca rouba as páginas que faltam de uma rara (o tile dela já foi
// consumido — perder a cena seria perder o saque).
fn exam_start(id: u8) {
    if lore_pages(id).is_empty() { return; }
    unsafe {
        EXAM_ON = true;
        EXAM_ID = id;
        EXAM_PG = 0;
        EXAM_T = EXAM_HOLD;
    }
    lore_mark(id);
    push_event(EV_EXAM);
}

fn exam_pending(id: u8) -> bool {
    unsafe {
        for k in 0..EXAM_QN {
            if EXAM_Q[k] == id { return true; }
        }
    }
    false
}

fn exam_queue_push(id: u8) {
    unsafe {
        if EXAM_QN < EXAM_Q.len() {
            EXAM_Q[EXAM_QN] = id;
            EXAM_QN += 1;
        } else {
            // fila cheia: a MAIS ANTIGA cai (a nova pega é a que o jogador
            // acabou de fazer; o mundo não para para ler tudo)
            for k in 1..EXAM_Q.len() { EXAM_Q[k - 1] = EXAM_Q[k]; }
            EXAM_Q[EXAM_Q.len() - 1] = id;
        }
    }
}

fn exam_queue_pop() -> u8 {
    unsafe {
        if EXAM_QN == 0 { return 0; }
        let id = EXAM_Q[0];
        for k in 1..EXAM_QN { EXAM_Q[k - 1] = EXAM_Q[k]; }
        EXAM_QN -= 1;
        id
    }
}

pub(crate) fn lore_open(id: u8) {
    if lore_pages(id).is_empty() { return; }
    if unsafe { EXAM_ON } {
        exam_queue_push(id);
        return;
    }
    exam_start(id);
}

// Primeira pega de arma/armadura/comum: abre só se o tipo ainda não está no
// códice NEM na fila. Uma relíquia rara abre SEMPRE (o objeto é a cena,
// mesmo já lida).
pub(crate) fn lore_open_new(id: u8) {
    if !lore_seen(id) && !exam_pending(id) { lore_open(id); }
}

// A virada de página é automática (o mundo não espera): cada página fica
// EXAM_HOLD ticks de hold; a virada cai no tick seguinte, e a última página
// também fecha sozinha (ou abre o próximo da fila, na mesma hora).
pub(crate) fn exam_tick() {
    unsafe {
        if !EXAM_ON { return; }
        if EXAM_T > 0 { EXAM_T -= 1; return; }
        let pages = lore_pages(EXAM_ID).len();
        if (EXAM_PG as usize) + 1 < pages {
            EXAM_PG += 1;
            EXAM_T = EXAM_HOLD;
            push_event(EV_PAGE);
        } else {
            EXAM_ON = false;
            EXAM_ID = 0;
            EXAM_PG = 0;
            let next = exam_queue_pop();
            if next != 0 { exam_start(next); }
        }
    }
}

// A página corrente, para a linha da voz.
pub(crate) fn exam_text() -> &'static str {
    unsafe {
        if !EXAM_ON { return ""; }
        let pages = lore_pages(EXAM_ID);
        let pg = EXAM_PG as usize;
        if pg < pages.len() { pages[pg] } else { "" }
    }
}

// ================= o códice no título =================

#[inline]
pub(crate) fn codex_mask() -> u32 { unsafe { CODEX } }

pub(crate) fn codex_set(mask: u32) {
    // bits válidos: 1..23 (o 0 não é texto; 24..31 não existem). As peças do
    // próprio ladrão (estilete + roupas) entram SEMPRE: ele nasce com elas,
    // então o código as conhece desde o boot (o debug clear continua zerando
    // para isolar cenário).
    unsafe { CODEX = (mask | CODEX_DEFAULT) & CODEX_MASK; }
}

pub(crate) fn codex_count() -> u32 { codex_mask().count_ones() }

// primeiro id conhecido (0 = códice vazio; só acontece no debug clear)
pub(crate) fn codex_first() -> u8 {
    for id in 1..LORE_COUNT as u8 {
        if lore_seen(id) { return id; }
    }
    0
}

// anda para o próximo/anterior id CONHECIDO, dando a volta; sem nenhum, fica 0.
pub(crate) fn codex_step(from: u8, dir: i32) -> u8 {
    if codex_mask() == 0 { return 0; }
    let n = LORE_COUNT as i32;
    let mut id = from as i32;
    for _ in 0..n {
        id += if dir < 0 { -1 } else { 1 };
        if id < 1 { id = n - 1; } else if id >= n { id = 1; }
        if lore_seen(id as u8) { return id as u8; }
    }
    0
}
