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
