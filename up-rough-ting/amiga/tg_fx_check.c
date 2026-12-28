/* tg_fx_check.c - the 68060 side of tools/up-rough-ting-fx-check.py: one effect of ../core/ur_fx.c through many blocks with
 * random sound and knobs. Compiled three times: MAIN, the C loops (RUN=run_c), the loops of tg_fx.s (RUN=run_asm, UR_FX_ASM).
 * The voice section is left out: the low pass behind the Distortion and the Filter are not checked here. */
#include <stddef.h>
#ifdef MAIN
#include "ur_fx.h"
void *memcpy(void *to, const void *from, size_t n) { char *t = to; const char *f = from; while (n--) *t++ = *f++; return to; }
void *memset(void *to, int value, size_t n) { char *t = to; while (n--) *t++ = (char)value; return to; }
void ur_voice_init_cheap(ur_voice *v, void *memory, int bytes, int rate) { (void)v; (void)memory; (void)bytes; (void)rate; }
int ur_voice_chain(ur_voice *v, int rows, const int *effects, const int *buses) { (void)v; (void)rows; (void)effects; (void)buses; return 1; }
void ur_voice_set(ur_voice *v, int row, int param, int value) { (void)v; (void)row; (void)param; (void)value; }
void ur_voice_render(ur_voice *v, const short *l, const short *r, short *ol, short *or, int n) { (void)v; (void)l; (void)r; (void)ol; (void)or; (void)n; }
/* d0 = seed, d1 = effect, d2: bit 0: 0 = the sound is made and hashed, but no effect runs (gives the count of samples), 1 = the
 * effect runs (gives the hash); bit 1: for the cost, full blocks of loud sound and both knobs still in the middle */
__asm__(".globl e_c\ne_c: move.l %d2,-(%sp)\n move.l %d1,-(%sp)\n move.l %d0,-(%sp)\n jsr run_c\n lea 12(%sp),%sp\n rts\n"
        ".globl e_asm\ne_asm: move.l %d2,-(%sp)\n move.l %d1,-(%sp)\n move.l %d0,-(%sp)\n jsr run_asm\n lea 12(%sp),%sp\n rts\n");
#else
#include "ur_fx.c"
#define TABLES 0x200000 /* the script puts them there: 1025 of the sine, at 4096 the 130 of the filters */
#define BLOCKS 96
static unsigned rnd(unsigned *s) { *s = *s * 1664525u + 1013904223u; return *s >> 8; }
static unsigned hash(unsigned h, const void *p, int bytes) {
  const unsigned char *b = p;
  while (bytes--) h = (h ^ *b++) * 16777619u;
  return h;
}
/* all = 9: all seven effects on (all = 10: Delay, Reverb, Chorus and Phaser, so that a side is there to be kept), the whole of ur_fx_render with the real voice sections, 572 samples a call as the kit hands them */
static unsigned whole(unsigned seed, int on, int go) {
  static ur_fx f;
  static short l[572], r[572];
  unsigned h = 2166136261u, samples = 0;
  int b, i, k, loud = 2;
  ur_fx_init(&f, (void *)0x300000, 28604);
  f.tempo = 12000; f.level = 256; f.on = on; f.live = 1; f.way = WHOLE;
  for (k = 1; k < 8; k++) { begin(&f, k); f.part[k].to[0] = f.part[k].to[1] = 128; f.part[k].turned = 1; f.mix[k] = on >> (k - 1) & 1 ? WHOLE : 0; }
  for (b = 0; b < 40; b++) {
    const int n = !(go & 2) && b % 5 == 4 ? 1 + (int)(rnd(&seed) % 572) : 572;
    if (!(go & 2) && b % 6 == 0) {
      for (k = 1; k < 8; k++) { for (i = 0; i < 2; i++) { const unsigned q = rnd(&seed); f.part[k].to[i] = q % 8 == 0 ? 0 : q % 8 == 1 ? 255 : (int)(q >> 3 & 255); } f.part[k].turned = 1; }
      loud = (int)(rnd(&seed) & 3);
    }
    for (i = 0; i < n; i++) {
      const unsigned x = rnd(&seed), y = rnd(&seed);
      l[i] = (short)(!loud ? 0 : x % 61 == 0 ? (x & 64 ? 8191 : -8192) : (short)x >> (loud == 1 ? 7 : loud == 2 ? 3 : 2));
      r[i] = (short)(!loud ? 0 : y % 67 == 0 ? (y & 64 ? 8191 : -8192) : (short)y >> (loud == 1 ? 7 : loud == 2 ? 3 : 2));
    }
    samples += (unsigned)n;
    if (go & 1) ur_fx_render(&f, l, r, n, 1);
    h = hash(hash(h, l, n * 2), r, n * 2);
  }
  for (k = 1; k < 8; k++) h = hash(h, f.part[k].ramp, sizeof f.part[k].ramp);
  return go & 1 ? h : samples;
}
unsigned RUN(unsigned seed, int all, int go) {
  if (all >= 9) return whole(seed, all == 9 ? 127 : 75, go); /* all = 8: no effect is on, and the whole of ur_fx_render runs: the way down to half the rate and up */
  const int kind = all & 7;
  static ur_fx f;
  static short line[1024];
  short l[UR_VOICE_BLOCK], r[UR_VOICE_BLOCK];
  unsigned h = 2166136261u, samples = 0;
  int b, i, loud = 0;
  memset(&f, 0, sizeof f);
  f.host[0].rate = 14302; f.rate = 28604; f.end = 1 << 30; /* as ur_fx_init: the effects at half the rate */
  memcpy(f.host[0].sine, (const void *)TABLES, sizeof f.host[0].sine);
  memcpy(f.host[0].cutoffs, (const void *)(TABLES + 4096), sizeof f.host[0].cutoffs);
  f.line = line;
  f.tempo = 12000;
  begin(&f, kind);
  for (b = 0; b < BLOCKS; b++) {
    const int n = !(go & 2) && b % 5 == 4 ? 1 + (int)(rnd(&seed) % UR_VOICE_BLOCK) : UR_VOICE_BLOCK;
    if (go & 2) { f.part[kind].to[0] = f.part[kind].to[1] = 128; f.level = 256; loud = 2; if (!b) f.part[kind].turned = 1; }
    else if (b % 6 == 0) { /* new knobs, also the ends; a new loudness */
      for (i = 0; i < 2; i++) { const unsigned k = rnd(&seed); f.part[kind].to[i] = k % 8 == 0 ? 0 : k % 8 == 1 ? 255 : (int)(k >> 3 & 255); }
      f.part[kind].turned = 1;
      f.level = 1 + (int)(rnd(&seed) & 255);
      loud = (int)(rnd(&seed) & 3);
    }
    if (b == 40 && !(go & 2)) f.part[kind].fresh = 1; /* as after a long silence */
    if (all == 7 && !(go & 2) && b % 9 == 3) { /* the Phaser's stages as after sound at the top of their room: the holding is reached */
      for (i = 0; i < 12; i++) f.part[kind].stage[i / 6][i % 6] = rnd(&seed) & 1 ? 1 << 27 : -(1 << 27);
      for (i = 0; i < 2; i++) f.part[kind].side[i] = rnd(&seed) & 1 ? 1 << 27 : -(1 << 27);
    }
    for (i = 0; i < n; i++) {
      const unsigned x = rnd(&seed), y = rnd(&seed);
      l[i] = (short)(!loud ? 0 : x % 61 == 0 ? (x & 64 ? 32767 : -32768) : (short)x >> (loud == 1 ? 7 : loud == 2 ? 2 : 0));
      r[i] = (short)(!loud ? 0 : y % 67 == 0 ? (y & 64 ? 32767 : -32768) : (short)y >> (loud == 1 ? 7 : loud == 2 ? 2 : 0));
    }
    samples += (unsigned)n;
    if (go & 1) { if (all == 8) { f.live = 1; f.on = 128; f.way = WHOLE; /* no effect has this bit */ ur_fx_render(&f, l, r, n, (go & 2) || b % 7 != 5); } /* one block in seven: nothing comes in, only the tail goes out */ else work(&f, kind, l, r, n); }
    h = hash(hash(h, l, n * 2), r, n * 2);
  }
  h = hash(hash(h, &f.part[kind], sizeof f.part[kind]), line, sizeof line);
  h = hash(h, &f.odd, sizeof f.odd + sizeof f.before + sizeof f.behind + sizeof f.over);
  return go & 1 ? h : samples;
}
#endif
