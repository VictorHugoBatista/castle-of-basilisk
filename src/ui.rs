//! Saída visual: barra de UI, FOV e render (grid, telas título/controles/
//! morte/vitória e render de alucinações).

use crate::*;

// ================= barra de UI =================

// a dica contextual mora na ÚLTIMA LINHA DA TELA (não do mapa): com a câmera
// do esgoto, a linha de baixo do mapa nem sempre está visível.
#[inline]
pub(crate) fn put_ui(x: usize, ch: u8, a: u8) {
    if x < W0 {
        let i = x * 2;
        unsafe { UIROW[i] = ch; UIROW[i + 1] = a; }
    }
}

// write_center para a barra de UI (mesma regra de glifos). Zera a barra
// inteira antes de escrever: os tiles fora da mensagem são SEMPRE vazio —
// sem isso, sobras de dicas anteriores (run passada ou alerta mais longo)
// ficam fantasiando a barra para sempre ('AUM TOQUE... ESCONDA0').
pub(crate) fn write_ui_center(s: &str, a: u8) {
    unsafe { UIROW.fill(0); }
    let n = s.chars().count();
    let x = if n >= W0 { 0 } else { (W0 - n) / 2 };
    for (k, c) in s.chars().enumerate() {
        let ch = if c == '\u{B7}' { 0xB7 } else if c.is_ascii() { c as u8 } else { b'?' };
        put_ui(x + k, ch, a);
    }
}

// glifo único na barra de UI (nome do andar, sem centralizar) — usado pelo
// anúncio de tema ao entrar num piso
// a barra tem W0 células: dica mais longa que 54 perde o CENTER do
// inteiro ((W0-n)/2 = 0 nasce esquerda) e acima de 56 esbarra no corte
// silencioso do put_ui — travado EM COMPILE-TIME (o bug real: a dica nascia
// esquerda e sem o 'A' do ESTA). Não há mais dicas fixas na cadeia: TODO
// texto da barra passa pelo travamento coletivo de thoughts.rs
#[allow(dead_code)]
#[inline]
pub(crate) fn put_ui_str(x: usize, s: &str, a: u8) {
    for (k, c) in s.chars().enumerate() {
        let ch = if c == '\u{B7}' { 0xB7 } else if c.is_ascii() { c as u8 } else { b'?' };
        put_ui(x + k, ch, a);
    }
}

// ================= FOV =================

pub(crate) fn compute_fov() {
    unsafe {
        VIS = [0; N_MAX];
        // pânico (nível 3): o mundo ENCOLHE — raio de visão 6 em vez de 8
        let rr: i32 = if fear_level() >= 3 { 6 } else { 8 };
        let y0 = PY.saturating_sub(rr as usize);
        let y1 = (PY + rr as usize).min(H() - 1);
        let x0 = PX.saturating_sub(rr as usize);
        let x1 = (PX + rr as usize).min(W() - 1);
        for y in y0..=y1 {
            for x in x0..=x1 {
                let ddx = x as i32 - PX as i32;
                let ddy = y as i32 - PY as i32;
                let d2 = ddx * ddx + ddy * ddy;
                let r2: i32 = if tile_at(x, y) == T_SHADOW { 16 } else { rr * rr };
                if d2 > r2 { continue; }
                if los(PX, PY, x, y) {
                    let i = idx(x, y);
                    VIS[i] = 1;
                    SEEN[(DEPTH as usize - 1) * N_MAX + i] = 1;
                }
            }
        }
    }
}

// ================= render =================

#[inline]
pub(crate) fn put(x: usize, y: usize, ch: u8, a: u8) {
    if x < W() && y < H() {
        let i = idx(x, y) * 2;
        unsafe { GRID[i] = ch; GRID[i + 1] = a; }
    }
}
#[inline]
pub(crate) fn clear_cell(x: usize, y: usize, a: u8) { put(x, y, b' ', a); }

pub(crate) fn write_str(x: usize, y: usize, s: &str, a: u8) {
    for (k, c) in s.chars().enumerate() {
        // '·' (U+00B7) vira o byte 0xB7 — o JS renderiza fromCharCode(0xB7) = '·'
        let ch = if c == '\u{B7}' { 0xB7 } else if c.is_ascii() { c as u8 } else { b'?' };
        put(x + k, y, ch, a);
    }
}
pub(crate) fn write_center(y: usize, s: &str, a: u8) {
    let n = s.chars().count();
    let x = if n >= W() { 0 } else { (W() - n) / 2 };
    write_str(x, y, s, a);
}

// arte multilinha centralizada: TODAS as linhas no mesmo x — o alinhamento
// interno vem dos espaços à esquerda de cada literal (nunca torto).
pub(crate) fn write_block_center(y0: usize, rows: &[&str], a: u8) {
    let maxlen = rows.iter().map(|r| r.len()).max().unwrap_or(0);
    let x0 = if maxlen >= W() { 0 } else { (W() - maxlen) / 2 };
    for (k, r) in rows.iter().enumerate() {
        write_str(x0, y0 + k, r, a);
    }
}

const FONT5: [[&str; 5]; 26] = [
    /*A*/ ["#####", "#...#", "#####", "#...#", "#...#"],
    /*B*/ ["####.", "#...#", "####.", "#...#", "####."],
    /*C*/ ["#####", "#....", "#....", "#....", "#####"],
    /*D*/ ["####.", "#...#", "#...#", "#...#", "####."],
    /*E*/ ["#####", "#....", "####.", "#....", "#####"],
    /*F*/ ["#####", "#....", "####.", "#....", "#...."],
    /*G*/ ["#####", "#....", "#..##", "#...#", "#####"],
    /*H*/ ["#...#", "#...#", "#####", "#...#", "#...#"],
    /*I*/ ["#####", "..#..", "..#..", "..#..", "#####"],
    /*J*/ ["..###", "...#.", "...#.", "#..#.", ".##.."],
    /*K*/ ["#..#.", "#.#..", "##...", "#.#..", "#..#."],
    /*L*/ ["#....", "#....", "#....", "#....", "#####"],
    /*M*/ ["#...#", "##.##", "#.#.#", "#...#", "#...#"],
    /*N*/ ["#...#", "##..#", "#.#.#", "#..##", "#...#"],
    /*O*/ ["#####", "#...#", "#...#", "#...#", "#####"],
    /*P*/ ["#####", "#...#", "#####", "#....", "#...."],
    /*Q*/ ["#####", "#...#", "#...#", "#..#.", ".##.#"],
    /*R*/ ["#####", "#...#", "####.", "#..#.", "#...#"],
    /*S*/ ["#####", "#....", "#####", "....#", "#####"],
    /*T*/ ["#####", "..#..", "..#..", "..#..", "..#.."],
    /*U*/ ["#...#", "#...#", "#...#", "#...#", "#####"],
    /*V*/ ["#...#", "#...#", "#...#", ".#.#.", "..#.."],
    /*W*/ ["#...#", "#.#.#", "#.#.#", "##.##", "#...#"],
    /*X*/ ["#...#", ".#.#.", "..#..", ".#.#.", "#...#"],
    /*Y*/ ["#...#", ".#.#.", "..#..", "..#..", "..#.."],
    /*Z*/ ["#####", "...#.", "..#..", ".#...", "#####"],
];

pub(crate) fn write_big(x: usize, y: usize, s: &str, a: u8) {
    let mut cx = x;
    for chb in s.bytes() {
        if chb == b' ' {
            // espaço: avança uma coluna de glifo sem desenhar nada
            cx += 6;
            continue;
        }
        let g = &FONT5[(chb as usize).wrapping_sub(b'A' as usize).min(25)];
        for r in 0..5 {
            for c in 0..5 {
                if g[r].as_bytes()[c] == b'#' { put(cx + c, y + r, b'#', a); }
            }
        }
        cx += 6;
    }
}

// glifos FONT5 centralizados horizontalmente
pub(crate) fn write_big_center(y: usize, s: &str, a: u8) {
    let width = s.chars().count() * 6 - 1; // cada glifo avança 6; o ultimo não usa o espaçador
    if width >= W() { write_big(0, y, s, a); return; }
    write_big((W() - width) / 2, y, s, a);
}

// ================= fonte DENTE (a boca da logo) =================
// glifos 5x6: cada letra É um dente. Na fileira de CIMA (dente_cima) a letra
// pende da gengiva — borda de cima reta, a de baixo afina em dente; o T e o
// F nascem PRESAS (a haste afina em ponta única). Na fileira de BAIXO
// (dente_sobe) a letra ergue do chão — ponta em cima, base apoiada embaixo.
// Só as letras que as duas palavras usam existem; o '_' cobre o resto com
// um bloco (nunca deve ocorrer: as strings são fixas).
fn dente_cima(c: u8) -> &'static [&'static str; 6] {
    match c {
        b'A' => &["#####", "#...#", "#####", "#...#", ".#.#.", "..#.."],
        b'C' => &[".####", "#....", "#....", "#....", "#....", ".###."],
        b'E' => &["#####", "#....", "####.", "#....", "#....", "####."],
        b'F' => &["#####", "#....", "####.", "#....", "##...", ".#..."],
        b'L' => &["#....", "#....", "#....", "#....", "##...", ".###."],
        b'O' => &["#####", "#...#", "#...#", "#...#", "#...#", ".###."],
        b'S' => &[".####", "#....", ".###.", "....#", "....#", "####."],
        b'T' => &["#####", ".###.", ".###.", "..#..", "..#..", "..#.."],
        _ => &["#####", "#####", "#####", "#####", "#####", "#####"],
    }
}
fn dente_sobe(c: u8) -> &'static [&'static str; 6] {
    match c {
        b'A' => &["..#..", ".#.#.", "#...#", "#####", "#...#", "#...#"],
        b'B' => &[".###.", "#...#", "#...#", "####.", "#...#", "####."],
        b'I' => &["..#..", "..#..", "..#..", "..#..", "..#..", ".###."],
        b'K' => &["#..#.", "#.#..", "##...", "#.#..", "#..#.", "#...#"],
        b'L' => &[".#...", "##...", "##...", "##...", "##...", "####."],
        // o S ergue EM PÉ: espelhado, o ziguezague inverte a leitura e o
        // dente vira um Z (BAZILISK) — de pé ele continua dente e lera
        b'S' => &[".####", "#....", ".###.", "....#", "....#", "####."],
        _ => &["#####", "#####", "#####", "#####", "#####", "#####"],
    }
}

// a fonte dente desenhada na tela: mesmo contrato do write_big (avanço de 6
// por glifo, sem alocação) com glifos de 6 linhas
pub(crate) fn write_dente(x: usize, y: usize, s: &str, a: u8, sobe: bool) {
    let mut cx = x;
    for chb in s.bytes() {
        if chb == b' ' {
            cx += 6;
            continue;
        }
        let g = if sobe { dente_sobe(chb) } else { dente_cima(chb) };
        for r in 0..6 {
            for c in 0..5 {
                if g[r].as_bytes()[c] == b'#' { put(cx + c, y + r, b'#', a); }
            }
        }
        cx += 6;
    }
}

// glifos dente centralizados horizontalmente (mesma conta do write_big_center)
pub(crate) fn write_dente_center(y: usize, s: &str, a: u8, sobe: bool) {
    let width = s.chars().count() * 6 - 1;
    if width >= W() { write_dente(0, y, s, a, sobe); return; }
    write_dente((W() - width) / 2, y, s, a, sobe);
}

pub(crate) fn attr_of(t: u8) -> u8 {
    match t {
        T_FLOOR => A_FLOOR,
        T_WALL => A_WALL,
        T_SHADOW => A_SHADOW,
        T_DOOR => A_DOOR,
        T_DOWN | T_UP => A_STAIR,
        T_CROWN | T_SHARD => A_CROWN, // '§' e '¤': a MESMA matéria (o brilho é igual, o glifo é o que distingue)
        T_PILLAR => A_WALL,
        T_RUBBLE => A_RUBBLE,
        T_WATER => A_WATER, // T_SHALLOW tem o MESMO valor do T_WATER (b'='): o braço único já cobre os dois
        T_BARS => A_WALL,
        T_SKULL | T_CORPSE => A_RUBBLE, // '¥'/'¶': osso e carne do acervo, cor de osso
        T_RELIC => A_RELIC, // '¢': o saque comum — âmbar do tema (paleta 17), material de ladrão
        T_RARE => A_LORE,   // '*': a relíquia rara — pálido frio do exame (paleta 23)
        T_PILL => A_RELIC,  // '?': o objeto da queda — âmbar de achado; a história
                            // entra no exame/códice, o objeto não vai para a sacola
        T_WEAPON | T_ARMOR => A_RELIC, // '!'/']': a cor do GRUPO é o item (o
                                       // passe de drops re-veste com o attr do
                                       // grupo; o âmbar aqui é o material de
                                       // ladrão — o estilete caído, as roupas)
        T_OFFER => A_OFFER, // 'ª': a oferenda — pálido lavado (a fé não é pensamento)
        _ => A_FLOOR,
    }
}

pub(crate) fn render() {
    unsafe {
        let st = STATE;
        // Telas de UI (título/controles/morte/vitoria) sao compostas SEMPRE no
        // viewport padrao 56x32 — senao morrer num andar largo (esgoto 80x44)
        // rasgava a tela de morte: o JS fora de jogo le o grid como 56 colunas.
        if st != ST_PLAY && (DIMW != W0 || DIMH != H0) {
            DIMW = W0;
            DIMH = H0;
        }
        // fundo
        for y in 0..H() {
            for x in 0..W() {
                let i = idx(x, y);
                if st == ST_PLAY {
                    if SEEN[(DEPTH as usize - 1) * N_MAX + i] == 1 {
                        let t = MAP[i];
                        let a = attr_of(t) | if VIS[i] == 1 { 0 } else { DIM };
                        put(x, y, t, a);
                    } else {
                        clear_cell(x, y, A_VOID);
                    }
                } else {
                    clear_cell(x, y, A_VOID);
                }
            }
        }

        if st == ST_PLAY {
            // corpo (rastro de escamas): só o que você CONSEGUE ver dela
            let blen = BODYBUF[0] as usize;
            for k in 0..blen {
                let sx = BODYBUF[k * 2 + 1] as usize;
                let sy = BODYBUF[k * 2 + 2] as usize;
                if sx == BX && sy == BY { continue; }
                let i = idx(sx, sy);
                if VIS[i] == 1 && cheb(sx, sy, PX, PY) <= 14 {
                    put(sx, sy, b'~', A_BODY);
                }
            }
            // cabeça (só o que você CONSEGUE ver)
            let bi = idx(BX, BY);
            if VIS[bi] == 1 {
                let d = cheb(BX, BY, PX, PY);
                if d <= 14 { put(BX, BY, b'B', A_BAS); }
            }

            // ---- fase 3: os SAQUEADORES (a casa habitada entra em tela) ----
            // só o que você VÊ: grupo em movimento não deixa memória (o tile
            // embaixo volta no dif — e a lembrança é só do chão)
            for i in 0..NPC_MAX {
                if !npc_on(i) { continue; }
                let (nx, ny) = (npc_x(i), npc_y(i));
                let ni = idx(nx, ny);
                if VIS[ni] == 1 {
                    let attr = match npc_g(i) {
                        G_COVA => A_COVA,
                        G_GUARDA => A_GUARDA,
                        G_DEVOTO => A_DEVOTO,
                        _ => A_BEIRA,
                    };
                    let glyph = match npc_g(i) {
                        G_COVA => b'c',
                        G_GUARDA => b'g',
                        G_DEVOTO => b'd',
                        _ => b'r',
                    };
                    put(nx, ny, glyph, attr);
                    // a chegada na voz da cabeça: primeira vista de cada
                    // grupo na run (SAQUEADORES.md §4 — glifo, som, e A
                    // OBSERVAÇÃO; o nome de grupo nenhum é dito, o ofício é)
                    if !SEEN_G[npc_g(i) as usize] {
                        SEEN_G[npc_g(i) as usize] = true;
                        TH_KIND = K_PRIMEIRA; // a voz da cabeça observa (thoughts.rs)
                        TH_P = npc_g(i) as usize;
                        TH_I = 0;
                        TH_CHG = TICK;
                    }
                }
            }
            // drops '!'/'']' e corpos '¶' saqueáveis: a COR DO GRUPO é a
            // identidade do item — re-vestida sobre o tile lembrado (o ¶ do
            // acervo que ELA traz não mora no registro: fica cor de osso)
            for i in 0..D_MAX {
                if DROPS[i * DR_STRIDE] != 1 { continue; }
                let (dx, dy) = (DROPS[i * DR_STRIDE + 1] as usize, DROPS[i * DR_STRIDE + 2] as usize);
                let di = idx(dx, dy);
                if SEEN[(DEPTH as usize - 1) * N_MAX + di] != 1 { continue; }
                let g = DROPS[i * DR_STRIDE + 4];
                let a = if g == 0xFF { A_RELIC } else { A_COVA + g };
                put(dx, dy, DROPS[i * DR_STRIDE + 3], if VIS[di] == 1 { a } else { a | DIM });
            }
            for i in 0..NC_MAX {
                if CORPSES[i * NC_STRIDE] != 1 || CORPSES[i * NC_STRIDE + 4] != 1 { continue; }
                let (cx, cy) = (CORPSES[i * NC_STRIDE + 1] as usize, CORPSES[i * NC_STRIDE + 2] as usize);
                let ci = idx(cx, cy);
                if SEEN[(DEPTH as usize - 1) * N_MAX + ci] != 1 { continue; }
                let a = A_COVA + CORPSES[i * NC_STRIDE + 3];
                put(cx, cy, T_CORPSE, if VIS[ci] == 1 { a } else { a | DIM });
            }
            put(PX, PY, b'@', A_PLAYER);

            // ---- medo: as mentiras do RT (nunca no MAP/SEEN: só no render) ----
            render_phantoms();

            // dica contextual — a barra fala SÓ com a voz da cabeça: não
            // existem mais dicas fixas (o susto, a caça, a investigação, o
            // escombro e a volta também são pensamentos; src/thoughts.rs).
            // Quando ela CAÇA, o pensamento veste a cor de alerta (A_ALERT,
            // pisca vermelho): o pânico dele é o sinal de urgência que resta
            let mut scare_head = false;
            let mut scare_tail = false;
            if BST != B_HUNT {
                // susto: ela na VISTA (cabeça, ou cauda pelo rastro) — e ela
                // não caçando (caçando, o pool de caça fala)
                if VIS[idx(BX, BY)] == 1 {
                    scare_head = true;
                } else {
                    let blen = BODYBUF[0] as usize;
                    for k in 0..blen {
                        let sx = BODYBUF[k * 2 + 1] as usize;
                        let sy = BODYBUF[k * 2 + 2] as usize;
                        if VIS[idx(sx, sy)] == 1 { scare_tail = true; break; }
                    }
                }
            }
            // chegada num andar novo: o NOME do lugar fala por uns ticks;
            // depois a voz da cabeça toma a barra. O EXAME (fase 6) fala
            // ANTES dos dois: a página é o que o ladrão está lendo AGORA —
            // e o mundo continua (game_step não pausa)
            let exam = if EXAM_ON { exam_text() } else { "" };
            if !exam.is_empty() {
                write_ui_center(exam, A_LORE);
            } else if TICK - ARRIV < 18 {
                write_ui_center(floor_name(DEPTH), A_TITLE);
            } else {
                let mattr = if BST == B_HUNT { A_ALERT } else { A_THOUGHT };
                write_ui_center(ui_thought(scare_head, scare_tail), mattr);
            }
        } else if st == ST_TITLE {
            render_title();
        } else if st == ST_CONTROLS {
            render_controls();
        } else if st == ST_SELECT {
            render_select();
        } else if st == ST_DEBUG {
            render_debug();
        } else if st == ST_LOADOUT {
            render_loadout();
        } else if st == ST_CODEX {
            render_codex();
        } else if st == ST_DEAD {
            render_dead();
        } else if st == ST_EXTRACT {
            render_extract();
        } else {
            render_win();
        }
        diff_pass(); // o diff acompanha TODA composição (jogo e telas de UI)
    }
}

// as alucinações desenham por ÚLTIMO (sobre a memória do mapa). Fantasmas
// vivem no "lembrado": fora do VIS, escurecem como qualquer tile 0x80.
// Falso B desenha só quando VISÍVEL — exatamente como o real se esconde.
pub(crate) fn render_phantoms() {
    unsafe {
        for k in 0..4 {
            if !PH_ON[k] { continue; }
            let (x, y) = (PH_X[k] as usize, PH_Y[k] as usize);
            if tile_at(x, y) == T_WALL || tile_at(x, y) == T_PILLAR { continue; } // parede sólida engole
            let i = idx(x, y);
            let mut a = A_GHOST;
            if VIS[i] != 1 { a |= DIM; }          // na memória: dim
            if PH_FADE[k] > 0 { a |= DIM; }        // evaporando: dim duplo do JS (shade)
            put(x, y, b'o', a);
        }
        if FB_ON && VIS[idx(FB_X, FB_Y)] == 1 {
            let a = if FB_FADE > 0 { A_BAS | DIM } else { A_BAS };
            put(FB_X, FB_Y, b'B', a);
        }
        if PC_ON && SEEN[(DEPTH as usize - 1) * N_MAX + idx(PC_X, PC_Y)] == 1 {
            let i = idx(PC_X, PC_Y);
            let mut a = A_CROWN;
            if VIS[i] != 1 { a |= DIM; }
            if PC_FADE > 0 { a |= DIM; }
            put(PC_X, PC_Y, T_CROWN, a);
        }
    }
}

pub(crate) fn render_title() {
    // moldura
    for x in 0..W() {
        put(x, 0, b'-', A_TITLE);
        put(x, H() - 2, b'-', A_TITLE);
    }
    for y in 0..H() {
        put(0, y, b'|', A_TITLE);
        put(W() - 1, y, b'|', A_TITLE);
    }
    put(0, 0, b'+', A_TITLE);
    put(W() - 1, 0, b'+', A_TITLE);
    put(0, H() - 2, b'+', A_TITLE);
    put(W() - 1, H() - 2, b'+', A_TITLE);

    // A LOGO: a boca dela. As letras SÃO os dentes, na fonte dente (5x6): a
    // fileira de cima PENDE da gengiva — borda reta em cima, afilando em
    // dente embaixo; o T e o F nascem PRESAS (a haste afina em ponta). A de
    // baixo ERGUE do chão do escuro — ponta em cima, base apoiada embaixo.
    // Os dois olhos vermelhos (o mesmo A_BAS do B em jogo) moram nos VÃOS
    // dos dentes de cima: o primeiro no vão entre o A e o S, o segundo no
    // vão entre o espaço e o O (cada glifo avança 6 colunas; o vão entre o
    // glifo k e o k+1 nasce em xc + (k+1)*6 - 1).
    let wc = "CASTLE OF".chars().count() * 6 - 1;
    let xc = (W() - wc) / 2;
    let ea = xc + 2 * 6 - 1; // olho 1: o vão entre o A e o S
    let eb = xc + 7 * 6 - 1; // olho 2: o vão entre o espaço e o O
    for r in 0..2 {
        for c in 0..2 {
            put(ea + c, 3 + r, b'#', A_BAS);
            put(eb + c, 3 + r, b'#', A_BAS);
        }
    }
    // a luz dos olhos escorre (dim)
    put(ea, 5, b'~', A_BAS | DIM);
    put(ea + 1, 5, b'~', A_BAS | DIM);
    put(eb, 5, b'~', A_BAS | DIM);
    put(eb + 1, 5, b'~', A_BAS | DIM);

    // dentes de cima: a palavra pende da gengiva
    write_dente_center(6, "CASTLE OF", A_TITLE, false);
    // o veneno pinga no escuro da goela
    put(W() / 2 - 20, 12, 0xB7, A_BAS | DIM);
    put(W() / 2 - 1, 12, 0xB7, A_BAS | DIM);
    put(W() / 2 + 17, 12, 0xB7, A_BAS | DIM);
    put(W() / 2 - 10, 13, 0xB7, A_BAS | DIM);
    put(W() / 2 + 8, 13, 0xB7, A_BAS | DIM);
    // dentes de baixo: a palavra ergue do chão do escuro — na MESMA cor do
    // título (ambar, sem vida): o vermelho é só dos olhos, que são os únicos
    // a respirar na boca
    write_dente_center(14, "BASILISK", A_TITLE, true);

    // o menu respira no espaço que sobrou: a boca ocupa o topo, o menu
    // centraliza no vão livre abaixo dela (sem tagline competindo).
    // SEM alocacao: format! cresceria a memoria do wasm e desanexava as views do JS.
    // A ESTANTE NÃO FALA AQUI (a pedido do dono: a lista dela mora SÓ na
    // tela própria, render_loadout).
    unsafe {
        let items = [("INICIAR", 22), ("CONTROLES", 24), ("CODICE", 26)];
        // os três itens nascem no MESMO x: o menu é um bloco centrado pelo
        // rótulo mais longo (CONTROLES). A MOLDURA do selecionado também é
        // do bloco inteiro (o '<' fica no fim do bloco, não colado no
        // rótulo curto): senão o CODICE de 6 letras puxava a linha para a
        // esquerda e o menu inteiro parecia descentrado.
        let maxn = items.iter().map(|(l, _)| l.chars().count()).max().unwrap_or(0);
        let x0 = (W() - maxn) / 2;
        for (k, (label, y)) in items.iter().enumerate() {
            let sel = MENU_SEL == k as u8;
            let a = if sel { A_TITLE } else { A_UI };
            write_str(x0, *y, label, a);
            if sel {
                write_str(x0 - 2, *y, "> ", a);
                write_str(x0 + maxn + 1, *y, "<", a);
            }
        }
    }

    write_center(H() - 3, "W/S ou setas escolhem · ENTER confirma", A_UI);
    // a versão fica ABAIXO da moldura (H()-1), fora da linha pontilhada de
    // baixo (H()-2): não disputa espaço com a dica nem com o menu.
    write_center(H() - 1, VERSION, A_UI | DIM);
}

// número de 1-2 dígitos na célula (a estante e a carga não formatam strings:
// sem alocar). Devolve a coluna seguinte.
pub(crate) fn put_num(x: usize, y: usize, n: u32, a: u8) -> usize {
    let mut x = x;
    if n >= 10 { put(x, y, b'0' + (n / 10) as u8, a); x += 1; }
    put(x, y, b'0' + (n % 10) as u8, a);
    x + 1
}

// A TELA DE LOADOUT (fase 5): o ladrão arma-se com o que a ESTANTE guarda.
// Três campos (arma, armadura, carga), cursor igual ao da escolha de andar;
// uma linha de lore por peça (ITENS.md — a voz da cabeça confirma imagem e
// nunca mecanismo). ENTER entra no castelo; ESC volta ao título.
pub(crate) fn render_loadout() {
    // moldura (igual ao título, em âmbar)
    for x in 0..W() {
        put(x, 0, b'-', A_TITLE);
        put(x, H() - 2, b'-', A_TITLE);
    }
    for y in 0..H() {
        put(0, y, b'|', A_TITLE);
        put(W() - 1, y, b'|', A_TITLE);
    }
    put(0, 0, b'+', A_TITLE);
    put(W() - 1, 0, b'+', A_TITLE);
    put(0, H() - 2, b'+', A_TITLE);
    put(W() - 1, H() - 2, b'+', A_TITLE);

    write_big_center(2, "A ESTANTE", A_TITLE);
    write_center(8, "o que voce extraiu, o castelo devolve:", A_UI);

    unsafe {
        let mut total = 0usize;
        for f in 1..=8usize { total += shelf_r(f) as usize; }
        // ---- campo ARMA ----
        let mut y = 10usize;
        let selw = LO_SEL == 0;
        if selw { write_str(8, y, ">", A_TITLE); }
        write_str(11, y, "ARMA:", if selw { A_TITLE } else { A_UI });
        write_str(18, y, WPN_NAMES[LO_WPN as usize], if selw { A_TITLE } else { A_UI });
        write_center(11, WPN_LORE[LO_WPN as usize], A_THOUGHT);

        // ---- campo ARMADURA ----
        y = 13;
        let sela = LO_SEL == 1;
        if sela { write_str(8, y, ">", A_TITLE); }
        write_str(11, y, "PELE:", if sela { A_TITLE } else { A_UI });
        write_str(18, y, ARM_NAMES[LO_ARM as usize], if sela { A_TITLE } else { A_UI });
        write_center(14, ARM_LORE[LO_ARM as usize], A_THOUGHT);

        // ---- campo CARGA (a sacola sai pesada da estante) ----
        y = 16;
        let selc = LO_SEL == 2;
        if selc { write_str(8, y, ">", A_TITLE); }
        write_str(11, y, "CARGA:", if selc { A_TITLE } else { A_UI });
        put(18, y, if LO_BAG > 0 { b'0' + LO_BAG } else { b'-' }, if selc { A_TITLE } else { A_RELIC });
        write_str(20, y, "reliquia(s) na sacola", if selc { A_TITLE } else { A_UI });
        // o que a estante guarda: contagem POR TEMA, em DUAS linhas — a
        // estante cheia (4 tipos com 2 dígitos) não cabe numa linha de 56
        // e o put() cortaria o último tipo sem avisar
        let mut kinds = [0usize; 4];
        for f in 1..=8usize { kinds[rel_kind(f as u8)] += shelf_r(f) as usize; }
        // peças da estante: bits 2..5 de arma (o estilete/maos são próprios)
        // e 1..3 de armadura (as roupas são próprias) — ITENS §2/§3
        let wn = ((shelf_wmask() >> 2) & 0b1111).count_ones();
        let an = ((shelf_amask() >> 1) & 0b111).count_ones();
        write_str(2, 18, "a estante tem:", A_UI);
        let (mut krow, mut kx, mut kplace) = (18usize, 17usize, 0usize);
        for k in 0..4usize {
            if kinds[k] == 0 { continue; }
            if kplace == 2 { krow = 19; kx = 17; kplace = 0; }
            if kplace > 0 { put(kx, krow, 0xB7, A_RELIC); kx += 2; }
            let s = REL_NAME[k];
            write_str(kx, krow, s, A_RELIC); kx += s.chars().count() + 1;
            kx = put_num(kx, krow, kinds[k] as u32, A_UI) + 1; // o respiro antes do ·
            kplace += 1;
        }
        if total == 0 {
            // "nada" antigo mentia quando a estante só tinha PEÇA (a clava
            // extraída não é relíquia): o campo ARMA só mostra o SELECIONADO,
            // então o jogador lia "nada" e achava que a clava não voltou.
            if wn == 0 && an == 0 {
                write_str(17, 18, "nada", A_UI);
            } else {
                let mut x = 17;
                if wn > 0 {
                    write_str(x, 18, "armas ", A_UI); x += 6;
                    x = put_num(x, 18, wn, A_UI);
                }
                if an > 0 {
                    if wn > 0 { put(x, 18, 0xB7, A_UI); x += 2; }
                    write_str(x, 18, "peles ", A_UI); x += 6;
                    put_num(x, 18, an, A_UI);
                }
            }
        }
        // as PEÇAS da estante em linha própria (o campo acima mostra só a
        // escolhida; sem esta linha, uma clava extraída sumia atrás do
        // "ESTILETE" do loadout e o jogador achava que ela não voltou)
        if wn + an > 0 {
            let mut x = 2;
            write_str(x, 24, "na estante:", A_UI); x += 12;
            if wn > 0 {
                write_str(x, 24, "armas ", A_UI); x += 6;
                x = put_num(x, 24, wn, A_UI);
            }
            if an > 0 {
                if wn > 0 { put(x, 24, 0xB7, A_UI); x += 2; }
                write_str(x, 24, "peles ", A_UI); x += 6;
                put_num(x, 24, an, A_UI);
            }
        }

        // o saque POR ANDAR DE ORIGEM (a mesma lista compacta que um dia
        // morou no título — o dono a mandou para dentro do menu próprio);
        // oito andares não cabem numa linha: quatro por linha, rows 20/21
        if total > 0 {
            write_str(2, 20, "por origem:", A_UI);
            let (mut orow, mut x, mut oplace) = (20usize, 14usize, 0usize);
            for f in 1..=8usize {
                let v = shelf_r(f);
                if v == 0 { continue; }
                if oplace == 4 { orow = 21; x = 14; oplace = 0; }
                if oplace > 0 {
                    put(x, orow, 0xB7, A_RELIC); x += 2; // o separador ·
                }
                put(x, orow, b'0' + f as u8, A_UI); x += 1;
                put(x, orow, b'x', A_UI); x += 1;
                x = put_num(x, orow, v as u32, A_UI) + 1;
                oplace += 1;
            }
        }

        // a lembrança do custo: relíquia carregada é ouvido carregado
        // (duas linhas: a frase inteira não cabe nas 56 colunas)
        if LO_BAG > 0 {
            write_center(22, "sair pesado e sair barulhento:", A_UI);
            write_center(23, "o jingle das moedas te denuncia.", A_UI);
        }
    }

    write_center(26, "W/S escolhe o campo · A/D muda · ENTER entra", A_UI);
    write_center(27, "ESC - voltar", A_UI);
}

// O CÓDICE é a HISTÓRIA; a ESTANTE é o objeto. O marcador evita a leitura
// de que um nome no código é uma posse: '+' = o próprio do ladrão (sempre
// com ele), '*' = a peça está na estante agora, sem marca = só a história
// ficou (a clava lida e depois perdida/queimada é o caso real).
fn lore_gear_mark(id: u8) -> u8 {
    if (9..=14).contains(&id) {
        let w = id - 9;
        if w <= 1 { return b'+'; }
        if (shelf_wmask() & (1u32 << w)) != 0 { return b'*'; }
    } else if (15..=18).contains(&id) {
        let a = id - 15;
        if a == 0 { return b'+'; }
        if (shelf_amask() & (1u32 << a)) != 0 { return b'*'; }
    }
    0
}

// A TELA DO CODICE (fase 6): o que o ladrão leu vira memória entre runs.
// O JS guarda os ids no localStorage; o RT recebe o espelho no boot e força
// as peças do próprio ladrão (estilete + roupas) — ele nasce sabendo. A tela
// lista SÓ o conhecido, em duas colunas de 9 (janela de 18), e mostra o TEXTO INTEIRO do
// selecionado (até 4 páginas) — o exame paginado continua na run; aqui a
// leitura é a memória, não a cena.
pub(crate) fn render_codex() {
    for x in 0..W() {
        put(x, 0, b'-', A_TITLE);
        put(x, H() - 2, b'-', A_TITLE);
    }
    for y in 0..H() {
        put(0, y, b'|', A_TITLE);
        put(W() - 1, y, b'|', A_TITLE);
    }
    put(0, 0, b'+', A_TITLE);
    put(W() - 1, 0, b'+', A_TITLE);
    put(0, H() - 2, b'+', A_TITLE);
    put(W() - 1, H() - 2, b'+', A_TITLE);

    write_big_center(1, "CODICE", A_TITLE);
    write_center(7, "o que voce sabe nao sai de voce", A_UI);

    let total = codex_count();
    unsafe {
        if total == 0 {
            write_center(13, "nada lido ainda. o castelo guarda", A_UI);
            write_center(14, "o que voce nem sabe que viu.", A_UI);
        } else {
            // O CÓDICE cresceu (LORE_COUNT 24): a tela mostra uma JANELA de
            // 18 (duas colunas de 9) em volta do selecionado; W/S anda e a
            // janela acompanha. O total fica no rodapé; as setas avisam que
            // há mais acima/abaixo.
            let mut seen = [0u8; LORE_COUNT];
            let mut n = 0usize;
            for id in 1..LORE_COUNT as u8 {
                if lore_seen(id) { seen[n] = id; n += 1; }
            }
            let mut sel = CODE_SEL;
            let mut sel_idx = 0usize;
            while sel_idx < n && seen[sel_idx] != sel { sel_idx += 1; }
            if sel_idx == n { sel_idx = 0; sel = seen[0]; }
            let visible = 18usize;
            let start = if n <= visible { 0 } else if sel_idx < 9 {
                0
            } else {
                (sel_idx - 8).min(n - visible)
            };
            let mut k = 0usize;
            while k < visible && start + k < n {
                let id = seen[start + k];
                let (col, row) = if k < 9 { (0usize, 9 + k) } else { (1usize, 9 + k - 9) };
                let x = if col == 0 { 4 } else { 30 };
                let on = id == sel;
                if on { write_str(x - 2, row, "> ", A_TITLE); }
                let name = lore_name(id);
                write_str(x, row, name, if on { A_TITLE } else { A_UI });
                let mk = lore_gear_mark(id);
                if mk != 0 { put(x + name.len() + 1, row, mk, A_RELIC); }
                k += 1;
            }
            if start > 0 { put(W() - 3, 8, b'^', A_UI); }
            if start + visible < n { put(W() - 3, 18, b'v', A_UI); }
            if sel != 0 {
                write_center(19, "o que voce leu:", A_UI);
                let pg = lore_pages(sel);
                let mut k = 0;
                while k < pg.len() && k < 4 {
                    write_center(20 + k, pg[k], A_LORE);
                    k += 1;
                }
            }
            write_str(2, 24, "lidos:", A_UI);
            put_num(9, 24, total, A_UI);
            // a diferença entre as duas memórias, na tela (o caso da clava:
            // lida no código, queimada na morte, ausente da estante)
            write_center(25, "+ proprio · * na estante · sem marca = so historia", A_UI);
        }
    }

    write_center(27, "W/S escolhem · ESC volta", A_UI);
}

pub(crate) fn render_controls() {
    // moldura (igual ao titulo, em ambar)
    for x in 0..W() {
        put(x, 0, b'-', A_TITLE);
        put(x, H() - 2, b'-', A_TITLE);
    }
    for y in 0..H() {
        put(0, y, b'|', A_TITLE);
        put(W() - 1, y, b'|', A_TITLE);
    }
    put(0, 0, b'+', A_TITLE);
    put(W() - 1, 0, b'+', A_TITLE);
    put(0, H() - 2, b'+', A_TITLE);
    put(W() - 1, H() - 2, b'+', A_TITLE);

    // cabeçalho grande
    write_big_center(1, "CONTROLES", A_TITLE);

    // escolha do esquema de teclas (alternavel com A/D ou esquerda/direita)
    unsafe {
        write_center(8, "ESCOLHA COMO VOCE VAI ANDAR:", A_UI);
        let wasd_on = SCHEME == 0;
        write_str(15, 10, "WASD", if wasd_on { A_TITLE } else { A_UI });
        write_str(31, 10, "SETAS", if wasd_on { A_UI } else { A_TITLE });
        if wasd_on {
            write_str(13, 10, ">", A_TITLE);
            write_str(20, 10, "<", A_TITLE);
        } else {
            write_str(29, 10, ">", A_TITLE);
            write_str(37, 10, "<", A_TITLE);
        }
        write_center(12, "A/D ou esquerda/direita alternam", A_UI);

        // tabela de comandos: coluna fixa — o modo escolhido ganha ambar (A_TITLE)
        cmd_row(15, "mover", "WASD  /  SETAS");
        cmd_row(16, "esperar", "ESPACO");
        cmd_row(17, "calar-se", "SHIFT");
        cmd_row(18, "correr", "X      /      K");
        cmd_row(19, "golpe", "J      /      Z");
        cmd_row(20, "portais < e >", "andar sobre eles");
        if wasd_on {
            write_str(31, 15, "WASD", A_TITLE);
            write_str(31, 18, "X", A_TITLE);
            write_str(45, 18, "K", A_TITLE);
        } else {
            write_str(40, 15, "SETAS", A_TITLE);
            write_str(31, 18, "X", A_TITLE);
            write_str(45, 18, "K", A_TITLE);
        }
        write_str(31, 19, "J", A_TITLE);
        write_str(45, 19, "Z", A_TITLE);
    }

    write_center(22, "os dois esquemas de mover e as duplas", A_UI);
    write_center(23, "de correr e de golpe valem sempre;", A_UI);
    write_center(24, "o modo so registra sua preferencia.", A_UI);

    // piscar: JS faz attr 9 tremer
    write_center(28, "ENTER ou ESC - VOLTAR", A_ALERT);
}

// linha da tabela: rotulo, pontilhado ate a coluna 29 e o valor na 31
pub(crate) fn cmd_row(y: usize, label: &str, val: &str) {
    let lx = 11;
    write_str(lx, y, label, A_UI);
    let start = lx + label.chars().count() + 1; // 1 respiro depois do rotulo
    for x in start..30 {
        put(x, y, b'.', A_UI);
    }
    write_str(31, y, val, A_UI);
}

// a ESCOLHA DE ANDAR (o konami, nas controles): quem conhece a casa escolhe
// por onde entrar. Mesma moldura/linguagem do título; nada na tela de
// controles anuncia o código — a escolha é segredo de quem o sabe
pub(crate) fn render_select() {
    // moldura (igual ao titulo, em ambar)
    for x in 0..W() {
        put(x, 0, b'-', A_TITLE);
        put(x, H() - 2, b'-', A_TITLE);
    }
    for y in 0..H() {
        put(0, y, b'|', A_TITLE);
        put(W() - 1, y, b'|', A_TITLE);
    }
    put(0, 0, b'+', A_TITLE);
    put(W() - 1, 0, b'+', A_TITLE);
    put(0, H() - 2, b'+', A_TITLE);
    put(W() - 1, H() - 2, b'+', A_TITLE);

    // respiro: o big-font nasce UMA LINHA abaixo da moldura (o topo respira)
    // e solta mais uma antes do subtítulo (os glifos grandes moram em y 2..6)
    write_big_center(2, "ANDARES", A_TITLE);
    write_center(8, "escolha por onde entrar:", A_UI);

    // cursor 0..7 (andar 1..8): a linha escolhida ambar (A_TITLE); ESC volta
    unsafe {
        let depths: [u8; 8] = [1, 2, 3, 4, 5, 6, 7, 8];
        let mut names: [&str; 8] = [""; 8];
        for (k, d) in depths.iter().enumerate() {
            names[k] = floor_name(*d);
        }
        for k in 0..8usize {
            let y = 10 + k;
            let sel = KONSEL == k as u8;
            let a = if sel { A_TITLE } else { A_UI };
            let num: u8 = b'1' + k as u8;
            if sel { write_str(9, y, ">", A_TITLE); }
            put(11, y, num, a);
            write_str(14, y, names[k], a);
            if k == 7 {
                // o último andar carrega o prêmio: anotação na própria linha
                write_str(14 + names[7].chars().count() + 2, y, "a coroa", A_CROWN);
            }
        }
    }

    write_center(20, "W/S - escolher  ·  ENTER - comecar la", A_UI);
    write_center(21, "D - modo debug  ·  ESC - voltar", A_UI);
}

// O MODO DEBUG (ST_SELECT -> D): a composição da run nasce livre — arma,
// armadura, relíquias por tipo, fragmento e coroa, sem a estante. A tela é
// filha da ESCOLHA DE ANDAR; o segredo continua só de quem digita o konami.
pub(crate) fn render_debug() {
    for x in 0..W() {
        put(x, 0, b'-', A_TITLE);
        put(x, H() - 2, b'-', A_TITLE);
    }
    for y in 0..H() {
        put(0, y, b'|', A_TITLE);
        put(W() - 1, y, b'|', A_TITLE);
    }
    put(0, 0, b'+', A_TITLE);
    put(W() - 1, 0, b'+', A_TITLE);
    put(0, H() - 2, b'+', A_TITLE);
    put(W() - 1, H() - 2, b'+', A_TITLE);

    write_big_center(2, "DEBUG", A_TITLE);
    write_center(8, "comece com o que quiser:", A_UI);

    unsafe {
        let total = DBG_BAG[0] as usize + DBG_BAG[1] as usize
            + DBG_BAG[2] as usize + DBG_BAG[3] as usize;
        let rows = [10usize, 11, 12, 13, 14, 15, 16, 17, 18];
        let labels = ["ANDAR", "ARMA", "PELE", "MOEDA", "INSIGNIA", "CUNHA",
                      "OSSO", "FRAGMENTO", "COROA"];
        for k in 0..9usize {
            let y = rows[k];
            let sel = DBG_SEL == k as u8;
            let a = if sel { A_TITLE } else { A_UI };
            if sel { write_str(6, y, ">", A_TITLE); }
            write_str(8, y, labels[k], a);
            match k {
                0 => {
                    let d = KONSEL + 1;
                    put_num(19, y, d as u32, a);
                    write_str(21, y, floor_name(d), a);
                }
                1 => { write_str(19, y, WPN_NAMES[DBG_WPN as usize], a); }
                2 => { write_str(19, y, ARM_NAMES[DBG_ARM as usize], a); }
                3..=6 => { put_num(19, y, DBG_BAG[k - 3] as u32, a); }
                7 => { write_str(19, y, if DBG_SHARD { "SIM" } else { "NAO" }, a); }
                _ => { write_str(19, y, if DBG_CROWN { "SIM" } else { "NAO" }, a); }
            }
        }

        // a sacola: total e o teto físico (cada 2 = +1 de raio, teto 2)
        write_str(8, 20, "sacola:", A_UI);
        let x = put_num(16, 20, total as u32, if total > 0 { A_RELIC } else { A_UI });
        write_str(x, 20, "/16", A_UI);

        // a linha da voz: a lore da peça escolhida ou a regra do campo
        let hint = match DBG_SEL {
            1 => WPN_LORE[DBG_WPN as usize],
            2 => ARM_LORE[DBG_ARM as usize],
            3..=6 => "cada tipo de reliquia tem contador proprio.",
            7 => "o fragmento chia: pulso e ping acordam na mao.",
            8 => "a coroa chia: a cacada eterna comeca agora.",
            _ => "o andar escolhido mantem as regras de sempre.",
        };
        write_center(22, hint, A_THOUGHT);

        if total > 0 {
            write_center(23, "sair pesado e sair barulhento.", A_UI);
        }
    }

    // a mesa é de validação: o desfecho não alimenta a estante (o aviso
    // existe para ninguém achar que o saque do debug virou troféu)
    write_center(24, "esta run nao absorve a estante.", A_UI);

    write_center(26, "W/S campo  ·  A/D muda  ·  ENTER comeca", A_UI);
    write_center(27, "ESC - voltar", A_UI);
}



pub(crate) fn render_dead() {
    unsafe {
        // moldura completa da tela
        for x in 0..W() {
            put(x, 0, b'-', A_ALERT);
            put(x, H() - 1, b'-', A_ALERT);
        }
        for y in 0..H() {
            put(0, y, b'|', A_ALERT);
            put(W() - 1, y, b'|', A_ALERT);
        }
        put(0, 0, b'+', A_ALERT);
        put(W() - 1, 0, b'+', A_ALERT);
        put(0, H() - 1, b'+', A_ALERT);
        put(W() - 1, H() - 1, b'+', A_ALERT);

        // crânio da besta (todas as linhas com 26 colunas, espelhadas no eixo)
        let skull: [&str; 7] = [
            "         ________         ",
            "       .\"        \".       ",
            "       /          \\       ",
            "       |  o    o  |       ",
            "       |    __    |       ",
            "         \\  vv  /         ",
            "          |||||           ",
        ];
        write_block_center(4, &skull, A_BAS);

        let msg = if DEATH_R == 1 { "O OLHAR TE ENCONTROU." }
            else if DEATH_R == 3 { "O ACO DE OUTRO TE PEGOU." }
            else { "AS ESCAMAS TE TOCARAM." };
        write_center(14, msg, A_ALERT);
        if DEATH_R == 3 {
            write_center(16, "a casa habitada cobra o saque agora.", A_UI);
            write_center(17, "o castelo nao estava vazio.", A_UI);
        } else {
            write_center(16, "seus ossos guardam o castelo agora.", A_UI);
            write_center(17, "o basilisco volta a rondar, paciente.", A_UI);
        }
        write_center(29, "ENTER - O TITULO", A_ALERT);
    }
}

pub(crate) fn render_win() {
    write_center(10, "A COROA E SUA.", A_CROWN);
    write_center(12, "voce escapou do olhar que comeu uma era.", A_UI);
    write_center(14, "o castelo fica orfao de reis.", A_UI);
    write_center(16, "a besta continua, paciente, no escuro.", A_UI);
    unsafe {
        if DBG_RUN { write_center(18, "modo debug: a estante nao recebe este saque.", A_UI); }
    }
    write_center(30, "ENTER - OUTRO DESTINO", A_ALERT);
}

// EXTRAÇÃO PARCIAL: o desfecho do ladrão. Sem coroa, sem fanfarra — a
// casa ficou para trás e você não. A vitória continua sendo SÓ a coroa
// (render_win intacto): esta tela é a fuga que valeu alguma coisa.
pub(crate) fn render_extract() {
    unsafe {
        write_center(10, "VOCE SAIU VIVO.", A_TITLE);
        write_center(12, "o portao fechou. o castelo ficou.", A_UI);
        if BAG > 0 {
            write_center(15, "o saque segue seu:", A_RELIC);
            match BAG {
                1 => { write_center(16, "uma reliquia que o castelo nao recupera.", A_UI); }
                2 => { write_center(16, "duas reliquias que o castelo nao recupera.", A_UI); }
                3 => { write_center(16, "tres reliquias que o castelo nao recupera.", A_UI); }
                _ => { write_center(16, "a sacola inteira. o castelo perdeu.", A_UI); }
            }
            // a rara não ocupa a sacola: quando ela também veio, a história
            // é uma linha própria — o objeto ficou, a lembrança saiu
            if RARE_TAKEN != 0 {
                write_center(17, "a historia tambem saiu com voce.", A_LORE);
            }
        } else if RARE_TAKEN != 0 {
            write_center(15, "a reliquia ficou. a historia saiu com voce.", A_LORE);
        } else if WPN >= 2 || ARM >= 1 {
            // a extração também paga com uma peça que não é o próprio do
            // ladrão (o drop do grupo, ou a peça que a estante emprestou):
            // ela sai com ele e volta para a estante no absorve — a tela
            // NOMEIA o que saiu (quem trocou de arma no caminho confere)
            if WPN >= 2 {
                write_center(15, WPN_OUT[WPN as usize], A_UI);
                if ARM >= 1 { write_center(16, ARM_OUT[ARM as usize], A_UI); }
            } else {
                write_center(15, ARM_OUT[ARM as usize], A_UI);
            }
        } else {
            write_center(15, "as maos voltaram vazias.", A_UI);
        }
        // a sacola/rara não esconde a peça: quando as duas coisas saíram, a
        // peça ganha a linha própria para o jogador conferir o que voltou
        if (BAG > 0 || RARE_TAKEN != 0) && (WPN >= 2 || ARM >= 1) {
            write_center(20, "tambem saiu com voce:", A_UI);
            let mut gy = 21;
            if WPN >= 2 { write_center(gy, WPN_OUT[WPN as usize], A_UI); gy += 1; }
            if ARM >= 1 { write_center(gy, ARM_OUT[ARM as usize], A_UI); }
        }
        if DBG_RUN {
            write_center(18, "modo debug: a estante nao recebe este saque.", A_UI);
        }
        write_center(19, "a coroa continua la dentro.", A_UI);
        write_center(30, "ENTER - OUTRO DESTINO", A_ALERT);
    }
}

// ================= diff de render (produtor Rust) =================

// câmera do RT: segue o jogador, clampa nas bordas do andar (a mesma conta
// que o JS fazia — nasceu aqui, onde o jogador mora; o JS só lê DIFF[1]/[2]).
// Fora de jogo: janela 0,0 (as telas de UI compõem no viewport padrão).
pub(crate) fn cam() -> (usize, usize) {
    unsafe {
        if STATE != ST_PLAY { return (0, 0); }
        (
            PX.saturating_sub(W0 / 2).min(W().saturating_sub(W0)),
            PY.saturating_sub(H0 / 2).min(H().saturating_sub(H0)),
        )
    }
}

// roda no FIM de render(): compara o viewport 56×32 corrente com DIFF_PREV e
// marca em DIFF o que mudou (sticky: OR de todos os renders entre acks).
// Mudança de câmera/andar/tela => bit0 (repinte integral); célula a célula =>
// bitmap em DIFF[3..]. SEM alocação: buffers fixos de state.rs.
pub(crate) fn diff_pass() {
    unsafe {
        let (cx, cy) = cam();
        let wsp = W();
        if cx != DIFF[1] as usize || cy != DIFF[2] as usize || STATE != DIFF_ST || DEPTH != DIFF_DP {
            DIFF[0] |= 1; // repinte integral
        }
        DIFF[1] = cx as u8;
        DIFF[2] = cy as u8;
        DIFF_ST = STATE;
        DIFF_DP = DEPTH;
        for sy in 0..H0 {
            for sx in 0..W0 {
                let si = sy * W0 + sx;
                let wi = ((cy + sy) * wsp + cx + sx) * 2;
                let c0 = GRID[wi];
                let c1 = GRID[wi + 1];
                let p = si * 2;
                if c0 != DIFF_PREV[p] || c1 != DIFF_PREV[p + 1] {
                    DIFF[3 + (si >> 3)] |= 1 << (si & 7); // bit si do bitmap
                    DIFF_PREV[p] = c0;
                    DIFF_PREV[p + 1] = c1;
                }
            }
        }
    }
}

// ---- o HUD: a coluna de quadros nasce AQUI (contrato do JS: pfb_hud_boxes)
// ----
// A cor da peça lida é a do GRUPO, não a do id (a ordem dos ids não é a ordem
// dos grupos: a foice é Devoto e o sabre é Guarda — ITENS §2/§3):
const HUD_WPN_ATTR: [u8; 6] = [17, 17, 18, 20, 19, 21]; // mãos/estilete/pá/foice/sabre/clava
const HUD_ARM_ATTR: [u8; 4] = [17, 18, 20, 19];         // roupas/manto/túnica/couraça

// Deriva a lista de quadros do HUD do estado canônico (CROWN/SHARD, WPN/ARM,
// BAG_O, CODEX) e publica em HUD_BOXES; devolve quantos há. O glue não
// re-deriva nada: mudou a régua de quadro, mudou só aqui (e o sync_stats não
// entra na dança — a leitura é lazy, feita quando o JS pede).
pub(crate) fn hud_boxes() -> usize {
    unsafe {
        // o slot nasce zerado: o buffer é estático e a leitura anterior
        // deixou resto (attr/contador das moedas ficariam colados)
        for k in 0..HUD_BOXES.len() { HUD_BOXES[k] = 0; }
        let mut n = 0usize;
        // a matéria: § coroa, senão ¤ fragmento — a mesma cerca do STATS[8]/[20]
        if CROWN {
            HUD_BOXES[0] = 0xA7;
            HUD_BOXES[1] = (-1i8) as u8;
            HUD_BOXES[2] = 5;
            n = 1;
        } else if SHARD {
            HUD_BOXES[0] = 0xA4;
            HUD_BOXES[1] = (-1i8) as u8;
            HUD_BOXES[2] = 5;
            n = 1;
        }
        // a arma/armadura de cujo TIPO o ladrão já conhece a frase (o estilete
        // e as roupas entram desde a primeira run: CODEX_DEFAULT)
        let wpn = WPN;
        if wpn > 0 && lore_seen(lore_wpn_id(wpn)) {
            HUD_BOXES[n * 4] = 0x21;
            HUD_BOXES[n * 4 + 1] = (-2i8) as u8;
            HUD_BOXES[n * 4 + 2] = HUD_WPN_ATTR[wpn as usize];
            n += 1;
        }
        let arm = ARM;
        if lore_seen(lore_arm_id(arm)) {
            HUD_BOXES[n * 4] = 0x5D;
            HUD_BOXES[n * 4 + 1] = (-2i8) as u8;
            HUD_BOXES[n * 4 + 2] = HUD_ARM_ATTR[arm as usize];
            n += 1;
        }
        // as moedas: um quadro POR tipo de origem (o contador é por tema)
        let mut kinds = [0u8; 4];
        for o in BAG_O {
            if o >= 1 && o <= 8 {
                let t = if o <= 1 { 0 } else if o <= 3 { 1 } else if o <= 5 { 2 } else { 3 };
                kinds[t] += 1;
            }
        }
        for t in 0..4 {
            if kinds[t] > 0 {
                HUD_BOXES[n * 4] = 0xA2;
                HUD_BOXES[n * 4 + 1] = t as u8;
                HUD_BOXES[n * 4 + 3] = kinds[t];
                n += 1;
            }
        }
        n
    }
}

pub(crate) fn sync_stats() {
    unsafe {
        STATS[0] = STATE;
        STATS[1] = DEATH_R;
        STATS[2] = DEPTH;
        STATS[3] = PX as u8;
        STATS[4] = PY as u8;
        STATS[5] = BX as u8;
        STATS[6] = BY as u8;
        STATS[7] = BST;
        STATS[8] = CROWN as u8;
        STATS[10] = NOISEL;                      // HUD: medidor de som
        STATS[11] = STAM.clamp(0, 100) as u8;    // HUD: fôlego
        STATS[12] = (tile_at(PX, PY) == T_RUBBLE) as u8; // você está nos escombros
        STATS[13] = START_REQ;                   // menu: pedido de "Iniciar"
        STATS[14] = MENU_SEL;                    // menu: cursor da tela inicial
        STATS[15] = SCHEME;                      // menu: modo de teclas (0 WASD, 1 SETAS)
        STATS[16] = W().min(255) as u8;            // largura do mapa atual
        STATS[17] = H().min(255) as u8;            // altura do mapa atual
        STATS[18] = FEAR.clamp(0, 100) as u8;      // HUD: medo (0..100)
        STATS[19] = fear_level();                  // HUD: nível do medo (0..4)
        // [20]: o pulso — 1 = você carrega o que chia (fragmento OU coroa,
        // a mesma matéria). Espelho do gate do heart_tick (evento 24)
        STATS[20] = (SHARD || CROWN) as u8;
        // [21]: tema do andar (índice de PALETA JS 0..3 = castelo/masmorra/
        // esgoto/Bocarra) — espelho de theme() (consts.rs): os limites de
        // andar são decisão do RT; o glue lê, nunca re-deriva
        STATS[21] = theme(DEPTH) - 1;
        // ---- o loop de extração (janela aditiva [22..23], prd-extracao-saqueadores-vida.md fase 1) ----
        STATS[22] = BAG;       // a sacola: relíquias comuns carregadas (0..BAG_TOTAL)
        STATS[23] = MAX_DEPTH; // o andar mais fundo alcançado na run (1..8)
        // ---- fase 2: vida e golpe (janela aditiva [24..27], prd-extracao-saqueadores-vida.md) ----
        STATS[24] = HP.clamp(0, HP_MAX) as u8; // a vida do ladrão (4 = cheia)
        STATS[25] = WPN;                       // arma na mão (0 mãos, 1 estilete — ITENS.md §2)
        STATS[26] = ARM;                       // armadura vestida (0 roupas de ladrão — ITENS.md §3)
        STATS[27] = ATK_CD.max(0) as u8;       // cooldown do golpe restante (ticks)
        // ---- fase 3: os saqueadores (janela aditiva [28..29], prd-extracao-saqueadores-vida.md) ----
        STATS[28] = npc_count().min(255) as u8; // corpos em pé no andar (a casa habitada)
        STATS[29] = DISF as u8;                 // o disfarce da túnica (1 intacto —
                                                // a fé tocada quebra para sempre)
        // ---- fase 5: a estante (janela aditiva [30..45], prd-extracao-saqueadores-vida.md) ----
        // [30..45]: o andar de origem de cada relíquia da sacola (16 slots;
        // 0 = vazio) — cada tipo de moeda tem contador próprio no HUD (por
        // tema de origem) e a estante absorve por origem
        let mut k = 30;
        for o in BAG_O { STATS[k] = o; k += 1; }
        // ---- fase 6: o exame (janela aditiva [46..47], prd-extracao-saqueadores-vida.md) ----
        // [46] id do texto sendo lido (0 = nenhum) · [47] página (0-based):
        // o JS usa o id para o CÓDICE (localStorage) e o par para telemetria
        STATS[46] = if EXAM_ON { EXAM_ID } else { 0 };
        STATS[47] = if EXAM_ON { EXAM_PG } else { 0 };
        DUMMY_DBG[0] = DUMMY_ON as usize;
        DUMMY_DBG[1] = DUMMY_X;
        DUMMY_DBG[2] = DUMMY_Y;
        DUMMY_DBG[3] = DUMMY_HP.max(0) as usize;
        AI_DBG[0] = ROOMT;
        AI_DBG[1] = RTX;
        AI_DBG[2] = RTY;
        AI_DBG[3] = BST as usize;
        AI_DBG[4] = PLOITER.max(0) as usize;
        AI_DBG[5] = LOITER.max(0) as usize;
        AI_DBG[6] = RH.max(0) as usize;
        AI_DBG[7] = EAR_CD.max(0) as usize;
        AI_DBG[8] = CORR as usize; // esconderijo de corredor (0 fora · 1 sem testemunha · 2 entrada vista)
        AI_DBG[9] = HB as usize;   // fase 4: o dono da caça (0 ladrão · 1 saqueador)
        AI_DBG[10] = HI;           // o NPC caçado
        AI_DBG[11] = NH_T.max(0) as usize; // o prazo restante da caça de NPC
        AI_DBG[12] = PING_L.max(0) as usize; // fase 7: o frescor do ping (0 = expirado)
        AI_DBG[13] = PING_T.max(0) as usize; // ticks até o próximo ping
        AI_DBG[14] = LX;           // a posição que ela recebeu (a prova do tile certo)
        AI_DBG[15] = LY;
    }
}
