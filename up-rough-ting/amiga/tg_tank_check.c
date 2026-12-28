/* tg_tank_check.c - the 68060 side of tools/up-rough-ting-fx-check.py --tank: the Delay or the Reverb of ../core/ur_voice.c,
 * the whole voice section, through many blocks with random sound and knobs. Compiled three times: MAIN, the C (RUN=run_c),
 * the C with tg_tank.s and tg_delay.s (RUN=run_asm, UR_FX_ASM). */
#include <stddef.h>
#ifdef MAIN
/* by the long word, as in tg_main.c */
void *memcpy(void *to, const void *from, size_t n) {
  unsigned char *t = to;
  const unsigned char *f = from;
  for (; n >= 4; n -= 4, t += 4, f += 4) *(unsigned *)(void *)t = *(const unsigned *)(const void *)f;
  while (n--) *t++ = *f++;
  return to;
}
void *memset(void *to, int value, size_t n) {
  const unsigned v = (unsigned)(value & 255) * 0x01010101u;
  unsigned char *t = to;
  for (; n >= 4; n -= 4, t += 4) *(unsigned *)(void *)t = v;
  while (n--) *t++ = (unsigned char)v;
  return to;
}
/* d0 = seed, d1 = 1 Delay, 2 Reverb, 4 the low pass behind the Distortion, 3 Filter (a low and a high pass, as ur_fx.c chains them; tg_filter of tg_fx.s), d2: bit 0: 0 = the sound is made and hashed, but no effect runs (gives the count of
 * samples), 1 = the effect runs (gives the hash); bit 1: for the cost, full blocks of loud sound, the knobs still as the kit
 * sets them in the middle. The time of the Delay stays under 1/16 s, or no repeat would come back in the 96 blocks. */
__asm__(".globl e_c\ne_c: move.l %d2,-(%sp)\n move.l %d1,-(%sp)\n move.l %d0,-(%sp)\n jsr run_c\n lea 12(%sp),%sp\n rts\n"
        ".globl e_asm\ne_asm: move.l %d2,-(%sp)\n move.l %d1,-(%sp)\n move.l %d0,-(%sp)\n jsr run_asm\n lea 12(%sp),%sp\n rts\n");
#else
#include "ur_voice.c"
#define MEMORY 0x300000 /* the lines, in the image of the script */
#define BYTES 0x100000
#define BLOCKS 96
static unsigned rnd(unsigned *s) { *s = *s * 1664525u + 1013904223u; return *s >> 8; }
static unsigned hash(unsigned h, const void *p, int bytes) {
  const unsigned char *b = p;
  while (bytes--) h = (h ^ *b++) * 16777619u;
  return h;
}
unsigned RUN(unsigned seed, int all, int go) { /* all = 5: the Reverb under a sound at 28604 Hz, twice the kit's */
  const int kind = all == 5 ? 2 : all;
  static ur_voice v;
  static const int effect[5] = {0, UR_E_DELAY, UR_E_REVERB, UR_E_LOWPASS, UR_E_LOWPASS}, pair[2] = {UR_E_LOWPASS, UR_E_HIGHPASS};
  const int rows = kind == 3 ? 2 : 1;
  /* as ur_fx.c sets them: only the wet sound; the kit's two knobs are the time and the echo, or the size and the colour */
  static const int still[3][8] = {{0}, {U / 32, U, 0, U, 0, 128 * 9500 / 255, 0, U / 2}, {0, U, U / 2, U, 0, 6 * U / 10 + 128 * 4000 / 255, 0}};
  static const int middle[2][2] = {{30147, 1606}, {1505, 1606}}; /* what ur_fx.c sets with both knobs of the Filter at 128 */
  static const int colour[2] = {5 * U / 10 + 128 * 5000 / 255, 2500}; /* and for the low pass behind the Distortion, kind 4 */
  short l[UR_VOICE_BLOCK], r[UR_VOICE_BLOCK];
  unsigned h = 2166136261u, samples = 0;
  int b, i, row, loud = 2;
  ur_voice_init_cheap(&v, (void *)MEMORY, BYTES, all == 5 ? 28604 : 14302); /* as ur_fx.c: half the rate, the cheap tank, the filters on one side */
  v.mono = kind >= 3;
  if (!ur_voice_chain(&v, rows, kind == 3 ? pair : effect + kind, 0)) return 0xdead;
  if (kind >= 3) for (i = 0; i < 2 * rows; i++) ur_voice_set(&v, i / 2, i % 2, kind == 4 ? colour[i] : middle[i / 2][i % 2]);
  else for (i = 0; i < 8; i++) ur_voice_set(&v, 0, i, still[kind][i]);
  for (b = 0; b < BLOCKS; b++) {
    const int n = !(go & 2) && b % 5 == 4 ? 1 + (int)(rnd(&seed) % UR_VOICE_BLOCK) : UR_VOICE_BLOCK;
    if (!(go & 2) && b % 6 == 0) { /* new knobs, also the ends; a new loudness */
      const unsigned wide_ones = seed & 0x30000; /* one seed in four turns every knob the voice section has, not only the kit's */
      for (row = 0; row < rows; row++) for (i = 0; i < 8; i++) {
        const ur_voice_param *p = ur_voice_effects[kind == 3 ? pair[row] : effect[kind]].params + i;
        const unsigned k = rnd(&seed);
        const int kits = kind == 1 ? i == 0 || i == 5 : i == 2 || i == 5 || i == 6;
        if (!p->key || (kind < 3 && wide_ones && !kits)) continue;
        ur_voice_set(&v, row, i, k % 8 == 0 ? p->low : k % 8 == 1 && (kind != 1 || i) ? p->high
          : p->low + (int)((long long)(k >> 3 & 0xffff) * ((kind == 1 && !i ? U / 16 : p->high) - p->low) / 65535));
      }
      loud = (int)(rnd(&seed) & 3);
    }
    for (i = 0; i < n; i++) {
      const unsigned x = rnd(&seed), y = rnd(&seed);
      l[i] = (short)(!loud ? 0 : x % 61 == 0 ? (x & 64 ? 32767 : -32768) : (short)x >> (loud == 1 ? 7 : loud == 2 ? 2 : 0));
      r[i] = (short)(!loud ? 0 : y % 67 == 0 ? (y & 64 ? 32767 : -32768) : (short)y >> (loud == 1 ? 7 : loud == 2 ? 2 : 0));
    }
    samples += (unsigned)n;
    if (go & 1) ur_voice_render(&v, l, r, l, r, n);
    h = hash(hash(h, l, n * 2), r, n * 2);
  }
  h = hash(hash(h, v.row, sizeof v.row[0] * (unsigned)rows), (const void *)MEMORY, v.used);
  return go & 1 ? h : samples;
}
#endif
