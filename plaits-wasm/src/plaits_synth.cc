/* SPDX-License-Identifier: MIT */
/* DEViLBOX wrapper around upstream Mutable Instruments Plaits (upstream/, MIT, Emilie Gillet).
 * One plaits::Voice per DEViLBOX voice, each with its own 16 KB engine buffer as on the module (plaits.cc).
 * Plaits renders at its fixed 48 kHz in 12-sample blocks; each voice is linearly resampled to the host rate.
 * The module's TRIG and LEVEL jacks are driven by the note: TRIG patched = each note-on is a trigger (internal
 * decay envelope, low pass gate ping); LEVEL patched = velocity while held, zero after release (gate on the LPG).
 * The wrapper adds velocity, volume and a release fade so unpatched drones stop on note-off. */
#include <new>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <math.h>
#include "plaits/dsp/voice.h"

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
  PP_NUM
};
static const float kDefaults[PP_NUM] = {8, 0.5f, 0.5f, 0.5f, 0.5f, 0.5f, 0.5f, 0.5f, 0.5f, 0.5f, 1, 0, 0, 0.8f, 0.2f};

enum { NV = 4, kEngineBuffer = 16384, kRender = 12 };
static float g_sr = 48000.0f;

struct pvoice {
  Voice voice;
  char buffer[kEngineBuffer];
  Voice::Frame frames[kRender];
  int pos;
  float prev_o, cur_o, prev_a, cur_a, frac;
  int note, held, active, trig_pending;
  float vel, gate;
  unsigned age;
};

struct plaits_t {
  float p[PP_NUM];
  pvoice *vc[NV];
  unsigned clock;
};

static float clamp01(float x) { return x < 0.0f ? 0.0f : x > 1.0f ? 1.0f : x; }

static void render_block(plaits_t *s, pvoice *v) {
  Patch patch;
  Modulations mod;
  memset(&mod, 0, sizeof(mod));
  int engine = (int)(s->p[PP_ENGINE] + 0.5f);
  patch.engine = engine < 0 ? 0 : engine > 23 ? 23 : engine;
  patch.harmonics = clamp01(s->p[PP_HARMONICS]);
  patch.timbre = clamp01(s->p[PP_TIMBRE]);
  patch.morph = clamp01(s->p[PP_MORPH]);
  patch.note = 60.0f + (clamp01(s->p[PP_FREQUENCY]) * 2.0f - 1.0f) * 24.0f;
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
  v->voice.Render(patch, mod, v->frames, kRender);
  v->pos = 0;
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
        v->cur_o = v->frames[v->pos].out * (1.0f / 32768.0f);
        v->cur_a = v->frames[v->pos].aux * (1.0f / 32768.0f);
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
