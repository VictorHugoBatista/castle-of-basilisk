//! A VOZ DO PERSONAGEM: os pensamentos que tomam o slot da barra de UI
//! quando nada no castelo precisa falar mais alto. Todo o texto mora AQUI
//! (alterar é editar as tabelas e recompilar — `./build.sh`); a mecânica
//! (rotação, susto, volta) também, para que o único motivo de abrir este
//! arquivo seja a voz em si.

use crate::*;

// ================= as tabelas (o que ele pensa) =================

// Regras de texto: ASCII maiúsculo, sem acento, SEM glifo de interface
// (o '<' é a voz do jogo com o jogador, não da cabeça dele). Cada linha
// é verificada em compile-time: acima de 54 chars o build quebra (o
// write_ui_center centraliza em W0=56; acima de 54 o centro nasce torto
// e acima de 56 o put_ui corta em silêncio).

// A faixa de voz segue o fear_level: [0] lúcido (0..30) · [1] invasão
// (30..75) · [2] delírio (75..100). A sanidade não muda o ASSUNTO — muda
// a voz: quem fala, e em que temperatura.

// CASTELO (andar 1): o frio
const CASTELO: [&[&str]; 3] = [
    &[
        "O FRIO MORA SOZINHO NESSAS SALAS HA MAIS TEMPO QUE EU",
        "QUEM CONSTRUIU ISSO TUDO NAO PENSOU EM DORMIR AQUI",
    ],
    &[
        "EU SOU A COISA MAIS QUENTE NESTE ANDAR. E ELA SABE",
        "O AR GUARDA O QUE FOI DITO AQUI. ALGUEM CHOROU NELE",
    ],
    &["EU DEI A MINHA CASA AO FRIO. ELE NAO ME DEVOLVEU"],
];

// CALABOUCOS (andares 2-3): o fedor
const CALABOUCOS: [&[&str]; 3] = [
    &["O CHEIRO TEM DONO. ATE HOJE NAO ACHEI O CORPO"],
    &[
        "JA NAO SEI SE O CHEIRO E DAS COISAS OU DE MIM",
        "O ESTOMAGO APRENDE. O CHEIRO JA TEM GOSTO",
    ],
    &["NAO E FEDOR. E O LUGAR DIZENDO O QUE ELE FEZ"],
];

// CANAIS (andares 4-5): o limo e a água
const CANAIS: [&[&str]; 3] = [
    &[
        "A AGUA NAO CORRE PRA NENHUM LUGAR. MAS CORRE",
        "O LIMO LEMBRA CADA PASSO MELHOR DO QUE EU LEMBRO",
    ],
    &["A AGUA TREME ANTES DE EU ANDAR. ELA ESTUDA O MEU PESO"],
    &[
        "O REFLEXO ANDA ADIANTADO. EU SO O ECO DELE",
        "NAO OLHE A AGUA. ELA OLHOU PRIMEIRO. ELA SEMPRE OLHOU",
    ],
];

// LAR DA CRIATURA (andares 6-8, Bocarra): o chão de corpos. Também fala
// quando o pé pisa num tile do acervo em qualquer lugar (T_SKULL/T_CORPSE)
const LAR: [&[&str]; 3] = [
    &["CADA UM DELES CHEGOU TAO SEGURO QUANTO EU CHEGUEI"],
    &["JA PIISO SEM PEDIR DESCULPA. FOI O DIA QUE PIOROU"],
    &["DEIXEM O MEU LUGAR GUARDADO. EU VOLTO. EU VOLTO"],
];

// o susto: ela na vista (e ela não caçando — caçando, a barra é do alerta).
// CAUDA fala de sombra que passou; CABEÇA fala do olho. A cabeça fala mais
// alto: susto dos dois juntos é susto da cabeça
const SUSTO_C: [&[&str]; 3] = [
    &["A CAUDA TEM CHEIRO DE MIM. SEGUIR CONTRA ELA. SEM SOM"],
    &["ELA ESTAVA AQUI HA TEMPO. EU QUE CHEGUEI TARDE"],
    &["ELA E EM TODO LUGAR QUE EU NAO ESTOU OLHANDO"],
];
const SUSTO_H: [&[&str]; 3] = [
    &["ELA OLHOU O MEU RASTRO. NAO A MINHA FACE. AINDA"],
    &["OS OLHOS DELA PRENDEM O QUE OLHAM. NAO OLHAR"],
    &["EU JA PASSEI POR ESSES OLHOS. NUM SONO. SEM ACORDAR"],
];

// o fio das beiras: a superfície, os povos, o futuro deles — o que sustenta
// a descida toda. Um pensamento em ~6 é daqui
const BEIRAS: [&[&str]; 3] = [
    &["AS BEIRAS DORMEM SEM SABER O QUE SEGURA O SONO DELAS"],
    &["PROMETI VOLTAR COM A VERDADE. ELA MORA LA EMBAIXO"],
    &[
        "ELAS VAO CHAMAR O MEU NOME. O VENTO NAO GUARDA NOME",
        "ELAS NAO PRECISAM DE VERDADE. PRECISAM DE MIM VIVO",
    ],
];

// migalhas de lore: raras, só de cabeça sã (lore é o que ele lembra quando
// está bem), nunca duas seguidas, nunca explicadas em lugar nenhum do jogo
const MIGALHAS: &[&str] = &[
    "A COROA COMEU UMA ERA. ELA AINDA TEM DENTE",
    "EU DESCII POR UM NOME QUE NAO DIREI A NINGUEM",
    "HA UMA RODA PARADA NO FUNDO. ALGUEM A DEIXOU PARAR",
    "AS BEIRAS MANDARAM A MIM. NAO O QUE EU TRAGA. A MIM",
];

// a VOLTA: visão de túnel — carregando a matéria, NENHUM outro pool existe.
// O contexto físico continua ali e ele parou de perceber: é isso que a
// ausência de pensamento de contexto comunica. [0] fragmento, [1] coroa;
// o medo só escolhe a intensidade (VOLTA calma / PANICO)
const VOLTA: [&[&str]; 2] = [
    &["SO A ESCADA EXISTE. O RESTO E VOZ QUE NAO E MINHA"],
    &["NAO OLHE. NAO PARE. ELA NAO DORME. DESCER ATE O TERREO"],
];
const PANICO: [&[&str]; 2] = [
    &["FUJA. NAO OLHE. ELE CHIA. ELE QUER FICAR. FUJA"],
    &["BAIXO BAIXO BAIXO BAIXO BAIXO"],
];

// o ar do andar, por índice de tema (TH_CASTLE..TH_CAVE → 0..3): o que ele
// pensa no chão limpo. O T_WATER/T_SKULL/T_CORPSE sob os pés desviam o
// pensamento para CANAIS/LAR (ctx_pool)
pub(crate) const POOLS: [[&[&str]; 3]; 4] = [CASTELO, CALABOUCOS, CANAIS, LAR];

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
        && cabe3(SUSTO_C) && cabe3(SUSTO_H) && cabe3(BEIRAS)
        && cabe2(VOLTA) && cabe2(PANICO) && cabe(MIGALHAS)
);

// ================= a mecânica (quando ele pensa o quê) =================

// canais de pensamento (TH_KIND em state.rs)
const K_NONE: u8 = 0;     // nada na cabeça (nunca devolve texto)
const K_SCARE: u8 = 1;    // susto (TH_P: 0 cauda, 1 cabeça)
const K_VOLTA: u8 = 2;    // fuga (TH_P: 0 shard calmo · 1 shard pânico · 2 coroa calma · 3 coroa pânico)
const K_POOL: u8 = 3;     // ar do andar / chão sob os pés (TH_P: 0..3 = POOLS)
const K_BEIRAS: u8 = 4;   // o fio da superfície
const K_MIGALHA: u8 = 5;  // migalha de lore

// cadência (ticks de JOGO, 140 ms): um pensamento segura ~13 s — trocar toda
// hora vira marquee sem assento. O susto segura menos: a cauda sai da vista
// e a voz volta logo ao que dizia
const TH_HOLD_T: i32 = 96;
const TH_HOLD_S: i32 = 30;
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
        // saiu da mão): pensa de novo já, sem esperar o hold vencido
        if TH_KIND == K_SCARE && !(scare_head || scare_tail) {
            TH_KIND = K_NONE;
            TH_CHG = TICK;
        }
        if TH_KIND == K_VOLTA && !(SHARD || CROWN) {
            TH_KIND = K_NONE;
            TH_CHG = TICK;
        }

        // ---- susto: ela na vista e ela não caçando. A voz quebra NA HORA
        // (não espera hold): ver a cauda apaga o pensamento anterior
        if scare_head || scare_tail {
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

        // ---- volta: visão de túnel. Ver a cauda NÃO interrompe: na fuga
        // só existe o pool de fuga — o susto está no corpo (medo), não na voz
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

        // ---- rotação comum (só chega aqui fora de alerta e sem carga: o
        // render não chama em slot de alerta)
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
