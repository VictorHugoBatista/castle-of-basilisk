//! ABI pública: exports `#[no_mangle] pub extern "C"` + dev tools do smoke.
//! Não quebrar: game.js e o smoke consomem exatamente esta lista.

use crate::*;

#[no_mangle]
pub extern "C" fn pfb_pop_event() -> u32 {
    unsafe {
        if AUD_H != AUD_T {
            let e = AUD[AUD_H];
            AUD_H = (AUD_H + 1) % 16;
            e
        } else {
            0
        }
    }
}

// ================= exports =================

#[no_mangle]
pub extern "C" fn pfb_grid_ptr() -> u32 { unsafe { GRID.as_ptr() as u32 } }

/// tamanho máximo dos buffers de grid/mapa (W_MAX*H_MAX): o JS dimensiona as views
#[no_mangle]
pub extern "C" fn pfb_max_n() -> u32 { N_MAX as u32 }

/// [ch, attr] por célula da barra de UI fabricada (W0 células): dica contextual
#[no_mangle]
pub extern "C" fn pfb_ui_ptr() -> u32 { unsafe { UIROW.as_ptr() as u32 } }

#[no_mangle]
pub extern "C" fn pfb_stats_ptr() -> u32 { unsafe { STATS.as_ptr() as u32 } }

#[no_mangle]
pub extern "C" fn pfb_state() -> u32 { unsafe { STATE as u32 } }

#[no_mangle]
pub extern "C" fn pfb_new_game(seed: u32) {
    // o CAMINHO DIRETO para o jogo (dev tools, smoke e bench): nasce já em
    // ST_PLAY com o loadout fixo de sempre (estilete + roupas de ladrão,
    // sacola vazia). O JOGADOR nasce pela pfb_loadout_open — a tela de
    // seleção da fase 5, onde a estante arma o ladrão.
    unsafe {
        reset_run_state(seed);
        WPN = W_STILETTO;
        ARM = AR_THIEF;
        start_run();
    }
}

/// A tela de LOADOUT (fase 5): reset completo de run pendente (a semente é
/// guardada para o CONFIRMAR semeá-la) e para na tela de seleção, onde a
/// ESTANTE arma o ladrão. O JS chama no "INICIAR" do título e no ENTER das
/// telas de desfecho ("OUTRO DESTINO").
#[no_mangle]
pub extern "C" fn pfb_loadout_open(seed: u32) {
    unsafe {
        reset_run_state(seed);
        // o padrão da tela: o próprio do ladrão (estilete + roupas) e carga
        // zero — quem só confirmar sai igual ao caminho direto
        LO_SEL = 0;
        LO_WPN = W_STILETTO;
        LO_ARM = AR_THIEF;
        LO_BAG = 0;
        STATE = ST_LOADOUT;
        render();
        sync_stats();
    }
}

/// A ESTANTE (fase 5): o JS publica no BOOT o que o localStorage guardou e
/// o RT passa a ser a verdade da sessão (o JS só espelha de volta com
/// pfb_shelf_ptr). `wmask`/`amask`: bit id = peça que
/// a estante fornece (armas 2..5 · armaduras 1..3); `rels`: 8 nibbles com a
/// contagem de relíquias POR ANDAR DE ORIGEM (nibble k = andar k+1, teto 15).
#[no_mangle]
pub extern "C" fn pfb_shelf_set(wmask: u32, amask: u32, rels: u32) {
    unsafe {
        shelf_wmask_set(wmask & 0b111111);
        shelf_amask_set(amask & 0b1111);
        for k in 0..8usize {
            let v = ((rels >> (k * 4)) & 0xF) as u8;
            SHELF[8 + k] = v;
        }
        // a tela de loadout re-enxerga a estante: as escolhas pendentes
        // voltam ao padrão (o ladrão ainda não saiu daqui)
        LO_SEL = 0;
        LO_WPN = W_STILETTO;
        LO_ARM = AR_THIEF;
        LO_BAG = 0;
        if STATE == ST_LOADOUT { render(); }
        sync_stats();
    }
}

/// Espelho da estante para o JS persistir (localStorage): 16 bytes —
/// [0..3] máscara LE das armas · [4..7] das armaduras · [8..15] relíquias
/// por andar de origem (k = andar k+1). O RT é a verdade da sessão; o
/// espelho é o que ele deixa o navegador guardar.
#[no_mangle]
pub extern "C" fn pfb_shelf_ptr() -> u32 { unsafe { SHELF.as_ptr() as u32 } }

/// O CÓDICE (fase 6): o JS publica no BOOT o que o localStorage guardou
/// (bits 1..23 dos textos lidos) e o RT usa o espelho para a tela do título
/// e para não repetir a primeira leitura de uma peça/comum já conhecida.
/// As peças do próprio ladrão (estilete + roupas) entram SEMPRE na máscara:
/// ele nasce com elas, então o códice as conhece desde o boot. A VERDADE
/// entre sessões continua no navegador; o RT é a verdade da sessão (mesma
/// disciplina da estante).
#[no_mangle]
pub extern "C" fn pfb_codex_set(mask: u32) {
    codex_set(mask);
    unsafe {
        // a tela do código re-enxerga o espelho (boot depois do pfb_init)
        if STATE == ST_TITLE || STATE == ST_CODEX { render(); }
    }
    sync_stats();
}

/// Espelho do códice para o JS persistir: bits 1..23 dos textos lidos.
#[no_mangle]
pub extern "C" fn pfb_codex_get() -> u32 { codex_mask() }

/// A coluna de quadros do HUD nasce no RT (ui.rs `hud_boxes`): a derivação —
/// o que o ladrão carrega, o que o códice dele já conhece — é decisão de jogo,
/// e o glue lê o buffer e desenha. Devolve QUANTOS quadros há (HUD_BOXES:
/// 8 slots × 4 bytes = [glifo, kind i8, attr, contador]; layout no state.rs).
#[no_mangle]
pub extern "C" fn pfb_hud_boxes() -> u32 { hud_boxes() as u32 }

#[no_mangle]
pub extern "C" fn pfb_hud_boxes_ptr() -> u32 { unsafe { HUD_BOXES.as_ptr() as u32 } }

#[no_mangle]
pub extern "C" fn pfb_step(input: u32) {
    game_step(input);
}

/// O diferencial de render nasce no Rust (ui.rs: diff_pass no fim de render()):
/// [0] flags (bit0 = repinte integral — câmera/andar/tela mudaram),
/// [1]=camX [2]=camY (canto da janela corrente), [3..227] bitmap de células de
/// TELA mudadas (56×32, bit si; sticky entre acks). O JS lê após os ticks do
/// frame, pinta o marcado (e os attrs animados, que continuam por lá) e
/// confirma com pfb_diff_ack().
#[no_mangle]
pub extern "C" fn pfb_diff_ptr() -> u32 { unsafe { DIFF.as_ptr() as u32 } }

/// Confirmação do consumo do diff: zera flags + bitmap. O próximo render
/// marca de novo o que mudar.
#[no_mangle]
pub extern "C" fn pfb_diff_ack() {
    unsafe {
        DIFF[0] = 0;
        for k in 3..227 { DIFF[k] = 0; }
    }
}

/// Input das telas de menu (titulo, controles e a ESCOLHA DE ANDAR). Bits:
/// 1 UP, 2 DOWN, 4 LEFT, 8 RIGHT, 16 CONFIRMAR (ENTER/ESPACO), 64 VOLTAR (ESC)
/// + 32 B e 512 A do KONAMI. "Iniciar" nao pode ser semeado aqui: publica
/// START_REQ (STATS[13]) e o JS abre o loadout (pfb_loadout_open) com a
/// semente de relogio.
#[no_mangle]
pub extern "C" fn pfb_menu(input: u32) {
    unsafe {
        if STATE == ST_TITLE {
            match input {
                IN_UP => { if MENU_SEL > 0 { MENU_SEL -= 1; } render(); }
                IN_DOWN => { if MENU_SEL < 2 { MENU_SEL += 1; } render(); }
                IN_CONFIRM => {
                    if MENU_SEL == 0 {
                        START_REQ = 1;
                    } else if MENU_SEL == 1 {
                        STATE = ST_CONTROLS;
                        render();
                    } else {
                        // o CODICE: o primeiro texto lido vira o cursor
                        CODE_SEL = codex_first();
                        STATE = ST_CODEX;
                        render();
                    }
                }
                _ => {}
            }
        } else if STATE == ST_CODEX {
            // a memória do ladrão: W/S andam SÓ entre os textos lidos (o
            // cursor dá a volta); ESC volta ao título
            match input {
                IN_UP => { CODE_SEL = codex_step(CODE_SEL, -1); render(); }
                IN_DOWN => { CODE_SEL = codex_step(CODE_SEL, 1); render(); }
                // só ESC: o ENTER que abriu a tela pode repetir, e um
                // toggle title<->CODICE com a tecla presa seria o bug do
                // loadout outra vez
                IN_MENU_BACK => { STATE = ST_TITLE; render(); }
                _ => {}
            }
        } else if STATE == ST_CONTROLS {
            // ---- o KONAMI (↑↑↓↓←→←→B A): o progresso vive em KONAMI_I
            // (zero em pfb_new_game). O passo que AVANCA o código é
            // CONSUMIDO: as setas do código não trocam o esquema de teclas
            // e o B/A não Notam nada — quem não conhece o código digita às
            // cegas. Passo que não casa reseta o rastro e cai no menu
            // normal — com UMA gentileza: o A solto (fora do código)
            // continua alternando o esquema (WASD), como sempre foi
            let step = KONAMI[KONAMI_I.min(KONAMI.len() - 1)];
            if input == step {
                KONAMI_I += 1;
                if KONAMI_I >= KONAMI.len() {
                    KONAMI_I = 0;
                    KONSEL = 0;
                    STATE = ST_SELECT;
                    render();
                    sync_stats();
                    return; // o A final consumido: abre a escolha
                }
                // passo intermediário consumido: sem eco na tela (segredo)
                sync_stats();
                return;
            }
            KONAMI_I = if input == KONAMI[0] { 1 } else { 0 };
            match input {
                IN_LEFT => { SCHEME = 0; }
                IN_RIGHT => { SCHEME = 1; }
                IN_MENU_A => { SCHEME = 0; } // o A solto: "A/D alternam" continua
                IN_CONFIRM | IN_MENU_BACK => { STATE = ST_TITLE; }
                _ => {}
            }
            render();
        } else if STATE == ST_SELECT {
            // escolha de andar: cursor 0..7 (o 8 dá a volta ao 1);
            // CONFIRMAR salta direto para o andar; ESC volta às CONTROLES.
            // D/→ abre o MODO DEBUG (estado 9), já com o andar do cursor.
            match input {
                IN_UP => { KONSEL = (KONSEL + 7) % 8; render(); }
                IN_DOWN => { KONSEL = (KONSEL + 1) % 8; render(); }
                IN_RIGHT => {
                    // a composição começa no padrão do ladrão; o andar é o
                    // que o cursor da lista já apontava (KONSEL)
                    DBG_SEL = 0;
                    DBG_WPN = W_STILETTO;
                    DBG_ARM = AR_THIEF;
                    DBG_BAG = [0; 4];
                    DBG_SHARD = false;
                    DBG_CROWN = false;
                    STATE = ST_DEBUG;
                    render();
                }
                IN_CONFIRM => {
                    // o salto do segredo é uma RUN NOVA: o prologue zera a
                    // sacola/HP/estados da run morta (a morte queima — não
                    // herda), a estante fica (ela é entre runs) e o andar
                    // escolhido nasce com o próprio do ladrão (a tela de
                    // loadout é a única porta que veste a estante)
                    let depth = KONSEL + 1;
                    reset_run_state(R32 | 1);
                    WPN = W_STILETTO;
                    ARM = AR_THIEF;
                    jump_floor(depth);
                }
                IN_MENU_BACK => { STATE = ST_CONTROLS; render(); }
                _ => {}
            }
        } else if STATE == ST_DEBUG {
            // MODO DEBUG: W/S escolhe o campo, A/D muda; ENTER começa a run
            // com a composição livre (sem a estante); ESC volta à lista
            match input {
                IN_UP => { if DBG_SEL > 0 { DBG_SEL -= 1; } render(); }
                IN_DOWN => { if DBG_SEL < 8 { DBG_SEL += 1; } render(); }
                IN_LEFT | IN_MENU_A => { debug_cycle(-1); render(); }
                IN_RIGHT => { debug_cycle(1); render(); }
                IN_CONFIRM => {
                    debug_start(DBG_WPN, DBG_ARM, DBG_BAG, DBG_SHARD, DBG_CROWN, KONSEL + 1, R32 | 1);
                }
                IN_MENU_BACK => { STATE = ST_SELECT; render(); }
                _ => {}
            }
        } else if STATE == ST_LOADOUT {
            // A ESTANTE arma o ladrão (fase 5): W/S navegam os campos, A/D
            // (ou setas) mudam a escolha, ENTER entra no castelo com o
            // loadout escolhido, ESC volta ao título
            match input {
                IN_UP => { if LO_SEL > 0 { LO_SEL -= 1; } render(); }
                IN_DOWN => { if LO_SEL < 2 { LO_SEL += 1; } render(); }
                IN_LEFT | IN_MENU_A => { loadout_cycle(-1); render(); }
                IN_RIGHT => { loadout_cycle(1); render(); }
                IN_CONFIRM => {
                    // o loadout vai para a mão ANTES do térreo nascer: a run
                    // inteira (o jingle da carga inclusive) obedece o que
                    // você decidiu aqui
                    WPN = LO_WPN;
                    ARM = LO_ARM;
                    loadout_take();
                    start_run();
                }
                IN_MENU_BACK => { STATE = ST_TITLE; render(); }
                _ => {}
            }
        } else if STATE == ST_DEAD {
            // a morte da fase 2 não reinicia mais: ENTER volta ao TÍTULO —
            // o loadout e a sacola queimaram; o extraído persiste (a estante
            // da fase 5 o guarda). O JS roteia o ENTER da tela de morte para cá.
            if input & IN_CONFIRM != 0 {
                STATE = ST_TITLE;
                render();
            }
        }
        sync_stats();
    }
}

// ---- dev tools (documentados no README; usados pelo smoke test) ----

/// Renderiza a tela de título. Chamar uma vez após instanciar.
#[no_mangle]
pub extern "C" fn pfb_init() {
    unsafe {
        STATE = ST_TITLE;
        render();
        sync_stats();
    }
}

/// [DEBUG] teleporta o jogador para (px, py) no mapa atual.
#[no_mangle]
pub extern "C" fn pfb_debug_place(px: u32, py: u32) {
    unsafe {
        if (px as usize) < W() && (py as usize) < H() {
            PX = px as usize;
            PY = py as usize;
            MOVED = false;
            compute_fov();
            render();
            sync_stats();
        }
    }
}

/// [DEBUG] reposiciona a besta: os cenários do smoke precisam ser donos da
/// geometria (o palácio do térreo mudou o mapa da seed do gate e testes de
/// IA/medo dependem de onde ELA está, não de onde o sorteio nasceu).
#[no_mangle]
pub extern "C" fn pfb_debug_bas_place(px: u32, py: u32) {
    unsafe {
        if (px as usize) < W() && (py as usize) < H() {
            BX = px as usize;
            BY = py as usize;
            body_pass(); // rastro recomeça encostado na cabeça nova
            compute_fov(); // a névoa que atualiza é a sua visão sobre ELA
            render();
            sync_stats();
        }
    }
}

/// [DEBUG] ponteiro para o array de tiles do andar atual (N bytes).
#[no_mangle]
pub extern "C" fn pfb_debug_map_ptr() -> u32 { unsafe { MAP.as_ptr() as u32 } }

/// [DEBUG] ponteiro do campo de rota atual (DMAP, u16[N]): a distância de
/// ROTA que o jogo usa (origens variam — gen, IA, audição). Inspeção do
/// smoke e das provas de spawn/escada.
#[no_mangle]
pub extern "C" fn pfb_debug_dmap_ptr() -> u32 { unsafe { DMAP.as_ptr() as u32 } }

/// [DEBUG] ponteiro do rastro do corpo: [0] = comprimento; depois pares (x, y),
/// o segmento mais recente (encostado na cabeça) primeiro. Buffer fixo de 49 bytes.
#[no_mangle]
pub extern "C" fn pfb_debug_body_ptr() -> u32 { unsafe { BODYBUF.as_ptr() as u32 } }

/// [DEBUG] ponteiro para o estado da IA: [ROOMT, RTX, RTY, BST, PLOITER,
/// LOITER, RH, EAR_CD, CORR, HB, HI, NH_T, PING_L, PING_T, LX, LY] — usado
/// pelo smoke/trace para depurar a mente da besta. CORR: 0 fora de corredor ·
/// 1 entrada sem testemunha (esconderijo) · 2 entrada vista. HB/HI/NH_T
/// (fase 4): o dono da caça (0 ladrão · 1 saqueador), o NPC caçado e o prazo
/// restante. PING_L/PING_T/LX/LY (fase 7): o frescor do ping do que chia, a
/// cadência até o próximo e a posição exata que ela recebeu.
#[no_mangle]
pub extern "C" fn pfb_debug_ai() -> u32 { unsafe { AI_DBG.as_ptr() as u32 } }

/// [DEBUG] sala que contém o tile (≥ 0) ou -1 se corredor/fora de sala —
/// o smoke precisa achar a fronteira sala→corredor para provar o esconderijo.
#[no_mangle]
pub extern "C" fn pfb_debug_room_of(px: u32, py: u32) -> i32 {
    if (px as usize) >= W() || (py as usize) >= H() { return -1; }
    room_of(px as i32, py as i32)
}

/// [DEBUG] probe de célula: bit0 = caminhável, bit1 = LOS do basilisco até lá,
/// bits 2..7 = distância chebyshev (clamp 63), bit8 = dentro do cone de visão dela
#[no_mangle]
pub extern "C" fn pfb_debug_probe(px: u32, py: u32) -> u32 {
    unsafe {
        if (px as usize) >= W() || (py as usize) >= H() { return 0; }
        let x = px as usize;
        let y = py as usize;
        let walk = walkable(x as i32, y as i32) as u32;
        let l = los(BX, BY, x, y) as u32;
        let d = cheb(BX, BY, x, y).max(0).min(63) as u32;
        let cone = in_cone(x, y) as u32;
        walk | (l << 1) | (d << 2) | (cone << 8)
    }
}

/// [DEBUG] entrega a coroa (dispara a caçada eterna — fase 7: o primeiro
/// ping da posição exata sai na mão, como no achado real).
#[no_mangle]
pub extern "C" fn pfb_debug_give_crown() {
    unsafe {
        CROWN = true;
        PING_T = 0; // o material chia na mão: o ping liga agora
        push_event(EV_CROWN);
        sync_stats();
    }
}

/// [DEBUG] entrega o Fragmento Sombrio (liga o pulso do peito — e, na fase
/// 7, o ping periódico da sua posição para ela; o primeiro sai na mão).
#[no_mangle]
pub extern "C" fn pfb_debug_give_shard() {
    unsafe {
        SHARD = true;
        PING_T = 0; // o material errado chia na mão: o ping liga agora
        push_event(EV_SHARD);
        HEART_T = 0; // o pulso nasce na mão: bate já
        sync_stats();
    }
}

/// [DEBUG] o MODO DEBUG do konami: começa a run com a composição livre.
/// `wpn` 0..5 e `arm` 0..3 (clamp); `rels` guarda quatro contadores de 5
/// bits — bits 0..4 moeda · 5..9 insignia · 10..14 cunha · 15..19 osso
/// (cada um 0..16; a soma respeita BAG_TOTAL, preenchendo na ordem dos
/// tipos); `flags` bit0 fragmento · bit1 coroa; `depth` 1..8 (clamp);
/// `seed` 0 vira 1. A run nasce com DBG_RUN: a estante não é lida nem
/// absorvida no desfecho.
#[no_mangle]
pub extern "C" fn pfb_debug_start(wpn: u32, arm: u32, rels: u32, depth: u32, flags: u32, seed: u32) {
    let bags = [
        (rels & 0x1F) as u8,
        ((rels >> 5) & 0x1F) as u8,
        ((rels >> 10) & 0x1F) as u8,
        ((rels >> 15) & 0x1F) as u8,
    ];
    debug_start(
        wpn.min(5) as u8,
        arm.min(3) as u8,
        bags,
        flags & 1 != 0,
        flags & 2 != 0,
        depth.min(FLOORS as u32) as u8,
        seed,
    );
}

/// [DEBUG] enche a sacola direto (clamp no TETO FÍSICO, BAG_TOTAL) — os
/// cenários do smoke provam o jingle e a sacola cheia sem atravessar o andar
/// inteiro a pé. A origem dos slots que nascem aqui é o andar atual (o
/// absorve da estante não descarta o que o dev tool deu).
#[no_mangle]
pub extern "C" fn pfb_debug_bag(n: u32) {
    unsafe {
        let n = (n as usize).min(BAG_TOTAL);
        BAG = n as u8;
        for k in 0..n {
            if BAG_O[k] == 0 { BAG_O[k] = DEPTH; }
        }
        sync_stats();
    }
}

/// [DEBUG] o boneco de treino: HP cheio no tile dado — o alvo do golpe do
/// smoke até a fase 3 trazer os saqueadores (mesma mecânica de HP/dano).
/// Só aceita tile PISÁVEL e sem item/portal: o boneco é alvo, não parede —
/// num tile sólido ninguém o alcança; em porta/escada/relicário ele trancaria
/// o lugar (o ray do golpe para antes dele, e o pegar/portão nunca acontecem).
#[no_mangle]
pub extern "C" fn pfb_debug_dummy(px: u32, py: u32) {
    unsafe {
        let (x, y) = (px as usize, py as usize);
        if x >= W() || y >= H() { return; }
        match MAP[idx(x, y)] {
            T_FLOOR | T_SHADOW | T_RUBBLE | T_WATER | T_SKULL | T_CORPSE => {
                DUMMY_ON = true;
                DUMMY_X = x;
                DUMMY_Y = y;
                DUMMY_HP = HP_MAX;
                sync_stats();
            }
            _ => {} // tile inválido: ignora (o smoke procura o próprio piso)
        }
    }
}

/// [DEBUG] espelho do boneco: [on, x, y, hp] — inspeção do smoke.
#[no_mangle]
pub extern "C" fn pfb_debug_dummy_ptr() -> u32 { unsafe { DUMMY_DBG.as_ptr() as u32 } }

// ================= fase 3: os saqueadores (dev tools do smoke) =================

/// [DEBUG] nasce um saqueador do grupo dado (0 cova · 1 guarda · 2 devoto ·
/// 3 beira-rio) num tile pisável e livre — os cenários do smoke precisam ser
/// donos da geometria (a hostilidade depende de onde cada um está, não de
/// onde o sorteio de sala nasceu). Devoto de dev tool ganha a oferenda ao
/// lado, como todo devoto vivo.
#[no_mangle]
pub extern "C" fn pfb_debug_npc(g: u32, px: u32, py: u32) {
    unsafe {
        let (x, y) = (px as usize, py as usize);
        if g > 3 || x >= W() || y >= H() { return; }
        match MAP[idx(x, y)] {
            T_FLOOR | T_SHADOW => {}
            _ => { return; } // tile inválido: ignora (o smoke procura o próprio piso)
        }
        if npc_at(x, y) || player_at(x, y) { return; }
        if g == G_DEVOTO as u32 {
            // a procissão de dev tool: um devoto só, com a oferenda dele
            R_NPC = (SEEDS[DEPTH as usize - 1] ^ 0x4E4E4343) | 1;
            for _ in 0..3 { let mut s = R_NPC; npc_roll(&mut s); R_NPC = s; }
            let i = npc_spawn(G_DEVOTO, x, y);
            if let Some(i) = i {
                if let Some((ox, oy)) = free_adjacent(x, y) {
                    MAP[idx(ox, oy)] = T_OFFER;
                    NPCS[np(i) + 20] = ox as u8;
                    NPCS[np(i) + 21] = oy as u8;
                }
            }
            sync_stats();
            return;
        }
        npc_spawn(g as u8, x, y);
        // a GUARDA de dev tool encostada de outra GUARDA nasce DUPLA (o
        // "forma" da canon lê o par; o smoke é dono da geometria)
        if g == G_GUARDA as u32 {
            let mut me = NPC_MAX;
            for k in 0..NPC_MAX {
                if NPCS[np(k)] == 1 && NPCS[np(k) + 2] == x as u8 && NPCS[np(k) + 3] == y as u8 { me = k; break; }
            }
            if me < NPC_MAX {
                'par: for (ddx, ddy) in [(1i32, 0), (-1, 0), (0, 1), (0, -1)] {
                    let nx = x as i32 + ddx;
                    let ny = y as i32 + ddy;
                    if nx < 0 || ny < 0 || nx >= W() as i32 || ny >= H() as i32 { continue; }
                    let (nx, ny) = (nx as usize, ny as usize);
                    for j in 0..NPC_MAX {
                        if NPCS[np(j)] == 1 && NPCS[np(j) + 1] == G_GUARDA && NPCS[np(j) + 14] == 0
                            && NPCS[np(j) + 2] == nx as u8 && NPCS[np(j) + 3] == ny as u8 {
                            NPCS[np(me) + 14] = (j as u8) + 1; // o par: índice+1
                            NPCS[np(j) + 14] = (me as u8) + 1;
                            break 'par;
                        }
                    }
                }
            }
        }
        sync_stats();
    }
}

/// [DEBUG] ponteiro do array de NPCs (stride NP_STRIDE = 24, layout no
/// ARCHITECTURE): inspeção e pan dos sons por grupo no JS.
#[no_mangle]
pub extern "C" fn pfb_debug_npc_ptr() -> u32 { unsafe { NPCS.as_ptr() as u32 } }

/// [DEBUG] limpa a casa inteira (NPCs, drops, corpos e alarme) — o smoke
/// isola um palco de drop/lore sem a procissão atravessando o teste.
#[no_mangle]
pub extern "C" fn pfb_debug_npc_clear() {
    npc_clear();
    render();
    sync_stats();
}

/// [DEBUG] os corpos (¶ saqueável): o render os desenha como OVERLAY do
/// array CORPSES — nunca entram no MAP, então o smoke lê a fonte aqui.
#[no_mangle]
pub extern "C" fn pfb_debug_corpse_ptr() -> u32 { unsafe { CORPSES.as_ptr() as u32 } }

/// [DEBUG] a vida de um NPC (para provar fuga do beira-rio ferido sem
/// atravessar o andar a pé).
#[no_mangle]
pub extern "C" fn pfb_debug_npc_hp(i: u32, hp: u32) {
    unsafe {
        let i = i as usize;
        if i < NPC_MAX && NPCS[np(i)] == 1 {
            // o teto é a vida do GRUPO (NPC_HP), não a do ladrão
            let g = NPCS[np(i) + 1] as usize;
            let max = if g < NPC_HP.len() { NPC_HP[g] as usize } else { HP_MAX as usize };
            NPCS[np(i) + 4] = (hp as usize).min(max) as u8;
            sync_stats();
        }
    }
}

/// [DEBUG] a direção OLHADA de um NPC (0..3) — o golpe nas costas do
/// estilete é geometria, o smoke é dono dela.
#[no_mangle]
pub extern "C" fn pfb_debug_npc_dir(i: u32, d: u32) {
    unsafe {
        let i = i as usize;
        if i < NPC_MAX && NPCS[np(i)] == 1 {
            NPCS[np(i) + 6] = (d as usize).min(3) as u8;
            sync_stats();
        }
    }
}

/// [DEBUG] arma na mão do ladrão (0..5) — prova do atordoamento da clava
/// sem atravessar o andar atrás do drop dela.
#[no_mangle]
pub extern "C" fn pfb_debug_hold(w: u32) {
    unsafe {
        if (w as usize) < WPN_DMG.len() {
            WPN = w as u8;
            sync_stats();
        }
    }
}

/// [DEBUG] armadura vestida (0..3) — a prova do "cede" da couraça sem
/// caçar o corpo da guarda pelo andar.
#[no_mangle]
pub extern "C" fn pfb_debug_wear(a: u32) {
    unsafe {
        if (a as usize) < ARM_ABS.len() {
            ARM = a as u8;
            sync_stats();
        }
    }
}

/// [DEBUG] apaga a semente do achado (SHARD_FLOOR = 0): a varredura do smoke
/// mede o contrato POR ANDAR isoladamente — sem isso a unicidade por run
/// engole os andares seguintes do sweep.
#[no_mangle]
pub extern "C" fn pfb_debug_shard_reset() {
    unsafe {
        SHARD_FLOOR = 0;
    }
}

// ================= fase 6: a rara, o exame e o códice =================

/// [DEBUG] força o plano da rara (andares 0..8; 0 = vazio) — o smoke é dono
/// da geometria e do andar da cena.
#[no_mangle]
pub extern "C" fn pfb_debug_rare_plan(f0: u32, f1: u32) {
    unsafe {
        RARE_FL[0] = if f0 <= FLOORS as u32 { f0 as u8 } else { 0 };
        RARE_FL[1] = if f1 <= FLOORS as u32 { f1 as u8 } else { 0 };
        RARE_TAKEN = 0;
        sync_stats();
    }
}

/// [DEBUG] o plano corrente da rara: [0] = primeiro andar, [1] = segundo
/// (0 = vazio) — o smoke prova o 1-2 por run.
#[no_mangle]
pub extern "C" fn pfb_debug_rare_flags() -> u32 {
    unsafe { (RARE_FL[0] as u32) | ((RARE_FL[1] as u32) << 8) }
}

/// [DEBUG] força o plano dos objetos da queda (andares 0..5; 0 = vazio) —
/// o smoke é dono da geometria e do andar da cena.
#[no_mangle]
pub extern "C" fn pfb_debug_story_plan(f0: u32, f1: u32) {
    unsafe {
        STORY_FL[0] = if f0 <= 5 { f0 as u8 } else { 0 };
        STORY_FL[1] = if f1 <= 5 { f1 as u8 } else { 0 };
        sync_stats();
    }
}

/// [DEBUG] o plano corrente dos objetos da queda: [0] primeiro andar,
/// [1] segundo (0 = vazio) — o smoke prova o 1-2 por run.
#[no_mangle]
pub extern "C" fn pfb_debug_story_flags() -> u32 {
    unsafe { (STORY_FL[0] as u32) | ((STORY_FL[1] as u32) << 8) }
}

/// [DEBUG] põe uma relíquia rara no tile (piso comum), para o exame sem
/// atravessar o andar atrás do spawn.
#[no_mangle]
pub extern "C" fn pfb_debug_rare(px: u32, py: u32) {
    unsafe {
        let (x, y) = (px as usize, py as usize);
        if x >= W() || y >= H() { return; }
        match MAP[idx(x, y)] {
            T_FLOOR | T_SHADOW => {
                MAP[idx(x, y)] = T_RARE;
                render();
                sync_stats();
            }
            _ => {}
        }
    }
}

/// [DEBUG] põe um objeto da queda no tile (a história do andar; o id sai de
/// lore_pill_id(DEPTH)) — o smoke prova o exame sem atravessar o andar.
#[no_mangle]
pub extern "C" fn pfb_debug_pill(px: u32, py: u32) {
    unsafe {
        let (x, y) = (px as usize, py as usize);
        if x >= W() || y >= H() { return; }
        match MAP[idx(x, y)] {
            T_FLOOR | T_SHADOW => {
                MAP[idx(x, y)] = T_PILL;
                render();
                sync_stats();
            }
            _ => {}
        }
    }
}

/// [DEBUG] abre um exame direto pelo id (1..23) — o smoke lê todas as
/// páginas e o códice sem depender do spawn.
#[no_mangle]
pub extern "C" fn pfb_debug_lore(id: u32) {
    if (id as usize) < LORE_COUNT { lore_open(id as u8); }
    render();
    sync_stats();
}

/// [DEBUG] limpa o código e a leitura (o smoke isola os cenários da fase 6;
/// no navegador quem manda é o localStorage).
#[no_mangle]
pub extern "C" fn pfb_debug_codex_clear() {
    unsafe {
        CODEX = 0;
        EXAM_ON = false;
        EXAM_ID = 0;
        EXAM_PG = 0;
        EXAM_T = 0;
        EXAM_Q = [0; 4];
        EXAM_QN = 0;
        RARE_TAKEN = 0;
        CODE_SEL = 0;
        render();
        sync_stats();
    }
}

/// [DEBUG] planta um drop de arma (kind 0) ou armadura (kind 1) do grupo
/// dado num tile de piso — a primeira pega da peça prova a lore da fase 6.
#[no_mangle]
pub extern "C" fn pfb_debug_drop(px: u32, py: u32, kind: u32, g: u32) {
    unsafe {
        let (x, y) = (px as usize, py as usize);
        if kind > 1 || g > 3 || x >= W() || y >= H() { return; }
        match MAP[idx(x, y)] {
            T_FLOOR | T_SHADOW => {
                if npc_at(x, y) || player_at(x, y) { return; }
                drop_plant(x, y, kind as u8, g as u8);
                render();
                sync_stats();
            }
            _ => {}
        }
    }
}

/// [DEBUG] salto de andar (o smoke/bench examina os andares fundos de frente,
/// sem o bot ter de atravessar os sete primeiros): regenera o piso N (1..FLOORS)
/// com a seed que `pfb_new_game` distribui por andar e repõe o jogador na entrada.
#[no_mangle]
pub extern "C" fn pfb_debug_floor(depth: u32) {
    unsafe {
        if depth < 1 || depth > FLOORS as u32 { return; }
        STATE = ST_PLAY;
        enter_floor(depth as u8, EV_DOWN, false);
        compute_fov();
        body_pass();
        render();
        sync_stats();
    }
}

/// [DEBUG] injeta medo (0..100) direto no medidor — os cenários do smoke usam
/// para testar níveis/alucinações/colapso sem esperar exposição orgânica.
#[no_mangle]
pub extern "C" fn pfb_debug_fear(f: u32) {
    unsafe {
        FEAR = (f as i32).min(FEAR_MAX);
        if FEAR > FEAR_PK { FEAR_PK = FEAR; } // injeção também conta pro trauma
        CALM = 0;
        DECAYT = 0;
        if STATE == ST_PLAY {
            compute_fov();
            render();
        }
        sync_stats();
    }
}

/// [DEBUG] ponteiro do estado do FANTASMA: [0]=FEAR, [1]=nível, [2]=fantasmas
/// ativos, [3]=fake B on, [4]=coroa-fantasma on — inspeção do smoke.
#[no_mangle]
pub extern "C" fn pfb_debug_fear_ptr() -> u32 {
    unsafe {
        AI_DBG_FEAR[0] = FEAR.clamp(0, 100) as usize;
        AI_DBG_FEAR[1] = fear_level() as usize;
        AI_DBG_FEAR[2] = PH_ON.iter().filter(|x| **x).count();
        AI_DBG_FEAR[3] = FB_ON as usize;
        AI_DBG_FEAR[4] = PC_ON as usize;
        AI_DBG_FEAR.as_ptr() as u32
    }
}
