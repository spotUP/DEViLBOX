/* SPDX-License-Identifier: MIT */
/* DEViLBOX wrapper around upstream Mutable Instruments Plaits (upstream/, MIT, Emilie Gillet).
 * One plaits::Voice per DEViLBOX voice, each with its own 16 KB engine buffer as on the module (plaits.cc).
 * Plaits renders at its fixed 48 kHz in 12-sample blocks; each voice is linearly resampled to the host rate.
 * The module's TRIG and LEVEL jacks are driven by the note: TRIG patched = each note-on is a trigger (internal
 * decay envelope, low pass gate ping); LEVEL patched = velocity while held, zero after release (gate on the LPG).
 * The wrapper adds velocity, volume and a release fade so unpatched drones stop on note-off.
 * The Frequency pot follows the module's ui.cc (firmware 1.2, ENABLE_LFO_MODE): octave setting 0 = low frequency
 * range, 1..8 = one octave with +/-7 semitones, 9 = +/-4 octaves; 0 V on V/OCT = the played note against middle C.
 * The MODEL, FM, HARMONICS, TIMBRE and MORPH jacks take an internal source (velocity, a triangle low frequency
 * oscillator, or a random value per note) scaled by one depth; jack gains are settings.cc's calibration scales
 * with depth 1 = full converter range. A jack with no source is unpatched, so upstream normals it as the module does. */
#include <new>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <math.h>
#include "plaits/dsp/voice.h"
#include "plaits/dsp/engine/speech_engine.h"

using namespace plaits;

enum {
  PP_ENGINE,      /* 0..23 (upstream engine index: 0..7 bank three, 8..15 bank one, 16..23 bank two) */
  PP_HARMONICS,   /* 0..1 */
  PP_TIMBRE,
  PP_MORPH,
  PP_FREQUENCY,   /* 0..1: -24..+24 semitones around the played note */
  PP_FM_AMOUNT,   /* attenuverters 0..1 = -1..+1 (ui.cc: pot * 2 - 1) */
  PP_TIMBRE_AMOUNT,
  PP_MORPH_AMOUNT,
  PP_DECAY,       /* hidden parameter of the Morph pot */
  PP_LPG_COLOUR,  /* hidden parameter of the Timbre pot */
  PP_TRIGGER,     /* TRIG jack patched: 0/1 */
  PP_LEVEL,       /* LEVEL jack patched: 0/1 */
  PP_AUX_MIX,     /* 0 = OUT, 1 = AUX */
  PP_VOLUME,
  PP_RELEASE,     /* 0..1 */
  PP_OCTAVE,      /* 0..9: hidden parameter of the Harmonics pot (ui.cc octave_ * 10) */
  PP_MODEL_SOURCE,     /* jack sources: 0 unpatched, 1 velocity, 2 low frequency oscillator, 3 random per note */
  PP_FM_SOURCE,
  PP_HARMONICS_SOURCE,
  PP_TIMBRE_SOURCE,
  PP_MORPH_SOURCE,
  PP_LFO_RATE,    /* 0..1: 0.05 Hz .. 51 Hz */
  PP_MOD_DEPTH,   /* 0..1: level of the internal sources */
  PP_NUM
};
static const float kDefaults[PP_NUM] = {8, 0.5f, 0.5f, 0.5f, 0.5f, 0.5f, 0.5f, 0.5f, 0.5f, 0.5f, 1, 0, 0, 0.8f, 0.2f, 9, 0, 0, 0, 0, 0, 0.5f, 0.5f};

enum { NV = 4, kEngineBuffer = 16384, kRender = 12 };
static float g_sr = 48000.0f;

struct pvoice {
  Voice voice;
  char buffer[kEngineBuffer];
  Voice::Frame frames[kRender];
  int pos;
  float prev_o, cur_o, prev_a, cur_a, frac;
  int note, held, active, trig_pending;
  float vel, gate, rnd;
  unsigned age;
};

struct plaits_t {
  float p[PP_NUM];
  pvoice *vc[NV];
  unsigned clock, seed;
  float lfo_phase;
};

/* The speech model speaks 13.5 dB under the level our other speech synths share (measured on typed words,
   src/engine/speech/__tests__/speechVoicesShareALevel.test.ts). Per rendered block: the MODEL jack can change the model. */
static const int kSpeechModel = 15;
static const float kSpeechGain = 4.73f;

static float clamp01(float x) { return x < 0.0f ? 0.0f : x > 1.0f ? 1.0f : x; }

/* Jack voltage of an internal source, -1..+1 before the jack's calibration scale. */
static float source(const plaits_t *s, const pvoice *v, int param) {
  const float depth = clamp01(s->p[PP_MOD_DEPTH]);
  switch ((int)(s->p[param] + 0.5f)) {
    case 1: return v->vel * depth;
    case 2: return (s->lfo_phase < 0.5f ? 4.0f * s->lfo_phase - 1.0f : 3.0f - 4.0f * s->lfo_phase) * depth;
    case 3: return v->rnd * depth;
  }
  return 0.0f;
}

static void render_block(plaits_t *s, pvoice *v) {
  Patch patch;
  Modulations mod;
  memset(&mod, 0, sizeof(mod));
  int engine = (int)(s->p[PP_ENGINE] + 0.5f);
  patch.engine = engine < 0 ? 0 : engine > 23 ? 23 : engine;
  patch.harmonics = clamp01(s->p[PP_HARMONICS]);
  patch.timbre = clamp01(s->p[PP_TIMBRE]);
  patch.morph = clamp01(s->p[PP_MORPH]);
  const float transposition = clamp01(s->p[PP_FREQUENCY]) * 2.0f - 1.0f;
  const int octave = (int)(s->p[PP_OCTAVE] + 0.5f);
  if (octave <= 0) patch.note = -48.37f + transposition * 60.0f;        /* ui.cc Poll, ENABLE_LFO_MODE */
  else if (octave >= 9) patch.note = 60.0f + transposition * 48.0f;
  else patch.note = transposition * 7.0f + (float)octave * 12.0f;
  patch.frequency_modulation_amount = clamp01(s->p[PP_FM_AMOUNT]) * 2.0f - 1.0f;
  patch.timbre_modulation_amount = clamp01(s->p[PP_TIMBRE_AMOUNT]) * 2.0f - 1.0f;
  patch.morph_modulation_amount = clamp01(s->p[PP_MORPH_AMOUNT]) * 2.0f - 1.0f;
  patch.decay = clamp01(s->p[PP_DECAY]);
  patch.lpg_colour = clamp01(s->p[PP_LPG_COLOUR]);
  mod.note = (float)v->note - 60.0f;
  mod.trigger_patched = s->p[PP_TRIGGER] >= 0.5f;
  mod.level_patched = s->p[PP_LEVEL] >= 0.5f;
  /* Gate high while held, as on the module's TRIG jack (six-op FM gates its DX7 envelopes on TRIGGER_HIGH).
     A new note forces one low block first, so a retrigger of a held voice still gives a rising edge. */
  mod.trigger = (v->held && !v->trig_pending) ? 1.0f : 0.0f;
  v->trig_pending = 0;
  mod.level = v->held ? v->vel : 0.0f;
  /* settings.cc calibration scales: MODEL 1.03, FM 60 semitones, HARMONICS 1, TIMBRE and MORPH 1.6 */
  mod.engine = source(s, v, PP_MODEL_SOURCE) * 1.03f;
  mod.frequency = source(s, v, PP_FM_SOURCE) * 60.0f;
  mod.harmonics = source(s, v, PP_HARMONICS_SOURCE);
  mod.timbre = source(s, v, PP_TIMBRE_SOURCE) * 1.6f;
  mod.morph = source(s, v, PP_MORPH_SOURCE) * 1.6f;
  mod.frequency_patched = s->p[PP_FM_SOURCE] >= 0.5f;
  mod.timbre_patched = s->p[PP_TIMBRE_SOURCE] >= 0.5f;
  mod.morph_patched = s->p[PP_MORPH_SOURCE] >= 0.5f;
  v->voice.Render(patch, mod, v->frames, kRender);
  v->pos = 0;
}

/* ---- Typed-text word bank ------------------------------------------------
   Input records (15 bytes each) come from DEViLBOX's text-to-phoneme path
   (src/engine/speech/tms5220PhonemeMap.ts): flags (bit 0 = first frame of a
   phrase, bit 1 = unvoiced), energy 0..15, pitch 0..31 (TMS5100 5-bit index),
   K1..K10 indices (TMS5100 tables too), duration in ms (little endian 16 bit). They are packed here
   into the bitstream LPCSpeechSynthWordBank::LoadNextWord reads: energy 4,
   repeat 1, period 6, K 5 5 4 4 (+ 4 4 4 3 3 3 when voiced), 0xF ends a
   phrase and pads to a byte. Bits go LSB first because BitStream reverses
   every byte before reading it. */
enum { kTypedBytes = 8192, kTypedMaxFrames = 1000, kTypedMaxWords = 31, kRecordSize = 15 };
static uint8_t g_typed[kTypedBytes];

/* TMS5100 pitch table (period in 8 kHz samples), as in tms5220PhonemeMap.ts */
static const uint8_t kTms5100Period[32] = {
  0, 41, 43, 45, 47, 49, 51, 53, 55, 58, 60, 63, 66, 70, 73, 76,
  79, 83, 87, 90, 94, 99, 103, 107, 112, 118, 123, 129, 134, 140, 147, 153
};
/* LPCSpeechSynthWordBank::period_lut_ (private upstream, copied verbatim) */
static const uint8_t kPlaitsPeriod[64] = {
  0, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31,
 32, 33, 34, 35, 36, 37, 38, 39, 40, 41, 42, 43, 45, 47, 49, 51, 53,
 54, 57, 59, 61, 63, 66, 69, 71, 73, 77, 79, 81, 85, 87, 92, 95, 99,
 102, 106, 110, 115, 119, 123, 128, 133, 138, 143, 149, 154, 160
};

/* K1..K10 index of the TMS5100 (the Speak & Spell chip, whose tables the frames are written in)
   -> index of the nearest value in LPCSpeechSynthWordBank::k0_lut_..k9_lut_, which hold the
   TMS5220 tables. The same index is another filter there: K1 index 18 is +0.09 against -0.66. */
static const uint8_t kPlaitsK[10][32] = {
  {0, 2, 4, 6, 7, 10, 12, 14, 15, 16, 17, 18, 19, 19, 20, 21, 22, 23, 24, 24, 25, 26, 27, 28, 28, 29, 30, 31, 31, 31, 31, 31},
  {0, 0, 1, 2, 3, 4, 5, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 24, 25, 26, 31},
  {1, 1, 2, 3, 4, 5, 6, 7, 9, 10, 11, 12, 13, 14, 15, 15},
  {0, 0, 1, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11, 12, 12, 13},
  {0, 1, 2, 3, 3, 4, 5, 7, 8, 9, 10, 11, 12, 12, 13, 14},
  {0, 0, 1, 2, 3, 4, 6, 7, 8, 9, 10, 11, 12, 13, 14, 14},
  {0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 12, 13, 14},
  {0, 1, 2, 3, 4, 5, 6, 6},
  {0, 1, 2, 3, 4, 5, 6, 7},
  {0, 1, 2, 3, 4, 5, 5, 6},
};

struct bitwriter { int pos, bit; bool full; };

static void put_bits(bitwriter *w, unsigned value, int n) {
  for (int i = n - 1; i >= 0; i--) {
    if (w->pos >= kTypedBytes) { w->full = true; return; }
    if (w->bit == 0) g_typed[w->pos] = 0;
    if ((value >> i) & 1) g_typed[w->pos] |= (uint8_t)(1 << w->bit);
    if (++w->bit == 8) { w->bit = 0; w->pos++; }
  }
}

static void end_word(bitwriter *w) {
  put_bits(w, 0xF, 4);
  if (w->bit) { w->bit = 0; w->pos++; }
}

static int plaits_period_index(int tms_pitch) {
  if (tms_pitch <= 0 || tms_pitch > 31) return 0;
  const int period = kTms5100Period[tms_pitch];
  int best = 1;
  for (int i = 2; i < 64; i++) {
    if (abs(kPlaitsPeriod[i] - period) < abs(kPlaitsPeriod[best] - period)) best = i;
  }
  return best;
}

/* Packs the records into the bank and returns its size in bytes (0 = off). */
static int pack_typed_bank(const uint8_t *rec, int count) {
  bitwriter w = {0, 0, false};
  int frames = 0, words = 0;
  bool open = false;
  for (int r = 0; r < count; r++, rec += kRecordSize) {
    if ((rec[0] & 1) && open) {
      end_word(&w);
      open = false;
      if (words >= kTypedMaxWords) break;
    }
    if (!open) { words++; open = true; }
    const int energy = rec[1] > 14 ? 14 : rec[1];  /* 15 is the stop code */
    const int period = (rec[0] & 2) ? 0 : plaits_period_index(rec[2]);
    const int ms = rec[13] | (rec[14] << 8);
    int repeat = (ms + 12) / 25;  /* 40 frames per second */
    if (repeat < 1) repeat = 1;
    for (int f = 0; f < repeat && frames < kTypedMaxFrames; f++, frames++) {
      put_bits(&w, (unsigned)energy, 4);
      if (!energy) continue;
      put_bits(&w, 0, 1);
      put_bits(&w, (unsigned)period, 6);
      static const uint8_t kBits[10] = {5, 5, 4, 4, 4, 4, 4, 3, 3, 3};
      for (int k = 0; k < (period ? 10 : 4); k++)
        put_bits(&w, kPlaitsK[k][rec[3 + k] & ((1 << kBits[k]) - 1)], kBits[k]);
    }
    if (frames >= kTypedMaxFrames) break;
  }
  if (open) end_word(&w);
  /* Out of room: drop the bank rather than hand the reader a cut phrase. */
  return w.full || frames == 0 ? 0 : w.pos;
}

extern "C" {

void *plaits_create(float sample_rate) {
  plaits_t *s = (plaits_t *)calloc(1, sizeof(plaits_t));
  if (!s) return 0;
  g_sr = sample_rate > 8000.0f ? sample_rate : 48000.0f;
  memcpy(s->p, kDefaults, sizeof(kDefaults));
  for (int i = 0; i < NV; i++) {
    void *mem = calloc(1, sizeof(pvoice));
    if (!mem) {
      while (i--) free(s->vc[i]);
      free(s);
      return 0;
    }
    pvoice *v = new (mem) pvoice;
    stmlib::BufferAllocator allocator(v->buffer, kEngineBuffer);
    v->voice.Init(&allocator);
    v->pos = kRender;
    v->note = 60;
    s->vc[i] = v;
  }
  return s;
}

void plaits_destroy(void *h) {
  plaits_t *s = (plaits_t *)h;
  if (!s) return;
  for (int i = 0; i < NV; i++) free(s->vc[i]);
  free(s);
}

void plaits_note_off(void *h, int note);

void plaits_note_on(void *h, int note, int velocity) {
  plaits_t *s = (plaits_t *)h;
  if (!s) return;
  if (velocity <= 0) { plaits_note_off(h, note); return; }
  pvoice *v = 0;
  for (int i = 0; i < NV && !v; i++)            /* same key again: retrigger its voice */
    if (s->vc[i]->active && s->vc[i]->note == note) v = s->vc[i];
  for (int i = 0; i < NV && !v; i++)
    if (!s->vc[i]->active) v = s->vc[i];
  if (!v) {                                     /* steal the oldest */
    v = s->vc[0];
    for (int i = 1; i < NV; i++)
      if (s->vc[i]->age < v->age) v = s->vc[i];
  }
  v->note = note;
  v->vel = (float)velocity * (1.0f / 127.0f);
  v->held = 1;
  v->active = 1;
  v->gate = 1.0f;
  v->trig_pending = 1;
  s->seed = s->seed * 1664525u + 1013904223u;
  v->rnd = (float)(s->seed >> 8) * (2.0f / 16777216.0f) - 1.0f;
  v->age = ++s->clock;
}

void plaits_note_off(void *h, int note) {
  plaits_t *s = (plaits_t *)h;
  if (!s) return;
  for (int i = 0; i < NV; i++)
    if (s->vc[i]->held && s->vc[i]->note == note) s->vc[i]->held = 0;
}

void plaits_all_notes_off(void *h) {
  plaits_t *s = (plaits_t *)h;
  if (!s) return;
  for (int i = 0; i < NV; i++) { s->vc[i]->held = 0; s->vc[i]->active = 0; s->vc[i]->gate = 0.0f; }
}

void plaits_set_param(void *h, int index, float value) {
  plaits_t *s = (plaits_t *)h;
  if (s && index >= 0 && index < PP_NUM) s->p[index] = value;
}

float plaits_get_param(void *h, int index) {
  plaits_t *s = (plaits_t *)h;
  return s && index >= 0 && index < PP_NUM ? s->p[index] : 0.0f;
}

/* Typed text for the Speech model's word-bank zone; count 0 restores the
   factory banks. Shared by every voice. Returns the bank size. */
int plaits_set_speech_frames(const uint8_t *records, int count) {
  const int size = records && count > 0 ? pack_typed_bank(records, count) : 0;
  SetTypedWordBank(size ? g_typed : 0, (size_t)size);
  return size;
}

int plaits_get_num_params(void) { return PP_NUM; }
int plaits_get_num_engines(void) { return 24; }

int plaits_get_active_voices(void *h) {
  plaits_t *s = (plaits_t *)h;
  int n = 0;
  if (!s) return 0;
  for (int i = 0; i < NV; i++) n += s->vc[i]->active;
  return n;
}

/* Active engine of the most recent voice, for the panel LEDs (engine CV is unpatched, so this is the knob). */
int plaits_get_active_engine(void *h) {
  plaits_t *s = (plaits_t *)h;
  if (!s) return 0;
  pvoice *v = s->vc[0];
  for (int i = 1; i < NV; i++) if (s->vc[i]->age > v->age) v = s->vc[i];
  return v->voice.active_engine();
}

void plaits_process(void *h, float *outL, float *outR, int n) {
  plaits_t *s = (plaits_t *)h;
  if (!s) return;
  memset(outL, 0, sizeof(float) * (size_t)n);
  memset(outR, 0, sizeof(float) * (size_t)n);
  const float step = 48000.0f / g_sr;
  const float aux = clamp01(s->p[PP_AUX_MIX]);
  const float g = s->p[PP_VOLUME];
  /* release fade: 5 ms .. ~8 s, exponential to -86 dB */
  const float rel_sec = 0.005f * exp2f(clamp01(s->p[PP_RELEASE]) * 10.6f);
  const float rel = expf(-10.0f / (rel_sec * g_sr));
  const bool level_patched = s->p[PP_LEVEL] >= 0.5f;
  s->lfo_phase += (float)n * 0.05f * exp2f(clamp01(s->p[PP_LFO_RATE]) * 10.0f) / g_sr;
  s->lfo_phase -= floorf(s->lfo_phase);
  for (int i = 0; i < NV; i++) {
    pvoice *v = s->vc[i];
    if (!v->active) continue;
    /* LEVEL patched: the velocity sets the LPG level, so no extra velocity gain */
    const float vg = g * (level_patched ? 1.0f : v->vel);
    for (int k = 0; k < n; k++) {
      v->frac += step;
      while (v->frac >= 1.0f) {
        if (v->pos >= kRender) render_block(s, v);
        v->prev_o = v->cur_o;
        v->prev_a = v->cur_a;
        const float unit = (v->voice.active_engine() == kSpeechModel ? kSpeechGain : 1.0f) / 32768.0f;
        v->cur_o = v->frames[v->pos].out * unit;
        v->cur_a = v->frames[v->pos].aux * unit;
        v->pos++;
        v->frac -= 1.0f;
      }
      float o = v->prev_o + (v->cur_o - v->prev_o) * v->frac;
      float a = v->prev_a + (v->cur_a - v->prev_a) * v->frac;
      if (!v->held) v->gate *= rel;
      float x = (o + (a - o) * aux) * v->gate * vg;
      outL[k] += x;
      outR[k] += x;
    }
    if (!v->held && v->gate < 5e-5f) { v->active = 0; v->gate = 0.0f; }
  }
}

}
