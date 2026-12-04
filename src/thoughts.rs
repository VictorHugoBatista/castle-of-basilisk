//! A VOZ DO PERSONAGEM: a ÚNICA voz da barra de UI. Não existem mais dicas
//! fixas — o susto, a fuga, o esconderijo e o chão de escombro também são
//! pensamentos. Todo o texto mora AQUI (alterar é editar as tabelas e
//! recompilar — `./build.sh`); a mecânica (rotação, susto, volta) também,
//! para que o único motivo de abrir este arquivo seja a voz em si.

use crate::*;

// ================= as tabelas (o que ele pensa) =================

// Regras de texto: ASCII maiúsculo, sem acento, SEM glifo de interface
// (o '<' é a voz do jogo com o jogador, não da cabeça dele), e LEGÍVEL:
// frases curtas (a faixa de uso é ~40 chars — não rola em letreiro com
// nenhuma largura de placa) e completas o bastante para se ler em 2 s.
// O teto de compile-time é 54 (o write_ui_center centraliza em W0=56;
// acima de 54 o centro nasce torto, acima de 56 o put_ui corta).

// A faixa de voz segue o fear_level: [0] lúcido (0..30) · [1] invasão
// (30..75) · [2] delírio (75..100). A sanidade não muda o ASSUNTO — muda
// a voz: quem fala, e em que temperatura.

// CASTELO (andar 1): o frio
const CASTELO: [&[&str]; 3] = [
    &[
        "O FRIO DAQUI NAO E DE INVERNO",
        "QUEM CONSTRUIU ISSO NAO DORMIA AQUI",
    ],
    &[
        "EU SOU O QUE HA DE MAIS QUENTE AQUI",
        "O AR GUARDA O QUE FOI DITO NELE",
    ],
    &["EU DEI MINHA CASA AO FRIO. ELE FICOU"],
];

// CALABOUCOS (andares 2-3): o fedor
const CALABOUCOS: [&[&str]; 3] = [
    &["O CHEIRO TEM DONO. NAO ACHEI O CORPO"],
    &[
        "JA NAO SEI SE O CHEIRO E DE MIM",
        "O ESTOMAGO APRENDE. O CHEIRO TEM GOSTO",
    ],
    &["O LUGAR FALA. DIZ O QUE ELE FEZ AQUI"],
];

// CANAIS (andares 4-5): o limo e a água
const CANAIS: [&[&str]; 3] = [
    &[
        "A AGUA NAO SABE PRA ONDE IR. TAMBEM",
        "O LIMO LEMBRA MEUS PASSOS MELHOR QUE EU",
    ],
    &["A AGUA TREME ANTES DO MEU PASSO"],
    &[
        "O REFLEXO VAI A FRENTE. EU O SIGO",
        "NAO OLHE A AGUA. ELA OLHOU PRIMEIRO",
    ],
];

// LAR DA CRIATURA (andares 6-8, Bocarra): o chão de corpos. Também fala
// quando o pé pisa num tile do acervo em qualquer lugar (T_SKULL/T_CORPSE)
const LAR: [&[&str]; 3] = [
    &["CADA UM ENTROU TAO SEGURO QUANTO EU"],
    &["JA PIISO SEM PEDIR DESCULPA"],
    &["GUARDEM O MEU LUGAR. EU VOLTO. EU VOLTO"],
];

// o susto: ela na vista (e ela não caçando — caçando, a voz é do pool de
// caça). CAUDA fala de sombra que passou; CABEÇA fala do olho. A cabeça
// fala mais alto: susto dos dois juntos é susto da cabeça
const SUSTO_C: [&[&str]; 3] = [
    &["A CAUDA TEM CHEIRO DE MIM. SEM SOM"],
    &["ELA ESTAVA AQUI ANTES DE EU CHEGAR"],
    &["ELA E EM TODO LUGAR QUE NAO OLHO"],
];
const SUSTO_H: [&[&str]; 3] = [
    &["ELA OLHOU MEU RASTRO. NAO MEU ROSTO"],
    &["OS OLHOS DELA PRENDEM. NAO OLHAR"],
    &["JA PASSEI POR ESSES OLHOS. EM SONO"],
];

// ELA CAÇA: substitui o antigo alerta "ELA TE VIU. CORRA..." — a mesma
// informação (não olhe, quebre a vista) na voz dele. No JS este pool ganha
// a cor de alerta (A_ALERT): o pensamento pisca vermelho porque ELE entrou
// em pânico, não porque a placa gritou
const CACA: [&[&str]; 3] = [
    &["ELA ESTA NO MEU RASTRO. NAO OLHAR. ANDAR"],
    &["NAO OLHE. NAO PARE. QUEBRE O OLHO DELA"],
    &["CORRER. SO CORRER. NAO OLHAR DE NOVO"],
];

// ELA OUVIU ALGO: substitui o antigo "ELA OUVIU ALGO. IMOBILIZA-SE..." —
// o conselho de ficar imóvel agora é ele falando consigo
const INVEST: [&[&str]; 3] = [
    &["ELA OUVIU ALGO. FICAR PARADO"],
    &["NAO RESPIRAR. ELA PROCURA"],
    &["ESTATUA. SO ESTATUA. ELA VAI PASSAR"],
];

// ESCOMBRO sob os pés: substitui o antigo "ESCOMBROS. ELA NAO PATRULHA
// AQUI..." — o esconderijo pensado, não anunciado
const ESCOM: [&[&str]; 3] = [
    &["ESCOMBRO. ELA NAO PATRULHA AQUI"],
    &["A PEDRA ENGOLE O SOM. FICAR NA PEDRA"],
    &["PEDRA. PEDRA. FICAR NA PEDRA"],
];

// o fio das beiras: a superfície, os povos, o futuro deles — o que sustenta
// a descida toda. Um pensamento em ~6 é daqui
const BEIRAS: [&[&str]; 3] = [
    &["AS BEIRAS DORMEM SEM SABER DISSO"],
    &["PROMETI VOLTAR COM A VERDADE"],
    &[
        "O VENTO NAO GUARDA O MEU NOME",
        "ELAS PRECISAM DE MIM VIVO",
    ],
];

// migalhas de lore: raras, só de cabeça sã (lore é o que ele lembra quando
// está bem), nunca duas seguidas, nunca explicadas em lugar nenhum do jogo
const MIGALHAS: &[&str] = &[
    "A COROA COMEU UMA ERA. TEM DENTE AINDA",
    "DESCI POR UM NOME. NAO O DIREI A NINGUEM",
    "HA UMA RODA PARADA NO FUNDO. POR QUE",
    "AS BEIRAS ME MANDARAM. A MIM",
];

// a VOLTA: visão de túnel — carregando a matéria, NENHUM outro pool de
// contexto existe (a caça e a investigação ainda falam: são fugir e ficar
// imóvel, que É o túnel). O contexto físico continua ali e ele parou de
// perceber: é isso que a ausência de pensamento de contexto comunica.
// [0] fragmento, [1] coroa; o medo só escolhe a intensidade (VOLTA/PANICO)
const VOLTA: [&[&str]; 2] = [
    &["SO A ESCADA EXISTE. O RESTO NAO SOU EU"],
    &["NAO OLHE. NAO PARE. DESCER ATE O TERREO"],
];
const PANICO: [&[&str]; 2] = [
    &["FUJA. NAO OLHE. ELE QUER FICAR. FUJA"],
    &["BAIXO BAIXO BAIXO BAIXO"],
];

// o ar do andar, por índice de tema (TH_CASTLE..TH_CAVE → 0..3): o que ele
// pensa no chão limpo. O T_WATER/T_SKULL/T_CORPSE sob os pés desviam o
// pensamento para CANAIS/LAR (ctx_pool)
pub(crate) const POOLS: [[&[&str]; 3]; 4] = [CASTELO, CALABOUCOS, CANAIS, LAR];

// a chegada dos grupos (SAQUEADORES.md §4): glifo + som próprio e a
// observação na voz da cabeça — UMA vez por grupo na run, nunca o nome de
// grupo (o nome vive no códice, fase 6; o ofício fala). Nada de exposição:
// frases curtas de quem vê gente onde não devia ter
const PRIMEIRA: [&str; 4] = [
    "COVEIROS. COM PAS.",
    "PATRULHA EM DUPLA. COURACA E SABRE.",
    "PROCISSAO. SINOS E OFERENDA.",
    "GENTE DA BEIRA. OLHAM O QUE VOCE CARREGA.",
];

// ---- build quebra se qualquer linha nascer torta ou vazia ----
const MAX_C: usize = 54;
const fn cabe(rows: &[&str]) -> bool {
    let mut ok = rows.len() > 0;
    let mut k = 0;
    while k < rows.len() {
        if rows[k].len() > MAX_C { ok = false; }
        k += 1;
    }
    ok
}
const fn cabe3(t: [&[&str]; 3]) -> bool { cabe(t[0]) && cabe(t[1]) && cabe(t[2]) }
const fn cabe2(t: [&[&str]; 2]) -> bool { cabe(t[0]) && cabe(t[1]) }
const _: () = assert!(
    cabe3(CASTELO) && cabe3(CALABOUCOS) && cabe3(CANAIS) && cabe3(LAR)
        && cabe3(SUSTO_C) && cabe3(SUSTO_H) && cabe3(CACA) && cabe3(INVEST)
        && cabe3(ESCOM) && cabe3(BEIRAS)
        && cabe2(VOLTA) && cabe2(PANICO) && cabe(MIGALHAS)
        && cabe(&PRIMEIRA)
);

// ================= a mecânica (quando ele pensa o quê) =================

// canais de pensamento (TH_KIND em state.rs)
const K_NONE: u8 = 0;     // nada na cabeça (nunca devolve texto)
const K_SCARE: u8 = 1;    // susto (TH_P: 0 cauda, 1 cabeça)
const K_VOLTA: u8 = 2;    // fuga (TH_P: 0 shard calmo · 1 shard pânico · 2 coroa calma · 3 coroa pânico)
const K_POOL: u8 = 3;     // ar do andar / chão sob os pés (TH_P: 0..3 = POOLS)
const K_BEIRAS: u8 = 4;   // o fio da superfície
const K_MIGALHA: u8 = 5;  // migalha de lore
const K_CACA: u8 = 6;     // ela caça (o pânico dele — cor de alerta no JS)
const K_INVEST: u8 = 7;   // ela investiga um ruído (ficar imóvel)
const K_ESCOM: u8 = 8;    // escombro sob os pés (o esconderijo)
pub(crate) const K_PRIMEIRA: u8 = 9; // a chegada de um grupo (TH_P = o grupo)

// cadência (ticks de JOGO, 140 ms): um pensamento segura ~21 s — mais que o
// necessário para ler 3 vezes; trocar toda hora vira letreiro sem assento.
// O susto e a caça seguem mais curtos (~7 s): são vozes de urgência
const TH_HOLD_T: i32 = 150;
const TH_HOLD_S: i32 = 48;
const TH_BEIR_EVERY: u8 = 6; // 1 pensamento em ~6 é das beiras

// faixa de voz: fear_level (0..4) → índice das tabelas (0..2)
#[inline]
fn faixa(lvl: u8) -> usize {
    if lvl >= 3 { 2 } else if lvl == 2 { 1 } else { 0 }
}

// o chão fala: água sob os pés pensa como os canais (a poça rasa da masmorra
// funda usa o MESMO byte '=' — e molha igual); osso/corpo sob os pés pensa
// como o lar dela; o resto, o ar do andar
#[inline]
fn ctx_pool() -> usize {
    unsafe {
        let t = tile_at(PX, PY);
        if t == T_WATER { return 2; }                  // CANAIS
        if t == T_SKULL || t == T_CORPSE { return 3; } // LAR
        theme(DEPTH) as usize - 1                      // TH_CASTLE..TH_CAVE → 0..3
    }
}

// próximo índice no pool: nunca igual ao que já está na barra (o eco todo
// pensamento é delírio; no lúcido é preguiça). Stream própria: rthink.
// (não é o repick() de rng.rs — este é do sorteio de pensamento)
fn proximo(n: usize) -> usize {
    unsafe {
        if n <= 1 { return 0; }
        let i = rthinkn(n);
        if i == TH_I { (i + 1) % n } else { i }
    }
}

// o pensamento corrente, para o slot da barra. A rotação é ESTADO, não
// sorteio por frame: o pensamento que começou no chão limpo termina mesmo
// que os pés já estejam na água (a voz demora a acompanhá-lo — é realista,
// e evita letreiro de troca a cada passo)
pub(crate) fn ui_thought(scare_head: bool, scare_tail: bool) -> &'static str {
    unsafe {
        let fx = faixa(fear_level());

        // o mundo mudou por baixo do pensamento (o susto acabou, o achado
        // saiu da mão, ela achou outra coisa): pensa de novo já, sem esperar
        // o hold vencido
        if TH_KIND == K_SCARE && !(scare_head || scare_tail) {
            TH_KIND = K_NONE;
            TH_CHG = TICK;
        }
        if TH_KIND == K_VOLTA && !(SHARD || CROWN) {
            TH_KIND = K_NONE;
            TH_CHG = TICK;
        }
        if TH_KIND == K_CACA && BST != B_HUNT {
            TH_KIND = K_NONE;
            TH_CHG = TICK;
        }
        if TH_KIND == K_INVEST && BST != B_INVEST {
            TH_KIND = K_NONE;
            TH_CHG = TICK;
        }
        if TH_KIND == K_ESCOM && tile_at(PX, PY) != T_RUBBLE {
            TH_KIND = K_NONE;
            TH_CHG = TICK;
        }
        // a observação da chegada venceu o hold: volta o ar do andar
        if TH_KIND == K_PRIMEIRA && TICK - TH_CHG >= TH_HOLD_T {
            TH_KIND = K_NONE;
            TH_CHG = TICK;
        }

        // ---- susto: ela na vista e ela não caçando. A voz quebra NA HORA
        // (não espera hold): ver a cauda apaga o pensamento anterior
        if (scare_head || scare_tail) && BST != B_HUNT {
            // a cabeça fala mais alto que a cauda: susto dos dois é da cabeça
            let head = scare_head && !scare_tail;
            let pool = if head { SUSTO_H[fx] } else { SUSTO_C[fx] };
            if TH_KIND != K_SCARE || TH_P != head as usize || TICK - TH_CHG >= TH_HOLD_S {
                TH_KIND = K_SCARE;
                TH_P = head as usize;
                TH_I = proximo(pool.len());
                TH_CHG = TICK;
            }
            return pool[TH_I.min(pool.len() - 1)];
        }

        // ---- ela caça: o pânico dele (a informação do antigo alerta na
        // voz dele; o JS veste com a cor de alerta)
        if BST == B_HUNT {
            if TH_KIND != K_CACA || TICK - TH_CHG >= TH_HOLD_S {
                TH_KIND = K_CACA;
                TH_I = proximo(CACA[fx].len());
                TH_CHG = TICK;
            }
            return CACA[fx][TH_I.min(CACA[fx].len() - 1)];
        }

        // ---- ela investiga um ruído: a voz de ficar imóvel
        if BST == B_INVEST {
            if TH_KIND != K_INVEST || TICK - TH_CHG >= TH_HOLD_S {
                TH_KIND = K_INVEST;
                TH_I = proximo(INVEST[fx].len());
                TH_CHG = TICK;
            }
            return INVEST[fx][TH_I.min(INVEST[fx].len() - 1)];
        }

        // ---- a chegada de um grupo: a observação da primeira vista (uma
        // vez por grupo na run; vozes de urgência — susto/caça/invest —
        // falam ANTES e podem roubar o momento: quem corre pela vida não
        // para para observar)
        if TH_KIND == K_PRIMEIRA {
            return PRIMEIRA[TH_P.min(PRIMEIRA.len() - 1)];
        }

        // ---- volta: visão de túnel. Ver a cauda NÃO interrompe (o susto
        // está no corpo — medo —, não na voz); e a caça/investigação falam
        // ANTES, porque fugir e ficar imóvel É o túnel
        if SHARD || CROWN {
            let k = if CROWN { 1 } else { 0 };
            let hi = faixa(fear_level()) == 2; // 75+: o pânico fala
            let pool = if hi { PANICO[k] } else { VOLTA[k] };
            let p = k * 2 + hi as usize;
            if TH_KIND != K_VOLTA || TH_P != p || TICK - TH_CHG >= TH_HOLD_T {
                TH_KIND = K_VOLTA;
                TH_P = p;
                TH_I = proximo(pool.len());
                TH_CHG = TICK;
            }
            return pool[TH_I.min(pool.len() - 1)];
        }

        // ---- escombro sob os pés: o esconderijo pensado
        if tile_at(PX, PY) == T_RUBBLE {
            if TH_KIND != K_ESCOM || TICK - TH_CHG >= TH_HOLD_T {
                TH_KIND = K_ESCOM;
                TH_I = proximo(ESCOM[fx].len());
                TH_CHG = TICK;
            }
            return ESCOM[fx][TH_I.min(ESCOM[fx].len() - 1)];
        }

        // ---- rotação comum (só chega aqui calmo, sem carga e sem chão que
        // fale mais alto)
        let pool_i = ctx_pool();
        let hold = if TH_KIND == K_SCARE { TH_HOLD_S } else { TH_HOLD_T };
        if TH_KIND == K_NONE || TICK - TH_CHG >= hold {
            TH_CHG = TICK;
            // migalha: 1 em 10 pensamentos, só de cabeça sã, nunca duas
            // seguidas — o rodízio (TH_MI) garante que todas aparecem
            if fx == 0 && TH_KIND != K_MIGALHA && (rthink() % 10) == 0 {
                TH_KIND = K_MIGALHA;
                TH_I = TH_MI;
                TH_MI = (TH_MI + 1) % MIGALHAS.len();
            } else {
                TH_BEIR = (TH_BEIR + 1) % TH_BEIR_EVERY;
                if TH_BEIR == 0 {
                    // o fio das beiras: uma vez a cada ~6 pensamentos
                    TH_KIND = K_BEIRAS;
                    TH_I = proximo(BEIRAS[fx].len());
                } else {
                    TH_KIND = K_POOL;
                    TH_P = pool_i;
                    TH_I = proximo(POOLS[pool_i][fx].len());
                }
            }
        }

        // devolve o que ele pensa AGORA (novo, ou em hold: persiste)
        match TH_KIND {
            K_SCARE => {
                let pool = if TH_P == 1 { SUSTO_H[fx] } else { SUSTO_C[fx] };
                pool[TH_I.min(pool.len() - 1)]
            }
            K_BEIRAS => BEIRAS[fx][TH_I.min(BEIRAS[fx].len() - 1)],
            K_MIGALHA => MIGALHAS[TH_I.min(MIGALHAS.len() - 1)],
            _ => {
                let pool = POOLS[TH_P.min(3)][fx];
                pool[TH_I.min(pool.len() - 1)]
            }
        }
    }
}
