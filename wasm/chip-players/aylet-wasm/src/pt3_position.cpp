/*
 * pt3_position.cpp - where the PT3 player of our own .ay wrapper is (pt3-wasm writes the wrapper around a .pt3).
 *
 * The player (public/zx/pt3player.asm) keeps a pointer into the position list and, per channel, one into the pattern,
 * but no row number. A frame plays a row when its delay counter runs out; that row is the first of a position when
 * channel A's pattern pointer stands on the end mark, else the next one. Both are read from the player's own memory.
 * Tunes with another player have it at other addresses: they report no position.
 */
#include <cstring>
#include "../../../../pt3-wasm/src/pt3_ay_player.h"

extern "C" {
extern unsigned char mem[64 * 1024];

static int g_row = -1;      /* row last played, -1 = none yet, -2 = not our player */
static bool g_plays_row, g_new_position;

static int word(int at) { return mem[at] | mem[at + 1] << 8; }
/* PT3 position list: 201 bytes into the module; the pointer stands one before it until the first row. */
static int order(void) { return word(kPt3AyCrPsPtr) - (kPt3AyModule + 201); }

void pt3_position_load(void) {
  g_row = std::memcmp(mem + kPt3AyLoad, kPt3AyPlayer, sizeof kPt3AyPlayer) == 0 ? -1 : -2;
}

void pt3_position_before_frame(void) {
  g_plays_row = mem[kPt3AyDelyCnt] == 1;
  g_new_position = mem[kPt3AyNtSkCnA] == 1 && mem[word(kPt3AyAdInPtA)] == 0;
}

void pt3_position_after_frame(void) {
  if (g_row == -2) return;
  if (g_row == -1) { if (order() == 0) g_row = 0; }
  else if (g_plays_row) g_row = g_new_position ? 0 : g_row + 1;
}

/* order << 8 | row, or -1 */
int pt3_position(void) { return g_row < 0 ? -1 : order() << 8 | g_row; }
}
