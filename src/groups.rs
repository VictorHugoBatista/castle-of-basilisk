//! Os saqueadores (prd-extracao-saqueadores-vida.md fase 3; canon SAQUEADORES.md §2): a casa
//! habitada. Quatro grupos em array fixo de bytes (NPCS, stride NP_STRIDE),
//! a IA com os MESMOS 3 estados dela (patrulha/invest/caça + a fuga do
//! beira-rio), hostilidade por grupo (e a dinâmica da sacola do beira-rio),
//! Drops '!'/'']' com identidade no registro DROPS, corpos '¶' saqueáveis
//! UMA vez (CORPSES) e a fé dos Devotos que responde como corpo. FASE 4: a
//! casa entra no ecossistema DELE — as reações à chegada dela (Cova esconde,
//! Guarda forma, Beira-rio foge gritando, Devoto ajoelha) e o assentamento
//! (o toque dela num devoto é silêncio, evento 31).

use crate::*;

// ================= acesso byte =================

#[inline]
pub(crate) fn np(i: usize) -> usize { i * NP_STRIDE }

#[inline]
fn dr(i: usize) -> usize { i * DR_STRIDE }

#[inline]
fn nc(i: usize) -> usize { i * NC_STRIDE }

pub(crate) fn npc_on(i: usize) -> bool { unsafe { NPCS[np(i)] == 1 } }
pub(crate) fn npc_g(i: usize) -> u8 { unsafe { NPCS[np(i) + 1] } }
pub(crate) fn npc_x(i: usize) -> usize { unsafe { NPCS[np(i) + 2] as usize } }
pub(crate) fn npc_y(i: usize) -> usize { unsafe { NPCS[np(i) + 3] as usize } }
pub(crate) fn npc_hp(i: usize) -> i32 { unsafe { NPCS[np(i) + 4] as i32 } }
#[allow(dead_code)] // a inspeção do smoke vai por bytes; a leitura direta fica de pé para o JS
pub(crate) fn npc_st(i: usize) -> u8 { unsafe { NPCS[np(i) + 5] } }
pub(crate) fn npc_dir(i: usize) -> u8 { unsafe { NPCS[np(i) + 6] } }
pub(crate) fn npc_wpn(i: usize) -> u8 { unsafe { NPCS[np(i) + 12] } }
pub(crate) fn npc_arm(i: usize) -> u8 { unsafe { NPCS[np(i) + 13] } }

pub(crate) fn npc_count() -> usize {
    unsafe { (0..NPC_MAX).filter(|i| NPCS[np(*i)] == 1).count() }
}

// o tile tem CORPO em pé? (NPC, boneco dev tool ou o próprio ladrão)
pub(crate) fn npc_at(x: usize, y: usize) -> bool {
    unsafe {
        for i in 0..NPC_MAX {
            if NPCS[np(i)] == 1 && NPCS[np(i) + 2] == x as u8 && NPCS[np(i) + 3] == y as u8 {
                return true;
            }
        }
        DUMMY_ON && DUMMY_X == x && DUMMY_Y == y
    }
}

pub(crate) fn player_at(x: usize, y: usize) -> bool { unsafe { PX == x && PY == y } }

// o terreno do PASSO de NPC: tudo que é andável menos os tiles que ninguém
// acampa — portais (descer por passada de NPC era teleporte fantasma) e a
// coroa/fragmento (o saque do ladrão). O '¢' e a oferenda 'ª' ATRAVESSAM:
// um corredor de um tile selado por item era procissão presa para sempre
// (a oferenda é a carga da própria procissão; o cova que QUER o saque tem
// lógica própria — npc_pick_drop — e chega nele por pisar)
fn walkable_npc(x: i32, y: i32) -> bool {
    if !walkable(x, y) { return false; }
    let t = tile_at(x as usize, y as usize);
    t != T_UP && t != T_DOWN && t != T_CROWN && t != T_SHARD
}

// ================= rng própria dos grupos =================

#[inline]
pub(crate) fn npc_roll(state: &mut u32) -> u32 {
    *state ^= *state << 13;
    *state ^= *state >> 17;
    *state ^= *state << 5;
    *state
}

// ================= spawn =================

pub(crate) fn npc_clear() {
    unsafe {
        NPCS = [0; NPC_MAX * NP_STRIDE];
        DROPS = [0; D_MAX * DR_STRIDE];
        CORPSES = [0; NC_MAX * NC_STRIDE];
        ALARM = [0; 4];
    }
}

// slot livre; None = tabela cheia (não deve ocorrer: até 5 por andar em 16)
fn npc_free() -> Option<usize> {
    unsafe { (0..NPC_MAX).find(|i| NPCS[np(*i)] == 0) }
}

// escreve um NPC novo com o loadout do grupo; devolve o índice
pub(crate) fn npc_spawn(g: u8, x: usize, y: usize) -> Option<usize> {
    unsafe {
        let i = npc_free()?;
        let base = np(i);
        NPCS[base] = 1;
        NPCS[base + 1] = g;
        NPCS[base + 2] = x as u8;
        NPCS[base + 3] = y as u8;
        NPCS[base + 4] = NPC_HP[g as usize] as u8; // a vida do grupo (consts.rs)
        NPCS[base + 5] = N_PATROL;
        NPCS[base + 6] = npc_roll(&mut R_NPC) as u8 & 3; // direção olhada: a costas nasce
        NPCS[base + 7] = 0;                              // cooldown do golpe
        NPCS[base + 8] = NT_NONE;
        NPCS[base + 9] = 0;
        // o loadout de NASCIMENTO segue o canon (fase 8): a Guarda nasce de
        // sabre (alcance 2) e o Devoto de foice (cooldown 1) — o DROP já era
        // esta tabela (drop_wpn/drop_arm, ITENS §2/§3). O g+2 antigo dava a
        // arma trocada e a dívida foi paga com bench (ver prd-extracao-saqueadores-vida.md fase 8).
        NPCS[base + 12] = drop_wpn(g);
        NPCS[base + 13] = drop_arm(g); // a armadura também segue o canon
        NPCS[base + 15] = npc_roll(&mut R_NPC) as u8 & 1; // fase de cadência (duplas andam de prova)
        NPCS[base + 18] = x as u8; // de onde veio: o próprio tile de nascimento
        NPCS[base + 19] = y as u8; // (a fila da procissão lê ISTO no primeiro passo do líder)
        NPCS[base + 22] = x as u8; // o POSTO: a guarda é de plantão (a leva não
        NPCS[base + 23] = y as u8; // larga a ronda perseguindo ladrão pelo andar)
        Some(i)
    }
}

// tile de NASCIMENTO: andável, limpo (sem item/portal), sem corpo, longe
// da entrada do ladrão (rota >= NPC_SPAWN_MIN: o grupo não nasce na cara)
const NPC_SPAWN_MIN: i32 = 9;

fn spawn_tile_ok(x: i32, y: i32) -> bool {
    unsafe {
        if !walkable_npc(x, y) { return false; }
        let (x, y) = (x as usize, y as usize);
        if npc_at(x, y) || player_at(x, y) { return false; }
        // a rara nasce no mapa: ninguém NASCE em cima do exame (andar por
        // cima é livre — o tile é chão com um objeto)
        if MAP[idx(x, y)] == T_RARE || MAP[idx(x, y)] == T_PILL { return false; }
        let d = DMAP[idx(x, y)];
        d != 0xFFFF && (d as i32) >= NPC_SPAWN_MIN
    }
}

// sorteia um tile de sala: sala aleatória, tile aleatório dentro, com as
// travas de spawn_tile_ok. Devolve Some((x, y)) ou nada (andar impossível)
fn pick_spawn_tile() -> Option<(usize, usize)> {
    unsafe {
        if RN == 0 { return None; }
        for _ in 0..64 {
            let r = (npc_roll(&mut R_NPC) as usize) % RN;
            let (x0, y0, x1, y1) = (rget(r, 0), rget(r, 1), rget(r, 2), rget(r, 3));
            if x1 < x0 || y1 < y0 { continue; }
            let x = x0 + (npc_roll(&mut R_NPC) as i32) % (x1 - x0 + 1);
            let y = y0 + (npc_roll(&mut R_NPC) as i32) % (y1 - y0 + 1);
            if spawn_tile_ok(x, y) { return Some((x as usize, y as usize)); }
        }
        None
    }
}

// tile de sala LIVRE longe do LADRÃO (rota >= 6): o re-destino da cabeça da
// procissão não acampa na cara de quem atravessa. O campo é PRÓPRIO (BFS do
// ladrão AGORA) — o DMAP corrente é o do último som, de ninguém
fn pick_room_tile() -> Option<(usize, usize)> {
    unsafe {
        if RN == 0 { return None; }
        bfs(PX, PY);
        for _ in 0..64 {
            let r = (npc_roll(&mut R_NPC) as usize) % RN;
            let (x0, y0, x1, y1) = (rget(r, 0), rget(r, 1), rget(r, 2), rget(r, 3));
            if x1 < x0 || y1 < y0 { continue; }
            let x = x0 + (npc_roll(&mut R_NPC) as i32) % (x1 - x0 + 1);
            let y = y0 + (npc_roll(&mut R_NPC) as i32) % (y1 - y0 + 1);
            let (x, y) = (x as usize, y as usize);
            if !walkable_npc(x as i32, y as i32) || npc_at(x, y) || player_at(x, y) { continue; }
            let d = DMAP[idx(x, y)];
            if d != 0xFFFF && (d as i32) >= 6 { return Some((x, y)); }
        }
        None
    }
}

// tile vizinho LIVRE (para a oferenda nascer ao lado e os drops caírem ao
// lado): andável, sem corpo, sem item especial — Some((x, y)) ou nada
pub(crate) fn free_adjacent(x: usize, y: usize) -> Option<(usize, usize)> {
    for (dx, dy) in [(1i32, 0), (-1, 0), (0, 1), (0, -1)] {
        let nx = x as i32 + dx;
        let ny = y as i32 + dy;
        if nx < 0 || ny < 0 || nx >= W() as i32 || ny >= H() as i32 { continue; }
        let (nx, ny) = (nx as usize, ny as usize);
        let t = tile_at(nx, ny);
        if t != T_FLOOR && t != T_SHADOW { continue; }
        if npc_at(nx, ny) || player_at(nx, ny) { continue; }
        return Some((nx, ny));
    }
    None
}

// A PROCISSÃO devota: cabeça + fila (cada um mora no tile que o anterior
// acabou de deixar, no momento do spawn). Oferenda ao lado da cabeça.
fn spawn_devotos(x: usize, y: usize, n: usize) {
    let mut prev = npc_spawn(G_DEVOTO, x, y);
    let mut cx = x;
    let mut cy = y;
    if let Some((ox, oy)) = free_adjacent(x, y) {
        unsafe { MAP[idx(ox, oy)] = T_OFFER; } // a oferenda nasce com a procissão
        if let Some(p) = prev {
            let base = np(p);
            unsafe {
                NPCS[base + 20] = ox as u8;
                NPCS[base + 21] = oy as u8;
            }
        }
    }
    for _ in 1..n {
        if let Some((fx, fy)) = free_adjacent(cx, cy) {
            let f = npc_spawn(G_DEVOTO, fx, fy);
            if let (Some(p), Some(f)) = (prev, f) {
                unsafe { NPCS[np(f) + 14] = (p as u8) + 1; } // segue o anterior
                cx = fx;
                cy = fy;
                prev = Some(f);
            }
        } else { break; }
    }
}

// os GRUPOS POR ANDAR (canon SAQUEADORES §2 — 2 a 5 corpos por piso, e há
// piso SEM ninguém: o canon do lugar é o vazio):
//   1   · beira-rio 1 (7 em 10; às vezes ninguém)
//   2-3 · cova 4-5 (a fase do meio: com a sacola, os Cova caçam)
//   4-5 · guarda 2 no canal fundo (5) e 1 no primeiro (4) + beira-rio 1 em 3
//   6-8 · devotos 2-3 (a procissão, com a oferenda)
pub(crate) fn spawn_groups(depth: u8) {
    unsafe {
        npc_clear();
        // (o DISF NÃO se toca aqui: run-scoped — o quebra na fé tocada fica
        // quebrado nos andares seguintes; o reset dele é do reset_run_state,
        // o prologue comum do new_game direto e do loadout)
        P_STUN = 0;
        R_NPC = (SEEDS[depth.max(1) as usize - 1] ^ 0x4E4E4343) | 1;
        for _ in 0..3 { npc_roll(&mut R_NPC); } // warm-up: o 1º draw não casa com o seed
        bfs(PX, PY); // campo de rota desde a entrada: o grupo não nasce na cara
        // OS SAQUEADORES SÃO RAROS (o canon do lugar é o VAZIO: o terror
        // mora no silêncio, não na multidão — o templo do filme é vazio e
        // o encontro é UM, com dono). Cada grupo mora no seu andar; o
        // sorteio (o seed do andar) decide a presença — há piso sem ninguém
        match depth {
            1 => {
                // o beira-rio solitário — e às vezes NINGUÉM: as ruínas
                // limpas são o susto do começo
                if npc_roll(&mut R_NPC) % 10 < 7 { spawn_one(G_BEIRA); }
            }
            2..=3 => {
                // o ofício dos Cova: as covas deles, a maré alheia não mora
                // aqui. A ala de celas é a fase do MEIO: 4-5 por andar — o
                // 1-2 de antes era o trecho mais fácil para quem carrega sacola
                let n = 4 + (npc_roll(&mut R_NPC) as usize) % 2; // 4..5
                for _ in 0..n { spawn_one(G_COVA); }
            }
            4..=5 => {
                // o POSTO da guarda: a dupla no canal fundo; no primeiro a
                // guarda se divide (um guarda só). A maré de saqueadores
                // atravessa 1 em 3 — era a dupla + 1 em 2, a fase mais
                // dura da descida com a sacola cheia
                if depth >= 5 { spawn_guarda_pair(); } else { spawn_one(G_GUARDA); }
                if npc_roll(&mut R_NPC) % 3 == 0 { spawn_one(G_BEIRA); }
            }
            _ => {
                // a procissão: dois fiéis, às vezes três
                if let Some((x, y)) = pick_spawn_tile() {
                    let n = 2 + (npc_roll(&mut R_NPC) as usize) % 2; // 2..3
                    spawn_devotos(x, y, n);
                }
            }
        }
    }
}

fn spawn_one(g: u8) {
    if let Some((x, y)) = pick_spawn_tile() { npc_spawn(g, x, y); }
}

// a GUARDA PATRULHA EM DUPLA: nasce par (mesma sala, adjacentes quando dá)
fn spawn_guarda_pair() {
    unsafe {
        if let Some((x, y)) = pick_spawn_tile() {
            let a = npc_spawn(G_GUARDA, x, y);
            let b = match free_adjacent(x, y) { Some((bx, by)) => npc_spawn(G_GUARDA, bx, by), None => pick_spawn_tile().and_then(|(bx, by)| npc_spawn(G_GUARDA, bx, by)) };
            if let (Some(a), Some(b)) = (a, b) {
                NPCS[np(a) + 14] = (b as u8) + 1; // o par: 1 = índice+1
                NPCS[np(b) + 14] = (a as u8) + 1;
            }
        }
    }
}

// ================= hostilidade =================

// a guarda CAÇANDO perto demais: o beira-rio evita a guarda (canon §2)
fn guard_near(i: usize) -> Option<(usize, usize)> {
    unsafe {
        let (x, y) = (npc_x(i), npc_y(i));
        for j in 0..NPC_MAX {
            if NPCS[np(j)] != 1 || NPCS[np(j) + 1] != G_GUARDA { continue; }
            if NPCS[np(j) + 5] != N_HUNT { continue; }
            let (gx, gy) = (NPCS[np(j) + 2] as usize, NPCS[np(j) + 3] as usize);
            if cheb(x, y, gx, gy) <= 4 { return Some((gx, gy)); }
        }
        None
    }
}

// a regra por grupo, vivida: quem este NPC caça AGORA. Devolve o tipo de
// alvo (NT_*) ou NT_NONE. A vista é pré-requisito de tudo (com uma exceção:
// a fé dos Devotos já tocada — eles convergem de onde estiverem).
fn prey_of(i: usize) -> u8 {
    unsafe {
        let g = npc_g(i);
        let sees = npc_sees_player(i, g);
        match g {
            // COVA: de mãos vazias o ladrão é móvel; carregado é crime — e o
            // primeiro golpe da família define o resto (ALARM)
            G_COVA => {
                // o passo lento caça o carregado CHEGANDO PERTO (cova é
                // paciência: quem atravessa longe é ofício, não presa)
                if sees && cheb(npc_x(i), npc_y(i), PX, PY) <= 4 && (BAG > 0 || ALARM[G_COVA as usize] == 1) { NT_PLAYER } else { NT_NONE }
            }
            // GUARDA: todo forasteiro é ladrão — e ladrão é o que a guarda
            // PRENDE NO POSTO (a leva de plantão não larga a ronda: quem chega
            // perto é preso; quem atravessa longe é problema do ofício, não
            // da ronda). O golpe e o ruído forte chamam do mesmo jeito
            G_GUARDA => {
                if let Some(j) = sees_enemy_npc(i) { NPCS[np(i) + 8] = NT_NPC; NPCS[np(i) + 9] = j as u8; NT_NPC }
                else if sees && cheb(npc_x(i), npc_y(i), PX, PY) <= 3 { NT_PLAYER } else { NT_NONE }
            }
            // DEVOTO: a fé tocada responde como CORPO — a procissão inteira,
            // para sempre na run
            G_DEVOTO => {
                if ALARM[G_DEVOTO as usize] == 1 { NT_PLAYER } else { NT_NONE }
            }
            // BEIRA-RIO: 0 slots = colega de fortuna; 3+ = caçadores (o saque
            // que se vê é o crime que se cobre)
            _ => {
                // a maré cobra o crime de PERTO (caçador de 3+ slots que
                // atravessa longe é colega que viu demais)
                if sees && cheb(npc_x(i), npc_y(i), PX, PY) <= 4 && BAG >= 3 { NT_PLAYER } else { NT_NONE }
            }
        }
    }
}

// o NPC inimigo mais perto NA VISTA (para a guarda): cova e beira-rio são
// forasteiros; devotos e colegas de grupo, não
fn sees_enemy_npc(i: usize) -> Option<usize> {
    unsafe {
        let (x, y) = (npc_x(i), npc_y(i));
        let mut best: Option<(i32, usize)> = None;
        for j in 0..NPC_MAX {
            if j == i || NPCS[np(j)] != 1 { continue; }
            let gj = NPCS[np(j) + 1];
            if gj == G_DEVOTO || gj == npc_g(i) { continue; }
            let (jx, jy) = (NPCS[np(j) + 2] as usize, NPCS[np(j) + 3] as usize);
            let d = cheb(x, y, jx, jy);
            if d > NPC_SIGHT { continue; }
            if !los(x, y, jx, jy) { continue; }
            if best.map_or(true, |(bd, _)| d < bd) { best = Some((d, j)); }
        }
        best.map(|(_, j)| j)
    }
}

// a VISTA de humano: LOS + alcance (terra clara 6; sombra/escombro 3 —
// meio olho). O irmão de túnica (disfarce intacto) não existe para os
// Devotos: nem na cara deles
fn npc_sees_player(i: usize, g: u8) -> bool {
    unsafe {
        if g == G_DEVOTO && DISF { return false; }
        let (x, y) = (npc_x(i), npc_y(i));
        let d = cheb(x, y, PX, PY);
        let dark = tile_at(PX, PY) == T_SHADOW || tile_at(PX, PY) == T_RUBBLE;
        let sr = if dark { NPC_SIGHT_DARK } else { NPC_SIGHT };
        if d > sr { return false; }
        los(x, y, PX, PY)
    }
}

// ================= fé e família =================

// a FÉ TOCADA: golpe num devoto (npc_hurt) ou mão na oferenda (flow.rs).
// O disfarce da túnica quebra PARA SEMPRE na run e a procissão inteira
// responde como corpo
pub(crate) fn faith_touch() {
    unsafe {
        // o sino da FÉ: toca UMA vez, quando o disfarce quebra (mão na
        // oferenda ou golpe num devoto) — a procissão inteira responde.
        // Antes ele acompanhava o passo da cabeça (a cada 2 ticks) e virava
        // um sino contínuo no acervo; o som da caminhada saiu.
        if DISF { push_event(EV_BELL); }
        ALARM[G_DEVOTO as usize] = 1;
        DISF = false;
        for i in 0..NPC_MAX {
            if NPCS[np(i)] == 1 && NPCS[np(i) + 1] == G_DEVOTO {
                NPCS[np(i) + 5] = N_HUNT;
                NPCS[np(i) + 8] = NT_PLAYER;
                NPCS[np(i) + 16] = NPC_HUNT_T as u8;
            }
        }
    }
}

// o PRIMEIRO GOLPE na família dos cova: o ofício virou família e a família
// virou turno (canon §2)
pub(crate) fn cova_alarm() {
    unsafe { ALARM[G_COVA as usize] = 1; }
}

// ================= a casa reage (fase 4; canon SAQUEADORES §3) =================

// ELA na caça/farejada a BAS_REACT_R do corpo e o grupo reage. A reação toma
// o tick do NPC (o caller faz `continue`) e o estado fica até ela ir embora.
// O preço de cada uma:
//   os Cova escondem — sombra, imóveis, espera de geração;
//   a Guarda forma — para, encara, sabre alto: o golpe fútil é o som da
//     própria morte (morrem num toque cada, como morre todo mundo);
//   os Beira-rio correm e gritam — r15 de pânico, a fuga os condena;
//   os Devotos ajoelham — o sino cala, a cabeça baixa, esperam o toque.
fn npc_react(i: usize, g: u8, base: usize) {
    unsafe {
        let (x, y) = (npc_x(i) as i32, npc_y(i) as i32);
        let (bx, by) = (BX as i32, BY as i32);
        match g {
            G_COVA => {
                NPCS[base + 5] = N_HIDE;
                // o tile de sombra vizinho: some nele; sem sombra perto, congela
                if tile_at(npc_x(i), npc_y(i)) != T_SHADOW {
                    for (dx, dy) in [(1i32, 0), (-1, 0), (0, 1), (0, -1)] {
                        let nx = x + dx;
                        let ny = y + dy;
                        if !walkable_npc(nx, ny) { continue; }
                        if tile_at(nx as usize, ny as usize) != T_SHADOW { continue; }
                        if npc_at(nx as usize, ny as usize) || player_at(nx as usize, ny as usize) { continue; }
                        npc_step_to_tile(i, nx as usize, ny as usize);
                        break;
                    }
                }
            }
            G_GUARDA => {
                NPCS[base + 5] = N_FORM;
                NPCS[base + 6] = facing_of(bx - x, by - y); // encara o dono da casa
                // o sabre alto: no alcance e no cooldown, o golpe fútil
                // barulha — e o barulho é o dono dela (ela fecha e mata)
                if NPCS[base + 7] == 0 {
                    let d = cheb(npc_x(i), npc_y(i), BX, BY);
                    let losv = los(npc_x(i), npc_y(i), BX, BY);
                    if d <= 1 || (d <= 2 && losv && (bx == x || by == y)) {
                        NPCS[base + 7] = WPN_CD[W_SABRE as usize] as u8;
                        noise(npc_x(i), npc_y(i), WPN_NOISE[W_SABRE as usize], true, i);
                        push_event(EV_MISS); // o eco da fútil: ela não sangra
                    }
                }
            }
            G_DEVOTO => {
                NPCS[base + 5] = N_KNEEL; // o sino cala ao parar de andar
            }
            _ => {
                // o BEIRA-RIO: foge GRITANDO dela — a fuga é o som mais alto
                // possível do castelo e o grito o entrega um a um (canon §3)
                if NPCS[base + 5] != N_FLEE {
                    NPCS[base + 5] = N_FLEE;
                    NPCS[base + 8] = NT_NONE;
                    NPCS[base + 7] = 0;
                    push_event(EV_SHRIEK);
                    noise(npc_x(i), npc_y(i), RUN_NOISE, true, i); // o grito o entrega
                }
                NPCS[base + 10] = bx as u8; // corre para longe DELA
                NPCS[base + 11] = by as u8;
                NPCS[base + 16] = NPC_FLEE_T as u8;
                npc_flee(i); // a reação tomou o tick do dispatch: o PASSO da fuga é aqui
            }
        }
    }
}

// ================= drops e corpos =================

fn drop_free() -> Option<usize> {
    unsafe { (0..D_MAX).find(|i| DROPS[dr(*i)] == 0) }
}

// o item CAI ao lado de (x, y): arma (kind 0) ou armadura (kind 1) do grupo
// g (0xFF = material de ladrão: estilete/roupas — o attr âmbar do saque)
pub(crate) fn drop_beside(x: usize, y: usize, kind: u8, g: u8) {
    unsafe {
        let Some(i) = drop_free() else { return };
        let Some((dx, dy)) = free_adjacent(x, y) else { return };
        let (dx, dy) = (dx as u8, dy as u8);
        DROPS[dr(i)] = 1;
        DROPS[dr(i) + 1] = dx;
        DROPS[dr(i) + 2] = dy;
        DROPS[dr(i) + 3] = kind;
        DROPS[dr(i) + 4] = g;
        MAP[idx(dx as usize, dy as usize)] = if kind == 0 { T_WEAPON } else { T_ARMOR };
    }
}

// o drop naquele tile (índice) ou nada
fn drop_at(x: usize, y: usize) -> Option<usize> {
    unsafe {
        for i in 0..D_MAX {
            if DROPS[dr(i)] == 1 && DROPS[dr(i) + 1] == x as u8 && DROPS[dr(i) + 2] == y as u8 {
                return Some(i);
            }
        }
        None
    }
}

// PEGAR O DROP (pisar no '!'/'']'): consome o registro e devolve (kind, g) —
// a identidade que o tile não carrega
pub(crate) fn drop_take(x: usize, y: usize) -> Option<(u8, u8)> {
    let i = drop_at(x, y)?;
    unsafe {
        let kind = DROPS[dr(i) + 3];
        let g = DROPS[dr(i) + 4];
        DROPS[dr(i)] = 0;
        MAP[idx(x, y)] = T_FLOOR;
        Some((kind, g))
    }
}

// o item CAI NESTE tile exato (a troca: a arma anterior cai no tile da nova)
pub(crate) fn drop_plant(x: usize, y: usize, kind: u8, g: u8) {
    unsafe {
        let Some(i) = drop_free() else { return };
        DROPS[dr(i)] = 1;
        DROPS[dr(i) + 1] = x as u8;
        DROPS[dr(i) + 2] = y as u8;
        DROPS[dr(i) + 3] = kind;
        DROPS[dr(i) + 4] = g;
        MAP[idx(x, y)] = if kind == 0 { T_WEAPON } else { T_ARMOR };
    }
}

// a identidade do drop: a cor do grupo É o item (ITENS.md §7)
// (0xFF = material de ladrão: estilete/roupas caídos — o âmbar do saque)
// As tabelas NÃO são "g+2/g+1": a ordem dos grupos (Cova, Guarda, Devoto,
// Beira) não é a ordem das armas (pá, foice, sabre, clava) — a Guarda é a
// única de ALCANCE 2 e o Devoto o único cooldown 1 (ITENS §2/§3). O bug
// antigo dava foice à Guarda e sabre ao Devoto.
pub(crate) fn drop_wpn(g: u8) -> u8 {
    match g {
        0 => 2,  // Cova: pá dos cova
        1 => 4,  // Guarda: sabre (alcance 2)
        2 => 3,  // Devoto: foice (cooldown 1)
        3 => 5,  // Beira-rio: clava
        _ => W_STILETTO,
    }
}
pub(crate) fn drop_arm(g: u8) -> u8 {
    match g {
        0 => 1,  // Cova: manto
        1 => 3,  // Guarda: couraça afogada
        2 => 2,  // Devoto: túnica
        _ => AR_THIEF, // Beira-rio: os trapos (a peça-base — e o caminho da lore 15)
    }
}
// o caminho de volta: arma/armadura na mão → o grupo que o tile conta
pub(crate) fn wpn_group(w: u8) -> u8 {
    match w { 2 => 0, 4 => 1, 3 => 2, 5 => 3, _ => 0xFF }
}
pub(crate) fn arm_group(a: u8) -> u8 {
    match a { 1 => 0, 3 => 1, 2 => 2, _ => 0xFF }
}

// o CORPO saqueável UMA vez
fn corpse_spawn(x: usize, y: usize, g: u8) {
    unsafe {
        // o corpo é REGISTRO + overlay (o render desenha o ¶ de CORPSES):
        // o MAP não muda, então a sombra/o item/qualquer chão do tile
        // continuam valendo. O passo sacia pelo `corpse_loot` (flow.rs)
        for i in 0..NC_MAX {
            if CORPSES[nc(i)] == 0 {
                CORPSES[nc(i)] = 1;
                CORPSES[nc(i) + 1] = x as u8;
                CORPSES[nc(i) + 2] = y as u8;
                CORPSES[nc(i) + 3] = g;
                CORPSES[nc(i) + 4] = 1; // saqueável
                return;
            }
        }
    }
}

pub(crate) fn corpse_at(x: usize, y: usize) -> Option<usize> {
    unsafe {
        for i in 0..NC_MAX {
            if CORPSES[nc(i)] == 1 && CORPSES[nc(i) + 1] == x as u8 && CORPSES[nc(i) + 2] == y as u8 {
                return Some(i);
            }
        }
        None
    }
}

// SAQUEAR O CORPO (pisar no ¶ pela primeira vez): a armadura que vestia
// cai ao lado e o corpo vira decoração do acervo (nunca mais saqueável).
// O Beira-rio cai no AR_THIEF (não tem armadura de guerra): o corpo entrega
// as roupas gastas — a MESMA peça-base do ladrão, que também é o único
// caminho natural para a lore 15 ("roupas de ladrão")
pub(crate) fn corpse_loot(x: usize, y: usize) {
    if let Some(i) = corpse_at(x, y) {
        unsafe {
            if CORPSES[nc(i) + 4] == 1 {
                drop_beside(x, y, 1, CORPSES[nc(i) + 3]);
                CORPSES[nc(i) + 4] = 0;
            }
        }
    }
}

// a PÁ EMPURRA o osso do caminho (ITENS.md §2): o tile do corpo/osso anda
// um tile na direção do empurrão — corpos do registro movem junto
pub(crate) fn push_bone(x: usize, y: usize, dx: i32, dy: i32) -> bool {
    unsafe {
        let nx = x as i32 + dx;
        let ny = y as i32 + dy;
        if nx < 0 || ny < 0 || nx >= W() as i32 || ny >= H() as i32 { return false; }
        let (nx, ny) = (nx as usize, ny as usize);
        if tile_at(nx, ny) != T_FLOOR && tile_at(nx, ny) != T_SHADOW { return false; }
        if npc_at(nx, ny) || player_at(nx, ny) { return false; }
        // o osso não desliza sobre item: o drop sob a ferrugem virava
        // registro órfão (o glifo apagado, o pegar pegando coisa invisível)
        if drop_at(nx, ny).is_some() { return false; }
        let t = MAP[idx(x, y)];
        MAP[idx(nx, ny)] = t;
        MAP[idx(x, y)] = T_FLOOR;
        if t == T_CORPSE {
            if let Some(i) = corpse_at(x, y) {
                CORPSES[nc(i) + 1] = nx as u8;
                CORPSES[nc(i) + 2] = ny as u8;
            }
        }
        true
    }
}

// O FUNDO SONORO DA CASA HABITADA: o passo do ofício (a pá, a couraça, o
// sino) é CENÁRIO — o evento toca no JS e NINGUÉM no RT acorda (nem ELA, nem
// os grupos: quem vive no mesmo castelo conhece os passos de sempre). O que
// acorda é BRIGA: golpes, grito de fuga e morte passam por noise() loud, e
// dela o dono da casa ouve (princípio 2); dos grupos, npc_hear_all lê.

// ================= o turno dos grupos =================

pub(crate) fn groups_turn() {
    unsafe {
        for i in 0..NPC_MAX {
            if NPCS[np(i)] != 1 || STATE != ST_PLAY { continue; }
            let base = np(i);
            // cooldowns vivem mesmo parado
            if NPCS[base + 7] > 0 { NPCS[base + 7] -= 1; }
            if NPCS[base + 17] > 0 { NPCS[base + 17] -= 1; continue; } // atordoado: PARA (a clava do beira-rio)
            let g = NPCS[base + 1];

            // ---- fase 4: as reações da casa quando ELA chega (canon §3) ----
            // A caça/farejada dela a BAS_REACT_R do corpo e o grupo reage:
            // a Cova esconde e espera, a Guarda forma e morre lutando, o
            // Beira-rio foge GRITANDO, o Devoto ajoelha e morre em silêncio.
            // A reação é VIVA: ela longe de novo (patrulha ou raio estourado),
            // o ofício volta
            if BST != B_PATROL && cheb(npc_x(i), npc_y(i), BX, BY) <= BAS_REACT_R {
                npc_react(i, g, base);
                continue;
            }

            // o beira-rio ferido Foge GRITANDO — a fuga dele é o som mais
            // alto do castelo e o grito o entrega um a um (canon §2). O
            // grito é ruído de DONO NPC e a FASE 4 o lê: o grito o entrega
            // mesmo; o evento toca no JS como cenário — a maré em pânico se anuncia
            if g == G_BEIRA && NPCS[base + 5] != N_FLEE {
                if NPCS[base + 4] <= 1 {
                    NPCS[base + 5] = N_FLEE;
                    NPCS[base + 8] = NT_NONE;
                    NPCS[base + 16] = NPC_FLEE_T as u8;
                    NPCS[base + 7] = 0;
                    push_event(EV_SHRIEK);
                    noise(npc_x(i), npc_y(i), RUN_NOISE, true, i);
                } else if let Some((gx, gy)) = guard_near(i) {
                    NPCS[base + 5] = N_FLEE;
                    NPCS[base + 10] = gx as u8;
                    NPCS[base + 11] = gy as u8;
                    NPCS[base + 16] = NPC_FLEE_T as u8;
                }
            }

            match NPCS[base + 5] {
                N_PATROL => npc_patrol(i, g),
                N_INVEST => npc_invest(i),
                N_HUNT => npc_hunt(i),
                N_HIDE | N_FORM | N_KNEEL => {
                    // reação de fase 4 sem ELA mais perto (o bloco das reações
                    // já tomou o tick quando ela está aqui): o ofício volta
                    NPCS[base + 5] = N_PATROL;
                    NPCS[base + 8] = NT_NONE;
                }
                _ => npc_flee(i),
            }
            // a fuga da guarda: o PAR entra na caça do líder (forma e luta)
            if NPCS[base + 5] == N_HUNT && g == G_GUARDA {
                let pair = (NPCS[base + 14] as usize).wrapping_sub(1);
                if pair < NPC_MAX && NPCS[np(pair)] == 1 && NPCS[np(pair) + 1] == G_GUARDA && NPCS[np(pair) + 5] != N_HUNT {
                    NPCS[np(pair) + 5] = N_HUNT;
                    NPCS[np(pair) + 16] = NPC_HUNT_T as u8;
                    NPCS[np(pair) + 8] = NPCS[base + 8];
                    NPCS[np(pair) + 9] = NPCS[base + 9];
                    NPCS[np(pair) + 10] = NPCS[base + 10];
                    NPCS[np(pair) + 11] = NPCS[base + 11];
                }
            }
        }
    }
}

// ---- patrulha: 1 tile a cada 2 ticks (NUNCA correm) ----
fn npc_patrol(i: usize, g: u8) {
    unsafe {
        let base = np(i);
        // a hostilidade vivida: caçar quando o alvo existe
        let prey = prey_of(i);
        if prey != NT_NONE {
            NPCS[base + 5] = N_HUNT;
            NPCS[base + 8] = prey;
            NPCS[base + 16] = NPC_HUNT_T as u8;
            NPCS[base + 10] = PX as u8;
            NPCS[base + 11] = PY as u8;
            return;
        }
        // cova saqueia drop alheio (o ofício não tira folga)
        if g == G_COVA {
            if let Some(j) = nearest_drop(i) {
                NPCS[base + 8] = NT_DROP;
                NPCS[base + 9] = j as u8;
                if (TICK + NPCS[base + 15] as i32) % NPC_PATROL_EVERY == 0 {
                    npc_step(i, DROPS[dr(j) + 1] as usize, DROPS[dr(j) + 2] as usize);
                    npc_pick_drop(i, j);
                }
                return;
            }
            NPCS[base + 8] = NT_NONE;
        }
        // devoto: a procissão anda; a cabeça roteia de sala em sala, a fila
        // mora no tile que o anterior acabou de deixar
        if g == G_DEVOTO {
            npc_procession(i);
            return;
        }
        // o resto patrulha: deambula sem retroceder
        if (TICK + NPCS[base + 15] as i32) % NPC_PATROL_EVERY == 0 {
            npc_wander(i);
        }
    }
}

// o drop alheio mais perto (por chebyshev — o roteamento é do passo)
fn nearest_drop(i: usize) -> Option<usize> {
    unsafe {
        let (x, y) = (npc_x(i), npc_y(i));
        let mut best: Option<(i32, usize)> = None;
        for j in 0..D_MAX {
            if DROPS[dr(j)] != 1 { continue; }
            let d = cheb(x, y, DROPS[dr(j) + 1] as usize, DROPS[dr(j) + 2] as usize);
            if best.map_or(true, |(bd, _)| d < bd) { best = Some((d, j)); }
        }
        best.filter(|(d, _)| *d <= 12).map(|(_, j)| j)
    }
}

// o cova chega no drop e SAQUEIA: veste/equipa o alheio (o que tinha fica —
// o ofício não coleciona, usa)
fn npc_pick_drop(i: usize, j: usize) {
    unsafe {
        let (x, y) = (npc_x(i), npc_y(i));
        if DROPS[dr(j)] != 1 || DROPS[dr(j) + 1] != x as u8 || DROPS[dr(j) + 2] != y as u8 { return; }
        let g = DROPS[dr(j) + 4];
        let kind = DROPS[dr(j) + 3];
        if kind == 0 && npc_wpn(i) != drop_wpn(g) { NPCS[np(i) + 12] = drop_wpn(g); }
        if kind == 1 && npc_arm(i) != drop_arm(g) { NPCS[np(i) + 13] = drop_arm(g); }
        DROPS[dr(j)] = 0;
        MAP[idx(x, y)] = T_FLOOR;
    }
}

// a procissão: cabeça deambula longe; a fila segue o tile anterior
fn npc_procession(i: usize) {
    unsafe {
        let base = np(i);
        let leader = NPCS[base + 14] == 0; // pair 0 = cabeça
        if leader {
            if (TICK + NPCS[base + 15] as i32) % NPC_PATROL_EVERY == 0 {
                // destino: a cabeça mantém um rumo de peregrinação (tx/ty);
                // chegou (ou sem rumo), escolhe outro ponto de sala
                if NPCS[base + 8] == NT_NONE || (NPCS[base + 2] == NPCS[base + 10] && NPCS[base + 3] == NPCS[base + 11]) {
                    if let Some((tx, ty)) = pick_room_tile() {
                        NPCS[base + 8] = NT_NONE;
                        NPCS[base + 10] = tx as u8;
                        NPCS[base + 11] = ty as u8;
                    }
                }
                npc_step(i, NPCS[base + 10] as usize, NPCS[base + 11] as usize);
            }
        } else {
            // a fila: o tile que o anterior ACABOU de deixar (pvx/pvy) —
            // encostado nele quando dá; ficou para trás, caminha de volta.
            // O LÍDER PRESO (não anda, ou o alvo da fila é o próprio corpo
            // dele) engarrafa a fila num beco: a fila se ESPALHA (wandera)
            // até o caminho abrir — a procissão se re-forma sozinha
            let p = (NPCS[base + 14] as usize) - 1;
            if p < NPC_MAX && NPCS[np(p)] == 1 {
                let (hx, hy) = (NPCS[np(p) + 2] as usize, NPCS[np(p) + 3] as usize);
                let (px, py) = (NPCS[np(p) + 18] as usize, NPCS[np(p) + 19] as usize);
                let (x, y) = (NPCS[base + 2] as usize, NPCS[base + 3] as usize);
                let stuck = (px, py) == (x, y) || (px, py) == (hx, hy);
                if stuck {
                    if NPCS[base + 16] < 255 { NPCS[base + 16] += 1; }
                    if NPCS[base + 16] > 12 {
                        // A FILA SE DESFAZ: presa no beco atrás da própria
                        // cabeça (a procissão não inverte a marcha — e um
                        // engarrafamento de fila congelava o andar inteiro).
                        // Os de trás viram andarilhos livres e o caminho abre
                        NPCS[base + 14] = 0;
                        NPCS[base + 16] = 0;
                    }
                } else {
                    NPCS[base + 16] = 0;
                    if (px, py) != (x, y) {
                        if cheb(x, y, px, py) <= 1 {
                            npc_step_to_tile(i, px, py);
                        } else if (TICK + NPCS[base + 15] as i32) % NPC_PATROL_EVERY == 0 {
                            npc_step(i, px, py);
                        }
                    }
                }
            }
        }
    }
}

// deambular sem retroceder (a mesma arte do anti-back dela, a chebyshev) —
// MAS o tile de onde veio volta quando é o ÚNICO livre: o corredor de um
// tile era NPC preso para sempre (o pulo do pv engolia a única saída)
fn npc_wander(i: usize) {
    unsafe {
        let base = np(i);
        let (x, y) = (npc_x(i), npc_y(i));
        let dir0 = (npc_roll(&mut R_NPC) as usize) % 4;
        // 1ª volta: vizinhos livres que não são o de onde veio
        for k in 0..4 {
            let (dx, dy) = dir_vec((dir0 + k) as u8);
            let nx = x as i32 + dx;
            let ny = y as i32 + dy;
            if !walkable_npc(nx, ny) { continue; }
            let (nx, ny) = (nx as usize, ny as usize);
            if npc_at(nx, ny) || player_at(nx, ny) { continue; }
            if nx == NPCS[base + 18] as usize && ny == NPCS[base + 19] as usize { continue; }
            npc_step_to_tile(i, nx, ny);
            return;
        }
        // 2ª volta: só o de onde veio sobrou — volta (a única saída é ela)
        for k in 0..4 {
            let (dx, dy) = dir_vec((dir0 + k) as u8);
            let nx = x as i32 + dx;
            let ny = y as i32 + dy;
            if !walkable_npc(nx, ny) { continue; }
            let (nx, ny) = (nx as usize, ny as usize);
            if npc_at(nx, ny) || player_at(nx, ny) { continue; }
            npc_step_to_tile(i, nx, ny);
            return;
        }
    }
}

// ---- investigação: vai ao ponto do som, fareja, volta ----
fn npc_invest(i: usize) {
    unsafe {
        let base = np(i);
        // no caminho, a vista manda: caçar de novo
        let prey = prey_of(i);
        if prey != NT_NONE {
            NPCS[base + 5] = N_HUNT;
            NPCS[base + 8] = prey;
            NPCS[base + 16] = NPC_HUNT_T as u8;
            NPCS[base + 10] = PX as u8;
            NPCS[base + 11] = PY as u8;
            return;
        }
        if (TICK + NPCS[base + 15] as i32) % NPC_PATROL_EVERY == 0 {
            npc_step(i, NPCS[base + 10] as usize, NPCS[base + 11] as usize);
        }
        // chegada adjacente: o alvo pode ser o tile de um CORPO (o ladrão
        // parado na porta) — a adjacência É a chegada. O farejo é o PRAZO
        // que a entrada carrega (a perda de caça entra com o piso cheio);
        // nada recarrega: o ft 0 é farejada acabada, seja onde for
        if NPCS[base + 16] == 0 {
            NPCS[base + 5] = N_PATROL;
            NPCS[base + 8] = NT_NONE;
        } else {
            NPCS[base + 16] -= 1;
        }
    }
}

// ---- caça: 1 tile POR TICK (nunca correm — isso É o passo deles) ----
fn npc_hunt(i: usize) {
    unsafe {
        let base = np(i);
        let g = NPCS[base + 1];
        // A GUARDA É DE PLANTÃO (canon SAQUEADORES §2): quem chega no posto é
        // preso; a ronda não abandona o lugar perseguindo ladrão pelo andar
        // inteiro. Afastada do posto (leash), larga a caça e volta
        if g == G_GUARDA {
            let hx = NPCS[base + 22] as usize;
            let hy = NPCS[base + 23] as usize;
            if cheb(NPCS[base + 2] as usize, NPCS[base + 3] as usize, hx, hy) > GUARD_LEASH {
                NPCS[base + 5] = N_PATROL;
                NPCS[base + 8] = NT_NONE;
                return;
            }
        }
        // o prazo da caça: sem re-achar o alvo em NPC_HUNT_T ticks, larga
        // (a fé não expira: ALARM recomeça a caça na patrulha)
        if NPCS[base + 16] > 0 { NPCS[base + 16] -= 1; }
        else if g != G_DEVOTO || ALARM[G_DEVOTO as usize] == 0 {
            NPCS[base + 5] = N_PATROL;
            NPCS[base + 8] = NT_NONE;
            return;
        }
        // alvo válido? (NPC morto ou tipo sem dono: patrulha de novo —
        // exceto a fé: ela não expira)
        let tg = NPCS[base + 8];
        if tg == NT_NPC {
            let j = NPCS[base + 9] as usize;
            if j >= NPC_MAX || NPCS[np(j)] != 1 {
                NPCS[base + 5] = N_PATROL;
                NPCS[base + 8] = NT_NONE;
                return;
            }
        }
        // a vista renova o rastro (e o prazo)
        let sees = npc_sees_player(i, g) && tg == NT_PLAYER;
        if sees {
            NPCS[base + 10] = PX as u8;
            NPCS[base + 11] = PY as u8;
            NPCS[base + 16] = NPC_HUNT_T as u8;
        }
        if tg == NT_NPC {
            let j = NPCS[base + 9] as usize;
            NPCS[base + 10] = NPCS[np(j) + 2];
            NPCS[base + 11] = NPCS[np(j) + 3];
        }
        // o golpe: no alcance da arma, no cooldown dela
        if npc_try_attack(i) { return; }
        // perdeu o rastro: chegou e não vê — fareja e volta (o farejo nasce
        // com o piso cheio: a chegada É o tile em que ele está parado)
        if NPCS[base + 2] == NPCS[base + 10] && NPCS[base + 3] == NPCS[base + 11] && !sees {
            NPCS[base + 5] = N_INVEST;
            NPCS[base + 16] = NPC_LOITER_T as u8;
            return;
        }
        npc_step(i, NPCS[base + 10] as usize, NPCS[base + 11] as usize);
    }
}

// o GOLPE de NPC: no alcance da arma (chebyshev 1, ou o sabre que alcança 2
// em linha reta), no cooldown. Todo golpe é ruído (princípio 2)
fn npc_try_attack(i: usize) -> bool {
    unsafe {
        let base = np(i);
        if NPCS[base + 7] > 0 { return false; }
        if GRACE > 0 { return false; } // entrar no andar não é tomar aço na cara
        let tg = NPCS[base + 8];
        let w = npc_wpn(i) as usize;
        if w >= WPN_DMG.len() { return false; }
        let reach = WPN_REACH[w];
        let (x, y) = (npc_x(i), npc_y(i));
        if tg == NT_PLAYER {
            let (dx, dy) = (PX as i32 - x as i32, PY as i32 - y as i32);
            let in_reach = (dx.abs() <= 1 && dy.abs() <= 1)
                || (reach >= 2 && (dx == 0 || dy == 0) && dx.abs().max(dy.abs()) <= reach && los(x, y, PX, PY));
            if in_reach {
                NPCS[base + 7] = WPN_CD[w] as u8;
                NPCS[base + 6] = facing_of(dx, dy); // o golpe tem direção
                noise(x, y, WPN_NOISE[w], true, i);
                push_event(EV_HIT);
                hurt_player(i, WPN_DMG[w]);
                return true;
            }
        } else if tg == NT_NPC {
            let j = NPCS[base + 9] as usize;
            if j < NPC_MAX && NPCS[np(j)] == 1 {
                let (jx, jy) = (NPCS[np(j) + 2] as usize, NPCS[np(j) + 3] as usize);
                let (dx, dy) = (jx as i32 - x as i32, jy as i32 - y as i32);
                let in_reach = (dx.abs() <= 1 && dy.abs() <= 1)
                    || (reach >= 2 && (dx == 0 || dy == 0) && dx.abs().max(dy.abs()) <= reach && los(x, y, jx, jy));
                if in_reach {
                    NPCS[base + 7] = WPN_CD[w] as u8;
                    noise(x, y, WPN_NOISE[w], true, i);
                    push_event(EV_HIT);
                    hurt_npc(j, WPN_DMG[w], x, y);
                    return true;
                }
            }
        }
        false
    }
}

fn facing_of(dx: i32, dy: i32) -> u8 {
    if dy < 0 { 0 } else if dy > 0 { 1 } else if dx < 0 { 2 } else { 3 }
}

// o aço HUMANO chega no ladrão: a armadura amortece (nunca anula — o golpe
// rende no mínimo 1), a couraça pesa, a clava do beira-rio atordoa; o golpe
// que foi amortecido cede ALTO (evento 29, ITENS.md §8)
fn hurt_player(i: usize, dmg: i32) {
    unsafe {
        if STATE != ST_PLAY { return; }
        let abs = if (ARM as usize) < ARM_ABS.len() { ARM_ABS[ARM as usize] } else { 0 };
        if abs > 0 { push_event(EV_ARM); } // a armadura cedeu (amorteceu o golpe)
        HP -= (dmg - abs).max(MIN_HUMAN_DMG);
        if npc_wpn(i) as usize == W_CLAVA as usize { P_STUN = STUN_TICKS; } // a clava para dois passos
        if HP <= 0 { death(3); } // aço humano: motivo 3
    }
}

// ---- fuga do beira-rio: corre GRITANDO para longe da ameaça ----
fn npc_flee(i: usize) {
    unsafe {
        let base = np(i);
        if NPCS[base + 16] > 0 { NPCS[base + 16] -= 1; }
        // o grito: a cada 3 ticks (o cd serve de contador aqui — fugindo
        // ninguém golpeia). O RT puxou ELA na ENTRADA da fuga: o grito que
        // continua é o mesmo grito (cada tick era um ping novo e ela nunca
        // largava o rastro da maré)
        if NPCS[base + 7] == 0 {
            NPCS[base + 7] = SHRIEK_EVERY as u8;
            push_event(EV_SHRIEK);
        }
        // corre para o tile vizinho mais LONGE da ameaça (tx/ty guarda a
        // posição de quem machucou/ameaçou)
        let (tx, ty) = (NPCS[base + 10] as i32, NPCS[base + 11] as i32);
        let (x, y) = (npc_x(i) as i32, npc_y(i) as i32);
        let mut best: (i32, i32, i32) = (-1, 0, 0);
        for (dx, dy) in [(1i32, 0), (-1, 0), (0, 1), (0, -1)] {
            let nx = x + dx;
            let ny = y + dy;
            if !walkable_npc(nx, ny) { continue; }
            if npc_at(nx as usize, ny as usize) || player_at(nx as usize, ny as usize) { continue; }
            let d = (nx - tx).abs() + (ny - ty).abs();
            if d > best.0 { best = (d, nx, ny); }
        }
        if best.0 >= 0 {
            npc_step_to_tile(i, best.1 as usize, best.2 as usize);
        }
        if NPCS[base + 16] == 0 {
            NPCS[base + 5] = N_PATROL;
            NPCS[base + 8] = NT_NONE;
        }
    }
}

// ================= movimento =================

// beco de UM tile: tile caminhável com um único vizinho caminhável — a
// procissão NUNCA entra (a fila atrás trancaria a cabeça para sempre; um
// NPC sozinho ainda entra e sai, mas o passo deles evita por ofício)
fn deadend(x: i32, y: i32) -> bool {
    let mut n = 0;
    for (dx, dy) in [(1i32, 0), (-1, 0), (0, 1), (0, -1)] {
        if walkable_npc(x + dx, y + dy) { n += 1; }
    }
    n <= 1
}

// um passo de NPC na direção do alvo: BFS do alvo (o campo diz a rota),
// vizinho de menor distância, sem pisar em corpo e sem retroceder quando
// existe alternativa. Muda direção (a costas do estilete lê ISTO)
fn npc_step(i: usize, tx: usize, ty: usize) {
    unsafe {
        let base = np(i);
        let (x, y) = (npc_x(i), npc_y(i));
        bfs_impl(tx, ty, true);
        let here = DMAP[idx(x, y)];
        let mut best: (u16, i32, i32) = (0xFFFF, 0, 0);
        let mut alt: (u16, i32, i32) = (0xFFFF, 0, 0);
        let mut fallback: (u16, i32, i32) = (0xFFFF, 0, 0);
        for (nx, ny) in [(x as i32 + 1, y as i32), (x as i32 - 1, y as i32), (x as i32, y as i32 + 1), (x as i32, y as i32 - 1)] {
            if !walkable_npc(nx, ny) { continue; }
            if npc_at(nx as usize, ny as usize) || player_at(nx as usize, ny as usize) { continue; }
            let d = DMAP[idx(nx as usize, ny as usize)];
            // beco: a procissão não entra; NPC sozinho entra só sem alternativa
            let de = deadend(nx, ny);
            if de && !deadend(x as i32, y as i32) {
                if d < fallback.0 { fallback = (d, nx, ny); }
                continue;
            }
            if d < best.0 { alt = best; best = (d, nx, ny); }
            else if d < alt.0 { alt = (d, nx, ny); }
        }
        // sem candidato que avance: o beco é a única rota (escape honesto)
        if best.0 == 0xFFFF { best = fallback; }
        if best.0 == 0xFFFF || best.0 >= here { return; } // sem rota ou sem progresso
        // anti-retrocesso: a célula que ACABOU de deixar (pvx/pvy) só volta
        // se existir alternativa que também avance
        if best.1 == NPCS[base + 18] as i32 && best.2 == NPCS[base + 19] as i32
            && alt.0 != 0xFFFF && alt.0 < here {
            best = alt;
        }
        npc_step_to_tile(i, best.1 as usize, best.2 as usize);
    }
}

// o passo MATERIALIZADO (destino validado aqui de novo — nenhum caller
// teleporta): move, guarda o anterior, vira a direção e FAZ O SOM DO GRUPO
fn npc_step_to_tile(i: usize, nx: usize, ny: usize) {
    unsafe {
        if !walkable_npc(nx as i32, ny as i32) { return; }
        if npc_at(nx, ny) || player_at(nx, ny) { return; }
        let base = np(i);
        let (ox, oy) = (NPCS[base + 2], NPCS[base + 3]);
        NPCS[base + 18] = ox;
        NPCS[base + 19] = oy;
        NPCS[base + 2] = nx as u8;
        NPCS[base + 3] = ny as u8;
        NPCS[base + 6] = facing_of(nx as i32 - ox as i32, ny as i32 - oy as i32);
        let g = NPCS[base + 1];
        match g {
            // o som do passo que restou: a couraça da Guarda. A pá da Cova
            // e o sino da procissão saíram do passo — tocavam a cada tile
            // (1 a cada 2 ticks) e viravam um tapete contínuo, sem distância.
            // O sino agora é da FÉ tocada (faith_touch), um toque só. Fundo
            // sonoro: evento para o JS, NINGUÉM acorda no RT
            G_GUARDA => push_event(EV_PLATE),
            _ => {}
        }
    }
}

// ================= audição (chamada de noise(), basilisk.rs) =================

// o BFS do som JÁ rodou (DMAP = rota desde a fonte) e `src` diz o DONO:
// NPC_MAX = o ladrão; senão o índice do NPC que fez o som. O FUNDO do ofício
// (passo de patrulha) não vira cabeça de ninguém — quem vive no mesmo castelo
// conhece os passos de sempre; a BRIGA (som forte) sim: quem é hostil à
// fonte caça a ENTIDADE, o resto investiga o ponto. O ladrão é o forasteiro:
// quem caça humano e ouviu ALTO, caça ELE. A fé não lê som; o cova tem
// ouvido fraco; quem foge não volta por som.
pub(crate) fn npc_hear_all(x: usize, y: usize, eff: i32, loud: bool, src: usize) {
    unsafe {
        let src_g = if src < NPC_MAX { NPCS[np(src) + 1] } else { 0xFF };
        for i in 0..NPC_MAX {
            if NPCS[np(i)] != 1 || i == src { continue; }
            let g = NPCS[np(i) + 1];
            if g == src_g { continue; }        // o próprio grupo conhece os passos
            if g == G_DEVOTO { continue; }     // a fé não lê som
            if NPCS[np(i) + 5] == N_FLEE { continue; } // quem foge não volta por som
            let base = np(i);
            let (nx, ny) = (NPCS[base + 2] as usize, NPCS[base + 3] as usize);
            let d = DMAP[idx(nx, ny)];
            if d >= 0x7FFF { continue; } // inalcançável
            let mut effn = eff - DOOR_PENALTY * doors_on_line(nx, ny, x, y);
            if g == G_COVA { effn -= NPC_EAR_COVA; } // ouvido fraco: cova é paciência
            if effn <= 0 || (d as i32) > effn { continue; }
            let strong = loud || effn >= 10;
            if strong {
                if src != NPC_MAX {
                    // a briga ENTRE eles: a guarda caça o forasteiro que
                    // gritou/brigou (a entidade, não uma posição)
                    if g == G_GUARDA && (src_g == G_COVA || src_g == G_BEIRA) {
                        NPCS[base + 5] = N_HUNT;
                        NPCS[base + 8] = NT_NPC;
                        NPCS[base + 9] = src as u8;
                        NPCS[base + 16] = NPC_HUNT_T as u8;
                        NPCS[base + 10] = NPCS[np(src) + 2];
                        NPCS[base + 11] = NPCS[np(src) + 3];
                    } else {
                        NPCS[base + 5] = N_INVEST;
                        NPCS[base + 8] = NT_NONE;
                        NPCS[base + 10] = x as u8;
                        NPCS[base + 11] = y as u8;
                        NPCS[base + 16] = NPC_INVEST_T as u8; // o prazo da farejada
                    }
                } else {
                    // o ladrão: o som ALTO dele é convite de caça para quem
                    // já o caçaria (carregado/alarmado/guarda)
                    let hunts = match g {
                        G_COVA => BAG > 0 || ALARM[G_COVA as usize] == 1,
                        G_GUARDA => true,
                        _ => BAG >= 3,
                    };
                    if hunts {
                        NPCS[base + 5] = N_HUNT;
                        NPCS[base + 8] = NT_PLAYER;
                        NPCS[base + 16] = NPC_HUNT_T as u8;
                        NPCS[base + 10] = PX as u8;
                        NPCS[base + 11] = PY as u8;
                    } else {
                        NPCS[base + 5] = N_INVEST;
                        NPCS[base + 8] = NT_NONE;
                        NPCS[base + 10] = x as u8;
                        NPCS[base + 11] = y as u8;
                        NPCS[base + 16] = NPC_INVEST_T as u8; // o prazo da farejada
                    }
                }
            } else if src == NPC_MAX && (NPCS[base + 5] == N_PATROL || NPCS[base + 5] == N_INVEST) {
                // passo fraco do ladrão: investiga a fonte — exceto o
                // beira-rio COLEGA (sacola < 3): colega não espiona colega,
                // ele CAMINHA JUNTO — e sombra que acampa no corredor
                // engarrafava o ladrão (o invest deles só nasce de som forte)
                if g == G_BEIRA && BAG < 3 { continue; }
                NPCS[base + 5] = N_INVEST;
                NPCS[base + 8] = NT_NONE;
                NPCS[base + 10] = x as u8;
                NPCS[base + 11] = y as u8;
                NPCS[base + 16] = NPC_INVEST_T as u8; // o prazo da farejada
            }
        }
    }
}

// ================= dano e morte =================

// O TOQUE DELA num saqueador (fase 4; chamado de basilisk.rs): morto num
// toque — HP nenhum negocia com ela (princípio 1). O devoto morre em
// ASSENTAMENTO (canon §3): nenhum grito, nenhum baque — um fôlego longo e
// um tom baixo que resolve (evento 31, o oposto do stinger), o ¶ em postura
// de quem se abaixou sozinho e A OFERENDA FICA ao lado (a cena do jogo
// inteiro: a procissão inteira pode morrer sem um som). Os outros: o baque
// de sempre (evento 30 + ruído de dono morto — rende só a farejada do lugar)
pub(crate) fn bas_kill_npc(i: usize) {
    unsafe {
        if NPCS[np(i)] != 1 { return; }
        let g = NPCS[np(i) + 1];
        let (x, y) = (npc_x(i), npc_y(i));
        NPCS[np(i)] = 0;
        corpse_spawn(x, y, g);
        drop_beside(x, y, 0, g); // o que carregava cai ao lado (arma; nunca relíquia rara)
        if g == G_DEVOTO {
            push_event(EV_ASSENT); // o assentamento: silêncio que resolve
        } else {
            push_event(EV_NPDIE);
            noise(x, y, NPC_N_DEATH, true, i); // o baque chama o andar
        }
    }
}

// o golpe humano chega no NPC: devoto = fé tocada (mesmo o disfarce vestido),
// cova = a família responde, beira-rio ferido = fuga gritada
pub(crate) fn hurt_npc(i: usize, dmg: i32, ax: usize, ay: usize) {
    unsafe {
        if NPCS[np(i)] != 1 { return; }
        let g = NPCS[np(i) + 1];
        let hp = npc_hp(i) - dmg.max(MIN_HUMAN_DMG);
        NPCS[np(i) + 4] = hp.max(0) as u8;
        if hp <= 0 { npc_die(i); return; }
        // a ameaça fica guardada: a fuga corre para longe DESTE aço
        NPCS[np(i) + 10] = ax as u8;
        NPCS[np(i) + 11] = ay as u8;
        if g == G_BEIRA { NPCS[np(i) + 5] = N_FLEE; NPCS[np(i) + 16] = NPC_FLEE_T as u8; NPCS[np(i) + 8] = NT_NONE; }
        if g == G_COVA { cova_alarm(); }
        if g == G_DEVOTO { faith_touch(); }
    }
}

// a MORTE de NPC: corpo '¶' do grupo (saqueável UMA vez), a arma cai ao
// lado, a oferenda morre com o devoto, e o baque é ruído alto para todos
pub(crate) fn npc_die(i: usize) {
    unsafe {
        let base = np(i);
        if NPCS[base] != 1 { return; }
        let g = NPCS[base + 1];
        let (x, y) = (npc_x(i), npc_y(i));
        // a oferenda morre com o devoto (canon ITENS.md §7). O off é
        // x | y<<8 (0 = sem): desempacota nas DUAS coordenadas antes do
        // índice — o byte cru nunca é índice de MAP
        let off = (NPCS[base + 20] as usize) | ((NPCS[base + 21] as usize) << 8);
        if g == G_DEVOTO && off != 0 {
            let ox = (off & 0xFF) as usize;
            let oy = ((off >> 8) & 0xFF) as usize;
            if ox < W() && oy < H() && MAP[idx(ox, oy)] == T_OFFER { MAP[idx(ox, oy)] = T_FLOOR; }
        }
        NPCS[base] = 0;
        corpse_spawn(x, y, g);
        drop_beside(x, y, 0, g); // a arma da mão cai na hora
        push_event(EV_NPDIE);
        noise(x, y, NPC_N_DEATH, true, i); // o baque chama o andar
    }
}
