// Elements synth wrapper: one upstream elements::Part (the module is monophonic),
// played from MIDI notes. Upstream DSP runs unmodified at its own 32 kHz in blocks
// of 16; the wrapper resamples to the host rate.
//
// Gate: held while a key is held. A retrigger (new note while the gate is high)
// sends one low block first so the exciter envelope restarts (Plaits gate lesson).
// Legato: releasing the top key with other keys held glides to the previous key
// without a retrigger, like a CV/gate keyboard.

#include <cmath>
#include <cstdint>
#include <cstring>
#include <new>

#include "elements/dsp/part.h"

namespace {

const float kElementsRate = elements::kSampleRate;  // 32000
const int kBlock = 16;

enum Param {
  P_CONTOUR, P_BOW, P_BLOW, P_STRIKE,
  P_BOW_TIMBRE, P_FLOW, P_BLOW_TIMBRE, P_MALLET, P_STRIKE_TIMBRE,
  P_COARSE, P_FINE, P_GEOMETRY, P_BRIGHTNESS, P_DAMPING, P_POSITION, P_SPACE,
  P_MODEL, P_VOLUME,
  P_COUNT
};

const float kDefaults[P_COUNT] = {
  0.5f, 0.0f, 0.0f, 0.8f,
  0.5f, 0.5f, 0.5f, 0.5f, 0.5f,
  0.5f, 0.5f, 0.4f, 0.5f, 0.6f, 0.3f, 0.3f,
  0.0f, 0.8f,
};

struct Synth {
  elements::Part part;
  uint16_t reverb_buffer[32768];
  float params[P_COUNT];
  float host_rate;

  int stack[16];
  int stack_size;
  float strength;
  bool trig_pending;

  float block_l[kBlock], block_r[kBlock];
  int block_pos;
  float prev_l, prev_r, cur_l, cur_r;
  float phase;

  float blow_in[kBlock], strike_in[kBlock];
};

float clamp01(float v) { return v < 0.0f ? 0.0f : (v > 1.0f ? 1.0f : v); }

void apply_patch(Synth* s) {
  elements::Patch* p = s->part.mutable_patch();
  const float* v = s->params;
  p->exciter_envelope_shape = v[P_CONTOUR];
  p->exciter_bow_level = v[P_BOW];
  p->exciter_blow_level = v[P_BLOW];
  p->exciter_strike_level = v[P_STRIKE];
  p->exciter_bow_timbre = v[P_BOW_TIMBRE];
  p->exciter_blow_meta = v[P_FLOW];
  p->exciter_blow_timbre = v[P_BLOW_TIMBRE];
  p->exciter_strike_meta = v[P_MALLET];
  p->exciter_strike_timbre = v[P_STRIKE_TIMBRE];
  p->resonator_geometry = v[P_GEOMETRY];
  p->resonator_brightness = v[P_BRIGHTNESS];
  p->resonator_damping = v[P_DAMPING];
  p->resonator_position = v[P_POSITION];
  // cv_scaler.cc: the SPACE pot spans 0..2; past 1.0 the reverb freezes.
  p->space = v[P_SPACE] * 2.0f;
  int model = static_cast<int>(v[P_MODEL] + 0.5f);
  if (model < 0) model = 0;
  if (model > 2) model = 2;
  s->part.set_resonator_model(static_cast<elements::ResonatorModel>(model));
}

void render_block(Synth* s) {
  elements::PerformanceState st;
  bool held = s->stack_size > 0;
  st.gate = held && !s->trig_pending;
  s->trig_pending = false;
  int note = held ? s->stack[s->stack_size - 1] : 60;
  // COARSE spans 60 semitones on the panel (cv_scaler.cc), centred so noon = key pitch.
  float coarse = std::floor(s->params[P_COARSE] * 60.0f + 0.5f) - 30.0f;
  float fine = (s->params[P_FINE] - 0.5f) * 2.0f;
  st.note = static_cast<float>(note) + coarse + fine;
  st.modulation = 0.0f;
  st.strength = s->strength;
  s->part.Process(st, s->blow_in, s->strike_in, s->block_l, s->block_r, kBlock);
  s->block_pos = 0;
}

float next_source(Synth* s, float* r) {
  if (s->block_pos >= kBlock) render_block(s);
  *r = s->block_r[s->block_pos];
  return s->block_l[s->block_pos++];
}

}  // namespace

extern "C" {

void* elements_create(float sample_rate) {
  Synth* s = new (std::nothrow) Synth();
  if (!s) return nullptr;
  s->host_rate = sample_rate > 0.0f ? sample_rate : 48000.0f;
  std::memset(s->reverb_buffer, 0, sizeof(s->reverb_buffer));
  s->part.Init(s->reverb_buffer);
  uint32_t seed[3] = { 0x454c454du, 0x4d454e54u, 0x53000000u };
  s->part.Seed(seed, 3);
  for (int i = 0; i < P_COUNT; ++i) s->params[i] = kDefaults[i];
  apply_patch(s);
  s->stack_size = 0;
  s->strength = 0.8f;
  s->trig_pending = false;
  std::memset(s->blow_in, 0, sizeof(s->blow_in));
  std::memset(s->strike_in, 0, sizeof(s->strike_in));
  s->block_pos = kBlock;
  s->prev_l = s->prev_r = s->cur_l = s->cur_r = 0.0f;
  s->phase = 1.0f;
  return s;
}

void elements_destroy(void* h) { delete static_cast<Synth*>(h); }

void elements_note_on(void* h, int note, int velocity) {
  Synth* s = static_cast<Synth*>(h);
  if (!s) return;
  int w = 0;
  for (int i = 0; i < s->stack_size; ++i) if (s->stack[i] != note) s->stack[w++] = s->stack[i];
  s->stack_size = w;
  if (s->stack_size >= 16) {
    std::memmove(s->stack, s->stack + 1, 15 * sizeof(int));
    s->stack_size = 15;
  }
  // A key pressed while the gate is high retriggers: one low block first.
  if (s->stack_size > 0) s->trig_pending = true;
  s->stack[s->stack_size++] = note;
  s->strength = clamp01(velocity / 127.0f);
}

void elements_note_off(void* h, int note) {
  Synth* s = static_cast<Synth*>(h);
  if (!s) return;
  int w = 0;
  for (int i = 0; i < s->stack_size; ++i) if (s->stack[i] != note) s->stack[w++] = s->stack[i];
  s->stack_size = w;
}

void elements_all_notes_off(void* h) {
  Synth* s = static_cast<Synth*>(h);
  if (s) s->stack_size = 0;
}

void elements_set_param(void* h, int index, float value) {
  Synth* s = static_cast<Synth*>(h);
  if (!s || index < 0 || index >= P_COUNT) return;
  s->params[index] = index == P_MODEL ? value : clamp01(value);
  apply_patch(s);
}

float elements_get_param(void* h, int index) {
  Synth* s = static_cast<Synth*>(h);
  if (!s || index < 0 || index >= P_COUNT) return 0.0f;
  return s->params[index];
}

int elements_get_num_params() { return P_COUNT; }
int elements_get_num_engines() { return 3; }

int elements_get_active_engine(void* h) {
  Synth* s = static_cast<Synth*>(h);
  return s ? static_cast<int>(s->part.resonator_model()) : 0;
}

int elements_get_active_voices(void* h) {
  Synth* s = static_cast<Synth*>(h);
  return s && s->stack_size > 0 ? 1 : 0;
}

void elements_process(void* h, float* out_l, float* out_r, int n) {
  Synth* s = static_cast<Synth*>(h);
  if (!s) return;
  const float step = kElementsRate / s->host_rate;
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
