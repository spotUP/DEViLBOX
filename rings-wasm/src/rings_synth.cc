// Rings synth wrapper: one upstream rings::Part (the module's own 1/2/4-voice
// allocation) plus rings::StringSynthPart (the "Disastrous Peace" easter egg),
// played from MIDI notes. Upstream DSP runs unmodified at its own 48 kHz in
// blocks of 24; the wrapper resamples to the host rate.
//
// Each key press is a strum on the module's internal exciter, at the key's pitch,
// exactly as if STRUM and V/OCT were patched with nothing in the audio input.
// Key release does nothing: the resonator rings out by DAMPING, as on the module.

#include <cmath>
#include <cstdint>
#include <cstring>
#include <new>

#include "rings/dsp/part.h"
#include "rings/dsp/string_synth_part.h"

namespace {

const float kRingsRate = rings::kSampleRate;  // 48000
const int kBlock = 24;
const int kNumModels = 7;  // six resonator models + Disastrous Peace

enum Param {
  P_STRUCTURE, P_BRIGHTNESS, P_DAMPING, P_POSITION, P_FREQUENCY,
  P_MODEL, P_POLYPHONY, P_FX, P_VOLUME,
  P_COUNT
};

const float kDefaults[P_COUNT] = {
  0.25f, 0.5f, 0.5f, 0.3f, 0.5f,
  0.0f, 0.0f, 0.0f, 0.8f,
};

struct Synth {
  rings::Part part;
  rings::StringSynthPart string_synth;
  uint16_t reverb_buffer[32768];
  float params[P_COUNT];
  float host_rate;

  int pending_note;
  bool strum_pending;
  int last_note;
  int active;

  float in[kBlock];
  float block_l[kBlock], block_r[kBlock];
  int block_pos;
  float prev_l, prev_r, cur_l, cur_r;
  float phase;
};

float clamp01(float v) { return v < 0.0f ? 0.0f : (v > 1.0f ? 1.0f : v); }

int model_of(const Synth* s) {
  int m = static_cast<int>(s->params[P_MODEL] + 0.5f);
  return m < 0 ? 0 : (m >= kNumModels ? kNumModels - 1 : m);
}

void apply_modes(Synth* s) {
  int poly_index = static_cast<int>(s->params[P_POLYPHONY] + 0.5f);
  int poly = poly_index <= 0 ? 1 : (poly_index == 1 ? 2 : 4);
  int model = model_of(s);
  if (model < kNumModels - 1) {
    s->part.set_model(static_cast<rings::ResonatorModel>(model));
    s->part.set_polyphony(poly);
  } else {
    int fx = static_cast<int>(s->params[P_FX] + 0.5f);
    if (fx < 0) fx = 0;
    if (fx >= rings::FX_LAST) fx = rings::FX_LAST - 1;
    s->string_synth.set_fx(static_cast<rings::FxType>(fx));
    s->string_synth.set_polyphony(poly);
  }
}

void render_block(Synth* s) {
  rings::PerformanceState st;
  st.strum = s->strum_pending;
  st.internal_exciter = true;
  st.internal_strum = false;
  st.internal_note = false;
  if (s->strum_pending) s->last_note = s->pending_note;
  s->strum_pending = false;
  // cv_scaler.cc: tonic = 12 + FREQUENCY pot * 60 semitones; noon = key pitch.
  float transpose = std::floor(s->params[P_FREQUENCY] * 60.0f + 0.5f);
  st.tonic = 12.0f + transpose;
  st.note = static_cast<float>(s->last_note) - 42.0f;
  st.fm = 0.0f;
  // cv_scaler.cc: STRUCTURE also picks the chord (11 chords) for the chord models.
  int chord = static_cast<int>(s->params[P_STRUCTURE] * (rings::kNumChords - 1) + 0.5f);
  st.chord = chord;

  rings::Patch patch;
  patch.structure = s->params[P_STRUCTURE];
  patch.brightness = s->params[P_BRIGHTNESS];
  patch.damping = s->params[P_DAMPING];
  patch.position = s->params[P_POSITION];

  std::memset(s->in, 0, sizeof(s->in));
  if (model_of(s) == kNumModels - 1) {
    s->string_synth.Process(st, patch, s->in, s->block_l, s->block_r, kBlock);
  } else {
    s->part.Process(st, patch, s->in, s->block_l, s->block_r, kBlock);
  }
  s->block_pos = 0;
}

float next_source(Synth* s, float* r) {
  if (s->block_pos >= kBlock) render_block(s);
  *r = s->block_r[s->block_pos];
  return s->block_l[s->block_pos++];
}

}  // namespace

extern "C" {

void* rings_create(float sample_rate) {
  Synth* s = new (std::nothrow) Synth();
  if (!s) return nullptr;
  s->host_rate = sample_rate > 0.0f ? sample_rate : 48000.0f;
  std::memset(s->reverb_buffer, 0, sizeof(s->reverb_buffer));
  s->part.Init(s->reverb_buffer);
  s->string_synth.Init(s->reverb_buffer);
  for (int i = 0; i < P_COUNT; ++i) s->params[i] = kDefaults[i];
  apply_modes(s);
  s->pending_note = 60;
  s->last_note = 60;
  s->strum_pending = false;
  s->active = 0;
  s->block_pos = kBlock;
  s->prev_l = s->prev_r = s->cur_l = s->cur_r = 0.0f;
  s->phase = 1.0f;
  return s;
}

void rings_destroy(void* h) { delete static_cast<Synth*>(h); }

void rings_note_on(void* h, int note, int velocity) {
  Synth* s = static_cast<Synth*>(h);
  if (!s || velocity <= 0) return;
  s->pending_note = note;
  s->strum_pending = true;
  ++s->active;
}

void rings_note_off(void* h, int note) {
  Synth* s = static_cast<Synth*>(h);
  (void)note;
  if (s && s->active > 0) --s->active;
}

void rings_all_notes_off(void* h) {
  Synth* s = static_cast<Synth*>(h);
  if (s) s->active = 0;
}

void rings_set_param(void* h, int index, float value) {
  Synth* s = static_cast<Synth*>(h);
  if (!s || index < 0 || index >= P_COUNT) return;
  bool discrete = index == P_MODEL || index == P_POLYPHONY || index == P_FX;
  s->params[index] = discrete ? value : clamp01(value);
  if (discrete) apply_modes(s);
}

float rings_get_param(void* h, int index) {
  Synth* s = static_cast<Synth*>(h);
  if (!s || index < 0 || index >= P_COUNT) return 0.0f;
  return s->params[index];
}

int rings_get_num_params() { return P_COUNT; }
int rings_get_num_engines() { return kNumModels; }

int rings_get_active_engine(void* h) {
  Synth* s = static_cast<Synth*>(h);
  return s ? model_of(s) : 0;
}

int rings_get_active_voices(void* h) {
  Synth* s = static_cast<Synth*>(h);
  return s ? s->active : 0;
}

void rings_process(void* h, float* out_l, float* out_r, int n) {
  Synth* s = static_cast<Synth*>(h);
  if (!s) return;
  const float step = kRingsRate / s->host_rate;
  const float gain = s->params[P_VOLUME];
  for (int i = 0; i < n; ++i) {
    while (s->phase >= 1.0f) {
      s->phase -= 1.0f;
      s->prev_l = s->cur_l;
      s->prev_r = s->cur_r;
      s->cur_l = next_source(s, &s->cur_r);
    }
    out_l[i] = gain * (s->prev_l + (s->cur_l - s->prev_l) * s->phase);
    out_r[i] = gain * (s->prev_r + (s->cur_r - s->prev_r) * s->phase);
    s->phase += step;
  }
}

}  // extern "C"
