/*
 * quartet_psg_instr.c - Quartet PSG (.sqt) instrument decoder.
 *
 * A .sqt is a 68000 program; at note-on it copies a 14-byte definition into the voice and runs a
 * per-frame routine over it (horror zombies from crypt.sqt: note-on 0x52a, frame 0x63e). This file
 * runs that frame routine with the note period as 0 and logs, per frame that is heard, the YM volume and the
 * period offset, so the importer can turn them into Furnace AY macros. Field decode:
 * thoughts/spot/2026-11-13-quartet-v-decode.md.
 *
 * shortcut: the random-pitch byte (+7) and the noise period copy (reg 6 = period low byte) are
 * not modelled; they need the note, which a keyboard instrument does not have.
 */
#include <stdint.h>
#include <string.h>

#define MAX_FRAMES 255

static int u16(const uint8_t *b, int p) { return (b[p] << 8) | b[p + 1]; }

/* The volume-sequence word table: `lea pc@(T),a2; moveaw a2@(0,d0:w),a2; addal fp,a2; movel a2,a4@(18)`. */
static int vol_table(const uint8_t *b, int len) {
  for (int p = 0; p + 14 <= len && p < 0x2000; p += 2) {
    if (u16(b, p) == 0x45fa && u16(b, p + 4) == 0x3472 && u16(b, p + 6) == 0x0000 &&
        u16(b, p + 8) == 0xd5ce && u16(b, p + 10) == 0x294a && u16(b, p + 12) == 0x0012)
      return p + 2 + (int16_t)u16(b, p + 2);
  }
  return -1;
}

/* a6, the base the module's word tables count from: `lea pc@(d16),fp`. File offset 0 in most modules, 16 in flimbo's
 * quest, -62 in time machine. */
static int module_base(const uint8_t *b, int len) {
  for (int p = 0; p + 4 <= len && p < 0x1000; p += 2)
    if (u16(b, p) == 0x4dfa) return p + 2 + (int16_t)u16(b, p + 2);
  return 0;
}

/* A later player (flimbo's quest, 0x712) plays every song note one volume step lower than its sequence says:
 * `cmpi.b #1,26(a4); beq; tst.b d0; beq; subq.b #1,d0`. State 1 is its sound effects, a note is state 2. */
static int plays_one_lower(const uint8_t *b, int len) {
  static const uint8_t code[] = { 0x0c, 0x2c, 0, 1, 0, 0x1a, 0x67, 6, 0x4a, 0, 0x67, 2, 0x53, 0 };
  for (int p = 0; p + (int)sizeof code <= len && p < 0x2000; p += 2)
    if (!memcmp(b + p, code, sizeof code)) return 1;
  return 0;
}

typedef struct { int len, c14, c15, c16, dir, rc, ptr, period, vol; } State;

/*
 * Decode the definition at file offset `def`. out (int32) gets:
 *   [0] mixer as Furnace AY wave bits (1 tone, 2 noise), [1] octave down (flags bit2),
 *   [2] frame count n, [3] loop frame (-1 none), [4..4+n) YM volume, [4+n..4+2n) period offset
 *   (period units, positive = lower pitch).
 * out must hold 4 + 2 * 255 ints. Returns n, or -1 when the definition or its tables are not in the file.
 */
int qpsg_decode_instrument(const uint8_t *b, int len, int def, int32_t *out) {
  if (def < 0 || def + 14 > len) return -1;
  const uint8_t *d = b + def;
  int vt = vol_table(b, len);
  if (vt < 0) return -1;
  int vi = vt + 2 * (int8_t)d[10];
  if (vi < 0 || vi + 2 > len) return -1;
  int seq = module_base(b, len) + u16(b, vi);
  if (seq < 0 || seq >= len) return -1;

  const int hold = d[12] & 1, flip = d[12] & 2, step = (int16_t)u16(d, 4);
  State s = { d[0], d[1], d[11], d[13], (int8_t)d[8], d[9], seq, 0, b[seq] };
  State seen[MAX_FRAMES];
  int n = 0, loop = -1, lower = plays_one_lower(b, len);
  int heard = 0; /* the play call that starts a note runs one frame of it before it writes the YM */
  int32_t *vol = out + 4, *pit = out + 4 + MAX_FRAMES;

  for (;;) {
    if (heard) {
      State key = s;
      if (hold) { key.len = 0; key.rc = 0; } /* hold never reads them */
      for (int i = 0; i < n; i++) if (!memcmp(&seen[i], &key, sizeof key)) { loop = i; break; }
      if (loop >= 0 || n == MAX_FRAMES) break;
      seen[n] = key;
      vol[n] = s.vol < 0 ? 0 : s.vol & 15; /* -1: the voice was silenced */
      if (lower && vol[n]) vol[n]--;
      pit[n] = (int16_t)s.period;
      n++;
      if (s.vol < 0) break; /* silenced last frame */
    }
    heard = 1;

    /* the frame routine */
    if (s.len == 0 && !hold) { s.vol = -1; continue; }
    s.len = (s.len - 1) & 0xff;
    int sweep = 1;
    if (s.c14 == 0) {
      if (!hold && s.rc == 0) sweep = 0;
      else {
        s.rc = (s.rc - 1) & 0xff;
        if (flip) s.dir = -s.dir;
        s.c14 = d[1];
        s.period = 0;
      }
    }
    if (sweep) {
      s.c14 = (s.c14 - 1) & 0xff;
      int move = 1;
      if (d[13]) { s.c16 = (s.c16 - 1) & 0xff; if (s.c16) move = 0; else s.c16 = d[13]; }
      if (move && s.dir) s.period = (int16_t)(s.period + (s.dir < 0 ? step : -step));
    }
    s.c15 = (s.c15 - 1) & 0xff;
    if (s.c15 == 0) {
      s.c15 = d[11];
      if (s.ptr >= len) break;
      int v = (int8_t)b[s.ptr];
      int np = s.ptr + 1;
      if (v < 0) {
        if (v != -128) continue; /* any other end byte holds: pointer not stored */
        v = (int8_t)b[seq]; np = seq + 1;
      }
      s.ptr = np;
      s.vol = v;
    }
  }
  out[0] = (!(d[6] & 1) ? 1 : 0) | (!(d[6] & 8) ? 2 : 0);
  out[1] = (d[12] & 4) ? 1 : 0;
  out[2] = n;
  out[3] = loop;
  if (n < MAX_FRAMES) memmove(pit - MAX_FRAMES + n, pit, n * sizeof *pit); /* pack: pitch right after volume */
  return n;
}
