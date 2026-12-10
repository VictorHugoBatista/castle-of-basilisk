//! Jogador e fluxo do tick: posicionamento, subir/descer, morte, vitória e
//! `game_step` — o coração do turno (REGRA DE OURO: mudou estado, sync_stats).

use crate::*;

pub(crate) fn place_player_at_tile(t: u8) {
    unsafe {
        for i in 0..N_MAX {
            if MAP[i] == t {
                PX = i % W();
                PY = i / W();
                return;
            }
        }
        PX = W() / 2;
        PY = H() / 2;
    }
}

pub(crate) fn place_player_at_up() { place_player_at_tile(T_UP); }

// ao SUBIR, o jogador emerge na SAÍDA ('>') do andar de cima — o mesmo buraco
// pelo qual desceu. A entrada ('<') é só o portão do térreo.
pub(crate) fn place_player_at_exit() { place_player_at_tile(T_DOWN); }

pub(crate) fn place_basilisk() {
    unsafe {
        let (ex, ey) = rcenter(0);
        let mut best: (i32, usize) = (-1, 1);
        let rn = if RN > 1 { RN } else { 1 };
        for r in 0..rn {
            if r == 0 { continue; }
            let (cx, cy) = rcenter(r);
            let dd = (cx - ex).abs() + (cy - ey).abs();
            if dd > best.0 { best = (dd, r); }
        }
        let (cx, cy) = rcenter(best.1);
        let (mut bx, mut by) = (cx, cy);
        // se o centro caiu em pilar (ou no próprio '¤': ninguém NASCE sobre o
        // achado), procura piso limpo adjacente na sala
        if !spawn_clear(bx, by) {
            'outer: for dy in -2..=2 {
                for dx in -2..=2 {
                    let tx = cx + dx;
                    let ty = cy + dy;
                    if spawn_clear(tx, ty) { bx = tx; by = ty; break 'outer; }
                }
            }
        }
        if !spawn_clear(bx, by) {
            // centro do mapa como último recurso — e se até ELE foi o ¤,
            // varre o piso inteiro: a run precisa dela em algum lugar limpo
            bx = W() as i32 / 2;
            by = H() as i32 / 2;
            if !spawn_clear(bx, by) {
                for i in 0..N_MAX {
                    let x = (i % W()) as i32;
                    let y = (i / W()) as i32;
                    if spawn_clear(x, y) { bx = x; by = y; break; }
                }
            }
        }
        BX = bx as usize;
        BY = by as usize;
        BST = B_PATROL;
        // fase 4: a caça de NPC recomeça em cada andar (o dono do ruído é
        // deste piso; nada de caça atravessando a escada)
        HB = 0;
        HI = 0;
        HN = 0;
        NH_T = 0;
        // o congelamento do achado da coroa não atravessa o ANDAR (nem a
        // run: o loadout/new_game nascem por aqui) — a cabeça nova é livre
        CFREEZE = 0;
        BTICK = 0;
        LD = 0;
        RH = 0;
        PLOITER = 0;
        pick_next_room(); // ela começa rondando uma sala DELIBERADAMENTE longe de você
        BODYBUF[0] = 0; // novo andar, serpente inteira: rastro zera
    }
}

pub(crate) fn enter_floor(depth: u8, ev: u32, by_exit: bool) {
    unsafe {
        DEPTH = depth;
        if depth > MAX_DEPTH { MAX_DEPTH = depth; } // o fundo da run: queima na morte como todo o resto
        ARRIV = TICK;
        let di = depth as usize - 1;
        if SEEDS[di] == 0 { SEEDS[di] = rnd() | 1; }
        gen_floor(depth, SEEDS[di]);
        clear_player_trail();
        CORR = 0; // andar novo: a prova de entrada recomeça
        SEEN_LAST = false;
        DUMMY_ON = false; // andar novo: o boneco mora num andar — descer não
                          // carrega o alvo fantasma (sem tile, sem corpo, só
                          // o estado: atravessar andares com ele ligado era
                          // golpe acertando coisa que ninguém vê)
        if by_exit { place_player_at_exit(); } else { place_player_at_up(); }
        place_basilisk();
        // ---- OS SAQUEADORES: a casa habitada nasce com o andar (2-4 corpos,
        // grupos conforme a profundidade — SAQUEADORES.md §2). A stream de
        // spawn é PRÓPRIA: nenhuma rolagem aqui desanda o rng do mundo
        spawn_groups(depth);
        // ---- A BOCARRA CRACA O MEDO NO TETO: pisar no acervo (6-8) é o
        // momento em que o corpo inteiro entende o lugar — o medidor nasce
        // em 100 (COLAPSO, as MESMAS regras: não mata) e não decai lá embaixo
        // (fear.rs crava o chão em FEAR_MAX por profundidade). O pico crava
        // FEAR_PK também: ao subir de volta a cicatriz é METADE do pico (50)
        // — a escada respira, mas nunca deixa de respirar errado
        if depth >= 6 {
            FEAR = FEAR_MAX;
            FEAR_PK = FEAR_MAX;
        }
        GRACE = 14;
        push_event(ev);
    }
}

pub(crate) fn descend() { unsafe { enter_floor(DEPTH + 1, EV_DOWN, false); } }
// subir NÃO vence: te pousa no '>' do andar de cima, e você reatravessa o
// andar até o '<' dele. A vitória é pisar no portão '<' do térreo com a coroa.
pub(crate) fn ascend() { unsafe { enter_floor(DEPTH - 1, EV_UP, true); } }

// ---- fase 5: o ciclo da run (o loadout entra no meio) ----
// reset_run_state: o prologue de SEMPRE do pfb_new_game (o layout e a ORDEM
// das rolagens são contrato do determinismo — a bench compara seeds). O
// loadout (arma/armadura/sacola) NÃO está aqui: quem nasce pelo loadout
// aplica o escolhido antes de start_run(); o caminho direto (pfb_new_game)
// aplica o fixo de sempre.
pub(crate) fn reset_run_state(seed: u32) {
    unsafe {
        CROWN = false;
        SHARD = false;
        DBG_RUN = false; // run normal: só o caminho do modo debug liga a flag
        BAG = 0;      // sacola nova: run nova não herda o que queimou
        MAX_DEPTH = 1; // a descida da run recomeça do térreo
        BAG_O = [0; BAG_TOTAL]; // as origens queimam com a sacola
        HP = HP_MAX;
        ATK_CD = 0;       // braço descansando
        PD = 0;           // olhar inicial: para cima
        DUMMY_ON = false; // o boneco morre com a run (dev tool)
        SEEN_G = [false; 4]; // a chegada dos grupos observa UMA vez POR RUN
        DISF = true; // o disfarce é RUN-scoped: a fé tocada quebra PARA SEMPRE
                     // na run (a procissão de outro andar é a mesma ordem) —
                     // o piso novo NÃO re-veste
        SHARD_FLOOR = 0; // destino novo: o castelo volta a poder brotar o seu um
        RARE_FL = rare_plan(seed); // a rara da run (1-2 andares) nasce por seed
        RARE_TAKEN = 0;            // e o que foi lido na run anterior não conta
        STORY_FL = story_plan(seed); // os objetos da queda: 1-2 andares por run
        EXAM_ON = false;           // a leitura é da run: a nova nasce calada
        EXAM_ID = 0;
        EXAM_PG = 0;
        EXAM_T = 0;
        EXAM_Q = [0; 4];
        EXAM_QN = 0;
        CODE_SEL = 0;              // o cursor do código volta ao primeiro lido
        DEPTH = 1;
        TICK = 0;
        ARRIV = 0;
        DEATH_R = 0;
        START_REQ = 0;
        MENU_SEL = 0;
        KONAMI_I = 0;
        KONSEL = 0;
        DOORS = [0; N_MAX * FLOORS / 64];
        SEEN = [0; N_MAX * FLOORS];
        SEEDS = [0; FLOORS];
        AUD_H = 0;
        AUD_T = 0;
        EV_CD = 0;
        R32 = seed | 1;
        CSNEAK = false;
        SNEAKP = 0;
        STAM = STAM_MAX;
        NOISEL = 0;
        ROOMT = 0;
        RTX = 0;
        RTY = 0;
        clear_player_trail();
        EAR_CD = 0;
        RH = 0;
        CORR = 0; // jogo novo: a prova de entrada recomeça
        SEEN_LAST = false;
        PLOITER = 0;
        LOITER = 0;
        FEAR = 0;
        FEAR_PK = 0;
        AMBF = 0;
        AMBT = 0;
        CALM = 0;
        DECAYT = 0;
        clear_phantoms();
        SIB_T = -(SIB_MAX_MS / TICK_MS);
        R_SIB = ((seed | 1) ^ 0xA5A5A5A5) | 1; // stream própria do sibilo, derivada da seed
        HEART_T = 0;
        R_HEART = ((seed | 1) ^ 0xB347B347) | 1; // stream própria do pulso, também derivada da seed
        PING_T = 0; // fase 7: o material recomeça calado (o primeiro ping é do achado)
        PING_L = 0;
        TH_KIND = 0; // a cabeça recomeça vazia: o jogo novo não herda pensamento
        TH_I = 0;
        TH_P = 0;
        TH_CHG = 0;
        TH_BEIR = 0;
        TH_MI = 0;
        R_THINK = ((seed | 1) ^ 0x5EED5EED) | 1; // stream própria dos pensamentos, derivada da seed
        DIFF = [0; 227];
        DIFF_PREV = [0; W0 * H0 * 2];
        DIFF_ST = 0xFF;
        DIFF_DP = 0xFF;
    }
}

// start_run: o TÉRREO nasce com o loadout JÁ na mão (a tela de loadout
// aplicou o escolhido; o caminho direto aplicou o fixo). A ORDEM das
// rolagens é a de sempre: a primeira rolagem do mundo ainda é a semente
// do térreo.
pub(crate) fn start_run() {
    unsafe {
        STATE = ST_PLAY;
        let s = rnd();
        SEEDS[0] = s | 1;
        gen_floor(1, SEEDS[0]);
        place_player_at_up();
        place_basilisk();
        spawn_groups(1); // a casa habitada também no térreo (a maré do beira-rio)
        GRACE = 14;
        compute_fov();
        body_pass();
        render();
        sync_stats();
    }
}

// o LOADOUT da estante: o CONFIRMAR da tela tira da estante TUDO que o
// ladrão vai levar — a arma e a armadura escolhidas e a CARGA de relíquias
// (a sacola não carrega mais que ela forneceu) — e crava a origem de cada
// relíquia, do andar MAIS RASO primeiro (o mais antigo sai primeiro;
// determinístico e sem sorteio). É o que faz a morte queimar o loadout:
// a peça que saiu da estante e não voltou na extração/vitória está
// PERDIDA (princípio 6). As próprias do ladrão (mãos, estilete, roupas)
// nunca saem: ele sempre as tem, e é por isso que a estante vazia ainda
// arma.
pub(crate) fn loadout_take() {
    unsafe {
        let mut want = LO_BAG as usize;
        BAG = 0;
        BAG_O = [0; BAG_TOTAL];
        for f in 1..=8usize {
            if want == 0 { break; }
            while want > 0 && shelf_r(f) > 0 {
                shelf_r_set(f, shelf_r(f) - 1);
                BAG_O[BAG as usize] = f as u8;
                BAG += 1;
                want -= 1;
            }
        }
        // a peça da estante sai junto com a carga (bit 0/1 e bit 0 são o
        // próprio ladrão: não moram na estante)
        if LO_WPN >= 2 { shelf_wmask_set(shelf_wmask() & !(1u32 << LO_WPN)); }
        if LO_ARM >= 1 { shelf_amask_set(shelf_amask() & !(1u32 << LO_ARM)); }
    }
}

// o ABSORVE da estante: o desfecho do ladrão que SOBREVIVEU. O que estava
// na sacola volta com a ORIGEM de cada relíquia; a arma/armadura na mão ao
// sair — a peça da estante que saiu com ele ou o DROP que ele vestiu no
// caminho — entra como peça que a estante fornece (os próprios do ladrão
// — mãos, estilete, roupas — não moram na estante: o ladrão sempre os
// tem). A MORTE não chama: o loadout que estava em cima queima.
pub(crate) fn shelf_absorb() {
    unsafe {
        // a run do modo debug não escreve na estante: validar composições
        // não pode presentear/queimar o localStorage do jogador. A estante
        // continua testável pelo loadout normal.
        if DBG_RUN { return; }
        for k in 0..BAG as usize {
            let f = BAG_O[k] as usize;
            if f >= 1 && f <= 8 {
                let v = shelf_r(f);
                if v < 15 { shelf_r_set(f, v + 1); }
            }
        }
        if WPN >= 2 { shelf_wmask_set(shelf_wmask() | (1u32 << WPN)); }
        if ARM >= 1 { shelf_amask_set(shelf_amask() | (1u32 << ARM)); }
    }
}

// o ciclo da ESCOLHA na tela de loadout: arma e armadura giram ENTRE AS
// PEÇAS DISPONÍVEIS (o próprio do ladrão sempre; o que a estante fornece
// quando ela fornece); a carga anda 0..teto — a sacola não carrega mais
// que a estante forneceu (sair pesado é sair barulhento, a régua do prd-extracao-saqueadores-vida.md)
pub(crate) fn loadout_cycle(dir: i32) {
    unsafe {
        match LO_SEL {
            0 => {
                let m = shelf_wmask();
                let mut id = LO_WPN as i32;
                for _ in 0..5 {
                    id = (id + dir + 6) % 6;
                    if id <= 1 || (m & (1u32 << id)) != 0 { break; }
                }
                LO_WPN = id as u8;
            }
            1 => {
                let m = shelf_amask();
                let mut id = LO_ARM as i32;
                // 4 passos: 0..3 e VOLTA ao próprio — sem isso, a estante
                // de armadura vazia (m = 0) parava na couraça (id 3) e o
                // confirmar vestia uma peça que a estante não tem
                for _ in 0..4 {
                    id = (id + dir + 4) % 4;
                    if id == 0 || (m & (1u32 << id)) != 0 { break; }
                }
                LO_ARM = id as u8;
            }
            _ => {
                let mut cap = 0usize;
                for f in 1..=8usize { cap += shelf_r(f) as usize; }
                let cap = cap.min(BAG_MAX);
                if dir > 0 && (LO_BAG as usize) < cap { LO_BAG += 1; }
                if dir < 0 && LO_BAG > 0 { LO_BAG -= 1; }
            }
        }
    }
}

// o ciclo dos campos do MODO DEBUG: arma e armadura giram nos intervalos
// COMPLETOS (nada de shelf mask); as relíquias param no teto físico da
// sacola; fragmento/coroa alternam.
pub(crate) fn debug_cycle(dir: i32) {
    unsafe {
        match DBG_SEL {
            0 => { KONSEL = ((KONSEL as i32 + dir + 8) % 8) as u8; }
            1 => { DBG_WPN = ((DBG_WPN as i32 + dir + 6) % 6) as u8; }
            2 => { DBG_ARM = ((DBG_ARM as i32 + dir + 4) % 4) as u8; }
            3..=6 => {
                let k = (DBG_SEL - 3) as usize;
                let total = DBG_BAG[0] as usize + DBG_BAG[1] as usize
                    + DBG_BAG[2] as usize + DBG_BAG[3] as usize;
                if dir > 0 {
                    if total < BAG_TOTAL { DBG_BAG[k] += 1; }
                } else if DBG_BAG[k] > 0 {
                    DBG_BAG[k] -= 1;
                }
            }
            7 => { DBG_SHARD = !DBG_SHARD; }
            _ => { DBG_CROWN = !DBG_CROWN; }
        }
    }
}

// MODO DEBUG (o konami -> ST_SELECT -> D): a run nasce com a composição
// escolhida, SEM passar pela estante. O andar chega por parâmetro porque o
// reset zera KONSEL; WPN/ARM entram direto (o loadout não filtra nada) e as
// relíquias ganham a origem do primeiro andar do tipo (rel_kind): moeda 1,
// insígnia 2, cunha 4, osso 6. O teto físico da sacola manda (16).
pub(crate) fn debug_start(wpn: u8, arm: u8, bags: [u8; 4], shard: bool, crown: bool, depth: u8, seed: u32) {
    unsafe {
        let d = depth.max(1).min(FLOORS as u8);
        reset_run_state(seed | 1);
        DBG_RUN = true;
        WPN = wpn.min(5);
        ARM = arm.min(3);
        let mut bag = 0usize;
        let mut origins = [0u8; BAG_TOTAL];
        let first_floor = [1u8, 2, 4, 6];
        for k in 0..4usize {
            let n = (bags[k] as usize).min(BAG_TOTAL - bag);
            for _ in 0..n {
                origins[bag] = first_floor[k];
                bag += 1;
            }
        }
        BAG = bag as u8;
        BAG_O = origins;
        SHARD = shard;
        CROWN = crown;
        // a Coroa na mão não remove o '§' do andar 8: ele é o tile exigido
        // do fim do mapa (o gerador precisa de um destino). Pegar o § de
        // novo só reafirma a flag — não duplica item nenhum.
        if SHARD { push_event(EV_SHARD); }
        if CROWN { push_event(EV_CROWN); }
        if SHARD || CROWN { PING_T = 0; } // o material chia na mão: o ping sai já
        if SHARD { HEART_T = 0; }         // e o pulso do peito bate já
        jump_floor(d);
    }
}

// SALTO de andar (o dev tool pfb_debug_floor e a ESCOLHA via konami): sair
// da tela e nascer na entrada do andar N com as regras do jogo inteiro —
// seeds por andar, GRACE, place_basilisk e o CRACO do medo (enter_floor)
pub(crate) fn jump_floor(depth: u8) {
    unsafe {
        STATE = ST_PLAY;
        enter_floor(depth, EV_DOWN, false);
        compute_fov();
        body_pass();
        render();
        sync_stats();
    }
}

pub(crate) fn death(reason: u8) {
    unsafe {
        if STATE != ST_PLAY { return; }
        STATE = ST_DEAD;
        DEATH_R = reason;
        push_event(EV_DEATH);
        render();
        sync_stats();
    }
}
pub(crate) fn extract() {
    unsafe {
        if STATE != ST_PLAY { return; }
        // a estante recebe o que o ladrão levou: as relíquias da sacola (com
        // a origem de cada uma) e a peça de drop vestida ao sair. A morte
        // NUNCA passa por aqui: queima tudo que estava em cima.
        shelf_absorb();
        STATE = ST_EXTRACT;
        render();
        sync_stats();
    }
}

pub(crate) fn win() {
    unsafe {
        if STATE != ST_PLAY { return; }
        // a coroa é o Ferro, não saque — mas o que estava na sacola e a peça
        // de drop vestida sobrevivem ao desfecho do vencedor (o ladrão saiu
        // vivo: o absorve é o mesmo da fuga parcial)
        shelf_absorb();
        STATE = ST_WIN;
        push_event(EV_WIN);
        render();
        sync_stats();
    }
}

pub(crate) fn game_step(mut input: u32) {
    unsafe {
        if STATE != ST_PLAY { return; }
        TICK += 1;
        exam_tick(); // a página vira sozinha: o mundo NÃO espera a leitura
        if GRACE > 0 { GRACE -= 1; }
        MOVED = false;
        NOISEL = 0;

        // A CLAVA DO BEIRA-RIO atordoa (ITENS.md §2): o alvo para dois
        // passos — o tick se consome parado, sem passo e sem golpe
        if P_STUN > 0 {
            P_STUN -= 1;
            input = 0;
        }

        // ---- passada: silencioso (Shift) vs corrida (X/K) vs vàdé normal ----
        let wants_run = input & IN_RUN != 0;
        let can_run = wants_run && STAM >= PANT_AT; // abaixo do limiar: exausta, não corre
        CSNEAK = input & IN_SNEAK != 0 && !can_run;         // correr sobrepõe o silêncio

        let mut dx: i32 = 0;
        let mut dy: i32 = 0;
        let mut act = true;
        if input & 1 != 0 { dy = -1; }
        else if input & 2 != 0 { dy = 1; }
        else if input & 4 != 0 { dx = -1; }
        else if input & 8 != 0 { dx = 1; }
        else { act = false; }

        // a direção OLHADA: virar é grátis e independe do passo (parede,
        // boneco e o meio-passo calado não mudam para onde você olha)
        if dx != 0 || dy != 0 {
            PD = if dy < 0 { 0 } else if dy > 0 { 1 } else if dx < 0 { 2 } else { 3 };
        }

        if act {
            // silencioso: meia cadência — anda a cada 2 ticks, quase mudo
            if CSNEAK {
                SNEAKP += 1;
                if SNEAKP % 2 == 1 { act = false; }
            }
        }

        // ---- o GOLPE (bit 128): a ação do tick quando dispara ----
        // cooldown conta no topo: golpe a cada 2 ticks (a foice: todo tick).
        // O swing consome o tick — sem passo, sem jingle; errar é ação igual
        if ATK_CD > 0 { ATK_CD -= 1; }
        if input & IN_ATTACK != 0 && ATK_CD == 0 {
            player_attack();
            act = false;
        }

        let mut portaled = false; // desceu/subiu/venceu neste tick?
        if act {
            // corrida: dash de 2 tiles na mesma direção quando o caminho é limpo
            let nsteps = if can_run { 2 } else { 1 };
            for k in 0..nsteps {
                let nx = PX as i32 + dx;
                let ny = PY as i32 + dy;
                if nx < 0 || ny < 0 || (nx as usize) >= W() || (ny as usize) >= H() { break; }
                let nx = nx as usize;
                let ny = ny as usize;
                let ni = idx(nx, ny);
                let t = MAP[ni];
                if t == T_WALL || t == T_PILLAR || t == T_BARS { break; }
                // nenhum corpo deixa passar: o boneco do dev tool e, na fase
                // 3, os SAQUEADORES — encostar neles não é pisar; é o golpe
                // (ou a pá que empurra o osso) que resolve
                if DUMMY_ON && nx == DUMMY_X && ny == DUMMY_Y { break; }
                if npc_at(nx, ny) { break; }
                // A PÁ EMPURRA o osso do caminho (ITENS.md §2): o ¥/¶ anda um
                // tile no rumo do passo e o passo SE CONSOME no empurrão.
                // O osso está no TILE DE DESTINO (nx,ny), não no do jogador.
                if (t == T_SKULL || t == T_CORPSE) && WPN == 2 && k == 0 {
                    if push_bone(nx, ny, dx, dy) { break; }
                }
                if t == T_DOOR && !door_open(DEPTH as usize, ni) {
                    // a porta consome o passo — e o eco dela denuncia
                    set_door(DEPTH as usize, ni);
                    push_event(EV_DOOR);
                    noise(PX, PY, DOOR_NOISE, true, NPC_MAX); // porta range: coordenada exata
                    NOISEL = 3;
                    break;
                }
                // o 2º passo do dash é puro chão: sem gatilhos duplos de
                // descer/vencer/pegar — '§' e '¤' NÃO são aterrissagem de dash
                // (o k=0 já pega o '¤' ao passar; pegar é passo do pé, não
                // mola da corrida: o item não se colhe por TROPEÇO)
                if k > 0 && t != T_FLOOR && t != T_SHADOW && t != T_RUBBLE && t != T_DOOR { break; }
                PX = nx;
                PY = ny;
                MOVED = true;
                // ---- esconderijo de corredor: a prova de entrada ----
                // pisar em corredor (fora de sala, com salas no andar) registra
                // se ELA viu você entrar: o olho dela NESTE passo ou no tick
                // anterior. Entrou sem testemunha = CORR 1 (lá dentro ela não
                // te vê nem te olha — basilisk.rs); entrada vista = CORR 2.
                // O dash de 2 tiles não livra de quem viu a corrida: SEEN_LAST
                // — e o CORR 2 é STICKY na estadia (o 2º subpasso do dash não
                // "desvê" a boca que ela acabou de olhar).
                if RN > 0 && room_of(PX as i32, PY as i32) < 0 {
                    let d0 = cheb(BX, BY, PX, PY);
                    let sr = sight_range();
                    let eyes_now = d0 <= 2 || (d0 <= sr && los(BX, BY, PX, PY) && in_cone(PX, PY));
                    CORR = if eyes_now || SEEN_LAST || CORR == 2 { 2 } else { 1 };
                } else {
                    CORR = 0;
                }
                // o acervo delata quem corre: pisar duro no osso (craque) e
                // na carne (mush molhado) grita MAIS que a bota — coordenada
                // exata. Andar é só cenário; CORRER é prova dela
                if can_run && (t == T_SKULL || t == T_CORPSE) {
                    noise(PX, PY, if t == T_SKULL { BONE_CRACK_NOISE } else { CORPSE_MUSH_NOISE }, true, NPC_MAX);
                    NOISEL = 3;
                }
                if k == 0 { push_event(EV_STEP); }
                // O CORPO de um NPC morto (fase 8): o ¶ é registro+overlay,
                // não tile — o passo saca UMA vez em qualquer chão (piso,
                // sombra, água, escombro, item) sem apagar o que estava ali.
                // Saca no meio do dash também (k=0) e no pouso (k=1): o
                // '§'/'¤' interrompe o dash antes do tile, o corpo não — o
                // pouso sobre um ¶ não pode sair de cima sem sacar
                corpse_loot(PX, PY);
                match t {
                    // SEM return cedo: o mapa mudou de andar, mas o tick termina
                    // normal (FOV/render/sync) — senão o bot/JS vê stats velhos
                    // daqui de um tick sob o mapa NOVO (route null fantasma).
                    T_DOWN => { descend(); portaled = true; }
                    T_UP => {
                        if DEPTH > 1 { ascend(); portaled = true; }
                        else if CROWN { win(); portaled = true; }
                        // o portão aceita QUALQUER saque: a sacola, a rara lida
                        // na run (o objeto fica, a história sai) ou a PEÇA na
                        // mão/corpo que não é o próprio do ladrão (o drop ou o
                        // que a estante emprestou — o absorve a devolve)
                        else if BAG > 0 || RARE_TAKEN != 0 || WPN >= 2 || ARM >= 1 {
                            extract(); portaled = true;
                        }
                        // sem coroa, sem saque, sem rara e sem peça o portão
                        // não abre
                    }
                    T_CROWN => {
                        CROWN = true;
                        MAP[ni] = T_FLOOR;
                        push_event(EV_CROWN);
                        CFREEZE = 15;
                        PING_T = 0; // fase 7: a coroa chia na mão — o primeiro ping é agora
                    }
                    T_SHARD => {
                        // o FRAGMENTO SOMBRIO: acha-se, leva-se — e o peito
                        // passa a pulsar com a distância dela (heart_tick)
                        SHARD = true;
                        MAP[ni] = T_FLOOR;
                        push_event(EV_SHARD);
                        PING_T = 0; // fase 7: o material errado chia na mão — ping agora
                        HEART_T = 0; // o pulso nasce na mão: bate já
                    }
                    T_RELIC => {
                        // o SAQUE COMUM: pega-se ao pisar — mecânica provada
                        // do '§'/'¤'. CADA TIPO de moeda tem contador próprio
                        // (a mudança do dono: o poço único de 4 travava o
                        // pegar depois da primeira); o pegar falha SÓ no
                        // teto físico da sacola — o '¢' FICA no tile
                        // (ITENS.md §1/§8). A ORIGEM crava com a relíquia
                        // (fase 5: a estante lista o saque por andar de
                        // origem — a moeda do térreo e o botão da Bocarra
                        // não são o mesmo troféu)
                        if (BAG as usize) < BAG_TOTAL {
                            BAG_O[BAG as usize] = DEPTH;
                            BAG += 1;
                            MAP[ni] = T_FLOOR;
                            push_event(EV_RELIC);
                            // fase 6: a primeira pega de CADA tipo abre a
                            // lore da relíquia no código (o mundo continua)
                            lore_open_new(lore_common_id(DEPTH));
                        } else {
                            push_event(EV_BAG_FULL);
                        }
                    }
                    // ---- fase 6: a RELÍQUIA RARA (o exame) ----
                    // pisar abre o texto paginado na linha da voz, sem pausar
                    // o tick (a sessão é EXAM_ON, não um STATE); o tile vira
                    // chão e o andar fica marcado — voltar não rebrota a cena
                    T_RARE => {
                        MAP[ni] = T_FLOOR;
                        RARE_TAKEN |= 1u8 << (DEPTH - 1);
                        let id = lore_rare_id(DEPTH);
                        if id != 0 {
                            // o código lembra a cena já na pega: se o exame
                            // entrar na fila, a saída não leva uma história
                            // que o códice não tem
                            lore_mark(id);
                            lore_open(id);
                        }
                    }
                    // ---- fase 9: o OBJETO DA QUEDA (a história no chão) ----
                    // O '?' é o achado que o jogador ainda não sabe o que é:
                    // pisar abre o exame do andar e o texto entra no código.
                    // Não ocupa a sacola e não paga a saída — como a rara, o
                    // valor é a história. O tile é consumido; o código guarda.
                    T_PILL => {
                        MAP[ni] = T_FLOOR;
                        let id = lore_pill_id(DEPTH);
                        if id != 0 {
                            // o código lembra o achado JÁ NA PEGA: se um
                            // exame já estiver aberto, o '?' entra na fila e
                            // a saída antes da sessão não leva a história que
                            // o código não tem (a mesma trava da rara).
                            lore_mark(id);
                            lore_open(id);
                        }
                    }
                    // ---- fase 3: drops '!'/'']' e corpos '¶' (ITENS.md §7) ----
                    // PISAR TROCA: a nova entra na mão, a anterior cai no tile
                    // (o pegar é o passo do pé, como o '¢'; a identidade do
                    // item mora no registro DROPS — a cor do grupo É o item)
                    T_WEAPON => {
                        if let Some((_, g)) = drop_take(nx, ny) {
                            let old = WPN;
                            WPN = drop_wpn(g);
                            // o PRÓPRIO do ladrão (mãos e estilete) não vira
                            // item no chão: o estilete plantado no MESMO tile
                            // da peça nova era uma armadilha silenciosa — o
                            // jogador voltava um passo, re-pegava o estilete e
                            // a clava caía, sem aviso (o códice ficava com a
                            // lore e a estante sem a peça). A troca entre
                            // peças DE VERDADE (2..5) continua caindo no tile.
                            if old != WPN && old >= 2 { drop_plant(nx, ny, 0, wpn_group(old)); }
                            // fase 6: a primeira pega do TIPO abre a frase da
                            // arma (o nome depois mora na placa do HUD)
                            lore_open_new(lore_wpn_id(WPN));
                        }
                    }
                    T_ARMOR => {
                        if let Some((_, g)) = drop_take(nx, ny) {
                            let old = ARM;
                            ARM = drop_arm(g);
                            // as roupas do próprio também não viram drop (a
                            // mesma armadilha do estilete); a troca entre
                            // peças 1..3 continua caindo no tile
                            if old != ARM && old >= 1 { drop_plant(nx, ny, 1, arm_group(old)); }
                            lore_open_new(lore_arm_id(ARM));
                        }
                    }
                    T_CORPSE => {
                        // saquear o corpo UMA vez: a armadura que vestia cai
                        // ao lado; depois é decoração do acervo (nunca mais)
                        corpse_loot(nx, ny);
                    }
                    T_OFFER => {
                        // a OFERENDA: mão nela é tocar a fé — a procissão
                        // inteira responde como corpo e o disfarce da túnica
                        // quebra para sempre (o que ela vale para a estante
                        // é da fase 5; aqui ela fica onde está)
                        faith_touch();
                    }
                    _ => {}
                }
                if portaled { break; } // dash não atravessa o teleporte
            }
            if portaled { NOISEL = 3; } // escada clamorosa: o eco anuncia o andar novo
        }

        // ---- o ruído que VOCÊ emitiu neste tick ----
        // (após descer/subir: nada — o teleporte não emite passada no andar novo)
        // O JINGLE DAS MOEDAS: cada 2 relíquias na sacola = passo +1 de raio,
        // teto +2 (a régua do prd-extracao-saqueadores-vida.md) — você não anda calado carregado,
        // não importa a cadência. Correr com a sacola é o dobro do convite.
        // A COURAÇA AFOGADA pesa o passo igual (ITENS.md §3): passos +1 de
        // raio, SEMPRE — a única armadura que cobra no ouvido
        let jingle = ((BAG as i32) / 2).min(JINGLE_MAX);
        let coat = if ARM == 3 { 1 } else { 0 }; // couraça afogada: o peso
        if MOVED && !portaled {
            if can_run {
                STAM = (STAM - RUN_COST).max(0);
                noise(PX, PY, RUN_NOISE + jingle + coat, true, NPC_MAX); // o eco do castelo vazio
                NOISEL = 3;
            } else if CSNEAK {
                noise(PX, PY, SNEAK_NOISE + jingle + coat, false, NPC_MAX);
                NOISEL = 1;
            } else {
                // o passo no CLARO rende r5; na sombra o chão engole o eco
                // (r3) — a tabela de audição do README/prd-extracao-saqueadores-vida.md
                let step = if tile_at(PX, PY) == T_SHADOW { SHADOW_NOISE } else { WALK_NOISE };
                noise(PX, PY, step + jingle + coat, false, NPC_MAX);
                NOISEL = 2;
            }
        }
        if !can_run {
            STAM = (STAM + STAM_REGEN).min(STAM_MAX);
        }
        // esgotado tentando correr: ofego involuntário alto
        if wants_run && !can_run && TICK % 5 == 0 {
            push_event(EV_PANT);
            noise(PX, PY, PANT_NOISE, false, NPC_MAX);
            NOISEL = 2;
        }

        if STATE == ST_PLAY {
            note_player_room();
            basilisk_turn();
            if STATE == ST_PLAY { groups_turn(); } // a casa habitada: os saqueadores
            if STATE == ST_PLAY { sibilo_tick(); } // a fala dela: o olhar dela pode ter matado no passo acima
            if STATE == ST_PLAY { heart_tick(); }  // o SEU pulso: só com fragmento/coroa no peito
        }
        if STATE != ST_PLAY { return; }

        compute_fov();
        body_pass();
        fear_update(); // medo/alucinações/colapso — o medo atrapalha, NUNCA mata
        if STATE == ST_PLAY { render(); }
        sync_stats();
    }
}
