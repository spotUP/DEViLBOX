/*
 * dtl_wasm.c - Drum Traker (.dtl, Drum Blaster, Epic MegaGames 1991) importer and exporter.
 *
 * Spec: thoughts/shared/research/2026-12-12-drum-traker-dtl-format.md.
 * Measured from db.exe (Drum Blaster v3.0, disassembly of load_DTL / DT_play / MixSound / vblastPlay,
 * see the spec): a 256-byte measure is 16 steps x (8 digital tracks, bytes t*16+s, any nonzero byte
 * triggers the track's DB.LIB sound, then 8 SBFMDRV FM channels, bytes 128+ch*16+s, note numbers).
 * Digital sounds play unpitched at the Sound Blaster rate 1000000/floor(1000000/DT_rate) (11111 Hz),
 * mixed in 166-byte chunks; a step is DT_tempo - adjustrate chunks (minimum 3) and a hit is cut at
 * the end of its step. dtl_decode turns song + library into a 16-channel sample-tracker grid
 * (digital 0-7, FM 8-15) and signed 8-bit PCM; dtl_encode writes an (edited) grid back.
 * TypeScript only calls these and builds the song (DtlParser.ts / DtlExporter.ts).
 */
#include <stdint.h>
#include <string.h>

#define DTL_TRACKS 8
#define DTL_ROWS 16
#define DTL_CHANNELS 16 /* 8 digital + 8 FM */
#define DTL_HEAD 0xD1
#define DTL_PAT_BYTES 256
/* Mix chunk: bsize = 5000 / 30 (db.exe main); one chunk is one tracker tick. */
#define DTL_CHUNK 166
#define MAX_SOUNDS 64
/*
 * adjustrate (db.exe DS:00CF), set in main (04f5:021e-027d) from PCALIBRATE (0434:090c, the NOP count
 * of a 60 us delay loop): <100 -> 10, <200 -> 9, <300 -> 8, <400 -> 7, <500 -> 6, <600 -> 5, else 0;
 * DT_play (04f5:2884) plays tempo - adjustrate chunks per step. The value is machine dependent; the
 * owner chose DB.EXE on a 386, measured as the 6 bucket (thoughts/shared/research DTL facts, section 7):
 * guitar rock.dtl tempo 13 -> 7 chunks = 104.6 ms per step. adjustrate 0 put the 15 shipped songs at
 * 50-91 BPM, which the owner hears as too slow. shortcut: one fixed machine, revisit if a real-hardware
 * recording disagrees.
 */
#define DTL_ADJUSTRATE 6
/* Digital trigger byte 60 (all shipped songs) <-> grid note 49 (C-4, FT2 naming: sample at its own rate). */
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

/* Output rate of vblastPlay: time constant 256 - 1000000/rate, integer divide. */
static int out_rate(const uint8_t *song) {
  int r = u16(song + 0x1F);
  return r > 3906 ? 1000000 / (1000000 / r) : 11111;
}

/* Tracker BPM whose tick (2.5/BPM s) is one 166-byte chunk at the output rate, x1000. */
static int tick_bpm_milli(const uint8_t *song) { return (int)((long long)out_rate(song) * 2500 / DTL_CHUNK); }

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
 * out (int32): [0] patterns, [1] chunks per step (tempo 0x1D - adjustrate, minimum 3) = ticks per step, [2] tick BPM x1000, [3] output rate,
 * then per digital track 4 ints: sample offset in lib (-1 when the sound is missing), frames (cut at
 * one step), rate (the output rate, not the DB.LIB header rate: db.exe never resamples), FM instrument
 * byte of the same index (0xB9), then patterns*16*16 grid notes, [p][row][channel].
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
  int tempo = u16(song + 0x1D), rate = out_rate(song);
  int chunks = tempo - DTL_ADJUSTRATE < 3 ? 3 : tempo - DTL_ADJUSTRATE; /* DT_play 04f5:2884-2892 */
  int step = chunks * DTL_CHUNK;
  out[1] = chunks; out[2] = tick_bpm_milli(song); out[3] = rate;
  for (int t = 0; t < DTL_TRACKS; t++) {
    int32_t *o = out + 4 + t * 4;
    o[0] = -1; o[1] = 0; o[2] = 0; o[3] = song[0xB9 + t];
    for (int i = 0; i < ns; i++) {
      if (!name_eq(snd[i].name, song + 0x21 + t * 9)) continue;
      int play = u16(song + 0xC1 + t * 2); /* play length in bytes, capped at 5000 by Drum Blaster */
      o[0] = snd[i].off;
      int fr = play > 0 && play < snd[i].len ? play : snd[i].len;
      o[1] = fr < step ? fr : step;
      o[2] = rate;
      break;
    }
  }
  int32_t *g = out + 4 + DTL_TRACKS * 4;
  for (int p = 0; p < pats; p++) {
    const uint8_t *pat = song + DTL_HEAD + p * DTL_PAT_BYTES; /* channel-major, 16 steps each */
    for (int r = 0; r < DTL_ROWS; r++)
      for (int c = 0; c < DTL_CHANNELS; c++) {
        int v = pat[c * DTL_ROWS + r];
        g[(p * DTL_ROWS + r) * DTL_CHANNELS + c] = v > NOTE_SHIFT ? v - NOTE_SHIFT : 0;
      }
  }
  return pats;
}

/*
 * Write `pats` patterns of grid notes ([p][row][channel], 0 = empty) over the original header into
 * `dst` (room for DTL_HEAD + pats*256); the tempo word comes from tracker speed and BPM
 * (step = speed * 2.5 / bpm s = tempo - adjustrate chunks). Returns the byte length, or -1.
 */
int dtl_encode(const uint8_t *song, int len, const int32_t *grid, int pats, int speed, int bpm, uint8_t *dst) {
  if (dtl_patterns(song, len) < 0 || pats < 1 || pats > 65536 || speed < 1 || bpm < 1) return -1;
  int tempo = (int)(((long long)speed * tick_bpm_milli(song) + bpm * 500LL) / (bpm * 1000LL)) + DTL_ADJUSTRATE;
  memcpy(dst, song, DTL_HEAD);
  dst[0x1B] = (pats - 1) & 0xFF; dst[0x1C] = (pats - 1) >> 8;
  dst[0x1D] = tempo & 0xFF; dst[0x1E] = (tempo >> 8) & 0xFF;
  for (int p = 0; p < pats; p++)
    for (int r = 0; r < DTL_ROWS; r++)
      for (int c = 0; c < DTL_CHANNELS; c++) {
        int n = grid[(p * DTL_ROWS + r) * DTL_CHANNELS + c];
        int v = n > 0 ? n + NOTE_SHIFT : 0;
        dst[DTL_HEAD + p * DTL_PAT_BYTES + c * DTL_ROWS + r] = v > 255 ? 255 : (uint8_t)v;
      }
  return DTL_HEAD + pats * DTL_PAT_BYTES;
}
