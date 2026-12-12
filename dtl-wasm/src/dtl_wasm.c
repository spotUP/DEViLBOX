/*
 * dtl_wasm.c - Drum Traker (.dtl, Drum Blaster, Epic MegaGames 1991) importer and exporter.
 *
 * Spec: thoughts/shared/research/2026-12-12-drum-traker-dtl-format.md.
 * A .dtl is 8 tracks x 32 steps per pattern; each track plays one sound from DB.LIB,
 * looked up by name. dtl_decode turns song + library into a sample-tracker grid and
 * signed 8-bit PCM; dtl_encode writes an (edited) grid back over the original file.
 * TypeScript only calls these and builds the song (DtlParser.ts / DtlExporter.ts).
 */
#include <stdint.h>
#include <string.h>

#define DTL_TRACKS 8
#define DTL_ROWS 32
#define DTL_HEAD 0xD1
#define DTL_PAT_BYTES (DTL_TRACKS * DTL_ROWS)
#define MAX_SOUNDS 64
/* Drum Blaster note 60 plays the sound at its own rate; grid note 49 (C-4, FT2 naming) does too. */
#define NOTE_SHIFT 11

typedef struct { char name[9]; int off, len, rate; } Sound;

static int u16(const uint8_t *p) { return p[0] | (p[1] << 8); }

/* ASCII decimal field of `n` bytes, NUL/space padded; -1 when not a number. */
static int num(const uint8_t *p, int n) {
  int v = 0, digits = 0, i = 0;
  for (; i < n && p[i] >= '0' && p[i] <= '9'; i++, digits++) v = v * 10 + (p[i] - '0');
  for (; i < n; i++) if (p[i] != 0 && p[i] != ' ') return -1;
  return digits ? v : -1;
}

static int header_at(const uint8_t *lib, int liblen, int pos, Sound *s) {
  if (pos + 20 > liblen) return 0;
  for (int i = 0; i < 8; i++) if (lib[pos + i] < 0x20 || lib[pos + i] > 0x7E) return 0;
  int rate = num(lib + pos + 8, 6), len = num(lib + pos + 14, 6);
  if (rate < 1000 || len <= 0 || pos + 20 + len > liblen) return 0;
  memcpy(s->name, lib + pos, 8);
  s->name[8] = 0;
  for (int i = 7; i >= 0 && s->name[i] == ' '; i--) s->name[i] = 0;
  s->off = pos + 20; s->len = len; s->rate = rate;
  return 1;
}

/* DB.LIB is entries back to back; resync on the next header (GUITSHFT carries 11736 stray bytes). */
static int scan_lib(const uint8_t *lib, int liblen, Sound *out) {
  int n = 0, pos = 0;
  while (n < MAX_SOUNDS && pos + 20 <= liblen) {
    if (header_at(lib, liblen, pos, &out[n])) { pos = out[n].off + out[n].len + 1; n++; }
    else pos++;
  }
  return n;
}

static int name_eq(const char *a, const uint8_t *b) {
  char t[9];
  memcpy(t, b, 8); t[8] = 0;
  for (int i = 7; i >= 0 && (t[i] == ' ' || t[i] == 0); i--) t[i] = 0;
  return strcmp(a, t) == 0;
}

/* Patterns in the song, -1 when it is not a .dtl. */
int dtl_patterns(const uint8_t *song, int len) {
  if (len < DTL_HEAD || memcmp(song, "DTL\0", 4) != 0) return -1;
  int n = u16(song + 0x1B) + 1;
  return len == DTL_HEAD + n * DTL_PAT_BYTES ? n : -1;
}

/*
 * out (int32): [0] patterns, [1] tempo (0x1D), then per track 4 ints: sample offset in lib (-1 when
 * the sound is missing), frames, rate, flag word (0xB9), then patterns*32*8 grid notes, [p][row][track].
 * The library is converted in place to signed PCM (the wasm copy, so the caller's bytes are untouched).
 * Returns the pattern count, or -1.
 */
int dtl_decode(const uint8_t *song, int len, uint8_t *lib, int liblen, int32_t *out) {
  int pats = dtl_patterns(song, len);
  if (pats < 0) return -1;
  static Sound snd[MAX_SOUNDS];
  int ns = lib ? scan_lib(lib, liblen, snd) : 0;
  for (int i = 0; i < ns; i++) for (int j = 0; j < snd[i].len; j++) lib[snd[i].off + j] ^= 0x80;
  out[0] = pats;
  out[1] = u16(song + 0x1D);
  for (int t = 0; t < DTL_TRACKS; t++) {
    int32_t *o = out + 2 + t * 4;
    o[0] = -1; o[1] = 0; o[2] = 0; o[3] = song[0xB9 + t];
    for (int i = 0; i < ns; i++) {
      if (!name_eq(snd[i].name, song + 0x21 + t * 9)) continue;
      int play = u16(song + 0xC1 + t * 2); /* play length in bytes, capped at 5000 by Drum Blaster */
      o[0] = snd[i].off;
      o[1] = play > 0 && play < snd[i].len ? play : snd[i].len;
      o[2] = snd[i].rate;
      break;
    }
  }
  int32_t *g = out + 2 + DTL_TRACKS * 4;
  for (int p = 0; p < pats; p++) {
    const uint8_t *pat = song + DTL_HEAD + p * DTL_PAT_BYTES; /* track-major */
    for (int r = 0; r < DTL_ROWS; r++)
      for (int t = 0; t < DTL_TRACKS; t++) {
        int v = pat[t * DTL_ROWS + r];
        g[(p * DTL_ROWS + r) * DTL_TRACKS + t] = v > NOTE_SHIFT ? v - NOTE_SHIFT : 0;
      }
  }
  return pats;
}

/*
 * Write `pats` patterns of grid notes ([p][row][track], 0 = empty) and `tempo` over the original
 * header into `dst` (room for DTL_HEAD + pats*256). Returns the byte length, or -1.
 */
int dtl_encode(const uint8_t *song, int len, const int32_t *grid, int pats, int tempo, uint8_t *dst) {
  if (dtl_patterns(song, len) < 0 || pats < 1 || pats > 65536) return -1;
  memcpy(dst, song, DTL_HEAD);
  dst[0x1B] = (pats - 1) & 0xFF; dst[0x1C] = (pats - 1) >> 8;
  dst[0x1D] = tempo & 0xFF; dst[0x1E] = (tempo >> 8) & 0xFF;
  for (int p = 0; p < pats; p++)
    for (int r = 0; r < DTL_ROWS; r++)
      for (int t = 0; t < DTL_TRACKS; t++) {
        int n = grid[(p * DTL_ROWS + r) * DTL_TRACKS + t];
        int v = n > 0 ? n + NOTE_SHIFT : 0;
        dst[DTL_HEAD + p * DTL_PAT_BYTES + t * DTL_ROWS + r] = v > 255 ? 255 : (uint8_t)v;
      }
  return DTL_HEAD + pats * DTL_PAT_BYTES;
}
