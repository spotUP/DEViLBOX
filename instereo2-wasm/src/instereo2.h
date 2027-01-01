// SPDX-License-Identifier: MIT
// Ported from NostalgicPlayer C# implementation by Thomas Neumann (MIT)

#pragma once

#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>


typedef struct Is2Module Is2Module;

Is2Module* is2_create(const uint8_t* data, size_t size, float sample_rate);
void is2_destroy(Is2Module* module);

int is2_subsong_count(const Is2Module* module);
bool is2_select_subsong(Is2Module* module, int subsong);

int is2_channel_count(const Is2Module* module);
void is2_set_channel_mask(Is2Module* module, uint32_t mask);

size_t is2_render(Is2Module* module, float* interleaved_stereo, size_t frames);

// Render with per-channel output. Each ch buffer receives mono float samples.
// ch0..ch3 are float arrays of at least `frames` floats. Any may be NULL to skip.
size_t is2_render_multi(Is2Module* module, float* ch0, float* ch1, float* ch2, float* ch3, size_t frames);

bool is2_has_ended(const Is2Module* module);
int is2_get_play_pattern(const Is2Module* module);
int is2_get_play_row(const Is2Module* module);

// Edit API
int is2_get_instrument_count(const Is2Module* module);
int is2_get_num_track_lines(const Is2Module* module);
int is2_get_num_positions(const Is2Module* module);

void is2_get_cell(const Is2Module* module, int idx,
                   uint8_t* note, uint8_t* instrument, uint8_t* arpeggio,
                   uint8_t* effect, uint8_t* effect_arg);
void is2_set_cell(Is2Module* module, int idx,
                   uint8_t note, uint8_t instrument, uint8_t arpeggio,
                   uint8_t effect, uint8_t effect_arg);

void is2_get_position(const Is2Module* module, int pos, int channel,
                       uint16_t* start_track_row, int8_t* sound_transpose, int8_t* note_transpose);
void is2_set_position(Is2Module* module, int pos, int channel,
                       uint16_t start_track_row, int8_t sound_transpose, int8_t note_transpose);

float is2_get_instrument_param(const Is2Module* module, int inst, const char* param);
void is2_set_instrument_param(Is2Module* module, int inst, const char* param, float value);

size_t is2_export(const Is2Module* module, uint8_t* out, size_t max_size);

// Keyboard preview: one note of one instrument through the replayer's own note-on
bool is2_preview_note(Is2Module* module, int instrument, int note);
void is2_preview_stop(Is2Module* module);
// The note the last key left (0: none), which a portamento glides from: read from a copy that goes, set on the one that follows it
int is2_preview_get_note(const Is2Module* module);
void is2_preview_set_note(Is2Module* module, int note);


#ifdef __cplusplus
}
#endif
