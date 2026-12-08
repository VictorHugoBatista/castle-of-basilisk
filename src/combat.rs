//! O golpe do ladrão (prd-extracao-saqueadores-vida.md fase 2): HP entre humanos, a resolução do
//! swing e as tabelas de arma/armadura (os dados moram em consts.rs). Ela
//! não negocia: o toque e o olhar DELA não leem HP nem absorção
//! (princípio 1 — a morte num toque é identidade, o smoke prova com HP
//! cheio). Fase 3: o swing alcança os saqueadores — e o estilete pela
//! COSTAS mata de uma vez, com o ruído de um passo.

use crate::*;

pub(crate) fn dir_vec(d: u8) -> (i32, i32) {
    match d {
        0 => (0, -1), // cima
        1 => (0, 1),  // baixo
        2 => (-1, 0), // esquerda
        _ => (1, 0),  // direita
    }
}

// O GOLPE (bit 128 do input): consome o tick quando dispara. Um tile na
// direção OLHADA (a tabela de alcance existe para o sabre da fase 3),
// cooldown por arma e TODO golpe é ruído — errar faz o mesmo eco que
// acertar, porque o ruído nasce no braço, não no alvo (princípio 2).
pub(crate) fn player_attack() {
    unsafe {
        let w = WPN as usize;
        ATK_CD = WPN_CD[w];
        let (dx, dy) = dir_vec(PD);
        // o arco: o primeiro obstáculo parado no caminho engole o golpe —
        // parede/grade/porta fechada; o alvo humano (saqueador ou boneco do
        // dev tool) leva o dano da arma
        let mut hit = false;
        let mut backstab = false;
        let mut target: Option<usize> = None;
        for step in 1..=WPN_REACH[w] {
            let tx = PX as i32 + dx * step;
            let ty = PY as i32 + dy * step;
            if tx < 0 || ty < 0 || (tx as usize) >= W() || (ty as usize) >= H() { break; }
            let (tx, ty) = (tx as usize, ty as usize);
            let t = MAP[idx(tx, ty)];
            if t == T_WALL || t == T_PILLAR || t == T_BARS { break; }
            if t == T_DOOR && !door_open(DEPTH as usize, idx(tx, ty)) { break; }
            // saqueador no arco: o corpo para o aço
            let mut npc_hit = false;
            for i in 0..NPC_MAX {
                if npc_on(i) && npc_x(i) == tx && npc_y(i) == ty {
                    npc_hit = true;
                    target = Some(i);
                    break;
                }
            }
            if npc_hit {
                hit = true;
                break;
            }
            if DUMMY_ON && tx == DUMMY_X && ty == DUMMY_Y {
                hit = true;
                DUMMY_HP -= WPN_DMG[w];
                if DUMMY_HP <= 0 {
                    DUMMY_ON = false; // o boneco cai
                    DUMMY_HP = 0;
                }
                break;
            }
            // tile vazio: o aço segue (o sabre alcança 2 — a régua do plano)
        }
        // O GOLPE NAS COSTAS (ITENS.md §2, régua do plano): o NPC carrega
        // direção própria desde a patrulha — golpeado na direção que ELE
        // olha (o aço entra pelas costas), o estilete mata de UMA vez.
        // Dormir aguarda um estado de descanso que nenhum grupo tem ainda;
        // a regra de costas já é testável contra o alvo vivo.
        if let Some(i) = target {
            if WPN == W_STILETTO && PD == npc_dir(i) {
                backstab = true;
                npc_die(i); // uma vez só
            } else {
                hurt_npc(i, WPN_DMG[w], PX, PY);
            }
        }
        // o ruído: por arma, na coordenada do BRAÇO (portas e escombro
        // engolem como qualquer som); errar acorda igual. A costas, o
        // estilete barulha COMO UM PASSO — a régua do plano (ITENS §2)
        let r = if backstab { WALK_NOISE } else { WPN_NOISE[w] };
        if r > 0 { noise(PX, PY, r, false, NPC_MAX); }
        NOISEL = if r >= 10 { 3 } else if r > 0 { 2 } else { 0 };
        push_event(if hit { EV_HIT } else { EV_MISS });
    }
}
