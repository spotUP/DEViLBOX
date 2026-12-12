// DEViLBOX MSX player for Reality AdLib Tracker (.rad) tunes on a Moonsound (OPL4; its FM part is an OPL3).
//
// The replayer is Reality's own public-domain RADPlayer, cut from the vendored AdPlug rad2.cpp by build.sh and
// turned into C by to-c.mjs (references become pointers, members become statics; no logic change). This file is
// only the MSX glue: Moonsound FM port writes (C4h-C7h), the VDP frame tick, and a SCREEN 0 player screen.
// The exporter appends at 4100h: "DBXR" title\0 author\0 message\0 <.rad file bytes>.
#include <stdint.h>
#include <stdbool.h>
#include <string.h>

// The player keeps its tick rate in a float only to report it; the glue computes the rate itself (as the DOS build).
#define float int32_t
#include "radtypes.h"
#include "rad2core.c"
#undef float

volatile uint8_t vblank;
uint8_t vrate;

__sfr __at 0xC4 msStat;  // read: status (bit 0 BUSY); write: FM address, bank 0
__sfr __at 0xC5 msData0;
__sfr __at 0xC6 msAddr1;
__sfr __at 0xC7 msData1;
__sfr __at 0x98 vdpData;
__sfr __at 0x99 vdpCtrl;
__sfr __at 0x2E tickStart;  // no device: per-tick markers for the verify harness
__sfr __at 0x2F tickEnd;

static uint8_t level[9], keyOn[18];

static void oplWrite(void *arg, uint16_t reg, uint8_t val) {
  uint8_t r = (uint8_t)reg;
  (void)arg;
  while (msStat & 1) {}
  if (reg & 0x100) { msAddr1 = r; while (msStat & 1) {} msData1 = val; }
  else { msStat = r; while (msStat & 1) {} msData0 = val; }
  if (r >= 0xB0 && r <= 0xB8) {
    uint8_t ch = r - 0xB0, k = ch + ((reg & 0x100) ? 9 : 0);
    if ((val & 0x20) && !keyOn[k]) level[ch] = 60;
    keyOn[k] = val & 0x20;
  }
}

static void vramAt(uint8_t row, uint8_t col) {
  uint16_t a = (uint16_t)row * 40 + col;
  __asm__("di");
  vdpCtrl = (uint8_t)a;
  vdpCtrl = (uint8_t)(a >> 8) | 0x40;
  __asm__("ei");
}
static void put(uint8_t row, uint8_t col, const char *s, uint8_t max) {
  vramAt(row, col);
  while (*s && max--) vdpData = (uint8_t)*s++;
}
static const char *nextStr(const char *s) { while (*s) s++; return s + 1; }
static void put2(uint8_t v) { vdpData = '0' + v / 10; vdpData = '0' + v % 10; }

void main(void) {
  const char *title = (const char *)0x4104, *author = nextStr(title), *message = nextStr(author);
  const uint8_t *tune = (const uint8_t *)nextStr(message);
  uint8_t ver = tune[0x10], flags = tune[0x11], i, j, frames = 0, sec = 0, min = 0;
  // Tick rate from the tune header, as RADPlayer::Init reads it, in 1/5 Hz: 50 Hz, v2 BPM*2/5 Hz, slow timer 18.2 Hz.
  uint16_t rate5 = 250, acc = 0, frame5 = (uint16_t)vrate * 5;
  if (ver == 0x21 && (flags & 0x20)) {
    uint16_t bpm = tune[0x12] | (tune[0x13] << 8);
    if (bpm) rate5 = bpm * 2;
  }
  if (flags & 0x40) rate5 = 91;

  put(0, 0, title, 40);
  put(1, 0, "BY ", 3); put(1, 3, author, 37);
  put(2, 0, "MOONSOUND OPL3 FM  MSX", 40);
  put(3, 0, "----------------------------------------", 40);
  put(15, 0, message, 250);
  put(14, 32, "SONG 1/1", 8);

  Init(tune, oplWrite, 0);
  __asm__("ei");
  for (;;) {
    while (!vblank) {}
    vblank = 0;
    acc += rate5;
    while (acc >= frame5) {
      acc -= frame5;
      tickStart = 0;
      Update();
      tickEnd = 0;
    }
    for (i = 0; i < 9; i++) {
      uint8_t n = (level[i] + 2) / 3;
      vramAt(4 + i, 0);
      vdpData = '1' + i; vdpData = ' ';
      for (j = 0; j < 20; j++) vdpData = j < n ? '=' : ' ';
      level[i] = level[i] > 1 ? level[i] - 2 : 0;
    }
    if (++frames >= vrate) { frames = 0; if (++sec == 60) { sec = 0; min++; } }
    vramAt(14, 0); put2(min); vdpData = ':'; put2(sec);
  }
}
