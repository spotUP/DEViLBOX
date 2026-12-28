/* tg_main.c - Up Rough Ting on the Amiga: the engine test, a boot disk or a program in a drawer. It shows as plain text what the engine costs.
 * Built by tools/up-rough-ting-amiga.py for a 68060, no library. The boot block loads the program to chip RAM; tg_boot copies it to
 * fast RAM, reads the kit from the disk and goes on there without the system. The mixer's interrupt is that of amiga-hybrid/amiga/hy_amiga.s.
 * From a drawer tg_drawer() borrows the machine from the system instead, and Esc gives it back.
 * Page: up-rough-ting/amiga/README.md */
#include <string.h>

#include "tg_play.h"

#define CUSTOM(at) (*(volatile unsigned short *)(0xDFF000 + (at)))
#define CIA(at) (*(volatile ur_u8 *)(0xBF0000 + (at)))
#define ALLOC_MEM (-198)
#define FREE_MEM (-210)
#define DO_IO (-456)
#define CACHE_CLEAR (-636)
#define FAST_CLEARED 0x10004
#define CHIP_CLEARED 0x10002
enum { ARENA = 0x200000, WIDTH = 80, QUEUE = 32, SETTLE = 8 };
enum { SCREEN = 0x2000, COPPER = 0x7000 }; /* behind the audio buffers at CHIP_BASE, see the tool */

typedef struct { ur_u8 head[28]; unsigned short command; ur_u8 flags, error; ur_u32 actual, length; ur_u8 *data; ur_u32 offset; } request; /* IOStdReq */

/* tg_head.s */
extern ur_u8 tg_image[], tg_image_end[], tg_end[], screen_font[];
extern const ur_u32 tg_relocs[], tg_kit_length, tg_kit_disk, tg_kit_sum;
ur_u32 tg_exec(int entry, ur_u32 d0, ur_u32 d1, void *a1);
ur_u32 tg_core(void *host, int entry, const ur_u32 a[5], const ur_u32 d[3]);
void tg_run(ur_u8 *arena, ur_u8 *file);
extern ur_u8 *const volatile tg_chip; /* 0: started from the disk */
const char *tg_visit(ur_u8 *arena, const ur_u8 *file, ur_u8 *chip);
void tg_leave(const char *text) __attribute__((noreturn));
void tg_say(const char *text);
void tg_caches(void);
void tg_sound(const ur_u8 *header, ur_u8 *chip);
int tg_quiet(void);         /* no interrupts; gives the state before for tg_loud */
void tg_loud(int state);

ur_u32 tg_state[32];        /* what hy_amiga.s sees as the state of the core: blocks, missed blocks, the master level in byte 100 */
ur_u32 tg_vectors[256] __attribute__((aligned(16)));
ur_u32 tg_lost;             /* interrupts of CIA A that are the system's */
static tg_play play;
static volatile ur_u8 queue[QUEUE];
static volatile unsigned written, taken;
static ur_u32 sum, blocks, highest, missed, settle;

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

/* ---- the sound, in the level 4 interrupt ---- */

/* The counter of CIA B: raster lines of 64 us, 24 bits. The high byte holds the others until the low one is read. */
static ur_u32 lines(void) {
  ur_u32 n = CIA(0xDA00);
  n = n << 8 | CIA(0xD900);
  return n << 8 | CIA(0xD800);
}

void tg_press(int raw) { queue[written % QUEUE] = (ur_u8)raw; written++; }

/* No entry of the kit may run beside the mixer, so the keys come in here. -> the raster lines it took */
static ur_u32 timed_block(ur_u8 *out) {
  const ur_u32 from = lines();
  ur_u32 took;
  for (; taken != written; taken++) if (tg_key(&play, queue[taken % QUEUE])) {
    sum = blocks = highest = 0;
    settle = SETTLE; /* the start of the voices is not what a case costs */
  }
  tg_block(&play, out);
  tg_state[0]++;
  took = (lines() - from) & 0xFFFFFF;
  if (settle) { settle--; missed = tg_state[1]; return took; }
  sum += took;
  blocks++;
  if (took > highest) highest = took;
  if (sum > 1000000) { sum /= 2; blocks /= 2; } /* tenths() must stay in 32 bits */
  return took;
}

void tg_play_block(ur_u8 *out) { tg_load(&play, timed_block(out) * 2, 625); } /* the overload rule; a block lasts 312.5 lines */

int tg_setup(ur_u8 *arena, const ur_u8 *file, ur_u32 length) {
  ((ur_u8 *)tg_state)[100] = 255;
  return tg_init(&play, (ur_u8 *)0, (ur_u32)arena, (ur_u32)arena + ARENA, tg_core, 0, file, length);
}

/* ---- the screen ---- */

static void put(ur_u8 *chip, int row, int column, const char *text) {
  int i;
  for (; *text; text++, column++) {
    const int c = *text >= 'a' && *text <= 'z' ? *text - 64 : *text >= 32 && *text <= 96 ? *text - 32 : 0; /* the font has capitals only */
    for (i = 0; i < 8; i++) chip[SCREEN + (row * 8 + i) * WIDTH + column] = screen_font[c * 8 + i];
  }
}

/* `digits` places with blanks in front; `tenths` puts a point before the last one. */
static void number(ur_u8 *chip, int row, int column, ur_u32 value, int digits, int tenths) {
  char text[12];
  int i = digits + tenths, least = tenths ? digits - 2 : digits - 1;
  text[i--] = 0;
  for (; i >= 0; i--) {
    if (tenths && i == digits - 1) { text[i] = '.'; continue; }
    text[i] = (char)(value || i >= least ? '0' + value % 10 : ' ');
    value /= 10;
  }
  put(chip, row, column, text);
}

static ur_u32 tenths(ur_u32 raster, ur_u32 count) { return count ? raster * 2000 / (count * 625) : 0; } /* a block lasts 312.5 lines */

static void picture(ur_u8 *chip) {
  static const char *const text[] = {
    "UP ROUGH TING ON THE AMIGA", "", "VOICES SOUNDING", "TEST VOICES", "SENT TO THE EFFECT", "SONG", "EFFECTS", "STOPPED FOR OVERLOAD",
    "CPU LOAD OF A BLOCK          AVERAGE        %     HIGHEST        %", "MISSED BLOCKS", "BLOCKS MEASURED", "",
    "ARROW UP, DOWN      MORE, FEWER TEST VOICES", "ARROW RIGHT, LEFT   MORE, FEWER OF THEM GO TO THE EFFECT",
    "F1 DELAY   F2 REVERB   F3 DISTORTION   F4 CHORUS   F5 FILTER   F6 COMPRESSOR",
    "F7 PHASER  F8 ALL EFFECTS OFF   F9 SONG   F10 MEASURE ANEW   ESC SILENCE", "",
    "PADS: THE KEY ROWS FROM 1, Q, A AND Z ARE THE GROUPS A, B, C AND D", "PADS OF C AND D ARE LOOPS: THE SAME KEY STOPS THEM",
    "KEYPAD 8, 2: CHOOSE A CONTROL   4, 6: TURN IT   0: LOOP ONE BAR",
  };
  int i;
  memset(chip + SCREEN, 0, 256 * WIDTH);
  for (i = 0; i < (int)(sizeof text / sizeof *text); i++) put(chip, 1 + i, 2, text[i]);
}

void tg_show(ur_u8 *chip) {
  static const char *const names[] = {"DELAY ", "REVERB ", "DISTORTION ", "CHORUS ", "FILTER ", "COMPRESSOR ", "PHASER "};
  const int state = tg_quiet();
  const ur_u32 s = sum, n = blocks, h = highest, m = tg_state[1] - missed;
  const int voices = tg_sounding(&play);
  int i, column = 23, value;
  const char *const knob = tg_knob(&play, &value);
  tg_loud(state);
  put(chip, 12, 2, "CONTROL                                           SONG, BAR    OF     (0: ALL)");
  put(chip, 12, 23, knob);
  number(chip, 12, 42, (ur_u32)value, 5, 0);
  number(chip, 12, 61, (ur_u32)play.bar, 3, 0);
  number(chip, 12, 68, (ur_u32)play.bars, 3, 0);
  number(chip, 3, 23, (ur_u32)voices, 2, 0);
  number(chip, 4, 23, (ur_u32)play.voices, 2, 0);
  number(chip, 5, 23, (ur_u32)(play.sent < play.voices ? play.sent : play.voices), 2, 0);
  put(chip, 6, 23, play.song ? "PLAYS" : "OFF  ");
  put(chip, 7, 23, "                                                       ");
  if (!play.effects) put(chip, 7, 23, "NONE");
  for (i = 0; i < 7; i++) if (play.effects >> i & 1) { const char *c; put(chip, 7, column, names[i]); for (c = names[i]; *c; c++) column++; }
  put(chip, 8, 23, play.keep ? "RULE OFF (HELP)                                        " : play.stopped ? "                                                       " : "NONE (HELP: RULE OFF)                                  ");
  for (i = 0, column = 23; i < 7; i++) if (play.stopped >> i & 1) { const char *c; put(chip, 8, column, names[i]); for (c = names[i]; *c; c++) column++; }
  number(chip, 9, 39, tenths(s, n), 5, 1);
  number(chip, 9, 60, tenths(h, 1), 5, 1);
  number(chip, 10, 20, m, 6, 0);
  number(chip, 11, 20, n, 6, 0);
}

/* 640 by 256, one bitplane. */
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

static void fail(const char *text) {
  ur_u8 *chip = (ur_u8 *)CHIP_BASE;
  if (tg_chip) tg_leave(text);
  CUSTOM(0x09A) = 0x7FFF;
  CUSTOM(0x096) = 0x7FFF;
  memset(chip + SCREEN, 0, 256 * WIDTH);
  put(chip, 1, 2, "UP ROUGH TING ON THE AMIGA");
  put(chip, 4, 2, text);
  screen_on(chip);
  for (;;) {}
}

/* ---- start ---- */

/* The program as it lies in memory now, for the address `to`. */
void tg_move(ur_u8 *to) {
  const ur_u32 by = (ur_u32)(to - tg_image);
  const ur_u32 *at = tg_relocs;
  ur_u32 n = *at++;
  memcpy(to, tg_image, (size_t)(tg_image_end - tg_image));
  for (; n; n--) *(ur_u32 *)(void *)(to + *at++) += by;
}

ur_u32 tg_sum(const ur_u8 *file, ur_u32 length) { /* FNV-1a over longwords, as checksum of hy_screen.i */
  const ur_u32 *at = (const ur_u32 *)(const void *)file;
  ur_u32 total = 0x811C9DC5;
  for (length = (length + 3) / 4; length; length--) total = (total ^ *at++) * 16777619u;
  return total;
}

/* In chip RAM, the system runs. */
void tg_boot(request *io) {
  const ur_u32 length = (tg_kit_length + 511) & ~511u;
  ur_u8 *to, *arena, *file;
  if (*(unsigned short *)(*(ur_u8 **)4 + 20) < 37) fail("NEEDS KICKSTART 2 OR BETTER");
  to = (ur_u8 *)tg_exec(ALLOC_MEM, (ur_u32)(tg_end - tg_image) + 16, FAST_CLEARED, 0);
  arena = (ur_u8 *)tg_exec(ALLOC_MEM, ARENA, FAST_CLEARED, 0);
  file = (ur_u8 *)tg_exec(ALLOC_MEM, length, FAST_CLEARED, 0);
  if (!to || !arena || !file) fail("NEEDS 4 MB OF FAST MEMORY");
  io->command = 2; /* CMD_READ */
  io->data = file; io->length = length; io->offset = tg_kit_disk;
  tg_exec(DO_IO, 0, 0, io);
  if (io->error) fail("THE DISK CANNOT BE READ");
  io->command = 9; /* TD_MOTOR */
  io->length = 0;
  tg_exec(DO_IO, 0, 0, io);
  if (tg_sum(file, tg_kit_length) != tg_kit_sum) fail("THE KIT ON THE DISK IS DAMAGED");
  to = (ur_u8 *)(((ur_u32)to + 15) & ~15u);
  tg_move(to);
  tg_exec(CACHE_CLEAR, 0, 0, 0);
  ((void (*)(ur_u8 *, ur_u8 *))(void *)(to + ((ur_u8 *)(void *)tg_run - tg_image)))(arena, file);
}

/* The system runs, and what it gives goes back to it. The image is moved here too, so the core lies as it does from the disk. */
void tg_drawer(const ur_u8 *file) {
  const ur_u32 size = (ur_u32)(tg_end - tg_image) + 16;
  ur_u8 *room = (ur_u8 *)tg_exec(ALLOC_MEM, size, FAST_CLEARED, 0), *arena = (ur_u8 *)tg_exec(ALLOC_MEM, ARENA, FAST_CLEARED, 0);
  ur_u8 *chip = (ur_u8 *)tg_exec(ALLOC_MEM, CHIP_LEN, CHIP_CLEARED, 0);
  const char *text = "NEEDS 4 MB OF FAST MEMORY";
  if (room && arena && chip) {
    ur_u8 *to = (ur_u8 *)(((ur_u32)room + 15) & ~15u);
    tg_move(to);
    tg_exec(CACHE_CLEAR, 0, 0, 0);
    text = ((const char *(*)(ur_u8 *, const ur_u8 *, ur_u8 *))(void *)(to + ((ur_u8 *)(void *)tg_visit - tg_image)))(arena, file, chip);
  }
  if (text) tg_say(text);
  if (chip) tg_exec(FREE_MEM, CHIP_LEN, 0, chip);
  if (arena) tg_exec(FREE_MEM, ARENA, 0, arena);
  if (room) tg_exec(FREE_MEM, size, 0, room);
}

/* The keyboard sends a byte and waits until its data line has been held low for 85 us. */
static void keyboard(void) {
  int raw, i, line;
  const int why = CIA(0xED01); /* reading it clears it */
  tg_lost |= why & 0x17;
  if (!(why & 8)) return;
  raw = CIA(0xEC01) ^ 255;
  CIA(0xEE01) |= 0x40;
  for (i = 0; i < 3; i++) { line = CUSTOM(0x006) >> 8; while (CUSTOM(0x006) >> 8 == line) {} }
  CIA(0xEE01) &= (ur_u8)~0x40;
  raw = (raw >> 1 | raw << 7) & 255;
  if (tg_chip) {
    if (raw == 0xC5) tg_leave(0); /* Esc goes up, so the system does not see half a key */
    if ((raw & 127) == 0x46) raw ^= 0x46 ^ 0x45; /* Del is silence here */
  }
  tg_press(raw);
}

/* In fast RAM, in supervisor mode, no system and no interrupts. pcr: the processor's own register, 0 = it has none. */
void tg_main(ur_u8 *arena, const ur_u8 *file, ur_u32 pcr) {
  ur_u8 *chip = tg_chip ? tg_chip : (ur_u8 *)CHIP_BASE;
  ur_u32 shown = 0;
  if (pcr >> 17 != 0x0430 >> 1) fail("NEEDS A 68060"); /* 0430, or 0431 without FPU */
  if (!tg_chip) tg_caches();
  if (!tg_setup(arena, file, tg_kit_length)) fail("THE KIT DOES NOT FIT IN MEMORY");
  picture(chip);
  if (tg_chip) {
    put(chip, 16, 63, "DEL"); /* in place of ESC */
    put(chip, 17, 2, "ESC BACK TO THE WORKBENCH");
  }
  put(chip, 1, 50, "68060 REVISION");
  number(chip, 1, 65, pcr >> 8 & 255, 2, 0);
  screen_on(chip);
  if (!tg_chip) { /* the system has it running */
    CIA(0xDF00) &= 0x7F; /* start the counter of lines(): a write to the high byte stops it, one to the low byte lets it run */
    CIA(0xDA00) = CIA(0xD900) = CIA(0xD800) = 0;
  }
  tg_sound(play.kit.ram + play.kit.base, chip);
  tg_loud(0x2000);
  for (;;) {
    keyboard();
    if (tg_state[0] - shown < 5) continue;
    shown = tg_state[0];
    tg_show(chip);
  }
}

/* The check of the tool, see tg_head.s. Without the overload rule: Musashi's clock is not that of a 68060, so the rule would stop effects by chance. */
void tg_host_picture(ur_u8 *chip) { picture(chip); tg_show(chip); }
void tg_host_blocks(ur_u8 *out, int count) { for (; count; count--, out += TG_CHANNELS * TG_BLOCK) timed_block(out); }
ur_u32 tg_host_memory(int which) { return which ? play.kit.free - play.kit.base : play.kit.samples - play.kit.base; }
