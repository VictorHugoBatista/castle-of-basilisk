//! A besta: rastro do corpo, movimento (anti-ping-pong), cone de visão,
//! turnos de IA, ruído por rota (portas importam) e escombro.

use crate::*;

// ================= basilisco =================

// grava a posição que a cabeça ACABOU de deixar: o corpo avança com ela
pub(crate) fn body_push(x: u8, y: u8) {
    unsafe {
        let n = if BODYBUF[0] < BODY_MAX as u8 { BODYBUF[0] + 1 } else { BODY_MAX as u8 };
        for k in (1..n as usize).rev() {
            BODYBUF[k * 2 + 1] = BODYBUF[(k - 1) * 2 + 1];
            BODYBUF[k * 2 + 2] = BODYBUF[(k - 1) * 2 + 2];
        }
        BODYBUF[1] = x;
        BODYBUF[2] = y;
        BODYBUF[0] = n;
    }
}

// depois do FOV: conta segmentos visíveis, dispara o vislumbre e publica em STATS[9]
pub(crate) fn body_pass() {
    unsafe {
        let len = BODYBUF[0] as usize;
        let mut vis: u8 = 0;
        let mut best: (i32, i32, i32) = (i32::MAX, 0, 0); // dist, x, y
        for k in 0..len {
            let sx = BODYBUF[k * 2 + 1] as usize;
            let sy = BODYBUF[k * 2 + 2] as usize;
            if VIS[idx(sx, sy)] != 1 { continue; }
            let d = cheb(sx, sy, PX, PY);
            if d > 14 { continue; }
            vis += 1;
            if d < best.0 { best = (d, sx as i32, sy as i32); }
        }
        if EV_CD > 0 { EV_CD -= 1; }
        if vis > 0 && EV_CD == 0 {
            let dx = best.1 - PX as i32;
            let ev = if dx <= -2 { EV_BODY_L } else if dx >= 2 { EV_BODY_R } else { EV_BODY };
            push_event(ev);
            EV_CD = 10;
        }
        STATS[9] = vis;
    }
}

#[inline]
pub(crate) fn cheb(ax: usize, ay: usize, bx: usize, by: usize) -> i32 {
    let dx = (ax as i32 - bx as i32).abs();
    let dy = (ay as i32 - by as i32).abs();
    if dx > dy { dx } else { dy }
}

// cone de visão dela: ~120° no rumo do último passo. Nas costas é quase cega
// (a raspa dos olhos: d <= 2). É o que cria flancos e atravessadas dramáticas.
#[inline]
pub(crate) fn in_cone(px: usize, py: usize) -> bool {
    let (bx, by) = unsafe { (BX as i32, BY as i32) };
    let dx = px as i32 - bx;
    let dy = py as i32 - by;
    const DIRV: [(i32, i32); 4] = [(0, -1), (0, 1), (-1, 0), (1, 0)];
    let (hx, hy) = DIRV[unsafe { LD }];
    if hx == 0 {
        dy * hy >= 0 && dx.abs() <= dy.abs() + 1
    } else {
        dx * hx >= 0 && dy.abs() <= dx.abs() + 1
    }
}

// move o basilisco um passo na direção do alvo; abre portas no caminho.
// Rota de ELA: BFS evitando escombros (entra só na janela de prova fresca).
// anti_back: na patrulha ela NÃO re-entra a célula que acabou de deixar —
// mata o ping-pong de corredor; em beco sem outra saída, o BFS original vence.
pub(crate) fn bas_step_to(tx: usize, ty: usize) { bas_move(tx, ty, false); }
pub(crate) fn bas_step_patrol(tx: usize, ty: usize) { bas_move(tx, ty, true); }

pub(crate) fn bas_move(tx: usize, ty: usize, anti_back: bool) {
    bfs_impl(tx, ty, false);
    unsafe {
        // nota: se ELA está parada dentro do escombro, o DMAP ali é 0xFFFF —
        // ainda assim o vizinho com menor distância (a boca) guia a saída.
        let cx = BX; let cy = BY;
        let mut best: (u16, i32, i32) = (0xFFFF, 0, 0);
        let mut alt: (u16, i32, i32) = (0xFFFF, 0, 0);
        for (nx, ny) in [(cx + 1, cy), (cx.wrapping_sub(1), cy), (cx, cy + 1), (cx, cy.wrapping_sub(1))] {
            if nx >= W() || ny >= H() { continue; }
            let d = DMAP[idx(nx, ny)];
            if d < best.0 {
                alt = best;
                best = (d, nx as i32, ny as i32);
            } else if d < alt.0 {
                alt = (d, nx as i32, ny as i32);
            }
        }
        if best.0 == 0xFFFF { return; }
        // anti-retrocesso: se o melhor passo é a célula anterior e existe
        // alternativa (mesmo mais longa), prefere a alternativa
        if anti_back {
            let (px, py) = (BODYBUF[1] as i32, BODYBUF[2] as i32);
            if alt.0 != 0xFFFF && best.1 == px && best.2 == py {
                best = alt;
            }
        }
        let nx = best.1 as usize;
        let ny = best.2 as usize;
        let ni = idx(nx, ny);
        let t = tile_at(nx, ny);
        if t == T_DOOR && !door_open(DEPTH as usize, ni) {
            // ela arranha a porta fechada — barulho alto
            set_door(DEPTH as usize, ni);
            push_event(EV_DOOR_B);
            return; // gastou o passo abrindo
        }
        let (ox, oy) = (BX as u8, BY as u8);
        BX = nx;
        BY = ny;
        body_push(ox, oy);
    }
}

// patrulha por salas (pick_next_room + room_target) substituiu o passeio
// random-walk antigo. EV_DOOR_B continua existindo: ela ainda arromba portas
// via bas_step_to no caminho de qualquer rota.

// sorteia o próximo ponto da farejada DENTRO da sala: caminhável e DELIBERADAMENTE
// longe da cabeça (>= 4) — a varredura de verdade, sem micro-passeio aleatório.
// Fallback: recolhe o alvo da sala (raramente: sala pequena demais).
pub(crate) fn pick_loiter_point() {
    unsafe {
        if ROOMT < RN {
            let (x0, y0, x1, y1) = (rget(ROOMT, 0), rget(ROOMT, 1), rget(ROOMT, 2), rget(ROOMT, 3));
            let mut bx = RTX;
            let mut by = RTY;
            for _ in 0..12 {
                let x = (x0 + rndn((x1 - x0 + 1) as usize) as i32) as usize;
                let y = (y0 + rndn((y1 - y0 + 1) as usize) as i32) as usize;
                if !walkable(x as i32, y as i32) { continue; }
                if cheb(x, y, BX, BY) < 4 { continue; }
                bx = x;
                by = y;
                break;
            }
            LOX = bx;
            LOY = by;
        }
    }
}

// ================= fase 7: o ping do que chia =================

// Carregar o fragmento (ou a coroa) entrega a SUA posição exata a ela em
// pulsos. O ping LIGA no achado (PING_T 0), fica fresco PING_LIFE ticks e
// expira — a cadência é do material: a coroa pinga no DOBRO do fragmento
// (o topo do custo). O evento 38 é o chiado do metal para o jogador; o
// coração acelera no mesmo tick (heart_tick lê PING_L). A ENTREGA da
// posição é da percepção logo abaixo (`smell`): este relógio só decide
// QUANDO o material chia e por quanto tempo a posição fica fresca.
pub(crate) fn ping_tick() {
    unsafe {
        if !SHARD && !CROWN {
            PING_T = 0;
            PING_L = 0;
            return;
        }
        if PING_L > 0 { PING_L -= 1; }
        if PING_T > 0 {
            PING_T -= 1;
            if PING_T > 0 { return; }
        }
        PING_L = PING_LIFE;
        PING_T = if CROWN { PING_EVERY_CROWN } else { PING_EVERY };
        HEART_T = 0; // o peito acelera junto com o próprio traidor
        push_event(EV_PING);
    }
}

pub(crate) fn basilisk_turn() {
    unsafe {
        BTICK += 1;
        ping_tick(); // fase 7: o ping do que chia (antes da percepção: o frescor deste tick conta)
        if RH > 0 { RH -= 1; }
        if EAR_CD > 0 { EAR_CD -= 1; }
        // o prazo da caça de NPC (fase 4): o relógio é do TICK, não do passo
        // dela (a régua do plano: ~60 ticks sem som do dono e ela desiste)
        if BST == B_HUNT && HB == 1 && NH_T > 0 { NH_T -= 1; }

        // preso dentro do escombro com a prova escoando? sai pela boca (não
        // pode seguir BFS: a própria rota dela agora bloqueia escombro)
        if tile_at(BX, BY) == T_RUBBLE && !(BST == B_HUNT && RH > 0) {
            step_out_of_rubble();
            return;
        }

        // ---- percepção ----
        // segurar a coroa é um farol — mas imóvel na sombra/escombro, ela só
        // sente o cheiro FRACO e persegue onde você ESTAVA. Esconder salva.
        let ptile = tile_at(PX, PY);
        let hidden = CROWN && (ptile == T_SHADOW || ptile == T_RUBBLE) && !MOVED;
        let d = cheb(BX, BY, PX, PY);
        let sr = sight_range();
        // o OLHO: raspa (colada, d<=2) ou cone + LOS dentro do alcance — a
        // MESMA visão que alimenta o olhar mortal lá embaixo. CORR==1 (entrou
        // no corredor sem testemunha): a escuridão de lá engole o olho — sem
        // raspa, sem cone, sem vislumbre; só o toque e o barulho entregam.
        let eyes = CORR != 1 && !hidden
            && (d <= 2 || (d <= sr && los(BX, BY, PX, PY) && in_cone(PX, PY)));
        // o CHEIRO: o ping do que chia denuncia sua posição real (sem precisar
        // de LOS) — mas não é olho: no corredor escondido ela CAÇA o cheiro
        // até o toque; o olhar continua morto (o gate da morte usa `eyes`).
        // FASE 7: o cheiro agora vem em PULSOS (PING_L), não contínuo. O
        // fragmento é o material ERRADO e chia onde está (a sombra não o
        // cala); a coroa respeita o esconderijo de sempre (imóvel na
        // sombra/escombro = o farol se apaga e ela persegue onde você ESTAVA)
        let smell = PING_L > 0 && (SHARD || (CROWN && !hidden));
        let sees = eyes || smell;
        SEEN_LAST = eyes; // o olho deste tick: a prova de entrada do próximo passo
        if sees {
            if ptile == T_RUBBLE {
                // te viu ENTRAR / ESTAR nos escombros: prova fresca de beco
                RH = RUB_EVIDENCE;
            }
            if BST != B_HUNT {
                push_event(EV_STINGER);
                // ELA TE VIU: pico de pânico imediato — o susto de lock visual
                // (com o freio: a 86+ o spike rende +4 — o terror do lock não
                // é atalho instantâneo para o COLAPSO)
                FEAR += fear_absorb(FEAR_GAIN_SPOTTED);
                if FEAR > FEAR_PK { FEAR_PK = FEAR; } // o pico marca o trauma
                CALM = 0;
            }
            BST = B_HUNT;
            HB = 0; // o olho funda a caça do LADRÃO (o dono de sempre) — e o
                    // HN 0 abre a histerese: qualquer briga da casa mais alta
                    // que um passo rouba a caça (a janela real de passagem)
            HN = 0;
            LX = PX;
            LY = PY;
        }

        // ---- decisão + movimento ----
        if CFREEZE > 0 {
            CFREEZE -= 1;
            return; // o grito da coroa roubada: ela foca e recomeça
        }
        let speed = if BST == B_HUNT {
            // caça: a cada tema insere o próprio toque; com a coroa ela é
            // mais lenta (fôlego e fúria em conflito); na água vai a 1/1
            let h = speed_hunt();
            if CROWN { speed_now(h) + 1 } else { speed_now(h) }
        } else if BST == B_INVEST { speed_now(speed_invest()) } else { speed_now(speed_patrol()) };
        if BTICK % speed == 0 {
            match BST {
                B_HUNT => {
                    if HB == 1 {
                        // ---- fase 4: caça de NPC ----
                        // dono morto (o toque dela), prazo estourado ou rastro
                        // alcançado sem eco novo: a farejada fica no lugar e
                        // depois ela volta ao ofício
                        let j = HI;
                        let vivo = j < NPC_MAX && NPCS[np(j)] == 1;
                        let at_lk = BX == LX && BY == LY;
                        if !vivo || NH_T <= 0 || at_lk {
                            BST = B_INVEST;
                            NX = LX;
                            NY = LY;
                            LOITER = 10;
                            HB = 0;
                            push_event(EV_LOST);
                        } else {
                            bas_step_to(LX, LY);
                        }
                    } else {
                        let at_lk = BX == LX && BY == LY;
                        // perde a caça: chegou na última posição conhecida e não
                        // sente nada. FASE 7: com o ping, a posição pode
                        // envelhecer entre os pulsos — a coroa também solta o
                        // rastro ao chegar (o próximo ping re-acende; a caçada
                        // é eterna, o GPS é que virou pulso)
                        let lost_track = at_lk && !sees;
                        if lost_track {
                            BST = B_INVEST;
                            NX = LX;
                            NY = LY;
                            LOITER = if CROWN { 14 } else { 10 };
                            push_event(EV_LOST);
                        } else {
                            bas_step_to(LX, LY);
                        }
                    }
                }
                B_INVEST => {
                    if INV_T > 0 { INV_T -= 1; }
                    if INV_T <= 0 {
                        // o prazo: a farejada que não CHEGA (região atrás de
                        // escombro — o BFS dela não atravessa) vira patrulha;
                        // sem isso ela caça fantasma pelo andar inteiro
                        BST = B_PATROL;
                        PLOITER = 0;
                        EAR_CD = ear_cool();
                        pick_next_room();
                    } else if BX == NX && BY == NY {
                        LOITER -= 1;
                        if LOITER <= 0 {
                            // acabou a farejada: vira as costas para uma sala
                            // DELIBERADAMENTE longe de você, e se acalma
                            BST = B_PATROL;
                            PLOITER = 0;
                            EAR_CD = ear_cool();
                            pick_next_room();
                        }
                    } else {
                        bas_step_to(NX, NY);
                    }
                }
                _ => {
                    // patrulha por salas: roteiriza, chega, fareja, e escolhe
                    // a próxima DELIBERADAMENTE longe de você
                    let at_target = BX == RTX && BY == RTY;
                    if at_target || PLOITER > 0 {
                        if PLOITER <= 0 {
                            // farejada LONGA: ela domina a sala por uns bons ticks
                            // (é a sala DELE — corredores são só o caminho FOFO).
                            // Sweep por pontos: prime o ponto longe, caminha nele,
                            // outro, outro — senhorio percorrendo o authDomain.
                            PLOITER = 10 + rndn(14) as i32;
                            pick_loiter_point();
                        } else {
                            PLOITER -= 1;
                            // vai até o ponto da farejada; chegou: varre outro canto
                            if BX != LOX || BY != LOY {
                                bas_step_patrol(LOX, LOY);
                            } else {
                                pick_loiter_point();
                            }
                        }
                        if PLOITER <= 0 {
                            if rnd() % 4 == 0 {
                                // às vezes fica mesma sala (re-materializa alvo)
                                let (tx, ty) = room_target(ROOMT);
                                RTX = tx; RTY = ty;
                            } else {
                                pick_next_room();
                            }
                        }
                        if rnd() % hiss_mod() == 0 { push_event(EV_HISS); }
                    } else if rndn(9) == 0 {
                        // rota impossível (mapa mudou?): troca de sala
                        pick_next_room();
                    } else {
                        bas_step_patrol(RTX, RTY);
                    }
                }
            }
        }

        // ---- morte ----
        let d2 = cheb(BX, BY, PX, PY);
        // toque: o corpo não negocia — a escuridão do corredor não desvia de
        // escama: ela EM CIMA de você é encontro físico, dentro ou fora dele
        if d2 <= 1 {
            death(2);
        } else if eyes && GRACE <= 0 && d2 <= gaze_r() && los(BX, BY, PX, PY) {
            // o olhar mata o que ela viu no INÍCIO do tick (eyes: raspa/cone/
            // LOS/alcance + hidden + CORR!=1) E ainda vê depois do passo dela:
            // o recheck de LOS pós-passo é do master (`have_los &&` era conjunção
            // dura — nem a raspa d<=2 matava sem LOS; sem ele o eyes puro matava
            // atrás de pilar e na quina onde o próprio passo quebrou a visão).
            // O que caiu fora é o LOS bruto de quem o modelo já considerava
            // invisível (sombra parada a 3-4; corredor entrado sem testemunha).
            death(1);
        }

        // ---- fase 4: o toque dela na casa (canon SAQUEADORES §3) ----
        // Ela mata NPC NUM TOQUE (HP nenhum negocia com ela — princípio 1),
        // em caça e farejada: o passo do OFÍCIO na patrulha é cenário de gente
        // que vive no mesmo castelo há um século (a casa sobrevive à ronda).
        // O alvo da caça primeiro; encostou em outro, o outro também não é
        // poupado. O devoto ajoelhado morre em assentamento (groups.rs)
        if STATE == ST_PLAY && BST != B_PATROL {
            let mut vitima: Option<usize> = None;
            if HB == 1 && HI < NPC_MAX && NPCS[np(HI)] == 1
                && cheb(BX, BY, npc_x(HI), npc_y(HI)) <= 1 {
                vitima = Some(HI);
            }
            if vitima.is_none() {
                for j in 0..NPC_MAX {
                    if NPCS[np(j)] == 1 && cheb(BX, BY, npc_x(j), npc_y(j)) <= 1 {
                        vitima = Some(j);
                        break;
                    }
                }
            }
            if let Some(j) = vitima { bas_kill_npc(j); }
        }
    }
}

// única saída de um beco: para o tile vizinho que não é escombro (a boca)
pub(crate) fn step_out_of_rubble() {
    unsafe {
        for (dx, dy) in [(1i32, 0), (-1, 0), (0, 1), (0, -1)] {
            let nx = BX as i32 + dx;
            let ny = BY as i32 + dy;
            if nx >= 0 && ny >= 0 && (nx as usize) < W() && (ny as usize) < H() {
                if walkable(nx, ny) && MAP[idx(nx as usize, ny as usize)] != T_RUBBLE {
                    let (ox, oy) = (BX as u8, BY as u8);
                    BX = nx as usize;
                    BY = ny as usize;
                    body_push(ox, oy);
                    return;
                }
            }
        }
    }
}


// o som nasce em (x,y) com alcance r e um DONO (src: NPC_MAX = o ladrão;
// senão o índice do NPC que o fez). Sobrevive a portas fechadas (penalidade
// por porta) e ao escombro; ruído CURTO entrega só a REGIÃO (centro da sala
// mais próxima) — nunca mais um GPS tile-a-tile. Ruído ALTO é coordenada
// exata. A casa habitada ouve TODA fonte (npc_hear_all, dentro do MESMO
// campo de BFS); a FASE 4 fecha o gate: ela lê o DONO do som mais alto do
// andar, seja ele quem for (o bloco do dono abaixo — histerese +3, prazo ~60)
pub(crate) fn noise(x: usize, y: usize, r: i32, loud: bool, src: usize) {
    unsafe {
        // distância de rota (não chebyshev): paredes importam. Uma BFS só
        // serve os ouvidos dela e os de todo o andar
        bfs_impl(x, y, true);
        let dist = DMAP[idx(BX, BY)] as i32;
        // o custo do LADRÃO é o dela: as portas ENTRE ELA E A FONTE descontam
        // o raio DELE; cada ouvinte desconta o próprio trecho (a casa habitada
        // não herda o silêncio das portas que escondem ELA). O raio que sai
        // para a casa é o da FONTE: o escombro da fonte abafa, portas do
        // ouvinte descontam com ele
        let mufa = if tile_at(x, y) == T_RUBBLE { RUB_PENALTY } else { 0 };
        let eff = r - DOOR_PENALTY * doors_on_line(BX, BY, x, y) - mufa;
        // a casa habitada ouve SEMPRE (ela caçando ou não)
        npc_hear_all(x, y, r - mufa, loud, src);
        // ---- fase 4: ELA LÊ O DONO DO RUÍDO (canon SAQUEADORES §3) ----
        // O passo do ofício é cenário (nenhum noise() de patrulha chega aqui);
        // a BRIGA é convite: som forte aponta o dono — briga, grito, baque —
        // e a caça vira DELE, o dono do som mais alto do andar, seja quem for.
        // Trocar de dono exige um ruído claramente maior (histerese +3); o
        // MESMO dono renova o rastro e o prazo. Ruído de dono morto (o baque
        // do corpo caído) rende só a farejada do lugar: cadáver não se caça
        if src != NPC_MAX {
            let strong = loud || eff >= 10;
            if dist < 0x7FFF && eff > 0 && dist <= eff && strong {
                let vivo = NPCS[np(src)] == 1;
                if BST == B_HUNT && HB == 1 && HI == src {
                    // o mesmo dono: o rastro segue o som dele e o prazo renova
                    LX = x;
                    LY = y;
                    NH_T = BAS_NPC_HUNT_T;
                    if r > HN { HN = r; }
                } else if vivo && (BST != B_HUNT || r > HN + BAS_HYST) {
                    // o dono do maior ruído: a caça dele (nova, ou claramente
                    // mais alta que a atual — a régua do plano)
                    if BST != B_HUNT { push_event(EV_ALERT); }
                    BST = B_HUNT;
                    HB = 1;
                    HI = src;
                    LX = x;
                    LY = y;
                    HN = r;
                    NH_T = BAS_NPC_HUNT_T;
                } else if !vivo && BST != B_HUNT {
                    // o baque: farejada do lugar (ela chega, fareja, volta).
                    // Cadáver não se caça — e uma caça EM CURSO não se
                    // distrai com o corpo: quem ela caça é o brigão vivo
                    push_event(EV_ALERT);
                    BST = B_INVEST;
                    NX = x;
                    NY = y;
                    LOITER = 12;
                    INV_T = 60;
                    HB = 0;
                }
            }
            return; // ruído de NPC nunca despacha a caça DO LADRÃO (o bloco de cima decide)
        }
        if BST == B_HUNT { return; }
        if dist >= 0x7FFF { return; } // inalcançável: não se ouve
        if eff <= 0 || dist > eff { return; } // não chegou até ela
        let strong = loud || eff >= 10;
        // ela está se recompondo de uma farejada recente: passa por cima de
        // passadas fracas — é o que impede "ela colada em você eternamente"
        if EAR_CD > 0 && !strong { return; }
        if strong {
            NX = x;
            NY = y;
        } else {
            // barulho curto: ela só localiza a VIZINHANÇA do som. Em CORREDOR
            // (fora de sala) a vizinhança é a BOCA: o tile caminhável da sala
            // mais próxima — o mínimo do DMAP no interior dela (a rota por
            // onde o som entrou). O corredor escondido não vira GPS por um
            // passo manso: ela investiga a entrada, não o seu tile exato.
            let pr = room_of(x as i32, y as i32);
            if pr >= 0 {
                // o centro da sala pode ser PILAR (a colunata do palácio):
                // farejada de tile inalcançável NUNCA expira (ela para no
                // vizinho e nunca "chega" — a caça fantasma prende o andar).
                // A região é um tile ANDÁVEL: o mais perto de ela na sala
                let (cx, cy) = rcenter(pr as usize);
                if walkable(cx, cy) && DMAP[idx(cx as usize, cy as usize)] != 0xFFFF {
                    NX = cx as usize;
                    NY = cy as usize;
                } else {
                    let (mut bdm, mut bx, mut by) = (0xFFFFu16, x as i32, y as i32);
                    let (x0, x1) = (rget(pr as usize, 0), rget(pr as usize, 2));
                    let mut yy = rget(pr as usize, 1);
                    let y1 = rget(pr as usize, 3);
                    while yy <= y1 {
                        let mut xx = x0;
                        while xx <= x1 {
                            let di = idx(xx as usize, yy as usize);
                            if walkable(xx, yy) && DMAP[di] < bdm {
                                bdm = DMAP[di];
                                bx = xx;
                                by = yy;
                            }
                            xx += 1;
                        }
                        yy += 1;
                    }
                    NX = bx as usize;
                    NY = by as usize;
                }
            } else {
                let (mut bd, mut br) = (i32::MAX, -1i32);
                for r in 0..RN {
                    let (cx, cy) = rcenter(r);
                    let dd = (cx - x as i32).abs() + (cy - y as i32).abs();
                    if dd < bd { bd = dd; br = r as i32; }
                }
                if br < 0 {
                    NX = x; // andar sem salas registradas: só resta o exato
                    NY = y;
                } else {
                    let (mut bdm, mut bx, mut by) = (0xFFFFu16, x as i32, y as i32);
                    let (x0, x1) = (rget(br as usize, 0), rget(br as usize, 2));
                    let mut yy = rget(br as usize, 1);
                    let y1 = rget(br as usize, 3);
                    while yy <= y1 {
                        let mut xx = x0;
                        while xx <= x1 {
                            let di = idx(xx as usize, yy as usize);
                            if walkable(xx, yy) && DMAP[di] < bdm {
                                bdm = DMAP[di];
                                bx = xx;
                                by = yy;
                            }
                            xx += 1;
                        }
                        yy += 1;
                    }
                    NX = bx as usize;
                    NY = by as usize;
                }
            }
        }
        if BST != B_INVEST { push_event(EV_ALERT); }
        BST = B_INVEST;
        LOITER = if strong { 12 } else { 8 };
        INV_T = 60; // a régua do plano: a farejada expira sem chegar
    }
}

// portas fechadas na linha reta entre a ela e a fonte (max 2): aproximação
// barata de "quantas paredes engolem este som"
pub(crate) fn doors_on_line(x0: usize, y0: usize, x1: usize, y1: usize) -> i32 {
    let (mut x, mut y) = (x0 as i32, y0 as i32);
    let (tx, ty) = (x1 as i32, y1 as i32);
    let dx = (tx - x).abs();
    let dy = (ty - y).abs();
    let sx: i32 = if tx >= x { 1 } else { -1 };
    let sy: i32 = if ty >= y { 1 } else { -1 };
    let mut err = dx - dy;
    let mut n = 0i32;
    let mut guard = 0i32;
    loop {
        guard += 1;
        if guard > 80 { break; }
        if x == tx && y == ty { break; }
        let e2 = 2 * err;
        if e2 > -dy { err -= dy; x += sx; }
        if e2 < dx { err += dx; y += sy; }
        if x == tx && y == ty { break; }
        let t = tile_at(x as usize, y as usize);
        if unsafe { door_open(DEPTH as usize, idx(x as usize, y as usize)) } == false && (t == T_DOOR) {
            n += 1;
        }
        if t == T_WALL || t == T_PILLAR { break; }
        if n >= 2 { break; }
    }
    n
}

// ================= sibilo próximo =================

// A fala dela num raio de PERTO: decisão INTEIRA no RT, som no JS (EV_SIBILO
// = evento 22: volume/pan/brilho derivam da proximidade lá). Antes isto era
// relógio de rAF + Math.random() de browser em web/game.js; agora a cadência
// nasce em consts.rs e a sorte no stream própria (rsib). O silêncio dela é
// DE PROPÓSITO: ~1 sopro em 3 não sai (fora da caça com coroa — quando te
// quer, ela nunca para). O gap engole a régua inteira: você desconfiou que
// ela passou, e o silêncio não te responde.
pub(crate) fn sibilo_tick() {
    unsafe {
        let d = cheb(BX, BY, PX, PY);
        // raio de PERTO: acima de SIB_R o sopro não te alcança — som nenhum
        // dela. Sem reset do timer: cruzar o raio dispara o sopro na hora.
        if d > SIB_R { return; }
        let (base, dtile) = if CROWN {
            (SIB_CROWN_MS, SIB_CROWN_D_MS)
        } else {
            (SIB_PATROL_MS, SIB_PATROL_D_MS)
        };
        let mut ms = (base + d * dtile).clamp(SIB_MIN_MS, SIB_MAX_MS);
        // o medo aperta o sopro que já está no ar — mas só se ela está ali mesmo
        let fl = fear_level() as i32;
        if fl > 0 { ms = (ms - fl * TICK_MS).max(SIB_FLOOR_MS); }
        let per = ms / TICK_MS;
        if TICK - SIB_T < per { return; }
        SIB_T = TICK;
        if !CROWN && rsib() % 100 < SIB_GAP_PCT { return; } // o silêncio dela é de propósito
        push_event(EV_SIBILO);
    }
}
