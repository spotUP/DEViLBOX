/* ur_synths.h - the ranges of a synth preset and the sounds a kit starts with. Only ur_kit.c reads it.
 * A preset is the patch of the Hybrid's subtractive voice (amiga-hybrid/core/hy_core.s, offsets ps_ and pb_). The sounds are our own. */
#ifndef UR_SYNTHS_H
#define UR_SYNTHS_H

#include "ur_core.h"

/* The patch bytes that ur_kit.c or the sounds below name; the full list is HYBRID_PARAMS of amigaHybridParams.ts. */
enum {
  S_VOLUME = 0, S_PAN = 1, S_TRANSPOSE = 2, S_FINE = 3, S_ATTACK = 8, S_DECAY, S_SUSTAIN, S_RELEASE,
  S_SWITCHES = 12, /* the sum of 1 second oscillator, 2 filter, 4 drive */
  S_WAVE, S_WIDTH, S_WAVE2, S_PITCH2, S_DETUNE2, S_LEVEL2, S_GLIDE, S_FILTER, S_CUTOFF, S_RESONANCE, S_FILTER_ENVELOPE,
  S_FILTER_ATTACK, S_FILTER_DECAY, S_FILTER_SUSTAIN, S_FILTER_RELEASE, S_KEY_FOLLOW, S_DRIVE, S_LFO_RATE, S_LFO_SHAPE,
  S_LFO_PITCH, S_LFO_CUTOFF, S_LFO_WIDTH, S_PITCH_ENVELOPE, S_PITCH_DECAY, S_UNISON, S_UNISON_DETUNE, S_UNISON_SPREAD, S_PHASE
};
enum { SAW, PULSE, TRIANGLE, SINE, NOISE };        /* S_WAVE, S_WAVE2 */
enum { LFO_SINE, LFO_TRIANGLE, LFO_SAW, LFO_SQUARE };
/* KNOB_X and KNOB_Y name a control by its place in HYBRID_PARAMS; Age comes after the last of them. */
enum { K_TRANSPOSE = 2, K_DECAY = 9, K_PHASE = 22, K_UNISON_DETUNE = 24, K_PITCH_ENVELOPE = 27, K_CUTOFF = 31, K_RESONANCE = 32, K_LFO_RATE = 42, K_LFO_WIDTH = 45, K_AGE = 50 };

/* shortcut: the first oscillator has no wavetables (values from 5 on), the kit gives the core none; when a sound wants one, attach it in ur_init */
#define UR_BYTE {0, 255, 0},
#define UR_SIGNED {-128, 127, 0},
#define UR_PATCH_RANGES \
  {0, 255, 255}, {0, 255, 128}, UR_SIGNED UR_SIGNED \
  {0, 0, 0}, {0, 0, 0}, {0, 0, 0}, {0, 0, 0}, /* the sends: the Effect Send of the group does this */ \
  UR_BYTE UR_BYTE {0, 255, 255}, UR_BYTE {0, 7, 0}, {0, 4, 0}, {0, 255, 128}, \
  {0, 4, 0}, UR_SIGNED UR_SIGNED {0, 255, 255}, UR_BYTE \
  {0, 2, 0}, {0, 255, 255}, UR_BYTE UR_SIGNED UR_BYTE UR_BYTE {0, 255, 255}, UR_BYTE UR_BYTE UR_BYTE \
  UR_BYTE {0, 3, 0}, UR_BYTE UR_BYTE UR_BYTE UR_SIGNED UR_BYTE \
  {1, 7, 1}, {0, 100, 0}, UR_BYTE UR_BYTE UR_BYTE UR_SIGNED UR_BYTE UR_BYTE UR_BYTE UR_SIGNED UR_BYTE

typedef struct { unsigned char preset, id; short value; } ur_synth_start;
#define X_IS UR_PATCH + UR_SYNTH_KNOB_X
#define Y_IS UR_PATCH + UR_SYNTH_KNOB_Y
#define AGE_IS UR_PATCH + UR_SYNTH_AGE
#define TO_PITCH UR_PATCH + UR_SYNTH_PRESSURE_TO_PITCH
#define TO_RATE UR_PATCH + UR_SYNTH_PRESSURE_TO_RATE
/* What differs from the plain voice. Presets 11 and 12 are that plain voice, for sounds of your own. */
static const ur_synth_start ur_synth_starts[] = {
  /* 1 Rust Bass: two saws an octave apart, dull and a little out of tune */
  {0, S_VOLUME, 230}, {0, S_TRANSPOSE, -24}, {0, S_SWITCHES, 3}, {0, S_WAVE, SAW}, {0, S_WAVE2, SAW}, {0, S_PITCH2, 12}, {0, S_DETUNE2, 6}, {0, S_LEVEL2, 120},
  {0, S_CUTOFF, 105}, {0, S_RESONANCE, 50}, {0, S_FILTER_ENVELOPE, 40}, {0, S_FILTER_DECAY, 60}, {0, S_FILTER_SUSTAIN, 60}, {0, S_RELEASE, 20},
  {0, X_IS, K_CUTOFF}, {0, Y_IS, K_AGE}, {0, AGE_IS, 60},
  /* 2 Rubber Bass: a pulse with a round snap */
  {1, S_VOLUME, 180}, {1, S_TRANSPOSE, -24}, {1, S_SWITCHES, 2}, {1, S_WAVE, PULSE}, {1, S_WIDTH, 100},
  {1, S_CUTOFF, 80}, {1, S_RESONANCE, 130}, {1, S_FILTER_ENVELOPE, 75}, {1, S_FILTER_DECAY, 45}, {1, S_FILTER_SUSTAIN, 20}, {1, S_DECAY, 110}, {1, S_SUSTAIN, 150}, {1, S_RELEASE, 18},
  {1, X_IS, K_CUTOFF}, {1, Y_IS, K_RESONANCE},
  /* 3 Wide Lead: five saws across the stage */
  {2, S_VOLUME, 255}, {2, S_SWITCHES, 2}, {2, S_WAVE, SAW}, {2, S_UNISON, 5}, {2, S_UNISON_DETUNE, 28}, {2, S_UNISON_SPREAD, 170},
  {2, S_CUTOFF, 175}, {2, S_RESONANCE, 20}, {2, S_KEY_FOLLOW, 90}, {2, S_ATTACK, 8}, {2, S_RELEASE, 55},
  {2, X_IS, K_CUTOFF}, {2, Y_IS, K_UNISON_DETUNE},
  /* 4 Wire Acid: a driven saw that slides and squeals */
  {3, S_VOLUME, 120}, {3, S_TRANSPOSE, -12}, {3, S_SWITCHES, 6}, {3, S_WAVE, SAW}, {3, S_GLIDE, 25}, {3, S_DRIVE, 90},
  {3, S_CUTOFF, 95}, {3, S_RESONANCE, 170}, {3, S_FILTER_ENVELOPE, 80}, {3, S_FILTER_DECAY, 62}, {3, S_FILTER_SUSTAIN, 0}, {3, S_RELEASE, 15},
  {3, X_IS, K_CUTOFF}, {3, Y_IS, K_RESONANCE},
  /* 5 Hollow Lead: a pulse whose width breathes */
  {4, S_VOLUME, 200}, {4, S_SWITCHES, 2}, {4, S_WAVE, PULSE}, {4, S_LFO_SHAPE, LFO_TRIANGLE}, {4, S_LFO_RATE, 90}, {4, S_LFO_WIDTH, 110},
  {4, S_CUTOFF, 170}, {4, S_RESONANCE, 40}, {4, S_KEY_FOLLOW, 80}, {4, S_ATTACK, 6}, {4, S_RELEASE, 40},
  {4, X_IS, K_CUTOFF}, {4, Y_IS, K_LFO_WIDTH},
  /* 6 Tin Pluck: a sine bent by a second one, short and metallic */
  {5, S_VOLUME, 210}, {5, S_SWITCHES, 1}, {5, S_WAVE, SINE}, {5, S_WAVE2, SINE}, {5, S_PITCH2, 19}, {5, S_LEVEL2, 40}, {5, S_PHASE, 90},
  {5, S_DECAY, 80}, {5, S_SUSTAIN, 0}, {5, S_RELEASE, 60},
  {5, X_IS, K_PHASE}, {5, Y_IS, K_DECAY},
  /* 7 Floor Drop: a sine that falls from high up, a drum or a boom */
  {6, S_VOLUME, 200}, {6, S_TRANSPOSE, -24}, {6, S_SWITCHES, 4}, {6, S_WAVE, SINE}, {6, S_DRIVE, 50}, {6, S_PITCH_ENVELOPE, 40}, {6, S_PITCH_DECAY, 35},
  {6, S_DECAY, 100}, {6, S_SUSTAIN, 0}, {6, S_RELEASE, 70},
  {6, X_IS, K_DECAY}, {6, Y_IS, K_PITCH_ENVELOPE},
  /* 8 Slow Siren: up and down like a hand-cranked one */
  {7, S_VOLUME, 230}, {7, S_WAVE, TRIANGLE}, {7, S_LFO_SHAPE, LFO_SINE}, {7, S_LFO_RATE, 80}, {7, S_LFO_PITCH, 255}, {7, S_ATTACK, 20}, {7, S_RELEASE, 70},
  {7, TO_PITCH, 700}, {7, TO_RATE, 50}, /* pressure winds a siren up; how far is our choice */
  {7, X_IS, K_TRANSPOSE}, {7, Y_IS, K_LFO_RATE},
  /* 9 Two Tone Siren: two notes in turn */
  {8, S_VOLUME, 220}, {8, S_SWITCHES, 2}, {8, S_WAVE, PULSE}, {8, S_CUTOFF, 190}, {8, S_LFO_SHAPE, LFO_SQUARE}, {8, S_LFO_RATE, 122}, {8, S_LFO_PITCH, 144}, {8, S_RELEASE, 40},
  {8, TO_PITCH, 500}, {8, TO_RATE, 40},
  {8, X_IS, K_TRANSPOSE}, {8, Y_IS, K_LFO_RATE},
  /* 10 Dub Siren: a saw that shoots up, again and again */
  {9, S_VOLUME, 255}, {9, S_TRANSPOSE, 5}, {9, S_SWITCHES, 2}, {9, S_WAVE, SAW}, {9, S_CUTOFF, 180}, {9, S_RESONANCE, 90}, {9, S_LFO_SHAPE, LFO_SAW}, {9, S_LFO_RATE, 165}, {9, S_LFO_PITCH, 255}, {9, S_RELEASE, 60},
  {9, TO_PITCH, 1200}, {9, TO_RATE, 40},
  {9, X_IS, K_TRANSPOSE}, {9, Y_IS, K_LFO_RATE},
};

#endif
