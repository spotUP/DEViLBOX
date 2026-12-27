/*
 * hy_validate.c - Amiga hybrid player, the file validator
 *
 * The core trusts its song, so everything it reads by is checked here first:
 * every offset, count and table index, and that all reserved bytes are zero.
 * One source for the Amiga loader and for DEViLBOX: C89, no library.
 * Plan: thoughts/shared/plans/2026-12-23-amiga-hybrid-synth-format.md, 8 to 10.
 *
 * With -DHY_VALIDATE_MAIN it is a program: hy_validate <file>
 */
#include "hy_validate.h"
#include "hy_limits.h"

#define HEADER 64
#define PATCH 48
#define EFFECTS 32
#define EFFECT_LIMITS (3 * PATCH)
#define DUCK_SOURCE 18 /* from 1, 0 = no ducking */

static unsigned long w16(const unsigned char *p) { return (unsigned long)p[0] << 8 | p[1]; }
static unsigned long w32(const unsigned char *p) { return w16(p) << 16 | w16(p + 2); }

/* Not `size` bytes at `at` behind the header and inside the file. No sum here can wrap. */
static int outside(unsigned long at, unsigned long size, unsigned long length) {
  return at < HEADER || at > length || size > length - at;
}

static int above(const unsigned char *bytes, const unsigned char *limits, int count) {
  int i;
  for (i = 0; i < count; i++)
    if (bytes[i] > limits[i]) return 1;
  return 0;
}

static const char *bad_command(unsigned command, const unsigned char *parameters, unsigned long orders) {
  unsigned first = parameters[0], second = parameters[1];
  switch (command) {
    case 0x00:
      return first || second ? "parameter without a command" : 0;
    case 0x07: case 0x08: case 0x09: case 0x0C:
      return first ? "unused parameter byte is not zero" : 0;
    case 0x0D:
      if (first) return "unused parameter byte is not zero";
      return second ? 0 : "speed 0";
    case 0x0B:
      return w16(parameters) >= orders ? "jump behind the order list" : 0;
    case 0x0E:
      return first || second ? 0 : "tempo 0";
    case 0x12:
      return first || second > 3 ? "unused bit of an acid note is not zero" : 0;
    case 0x0F:
      return "unknown command";
  }
  if (command >= 0x13 && command <= 0x1A && first) return "unused parameter byte is not zero";
  if (command == 0x1A && second > 15) return "pattern loop above 15 rounds";
  return command > 0x1B ? "unknown command" : 0;
}

/* `extras` more commands stand behind the six bytes of a cell, four bytes each: command, 0, two parameters. */
static const char *bad_cell(const unsigned char *cell, unsigned instruments, unsigned long orders, unsigned extras) {
  const unsigned char *extra = cell + 6;
  const char *bad = bad_command(cell[3], cell + 4, orders);
  if (cell[0] > 97) return "note above 97";
  if (cell[1] > instruments) return "cell names an instrument that does not exist";
  if (cell[2] > 65) return "volume above 65";
  for (; !bad && extras; extras--, extra += 4) {
    if (extra[1]) return "reserved byte of an extra command is not zero";
    /* these decide how the note of the cell starts, and the player looks for them in the first command only */
    if (extra[0] == 0x03 || extra[0] == 0x09 || extra[0] == 0x15 || extra[0] == 0x18) return "command that only the first column can hold";
    bad = bad_command(extra[0], extra + 2, orders);
  }
  return bad;
}

/* Wavetable block, hy_waves.s: 1 to 8 wavetables of 2 to 64 frames with 2^n levels each, 2048 levels at most. */
static const char *bad_wavetables(const unsigned char *f, unsigned long length) {
  unsigned long at = w32(f + 0x3C), i;
  unsigned count;
  if (!at) return 0;
  if (outside(at, 4, length)) return "wavetable block outside the file";
  count = f[at];
  if (!count || count > 8) return "not 1 to 8 wavetables";
  if (f[at + 1] || w16(f + at + 2)) return "reserved wavetable byte is not zero";
  if (outside(at, 4 + count * 8ul, length)) return "wavetable block outside the file";
  for (at += 4, i = 0; i < count; i++, at += 8) {
    unsigned frames = f[at + 4], power = f[at + 5];
    if (frames < 2 || frames > 64) return "wavetable without 2 to 64 frames";
    if (power > 7 || (unsigned long)frames << power > 2048) return "too many harmonics in a wavetable";
    if (w16(f + at + 6)) return "reserved wavetable byte is not zero";
    if (outside(w32(f + at), (unsigned long)frames << power, length)) return "wavetable levels outside the file";
  }
  return 0;
}

const char *hy_validate(const unsigned char *f, unsigned long length) {
  unsigned long flags, period, block, orders, patterns, at, i, n, data;
  unsigned tracks, instruments, wavetables, version, extras, cell;
  const char *bad;

  if (length < HEADER) return "shorter than its header";
  if (f[0] != 'H' || f[1] != 'Y' || f[2] != 'B' || f[3] != '1') return "not a hybrid song";
  version = (unsigned)w16(f + 0x04);
  if (version != 1 && version != 2) return "unknown format version";
  if (w32(f + 0x38) != length) return "file length differs from the header";
  flags = w16(f + 0x06);
  period = w16(f + 0x08);
  block = w16(f + 0x0A);
  tracks = f[0x10];
  instruments = f[0x11];
  patterns = w16(f + 0x12);
  orders = w16(f + 0x14);
  extras = f[0x0D];
  cell = 6 + extras * 4;
  if (flags & ~7ul || (version == 1 && extras) || f[0x19] & 0xE0 || w32(f + 0x1C)) return "reserved header byte is not zero";
  if (version == 2 && (!extras || extras > 3)) return "not 1 to 3 extra commands per cell";
  if (!(period == 124 && block == 572) && !(period == 161 && block == 440)) return "unknown period or block length";
  if (f[0x0C] < 2 || f[0x0C] > 6 || f[0x0C] == 5) return "unknown target processor";
  if (!tracks || !instruments || !patterns || !orders) return "no tracks, instruments, patterns or order list";
  if (w16(f + 0x16) >= orders) return "restart position behind the order list";
  if (!f[0x18] || !w16(f + 0x1A)) return "speed or tempo 0";

  at = w32(f + 0x20);
  if (outside(at, tracks, length)) return "track table outside the file";
  if (flags & 1)
    for (i = 0; i < tracks; i++)
      if (f[at + i] > 3) return "track on a Paula channel above 3";

  at = w32(f + 0x24);
  if (outside(at, orders * 2, length)) return "order list outside the file";
  for (i = 0; i < orders; i++)
    if (w16(f + at + i * 2) >= patterns) return "order list names a pattern that does not exist";

  at = w32(f + 0x28);
  if (outside(at, patterns * 8, length)) return "pattern table outside the file";
  for (i = 0; i < patterns; i++, at += 8) {
    n = w16(f + at + 4);
    if (!n || n > 256) return "pattern without 1 to 256 rows";
    if (w16(f + at + 6)) return "reserved pattern byte is not zero";
    data = w32(f + at);
    n *= tracks;
    if (outside(data, n * cell, length)) return "pattern data outside the file";
    for (; n; n--, data += cell)
      if ((bad = bad_cell(f + data, instruments, orders, extras)) != 0) return bad;
  }

  if ((bad = bad_wavetables(f, length)) != 0) return bad;
  at = w32(f + 0x3C);
  wavetables = at ? f[at] : 0;

  at = w32(f + 0x2C);
  if (outside(at, instruments * 24ul, length)) return "instrument table outside the file";
  for (i = 0; i < instruments; i++, at += 24) {
    unsigned kind = f[at];
    unsigned long patch = w32(f + at + 4), size = w32(f + at + 12), start = w32(f + at + 16), loop = w32(f + at + 20);
    if (kind > 3) return "unknown kind of instrument";
    if (f[at + 1]) return "reserved instrument byte is not zero";
    if (outside(patch, PATCH, length)) return "patch outside the file";
    if (above(f + patch, hy_limits + (kind == 3 ? 1 : kind) * PATCH, PATCH)) return "patch byte above its limit";
    if ((kind == 1 || kind == 3) && f[patch + 13] >= 5 + wavetables) return "wavetable that does not exist";
    if (kind == 3) { /* frozen, hy_freeze.s: a subtractive voice with its length and note range */
      if (!f[at + 2] || f[at + 2] > 100) return "frozen length not 1 to 100 tenths of a second";
      if (!f[at + 8] || f[at + 9] > 96 || f[at + 8] > f[at + 9]) return "note range of a frozen instrument is not inside 1 to 96";
      if (f[at + 3] || w16(f + at + 10) || size || start || loop) return "sample fields without a sample voice";
    } else if (kind) {
      if (w16(f + at + 2) || w32(f + at + 8) || size || start || loop) return "sample fields without a sample voice";
    } else if (size) { /* no sample yet is fine: it stays silent */
      data = w32(f + at + 8);
      if (outside(data, size, length) || length - data == size) return "sample outside the file"; /* one more byte follows it */
      if (loop > size || start > size - loop) return "loop outside the sample";
    }
  }

  at = w32(f + 0x30);
  if (outside(at, EFFECTS, length)) return "effect block outside the file";
  if (above(f + at, hy_limits + EFFECT_LIMITS, EFFECTS)) return "reserved effect byte is not zero";
  if (f[at + DUCK_SOURCE] > tracks) return "duck source above the number of tracks";
  if (f[0x19] & 1 && !(f[at] && f[at + 1])) return "delay time is zero";
  if (f[0x19] & 2 && !(f[at + 4] && f[at + 5])) return "delay time is zero";
  at = w32(f + 0x34);
  if (at && outside(at, 32 + instruments * 24ul, length)) return "text block outside the file";
  return 0;
}

#ifdef HY_VALIDATE_MAIN
#include <stdio.h>
#include <stdlib.h>

int main(int argc, char **argv) {
  FILE *f = argc == 2 ? fopen(argv[1], "rb") : 0;
  long size;
  unsigned char *file;
  const char *bad;
  if (!f || fseek(f, 0, SEEK_END) || (size = ftell(f)) < 0) return 2;
  rewind(f);
  file = malloc(size + 1); /* the exact size, so that a sanitizer sees a read behind it */
  if (size && file) file = realloc(file, size);
  if (!file || fread(file, 1, size, f) != (size_t)size) return 2;
  fclose(f);
  bad = hy_validate(file, size);
  puts(bad ? bad : "ok");
  free(file);
  return bad != 0;
}
#endif
