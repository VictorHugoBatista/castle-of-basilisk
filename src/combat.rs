//! O golpe do ladrão (PLANO.md fase 2): HP entre humanos, a resolução do
//! swing e as tabelas de arma/armadura (os dados moram em consts.rs). Ela
//! não negocia: o toque e o olhar DELA não leem HP nem absorção
//! (princípio 1 — a morte num toque é identidade, o smoke prova com HP
//! cheio).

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
        // o ruído: por arma, na coordenada do BRAÇO (portas e escombro
        // engolem como qualquer som); errar acorda igual
        let r = WPN_NOISE[w];
        if r > 0 {
            noise(PX, PY, r, false);
        }
        NOISEL = if r >= 10 { 3 } else if r > 0 { 2 } else { 0 };
        // o arco: o primeiro obstáculo parado no caminho engole o golpe —
        // parede/grade/porta fechada; o alvo humano (o boneco do dev tool
        // hoje) leva o dano da arma
        let mut hit = false;
        for step in 1..=WPN_REACH[w] {
            let tx = PX as i32 + dx * step;
            let ty = PY as i32 + dy * step;
            if tx < 0 || ty < 0 || (tx as usize) >= W() || (ty as usize) >= H() { break; }
            let (tx, ty) = (tx as usize, ty as usize);
            let t = MAP[idx(tx, ty)];
            if t == T_WALL || t == T_PILLAR || t == T_BARS { break; }
            if t == T_DOOR && !door_open(DEPTH as usize, idx(tx, ty)) { break; }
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
        // o golpe nas costas/dormindo do estilete (mata de uma vez, ruído
        // de passo) entra com corpos reais na fase 3 — hoje nada dorme
        push_event(if hit { EV_HIT } else { EV_MISS });
    }
}
