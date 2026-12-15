/* SPDX-License-Identifier: MIT */
/* C bridge from braids_synth.c to upstream Mutable Instruments Braids MacroOscillator (upstream/, MIT, Emilie Gillet).
 * The upstream oscillators are tuned for Braids' 96 kHz rate, so each voice renders at 96 kHz and is
 * resampled to the host rate. */
#include <new>
#include <stdlib.h>
#include <string.h>
#include "braids/macro_oscillator.h"

using namespace braids;

/* DEViLBOX model 10 + i plays kShapes[i]. Append only: saved songs store the model index.
 * Upstream PLUCKED, BOWED, BLOWN, FLUTED, STRUCK_BELL, STRUCK_DRUM, VOSIM, VOWEL are left out:
 * models 0..7 (braids.h) already play those. */
static const MacroOscillatorShape kShapes[] = {
  MACRO_OSC_SHAPE_CSAW, MACRO_OSC_SHAPE_MORPH, MACRO_OSC_SHAPE_SAW_SQUARE, MACRO_OSC_SHAPE_SINE_TRIANGLE,
  MACRO_OSC_SHAPE_BUZZ, MACRO_OSC_SHAPE_SQUARE_SUB, MACRO_OSC_SHAPE_SAW_SUB, MACRO_OSC_SHAPE_SQUARE_SYNC,
  MACRO_OSC_SHAPE_SAW_SYNC, MACRO_OSC_SHAPE_TRIPLE_SAW, MACRO_OSC_SHAPE_TRIPLE_SQUARE,
  MACRO_OSC_SHAPE_TRIPLE_TRIANGLE, MACRO_OSC_SHAPE_TRIPLE_SINE, MACRO_OSC_SHAPE_TRIPLE_RING_MOD,
  MACRO_OSC_SHAPE_SAW_SWARM, MACRO_OSC_SHAPE_SAW_COMB, MACRO_OSC_SHAPE_TOY,
  MACRO_OSC_SHAPE_DIGITAL_FILTER_LP, MACRO_OSC_SHAPE_DIGITAL_FILTER_PK, MACRO_OSC_SHAPE_DIGITAL_FILTER_BP,
  MACRO_OSC_SHAPE_DIGITAL_FILTER_HP, MACRO_OSC_SHAPE_VOWEL_FOF, MACRO_OSC_SHAPE_HARMONICS,
  MACRO_OSC_SHAPE_FM, MACRO_OSC_SHAPE_FEEDBACK_FM, MACRO_OSC_SHAPE_CHAOTIC_FEEDBACK_FM,
  MACRO_OSC_SHAPE_KICK, MACRO_OSC_SHAPE_CYMBAL, MACRO_OSC_SHAPE_SNARE,
  MACRO_OSC_SHAPE_WAVETABLES, MACRO_OSC_SHAPE_WAVE_MAP, MACRO_OSC_SHAPE_WAVE_LINE,
  MACRO_OSC_SHAPE_WAVE_PARAPHONIC, MACRO_OSC_SHAPE_FILTERED_NOISE, MACRO_OSC_SHAPE_TWIN_PEAKS_NOISE,
  MACRO_OSC_SHAPE_CLOCKED_NOISE, MACRO_OSC_SHAPE_GRANULAR_CLOUD, MACRO_OSC_SHAPE_PARTICLE_NOISE,
  MACRO_OSC_SHAPE_DIGITAL_MODULATION, MACRO_OSC_SHAPE_QUESTION_MARK,
};
static const int kNumShapes = (int)(sizeof(kShapes) / sizeof(kShapes[0]));
static const float kInternalRate = 96000.0f;
enum { kBlock = 24 };

struct bm_voice {
  MacroOscillator osc;
  int16_t block[kBlock];
  uint8_t sync[kBlock];
  int pos;            /* next unread sample in block */
  float prev, cur;    /* last two box-filtered 96 kHz samples */
  float raw_prev;
  float frac;         /* read position between prev and cur, in 96 kHz samples */
};

extern "C" {

int bm_num_shapes(void) { return kNumShapes; }

void *bm_create(void) {
  void *mem = calloc(1, sizeof(bm_voice));
  if (!mem) return 0;
  bm_voice *v = new (mem) bm_voice;  /* empty constructors: calloc's zeros stay */
  v->osc.Init();
  v->pos = kBlock;
  return v;
}

void bm_destroy(void *h) { free(h); }

void bm_strike(void *h) { static_cast<bm_voice *>(h)->osc.Strike(); }

/* shape: 0..bm_num_shapes()-1. note: MIDI note (fractional). timbre, color: 0..1 */
void bm_config(void *h, int shape, float note, float timbre, float color) {
  bm_voice *v = static_cast<bm_voice *>(h);
  if (shape < 0) shape = 0;
  if (shape >= kNumShapes) shape = kNumShapes - 1;
  float p = note * 128.0f;
  if (p < 0.0f) p = 0.0f;
  if (p > 32767.0f) p = 32767.0f;
  v->osc.set_shape(kShapes[shape]);
  v->osc.set_pitch((int16_t)(p + 0.5f));
  v->osc.set_parameters((int16_t)(timbre * 32767.0f), (int16_t)(color * 32767.0f));
}

static float next96(bm_voice *v) {
  if (v->pos >= kBlock) {
    v->osc.Render(v->sync, v->block, kBlock);
    v->pos = 0;
  }
  return v->block[v->pos++] * (1.0f / 32768.0f);
}

/* shortcut: 2-tap box filter + linear interpolation for 96 kHz -> host rate; a polyphase FIR if aliasing is audible */
void bm_render(void *h, float *out, int n, float sample_rate) {
  bm_voice *v = static_cast<bm_voice *>(h);
  float step = kInternalRate / sample_rate;
  for (int i = 0; i < n; i++) {
    v->frac += step;
    while (v->frac >= 1.0f) {
      float raw = next96(v);
      v->prev = v->cur;
      v->cur = 0.5f * (raw + v->raw_prev);
      v->raw_prev = raw;
      v->frac -= 1.0f;
    }
    out[i] = v->prev + (v->cur - v->prev) * v->frac;
  }
}

}
