/*
 * hy_double.c - Amiga hybrid player, samples at twice their rate
 *
 * The plain sample loop reads the nearest byte and costs 12 cycles, the
 * interpolating one 22. With the bytes in between worked out beforehand both
 * come closer to the wave, for twice the sample memory. Which loop an
 * instrument uses stays as it was (owner 2026-12-26: smoothing stays on).
 *
 * Included behind hy_validate.c, whose helpers it uses.
 * With -DHY_DOUBLE_MAIN it is a program: hy_double <song.hyb> <out.hyb>
 */
#ifdef HY_DOUBLE_MAIN
#include "hy_validate.c"
#include <stdio.h>
#include <stdlib.h>
#endif

#define ENTRY 24

/* The byte halfway between two others: windowed sinc (Kaiser, 8), one side, 2^15 = 1. */
static const short half_band[16] = {20785, -6728, 3806, -2487, 1715, -1203, 844, -583, 394, -258, 161, -96, 53, -26, 11, -4};

static void to32(unsigned char *p, unsigned long v) {
  p[0] = (unsigned char)(v >> 24);
  p[1] = (unsigned char)(v >> 16);
  p[2] = (unsigned char)(v >> 8);
  p[3] = (unsigned char)v;
}

/* Sample `i` as the player reads it: round the loop behind the end, silence outside. */
static long level(const unsigned char *s, long i, long size, long start, long loop) {
  if (loop && i >= size) i = start + (i - start) % loop;
  else if (loop && !start && i < 0) i = (size - -i % size) % size;
  return i < 0 || i >= size ? 0 : s[i] < 128 ? s[i] : s[i] - 256l;
}

/* An instrument whose sample is doubled. The rate is a word: one above 32767 Hz stays as it is, near the mix rate already. */
static int doubles(const unsigned char *own) { return !own[0] && w32(own + 12) && w16(own + 2) < 32768; }

/* The first instrument with a sample at or behind `at`; 0: none. */
static const unsigned char *next_sample(const unsigned char *f, unsigned long at) {
  const unsigned char *own = f + w32(f + 0x2C), *found = 0;
  int i;
  for (i = 0; i < f[0x11]; i++, own += ENTRY)
    if (doubles(own) && w32(own + 8) >= at && (!found || w32(own + 8) < w32(found + 8))) found = own;
  return found;
}

/* Where byte `at` of the file goes: a longword multiple further for every sample before it. */
static unsigned long moved(const unsigned char *f, unsigned long at) {
  const unsigned char *own;
  unsigned long from = 0, to = at;
  while ((own = next_sample(f, from)) != 0 && w32(own + 8) < at) {
    to += (w32(own + 12) + 3) & ~3ul;
    from = w32(own + 8) + 1;
  }
  return to;
}

/* The song `f`, which hy_validate passed, with every sample at twice the rate. The new length;
 * out NULL only measures. 0: samples share some of their bytes, or a sample that stays as it is shares a song with sample
 * offsets, whose unit would no longer be the same for all. */
unsigned long hy_double(const unsigned char *f, unsigned long length, unsigned char *out) {
  static const unsigned char pointers[] = {0x20, 0x24, 0x28, 0x2C, 0x30, 0x34, 0x3C};
  const unsigned char *own = f + w32(f + 0x2C), *other, *next;
  const unsigned long table = moved(f, w32(f + 0x2C)), end = moved(f, length);
  const unsigned cell_size = 6 + 4 * f[0x0D]; /* note, instrument, volume, command, p1, p2; each extra: command, 0, p1, p2 */
  unsigned c;
  unsigned long at, to, size, i, j, k;
  int stays = 0;

  for (i = 0; i < f[0x11]; i++) {
    const unsigned char *a = own + i * ENTRY;
    if (!a[0] && w32(a + 12) && !doubles(a)) stays = 1;
    for (j = 0; doubles(a) && j < f[0x11]; j++) {
      other = own + j * ENTRY;
      for (k = 8; k < ENTRY && a[k] == other[k]; k++) {}
      if (other[0] || k == ENTRY) continue; /* the same sample */
      if (w32(other + 8) < w32(a + 8) + w32(a + 12) + 1 && w32(a + 8) < w32(other + 8) + w32(other + 12) + 1 && w32(other + 12)) return 0;
    }
  }
  for (i = 0; stays && i < w16(f + 0x12); i++) {
    const unsigned char *pattern = f + w32(f + 0x28) + i * 8, *cell = f + w32(pattern);
    for (j = w16(pattern + 4) * f[0x10]; j; j--, cell += cell_size)
      for (c = 3; c < cell_size; c += c == 3 ? 3 : 4)
        if (cell[c] == 0x0A || cell[c] == 0x1B) return 0;
  }
  if (!out) return end;

  for (at = to = 0; at < length;) {
    next = next_sample(f, at);
    for (size = next ? w32(next + 8) : length; at < size;) out[to++] = f[at++];
    if (!next) break;
    {
      const unsigned char *s = f + at;
      const long n = (long)w32(next + 12), start = (long)w32(next + 16), loop = (long)w32(next + 20);
      long x, t, sum;
      for (x = 0; x < n; x++) {
        for (t = 0, sum = 16384; t < 16; t++) sum += half_band[t] * (level(s, x - t, n, start, loop) + level(s, x + 1 + t, n, start, loop));
        sum = sum < -128 * 32768l ? -128 : sum > 127 * 32768l ? 127 : (sum + 128 * 32768l) / 32768 - 128;
        out[to + x * 2] = s[x];
        out[to + x * 2 + 1] = (unsigned char)sum;
      }
      out[to + n * 2] = s[n];
      at += n + 1;
      size = moved(f, at);
      for (to += n * 2 + 1; to < size;) out[to++] = 0;
    }
  }

  for (i = 0; i < sizeof pointers; i++)
    if (w32(f + pointers[i])) to32(out + pointers[i], moved(f, w32(f + pointers[i])));
  to32(out + 0x38, end);
  for (i = 0; i < f[0x11]; i++, own += ENTRY) {
    unsigned char *to_own = out + table + i * ENTRY;
    to32(to_own + 4, moved(f, w32(own + 4)));
    if (own[0]) continue;
    to32(to_own + 8, moved(f, w32(own + 8)));
    if (!doubles(own)) continue;
    to_own[2] = (unsigned char)(w16(own + 2) * 2 >> 8);
    to_own[3] = (unsigned char)(w16(own + 2) * 2);
    for (j = 12; j < ENTRY; j += 4) to32(to_own + j, w32(own + j) * 2);
  }
  if (w32(f + 0x3C)) {
    const unsigned char *waves = f + w32(f + 0x3C);
    for (i = 0; i < waves[0]; i++) to32(out + moved(f, w32(f + 0x3C)) + 4 + i * 8, moved(f, w32(waves + 4 + i * 8)));
  }
  for (i = 0; i < w16(f + 0x12); i++) {
    const unsigned char *pattern = f + w32(f + 0x28) + i * 8;
    unsigned char *cell = out + moved(f, w32(pattern));
    to32(out + moved(f, w32(f + 0x28)) + i * 8, moved(f, w32(pattern)));
    /* from the cell of `f`, not the copy: two patterns may share their cells */
    for (j = 0; j < w16(pattern + 4) * f[0x10]; j++, cell += cell_size) {
      const unsigned char *was = f + w32(pattern) + j * cell_size;
      for (c = 3; c < cell_size; c += c == 3 ? 3 : 4) {
        const unsigned at_param = c == 3 ? 4 : c + 2;
        long n = (long)w16(was + at_param);
        if (was[c] != 0x0A && was[c] != 0x1B) continue;
        if (was[c] == 0x1B && n > 32767) n -= 65536;
        n *= 2; /* beyond the word: 8 MB, behind the end of any sample */
        if (was[c] == 0x0A && n > 65535) n = 65535;
        if (was[c] == 0x1B) n = n > 32767 ? 32767 : n < -32768 ? -32768 : n;
        cell[at_param] = (unsigned char)(n >> 8);
        cell[at_param + 1] = (unsigned char)n;
      }
    }
  }
  return end;
}

#ifdef HY_DOUBLE_MAIN
int main(int argc, char **argv) {
  FILE *f = argc == 3 ? fopen(argv[1], "rb") : 0;
  long size;
  unsigned long end;
  unsigned char *in, *out;
  const char *bad;
  if (!f || fseek(f, 0, SEEK_END) || (size = ftell(f)) <= 0) return 2;
  rewind(f);
  in = malloc(size);
  if (!in || fread(in, 1, size, f) != (size_t)size) return 2;
  fclose(f);
  if ((bad = hy_validate(in, size)) != 0) { puts(bad); return 1; }
  if (!(end = hy_double(in, size, 0))) { puts("samples overlap, or sample offsets with a sample above 32767 Hz"); return 1; }
  out = malloc(end);
  if (!out || hy_double(in, size, out) != end) return 2;
  if ((bad = hy_validate(out, end)) != 0) { puts(bad); return 1; }
  if (!(f = fopen(argv[2], "wb")) || fwrite(out, 1, end, f) != end || fclose(f)) return 2;
  printf("%ld %lu\n", size, end);
  free(in);
  free(out);
  return 0;
}
#endif
