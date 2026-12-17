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
  // The 11 attenuverter pots (0.5 = zero), in panel order.
  P_BOW_TIMBRE_ATT, P_FLOW_ATT, P_BLOW_TIMBRE_ATT, P_MALLET_ATT, P_STRIKE_TIMBRE_ATT,
  P_FM_ATT, P_GEOMETRY_ATT, P_BRIGHTNESS_ATT, P_DAMPING_ATT, P_POSITION_ATT, P_SPACE_ATT,
  // What is patched into each CV jack: 0 unpatched, 1 velocity, 2 low frequency oscillator, 3 random per note.
  P_FM_SRC, P_STRENGTH_SRC, P_BOW_TIMBRE_SRC, P_FLOW_SRC, P_BLOW_TIMBRE_SRC, P_MALLET_SRC,
  P_STRIKE_TIMBRE_SRC, P_GEOMETRY_SRC, P_BRIGHTNESS_SRC, P_DAMPING_SRC, P_POSITION_SRC, P_SPACE_SRC,
  P_LFO_RATE, P_MOD_DEPTH,
  P_EASTER_EGG,  // ui.cc: the hidden Ominous Voice mode
  P_COUNT
};

const float kDefaults[P_COUNT] = {
  0.5f, 0.0f, 0.0f, 0.8f,
  0.5f, 0.5f, 0.5f, 0.5f, 0.5f,
  0.5f, 0.5f, 0.4f, 0.5f, 0.6f, 0.3f, 0.3f,
  0.0f, 0.8f,
  0.5f, 0.5f, 0.5f, 0.5f, 0.5f, 0.5f, 0.5f, 0.5f, 0.5f, 0.5f, 0.5f,
  // Strength defaults to velocity, the way a keyboard is patched into the module.
  0.0f, 1.0f, 0.0f, 0.0f, 0.0f, 0.0f, 0.0f, 0.0f, 0.0f, 0.0f, 0.0f, 0.0f,
  0.5f, 0.5f,
  0.0f,
};

bool is_stepped(int i) { return i == P_MODEL || (i >= P_FM_SRC && i <= P_SPACE_SRC) || i == P_EASTER_EGG; }

struct Synth {
  elements::Part part;
  uint16_t reverb_buffer[32768];
  float params[P_COUNT];
  float host_rate;

  int stack[16];
  int stack_size;
  bool trig_pending;

  float block_l[kBlock], block_r[kBlock];
  int block_pos;
  float prev_l, prev_r, cur_l, cur_r;
  float phase;

  float blow_in[kBlock], strike_in[kBlock];

  float velocity;      // 0..1, last key
  float lfo_phase;     // 0..1
  float random_value;  // -1..+1, new on every key
  uint32_t rng;
  float smooth[P_COUNT];  // low-passed pot + CV sums (cv_scaler.cc Law::lp_coefficient)
};

float clamp01(float v) { return v < 0.0f ? 0.0f : (v > 1.0f ? 1.0f : v); }

// One CV source, -1..+1 (velocity 0..1), scaled by the shared depth.
float source(const Synth* s, int src_index) {
  int src = static_cast<int>(s->params[src_index] + 0.5f);
  float v = 0.0f;
  if (src == 1) v = s->velocity;
  else if (src == 2) v = s->lfo_phase < 0.5f ? 4.0f * s->lfo_phase - 1.0f : 3.0f - 4.0f * s->lfo_phase;
  else if (src == 3) v = s->random_value;
  return v * s->params[P_MOD_DEPTH];
}

// cv_scaler.cc attenuverter law: quadratic, bipolar, zero at noon.
float attenuverter(float pot) {
  float x = pot * 2.0f - 1.0f;
  return x < 0.0f ? -x * x : x * x;
}

// cv_scaler.cc BIND: pot + attenuverter * CV, clamped, low-passed where the module does.
// shortcut: a full-depth source at a full attenuverter sweeps the whole pot range, the hardware
// volt scaling (3.3 * ADC fraction) is not modelled; upgrade if audio-rate CV inputs are added.
float bind(Synth* s, int pot, int att, int src, float max, float coefficient) {
  float v = s->params[pot] + attenuverter(s->params[att]) * source(s, src);
  if (v < 0.0f) v = 0.0f;
  if (v > max) v = max;
  s->smooth[pot] += coefficient * (v - s->smooth[pot]);
  return s->smooth[pot];
}

void apply_patch(Synth* s) {
  elements::Patch* p = s->part.mutable_patch();
  const float* v = s->params;
  p->exciter_envelope_shape = v[P_CONTOUR];
  p->exciter_bow_level = v[P_BOW];
  p->exciter_blow_level = v[P_BLOW];
  p->exciter_strike_level = v[P_STRIKE];
  p->exciter_bow_timbre = bind(s, P_BOW_TIMBRE, P_BOW_TIMBRE_ATT, P_BOW_TIMBRE_SRC, 0.9995f, 1.0f);
  p->exciter_blow_meta = bind(s, P_FLOW, P_FLOW_ATT, P_FLOW_SRC, 0.9995f, 0.05f);
  p->exciter_blow_timbre = bind(s, P_BLOW_TIMBRE, P_BLOW_TIMBRE_ATT, P_BLOW_TIMBRE_SRC, 0.9995f, 1.0f);
  p->exciter_strike_meta = bind(s, P_MALLET, P_MALLET_ATT, P_MALLET_SRC, 0.9995f, 0.05f);
  p->exciter_strike_timbre = bind(s, P_STRIKE_TIMBRE, P_STRIKE_TIMBRE_ATT, P_STRIKE_TIMBRE_SRC, 0.995f, 1.0f);
  p->resonator_geometry = bind(s, P_GEOMETRY, P_GEOMETRY_ATT, P_GEOMETRY_SRC, 0.9995f, 0.05f);
  p->resonator_brightness = bind(s, P_BRIGHTNESS, P_BRIGHTNESS_ATT, P_BRIGHTNESS_SRC, 0.9995f, 1.0f);
  p->resonator_damping = bind(s, P_DAMPING, P_DAMPING_ATT, P_DAMPING_SRC, 0.9995f, 1.0f);
  p->resonator_position = bind(s, P_POSITION, P_POSITION_ATT, P_POSITION_SRC, 0.9995f, 0.01f);
  // cv_scaler.cc: SPACE spans 0..2; past 1.0 the reverb freezes. The pot is 0..1 here, so the sum is halved.
  p->space = 2.0f * bind(s, P_SPACE, P_SPACE_ATT, P_SPACE_SRC, 1.0f, 0.01f);
  int model = static_cast<int>(v[P_MODEL] + 0.5f);
  if (model < 0) model = 0;
  if (model > 2) model = 2;
  s->part.set_resonator_model(static_cast<elements::ResonatorModel>(model));
  s->part.set_easter_egg(v[P_EASTER_EGG] >= 0.5f);
}

void render_block(Synth* s) {
  // Shared low frequency oscillator: 0.05 Hz * 2^(rate * 10), the Plaits bridge law.
  s->lfo_phase += 0.05f * std::pow(2.0f, s->params[P_LFO_RATE] * 10.0f) * kBlock / kElementsRate;
  s->lfo_phase -= std::floor(s->lfo_phase);
  apply_patch(s);

  elements::PerformanceState st;
  bool held = s->stack_size > 0;
  st.gate = held && !s->trig_pending;
  s->trig_pending = false;
  int note = held ? s->stack[s->stack_size - 1] : 60;
  // COARSE spans 60 semitones on the panel (cv_scaler.cc), centred so noon = key pitch.
  float coarse = std::floor(s->params[P_COARSE] * 60.0f + 0.5f) - 30.0f;
  // cv_scaler.cc: FINE is quadratic bipolar, 3.3 * (2 / 3.3) = +/-2 semitones at the ends.
  float fine = attenuverter(s->params[P_FINE]) * 2.0f;
  st.note = static_cast<float>(note) + coarse + fine;
  // cv_scaler.cc: the FM attenuverter is quartic; a full-depth source reaches the +/-60 semitone clamp.
  float fm = s->params[P_FM_ATT] * 2.0f - 1.0f;
  fm = (fm < 0.0f ? -1.0f : 1.0f) * fm * fm * fm * fm;
  st.modulation = 60.0f * fm * source(s, P_FM_SRC);
  // cv_scaler.cc: STRENGTH is full with nothing patched (1 - CV).
  int strength_src = static_cast<int>(s->params[P_STRENGTH_SRC] + 0.5f);
  st.strength = strength_src == 1 ? s->velocity
      : strength_src == 2 ? (s->lfo_phase < 0.5f ? 2.0f * s->lfo_phase : 2.0f - 2.0f * s->lfo_phase)
      : strength_src == 3 ? 0.5f + 0.5f * s->random_value
      : 1.0f;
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
  for (int i = 0; i < P_COUNT; ++i) s->params[i] = s->smooth[i] = kDefaults[i];
  s->velocity = 0.8f;
  s->lfo_phase = 0.0f;
  s->random_value = 0.0f;
  s->rng = 0x454c454du;
  apply_patch(s);
  s->stack_size = 0;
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
  s->velocity = clamp01(velocity / 127.0f);
  s->rng = s->rng * 1664525u + 1013904223u;
  s->random_value = static_cast<float>(s->rng >> 8) / 8388608.0f - 1.0f;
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
  s->params[index] = is_stepped(index) ? value : clamp01(value);
  // A turned pot lands at once; only the CV sum is low-passed.
  s->smooth[index] = s->params[index];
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

// The three panel lights (ui.cc): 0 gate (in the PLAY button), 1 exciter level, 2 resonator level.
float elements_get_led(void* h, int which) {
  Synth* s = static_cast<Synth*>(h);
  if (!s) return 0.0f;
  if (which == 0) return s->part.gate() ? 1.0f : 0.0f;
  return clamp01(which == 1 ? s->part.exciter_level() : s->part.resonator_level());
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
