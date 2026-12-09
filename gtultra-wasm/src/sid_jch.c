/*
 * sid_jch.c - exact song-data decoder for JCH NewPlayer (V20 family) .sid files.
 *
 * Same contract as sid_hubbard.c: read the player's own song data (orderlists,
 * sequences, instruments, wave table) and replay its state machine in C, one
 * step per PSID play call, instead of tracing the SID registers. Our own
 * reading of the player; notes in thoughts/spot/2026-12-10-jch-newplayer-disasm.md.
 *
 * Tables are found by code signatures, so relocated builds of the same player
 * work. A file whose code does not match returns NULL and the caller falls back
 * to the register-trace decoder.
 *
 * Output: int32 [framesPerRow, origin, frames, count] then count x 15 ints
 * (voice, start, end(-1 held), note, instrument, ad, sr, waves, ringSync,
 * pulseStart, toFilter, filterMode, resonance, cutoff, restrike), the layout
 * readDecode() in sidToSng.ts reads.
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

#define JCH_ANY (-1)
#define JCH_NOTE_INTS 15

typedef struct {
  int songTable, enable, flag, funk, seqLo, seqHi, instVar, instBase, srVar, transVar;
  int cmd, waveTab, waveForm, freq, detune, pulse;
  int counter, counter3, clearLo, clearHi; /* init: counter = 3 or = speed; zeroed player variables */
} JchTables;

static int jchFind(const uint8_t *m, int from, int to, const int *pat, int n) {
  for (int a = from; a + n <= to; a++) {
    int i = 0;
    while (i < n && (pat[i] == JCH_ANY || m[a + i] == pat[i])) i++;
    if (i == n) return a;
  }
  return -1;
}
static int jchWord(const uint8_t *m, int a) { return m[a & 0xFFFF] | (m[(a + 1) & 0xFFFF] << 8); }

#define FIND(sig, ...) static const int sig[] = { __VA_ARGS__ }; if ((a = jchFind(m, lo, hi, sig, (int)(sizeof(sig) / sizeof(int)))) < 0) return 0
#define _ JCH_ANY

static int jchLocate(const uint8_t *m, int lo, int hi, JchTables *t) {
  int a;
  memset(t, 0, sizeof(*t));
  /* init: lda songtab,y; sta olptr,x; sta looplo,x; lda songtab+1,y; sta */
  FIND(ini, 0xB9, _, _, 0x9D, _, _, 0x9D, _, _, 0xB9, _, _, 0x9D);
  if (jchWord(m, a + 10) != jchWord(m, a + 1) + 1) return 0;
  t->songTable = jchWord(m, a + 1);
  /* init: lda voiceflag; beq; ldx #2; lda songtab+1,y */
  FIND(flg, 0xAD, _, _, 0xF0, _, 0xA2, 0x02, 0xB9);
  t->flag = jchWord(m, a + 1);
  /* main: speed counter; cmp #2; bcs (below 2 = funktempo) */
  FIND(spd, 0xCE, _, _, 0x10, _, 0xAD, _, _, 0x8D, _, _, 0xC9, 0x02, 0xB0);
  t->counter = jchWord(m, a + 1);
  /* init builds differ: some end with lda #3; sta counter, others start the counter at the song speed */
  for (int i = lo; i + 5 <= hi && !t->counter3; i++)
    t->counter3 = m[i] == 0xA9 && m[i + 1] == 0x03 && m[i + 2] == 0x8D && jchWord(m, i + 3) == t->counter;
  /* init: ldy #n; sta vars,y; dey; bpl (variables zeroed at song start) */
  FIND(clr, 0xA0, _, 0x99, _, _, 0x88, 0x10, _);
  t->clearLo = jchWord(m, a + 3); t->clearHi = t->clearLo + m[a + 1];
  /* ldy funkidx; lda funktab,y; sta counter; dec */
  FIND(fnk, 0xAC, _, _, 0xB9, _, _, 0x8D, _, _, 0xCE);
  t->funk = jchWord(m, a + 4);
  /* ldx #2; lda voiceon,x; bne +3; jmp next */
  FIND(von, 0xA2, 0x02, 0xBD, _, _, 0xD0, 0x03, 0x4C);
  t->enable = jchWord(m, a + 3);
  /* tay; lda seqlo,y; sta $fb; lda seqhi,y; sta $fc */
  FIND(seq, 0xA8, 0xB9, _, _, 0x85, _, 0xB9, _, _, 0x85);
  t->seqLo = jchWord(m, a + 2); t->seqHi = jchWord(m, a + 7);
  /* instrument byte: asl x3; sta instr,x; tay; lda insttab+1,y (SR); sta srvar,x */
  FIND(ins, 0x0A, 0x0A, 0x0A, 0x9D, _, _, 0xA8, 0xB9, _, _, 0x9D, _, _);
  t->instVar = jchWord(m, a + 4); t->instBase = jchWord(m, a + 8) - 1; t->srVar = jchWord(m, a + 11);
  /* orderlist transpose: asl; sta transpose,x; inc */
  FIND(trn, 0x0A, 0x9D, _, _, 0xFE);
  t->transVar = jchWord(m, a + 2);
  /* and #$3f; asl; tay; lda cmdtab,y */
  FIND(cmd, 0x29, 0x3F, 0x0A, 0xA8, 0xB9, _, _);
  t->cmd = jchWord(m, a + 5);
  /* ldy waveidx,x; lda wavetab,y; cmp #$7e */
  FIND(wv1, 0xBC, _, _, 0xB9, _, _, 0xC9, 0x7E);
  t->waveTab = jchWord(m, a + 4);
  /* cmp #$7f; bne; lda waveform,y (also the jump target column); sta */
  FIND(wv2, 0xC9, 0x7F, 0xD0, _, 0xB9, _, _, 0x9D);
  t->waveForm = jchWord(m, a + 5);
  /* tay; lda freqtab,y; clc; adc detune,x */
  FIND(frq, 0xA8, 0xB9, _, _, 0x18, 0x7D, _, _);
  t->freq = jchWord(m, a + 2); t->detune = jchWord(m, a + 6);
  /* lda pulsetab,y; cmp #$ff; beq; pha; and #$f0; sta */
  FIND(pls, 0xB9, _, _, 0xC9, 0xFF, 0xF0, _, 0x48, 0x29, 0xF0, 0x9D);
  t->pulse = jchWord(m, a + 1);
  return 1;
}
#undef _
#undef FIND

static int jchInitVar(const JchTables *t, const uint8_t *m, int a) {
  return a >= t->clearLo && a <= t->clearHi ? 0 : m[a & 0xFFFF];
}

static int jchNote(int freq, int clock) {
  if (freq == 0) return 0;
  double hz = (double)freq * clock / 16777216.0;
  if (hz < 20 || hz > 20000) return 0;
  int note = (int)floor(12 * log2(hz / 440) + 69 + 0.5);
  return note >= 1 && note <= 96 ? note : 0;
}

/* One voice of the player. Names follow the notes file; "Next" = read ahead, applied on the row. */
typedef struct {
  int on, ol, loop, seqIdx, tie, durNext, durLeft;
  int transNext, trans, instNext, inst, srNext, noteNext, note, gateNext, gate;
  int portaNext, porta, portaKeep, vibNext, vib, vibKeep, hardRestart;
  int wIdx, wSpd, wCnt, wave, freq, ad, sr, ctl;
  int open, pend; /* sounding note index; pitch still to be taken from the next wave step */
} JchVoice;

typedef struct {
  uint8_t *m;
  const JchTables *t;
  JchVoice v[3];
  int counter, speed, funkIdx;
} JchState;

/* Wave-table step (the per-call frequency/waveform update). */
static void jchWaveStep(JchState *s, int x) {
  uint8_t *m = s->m;
  const JchTables *t = s->t;
  JchVoice *v = &s->v[x];
  int y = v->wIdx & 0xFF, e = m[t->waveTab + y];
  if (m[(t->instBase + 2 + v->inst) & 0xFFFF] & 0x40) { /* drum: entry is the frequency hi byte */
    if (e == 0x7E) { v->wIdx = (v->wIdx - 1) & 0xFF; y = (y - 1) & 0xFF; e = m[t->waveTab + y]; }
    else if (e == 0x7F) { v->wIdx = y = m[t->waveForm + y]; e = m[t->waveTab + y]; }
    v->freq = e << 8;
  } else {
    if (!(e & 0x80)) {
      if (e == 0x7E) { v->wIdx = (v->wIdx - 1) & 0xFF; y = (y - 1) & 0xFF; e = m[t->waveTab + y]; }
      else if (e == 0x7F) { v->wIdx = y = m[t->waveForm + y]; e = m[t->waveTab + y]; }
    }
    int idx = (e & 0x80) ? (e << 1) & 0xFF : (((((e + v->note) & 0xFF) << 1) & 0xFF) + v->trans) & 0xFF;
    v->freq = (jchWord(m, t->freq + idx) + m[t->detune + x]) & 0xFFFF;
  }
  v->wave = m[t->waveForm + (v->wIdx & 0xFF)];
  if (--v->wCnt < 0) { v->wCnt = v->wSpd; v->wIdx = (v->wIdx + 1) & 0xFF; }
}

/* Event read from the orderlist and sequence (two ticks before the row it plays on). */
static void jchRead(JchState *s, int x) {
  uint8_t *m = s->m;
  const JchTables *t = s->t;
  JchVoice *v = &s->v[x];
  v->tie = 0;
  int b = m[v->ol];
  if (b & 0x80) { v->transNext = (b << 1) & 0xFF; v->ol = (v->ol + 1) & 0xFFFF; b = m[v->ol]; }
  int seq = m[(t->seqLo + b) & 0xFFFF] | (m[(t->seqHi + b) & 0xFFFF] << 8);
  for (int guard = 0; guard < 256; guard++) {
    int c = m[(seq + v->seqIdx) & 0xFFFF];
    if (!(c & 0x80)) break;
    if ((c & 0xE0) == 0x80) { v->tie = c & 0x10; v->durNext = c & 0x0F; }
    else if ((c & 0xE0) == 0xA0) { v->instNext = (c << 3) & 0xFF; v->srNext = m[(t->instBase + 1 + v->instNext) & 0xFFFF]; }
    else {
      int y = (c & 0x3F) << 1, k = m[(t->cmd + y) & 0xFFFF], arg = m[(t->cmd + y + 1) & 0xFFFF], type = k & 0xF0;
      if (type < 0x30) { v->portaNext = v->portaKeep = 1; }
      else if (type == 0x60) { v->vibNext = v->vibKeep = 1; }
      else if (type == 0xE0) s->speed = arg;
      else if (type == 0x90) v->srNext = arg;
      else if (type != 0xF0) { int r = (t->instBase + ((k & 0x1F) << 3)) & 0xFFFF; m[r + 6] = m[r + 7] = (uint8_t)arg; }
    }
    v->seqIdx++;
  }
  int c = m[(seq + v->seqIdx) & 0xFFFF];
  if (c == 0) { /* gate off: jump the wave program to its release index now */
    v->tie++;
    if (v->gate != 0xFE) {
      v->gateNext = 0xFE;
      int r = (t->instBase + v->inst) & 0xFFFF;
      if (m[r + 7] != m[r + 6]) v->wIdx = m[r + 7];
    }
  } else if (c == 0x7E) { v->tie++; v->gateNext = 0xFF; }
  else {
    v->noteNext = c;
    if (!v->portaKeep) v->portaNext = 0;
    if (!v->vibKeep) v->vibNext = 0;
    v->gateNext = 0xFF;
  }
  v->seqIdx++;
  if (m[(seq + v->seqIdx) & 0xFFFF] == 0x7F) {
    v->seqIdx = 0;
    v->ol = (v->ol + 1) & 0xFFFF;
    int o = m[v->ol];
    if (o == 0xFF) v->ol = v->loop;
    else if (o == 0xFE) { v->on = 0; v->ctl = 0; return; }
  }
  if (!v->tie) { /* new note: gate off now (hard restart zeroes AD/SR and skips the wave step) */
    v->gate = 0xFE;
    if (v->hardRestart) { v->ad = 0x0F; v->sr = 0; v->ctl = v->wave & v->gate; v->portaKeep = v->vibKeep = 0; return; }
  }
  jchWaveStep(s, x);
  v->ctl = v->wave & v->gate;
  v->portaKeep = v->vibKeep = 0;
}

typedef struct { int32_t *o; int cap, count, used, origin; int slot[256]; } JchOut;

static int jchOpen(JchOut *out, int x, int f, JchVoice *v, int restrike) {
  if (out->count == out->cap) {
    out->cap *= 2;
    int32_t *n = (int32_t *)realloc(out->o, sizeof(int32_t) * (size_t)(4 + out->cap * JCH_NOTE_INTS));
    if (!n) return 0;
    out->o = n;
  }
  int i = v->inst >> 3;
  if (!out->slot[i]) out->slot[i] = ++out->used;
  int32_t *p = out->o + 4 + out->count * JCH_NOTE_INTS;
  p[0] = x; p[1] = f; p[2] = -1; p[3] = 0; p[4] = out->slot[i]; p[5] = v->ad; p[6] = v->sr;
  p[7] = 0; p[8] = 0; p[9] = 0; p[10] = p[11] = p[12] = p[13] = 0; p[14] = restrike;
  if (out->origin < 0) out->origin = f;
  v->open = out->count++;
  v->pend = 1;
  return 1;
}

/*
 * Decoded notes for subsong, or NULL when the file is not JCH NewPlayer V20.
 * frames counts PSID play calls (the trace's frame unit). Caller free()s.
 */
EMSCRIPTEN_KEEPALIVE int32_t *sid_jch_decode(const uint8_t *sid, int len, int subsong, int frames, int *outLen) {
  *outLen = 0;
  if (len < 0x7C || sid[1] != 'S' || sid[2] != 'I' || sid[3] != 'D' || (sid[0] != 'P' && sid[0] != 'R')) return NULL;
  int dataOffset = (sid[6] << 8) | sid[7], loadField = (sid[8] << 8) | sid[9];
  int playAddr = (sid[12] << 8) | sid[13], songs = (sid[14] << 8) | sid[15];
  int flags = ((sid[4] << 8) | sid[5]) >= 2 ? (sid[0x76] << 8) | sid[0x77] : 0;
  int clock = ((flags >> 2) & 3) == 2 ? 1022727 : 985248;
  int load = loadField, code = dataOffset;
  if (load == 0) { if (len < dataOffset + 2) return NULL; load = sid[dataOffset] | (sid[dataOffset + 1] << 8); code += 2; }
  int n = len - code;
  if (n <= 0 || code >= len) return NULL;
  if (load + n > 0x10000) n = 0x10000 - load;
  int song = subsong < 0 ? 0 : subsong;
  if (song >= (songs ? songs : 1)) return NULL;
  uint8_t *m = (uint8_t *)calloc(0x10000, 1);
  memcpy(m + load, sid + code, (size_t)n);
  JchTables t;
  if (!jchLocate(m, load, load + n, &t)) { free(m); return NULL; }
  if (frames <= 0) frames = 18000;
  /* Multispeed wrapper: lda zp; eor #1; sta zp; beq half-frame -> main tick on every second call. */
  int calls = m[playAddr] == 0xA5 && m[playAddr + 2] == 0x49 && m[playAddr + 3] == 0x01 ? 2 : 1;

  /* Song init (player init routine): orderlist and loop pointers, speed, enabled voices. */
  JchState s;
  memset(&s, 0, sizeof(s));
  s.m = m; s.t = &t;
  int y = (song << 3) & 0xFF;
  s.speed = m[(t.songTable + y + 6) & 0xFFFF];
  int mask = m[(t.songTable + y + 7) & 0xFFFF];
  for (int x = 0; x < 3; x++) {
    JchVoice *v = &s.v[x];
    v->ol = v->loop = jchWord(m, t.songTable + y + 2 * x);
    if (m[t.flag] && (mask & 0x80)) v->loop = jchWord(m, t.songTable + y + 8 + 2 * x);
    v->on = m[t.flag] ? mask & (1 << x) : m[t.enable + x];
    /* Builds that do not zero these keep the ripped file's leftover transpose, instrument and SR. */
    v->transNext = jchInitVar(&t, m, t.transVar + x); v->instNext = jchInitVar(&t, m, t.instVar + x);
    v->srNext = jchInitVar(&t, m, t.srVar + x);
    v->open = -1;
  }
  s.counter = t.counter3 ? 3 : s.speed; s.funkIdx = 1;
  int speed0 = s.speed;

  JchOut out;
  memset(&out, 0, sizeof(out));
  out.cap = 256; out.origin = -1;
  out.o = (int32_t *)malloc(sizeof(int32_t) * (size_t)(4 + out.cap * JCH_NOTE_INTS));
  if (!out.o) { free(m); return NULL; }

  for (int f = 0; f < frames; f++) {
    int prevCtl[3], fresh[3] = { 0, 0, 0 };
    for (int x = 0; x < 3; x++) prevCtl[x] = s.v[x].ctl;
    if (calls == 2 && (f & 1)) {
      /* half-frame call: wave step and control for every voice */
      for (int x = 2; x >= 0; x--) { jchWaveStep(&s, x); s.v[x].ctl = s.v[x].wave & s.v[x].gate; }
    } else {
      if (--s.counter < 0) {
        s.counter = s.speed;
        if (s.speed < 2) { s.counter = m[(t.funk + s.funkIdx) & 0xFFFF]; if (--s.funkIdx < 0) s.funkIdx = 1; }
      }
      for (int x = 2; x >= 0; x--) {
        JchVoice *v = &s.v[x];
        if (!v->on) continue;
        if (s.counter == 0 && --v->durLeft < 0) { /* row: apply the event read two ticks ago */
          int oldNote = v->note, oldTrans = v->trans;
          v->gate = v->gateNext; v->note = v->noteNext; v->trans = v->transNext; v->porta = v->portaNext;
          v->vib = v->vibNext; v->inst = v->instNext; v->durLeft = v->durNext;
          if (!v->tie) {
            int r = (t.instBase + v->inst) & 0xFFFF, b2 = m[r + 2];
            v->wIdx = m[r + 6]; v->hardRestart = b2 & 0x80; v->wCnt = v->wSpd = b2 & 0x0F;
            v->ad = m[r]; v->sr = v->srNext; v->ctl = 0x09;
            if (v->open >= 0 && out.o[4 + v->open * JCH_NOTE_INTS + 2] < 0) out.o[4 + v->open * JCH_NOTE_INTS + 2] = f;
            if (!jchOpen(&out, x, f, v, 0)) { free(m); free(out.o); return NULL; }
            int pb = m[(t.pulse + m[r + 5]) & 0xFFFF];
            out.o[4 + v->open * JCH_NOTE_INTS + 9] = pb == 0xFF ? 0 : ((pb & 0x0F) << 8) | (pb & 0xF0);
            fresh[x] = 1;
            continue;
          }
          /* shortcut: a tie/legato pitch change under a held gate is a new restrike note; porta and
           * vibrato offsets are not modelled (base pitch only), extend when a tune needs slides */
          jchWaveStep(&s, x);
          v->ctl = v->wave & v->gate;
          v->portaKeep = v->vibKeep = 0;
          if ((prevCtl[x] & 1) && (v->ctl & 1) && (v->note != oldNote || v->trans != oldTrans)) {
            if (v->open >= 0 && out.o[4 + v->open * JCH_NOTE_INTS + 2] < 0) out.o[4 + v->open * JCH_NOTE_INTS + 2] = f;
            if (!jchOpen(&out, x, f, v, 1)) { free(m); free(out.o); return NULL; }
            fresh[x] = 1;
          }
          continue;
        }
        if (s.counter == 2 && v->durLeft == 0) { jchRead(&s, x); continue; }
        jchWaveStep(&s, x);
        v->ctl = v->wave & v->gate;
        v->portaKeep = v->vibKeep = 0;
      }
    }
    for (int x = 0; x < 3; x++) {
      JchVoice *v = &s.v[x];
      int32_t *p = v->open >= 0 ? out.o + 4 + v->open * JCH_NOTE_INTS : NULL;
      if (!fresh[x] && (v->ctl & 1) && !(prevCtl[x] & 1)) { /* re-gate without retrigger (tie after a release) */
        if (!jchOpen(&out, x, f, v, 0)) { free(m); free(out.o); return NULL; }
        fresh[x] = 1;
        p = out.o + 4 + v->open * JCH_NOTE_INTS;
      }
      if (fresh[x] || !p) continue;
      if (v->pend) { p[3] = jchNote(v->freq, clock); p[7] = (v->ctl >> 4) & 0x0F; v->pend = 0; }
      if (!(v->ctl & 1) && p[2] < 0) p[2] = f;
    }
  }
  free(m);
  if (out.count == 0) { free(out.o); return NULL; }
  out.o[0] = (speed0 + 1) * calls; out.o[1] = out.origin < 0 ? 0 : out.origin; out.o[2] = frames; out.o[3] = out.count;
  *outLen = (4 + out.count * JCH_NOTE_INTS) * 4;
  return out.o;
}
