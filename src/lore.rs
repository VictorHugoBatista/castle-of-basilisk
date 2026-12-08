//! A LORE DA FASE 6: relíquias raras, exame paginado e o códice.
//!
//! Todo texto de tela mora AQUI (ASCII, sem acento — LORE §9.3): o exame
//! das raras (2-4 páginas), a lore das comuns (1-2) e a frase da primeira
//! pega de arma/armadura (1). O runtime não aloca: tabelas `const` de
//! `&str`/`&[&str]` no segmento de dados, como os pensamentos.
//!
//! O exame NÃO pausa o tick (prd-extracao-saqueadores-vida.md fase 6): `exam_tick()` roda no topo
//! de `game_step` e o `render()` dá prioridade à página sobre o anúncio de
//! andar e a voz da cabeça. O mundo continua — e no fundo da Bocarra ler é
//! o gênero puro.

use crate::*;

// ================= a tabela (id -> nome + páginas) =================

// Ids 1..18 (0 = nenhum). A ordem é contrato do CODEX (bits do u32).
//   1..4   relíquias comuns (um tipo por tema; ITENS §4)
//   5..8   relíquias raras (2-4 páginas; ITENS §5)
//   9..14  armas (mãos/estilete/pá/foice/sabre/clava; ITENS §2)
//   15..18 armaduras (roupas/manto/túnica/couraça; ITENS §3)
pub(crate) const LORE_COUNT: usize = 19;
// bits 1..18 (o 0 não é texto) — o espelho do JS usa a MESMA máscara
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
];

// A pílula confirma imagem, jamais mecanismo (LORE §7) — o mesmo cuidado do
// ITENS.md. As comuns e as raras seguem a linha da voz da cabeça (LORE §9.2:
// o ladrão não fala, a cabeça observa); a frase da arma é a mesma do loadout.
pub(crate) const LORE_PAGES: [&[&str]; LORE_COUNT] = [
    &[],
    // 1 moeda velha (térreo)
    &["moeda velha. o cunho nao e de ninguem que existiu."],
    // 2 insígnia de cela (masmorras)
    &[
        "insignia de cela. sem numero.",
        "as celas nao tinham nome: tinham dia.",
    ],
    // 3 cunha de chumbo (canais)
    &[
        "cunha de chumbo. o carimbo e de um oficio",
        "que ninguem sabe ler.",
    ],
    // 4 botão de osso (Bocarra)
    &[
        "botao de osso. do tamanho de um dedo.",
        "de uma roupa que ninguem ficou para usar.",
    ],
    // 5 insígnia do capitão da porta (térreo)
    &[
        "o capitao da porta. a insignia ficou.",
        "a porta ficou. ninguem ficou.",
    ],
    // 6 colher de ração (masmorras)
    &[
        "colher de racao, bronze. sem marca de boca.",
        "o bronze nao guarda boca. a fome veio antes.",
    ],
    // 7 sino sem badalo (canais)
    &[
        "sino de procissao. sem badalo.",
        "quem o pendurou quis que ele nao soasse mais.",
    ],
    // 8 pá quebrada (Bocarra funda)
    &[
        "a pa quebrou onde o dono parou.",
        "a saida era trinta metros de pedra acima.",
        "os riscos de unha continuam para baixo.",
    ],
    // 9..14 armas
    &["o que sobra quando tudo falta."],
    &["feito para o que nao se conta."],
    &["pa de cova. cava. corta. empurra o osso."],
    &["foice de procissao. colhe o que nao e trigo."],
    &["sabre de guarda. alcance de quem nao chega perto."],
    &["clava de beira. o atordoado para dois passos."],
    // 15..18 armaduras
    &["roupa de ladrao. seca. silenciosa."],
    &["manto de terra. cheira a cova vazia."],
    &["tunica palida. os irmaos nao olham duas vezes."],
    &["couraca afogada. pesa o peito e o passo."],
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
// As raras são o único exame longo (2-4 páginas); comuns 1-2; peças 1.
const fn lore_len_ok() -> bool {
    let mut id = 5;
    while id <= 8 { if LORE_PAGES[id].len() < 2 || LORE_PAGES[id].len() > 4 { return false; } id += 1; }
    let mut c = 1;
    while c <= 4 { if LORE_PAGES[c].len() > 2 { return false; } c += 1; }
    let mut g = 9;
    while g < LORE_COUNT { if LORE_PAGES[g].len() != 1 { return false; } g += 1; }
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
pub(crate) fn lore_wpn_id(w: u8) -> u8 { 9 + w.min(5) }
#[inline]
pub(crate) fn lore_arm_id(a: u8) -> u8 { 15 + a.min(3) }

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
    // bits válidos: 1..18 (o 0 não é texto; 19..31 não existem).
    unsafe { CODEX = mask & CODEX_MASK; }
}

pub(crate) fn codex_count() -> u32 { codex_mask().count_ones() }

// primeiro id lido (0 = códice vazio)
pub(crate) fn codex_first() -> u8 {
    for id in 1..LORE_COUNT as u8 {
        if lore_seen(id) { return id; }
    }
    0
}

// anda para o próximo/anterior id LIDO, dando a volta; sem nenhum, fica 0.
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
