// The C interface every lemus machine is built behind (one wasm module per machine, one machine per module instance).
// lemus itself has no such interface: its machines meet the host as JUCE processors. One worklet
// (public/lemus/Lemus.worklet.js) drives all machines through these calls.
// lemus: AGPL-3.0, https://github.com/lemus-dev/lemus, commit in ../upstream/COMMIT.
#pragma once

#include <cstdint>

#ifdef __EMSCRIPTEN__
#include <emscripten.h>
#define LEMUS_API extern "C" EMSCRIPTEN_KEEPALIVE
#else
#define LEMUS_API extern "C"
#endif

// Makes the machine and prepares it for the rate; seed 0 gives the fixed random streams of the tests. 0 = ready.
LEMUS_API int lemus_create(double sampleRate, uint32_t seed);
LEMUS_API void lemus_destroy();
// 0 = taken, -1 = this machine has no such ROM.
LEMUS_API int lemus_set_rom(int index, const uint8_t *data, int size);

LEMUS_API int lemus_get_num_params();
LEMUS_API const char *lemus_param_name(int index);
LEMUS_API float lemus_param_min(int index);
LEMUS_API float lemus_param_max(int index);
LEMUS_API float lemus_param_default(int index);
LEMUS_API int lemus_param_continuous(int index); // 0 = whole steps
LEMUS_API float lemus_get_param(int index);
LEMUS_API void lemus_set_param(int index, float value);

LEMUS_API void lemus_note_on(int note, int velocity);
LEMUS_API void lemus_note_off(int note);
LEMUS_API void lemus_all_notes_off();
// Only in machines that take the tracker's 303 steps. mode: how the note joins the one before, as td3Step.ts Td3Articulation:
// 0 a new note, 1 slides from it, 2 follows it without a glide. A note that joins takes the place of the one before.
LEMUS_API void lemus_note_step(int note, int velocity, int mode);
// Only in machines that take the tracker's pitch effects: semitones on top of the note.
LEMUS_API void lemus_bend(float semitones);
// Only in machines whose own sequencer runs from an outside clock: the song's tempo, and whether it plays. A start begins on a beat.
LEMUS_API void lemus_transport(float bpm, int playing);

constexpr int kLemusBlock = 128;
// frames <= kLemusBlock. in may be null (nothing plugged in); the right channel starts kLemusBlock samples after the left,
// and a mono input reads the left only. A mono machine writes both outputs.
// A machine with a side chain input reads that behind the input: left at 2 * kLemusBlock, right at 3 * kLemusBlock.
LEMUS_API void lemus_process(const float *in, float *outL, float *outR, int frames);

// Bit per lamp; which bit is which is the machine's own list.
LEMUS_API uint32_t lemus_lamps();
// Only in machines with more lamps than bits: the light of each lamp, 0-1, in the machine's own order. Returns how many there
// are (nothing is written past capacity). A machine without them does not export it.
LEMUS_API int lemus_levels(float *out, int capacity);
// The machine's battery-backed memory. save returns the byte count (nothing is written past capacity); load returns 0 when taken.
LEMUS_API int lemus_save_state(uint8_t *data, int capacity);
LEMUS_API int lemus_load_state(const uint8_t *data, int size);

// Only in drum machines whose voices are rendered ahead of time (hit_player.h). play_hits(1), before the first lemus_process: the
// circuits never run; lemus_process gives silence and moves the sequencer, and what would strike a voice is reported instead.
LEMUS_API void lemus_play_hits(int on);
// The strikes since the last call: velocity << 24 (machines with more than an accent) | sample
// offset in that lemus_process (0-255) << 16 | the voices as bits (the machine's own list).
LEMUS_API int lemus_strikes(uint32_t *out, int capacity);
// A voice's loudness by its LEVEL knob now, 1 at the top, 0 while it has no way to the output. Its hits were rendered at some other
// position, so the ratio carries them until they are rendered again.
LEMUS_API float lemus_hit_gain(int voice);
// What comes after the voices (MASTER VOLUME, POWER), over the summed hits, in place. The hits are rendered at the volume's default.
LEMUS_API void lemus_stage(float *left, float *right, int frames);
