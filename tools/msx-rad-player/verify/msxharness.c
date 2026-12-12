/* Per-tick harness for the MSX RAD ROM: runs the 48 KB ROM image on aylet's Z80 core (third-party/aylet-0.5, the
 * xz80 core, opcode tables included unchanged) with a VDP frame interrupt every tsmax T-states, starting at 0000h
 * as the cartridge INIT stub leaves it (B = frame rate). Logs "tick reg val" for every Moonsound FM write
 * (C4h/C5h bank 0, C6h/C7h bank 1); tick k starts at the k-th OUT (2Eh) marker; Init's writes are tick 0.
 * stderr: worst T-states of one Update and of one frame's ticks, against the frame budget; ticks that end after
 * the next frame interrupt (the player catches up) and the longest lag in whole frames.
 * MSX timing: +1 T-state per opcode fetch (M1 wait). The BUSY bit always reads 0 (no OPL wait modelled).
 * usage: msxharness <rom> <updates> [rate 50|60] */
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include "main.h"
#include "z80.h"

#define parity(a) (partable[a])
unsigned char partable[256];
unsigned char mem[65536];
unsigned long tstates = 0, tsmax;

static unsigned char addr[2];
static long tick = 0, done = 0, want;
static unsigned long long frameBase = 0, tickStart, frameTicks, worstTick = 0, worstFrame = 0, curFrame = (unsigned long long)-1;
static long overFrames = 0, lateTicks = 0, maxDrift = 0; /* OUT (2Fh) value = frames the tick ends late */
#ifdef PROFILE
static unsigned long prof[65536]; /* opcode fetches per address inside Update, dumped as "addr count" */
#endif
static unsigned long long now(void) { return frameBase + tstates; }

unsigned int in(int h, int l) {
  (void)h;
  if (l == 0xC4) return 0;
  if (l == 0x99) return 0x80;
  return 0xff;
}
unsigned int out(int h, int l, int a) {
  (void)h;
  switch (l) {
  case 0xC4: addr[0] = a; break;
  case 0xC6: addr[1] = a; break;
  case 0xC5: printf("%ld %03x %02x\n", tick, addr[0], a); break;
  case 0xC7: printf("%ld %03x %02x\n", tick, 0x100 | addr[1], a); break;
  case 0x2E:
    tick++; tickStart = now();
    if (curFrame != frameBase) { curFrame = frameBase; frameTicks = 0; }
    break;
  case 0x2F: {
    unsigned long long d = now() - tickStart;
    if (a > 0) { lateTicks++; if (a > maxDrift) maxDrift = a; }
    if (d > worstTick) worstTick = d;
#ifdef PROFILE
    fprintf(stderr, "C %ld %llu\n", tick, d);
#endif
    frameTicks += d;
    if (frameTicks > worstFrame) worstFrame = frameTicks;
    if (frameTicks > tsmax) overFrames++;
    if (++done >= want) {
      fprintf(stderr, "budget %lu T/frame, worst Update %llu T, worst frame of ticks %llu T, frames over budget %ld, late ticks %ld, max drift %ld frames\n",
              tsmax, worstTick, worstFrame, overFrames, lateTicks, maxDrift);
      fflush(stdout);
#ifdef PROFILE
      for (int q = 0; q < 65536; q++) if (prof[q]) fprintf(stderr, "P %04x %lu\n", q, prof[q]);
#endif
      exit(0);
    }
    break;
  }
  }
  return 0;
}

static unsigned char a, f, b, c, d, e, h, l;
static unsigned char r, a1, f1, b1, c1, d1, e1, h1, l1, i, iff1, iff2, im;
static unsigned short pc, ix, iy, sp;
static unsigned int radjust, ixoriy, new_ixoriy, intsample;
static unsigned char op;

int main(int argc, char **argv) {
  static unsigned char rom[0xC000];
  int rate = argc > 3 ? atoi(argv[3]) : 50, k;
  FILE *fp = fopen(argv[1], "rb");
  if (!fp || fread(rom, 1, sizeof rom, fp) != sizeof rom) { fprintf(stderr, "bad rom\n"); return 2; }
  fclose(fp);
  want = atol(argv[2]);
  for (k = 0; k < 256; k++) { int p = k, n = 0; while (p) { n ^= p & 1; p >>= 1; } partable[k] = n ? 0 : 4; }
  memcpy(mem, rom, sizeof rom);
  memset(mem + 0xC000, 0x5A, 0x4000); /* RAM garbage: the player must clear what it uses */
  tsmax = 3579545 / rate;
  a = f = c = d = e = h = l = a1 = f1 = b1 = c1 = d1 = e1 = h1 = l1 = i = r = iff1 = iff2 = im = 0;
  b = (unsigned char)rate; ixoriy = new_ixoriy = 0; ix = iy = pc = 0; sp = 0xF380; radjust = 0;
  int interrupted = 0;
  for (;;) {
    if (tstates >= tsmax) { tstates -= tsmax; frameBase += tsmax; interrupted = 1;
      if (memcmp(mem, rom, sizeof rom)) { fprintf(stderr, "ROM area written\n"); return 3; } }
    ixoriy = new_ixoriy; new_ixoriy = 0; intsample = 1;
#ifdef PROFILE
    if (tick > done) prof[pc]++;
#endif
    op = fetch(pc); pc++; radjust++; tstates++;
    switch (op) {
#include "z80ops.c"
    }
    if (interrupted && intsample && iff1) {
      interrupted = 0;
      if (fetch(pc) == 0x76) pc++;
      iff1 = iff2 = 0;
      tstates += 13;
      push2(pc);
      pc = 0x38;
    }
  }
}
