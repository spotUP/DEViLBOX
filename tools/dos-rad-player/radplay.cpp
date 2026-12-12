// DEViLBOX DOS player for Reality AdLib Tracker (.rad) tunes.
//
// The replayer is Reality's own public-domain RADPlayer (rad2core.inc, cut from the vendored AdPlug rad2.cpp by
// build.sh, unmodified). This file is only the DOS glue: AdLib port writes, PIT timer, text-mode player screen.
// Built with clang -m16 (real mode, 386+) and linked flat at 100h by link-flat.mjs into public/dos/radplay.com.
//
// The exporter appends to the .COM image: "DBXR" title\0 author\0 message\0 <.rad file bytes>.

#include <stdint.h>

extern "C" void *memset(void *d, int c, __SIZE_TYPE__ n) {
  uint8_t *p = (uint8_t *)d;
  while (n--) *p++ = (uint8_t)c;
  return d;
}
extern "C" void *memcpy(void *d, const void *s, __SIZE_TYPE__ n) {
  uint8_t *p = (uint8_t *)d;
  const uint8_t *q = (const uint8_t *)s;
  while (n--) *p++ = *q++;
  return d;
}

// The player keeps its tick rate in a float only to report it (GetHertz); the DOS glue computes the PIT divisor
// itself, so float maps to int and no FPU or soft-float code is pulled in.
#define float int32_t
#include "rad2core.inc"
#undef float

static RADPlayer player;
#include "dosglue.h"
static void playerTick() { player.Update(); }

extern "C" void radMain() {
  const uint8_t *tune = readTail();
  if (!tune) return;
  // Tick rate straight from the tune header, as RADPlayer::Init reads it: 50 Hz, v2 BPM*2/5 Hz, or slow timer 18.2 Hz.
  uint8_t ver = tune[0x10], flags = tune[0x11];
  divisor = 23864; // 1193182 / 50
  if (ver == 0x21 && (flags & 0x20)) {
    uint16_t bpm = (uint16_t)(tune[0x12] | (tune[0x13] << 8));
    divisor = bpm ? 2982955UL / bpm : 23864;
  }
  if (flags & 0x40) divisor = 65536;

  player.Init(tune, oplWrite, 0);

  runUntilKey(ver == 0x21);
  player.Stop();
  asm volatile("movw $0x0003, %%ax; int $0x10" : : : "ax");
}
