/* tg_fx_check.c - the 68060 side of tools/up-rough-ting-fx-check.py: one effect of ../core/ur_fx.c through many blocks with
 * random sound and knobs. Compiled three times: MAIN, the C loops (RUN=run_c), the loops of tg_fx.s (RUN=run_asm, UR_FX_ASM).
 * The voice section is left out: the low pass behind the Distortion and the Filter are not checked here. */
#include <stddef.h>
#ifdef MAIN
#include "ur_fx.h"
void *memcpy(void *to, const void *from, size_t n) { char *t = to; const char *f = from; while (n--) *t++ = *f++; return to; }
void *memset(void *to, int value, size_t n) { char *t = to; while (n--) *t++ = (char)value; return to; }
void ur_voice_init(ur_voice *v, void *memory, int bytes, int rate) { (void)v; (void)memory; (void)bytes; (void)rate; }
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
unsigned RUN(unsigned seed, int kind, int go) {
  static ur_fx f;
  static short line[1024];
  short l[UR_VOICE_BLOCK], r[UR_VOICE_BLOCK];
  unsigned h = 2166136261u, samples = 0;
  int b, i, loud = 0;
  memset(&f, 0, sizeof f);
  f.host[0].rate = 28604;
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
    if (kind == 7 && !(go & 2) && b % 9 == 3) { /* the Phaser's stages as after sound at the top of their room: the holding is reached */
      for (i = 0; i < 12; i++) f.part[kind].stage[i / 6][i % 6] = rnd(&seed) & 1 ? 1 << 27 : -(1 << 27);
      for (i = 0; i < 2; i++) f.part[kind].side[i] = rnd(&seed) & 1 ? 1 << 27 : -(1 << 27);
    }
    for (i = 0; i < n; i++) {
      const unsigned x = rnd(&seed), y = rnd(&seed);
      l[i] = (short)(!loud ? 0 : x % 61 == 0 ? (x & 64 ? 32767 : -32768) : (short)x >> (loud == 1 ? 7 : loud == 2 ? 2 : 0));
      r[i] = (short)(!loud ? 0 : y % 67 == 0 ? (y & 64 ? 32767 : -32768) : (short)y >> (loud == 1 ? 7 : loud == 2 ? 2 : 0));
    }
    samples += (unsigned)n;
    if (go & 1) work(&f, kind, l, r, n);
    h = hash(hash(h, l, n * 2), r, n * 2);
  }
  h = hash(hash(h, &f.part[kind], sizeof f.part[kind]), line, sizeof line);
  return go & 1 ? h : samples;
}
#endif
