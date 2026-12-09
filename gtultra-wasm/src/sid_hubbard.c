/*
 * sid_hubbard.c - exact song-data decoder for Rob Hubbard's C64 music driver
 * (Commando, Monty on the Run and relocated copies of the same core).
 *
 * The driver is not emulated. Its tables are located by byte signatures in the
 * PSID memory image, then the driver's own pattern state machine (speed
 * counter, per-voice track/pattern offsets, length counters, release check) is
 * replayed frame by frame. The result is the composer's notes, instruments and
 * durations, in the same int32 layout as sid_decode_notes (sidtosng.c), so
 * SIDParser.ts can use either. Driver notes:
 * thoughts/spot/2026-12-09-hubbard-driver-disasm.md.
 *
 * Playback is untouched: the app still runs the original SID code.
 */
#include <stdint.h>
#include <stdlib.h>
#include <string.h>
#include <math.h>
#ifdef __EMSCRIPTEN__
#include <emscripten.h>
#else
#ifndef EMSCRIPTEN_KEEPALIVE
#define EMSCRIPTEN_KEEPALIVE
#endif
#endif

#define HUB_ANY (-1)

typedef struct {
  int speedCounter, resetSpeed, songSpeed; /* songSpeed: per-song speed table, 0 = none */
  int trackLo, trackHi;                    /* per-voice current track pointer (lo x3, hi x3) */
  int songTable, patLo, patHi, freq, instrVar, instrBase, musicSongs;
} HubTables;

static int hubFind(const uint8_t *m, int from, int to, const int *pat, int n) {
  for (int a = from; a + n <= to; a++) {
    int i = 0;
    while (i < n && (pat[i] == HUB_ANY || m[a + i] == pat[i])) i++;
    if (i == n) return a;
  }
  return -1;
}
static int hubWord(const uint8_t *m, int a) { return m[a] | (m[a + 1] << 8); }

/* Returns 1 when every table of the Hubbard core is found in [lo, hi). */
static int hubLocate(const uint8_t *m, int lo, int hi, int initAddr, HubTables *t) {
  memset(t, 0, sizeof(*t));
  /* dec counter; bpl +n; lda resetspd; sta counter */
  static const int spd[] = { 0xCE, HUB_ANY, HUB_ANY, 0x10, HUB_ANY, 0xAD, HUB_ANY, HUB_ANY, 0x8D, HUB_ANY, HUB_ANY };
  int a = hubFind(m, lo, hi, spd, 11);
  if (a < 0 || hubWord(m, a + 1) != hubWord(m, a + 9)) return 0;
  t->speedCounter = hubWord(m, a + 1); t->resetSpeed = hubWord(m, a + 6);
  /* lda tracklo,x; sta zp; lda trackhi,x; sta zp+1 */
  static const int trk[] = { 0xBD, HUB_ANY, HUB_ANY, 0x85, HUB_ANY, 0xBD, HUB_ANY, HUB_ANY, 0x85, HUB_ANY };
  for (a = lo; (a = hubFind(m, a, hi, trk, 10)) >= 0; a++)
    if (m[a + 9] == m[a + 4] + 1 && hubWord(m, a + 6) == hubWord(m, a + 1) + 3) break;
  if (a < 0) return 0;
  t->trackLo = hubWord(m, a + 1); t->trackHi = hubWord(m, a + 6);
  /* tay; lda patlo,y; sta zp; lda pathi,y; sta zp */
  static const int pat[] = { 0xA8, 0xB9, HUB_ANY, HUB_ANY, 0x85, HUB_ANY, 0xB9, HUB_ANY, HUB_ANY, 0x85 };
  if ((a = hubFind(m, lo, hi, pat, 10)) < 0) return 0;
  t->patLo = hubWord(m, a + 2); t->patHi = hubWord(m, a + 7);
  /* asl; tay; lda modeflag; bpl +n; lda freqlo,y */
  static const int frq[] = { 0x0A, 0xA8, 0xAD, HUB_ANY, HUB_ANY, 0x10, HUB_ANY, 0xB9, HUB_ANY, HUB_ANY };
  if ((a = hubFind(m, lo, hi, frq, 10)) < 0) return 0;
  t->freq = hubWord(m, a + 8);
  /* bpl +n; sta porta,x; jmp ...; sta instr,x */
  static const int ins[] = { 0x10, HUB_ANY, 0x9D, HUB_ANY, HUB_ANY, 0x4C, HUB_ANY, HUB_ANY, 0x9D, HUB_ANY, HUB_ANY };
  if ((a = hubFind(m, lo, hi, ins, 11)) < 0) return 0;
  t->instrVar = hubWord(m, a + 9);
  /* asl; asl; asl; tax; lda control,x (control is byte 2 of the 8-byte record) */
  static const int rec[] = { 0x0A, 0x0A, 0x0A, 0xAA, 0xBD, HUB_ANY, HUB_ANY };
  if ((a = hubFind(m, lo, hi, rec, 7)) < 0) return 0;
  t->instrBase = hubWord(m, a + 5) - 2;
  /* lda songtbl,x; sta tracklo,y; inx; iny; cpy #6 */
  int song[] = { 0xBD, HUB_ANY, HUB_ANY, 0x99, t->trackLo & 0xFF, t->trackLo >> 8, 0xE8, 0xC8, 0xC0, 0x06 };
  int s = hubFind(m, lo, hi, song, 10);
  if (s < 0) return 0;
  t->songTable = hubWord(m, s + 1);
  /* Optional per-song speed: lda speedtbl,x; sta resetspd, shortly before the song copy. */
  int sp[] = { 0xBD, HUB_ANY, HUB_ANY, 0x8D, t->resetSpeed & 0xFF, t->resetSpeed >> 8 };
  int b = hubFind(m, s - 32 > lo ? s - 32 : lo, s, sp, 6);
  if (b >= 0) t->songSpeed = hubWord(m, b + 1);
  /* PSID init (after any jmp chain): cmp #songs; bcs <sound effects>. */
  for (int j = 0; j < 3 && initAddr >= lo && initAddr + 2 < hi && m[initAddr] == 0x4C; j++) initAddr = hubWord(m, initAddr + 1);
  static const int cmp[] = { 0xC9, HUB_ANY, 0xB0 };
  int c = initAddr >= lo ? hubFind(m, initAddr, initAddr + 16 < hi ? initAddr + 16 : hi, cmp, 3) : -1;
  if (c < 0) return 0;
  t->musicSongs = m[c + 1];
  return 1;
}

static int hubNote(int freq, int clock) {
  if (freq == 0) return 0;
  double hz = (double)freq * clock / 16777216.0;
  if (hz < 20 || hz > 20000) return 0;
  int note = (int)floor(12 * log2(hz / 440) + 69 + 0.5);
  return note >= 1 && note <= 96 ? note : 0;
}

#define HUB_NOTE_INTS 15

/*
 * Decoded notes for subsong (PSID init A value), or NULL when the file is not
 * the Hubbard core or the subsong is a sound effect. Caller free()s.
 */
EMSCRIPTEN_KEEPALIVE int32_t *sid_hubbard_decode(const uint8_t *sid, int len, int subsong, int frames, int *outLen) {
  *outLen = 0;
  if (len < 0x7C || sid[1] != 'S' || sid[2] != 'I' || sid[3] != 'D' || (sid[0] != 'P' && sid[0] != 'R')) return NULL;
  int dataOffset = (sid[6] << 8) | sid[7], loadField = (sid[8] << 8) | sid[9], initAddr = (sid[10] << 8) | sid[11];
  int flags = ((sid[4] << 8) | sid[5]) >= 2 ? (sid[0x76] << 8) | sid[0x77] : 0;
  int clock = ((flags >> 2) & 3) == 2 ? 1022727 : 985248;
  int load = loadField, code = dataOffset;
  if (load == 0) { if (len < dataOffset + 2) return NULL; load = sid[dataOffset] | (sid[dataOffset + 1] << 8); code += 2; }
  int n = len - code;
  if (n <= 0 || load + n > 0x10000) n = 0x10000 - load;
  if (n <= 0 || code >= len) return NULL;
  if (n > len - code) n = len - code;
  uint8_t *m = (uint8_t *)calloc(0x10000, 1);
  memcpy(m + load, sid + code, (size_t)n);
  HubTables t;
  int song = subsong < 0 ? 0 : subsong;
  if (!hubLocate(m, load, load + n, initAddr, &t) || song >= t.musicSongs) { free(m); return NULL; }
  if (frames <= 0) frames = 18000;

  /* Song init: speed and the three track pointers. */
  int spd = t.songSpeed ? m[t.songSpeed + song] : m[t.resetSpeed];
  int counter = m[t.speedCounter], track[3];
  for (int v = 0; v < 3; v++) track[v] = m[t.songTable + song * 6 + v] | (m[t.songTable + song * 6 + 3 + v] << 8);
  /* The driver keeps its voice state in 3-byte arrays below instr: posoffset, patoffset, lengthleft,
   * savelnthcc, voicectrl, notenum, instr. The state lives in m itself because pitch bytes past the
   * frequency table read these live bytes (Commando's pitch $68 reads voicectrl 0 and 1). */
  uint8_t *pos = m + t.instrVar - 18, *patOff = pos + 3, *left = pos + 6, *ctl = pos + 9, *vctl = pos + 12, *instr = pos + 18;
  for (int v = 0; v < 3; v++) pos[v] = patOff[v] = left[v] = 0;
  int open[3] = { -1, -1, -1 }; /* index of the voice's sounding note */
  int slot[256], used = 0; /* driver instrument -> grid instrument, numbered by first use */
  for (int i = 0; i < 256; i++) slot[i] = 0;

  int cap = 256, count = 0, origin = -1, stopped = 0;
  int32_t *o = (int32_t *)malloc(sizeof(int32_t) * (size_t)(4 + cap * HUB_NOTE_INTS));
  for (int f = 0; f < frames && !stopped; f++) {
    counter = (counter - 1) & 0xFF;
    if (counter & 0x80) counter = spd;
    m[t.speedCounter] = (uint8_t)counter;
    if (counter != spd) continue;
    if (origin < 0) origin = f;
    for (int v = 2; v >= 0 && !stopped; v--) {
      left[v]--;
      if (!(left[v] & 0x80)) {
        /* Release: the last row of a note with the no-release bit (5) clear gates off. */
        if (!(ctl[v] & 0x20) && left[v] == 0 && open[v] >= 0) { o[4 + open[v] * HUB_NOTE_INTS + 2] = f; open[v] = -1; }
        continue;
      }
      int b, guard = 0;
      while ((b = m[(track[v] + pos[v]) & 0xFFFF]) == 0xFF && guard++ < 2) pos[v] = patOff[v] = left[v] = 0;
      if (b >= 0xFE) { /* $FE: the driver stops all voices */
        for (int w = 0; w < 3; w++) if (open[w] >= 0) { o[4 + open[w] * HUB_NOTE_INTS + 2] = f; open[w] = -1; }
        stopped = 1; break;
      }
      int pp = m[(t.patLo + b) & 0xFFFF] | (m[(t.patHi + b) & 0xFFFF] << 8);
      int y = patOff[v], b0 = m[(pp + y) & 0xFFFF];
      ctl[v] = b0; left[v] = b0 & 0x1F;
      if (open[v] >= 0) { o[4 + open[v] * HUB_NOTE_INTS + 2] = f; open[v] = -1; }
      if (!(b0 & 0x40)) { /* bit 6 = append: gate off, no new note */
        patOff[v]++;
        if (b0 & 0x80) {
          int b1 = m[(pp + ++y) & 0xFFFF];
          if (!(b1 & 0x80)) instr[v] = b1;
          patOff[v]++;
        }
        int pitch = pos[15 + v] = m[(pp + ((y + 1) & 0xFF)) & 0xFFFF];
        int fy = (pitch << 1) & 0xFF, rec = (t.instrBase + ((instr[v] << 3) & 0xFF)) & 0xFFFF;
        int ctrl = m[rec + 2];
        if (count == cap) { cap *= 2; o = (int32_t *)realloc(o, sizeof(int32_t) * (size_t)(4 + cap * HUB_NOTE_INTS)); }
        int32_t *p = o + 4 + count * HUB_NOTE_INTS;
        p[0] = v; p[1] = f; p[2] = -1; p[3] = hubNote(m[t.freq + fy] | (m[t.freq + fy + 1] << 8), clock);
        if (!slot[instr[v]]) slot[instr[v]] = ++used;
        p[4] = slot[instr[v]]; p[5] = m[rec + 3]; p[6] = m[rec + 4]; p[7] = ctrl >> 4; p[8] = ctrl & 6;
        p[9] = (m[rec] | (m[rec + 1] << 8)) & 0xFFF; p[10] = p[11] = p[12] = p[13] = p[14] = 0;
        open[v] = count++;
      }
      vctl[v] = m[(t.instrBase + ((instr[v] << 3) & 0xFF) + 2) & 0xFFFF];
      patOff[v]++;
      if (m[(pp + patOff[v]) & 0xFFFF] == 0xFF) { patOff[v] = 0; pos[v]++; }
    }
  }
  free(m);
  if (count == 0) { free(o); return NULL; }
  o[0] = spd + 1; o[1] = origin < 0 ? 0 : origin; o[2] = frames; o[3] = count;
  *outLen = (4 + count * HUB_NOTE_INTS) * 4;
  return o;
}
