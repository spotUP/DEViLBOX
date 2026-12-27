/* tm_main.c - TingTimes: a shell command that times the block code of Up Rough Ting on the real 68060 while AmigaOS runs. It
 * prints a line per part and writes the same lines to a text file. It stands in the place of ../tg_main.c with its own head
 * (tm_head.s): the same kit, song and test voices (../tg_play.c) and the same 68k core, but no screen, no Paula and no sound
 * interrupt. The machine is held for one block at a time only. Built and checked by build.py. Page: README.md */
#include <string.h>

#include "tg_play.h"

#define CIA(at) (*(volatile ur_u8 *)(0xBF0000 + (at)))
#define FAST_CLEARED 0x10004
#define CHIP_CLEARED 0x10002
#define NAME "T:UpRoughTing-Times.txt"
#define TEMPLATE "EFFECT/K,VOICES/N/K,SENT/N/K,SONG/S,BLOCKS/N/K,PASSES/N/K,ALL/S,TO/K"
enum { ARENA = 0x200000, SETTLE = 8, BLOCKS = 384, MOST_BLOCKS = 4096, CASES = 16, PASSES = 3, MOST_PASSES = 9, TEXT = 4096, STACK = 0x10000 };
enum { LIMIT = 14188, CAREFUL = 12060 }; /* steps of the timer: 20 ms, the longest the interrupts are held; 17 ms, from where we do not try */
enum { ALLOC_MEM = -198, FREE_MEM = -210, OPEN_LIBRARY = -552, CLOSE_LIBRARY = -414, OPEN_RESOURCE = -498, CACHE_CLEAR = -636 };
enum { FORBID = -132, PERMIT = -138, DISABLE = -120, ENABLE = -126, SET_SIGNAL = -306, CTRL_C = 0x1000 };
enum { DOS_OPEN = -30, DOS_CLOSE = -36, DOS_WRITE = -48, DOS_OUTPUT = -60, DOS_DELAY = -198, READ_ARGS = -798, FREE_ARGS = -858 };
enum { ADD_ICR = -6, REM_ICR = -12, ABLE_ICR = -18 };
enum { A_EFFECT, A_VOICES, A_SENT, A_SONG, A_BLOCKS, A_PASSES, A_ALL, A_TO, ARGS };

/* tm_head.s */
extern ur_u8 tg_image[], tg_image_end[], tg_end[], tm_nothing[];
extern const ur_u32 tg_relocs[], tg_kit_length;
ur_u32 tg_exec(int entry, ur_u32 d0, ur_u32 d1, void *a1);
ur_u32 tg_core(void *host, int entry, const ur_u32 a[5], const ur_u32 d[3]);
ur_u32 tm_call(void *base, int entry, ur_u32 d1, ur_u32 d2, ur_u32 d3, void *a1, ur_u32 d0);
ur_u32 tm_swap(void *stack, void *function, void *argument);
ur_u32 tm_facts(ur_u32 *cacr);

/* Effects are the bits of F1 to F7. */
static const char *const effects[7] = {"delay", "reverb", "distortion", "chorus", "filter", "compressor", "phaser"};
typedef struct { const char *name; ur_u8 effects, song, voices, sent; } kase;
static const kase cases[CASES] = {
  {"Nothing sounds", 0, 0, 0, 0}, {"Song, no effect", 0, 1, 0, 0}, {"Song, Delay", 1, 1, 0, 0}, {"Song, Reverb", 2, 1, 0, 0},
  {"Song, Distortion", 4, 1, 0, 0}, {"Song, Chorus", 8, 1, 0, 0}, {"Song, Filter", 16, 1, 0, 0}, {"Song, Compressor", 32, 1, 0, 0},
  {"Song, Phaser", 64, 1, 0, 0}, {"Song, Distortion and Filter", 20, 1, 0, 0}, {"Song, all seven", 127, 1, 0, 0},
  {"4 voices, no effect", 0, 0, 4, 0}, {"8 voices, no effect", 0, 0, 8, 0}, {"12 voices, no effect", 0, 0, 12, 0},
  {"12 voices sent, no effect", 0, 0, 12, 12}, {"12 voices sent, all seven", 127, 0, 12, 12},
};
static kase asked = {"As asked", 0, 0, 0, 0};
static const kase *list;
static int count, blocks, passes;
static struct { ur_u32 average[MOST_PASSES], high[MOST_PASSES], top, at, over; ur_u8 open; } result[CASES];
static struct { ur_u32 sum, high, at; } now; /* the pass that runs, in steps of the timer */
static tg_play play;
static int part, pass, left;
static ur_u8 open;                /* 1: the blocks of this part are too long to hold the interrupts for */
static ur_u32 pcr, cacr;
static ur_u8 keep;                /* the bits of the timer's control register that are not the timer's */
static char text[TEXT];
static int length;

void *memcpy(void *to, const void *from, size_t n) {
  ur_u8 *t = to;
  const ur_u8 *f = from;
  for (; n >= 4; n -= 4, t += 4, f += 4) *(ur_u32 *)(void *)t = *(const ur_u32 *)(const void *)f; /* the 68060 takes odd addresses */
  while (n--) *t++ = *f++;
  return to;
}
void *memset(void *to, int value, size_t n) {
  const ur_u32 v = (value & 255) * 0x01010101u;
  ur_u8 *t = to;
  for (; n >= 4; n -= 4, t += 4) *(ur_u32 *)(void *)t = v;
  while (n--) *t++ = (ur_u8)v;
  return to;
}

/* ---- measuring ---- */

/* Begin: the 16 parts, 384 blocks, 3 passes, unless measure() has set another list. The check of build.py calls it too. */
void tg_press(int raw) {
  (void)raw;
  if (!list) { list = cases; count = CASES; }
  if (!blocks) blocks = BLOCKS;
  if (!passes) passes = PASSES;
  memset(result, 0, sizeof result);
  memset(&now, 0, sizeof now);
  part = pass = left = 0;
}

/* The keys of the player set the part, so it is the player's own path. */
static void begin(void) {
  int i;
  tg_key(&play, 0x45); /* Esc: silence */
  tg_key(&play, 0x57); /* F8: no effect */
  for (i = 0; i < 7; i++) if (list[part].effects >> i & 1) tg_key(&play, 0x50 + i);
  for (i = 0; i < list[part].sent; i++) tg_key(&play, 0x4E);
  for (i = 0; i < list[part].voices; i++) tg_key(&play, 0x4C);
  if (list[part].song) tg_key(&play, 0x58);
  left = SETTLE + blocks;
  if (!pass) open = 0;
}

/* The counter of CIA B: raster lines of 64 us, 24 bits. The high byte holds the others until the low one is read. The system has it running. */
static ur_u32 lines(void) {
  ur_u32 n = CIA(0xDA00);
  n = n << 8 | CIA(0xD900);
  return n << 8 | CIA(0xD800);
}

/* One block, timed. hold: 0 = as it is (the check on the Mac), FORBID = no other program runs, DISABLE = no interrupt either.
 * Timer A of CIA B counts the E clock, 709379 Hz on a PAL machine, down from 65535, so it turns round after 92 ms; the raster
 * lines (45.4 steps each) say how many times it did. */
static ur_u32 timed(ur_u8 *out, int hold) {
  ur_u32 took, from;
  int passed;
  if (hold) tg_exec(hold, 0, 0, 0);
  from = lines();
  CIA(0xDE00) = keep | 0x11; /* load and go */
  tg_block(&play, out);
  CIA(0xDE00) = keep;        /* stopped, so both bytes are of one moment */
  took = 0xFFFF - ((ur_u32)CIA(0xD500) << 8 | CIA(0xD400));
  passed = (int)((lines() - from) << 8) >> 8;
  if (hold) tg_exec(hold - 6, 0, 0, 0); /* Permit and Enable lie one entry behind Forbid and Disable */
  /* On the A1200 the line counter came out some lines lower after 2 of 48 blocks. Then the timer alone is right: it only turns
   * round after 1441 lines. */
  if (passed > 0) {
    const ur_u32 rough = (ur_u32)passed * 454 / 10;
    if (rough + 0x8000 > took) took += (rough + 0x8000 - took) & ~0xFFFFu;
  }
  return took;
}

/* One block of the part that runs. 1 = that was the last block of the part. The 8 blocks before a pass are never taken with the
 * interrupts off: they say whether a block of this part fits in 20 ms. A block that still comes out longer ends the trying. */
static int step(ur_u8 *out, int system) {
  ur_u32 took;
  int n;
  if (!left) begin();
  n = SETTLE + blocks - left;
  took = timed(out, !system ? 0 : n < SETTLE || open ? FORBID : DISABLE);
  if (n < SETTLE) {
    if (took > CAREFUL) open = 1;
  } else {
    if (system && !open && took > LIMIT) { result[part].over++; open = 1; }
    now.sum += took;
    if (took > now.high) { now.high = took; now.at = (ur_u32)(n - SETTLE); }
  }
  if (--left) return 0;
  result[part].average[pass] = now.sum / (ur_u32)blocks;
  result[part].high[pass] = now.high;
  if (now.high >= result[part].top) { result[part].top = now.high; result[part].at = now.at; }
  result[part].open |= open;
  memset(&now, 0, sizeof now);
  if (++pass < passes) return 0;
  pass = 0;
  part++;
  return 1;
}

int tg_setup(ur_u8 *arena, const ur_u8 *file, ur_u32 size) {
  return tg_init(&play, (ur_u8 *)0, (ur_u32)arena, (ur_u32)arena + ARENA, tg_core, 0, file, size);
}

/* ---- the text ---- */

static void say(const char *s) { while (*s && length < TEXT - 1) text[length++] = *s++; }

/* Right in `width` places, with `decimals` of them behind a point. */
static void num(ur_u32 value, int width, int decimals) {
  char t[12];
  int i = 11, d = 0;
  t[i] = 0;
  do {
    if (decimals && d == decimals) t[--i] = '.';
    t[--i] = (char)('0' + value % 10);
    value /= 10;
    d++;
  } while (value || d <= decimals);
  for (d = 11 - i; d < width; d++) say(" ");
  say(t + i);
}

static void hex(ur_u32 value) {
  char t[11] = "0x";
  int i;
  for (i = 0; i < 8; i++) t[2 + i] = "0123456789ABCDEF"[value >> (28 - 4 * i) & 15];
  t[10] = 0;
  say(t);
}

/* A block of 572 samples at 28604 Hz is 14185.5 steps of the timer. */
static ur_u32 percent(ur_u32 steps) { return steps / 28371 * 20000 + steps % 28371 * 20000 / 28371; } /* stays in 32 bits */

static void head(void) {
  length = 0;
  say("Up Rough Ting: the time of one block of 572 samples (20 ms = 100 %), measured while AmigaOS runs\n68060 revision");
  num(pcr >> 8 & 255, 2, 0);
  say(", cache control register ");
  hex(cacr);
  say(" as the system set it. Clock: timer A of CIA B, PAL, 1.41 us a step.\nEach part");
  num((ur_u32)passes, 2, 0);
  say(" times:");
  num((ur_u32)blocks, 5, 0);
  say(" blocks after 8 that are left out, one block at a time, then the system runs until its next tick.\n"
      "Int off: no interrupt during the one block. Int on: a block of this part is over 17 ms, so only the other programs wait and\n"
      "the system's interrupts are in the figure. Over: blocks that held the interrupts longer than 20 ms.\n"
      "No Paula, no sound interrupt, no screen of the player: only the block code, into chip memory.\n");
  if (list == &asked) {
    int i;
    say("As asked:");
    num(asked.voices, 3, 0);
    say(" voices,");
    num(asked.sent, 3, 0);
    say(asked.song ? " sent, the song, effects:" : " sent, no song, effects:");
    for (i = 0; i < 7; i++) if (asked.effects >> i & 1) { say(" "); say(effects[i]); }
    if (!asked.effects) say(" none");
    say("\n");
  }
  say("\nPart                         Int  Average %: low  middle    high  Highest %: low  middle    high  Block  Over\n");
}

/* Lowest, middle and highest of the passes. */
static void three(const ur_u32 *of) {
  ur_u32 v[MOST_PASSES];
  int i, j;
  for (i = 0; i < passes; i++) {
    for (j = i; j && v[j - 1] > of[i]; j--) v[j] = v[j - 1];
    v[j] = of[i];
  }
  num(percent(v[0]), 16, 2);
  num(percent(v[passes / 2]), 8, 2);
  num(percent(v[passes - 1]), 8, 2);
}

static void row(int p) {
  const char *c;
  int n = 0;
  say(list[p].name);
  for (c = list[p].name; *c; c++) n++;
  for (; n < 29; n++) say(" ");
  say(result[p].open ? "on " : "off");
  three(result[p].average);
  three(result[p].high);
  num(result[p].at, 7, 0);
  num(result[p].over, 6, 0);
  say("\n");
}

/* ---- start and end: a program of the system like any other ---- */

typedef struct { ur_u8 *arena, *chip; const ur_u8 *file; const char *said; } visit;

static int same(const char *a, const char *b, int n) { /* b is in small letters */
  for (; n; n--) if ((*a++ | 0x20) != *b++) return 0;
  return !*b;
}

/* "delay+filter", "all", "none" -> the bits, -1 = no such effect */
static int effect_bits(const char *s) {
  int bits = 0, i, n;
  while (*s) {
    for (n = 0; s[n] && s[n] != '+' && s[n] != ','; n++) {}
    for (i = 0; i < 7 && !same(s, effects[i], n); i++) {}
    if (i < 7) bits |= 1 << i;
    else if (same(s, "all", n)) bits = 127;
    else if (!same(s, "none", n)) return -1;
    s += n;
    if (*s) s++;
  }
  return bits;
}

static ur_u32 limited(const ur_u32 *given, ur_u32 most, ur_u32 or) { return !given ? or : *given > most ? most : *given; }

/* In the moved program, on its own stack. Gives the return code; v->said is the last line. Every way out gives all back. */
static ur_u32 measure(visit *v) {
  static struct { void *next, *before; ur_u8 type; signed char priority; const char *name; void *data, *code; } server; /* struct Interrupt */
  ur_u32 arg[ARGS] = {0}, rc = 20, file = 0, out, args;
  void *dos = (void *)tg_exec(OPEN_LIBRARY, 37, 0, (void *)"dos.library"), *cia = (void *)tg_exec(OPEN_RESOURCE, 0, 0, (void *)"ciab.resource");
  const char *name = NAME;
  int timer = 0, n = 0;
  if (!dos) return rc;
  out = tm_call(dos, DOS_OUTPUT, 0, 0, 0, 0, 0);
  args = tm_call(dos, READ_ARGS, (ur_u32)TEMPLATE, (ur_u32)arg, 0, 0, 0);
  v->said = "Wrong arguments. " TEMPLATE "\nEFFECT: delay reverb distortion chorus filter compressor phaser, joined with +, or all, or none\n";
  if (!args) goto end;
  if (arg[A_TO]) name = (const char *)arg[A_TO];
  blocks = (int)limited((const ur_u32 *)arg[A_BLOCKS], MOST_BLOCKS, BLOCKS);
  passes = (int)limited((const ur_u32 *)arg[A_PASSES], MOST_PASSES, PASSES);
  if (!blocks || !passes) goto end;
  if (!arg[A_ALL] && (arg[A_EFFECT] || arg[A_VOICES] || arg[A_SENT] || arg[A_SONG])) {
    const int bits = arg[A_EFFECT] ? effect_bits((const char *)arg[A_EFFECT]) : 0;
    if (bits < 0) goto end;
    asked.effects = (ur_u8)bits;
    asked.voices = (ur_u8)limited((const ur_u32 *)arg[A_VOICES], TG_TEST_VOICES, 0);
    asked.sent = (ur_u8)limited((const ur_u32 *)arg[A_SENT], asked.voices, 0);
    asked.song = arg[A_SONG] || !asked.voices; /* an effect alone is asked of the song */
    list = &asked;
    count = 1;
  }
  server.type = 2; /* NT_INTERRUPT */
  server.name = "TingTimes";
  server.code = tm_nothing;
  v->said = "Timer A of CIA B is in use by another program.\n";
  if (!cia || tm_call(cia, ADD_ICR, 0, 0, 0, &server, 0)) goto end;
  timer = 1;
  tm_call(cia, ABLE_ICR, 0, 0, 0, 0, 1); /* its interrupt is never let through */
  keep = CIA(0xDE00) & 0xC0;
  CIA(0xDE00) = keep;
  CIA(0xD400) = 255;
  CIA(0xD500) = 255;
  pcr = tm_facts(&cacr);
  v->said = "Needs a 68060.\n";
  if (pcr >> 17 != 0x0430 >> 1) goto end;
  v->said = "The kit does not fit in memory.\n";
  if (!tg_setup(v->arena, v->file, tg_kit_length)) goto end;
  v->said = "Could not write the file.\n";
  rc = 10;
  file = tm_call(dos, DOS_OPEN, (ur_u32)name, 1006, 0, 0, 0); /* MODE_NEWFILE */
  if (!file) goto end;
  tg_press(0);
  head();
  for (;;) {
    tm_call(dos, DOS_WRITE, out, (ur_u32)text, (ur_u32)length, 0, 0);
    if (tm_call(dos, DOS_WRITE, file, (ur_u32)text, (ur_u32)length, 0, 0) != (ur_u32)length) goto end;
    if (part >= count) break;
    for (length = 0; !length;) {
      const int p = part;
      if (step(v->chip + (n ^= 1) * TG_CHANNELS * TG_BLOCK, 1)) row(p);
      tm_call(dos, DOS_DELAY, 1, 0, 0, 0, 0); /* the system: its interrupts first, then every program that waits */
      if (tg_exec(SET_SIGNAL, 0, CTRL_C, 0) & CTRL_C) {
        v->said = "Stopped by Ctrl-C.\n";
        tm_call(dos, DOS_WRITE, file, (ur_u32)v->said, 19, 0, 0);
        goto end;
      }
    }
  }
  v->said = "Done.\n";
  rc = tm_call(dos, DOS_WRITE, file, (ur_u32)v->said, 6, 0, 0) == 6 ? 0 : 10;
end:
  if (file) tm_call(dos, DOS_CLOSE, file, 0, 0, 0, 0);
  if (timer) {
    CIA(0xDE00) = CIA(0xDE00) & 0xC0; /* stopped */
    tm_call(cia, REM_ICR, 0, 0, 0, &server, 0);
  }
  for (n = 0; v->said[n]; n++) {}
  tm_call(dos, DOS_WRITE, out, (ur_u32)v->said, (ur_u32)n, 0, 0);
  if (args) tm_call(dos, FREE_ARGS, args, 0, 0, 0, 0);
  tg_exec(CLOSE_LIBRARY, 0, 0, dos);
  return rc;
}

/* The program as it lies in memory now, for the address `to`. */
void tg_move(ur_u8 *to) {
  const ur_u32 by = (ur_u32)(to - tg_image);
  const ur_u32 *at = tg_relocs;
  ur_u32 n = *at++;
  memcpy(to, tg_image, (size_t)(tg_image_end - tg_image));
  for (; n; n--) *(ur_u32 *)(void *)(to + *at++) += by;
}

/* From the head, started from a shell. The image is moved, so the core lies on a 16 byte border in fast memory as in the player;
 * what is zeroed behind it holds the stack. Gives the return code. */
ur_u32 tg_drawer(const ur_u8 *file) {
  const ur_u32 size = (ur_u32)(tg_end - tg_image) + 16;
  ur_u8 *room = (ur_u8 *)tg_exec(ALLOC_MEM, size, FAST_CLEARED, 0), *arena = (ur_u8 *)tg_exec(ALLOC_MEM, ARENA, FAST_CLEARED, 0);
  ur_u8 *chip = (ur_u8 *)tg_exec(ALLOC_MEM, CHIP_LEN, CHIP_CLEARED, 0);
  ur_u32 rc = 20;
  if (room && arena && chip) {
    ur_u8 *to = (ur_u8 *)(((ur_u32)room + 15) & ~15u);
    visit v = {arena, chip, file, 0};
    ur_u32 stack[3]; /* struct StackSwapStruct: lowest, highest, where it stands */
    stack[1] = stack[2] = (ur_u32)to + (ur_u32)(tg_end - tg_image);
    stack[0] = stack[1] - STACK;
    tg_move(to);
    tg_exec(CACHE_CLEAR, 0, 0, 0);
    rc = tm_swap(stack, to + ((ur_u8 *)(void *)measure - tg_image), &v);
  } else {
    void *dos = (void *)tg_exec(OPEN_LIBRARY, 37, 0, (void *)"dos.library");
    if (dos) {
      tm_call(dos, DOS_WRITE, tm_call(dos, DOS_OUTPUT, 0, 0, 0, 0, 0), (ur_u32)"Needs 4 MB of fast memory.\n", 27, 0, 0);
      tg_exec(CLOSE_LIBRARY, 0, 0, dos);
    }
  }
  if (chip) tg_exec(FREE_MEM, CHIP_LEN, 0, chip);
  if (arena) tg_exec(FREE_MEM, ARENA, 0, arena);
  if (room) tg_exec(FREE_MEM, size, 0, room);
  return rc;
}

/* ---- the check of build.py, on the Mac ---- */

void tg_host_blocks(ur_u8 *out, int n) { for (; n; n--) step(out, 0); }
int tg_host_picture(ur_u8 *to) {
  int p, all;
  head();
  for (p = 0; p < count; p++) row(p);
  say("Done.\n");
  all = length;
  memcpy(to, text, (size_t)all);
  return all;
}
