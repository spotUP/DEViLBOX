/*
 * m68k_bus.h - the 68k's plain RAM accesses, inlined into Musashi's instructions
 *
 * m68kcpu.h includes this (M68K_BUS_HEADER, m68kconf_host.h). An access the bus of amiga_host.c would answer from RAM
 * without a hook is done here; the chips, the end of the RAM and the hooked addresses go to its functions as before.
 */
#ifndef M68K_BUS_H
#define M68K_BUS_H
#include "amiga_host.h"

/* The addresses whose 16-bit reads the ram_read16 hook sees, and whether byte writes have a hook (ah_set_hooks). */
extern uint32_t ah_tap_at, ah_tap_size, ah_tap_word;
extern int ah_tap_writes;

static inline unsigned int ah_bus_read8(unsigned int a) {
  return a < AH_RAM_SIZE ? ah_ram[a] : (m68k_read_memory_8)(a);
}
static inline unsigned int ah_bus_read16(unsigned int a) {
  return a < AH_RAM_SIZE - 1 && a - ah_tap_at >= ah_tap_size && a != ah_tap_word ? ah_rd16(a) : (m68k_read_memory_16)(a);
}
static inline unsigned int ah_bus_read32(unsigned int a) {
  /* Both words: the first may lie just before the hooked addresses. ah_tap_word is read as a word. */
  return a < AH_RAM_SIZE - 3 && a - ah_tap_at >= ah_tap_size && a + 2 - ah_tap_at >= ah_tap_size ? ah_rd32(a) : (m68k_read_memory_32)(a);
}
static inline void ah_bus_write8(unsigned int a, unsigned int v) {
  if (a < AH_RAM_SIZE && !ah_tap_writes) ah_ram[a] = (uint8_t)v; else (m68k_write_memory_8)(a, v);
}
static inline void ah_bus_write16(unsigned int a, unsigned int v) {
  if (a < AH_RAM_SIZE - 1) ah_wr16(a, (uint16_t)v); else (m68k_write_memory_16)(a, v);
}
static inline void ah_bus_write32(unsigned int a, unsigned int v) {
  if (a < AH_RAM_SIZE - 3) ah_wr32(a, v); else (m68k_write_memory_32)(a, v);
}
/* Instruction words (M68K_SEPARATE_READS): no hook asks for them. */
static inline unsigned int ah_fetch16(unsigned int a) { return a < AH_RAM_SIZE - 1 ? ah_rd16(a) : (m68k_read_memory_16)(a); }
static inline unsigned int ah_fetch32(unsigned int a) { return a < AH_RAM_SIZE - 3 ? ah_rd32(a) : (m68k_read_memory_32)(a); }
#define m68k_read_immediate_16(A) ah_fetch16(A)
#define m68k_read_immediate_32(A) ah_fetch32(A)
#define m68k_read_pcrelative_8(A) ah_bus_read8(A)
#define m68k_read_pcrelative_16(A) ah_bus_read16(A)
#define m68k_read_pcrelative_32(A) ah_bus_read32(A)
#define m68k_read_memory_8(A) ah_bus_read8(A)
#define m68k_read_memory_16(A) ah_bus_read16(A)
#define m68k_read_memory_32(A) ah_bus_read32(A)
#define m68k_write_memory_8(A, V) ah_bus_write8(A, V)
#define m68k_write_memory_16(A, V) ah_bus_write16(A, V)
#define m68k_write_memory_32(A, V) ah_bus_write32(A, V)
#endif
