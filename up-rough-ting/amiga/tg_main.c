/* tg_main.c - Up Rough Ting on the Amiga: the engine test, a boot disk or a program in a drawer. Its screen shows what plays and what the engine costs.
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
enum { SCREEN = 0x2000, PLANE2 = 0x7000, COPPER = 0xC000, SCROLL = 0xC400 }; /* behind the audio buffers at CHIP_BASE, see the tool: two bitplanes, the copper list, the text of the scroller */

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
static volatile ur_u32 last;          /* raster lines of the block made last */
static const ur_u8 *volatile heard;   /* that block: four channels behind each other */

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
  last = took;
  heard = out;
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

/* ---- the screen: 640 by 256 in two bitplanes, after thoughts/shared/design/player-ui/player-screens.html ----
 * Song data at the top, the bars with their caps, the scroller at the bottom. Every number is one this program has measured or set.
 * The fetch starts 32 pixels early (DDFSTRT $34), so the scroller can move by single pixels; the other rows hide those 4 bytes. */

enum { TEXT = 1, DIM, AMBER, LIT };               /* colours 1 to 3, and dark letters on a field of colour 3 */
enum { ROWS = 32, EARLY = 4, FETCHED = WIDTH + EARLY, BAR_AT = 18, BAR_BYTES = 48, BAR = BAR_BYTES * 8, ROW_SCROLL = 30 };
static const char message[] =
  "UP ROUGH TING ON THE AMIGA  -  THE ENGINE TEST  -  PADS: THE KEY ROWS FROM 1, Q, A AND Z ARE THE GROUPS A, B, C AND D  -  "
  "THE PADS OF C AND D ARE LOOPS: THE SAME KEY STOPS THEM  -  F1 TO F7 SWITCH THE EFFECTS, F8 SWITCHES ALL OF THEM OFF  -  "
  "F9 STARTS AND STOPS THE SONG  -  KEYPAD 8 AND 2 CHOOSE A CONTROL, 4 AND 6 TURN IT, 0 LOOPS ONE BAR  -  F10 MEASURES ANEW  -  "
  "HELP SWITCHES THE OVERLOAD RULE: WHEN A BLOCK TAKES TOO LONG THE NEWEST EFFECT STOPS, AND IT COMES BACK BY ITSELF   -    ";
enum { LETTERS = sizeof message - 1, STRIDE = LETTERS + FETCHED + 4 };
typedef char whole_words[LETTERS % 4 ? -1 : 1];   /* the scroller starts again on a word of 16 low resolution pixels */
typedef char scroller_fits[SCROLL + 8 * STRIDE <= CHIP_LEN ? 1 : -1];

static unsigned short shadow[ROWS * WIDTH];       /* what each cell shows + 1 */
static unsigned short *scroll_words, *missed_colour; /* the words of the copper list that change */
static struct { int now, cap, hold, shown, shown_cap; } level[3]; /* output left, right, load: pixels of BAR */
static ur_u32 scroll, peaked;

static int glyph(int c) { return c >= 'a' && c <= 'z' ? c - 64 : c >= 32 && c <= 96 ? c - 32 : 0; } /* the font has capitals only */

static void put(ur_u8 *chip, int ink, int row, int column, const char *text) {
  int i;
  for (; *text && column < WIDTH; text++, column++) {
    const int c = glyph(*text);
    const unsigned short cell = (unsigned short)((ink << 8 | c) + 1);
    ur_u8 *one = chip + SCREEN + row * 8 * WIDTH + column;
    if (shadow[row * WIDTH + column] == cell) continue; /* chip RAM is slow */
    shadow[row * WIDTH + column] = cell;
    for (i = 0; i < 8; i++, one += WIDTH) {
      const ur_u8 g = screen_font[c * 8 + i];
      one[0] = ink == LIT ? (ur_u8)~g : ink == DIM ? 0 : g;
      one[PLANE2 - SCREEN] = ink == LIT ? (ur_u8)~g : ink == TEXT ? 0 : g;
    }
  }
}

/* `digits` figures with blanks in front, `places` of them behind a point. */
static void number(ur_u8 *chip, int ink, int row, int column, ur_u32 value, int digits, int places) {
  char text[12];
  int at = digits + (places > 0), shown = 0, dot = places > 0;
  text[at] = 0;
  while (at--) {
    if (dot && shown == places) { text[at] = '.'; dot = 0; continue; }
    text[at] = (char)(value || shown <= places ? '0' + value % 10 : ' ');
    value /= 10;
    shown++;
  }
  put(chip, ink, row, column, text);
}

static ur_u32 tenths(ur_u32 raster, ur_u32 count) { return count ? raster * 2000 / (count * 625) : 0; } /* a block lasts 312.5 lines */

static void clear(ur_u8 *chip) {
  memset(chip + SCREEN, 0, CHIP_LEN - SCREEN);
  memset(shadow, 0, sizeof shadow);
  memset(level, 0, sizeof level);
  level[0].shown = level[1].shown = level[2].shown = -1;
  scroll_words = missed_colour = 0;
}

static const char *const effect_names[] = {"DELAY", "REVERB", "DISTORTION", "CHORUS", "FILTER", "COMPRESSOR", "PHASER"};

/* What never changes. */
static void picture(ur_u8 *chip) {
  static const struct { ur_u8 ink, row, column; const char *text; } text[] = {
    {AMBER, 1, 2, "UP ROUGH TING"}, {DIM, 1, 17, "ON THE AMIGA"},
    {DIM, 2, 2, "SONG"}, {DIM, 2, 26, "F9"}, {DIM, 2, 30, "TEMPO"}, {DIM, 2, 43, "BPM"}, {DIM, 2, 49, "BAR"}, {DIM, 2, 56, "OF"}, {DIM, 2, 63, "LOOP"},
    {DIM, 3, 2, "PAULA"}, {TEXT, 3, 11, "BITS"}, {TEXT, 3, 23, "HZ"}, {DIM, 3, 30, "VOLUME"}, {DIM, 3, 49, "VOICES SOUNDING"},
    {DIM, 5, 2, "A"}, {DIM, 6, 2, "B"}, {DIM, 7, 2, "C"}, {DIM, 8, 2, "D"},
    {DIM, 5, 44, "TEST VOICES"}, {DIM, 5, 65, "ARROW UP, DOWN"}, {DIM, 6, 44, "TO THE EFFECTS"}, {DIM, 6, 65, "RIGHT, LEFT"},
    {DIM, 7, 44, "* RETURN"}, {DIM, 8, 44, "* SPACE, RIGHT SHIFT"}, {DIM, 9, 2, "C AND D ARE LOOPS: THE SAME KEY STOPS THEM"},
    {DIM, 11, 2, "KEY"}, {DIM, 11, 6, "EFFECT"}, {DIM, 11, 19, "STATE"}, {DIM, 11, 28, "CONTROLS"}, {DIM, 11, 47, "KEYPAD 8, 2 CHOOSE   4, 6 TURN"},
    {DIM, 12, 2, "F1"}, {DIM, 13, 2, "F2"}, {DIM, 14, 2, "F3"}, {DIM, 15, 2, "F4"}, {DIM, 16, 2, "F5"}, {DIM, 17, 2, "F6"}, {DIM, 18, 2, "F7"},
    {DIM, 19, 2, "F8"}, {DIM, 19, 6, "ALL EFFECTS OFF"}, {DIM, 19, 28, "OVERLOAD RULE"}, {DIM, 19, 47, "HELP"}, {DIM, 19, 55, "KEYPAD 0  LOOP ONE BAR"},
    {TEXT, 21, 2, "OUTPUT LEFT"}, {TEXT, 21, 72, "OF 127"}, {TEXT, 22, 2, "OUTPUT RIGHT"}, {TEXT, 22, 72, "OF 127"}, {TEXT, 23, 2, "PROCESSOR LOAD"}, {TEXT, 23, 74, "%"},
    {DIM, 24, 2, "AVERAGE"}, {DIM, 24, 17, "%"}, {DIM, 24, 20, "HIGHEST"}, {DIM, 24, 35, "%"}, {DIM, 24, 38, "BLOCKS MEASURED"}, {DIM, 24, 62, "F10 MEASURE ANEW"},
    {AMBER, 26, 2, "MISSED BLOCKS"},
  };
  static const ur_u8 rules[] = {4, 10, 20, 28};
  int i, y;
  clear(chip);
  for (i = 0; i < (int)(sizeof text / sizeof *text); i++) put(chip, text[i].ink, text[i].row, text[i].column, text[i].text);
  for (i = 0; i < (int)sizeof rules; i++) memset(chip + PLANE2 + (rules[i] * 8 + 3) * WIDTH + 2, 255, WIDTH - 4);
  put(chip, DIM, 9, 50, tg_chip ? "DEL: SILENCE   ESC: WORKBENCH" : "ESC: SILENCE");
  for (i = 0; i < STRIDE; i++) for (y = 0; y < 8; y++) chip[SCROLL + y * STRIDE + i] = screen_font[glyph(message[i % LETTERS]) * 8 + y];
}

/* A bar of `fill` pixels in colour 3 and its cap, 4 pixels of colour 2, at `cap`. */
static void meter(ur_u8 *chip, int which, int row) {
  ur_u8 one[BAR_BYTES], two[BAR_BYTES];
  const int fill = level[which].now, cap = level[which].cap > BAR - 4 ? BAR - 4 : level[which].cap;
  int i;
  if (fill == level[which].shown && cap == level[which].shown_cap) return;
  level[which].shown = fill;
  level[which].shown_cap = cap;
  for (i = 0; i < BAR_BYTES; i++) one[i] = two[i] = fill - i * 8 >= 8 ? 255 : fill - i * 8 <= 0 ? 0 : (ur_u8)(0xFF00 >> (fill - i * 8));
  for (i = cap; i < cap + 4; i++) { one[i >> 3] &= (ur_u8)~(128 >> (i & 7)); two[i >> 3] |= (ur_u8)(128 >> (i & 7)); }
  for (i = 1; i < 7; i++) {
    memcpy(chip + SCREEN + (row * 8 + i) * WIDTH + BAR_AT, one, BAR_BYTES);
    memcpy(chip + PLANE2 + (row * 8 + i) * WIDTH + BAR_AT, two, BAR_BYTES);
  }
}

static int peak(const ur_u8 *at) {
  int i, most = 0;
  for (i = 0; i < TG_BLOCK; i++) {
    const int v = (signed char)at[i];
    if (v > most) most = v; else if (-v > most) most = -v;
  }
  return most > 127 ? 127 : most;
}

/* The bars as the design moves them: up at once, down in a line; the cap stays 32 frames, then falls. The cap of the load is
 * the highest load measured, and stays. Output: the high bytes of the block made last, as Paula gets them. */
static void meters(ur_u8 *chip) {
  const ur_u8 *const block = heard;
  const ur_u8 *const header = play.kit.ram + play.kit.base;
  static int target[3];
  int i;
  if (block && peaked != tg_state[0]) { /* without a new block the bars stay */
    peaked = tg_state[0];
    target[0] = peak(block);
    target[1] = peak(block + TG_BLOCK);
    if (header[7] & 1) { /* 8 bits: all four channels carry sound, 0 and 3 are left */
      const int left = peak(block + 3 * TG_BLOCK), right = peak(block + 2 * TG_BLOCK);
      if (left > target[0]) target[0] = left;
      if (right > target[1]) target[1] = right;
    }
    target[0] *= 3;
    target[1] *= 3;
  }
  target[2] = (int)(last * 768 / 625);
  for (i = 0; i < 3; i++) {
    const int to = target[i] > BAR ? BAR : target[i];
    level[i].now = to > level[i].now - 6 ? to : level[i].now - 6;
    if (level[i].now >= level[i].cap) { level[i].cap = level[i].now; level[i].hold = 32; }
    else if (level[i].hold) level[i].hold--;
    else level[i].cap -= level[i].cap > 2 ? 2 : level[i].cap;
  }
  level[2].cap = (int)(highest * 768 / 625 > BAR ? BAR : highest * 768 / 625);
  for (i = 0; i < 3; i++) meter(chip, i, 21 + i);
}

/* Once a frame: the scroller goes 1 pixel of the design's 320 to the left, the step of BPLCON1; that is 2 of the 640. */
static void frame(ur_u8 *chip) {
  const ur_u32 at = (ur_u32)chip + SCROLL + 4 * (scroll >> 4);
  if (scroll_words) {
    scroll_words[0] = (unsigned short)(at >> 16);
    scroll_words[2] = (unsigned short)at;
    scroll_words[4] = (unsigned short)(15 - (scroll & 15));
  }
  scroll = scroll + 1 < LETTERS * 4 ? scroll + 1 : 0;
  meters(chip);
}

void tg_show(ur_u8 *chip) {
  static const char *const caps[] = {"1234567890-=", "QWERTYUIOP[]", "ASDFGHJKL;'*", "ZXCVBNM,./**"};
  const ur_u8 *const header = play.kit.ram + play.kit.base; /* the song header the kit has made, see hy_amiga.s */
  const int state = tg_quiet();
  const ur_u32 s = sum, n = blocks, h = highest, m = tg_state[1] - missed, took = last;
  const int voices = tg_sounding(&play);
  int pads[4], values[16], i, j, j_unused;
  for (i = 0; i < 4; i++) pads[i] = ur_sounding(&play.kit, 12 * i);
  for (i = 0; i < 16; i++) (void)tg_knob_at(&play, i, values + i);
  tg_loud(state);
  put(chip, TEXT, 2, 7, play.lanes ? "OF THE KIT" : "BUILT IN  ");
  put(chip, play.song ? LIT : DIM, 2, 18, play.song ? " PLAYS " : " OFF   ");
  number(chip, play.knob == 0 ? LIT : TEXT, 2, 36, (ur_u32)values[0], 5, 2);
  number(chip, TEXT, 2, 53, (ur_u32)(play.row / 16 + 1), 2, 0);
  number(chip, TEXT, 2, 59, (ur_u32)play.bars, 2, 0);
  put(chip, TEXT, 2, 68, play.bar ? "BAR     " : "ALL BARS");
  if (play.bar) number(chip, TEXT, 2, 71, (ur_u32)play.bar, 3, 0);
  number(chip, TEXT, 3, 8, header[7] & 1 ? 8 : 14, 2, 0);
  number(chip, TEXT, 3, 16, (header[8] << 8 | header[9]) ? 3546895u / (ur_u32)(header[8] << 8 | header[9]) : 0, 6, 0); /* the PAL clock by the period */
  number(chip, play.knob == 1 ? LIT : TEXT, 3, 37, (ur_u32)values[1], 5, 0);
  number(chip, TEXT, 3, 65, (ur_u32)voices, 2, 0);
  for (i = 0; i < 4; i++) for (j = 0; j < 12; j++) {
    const char key[4] = {' ', caps[i][j], ' ', 0};
    put(chip, pads[i] >> j & 1 ? LIT : TEXT, 5 + i, 5 + 3 * j, key);
  }
  number(chip, TEXT, 5, 61, (ur_u32)play.voices, 2, 0);
  number(chip, TEXT, 6, 61, (ur_u32)(play.sent < play.voices ? play.sent : play.voices), 2, 0);
  for (i = 0; i < 7; i++) {
    const int on = play.effects >> i & 1, held = play.stopped >> i & 1;
    put(chip, on ? TEXT : DIM, 12 + i, 6, effect_names[i]);
    if (held) put(chip, AMBER, 12 + i, 19, "STOPPED");
    else { put(chip, on ? LIT : DIM, 12 + i, 19, on ? " ON " : "OFF "); put(chip, DIM, 12 + i, 23, "   "); }
    for (j = 0; j < 2; j++) {
      const char *name = tg_knob_at(&play, 2 + 2 * i + j, &j_unused);
      while (*name && *name != ' ') name++; /* "Delay Time": the row has said Delay */
      put(chip, DIM, 12 + i, j ? 52 : 28, name + (*name != 0));
      number(chip, play.knob == 2 + 2 * i + j ? LIT : on ? TEXT : DIM, 12 + i, j ? 69 : 45, (ur_u32)values[2 + 2 * i + j], 4, 0);
    }
  }
  put(chip, play.keep ? AMBER : TEXT, 19, 42, play.keep ? "OFF" : "ON ");
  number(chip, TEXT, 21, 68, (ur_u32)level[0].cap / 3, 3, 0);
  number(chip, TEXT, 22, 68, (ur_u32)level[1].cap / 3, 3, 0);
  number(chip, TEXT, 23, 67, tenths(took, 1), 5, 1);
  number(chip, TEXT, 24, 10, tenths(s, n), 5, 1);
  number(chip, TEXT, 24, 28, tenths(h, 1), 5, 1);
  number(chip, TEXT, 24, 54, n, 6, 0);
  number(chip, AMBER, 26, 16, m, 6, 0);
  if (missed_colour) *missed_colour = m ? 0xE44 : 0x2C6; /* green while none is missed */
}

static void screen_on(ur_u8 *chip) {
  static const unsigned short head[] = {0x1FC, 0, 0x106, 0xC00, 0x104, 0, 0x102, 0, 0x100, 0xA200, 0x08E, 0x2C81, 0x090, 0x2CC1, 0x092, 0x34, 0x094, 0xD4,
    0x108, (unsigned short)-EARLY, 0x10A, (unsigned short)-EARLY, 0x180, 0x222};
  const ur_u32 one = (ur_u32)chip + SCREEN - EARLY, two = (ur_u32)chip + PLANE2 - EARLY, text = (ur_u32)chip + SCROLL;
  unsigned short *to = (unsigned short *)(void *)(chip + COPPER);
  int row;
  memcpy(to, head, sizeof head);
  to += sizeof head / 2;
  *to++ = 0x0E0; *to++ = (unsigned short)(one >> 16); *to++ = 0x0E2; *to++ = (unsigned short)one;
  *to++ = 0x0E4; *to++ = (unsigned short)(two >> 16); *to++ = 0x0E6; *to++ = (unsigned short)two;
  for (row = 0; row < ROWS; row++) {
    const int line = 0x2C + row * 8;
    if (line == 0x104) { *to++ = 0xFFDF; *to++ = 0xFFFE; } /* the first row below line 255 */
    *to++ = (unsigned short)((line & 255) << 8 | 1); *to++ = 0xFFFE;
    if (row < ROW_SCROLL - 1) { /* colour 2: dim text, the rules, the caps of the bars. colour 3: amber, the logo's red, green or red for the missed blocks */
      *to++ = 0x182; *to++ = 0xEEE;
      *to++ = 0x184; *to++ = row >= 21 && row <= 23 ? 0x2CE : row == 4 || row == 10 || row == 20 || row == 28 ? 0x333 : 0x999;
      *to++ = 0x186;
      if (row == 26) missed_colour = to;
      *to++ = row == 1 ? 0xE44 : row == 26 ? 0x2C6 : 0xE91;
    } else if (row == ROW_SCROLL - 1) { /* a row without bitplanes: there is time to set the scroller up */
      *to++ = 0x100; *to++ = 0x0200;
      *to++ = 0x0E0; scroll_words = to; *to++ = (unsigned short)(text >> 16); *to++ = 0x0E2; *to++ = (unsigned short)text;
      *to++ = 0x102; *to++ = 15; *to++ = 0x108; *to++ = STRIDE - FETCHED; *to++ = 0x182; *to++ = 0x999;
    } else { *to++ = 0x100; *to++ = row == ROW_SCROLL ? 0x9200 : 0x0200; }
  }
  *to++ = 0xFFFF; *to++ = 0xFFFE;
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
  clear(chip);
  put(chip, AMBER, 1, 2, "UP ROUGH TING");
  put(chip, DIM, 1, 17, "ON THE AMIGA");
  put(chip, TEXT, 4, 2, text);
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
  int line, before = 0;
  if (pcr >> 17 != 0x0430 >> 1) fail("NEEDS A 68060"); /* 0430, or 0431 without FPU */
  if (!tg_chip) tg_caches();
  if (!tg_setup(arena, file, tg_kit_length)) fail("THE KIT DOES NOT FIT IN MEMORY");
  picture(chip);
  put(chip, DIM, 1, 60, "68060 REVISION");
  number(chip, DIM, 1, 75, pcr >> 8 & 255, 2, 0);
  tg_show(chip);
  screen_on(chip);
  if (!tg_chip) { /* the system has it running */
    CIA(0xDF00) &= 0x7F; /* start the counter of lines(): a write to the high byte stops it, one to the low byte lets it run */
    CIA(0xDA00) = CIA(0xD900) = CIA(0xD800) = 0;
  }
  tg_sound(play.kit.ram + play.kit.base, chip);
  tg_loud(0x2000);
  for (;;) {
    keyboard();
    line = (CUSTOM(0x004) & 1) << 8 | CUSTOM(0x006) >> 8;
    if (line < before) frame(chip); /* the beam is at the top again */
    before = line;
    if (tg_state[0] - shown < 5) continue;
    shown = tg_state[0];
    tg_show(chip);
  }
}

/* The check of the tool, see tg_head.s. Without the overload rule: Musashi's clock is not that of a 68060, so the rule would stop effects by chance. */
void tg_host_picture(ur_u8 *chip) { picture(chip); meters(chip); tg_show(chip); }
void tg_host_blocks(ur_u8 *out, int count) { for (; count; count--, out += TG_CHANNELS * TG_BLOCK) timed_block(out); }
ur_u32 tg_host_memory(int which) { return which ? play.kit.free - play.kit.base : play.kit.samples - play.kit.base; }
