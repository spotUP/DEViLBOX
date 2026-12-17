// Rings synth wrapper: one upstream rings::Part (the module's own 1/2/4-voice
// allocation) plus rings::StringSynthPart (the "Disastrous Peace" easter egg),
// played from MIDI notes. Upstream DSP runs unmodified at its own 48 kHz in
// blocks of 24; the wrapper resamples to the host rate.
//
// Each key press is a strum on the module's internal exciter, at the key's pitch,
// exactly as if STRUM and V/OCT were patched with nothing in the audio input.
// Key release does nothing: the resonator rings out by DAMPING, as on the module.
//
// The panel beyond the five pots follows the module's cv_scaler.cc and rings.cc:
// - five attenuverters (0..1, noon = zero) with the firmware laws (quartic for
//   FREQUENCY, quadratic for the others, both times 3.3);
// - the five CV jacks take an internal source (velocity, a triangle low frequency
//   oscillator, or a random value per note) scaled by one depth; a jack with no
//   source reads zero, so its attenuverter does nothing, as on the module;
// - STRUM unpatched: the Strummer strums on a note change (internal_strum);
// - V/OCT unpatched: the pitch is the FREQUENCY pot alone, unquantized (internal_note);
// - EVEN unpatched: ODD carries the sum of both outputs (the module's output normalling).
// Not modelled: the ADC low pass and the chord and transpose hysteresis (there is no
// converter noise to reject), and the IN jack (a DEViLBOX instrument has no audio input).

#include <cmath>
#include <cstdint>
#include <cstring>
#include <new>

#include "rings/dsp/part.h"
#include "rings/dsp/string_synth_part.h"
#include "rings/dsp/strummer.h"

namespace {

const float kRingsRate = rings::kSampleRate;  // 48000
const int kBlock = 24;
const int kNumModels = 7;  // six resonator models + Disastrous Peace

enum Param {
  P_STRUCTURE, P_BRIGHTNESS, P_DAMPING, P_POSITION, P_FREQUENCY,
  P_MODEL, P_POLYPHONY, P_FX, P_VOLUME,
  // Appended, so saved instruments keep their indices.
  P_FREQUENCY_AMOUNT, P_STRUCTURE_AMOUNT, P_BRIGHTNESS_AMOUNT, P_DAMPING_AMOUNT, P_POSITION_AMOUNT,
  // Jack sources: 0 unpatched, 1 velocity, 2 low frequency oscillator, 3 random per note.
  P_FREQUENCY_SOURCE, P_STRUCTURE_SOURCE, P_BRIGHTNESS_SOURCE, P_DAMPING_SOURCE, P_POSITION_SOURCE,
  P_LFO_RATE,    // 0..1: 0.05 Hz .. 51 Hz
  P_MOD_DEPTH,   // 0..1: level of the internal sources
  P_STRUM_PATCHED, P_NOTE_PATCHED, P_EVEN_PATCHED,
  P_COUNT
};

const float kDefaults[P_COUNT] = {
  0.25f, 0.5f, 0.5f, 0.3f, 0.5f,
  0.0f, 0.0f, 0.0f, 0.8f,
  0.5f, 0.5f, 0.5f, 0.5f, 0.5f,
  0.0f, 0.0f, 0.0f, 0.0f, 0.0f,
  0.4f, 1.0f,
  1.0f, 1.0f, 1.0f,
};

struct Synth {
  rings::Part part;
  rings::StringSynthPart string_synth;
  rings::Strummer strummer;
  float lfo_phase;
  float velocity;
  float random;
  uint32_t rng;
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
  // ui.cc: the button cycles 1, 2, 4; a long press sets the hidden 3 voices (index 3 here).
  int poly = poly_index <= 0 ? 1 : (poly_index == 1 ? 2 : (poly_index == 2 ? 4 : 3));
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

// Jack voltage of an internal source, -1..+1 (the converter's full range).
float source(const Synth* s, int param) {
  const float depth = clamp01(s->params[P_MOD_DEPTH]);
  switch (static_cast<int>(s->params[param] + 0.5f)) {
    case 1: return s->velocity * depth;
    case 2: return (s->lfo_phase < 0.5f ? 4.0f * s->lfo_phase - 1.0f : 3.0f - 4.0f * s->lfo_phase) * depth;
    case 3: return s->random * depth;
    default: return 0.0f;
  }
}

// cv_scaler.cc LAW_QUADRATIC_BIPOLAR / LAW_QUARTIC_BIPOLAR: attenuverter pot 0..1 to a signed gain of up to 3.3.
float attenuverter(float pot, bool quartic) {
  float v = pot - 0.5f;
  float v2 = v * v * 4.0f;
  float gain = quartic ? v2 * v2 * 3.3f : v2 * 3.3f;
  return v < 0.0f ? -gain : gain;
}

// cv_scaler.cc ATTENUVERT: jack * attenuverter + pot, constrained.
float attenuvert(const Synth* s, int pot, int amount, int jack, float max) {
  float v = s->params[pot] + source(s, jack) * attenuverter(s->params[amount], false);
  return v < 0.0f ? 0.0f : (v > max ? max : v);
}

void render_block(Synth* s) {
  s->lfo_phase += kBlock * 0.05f * std::exp2(clamp01(s->params[P_LFO_RATE]) * 10.0f) / kRingsRate;
  s->lfo_phase -= std::floor(s->lfo_phase);

  rings::PerformanceState st;
  const bool strum_patched = s->params[P_STRUM_PATCHED] >= 0.5f;
  const bool note_patched = s->params[P_NOTE_PATCHED] >= 0.5f;
  st.strum = strum_patched && s->strum_pending;
  st.internal_exciter = true;
  st.internal_strum = !strum_patched;
  st.internal_note = !note_patched;
  if (s->strum_pending) s->last_note = s->pending_note;
  s->strum_pending = false;
  if (note_patched) {
    // cv_scaler.cc: tonic = 12 + FREQUENCY pot * 60 semitones, quantized; noon = key pitch.
    st.tonic = 12.0f + std::floor(s->params[P_FREQUENCY] * 60.0f + 0.5f);
    st.note = static_cast<float>(s->last_note) - 42.0f;
  } else {
    // cv_scaler.cc: nothing in V/OCT removes the quantization and the note.
    st.tonic = 12.0f + s->params[P_FREQUENCY] * 60.0f;
    st.note = 0.0f;
  }
  // cv_scaler.cc: the FREQUENCY jack is 48 semitones full range, times its attenuverter.
  float fm = source(s, P_FREQUENCY_SOURCE) * 48.0f * attenuverter(s->params[P_FREQUENCY_AMOUNT], true);
  st.fm = fm < -48.0f ? -48.0f : (fm > 48.0f ? 48.0f : fm);

  rings::Patch patch;
  patch.structure = attenuvert(s, P_STRUCTURE, P_STRUCTURE_AMOUNT, P_STRUCTURE_SOURCE, 0.9995f);
  patch.brightness = attenuvert(s, P_BRIGHTNESS, P_BRIGHTNESS_AMOUNT, P_BRIGHTNESS_SOURCE, 1.0f);
  patch.damping = attenuvert(s, P_DAMPING, P_DAMPING_AMOUNT, P_DAMPING_SOURCE, 1.0f);
  patch.position = attenuvert(s, P_POSITION, P_POSITION_AMOUNT, P_POSITION_SOURCE, 1.0f);
  // cv_scaler.cc: STRUCTURE (pot plus jack) also picks the chord (11 chords) for the chord models.
  st.chord = static_cast<int>(attenuvert(s, P_STRUCTURE, P_STRUCTURE_AMOUNT, P_STRUCTURE_SOURCE, 1.0f)
      * (rings::kNumChords - 1) + 0.5f);

  std::memset(s->in, 0, sizeof(s->in));
  // rings.cc: the Strummer runs before the part (strum on note change when STRUM is unpatched, 10 ms inhibit).
  s->strummer.Process(NULL, kBlock, &st);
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
  s->strummer.Init(0.01f, kRingsRate / kBlock);
  s->lfo_phase = 0.0f;
  s->velocity = 1.0f;
  s->random = 0.0f;
  s->rng = 0x2545F491u;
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
  s->velocity = static_cast<float>(velocity) * (1.0f / 127.0f);
  s->rng = s->rng * 1664525u + 1013904223u;
  s->random = static_cast<float>(s->rng >> 8) * (2.0f / 16777216.0f) - 1.0f;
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
  bool modes = index == P_MODEL || index == P_POLYPHONY || index == P_FX;
  bool stepped = modes || (index >= P_FREQUENCY_SOURCE && index <= P_POSITION_SOURCE);
  s->params[index] = stepped ? value : clamp01(value);
  if (modes) apply_modes(s);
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
    float odd = gain * (s->prev_l + (s->cur_l - s->prev_l) * s->phase);
    float even = gain * (s->prev_r + (s->cur_r - s->prev_r) * s->phase);
    if (s->params[P_EVEN_PATCHED] < 0.5f) odd = even = odd + even;
    out_l[i] = odd;
    out_r[i] = even;
    s->phase += step;
  }
}

}  // extern "C"
