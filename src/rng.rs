//! RNG: xorshift32, seed por andar (SEEDS[FLOORS], definida em pfb_new_game).

use crate::*;

// ================= rng =================

#[inline]
pub(crate) fn rnd() -> u32 {
    unsafe {
        let mut x = R32;
        x ^= x << 13;
        x ^= x >> 17;
        x ^= x << 5;
        R32 = x;
        x
    }
}
#[inline]
pub(crate) fn rndn(n: usize) -> usize {
    if n == 0 { 0 } else { (rnd() as usize) % n }
}

// stream PRÓPRIA do sibilo (mesmo xorshift32, seed no reset_run_state): a
// cadência da fala dela NÃO desgasta o rng do mundo — nenhum sorteio do
// jogo muda por ela sibilar (o antigo Math.random() de browser em game.js
// era invisível ao gate; agora é seedável e testável)
#[inline]
pub(crate) fn rsib() -> u32 {
    unsafe {
        let mut x = R_SIB;
        x ^= x << 13;
        x ^= x >> 17;
        x ^= x << 5;
        R_SIB = x;
        x
    }
}
// stream PRÓPRIA do pulso (mesma seção do rsib): o SEU coração também não
// desgasta o rng do mundo — nenhum sorteio do jogo muda por ele pulsar
#[inline]
pub(crate) fn rheart() -> u32 {
    unsafe {
        let mut x = R_HEART;
        x ^= x << 13;
        x ^= x >> 17;
        x ^= x << 5;
        R_HEART = x;
        x
    }
}
// stream PRÓPRIA dos pensamentos (mesmo xorshift32, seed no reset_run_state):
// a voz da cabeça não desgasta o rng do mundo — nenhum sorteio do jogo
// muda por ele pensar
#[inline]
pub(crate) fn rthink() -> u32 {
    unsafe {
        let mut x = R_THINK;
        x ^= x << 13;
        x ^= x >> 17;
        x ^= x << 5;
        R_THINK = x;
        x
    }
}
#[inline]
pub(crate) fn rthinkn(n: usize) -> usize {
    if n == 0 { 0 } else { (rthink() as usize) % n }
}
pub(crate) fn repick() {
    // garante RNG não-degenerado (evita ciclo zero)
    unsafe {
        if R32 == 0 { R32 = 0x9E3779B9; }
    }
}
