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
pub(crate) fn win() {
    unsafe {
        if STATE != ST_PLAY { return; }
        STATE = ST_WIN;
        push_event(EV_WIN);
        render();
        sync_stats();
    }
}

// EXTRAÇÃO PARCIAL: sair pelo portão do térreo com QUALQUER saque é um
// desfecho — o ladrão viveu, e o que estava na sacola vira estante (o
// persistir é decisão do JS/localStorage; o RT entrega o estado). A
// VITÓRIA continua sendo só a coroa: este é o desfecho do que desceu e
// voltou com as mãos cheias, não do que venceu.
pub(crate) fn extract() {
    unsafe {
        if STATE != ST_PLAY { return; }
        STATE = ST_EXTRACT;
        render();
        sync_stats();
    }
}

pub(crate) fn game_step(mut input: u32) {
    unsafe {
        if STATE != ST_PLAY { return; }
        TICK += 1;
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
                // tile no rumo do passo e o passo SE CONSOME no empurrão
                if (t == T_SKULL || t == T_CORPSE) && WPN == 2 && k == 0 {
                    if push_bone(PX, PY, dx, dy) { break; }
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
                match t {
                    // SEM return cedo: o mapa mudou de andar, mas o tick termina
                    // normal (FOV/render/sync) — senão o bot/JS vê stats velhos
                    // daqui de um tick sob o mapa NOVO (route null fantasma).
                    T_DOWN => { descend(); portaled = true; }
                    T_UP => {
                        if DEPTH > 1 { ascend(); portaled = true; }
                        else if CROWN { win(); portaled = true; }
                        else if BAG > 0 { extract(); portaled = true; }
                        // sem coroa e sem saque no térreo: o portão não abre (fica no tile)
                    }
                    T_CROWN => {
                        CROWN = true;
                        MAP[ni] = T_FLOOR;
                        push_event(EV_CROWN);
                        CFREEZE = 15;
                    }
                    T_SHARD => {
                        // o FRAGMENTO SOMBRIO: acha-se, leva-se — e o peito
                        // passa a pulsar com a distância dela (heart_tick)
                        SHARD = true;
                        MAP[ni] = T_FLOOR;
                        push_event(EV_SHARD);
                        HEART_T = 0; // o pulso nasce na mão: bate já
                    }
                    T_RELIC => {
                        // o SAQUE COMUM: pega-se ao pisar — mecânica provada
                        // do '§'/'¤'. Sacola cheia, o pegar FALHA: o '¢'
                        // FICA no tile (escolha o que deixar — o slot não
                        // estica; ITENS.md §1/§8)
                        if (BAG as usize) < BAG_MAX {
                            BAG += 1;
                            MAP[ni] = T_FLOOR;
                            push_event(EV_RELIC);
                        } else {
                            push_event(EV_BAG_FULL);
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
                            if old != WPN { drop_plant(nx, ny, 0, wpn_group(old)); }
                        }
                    }
                    T_ARMOR => {
                        if let Some((_, g)) = drop_take(nx, ny) {
                            let old = ARM;
                            ARM = drop_arm(g);
                            if old != ARM { drop_plant(nx, ny, 1, arm_group(old)); }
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
        // teto +2 (a régua do PLANO.md) — você não anda calado carregado,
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
                noise(PX, PY, WALK_NOISE + jingle + coat, false, NPC_MAX);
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
