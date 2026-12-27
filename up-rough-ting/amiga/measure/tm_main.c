/* tm_main.c - times every part of Up Rough Ting on the real 68060 and writes the numbers to a text file. A program for a drawer.
 * It stands in the place of ../tg_main.c: the same head (tg_head.s: tg_visit borrows the machine, tg_leave gives it back), the same
 * kit, song and test voices (tg_play.c), the same sound interrupt (hy_amiga.s). Built and checked by build.py. Page: README.md */
#include <string.h>

#include "tg_play.h"

#define CUSTOM(at) (*(volatile unsigned short *)(0xDFF000 + (at)))
#define CIA(at) (*(volatile ur_u8 *)(0xBF0000 + (at)))
#define FAST_CLEARED 0x10004
#define CHIP_CLEARED 0x10002
#define NAME "T:UpRoughTing-Times.txt"
enum { ARENA = 0x200000, WIDTH = 80, SETTLE = 8, BLOCKS = 384, CASES = 16, TEXT = 8192 }; /* 384 blocks: the song once */
enum { SCREEN = 0x2000, COPPER = 0x7000 };
enum { ALLOC_MEM = -198, FREE_MEM = -210, OPEN_LIBRARY = -552, CLOSE_LIBRARY = -414, OPEN_RESOURCE = -498, CACHE_CLEAR = -636 };
enum { DOS_OPEN = -30, DOS_CLOSE = -36, DOS_WRITE = -48, ADD_ICR = -6, REM_ICR = -12, ABLE_ICR = -18 };

/* tg_head.s, tm_head.s */
extern ur_u8 tg_image[], tg_image_end[], tg_end[], tm_nothing[];
extern const ur_u32 tg_relocs[], tg_kit_length;
ur_u32 tg_exec(int entry, ur_u32 d0, ur_u32 d1, void *a1);
ur_u32 tg_core(void *host, int entry, const ur_u32 a[5], const ur_u32 d[3]);
extern ur_u8 *const volatile tg_chip;
const char *tg_visit(ur_u8 *arena, const ur_u8 *file, ur_u8 *chip);
void tg_leave(const char *text) __attribute__((noreturn));
void tg_say(const char *text);
void tg_sound(const ur_u8 *header, ur_u8 *chip);
int tg_quiet(void);
void tg_loud(int state);
ur_u32 tm_call(void *base, int entry, ur_u32 d1, ur_u32 d2, ur_u32 d3, void *a1, ur_u32 d0);

ur_u32 tg_state[32];        /* hy_amiga.s: blocks, missed blocks, the master level in byte 100 */
ur_u32 tg_vectors[256] __attribute__((aligned(16)));
ur_u32 tg_lost;             /* tg_visit asks: we read no interrupt of CIA A away */

/* Effects are the bits of F1 to F7: Delay, Reverb, Distortion, Chorus, Filter, Compressor, Phaser. */
static const struct { const char *name; ur_u8 effects, song, voices, sent; } cases[CASES] = {
  {"Nothing sounds", 0, 0, 0, 0}, {"Song, no effect", 0, 1, 0, 0}, {"Song, Delay", 1, 1, 0, 0}, {"Song, Reverb", 2, 1, 0, 0},
  {"Song, Distortion", 4, 1, 0, 0}, {"Song, Chorus", 8, 1, 0, 0}, {"Song, Filter", 16, 1, 0, 0}, {"Song, Compressor", 32, 1, 0, 0},
  {"Song, Phaser", 64, 1, 0, 0}, {"Song, Distortion and Filter", 20, 1, 0, 0}, {"Song, all seven", 127, 1, 0, 0},
  {"4 voices, no effect", 0, 0, 4, 0}, {"8 voices, no effect", 0, 0, 8, 0}, {"12 voices, no effect", 0, 0, 12, 0},
  {"12 voices sent, no effect", 0, 0, 12, 12}, {"12 voices sent, all seven", 127, 0, 12, 12},
};
static struct { ur_u32 sum, high, at, late; } result[2][CASES]; /* steps of the timer over BLOCKS blocks; the highest and its block */
static tg_play play;
static volatile int part = CASES; /* CASES: no run is going */
static int run, left;
static ur_u32 missed, revision;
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

/* Begin run 0 (as in the player) or 1 (everything off). The check of build.py calls it too. */
void tg_press(int raw) {
  run = raw & 1;
  memset(result[run], 0, sizeof result[run]);
  left = 0;
  part = 0;
}

/* The keys of the player set the case, so it is the player's own path. */
static void begin(void) {
  int i;
  tg_key(&play, 0x45); /* Esc: silence */
  tg_key(&play, 0x57); /* F8: no effect */
  for (i = 0; i < 7; i++) if (cases[part].effects >> i & 1) tg_key(&play, 0x50 + i);
  for (i = 0; i < cases[part].sent; i++) tg_key(&play, 0x4E);
  for (i = 0; i < cases[part].voices; i++) tg_key(&play, 0x4C);
  if (cases[part].song) tg_key(&play, 0x58);
  left = SETTLE + BLOCKS;
}

/* The counter of CIA B: raster lines of 64 us, 24 bits. The high byte holds the others until the low one is read. The system has it running. */
static ur_u32 lines(void) {
  ur_u32 n = CIA(0xDA00);
  n = n << 8 | CIA(0xD900);
  return n << 8 | CIA(0xD800);
}

/* One block, from the sound interrupt (run 0) or from tg_main (run 1). Timer A of CIA B counts the E clock, 709379 Hz on a PAL machine,
 * down from 65535, so it turns round after 92 ms; the raster lines (45.4 steps each) say how many times it did. */
void tg_play_block(ur_u8 *out) {
  ur_u32 took, rough, from;
  int n;
  if (part >= CASES) return;
  if (!left) begin();
  from = lines();
  CIA(0xDE00) = keep | 0x11; /* load and go */
  tg_block(&play, out);
  CIA(0xDE00) = keep;        /* stopped, so both bytes are of one moment */
  took = 0xFFFF - ((ur_u32)CIA(0xD500) << 8 | CIA(0xD400));
  rough = ((lines() - from) & 0xFFFFFF) * 454 / 10;
  if (rough + 0x8000 > took) took += (rough + 0x8000 - took) & ~0xFFFFu;
  tg_state[0]++;
  n = SETTLE + BLOCKS - left;
  if (n < SETTLE) missed = tg_state[1]; /* the start of the voices is not what a case costs */
  else {
    result[run][part].sum += took;
    if (took > result[run][part].high) { result[run][part].high = took; result[run][part].at = (ur_u32)(n - SETTLE); }
  }
  if (!--left) { result[run][part].late = tg_state[1] - missed; part++; }
}

int tg_setup(ur_u8 *arena, const ur_u8 *file, ur_u32 size) {
  ((ur_u8 *)tg_state)[100] = 255;
  return tg_init(&play, (ur_u8 *)0, (ur_u32)arena, (ur_u32)arena + ARENA, tg_core, 0, file, size);
}

/* The player's screen, empty: 640 by 256, one bitplane. */
static void screen_on(ur_u8 *chip) {
  const ur_u32 at = (ur_u32)chip + SCREEN;
  const unsigned short list[] = {
    0x1FC, 0, 0x106, 0xC00, 0x104, 0, 0x102, 0, 0x100, 0x9200, 0x08E, 0x2C81, 0x090, 0x2CC1, 0x092, 0x3C, 0x094, 0xD4, 0x108, 0, 0x10A, 0,
    0x0E0, (unsigned short)(at >> 16), 0x0E2, (unsigned short)at, 0x180, 0x222, 0x182, 0xEEE, 0xFFFF, 0xFFFE,
  };
  memcpy(chip + COPPER, list, sizeof list);
  CUSTOM(0x080) = (unsigned short)(((ur_u32)chip + COPPER) >> 16);
  CUSTOM(0x082) = (unsigned short)((ur_u32)chip + COPPER);
  CUSTOM(0x088) = 0;
  CUSTOM(0x096) = 0x8380; /* master, bitplanes, copper */
}

/* From tg_visit: in fast RAM, supervisor mode, interrupts and DMA off, the system waits. Ends in tg_leave, which gives all back. */
void tg_main(ur_u8 *arena, const ur_u8 *file, ur_u32 pcr) {
  ur_u8 *chip = tg_chip;
  int n;
  if (pcr >> 17 != 0x0430 >> 1) tg_leave("NEEDS A 68060");
  revision = pcr >> 8 & 255;
  if (!tg_setup(arena, file, tg_kit_length)) tg_leave("THE KIT DOES NOT FIT IN MEMORY");
  keep = CIA(0xDE00) & 0xC0;
  CIA(0xDE00) = keep;
  CIA(0xD400) = 255;
  CIA(0xD500) = 255;

  tg_press(0); /* as in the player: its screen, Paula plays, the level 4 interrupt mixes */
  screen_on(chip);
  tg_sound(play.kit.ram + play.kit.base, chip);
  tg_loud(0x2000);
  while (part < CASES) {}
  tg_quiet();
  CUSTOM(0x09A) = 0x7FFF;
  CUSTOM(0x096) = 0x7FFF;
  CUSTOM(0x09C) = 0x0780; /* only ours: what the system still has to serve waits for it */
  CUSTOM(0x09C) = 0x0780;

  tg_press(1); /* everything off: no interrupt, no DMA, the same two buffers in chip RAM */
  for (n = 0; part < CASES; n ^= 1) {
    CUSTOM(0x180) = (unsigned short)(part * 0x111); /* the sign of life */
    tg_play_block(chip + n * TG_CHANNELS * TG_BLOCK);
  }
  tg_leave(0);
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

static void name(int p) {
  const char *c;
  int n = 0;
  say(cases[p].name);
  for (c = cases[p].name; *c; c++) n++;
  for (; n < 28; n++) say(" ");
}

/* A block of 572 samples at 28604 Hz is 14185.5 steps of the timer; a step is 1.4097 microseconds. */
static ur_u32 scale(ur_u32 value, ur_u32 by, ur_u32 over) { return value / over * by + value % over * by / over; } /* stays in 32 bits */
static ur_u32 percent(ur_u32 steps) { return scale(steps, 20000, 28371); }
static ur_u32 micro(ur_u32 steps) { return scale(steps, 10000, 7094); }

static int report(void) {
  static const char *const head[] = {"\nRun 1: as in the player (its screen, Paula plays, the sound interrupt mixes)\n",
                                     "\nRun 2: everything off (no interrupt, no DMA, the same code and buffers)\n"};
  int r, p;
  length = 0;
  say("Up Rough Ting: the time of one block, measured on this machine\n68060 revision");
  num(revision, 3, 0);
  say(". A block is 572 samples, 20 ms, 100 %. Clock: timer A of CIA B, PAL, 1.41 us a step, and its line counter for blocks over 92 ms.\n"
      "Caches as the system set them. Each part: 384 blocks (the song once) after 8 that are left out.\n"
      "Block: the number of the highest one, from 0. Row: the row of the song that block is in, only for the song.\n");
  for (r = 0; r < 2; r++) {
    say(head[r]);
    say("Part                        Average %  Highest %  Block  Row  Average us  Highest us  Missed\n");
    for (p = 0; p < CASES; p++) {
      const ur_u32 a = result[r][p].sum / BLOCKS, h = result[r][p].high;
      name(p);
      num(percent(a), 9, 2);
      num(percent(h), 11, 2);
      num(result[r][p].at, 7, 0);
      num((result[r][p].at + SETTLE) / 6 % 64, 5, 0); /* tg_play.c: a row is 6 blocks, the song 64 rows; it starts with the left out blocks */
      num(micro(a), 12, 0);
      num(micro(h), 12, 0);
      num(result[r][p].late, 8, 0);
      say("\n");
    }
  }
  say("\nWhat the player's surroundings add: run 1 less run 2, in points of a block\nPart                          Average    Highest\n");
  for (p = 0; p < CASES; p++) {
    name(p);
    for (r = 0; r < 2; r++) {
      const ur_u32 one = r ? result[0][p].high : result[0][p].sum / BLOCKS, two = r ? result[1][p].high : result[1][p].sum / BLOCKS;
      say(one < two ? "   -" : "    ");
      num(percent(one < two ? two - one : one - two), 7, 2);
    }
    say("\n");
  }
  return length;
}

/* ---- start and end: the system runs ---- */

static const char *save(void) {
  void *dos = (void *)tg_exec(OPEN_LIBRARY, 37, 0, (void *)"dos.library");
  const ur_u32 n = (ur_u32)report();
  ur_u32 file, done = 0;
  if (!dos) return "DOS.LIBRARY DOES NOT OPEN";
  file = tm_call(dos, DOS_OPEN, (ur_u32)NAME, 1006, 0, 0, 0); /* MODE_NEWFILE */
  if (file) {
    done = tm_call(dos, DOS_WRITE, file, (ur_u32)text, n, 0, 0) == n;
    if (!tm_call(dos, DOS_CLOSE, file, 0, 0, 0, 0)) done = 0;
  }
  tg_exec(CLOSE_LIBRARY, 0, 0, dos);
  return done ? "THE TIMES ARE IN " NAME : "COULD NOT WRITE " NAME;
}

/* In the moved program. The timer is asked of the system first and handed back after; its interrupt is never let through. */
static const char *measure(ur_u8 *arena, const ur_u8 *file, ur_u8 *chip) {
  static struct { void *next, *before; ur_u8 type; signed char priority; const char *name; void *data, *code; } server; /* struct Interrupt */
  void *cia = (void *)tg_exec(OPEN_RESOURCE, 0, 0, (void *)"ciab.resource");
  const char *said;
  server.type = 2; /* NT_INTERRUPT */
  server.name = "Up Rough Ting";
  server.code = tm_nothing;
  if (!cia || tm_call(cia, ADD_ICR, 0, 0, 0, &server, 0)) return "TIMER A OF CIA B IS IN USE BY ANOTHER PROGRAM";
  tm_call(cia, ABLE_ICR, 0, 0, 0, 0, 1);
  said = tg_visit(arena, file, chip);
  CIA(0xDE00) = CIA(0xDE00) & 0xC0; /* stopped */
  tm_call(cia, REM_ICR, 0, 0, 0, &server, 0);
  return said ? said : save();
}

/* The program as it lies in memory now, for the address `to`. */
void tg_move(ur_u8 *to) {
  const ur_u32 by = (ur_u32)(to - tg_image);
  const ur_u32 *at = tg_relocs;
  ur_u32 n = *at++;
  memcpy(to, tg_image, (size_t)(tg_image_end - tg_image));
  for (; n; n--) *(ur_u32 *)(void *)(to + *at++) += by;
}

/* From the head, when the program is started. The image is moved, so the core lies as it does in the player. */
void tg_drawer(const ur_u8 *file) {
  const ur_u32 size = (ur_u32)(tg_end - tg_image) + 16;
  ur_u8 *room = (ur_u8 *)tg_exec(ALLOC_MEM, size, FAST_CLEARED, 0), *arena = (ur_u8 *)tg_exec(ALLOC_MEM, ARENA, FAST_CLEARED, 0);
  ur_u8 *chip = (ur_u8 *)tg_exec(ALLOC_MEM, CHIP_LEN, CHIP_CLEARED, 0);
  const char *said = "NEEDS 4 MB OF FAST MEMORY";
  if (room && arena && chip) {
    ur_u8 *to = (ur_u8 *)(((ur_u32)room + 15) & ~15u);
    tg_move(to);
    tg_exec(CACHE_CLEAR, 0, 0, 0);
    said = ((const char *(*)(ur_u8 *, const ur_u8 *, ur_u8 *))(void *)(to + ((ur_u8 *)(void *)measure - tg_image)))(arena, file, chip);
  }
  tg_say(said);
  if (chip) tg_exec(FREE_MEM, CHIP_LEN, 0, chip);
  if (arena) tg_exec(FREE_MEM, ARENA, 0, arena);
  if (room) tg_exec(FREE_MEM, size, 0, room);
}

/* ---- what the head also asks for: no boot disk here, and the check of build.py ---- */

void tg_boot(void *io) { (void)io; for (;;) {} }
ur_u32 tg_sum(const ur_u8 *file, ur_u32 size) { (void)file; return size; }
void tg_host_blocks(ur_u8 *out, int count) { for (; count; count--) tg_play_block(out); }
int tg_host_picture(ur_u8 *to) { const int n = report(); memcpy(to, text, (size_t)n); return n; }
ur_u32 tg_host_memory(int which) { (void)which; return 0; }
