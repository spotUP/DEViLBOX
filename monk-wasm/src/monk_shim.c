/* SPDX-License-Identifier: MIT */
/* DEViLBOX wrapper around MonkSynth (upstream/dsp, JonET/monksynth, MIT). A mono FOF formant vocal synth.
 * The engine runs at any sample rate (grain and table sizes scale with it), so it is created at the context rate:
 * no resampler. Parameters arrive as integers: Unison is the voice count 1..10, every other one is 0..10000 for
 * the upstream 0..1, mapped to engine units as the upstream VST3 processor does (plugins/vst3/source/processor.cpp). One engine per WASM module: each worklet loads its own module. */
#include <stdint.h>
#include <string.h>
#include "synth.h"

enum {
    P_VOWEL, P_HEAD_SIZE, P_GLIDE, P_VIBRATO, P_VIBRATO_RATE, P_BREATH, P_ATTACK, P_DECAY, P_SUSTAIN, P_RELEASE,
    P_UNISON, P_UNISON_DETUNE, P_VOICE_SPREAD, P_DELAY_MIX, P_DELAY_RATE, P_LEVEL, P_PITCH_BEND, P_N
};

static MonkSynthEngine *eng;
static int shadow[P_N];

void monk_set_param(int index, int value)
{
    float v;
    if (!eng || index < 0 || index >= P_N) return;
    if (index == P_UNISON) {
        value = value < 1 ? 1 : value > 10 ? 10 : value;
        shadow[index] = value;
        monk_synth_set_unison(eng, value);
        return;
    }
    value = value < 0 ? 0 : value > 10000 ? 10000 : value;
    shadow[index] = value;
    v = (float)value / 10000.0f;
    switch (index) {
    case P_VOWEL: monk_synth_set_vowel(eng, v); break;
    case P_HEAD_SIZE: monk_synth_set_voice(eng, v); break;
    case P_GLIDE: monk_synth_set_glide(eng, v); break;
    case P_VIBRATO: monk_synth_set_vibrato(eng, v); break;
    case P_VIBRATO_RATE: monk_synth_set_vibrato_rate(eng, v); break;
    case P_BREATH: monk_synth_set_aspiration(eng, v); break;
    case P_ATTACK: monk_synth_set_attack(eng, v * 5.0f); break;
    case P_DECAY: monk_synth_set_decay(eng, v * 5.0f); break;
    case P_SUSTAIN: monk_synth_set_sustain(eng, v); break;
    case P_RELEASE: monk_synth_set_release(eng, v * 5.0f); break;
    case P_UNISON_DETUNE: monk_synth_set_unison_detune(eng, v * 50.0f); break;
    case P_VOICE_SPREAD: monk_synth_set_unison_voice_spread(eng, v * 0.5f); break;
    case P_DELAY_MIX: monk_synth_set_delay_mix(eng, v); break;
    case P_DELAY_RATE: monk_synth_set_delay_rate(eng, v); break;
    case P_LEVEL: monk_synth_set_level(eng, v); break;
    case P_PITCH_BEND: monk_synth_set_pitch_bend(eng, (v - 0.5f) * 24.0f); break;
    }
}

int monk_create(float sample_rate)
{
    if (eng) return -1;
    eng = monk_synth_new(sample_rate > 8000.0f ? sample_rate : 48000.0f);
    if (!eng) return -2;
    /* the engine's own defaults (synth.c monk_synth_new), in table units */
    memset(shadow, 0, sizeof(shadow));
    shadow[P_VOWEL] = shadow[P_HEAD_SIZE] = shadow[P_GLIDE] = 5000;
    shadow[P_VIBRATO_RATE] = shadow[P_BREATH] = shadow[P_DELAY_RATE] = shadow[P_PITCH_BEND] = 5000;
    shadow[P_SUSTAIN] = shadow[P_LEVEL] = 10000;
    shadow[P_DELAY_MIX] = 8000;
    shadow[P_UNISON] = 1;
    return 0;
}

void monk_destroy(void)
{
    if (eng) monk_synth_free(eng);
    eng = 0;
}

void monk_note_on(int note, int velocity)
{
    if (!eng || note < 0 || note > 127) return;
    if (velocity <= 0) monk_synth_note_off(eng, (uint8_t)note);
    else monk_synth_note_on(eng, (uint8_t)note, (float)velocity / 127.0f);
}

void monk_note_off(int note)
{
    if (eng && note >= 0 && note <= 127) monk_synth_note_off(eng, (uint8_t)note);
}

/* the engine has no all-notes-off: release every key, so the release tail still fades */
void monk_all_notes_off(void)
{
    int n;
    if (!eng) return;
    for (n = 0; n < 128; n++) monk_synth_note_off(eng, (uint8_t)n);
}

int monk_get_param(int index) { return index >= 0 && index < P_N ? shadow[index] : 0; }
int monk_get_num_params(void) { return P_N; }

/* live state for the panel: the vowel the engine is singing (0..1), pitch (normalized), output amplitude */
float monk_get_vowel(void) { return eng ? monk_synth_get_vowel(eng) : 0.0f; }
float monk_get_pitch(void) { return eng ? monk_synth_get_pitch_normalized(eng) : 0.0f; }
int monk_is_active(void) { return eng ? monk_synth_is_active(eng) : 0; }

void monk_process(float *outL, float *outR, int n)
{
    if (!eng || n <= 0) {
        if (n > 0) { memset(outL, 0, sizeof(float) * (size_t)n); memset(outR, 0, sizeof(float) * (size_t)n); }
        return;
    }
    monk_synth_process(eng, outL, outR, (uint32_t)n);
}
