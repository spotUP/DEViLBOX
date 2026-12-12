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
#include "radfast.c"
#undef float

// Frames the VDP interrupt has counted that the main loop has not played yet (crt0.s increments, saturating at 255).
volatile uint8_t vblank;

// Late ticks catch up (owner decision): a tick heavier than one frame (71590 T) runs on through the next frame
// interrupts, which keep counting in vblank; the main loop then plays the frames it owes back to back, skipping the
// screen redraw while behind, so song time never drifts and every tick's register writes stay exactly the
// reference's. Safe on a real MSX2: the player is never re-entered from the interrupt (the handler only counts), and
// the counter is shared through single Z80 instructions (inc (hl) in the handler, dec (hl) here) that an interrupt
// cannot split, so no DI window is needed and no frame is lost.
static void frameTaken(void) __naked {
  __asm
	ld	hl, #_vblank
	dec	(hl)
	ret
  __endasm;
}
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

_Static_assert(sizeof(CInstrument) == 32 && sizeof(CChannel) == 64, "shift-indexed player structs");

// Skip repeated writes: a write whose value equals the shadow (OPL3Regs, which always mirrors the chip after Init) is
// dropped. Safe on every register RADPlayer writes: OPL3 registers are plain latches, so rewriting a value is a no-op.
// Key-on (B0h-B8h, BDh drums) acts on the 0->1 edge of the key bit only, so rewriting a set key bit does not retrigger;
// 104h (4-op connections) and 105h (NEW) are level settings with no write side effect. Registers with a write side
// effect (04h IRQ reset) are never written by RADPlayer. During Init the shadow is not the chip state (RADPlayer fills
// it with FFh before Stop clears the chip), so oplForce makes every write reach the chip there.
uint8_t oplForce;

// Moonsound FM write timing: the YMF278B needs 56 master clocks (33.8688 MHz) = 1.65 us = 5.9 Z80 T-states at
// 3.58 MHz after an FM register select and after an FM register write (openMSX src/sound/YMF278B.cc,
// FM_REG_SELECT_DELAY / FM_REG_WRITE_DELAY, from the YMF278B datasheet). An OUT (n),A is 12 T on MSX (11 + M1 wait)
// with its I/O cycle in the last 4 T, so two OUTs are always at least 8 T apart: no BUSY poll is needed on a 3.58 MHz
// Z80. shortcut: an R800 (turbo R) runs OUTs faster; poll BUSY again if the target ever becomes turbo R.

// RADPlayer's SetOPL3 (A = value, DE = register): shadow register, Moonsound FM port write, then the key-on edge of
// B0h-B8h for the level meter.
static void oplSet(uint8_t val, uint16_t reg) __naked {
  (void)val; (void)reg;
  __asm
	ld	c, a
	ld	hl, #_OPL3Regs
	add	hl, de
	cp	a, (hl)
	jr	z, 9$
6$:	ld	(hl), a
	ld	b, #0
	ld	a, e
	bit	0, d
	jr	nz, 3$
	out	(0xC4), a
	ld	a, c
	out	(0xC5), a
	jr	5$
3$:	out	(0xC6), a
	ld	a, c
	out	(0xC7), a
	ld	b, #9
5$:	ld	a, e
	sub	a, #0xB0
	cp	a, #9
	ret	nc
	ld	e, a
	add	a, b
	ld	l, a
	ld	h, #0
	ld	a, c
	ld	bc, #_keyOn
	add	hl, bc
	and	a, #0x20
	ld	b, (hl)
	ld	(hl), a
	ret	z
	ld	a, b
	or	a, a
	ret	nz
	ld	hl, #_level
	ld	d, #0
	add	hl, de
	ld	(hl), #60
	ret
9$:	ld	a, (_oplForce)
	or	a, a
	ret	z
	ld	a, c
	jr	6$
  __endasm;
}

// Shadow + Moonsound FM write without the level meter, for asm callers: A = value, DE = register; keeps BC, DE.
void oplWr(void) __naked {
  __asm
	ld	hl, #_OPL3Regs
	add	hl, de
	cp	a, (hl)
	jr	z, 9$
6$:	ld	(hl), a
	ld	l, a
	ld	a, e
	bit	0, d
	jr	nz, 3$
	out	(0xC4), a
	ld	a, l
	out	(0xC5), a
	ret
3$:	out	(0xC6), a
	ld	a, l
	out	(0xC7), a
	ret
9$:	ld	l, a
	ld	a, (_oplForce)
	or	a, a
	ret	z
	ld	a, l
	jr	6$
  __endasm;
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

  oplForce = 1;
  Init(tune, 0, 0);
  oplForce = 0;
  vblank = 0;  // put() enables interrupts: frames counted during setup and Init are not owed, song time starts here
  __asm__("ei");
  for (;;) {
    while (!vblank) {}
    frameTaken();
    acc += rate5;
    while (acc >= frame5) {
      acc -= frame5;
      tickStart = 0;
      Update();
      tickEnd = vblank;  // harness marker; the value is how many frame interrupts have passed since this tick's frame
    }
    if (++frames >= vrate) { frames = 0; if (++sec == 60) { sec = 0; min++; } }
    if (vblank) continue;  // behind: catch up before spending time on the screen
    for (i = 0; i < 9; i++) {
      uint8_t n = (level[i] + 2) / 3;
      vramAt(4 + i, 0);
      vdpData = '1' + i; vdpData = ' ';
      for (j = 0; j < 20; j++) vdpData = j < n ? '=' : ' ';
      level[i] = level[i] > 1 ? level[i] - 2 : 0;
    }
    vramAt(14, 0); put2(min); vdpData = ':'; put2(sec);
  }
}
