// SPDX-License-Identifier: MIT
// Ported from NostalgicPlayer C# implementation by Thomas Neumann (MIT)
#include "deltamusic2.h"

#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#ifndef __cplusplus
#ifndef nullptr
#define nullptr ((void*)0)
#endif
#endif

#define SAMPLE_FRAC_BITS 16
#define AMIGA_CLOCK 3546895.0

///////////////////////////////////////////////////////////////////////////////////////////////////////////////////////
// Tables
///////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

static const uint16_t dm2_periods[] = {
    0,
    6848, 6464, 6096, 5760, 5424, 5120, 4832, 4560, 4304, 4064, 3840, 3616,
    3424, 3232, 3048, 2880, 2712, 2560, 2416, 2280, 2152, 2032, 1920, 1808,
    1712, 1616, 1524, 1440, 1356, 1280, 1208, 1140, 1076, 1016,  960,  904,
     856,  808,  762,  720,  678,  640,  604,  570,  538,  508,  480,  452,
     428,  404,  381,  360,  339,  320,  302,  285,  269,  254,  240,  226,
     214,  202,  190,  180,  170,  160,  151,  143,  135,  127,  120,  113,
     113,  113,  113,  113,  113,  113,  113,  113,  113,  113,  113,  113

};

#define DM2_PERIODS_COUNT (sizeof(dm2_periods) / sizeof(dm2_periods[0]))

///////////////////////////////////////////////////////////////////////////////////////////////////////////////////////
// Enums
///////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

typedef enum Dm2Effect {
    DM2_EFFECT_NONE            = 0x00,
    DM2_EFFECT_SET_SPEED       = 0x01,
    DM2_EFFECT_SET_FILTER      = 0x02,
    DM2_EFFECT_SET_BEND_UP     = 0x03,
    DM2_EFFECT_SET_BEND_DOWN   = 0x04,
    DM2_EFFECT_SET_PORTAMENTO  = 0x05,
    DM2_EFFECT_SET_VOLUME      = 0x06,
    DM2_EFFECT_SET_GLOBAL_VOL  = 0x07,
    DM2_EFFECT_SET_ARP         = 0x08
} Dm2Effect;

///////////////////////////////////////////////////////////////////////////////////////////////////////////////////////
// Structs
///////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

typedef struct Dm2VolumeInfo {
    uint8_t speed;
    uint8_t level;
    uint8_t sustain;
} Dm2VolumeInfo;

typedef struct Dm2VibratoInfo {
    uint8_t speed;
    uint8_t delay;
    uint8_t sustain;
} Dm2VibratoInfo;

typedef struct Dm2Track {
    uint8_t block_number;
    int8_t transpose;
} Dm2Track;

typedef struct Dm2TrackInfo {
    uint16_t loop_position;
    Dm2Track* track;
    uint16_t track_length;
} Dm2TrackInfo;

typedef struct Dm2BlockLine {
    uint8_t note;
    uint8_t instrument;
    Dm2Effect effect;
    uint8_t effect_arg;
} Dm2BlockLine;

typedef struct Dm2Instrument {
    short number;

    uint16_t sample_length;
    uint16_t repeat_start;
    uint32_t repeat_length;
    Dm2VolumeInfo volume_table[5];
    Dm2VibratoInfo vibrato_table[5];
    uint16_t pitch_bend;
    bool is_sample;
    uint8_t sample_number;
    uint8_t table[64]; // the player wraps at 64 (0x66a): 48 bytes of its own, then the 16 that follow in the file

    int8_t* sample_data; // points into Dm2Module.samples
} Dm2Instrument;

typedef struct Dm2ChannelInfo {
    Dm2Instrument* instrument;
    Dm2Track* track;
    uint16_t track_loop_position;
    uint16_t track_length;
    Dm2BlockLine* block;
    uint16_t block_position;
    short current_track_position;
    uint16_t next_track_position;
    bool sample_started;
    uint8_t sound_table_delay;
    uint8_t sound_table_position;
    uint16_t final_period;
    uint16_t period;
    uint8_t note;
    uint8_t max_volume;
    short pitch_bend;
    short actual_volume;
    uint16_t volume_position;
    uint8_t volume_sustain;
    uint16_t volume_stage;     // keyboard preview: the volume table entry whose level sounds during the sustain
    uint8_t portamento;
    bool vibrato_direction;
    uint16_t vibrato_period;
    uint8_t vibrato_delay;
    int8_t transpose;
    int8_t* arpeggio;
    uint16_t arpeggio_position;
    uint8_t vibrato_position;
    uint8_t vibrato_sustain;
    bool retrigger_sound;
    bool hold;                 // keyboard preview: a volume sustain waits while the key is down

    // Mixer state
    int8_t* ch_sample_data;
    int8_t* ch_next_data;        // AUDxLC as last written: the pass after the current one
    uint32_t ch_sample_length;
    uint32_t ch_loop_start;
    uint32_t ch_loop_length;
    uint16_t ch_volume;
    uint16_t ch_period;
    uint64_t position_fp;
    bool active;
    bool muted;
} Dm2ChannelInfo;

typedef struct Dm2GlobalPlayingInfo {
    uint32_t last_noise_value;
    uint8_t global_volume;
    int8_t play_speed;
    int8_t tick;
} Dm2GlobalPlayingInfo;

///////////////////////////////////////////////////////////////////////////////////////////////////////////////////////
// Reader
///////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

typedef struct Dm2Reader {
    const uint8_t* data;
    size_t size;
    size_t pos;
} Dm2Reader;

static void reader_init(Dm2Reader* r, const uint8_t* data, size_t size) {
    r->data = data;
    r->size = size;
    r->pos = 0;
}

static bool reader_eof(const Dm2Reader* r) {
    return r->pos > r->size;
}

static uint8_t reader_read_uint8(Dm2Reader* r) {
    if (r->pos >= r->size) { r->pos = r->size + 1; return 0; }
    return r->data[r->pos++];
}

static int8_t reader_read_int8(Dm2Reader* r) {
    return (int8_t)reader_read_uint8(r);
}

static uint16_t reader_read_b_uint16(Dm2Reader* r) {
    uint8_t hi = reader_read_uint8(r);
    uint8_t lo = reader_read_uint8(r);
    return (uint16_t)((hi << 8) | lo);
}

static uint32_t reader_read_b_uint32(Dm2Reader* r) {
    uint16_t hi = reader_read_b_uint16(r);
    uint16_t lo = reader_read_b_uint16(r);
    return ((uint32_t)hi << 16) | lo;
}

static void reader_seek(Dm2Reader* r, size_t pos) {
    r->pos = pos;
}

static void reader_skip(Dm2Reader* r, size_t bytes) {
    r->pos += bytes;
}

static size_t reader_read(Dm2Reader* r, void* dst, size_t count) {
    size_t avail = 0;
    if (r->pos < r->size)
        avail = r->size - r->pos;
    if (count > avail) count = avail;
    if (count > 0) {
        memcpy(dst, r->data + r->pos, count);
        r->pos += count;
    }
    if (avail == 0 && count == 0)
        r->pos = r->size + 1;
    return count;
}

static void reader_read_signed(Dm2Reader* r, int8_t* dst, size_t count) {
    for (size_t i = 0; i < count; i++)
        dst[i] = reader_read_int8(r);
}

///////////////////////////////////////////////////////////////////////////////////////////////////////////////////////
// Module struct
///////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

struct Dm2Module {
    float sample_rate;

    // Original file data for export
    uint8_t* original_data;
    size_t original_size;
    int8_t** arpeggios;       // 64 arrays of 16 sbytes
    Dm2Instrument** instruments;  // 128 instruments (some may be NULL)
    int num_instruments;

    Dm2TrackInfo track_infos[4];
    Dm2BlockLine** blocks;
    uint32_t num_blocks;

    int8_t** waveforms;       // N times 256 sbytes, pointers into memory
    uint32_t num_waveforms;

    int8_t start_speed;
    uint32_t noise_seed;

    Dm2GlobalPlayingInfo playing_info;
    Dm2ChannelInfo channels[4];

    bool has_ended;
    bool end_reached[4];

    // Mixer state
    float tick_accumulator;
    float ticks_per_frame;

    int8_t* memory;  // the file from the first wave on, then silence
    int8_t* samples; // the sample block in it

    // Keyboard preview: the module cut down to one note on voice 0 (dm2_preview_note)
    bool preview;
    bool preview_done;
    uint32_t preview_block;      // first of the two appended blocks: [+0] the note line, [+1] empty
    Dm2Track preview_tracks[2][64];  // [0] voice 0's track (the note block, then empty blocks), [1] the other voices' (empty blocks)
};

///////////////////////////////////////////////////////////////////////////////////////////////////////////////////////
// IChannel emulation helpers
///////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

static void ch_play_sample(Dm2ChannelInfo* ch, short sample_number, int8_t* sample_data, uint32_t start_offset, uint32_t length) {
    ch->ch_sample_data = sample_data;
    ch->ch_next_data = sample_data;
    ch->ch_sample_length = length;
    ch->ch_loop_start = 0;
    ch->ch_loop_length = 0;
    ch->position_fp = (uint64_t)start_offset << SAMPLE_FRAC_BITS;
    ch->active = true;
    (void)sample_number;
}

// AUDxLC/AUDxLEN written without DMACON (player 0x65e, 0x662): the current pass plays to its end first.
static void ch_set_next_pass(Dm2ChannelInfo* ch, int8_t* sample_data, uint32_t length) {
    ch->ch_next_data = sample_data;
    ch->ch_loop_start = 0;
    ch->ch_loop_length = length;
}

static void ch_set_loop(Dm2ChannelInfo* ch, uint32_t start_offset, uint32_t length) {
    ch->ch_loop_start = start_offset;
    ch->ch_loop_length = length;
    ch->ch_sample_length = start_offset + length;
}

// Paula takes the registers for the next pass where the current pass ends; the position keeps its fraction there.
static void ch_advance(Dm2ChannelInfo* ch, double step) {
    ch->position_fp += (uint64_t)(step * (double)(1 << SAMPLE_FRAC_BITS));
    uint64_t end = (uint64_t)ch->ch_sample_length << SAMPLE_FRAC_BITS;
    if (ch->position_fp < end)
        return;
    if (ch->ch_loop_length == 0) {
        ch->active = false;
        return;
    }
    ch->ch_sample_data = ch->ch_next_data;
    ch->ch_sample_length = ch->ch_loop_start + ch->ch_loop_length;
    ch->position_fp = ((uint64_t)ch->ch_loop_start << SAMPLE_FRAC_BITS)
        + (ch->position_fp - end) % ((uint64_t)ch->ch_loop_length << SAMPLE_FRAC_BITS);
}

static void ch_set_amiga_volume(Dm2ChannelInfo* ch, uint16_t vol) {
    if (vol > 64) vol = 64;
    ch->ch_volume = vol;
}

static void ch_set_amiga_period(Dm2ChannelInfo* ch, uint16_t period) {
    ch->ch_period = period;
}

static void ch_mute(Dm2ChannelInfo* ch) {
    ch->active = false;
}

///////////////////////////////////////////////////////////////////////////////////////////////////////////////////////
// Noise generator — matches C# BitOperations.RotateLeft
///////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

static uint32_t rotate_left_32(uint32_t value, int offset) {
    return (value << offset) | (value >> (32 - offset));
}

static void generate_noise_waveform(Dm2Module* m) {
    uint32_t noise_value = m->playing_info.last_noise_value;
    int8_t* waveform = m->memory; // wave 0

    for (int i = 0; i < 16; i++) {
        noise_value = rotate_left_32(noise_value, 7);
        noise_value += 0x6eca756d;
        noise_value ^= 0x9e59a92b;
        for (int j = 0; j < 4; j++) // high byte first, a 68000 longword (0x3e0)
            *waveform++ = (int8_t)(noise_value >> (24 - 8 * j));
    }

    m->playing_info.last_noise_value = noise_value;
}

///////////////////////////////////////////////////////////////////////////////////////////////////////////////////////
// Playback methods
///////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

static void dm2_change_speed(Dm2Module* m, int8_t new_speed) {
    if (new_speed != m->playing_info.play_speed) {
        m->playing_info.play_speed = new_speed;
    }
}

static void dm2_parse_effect(Dm2Module* m, Dm2ChannelInfo* channel, Dm2Effect effect, uint8_t effect_arg) {
    switch (effect) {
        case DM2_EFFECT_SET_SPEED:
            dm2_change_speed(m, (int8_t)(effect_arg & 0x0f));
            break;

        case DM2_EFFECT_SET_FILTER:
            // AmigaFilter = effectArg != 0; (no-op in WASM)
            break;

        case DM2_EFFECT_SET_BEND_UP:
            channel->pitch_bend = (short)-(effect_arg & 0x00ff);
            break;

        case DM2_EFFECT_SET_BEND_DOWN:
            channel->pitch_bend = (short)(effect_arg & 0x00ff);
            break;

        case DM2_EFFECT_SET_PORTAMENTO:
            channel->portamento = effect_arg;
            break;

        case DM2_EFFECT_SET_VOLUME:
            channel->max_volume = (uint8_t)(effect_arg & 0x3f);
            break;

        case DM2_EFFECT_SET_GLOBAL_VOL:
            m->playing_info.global_volume = (uint8_t)(effect_arg & 0x3f);
            break;

        case DM2_EFFECT_SET_ARP:
            channel->arpeggio = m->arpeggios[effect_arg & 0x3f];
            break;

        default:
            break;
    }
}

static void dm2_sound_table_handler(Dm2Module* m, int channel_number, Dm2ChannelInfo* channel, Dm2Instrument* inst) {
    (void)channel_number;
    if (!inst->is_sample) {
        if (channel->sound_table_delay != 0)
            channel->sound_table_delay--;
        else {
            channel->sound_table_delay = inst->sample_number;

            uint8_t data = inst->table[channel->sound_table_position];
            if (data == 0xff) {
                // An edited table can end on 0xff or jump past its 64 bytes.
                uint8_t target = channel->sound_table_position < 63 ? inst->table[channel->sound_table_position + 1] : 0;
                if (target >= 64)
                    target = 0;

                data = inst->table[target];
                if (data == 0xff)
                    return; // a jump to a jump: the position stays (0x650)
                channel->sound_table_position = target;
            }
            if (data >= m->num_waveforms)
                return;

            // Written as it is (0x662), and Paula takes length 0 as 65536 words: the wave and what follows it in the file.
            const uint32_t length = inst->sample_length != 0 ? inst->sample_length : 2 * 65536;
            if (channel->retrigger_sound) {
                ch_play_sample(channel, inst->number, m->waveforms[data], 0, length);
                ch_set_loop(channel, 0, length);
                channel->retrigger_sound = false;
            } else {
                ch_set_next_pass(channel, m->waveforms[data], length);
            }

            channel->sound_table_position = (channel->sound_table_position + 1) & 0x3f;
        }
    }
}

static void dm2_vibrato_handler(Dm2ChannelInfo* channel, Dm2Instrument* inst) {
    Dm2VibratoInfo* info = &inst->vibrato_table[channel->vibrato_position];

    if (channel->vibrato_direction)
        channel->vibrato_period -= info->speed;
    else
        channel->vibrato_period += info->speed;

    channel->vibrato_delay--;
    if (channel->vibrato_delay == 0) {
        channel->vibrato_delay = info->delay;
        channel->vibrato_direction = !channel->vibrato_direction;
    }

    if (channel->vibrato_sustain != 0)
        channel->vibrato_sustain--;
    else {
        channel->vibrato_position++;
        if (channel->vibrato_position == 5)
            channel->vibrato_position = 4;

        channel->vibrato_sustain = inst->vibrato_table[channel->vibrato_position].sustain;
    }
}

// Byte i of the volume table. A fall that ends on the last entry steps past it (0x6fa has no wrap, only a rise wraps
// at 0x718), so the record is read on: vibrato table, pitch bend, sample flag and number, sound table.
static uint8_t dm2_volume_byte(const Dm2Instrument* inst, uint32_t i) {
    if (i < 15) return ((const uint8_t*)inst->volume_table)[i];
    if (i < 30) return ((const uint8_t*)inst->vibrato_table)[i - 15];
    if (i < 32) return (uint8_t)(i == 30 ? inst->pitch_bend >> 8 : inst->pitch_bend);
    if (i == 32) return inst->is_sample ? 0xff : 0;
    if (i == 33) return inst->sample_number;
    return i < 34 + sizeof(inst->table) ? inst->table[i - 34] : 0; // shortcut: 0 past the bytes kept, keep more when a song gets there
}

static void dm2_volume_handler(Dm2ChannelInfo* channel, Dm2Instrument* inst) {
    if (channel->volume_sustain != 0) {
        if (!channel->hold)
            channel->volume_sustain--;
    }
    else {
        const uint32_t at = channel->volume_position * 3u;
        const Dm2VolumeInfo entry = { dm2_volume_byte(inst, at), dm2_volume_byte(inst, at + 1), dm2_volume_byte(inst, at + 2) };
        const Dm2VolumeInfo* info = &entry;
        channel->volume_stage = channel->volume_position;

        if (channel->actual_volume > info->level) {
            channel->actual_volume -= info->speed;

            if (channel->actual_volume <= info->level) { // 0x6f0 cmp.w, bmi: reaching the level ends the fall
                channel->actual_volume = info->level;
                channel->volume_position++;
                channel->volume_sustain = info->sustain;
            }
        } else {
            channel->actual_volume += info->speed;

            if (channel->actual_volume > info->level) {
                channel->actual_volume = info->level;

                channel->volume_position++;
                if (channel->volume_position == 5)
                    channel->volume_position = 4;

                channel->volume_sustain = info->sustain;
            }
        }
    }
}

static void dm2_portamento_handler(Dm2ChannelInfo* channel) {
    if (channel->portamento != 0) {
        if (channel->final_period >= channel->period) {
            channel->final_period -= channel->portamento;

            if (channel->final_period < channel->period)
                channel->final_period = channel->period;
        } else {
            channel->final_period += channel->portamento;

            if (channel->final_period > channel->period)
                channel->final_period = channel->period;
        }
    }
}

static void dm2_arpeggio_handler(Dm2ChannelInfo* channel) {
    int8_t arp = channel->arpeggio[channel->arpeggio_position];

    if ((channel->arpeggio_position != 0) && (arp == -128)) {
        channel->arpeggio_position = 0;
        arp = channel->arpeggio[0];
    }

    channel->arpeggio_position++;
    channel->arpeggio_position &= 0x0f;

    if (channel->portamento == 0) {
        uint8_t index = (uint8_t)(arp + channel->note + channel->transpose);
        if (index >= DM2_PERIODS_COUNT)
            index = (uint8_t)(DM2_PERIODS_COUNT - 1);

        channel->final_period = dm2_periods[index];
    }
}

static void dm2_process_channel(Dm2Module* m, int channel_number, Dm2ChannelInfo* channel) {
    if (channel->track_length == 0) {
        m->end_reached[channel_number] = true;
        return;
    }

    Dm2Instrument* inst = channel->instrument;

    // The tick after a sample note: its first word is cleared and AUDxLC/AUDxLEN get the repeat, so the whole
    // sample plays once first (0x4a6-0x4e4).
    if (channel->sample_started) {
        channel->sample_started = false;
        if (inst->sample_data != nullptr && inst->sample_length >= 2)
            inst->sample_data[0] = inst->sample_data[1] = 0;
        // The repeat is not limited to the sample (0x4d0-0x4e4), and Paula takes length 0 as 65536 words.
        ch_set_next_pass(channel, inst->sample_data + inst->repeat_start, inst->repeat_length != 0 ? inst->repeat_length : 2 * 65536);
    }

    if (m->playing_info.tick == 0) {
        if (channel->block_position == 0) {
            if (m->preview && channel->current_track_position == (short)channel->track_length - 1) {
                // the one-note song ends with its block: it does not restart the note
                m->preview_done = true;
                for (int i = 0; i < 4; i++) m->channels[i].active = false;
                return;
            }
            Dm2Track* track = &channel->track[channel->next_track_position];
            channel->transpose = track->transpose;
            channel->block = m->blocks[track->block_number];

            if ((short)channel->next_track_position <= channel->current_track_position)
                m->end_reached[channel_number] = true;

            channel->current_track_position = (short)channel->next_track_position;

            channel->next_track_position++;
            if (channel->next_track_position >= channel->track_length)
                channel->next_track_position = channel->track_loop_position >= channel->track_length ? 0 : channel->track_loop_position;
        }

        Dm2BlockLine* block = &channel->block[channel->block_position];

        if (block->note != 0) {
            channel->note = block->note;
            channel->period = dm2_periods[channel->note + channel->transpose];

            inst = channel->instrument = m->instruments[block->instrument];
            channel->sample_started = inst != nullptr && inst->is_sample;
            if (inst != nullptr) {
                if (inst->is_sample) {
                    ch_play_sample(channel, inst->number, inst->sample_data, 0, inst->sample_length);
                    ch_set_loop(channel, 0, inst->sample_length);
                } else {
                    channel->retrigger_sound = true;
                }

                channel->sound_table_delay = 0;
                channel->sound_table_position = 0;
                channel->actual_volume = 0;
                channel->volume_sustain = 0;
                channel->volume_position = 0;
                channel->arpeggio_position = 0;
                channel->vibrato_direction = false;
                channel->vibrato_period = 0;
                channel->vibrato_delay = inst->vibrato_table[0].delay;
                channel->vibrato_position = 0;
                channel->vibrato_sustain = inst->vibrato_table[0].sustain;
            } else {
                ch_mute(channel);
            }
        }

        dm2_parse_effect(m, channel, block->effect, block->effect_arg);

        channel->block_position++;
        channel->block_position &= 0x0f;
    }

    if (inst != nullptr) {
        dm2_sound_table_handler(m, channel_number, channel, inst);
        dm2_vibrato_handler(channel, inst);
        dm2_volume_handler(channel, inst);
        dm2_portamento_handler(channel);
        dm2_arpeggio_handler(channel);

        channel->vibrato_period -= (uint16_t)(inst->pitch_bend - channel->pitch_bend);

        uint16_t new_period = (uint16_t)(channel->final_period + channel->vibrato_period);
        ch_set_amiga_period(channel, new_period);

        uint8_t new_volume = (uint8_t)((channel->actual_volume >> 2) & 0x3f);

        if (new_volume > channel->max_volume)
            new_volume = channel->max_volume;

        if (new_volume > m->playing_info.global_volume)
            new_volume = m->playing_info.global_volume;

        ch_set_amiga_volume(channel, new_volume);
    }
}

static void play_tick(Dm2Module* m) {
    if (m->preview_done)
        return;
    generate_noise_waveform(m);

    m->playing_info.tick--;
    if (m->playing_info.tick < 0)
        m->playing_info.tick = m->playing_info.play_speed;

    for (int i = 0; i < 4; i++)
        dm2_process_channel(m, i, &m->channels[i]);

    // Check for end reached on any channel
    for (int i = 0; i < 4; i++) {
        if (m->end_reached[i]) {
            m->has_ended = true;
            m->end_reached[i] = false;
        }
    }
}

///////////////////////////////////////////////////////////////////////////////////////////////////////////////////////
// Initialize sound
///////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

// The player's init (0x36c-0x3aa) gives every voice the first instrument, and each tick switches its DMA on (0x7e8), so
// a voice sounds before its first note. Init leaves these fields as they were saved in the file's voice records.
static void dm2_start_voice(Dm2Module* m, Dm2ChannelInfo* ch, int voice) {
    static const uint16_t records[4] = { 0x878, 0x8b4, 0x904, 0x954 };
    const uint8_t* v = m->original_data + records[voice]; // dm2_load has read past 0xbca

    ch->instrument = m->instruments[0];
    ch->retrigger_sound = true; // the first table write starts the voice; a sample instrument has no address to play yet
    ch->sound_table_delay = v[22];
    ch->sound_table_position = v[23] & 0x3f;
    ch->final_period = (uint16_t)(v[24] << 8 | v[25]);
    ch->period = (uint16_t)(v[26] << 8 | v[27]);
    ch->note = v[28];
    ch->vibrato_direction = v[39] != 0;
    ch->vibrato_period = (uint16_t)(v[40] << 8 | v[41]);
    ch->vibrato_delay = v[42];
    ch->vibrato_position = v[52] / 3 > 4 ? 4 : v[52] / 3; // 3 bytes per entry (0x6ae)
    ch->vibrato_sustain = v[53];
}

static void initialize_sound(Dm2Module* m) {
    m->playing_info.global_volume = 63;
    m->playing_info.play_speed = m->start_speed;
    m->playing_info.tick = 1;
    m->playing_info.last_noise_value = m->noise_seed;

    m->has_ended = false;
    for (int i = 0; i < 4; i++)
        m->end_reached[i] = false;

    for (int i = 0; i < 4; i++) {
        Dm2ChannelInfo* ch = &m->channels[i];
        ch->track = m->track_infos[i].track;
        ch->track_loop_position = m->track_infos[i].loop_position;
        ch->track_length = m->track_infos[i].track_length;
        ch->block_position = 0;
        ch->current_track_position = -1;
        ch->next_track_position = 0;
        ch->instrument = nullptr;
        ch->arpeggio_position = 0;
        ch->arpeggio = m->arpeggios[0];
        ch->actual_volume = 0;
        ch->volume_position = 0;
        ch->volume_sustain = 0;
        ch->portamento = 0;
        ch->pitch_bend = 0;
        ch->max_volume = 63;
        ch->retrigger_sound = false;
        ch->block = nullptr;
        ch->sample_started = false;
        ch->sound_table_delay = 0;
        ch->sound_table_position = 0;
        ch->final_period = 0;
        ch->period = 0;
        ch->note = 0;
        ch->vibrato_direction = false;
        ch->vibrato_period = 0;
        ch->vibrato_delay = 0;
        ch->transpose = 0;
        ch->vibrato_position = 0;
        ch->vibrato_sustain = 0;

        ch->ch_sample_data = nullptr;
        ch->ch_next_data = nullptr;
        ch->ch_sample_length = 0;
        ch->ch_loop_start = 0;
        ch->ch_loop_length = 0;
        ch->ch_volume = 0;
        ch->ch_period = 0;
        ch->position_fp = 0;
        ch->active = false;
        ch->muted = false;

        if (!m->preview && m->original_data)
            dm2_start_voice(m, ch, i);
    }

    // Default tick rate: 50 Hz (PAL CIA timer)
    m->ticks_per_frame = m->sample_rate / 50.0f;
    m->tick_accumulator = m->ticks_per_frame; // trigger first tick immediately
}

///////////////////////////////////////////////////////////////////////////////////////////////////////////////////////
// Loading
///////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

static bool dm2_load(Dm2Module* m, const uint8_t* data, size_t size) {
    Dm2Reader reader;
    reader_init(&reader, data, size);

    // The noise goes on from the value saved in the player (0x3cc)
    reader_seek(&reader, 0xbb6);
    m->noise_seed = reader_read_b_uint32(&reader);

    // Read start speed
    reader_seek(&reader, 0xbbb);
    m->start_speed = reader_read_int8(&reader);

    // Check mark at 0xbc6
    reader_seek(&reader, 0xbc6);
    uint8_t mark[4];
    reader_read(&reader, mark, 4);
    if (memcmp(mark, ".FNL", 4) != 0)
        return false;

    // Read arpeggios at 0xbca
    reader_seek(&reader, 0xbca);
    m->arpeggios = (int8_t**)calloc(64, sizeof(int8_t*));

    for (int i = 0; i < 64; i++) {
        m->arpeggios[i] = (int8_t*)malloc(16);
        reader_read_signed(&reader, m->arpeggios[i], 16);
    }

    if (reader_eof(&reader))
        return false;

    // Read tracks
    uint16_t track_lengths[4];
    for (int i = 0; i < 4; i++) {
        m->track_infos[i].loop_position = reader_read_b_uint16(&reader) / 2; // bytes in the file (0x528), two per entry
        track_lengths[i] = reader_read_b_uint16(&reader);
    }

    if (reader_eof(&reader))
        return false;

    for (int i = 0; i < 4; i++) {
        uint16_t count = track_lengths[i] / 2;
        m->track_infos[i].track_length = count;
        m->track_infos[i].track = (Dm2Track*)calloc(count, sizeof(Dm2Track));

        for (int j = 0; j < count; j++) {
            m->track_infos[i].track[j].block_number = reader_read_uint8(&reader);
            m->track_infos[i].track[j].transpose = reader_read_int8(&reader);
        }

        if (reader_eof(&reader))
            return false;
    }

    // Read blocks
    m->num_blocks = reader_read_b_uint32(&reader) / 64;
    m->blocks = (Dm2BlockLine**)calloc(m->num_blocks, sizeof(Dm2BlockLine*));

    for (uint32_t i = 0; i < m->num_blocks; i++) {
        Dm2BlockLine* lines = (Dm2BlockLine*)calloc(16, sizeof(Dm2BlockLine));

        for (int j = 0; j < 16; j++) {
            lines[j].note = reader_read_uint8(&reader);
            lines[j].instrument = reader_read_uint8(&reader);
            lines[j].effect = (Dm2Effect)reader_read_uint8(&reader);
            lines[j].effect_arg = reader_read_uint8(&reader);
        }

        m->blocks[i] = lines;

        if (reader_eof(&reader))
            return false;
    }

    // Read instrument offsets
    uint16_t instrument_offsets[128];
    memset(instrument_offsets, 0, sizeof(instrument_offsets));
    // offset 0 is not read (skip instrument_offsets[0])
    for (int i = 1; i < 128; i++)
        instrument_offsets[i] = reader_read_b_uint16(&reader);

    if (reader_eof(&reader))
        return false;

    m->instruments = (Dm2Instrument**)calloc(128, sizeof(Dm2Instrument*));

    uint16_t break_offset = reader_read_b_uint16(&reader);
    size_t start_offset = reader.pos;

    for (short i = 0; i < 128; i++) {
        if (instrument_offsets[i] == break_offset)
            break;

        reader_seek(&reader, start_offset + instrument_offsets[i]);

        Dm2Instrument* inst = (Dm2Instrument*)calloc(1, sizeof(Dm2Instrument));
        inst->number = i;
        inst->sample_length = (uint16_t)(reader_read_b_uint16(&reader) * 2);
        inst->repeat_start = reader_read_b_uint16(&reader);
        inst->repeat_length = (uint32_t)reader_read_b_uint16(&reader) * 2;

        for (int j = 0; j < 5; j++) {
            inst->volume_table[j].speed = reader_read_uint8(&reader);
            inst->volume_table[j].level = reader_read_uint8(&reader);
            inst->volume_table[j].sustain = reader_read_uint8(&reader);
        }

        for (int j = 0; j < 5; j++) {
            inst->vibrato_table[j].speed = reader_read_uint8(&reader);
            inst->vibrato_table[j].delay = reader_read_uint8(&reader);
            inst->vibrato_table[j].sustain = reader_read_uint8(&reader);
        }

        inst->pitch_bend = reader_read_b_uint16(&reader);
        inst->is_sample = reader_read_uint8(&reader) == 0xff;
        inst->sample_number = reader_read_uint8(&reader); // a synth's table delay uses the whole byte (0x624)

        size_t bytes_read = reader_read(&reader, inst->table, 48);
        if (bytes_read < 48) {
            free(inst);
            return false;
        }
        size_t record_end = reader.pos;
        reader_read(&reader, inst->table + 48, 16);
        reader_seek(&reader, record_end);

        m->instruments[i] = inst;
        m->num_instruments = i + 1;
    }

    // Waves and samples stay in one block, as in the original's memory: a wave of length 0 or a repeat may run on into
    // what follows. What followed the module in memory is unknown; it is silence here.
    m->num_waveforms = reader_read_b_uint32(&reader) / 256;
    size_t left = size > reader.pos ? size - reader.pos : 0;
    size_t samples_at = (size_t)m->num_waveforms * 256 + 64 + 32;
    if (m->num_waveforms > left / 256)
        return false;
    m->memory = (int8_t*)calloc((left > samples_at ? left : samples_at) + 65536 + 2 * 65536, 1); // the furthest repeat start and the longest repeat
    m->waveforms = (int8_t**)calloc(m->num_waveforms, sizeof(int8_t*));
    if (m->memory == nullptr || m->waveforms == nullptr)
        return false;
    memcpy(m->memory, data + size - left, left);
    m->samples = m->memory + samples_at;
    for (uint32_t i = 0; i < m->num_waveforms; i++)
        m->waveforms[i] = m->memory + i * 256;
    reader_skip(&reader, (size_t)m->num_waveforms * 256);

    // Skip unknown data (64 bytes)
    reader_skip(&reader, 64);

    // Read sample offsets
    uint32_t sample_offsets[8];
    for (int i = 0; i < 8; i++)
        sample_offsets[i] = reader_read_b_uint32(&reader);

    size_t samples_size = left > samples_at ? left - samples_at : 0;

    for (int i = 0; i < 128; i++) {
        Dm2Instrument* inst = m->instruments[i];
        if (inst == nullptr) continue;
        if (!inst->is_sample) continue;

        uint32_t offset = sample_offsets[inst->sample_number & 0x7];
        if (offset > samples_size || inst->sample_length > samples_size - offset + 256)
            return false;
        inst->sample_data = m->samples + offset;
    }

    return true;
}

///////////////////////////////////////////////////////////////////////////////////////////////////////////////////////
// Mixer — render interleaved stereo
///////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

size_t dm2_render(Dm2Module* module, float* interleaved_stereo, size_t frames) {
    if (!module || !interleaved_stereo || frames == 0)
        return 0;

    float* out = interleaved_stereo;
    size_t frames_written = 0;

    for (size_t f = 0; f < frames; f++) {
        module->tick_accumulator += 1.0f;

        if (module->tick_accumulator >= module->ticks_per_frame) {
            module->tick_accumulator -= module->ticks_per_frame;
            play_tick(module);
        }

        float left = 0.0f;
        float right = 0.0f;

        for (int ch = 0; ch < 4; ch++) {
            Dm2ChannelInfo* c = &module->channels[ch];

            if (!c->active || c->muted || c->ch_period == 0 || c->ch_sample_data == nullptr)
                continue;

            double step = AMIGA_CLOCK / ((double)c->ch_period * (double)module->sample_rate);

            uint32_t pos = (uint32_t)(c->position_fp >> SAMPLE_FRAC_BITS);

            float sample = 0.0f;
            if (pos < c->ch_sample_length)
                sample = (float)c->ch_sample_data[pos] / 128.0f;

            sample *= (float)c->ch_volume / 64.0f;

            if (ch == 0 || ch == 3)
                left += sample;
            else
                right += sample;

            ch_advance(c, step);
        }

        *out++ = left * 0.5f;
        *out++ = right * 0.5f;
        frames_written++;
    }

    return frames_written;
}

///////////////////////////////////////////////////////////////////////////////////////////////////////////////////////
// Mixer — render per-channel mono
///////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

size_t dm2_render_multi(Dm2Module* module, float* ch0, float* ch1, float* ch2, float* ch3, size_t frames) {
    if (!module || frames == 0)
        return 0;

    float* ch_out[4] = { ch0, ch1, ch2, ch3 };
    size_t frames_written = 0;

    for (size_t f = 0; f < frames; f++) {
        module->tick_accumulator += 1.0f;

        if (module->tick_accumulator >= module->ticks_per_frame) {
            module->tick_accumulator -= module->ticks_per_frame;
            play_tick(module);
        }

        for (int ch = 0; ch < 4; ch++) {
            Dm2ChannelInfo* c = &module->channels[ch];

            if (!c->active || c->muted || c->ch_period == 0 || c->ch_sample_data == nullptr) {
                if (ch_out[ch]) ch_out[ch][f] = 0.0f;
                continue;
            }

            double step = AMIGA_CLOCK / ((double)c->ch_period * (double)module->sample_rate);

            uint32_t pos = (uint32_t)(c->position_fp >> SAMPLE_FRAC_BITS);

            float sample = 0.0f;
            if (pos < c->ch_sample_length)
                sample = (float)c->ch_sample_data[pos] / 128.0f;

            sample *= (float)c->ch_volume / 64.0f;

            if (ch_out[ch]) ch_out[ch][f] = sample * 0.5f;

            ch_advance(c, step);
        }

        frames_written++;
    }

    return frames_written;
}

///////////////////////////////////////////////////////////////////////////////////////////////////////////////////////
// Public API
///////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

Dm2Module* dm2_create(const uint8_t* data, size_t size, float sample_rate) {
    if (!data || size < 0xfda)
        return nullptr;

    Dm2Module* m = (Dm2Module*)calloc(1, sizeof(Dm2Module));
    if (!m) return nullptr;

    m->sample_rate = sample_rate;

    // Keep original data for export
    m->original_data = (uint8_t*)malloc(size);
    if (m->original_data) { memcpy(m->original_data, data, size); m->original_size = size; }

    if (!dm2_load(m, data, size)) {
        dm2_destroy(m);
        return nullptr;
    }

    initialize_sound(m);

    return m;
}

void dm2_destroy(Dm2Module* module) {
    if (!module) return;

    if (module->arpeggios) {
        for (int i = 0; i < 64; i++)
            free(module->arpeggios[i]);
        free(module->arpeggios);
    }

    if (module->instruments) {
        for (int i = 0; i < 128; i++) {
            if (module->instruments[i]) {
                free(module->instruments[i]);
            }
        }
        free(module->instruments);
    }
    free(module->memory);

    for (int i = 0; i < 4; i++)
        free(module->track_infos[i].track);

    if (module->blocks) {
        for (uint32_t i = 0; i < module->num_blocks; i++)
            free(module->blocks[i]);
        free(module->blocks);
    }

    free(module->waveforms);

    if (module->original_data) free(module->original_data);
    free(module);
}

int dm2_subsong_count(const Dm2Module* module) {
    if (!module) return 0;
    return 1;
}

bool dm2_select_subsong(Dm2Module* module, int subsong) {
    if (!module || subsong != 0)
        return false;

    initialize_sound(module);
    return true;
}

int dm2_channel_count(const Dm2Module* module) {
    (void)module;
    return 4;
}

void dm2_set_channel_mask(Dm2Module* module, uint32_t mask) {
    if (!module) return;

    for (int i = 0; i < 4; i++)
        module->channels[i].muted = ((mask >> i) & 1) == 0;
}

bool dm2_has_ended(const Dm2Module* module) {
    if (!module) return true;
    return module->has_ended;
}

///////////////////////////////////////////////////////////////////////////////////////////////////////////////////////
// Edit API
///////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

int dm2_get_instrument_count(const Dm2Module* module) {
    return module ? module->num_instruments : 0;
}

int dm2_get_num_blocks(const Dm2Module* module) {
    return module ? (int)module->num_blocks : 0;
}

void dm2_get_cell(const Dm2Module* module, int block_idx, int row,
                  uint8_t* note, uint8_t* instrument, uint8_t* effect, uint8_t* effect_arg) {
    if (!module || block_idx < 0 || block_idx >= (int)module->num_blocks ||
        row < 0 || row >= 16 || !module->blocks || !module->blocks[block_idx]) {
        if (note) *note = 0; if (instrument) *instrument = 0;
        if (effect) *effect = 0; if (effect_arg) *effect_arg = 0;
        return;
    }
    const Dm2BlockLine* bl = &module->blocks[block_idx][row];
    if (note)       *note       = bl->note;
    if (instrument) *instrument = bl->instrument;
    if (effect)     *effect     = (uint8_t)bl->effect;
    if (effect_arg) *effect_arg = bl->effect_arg;
}

void dm2_set_cell(Dm2Module* module, int block_idx, int row,
                  uint8_t note, uint8_t instrument, uint8_t effect, uint8_t effect_arg) {
    if (!module || block_idx < 0 || block_idx >= (int)module->num_blocks ||
        row < 0 || row >= 16 || !module->blocks || !module->blocks[block_idx]) return;
    Dm2BlockLine* bl = &module->blocks[block_idx][row];
    bl->note       = note;
    bl->instrument = instrument;
    bl->effect     = (Dm2Effect)effect;
    bl->effect_arg = effect_arg;
}

float dm2_get_instrument_param(const Dm2Module* module, int inst, const char* param) {
    if (!module || inst < 0 || inst >= module->num_instruments || !param || !module->instruments) return -1.0f;
    const Dm2Instrument* in = module->instruments[inst];
    if (!in) return -1.0f;

    if (strcmp(param, "number") == 0)          return (float)in->number;
    if (strcmp(param, "sampleLength") == 0)    return (float)in->sample_length;
    if (strcmp(param, "repeatStart") == 0)     return (float)in->repeat_start;
    if (strcmp(param, "repeatLength") == 0)    return (float)in->repeat_length;
    if (strcmp(param, "pitchBend") == 0)       return (float)in->pitch_bend;
    if (strcmp(param, "isSample") == 0)        return (float)in->is_sample;
    if (strcmp(param, "sampleNumber") == 0)    return (float)in->sample_number;

    // Volume table entries (5)
    if (strcmp(param, "volSpeed0") == 0)   return (float)in->volume_table[0].speed;
    if (strcmp(param, "volLevel0") == 0)   return (float)in->volume_table[0].level;
    if (strcmp(param, "volSustain0") == 0) return (float)in->volume_table[0].sustain;
    if (strcmp(param, "volSpeed1") == 0)   return (float)in->volume_table[1].speed;
    if (strcmp(param, "volLevel1") == 0)   return (float)in->volume_table[1].level;
    if (strcmp(param, "volSustain1") == 0) return (float)in->volume_table[1].sustain;
    if (strcmp(param, "volSpeed2") == 0)   return (float)in->volume_table[2].speed;
    if (strcmp(param, "volLevel2") == 0)   return (float)in->volume_table[2].level;
    if (strcmp(param, "volSustain2") == 0) return (float)in->volume_table[2].sustain;
    if (strcmp(param, "volSpeed3") == 0)   return (float)in->volume_table[3].speed;
    if (strcmp(param, "volLevel3") == 0)   return (float)in->volume_table[3].level;
    if (strcmp(param, "volSustain3") == 0) return (float)in->volume_table[3].sustain;
    if (strcmp(param, "volSpeed4") == 0)   return (float)in->volume_table[4].speed;
    if (strcmp(param, "volLevel4") == 0)   return (float)in->volume_table[4].level;
    if (strcmp(param, "volSustain4") == 0) return (float)in->volume_table[4].sustain;

    // Vibrato table entries (5)
    if (strcmp(param, "vibSpeed0") == 0)   return (float)in->vibrato_table[0].speed;
    if (strcmp(param, "vibDelay0") == 0)   return (float)in->vibrato_table[0].delay;
    if (strcmp(param, "vibSustain0") == 0) return (float)in->vibrato_table[0].sustain;
    if (strcmp(param, "vibSpeed1") == 0)   return (float)in->vibrato_table[1].speed;
    if (strcmp(param, "vibDelay1") == 0)   return (float)in->vibrato_table[1].delay;
    if (strcmp(param, "vibSustain1") == 0) return (float)in->vibrato_table[1].sustain;
    if (strcmp(param, "vibSpeed2") == 0)   return (float)in->vibrato_table[2].speed;
    if (strcmp(param, "vibDelay2") == 0)   return (float)in->vibrato_table[2].delay;
    if (strcmp(param, "vibSustain2") == 0) return (float)in->vibrato_table[2].sustain;
    if (strcmp(param, "vibSpeed3") == 0)   return (float)in->vibrato_table[3].speed;
    if (strcmp(param, "vibDelay3") == 0)   return (float)in->vibrato_table[3].delay;
    if (strcmp(param, "vibSustain3") == 0) return (float)in->vibrato_table[3].sustain;
    if (strcmp(param, "vibSpeed4") == 0)   return (float)in->vibrato_table[4].speed;
    if (strcmp(param, "vibDelay4") == 0)   return (float)in->vibrato_table[4].delay;
    if (strcmp(param, "vibSustain4") == 0) return (float)in->vibrato_table[4].sustain;

    return -1.0f;
}

/** The number behind `name` in a table parameter (`name0`, `name1`, ...), -1 when it is not one of `count`. */
static int dm2_param_index(const char* param, const char* name, int count) {
    size_t n = strlen(name);
    if (strncmp(param, name, n) != 0 || param[n] < '0' || param[n] > '9') return -1;
    int i = atoi(param + n);
    return i < count ? i : -1;
}

/** `table0`-`table47` are the bytes of the sound table; `wave<n>Sample<i>` is byte i of wave n, which every instrument of the song shares. */
void dm2_set_instrument_param(Dm2Module* module, int inst, const char* param, float value) {
    if (!module || inst < 0 || inst >= module->num_instruments || !param || !module->instruments) return;
    Dm2Instrument* in = module->instruments[inst];
    if (!in) return;
    uint8_t b = (uint8_t)value;
    uint16_t v = (uint16_t)value;

    if (strcmp(param, "sampleLength") == 0)    { in->sample_length = v; return; }
    if (strcmp(param, "repeatStart") == 0)     { in->repeat_start = v; return; }
    if (strcmp(param, "repeatLength") == 0)    { in->repeat_length = v; return; }
    if (strcmp(param, "pitchBend") == 0)       { in->pitch_bend = v; return; }
    if (strcmp(param, "sampleNumber") == 0)    { in->sample_number = b; return; }

    // The replayer reads a level once, so a held key would wait out its sustain at the old one. Never in a song.
    if (module->preview) {
        Dm2ChannelInfo* ch = &module->channels[0];
        int stage = dm2_param_index(param, "volLevel", 5);
        if (stage >= 0 && ch->instrument == in && ch->hold && ch->volume_sustain != 0 && ch->volume_stage == stage)
            ch->actual_volume = b;
    }

    // Volume table
    if (strcmp(param, "volSpeed0") == 0)   { in->volume_table[0].speed = b; return; }
    if (strcmp(param, "volLevel0") == 0)   { in->volume_table[0].level = b; return; }
    if (strcmp(param, "volSustain0") == 0) { in->volume_table[0].sustain = b; return; }
    if (strcmp(param, "volSpeed1") == 0)   { in->volume_table[1].speed = b; return; }
    if (strcmp(param, "volLevel1") == 0)   { in->volume_table[1].level = b; return; }
    if (strcmp(param, "volSustain1") == 0) { in->volume_table[1].sustain = b; return; }
    if (strcmp(param, "volSpeed2") == 0)   { in->volume_table[2].speed = b; return; }
    if (strcmp(param, "volLevel2") == 0)   { in->volume_table[2].level = b; return; }
    if (strcmp(param, "volSustain2") == 0) { in->volume_table[2].sustain = b; return; }
    if (strcmp(param, "volSpeed3") == 0)   { in->volume_table[3].speed = b; return; }
    if (strcmp(param, "volLevel3") == 0)   { in->volume_table[3].level = b; return; }
    if (strcmp(param, "volSustain3") == 0) { in->volume_table[3].sustain = b; return; }
    if (strcmp(param, "volSpeed4") == 0)   { in->volume_table[4].speed = b; return; }
    if (strcmp(param, "volLevel4") == 0)   { in->volume_table[4].level = b; return; }
    if (strcmp(param, "volSustain4") == 0) { in->volume_table[4].sustain = b; return; }

    // Vibrato table
    if (strcmp(param, "vibSpeed0") == 0)   { in->vibrato_table[0].speed = b; return; }
    if (strcmp(param, "vibDelay0") == 0)   { in->vibrato_table[0].delay = b; return; }
    if (strcmp(param, "vibSustain0") == 0) { in->vibrato_table[0].sustain = b; return; }
    if (strcmp(param, "vibSpeed1") == 0)   { in->vibrato_table[1].speed = b; return; }
    if (strcmp(param, "vibDelay1") == 0)   { in->vibrato_table[1].delay = b; return; }
    if (strcmp(param, "vibSustain1") == 0) { in->vibrato_table[1].sustain = b; return; }
    if (strcmp(param, "vibSpeed2") == 0)   { in->vibrato_table[2].speed = b; return; }
    if (strcmp(param, "vibDelay2") == 0)   { in->vibrato_table[2].delay = b; return; }
    if (strcmp(param, "vibSustain2") == 0) { in->vibrato_table[2].sustain = b; return; }
    if (strcmp(param, "vibSpeed3") == 0)   { in->vibrato_table[3].speed = b; return; }
    if (strcmp(param, "vibDelay3") == 0)   { in->vibrato_table[3].delay = b; return; }
    if (strcmp(param, "vibSustain3") == 0) { in->vibrato_table[3].sustain = b; return; }
    if (strcmp(param, "vibSpeed4") == 0)   { in->vibrato_table[4].speed = b; return; }
    if (strcmp(param, "vibDelay4") == 0)   { in->vibrato_table[4].delay = b; return; }
    if (strcmp(param, "vibSustain4") == 0) { in->vibrato_table[4].sustain = b; return; }

    int i = dm2_param_index(param, "table", 48);
    if (i >= 0) { in->table[i] = b; return; }

    i = dm2_param_index(param, "wave", 256);
    const char* sample = i >= 0 ? strstr(param, "Sample") : NULL;
    int j = sample ? dm2_param_index(sample, "Sample", 256) : -1;
    if (j >= 0 && (uint32_t)i < module->num_waveforms) module->waveforms[i][j] = (int8_t)b;
}

size_t dm2_export(const Dm2Module* module, uint8_t* out, size_t max_size) {
    if (!module || !module->original_data) return 0;
    size_t total = module->original_size;
    if (!out) return total;
    if (max_size < total) return 0;
    memcpy(out, module->original_data, total);
    return total;
}

///////////////////////////////////////////////////////////////////////////////////////////////////////////////////////
// Keyboard preview: one note of one instrument through the replayer's own note handling
///////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

/**
 * Cut the module down to one 16-row block played once by voice 0: row 0 plays `note` (the period
 * index the player adds its track transpose to) of the 0-based `instrument`, the other voices an
 * empty block. The song's instruments (volume and vibrato tables, sound table, arpeggio) are the
 * replayer's.
 */
bool dm2_preview_note(Dm2Module* m, int instrument, int note) {
    if (!m || instrument < 0 || instrument >= 128 || !m->instruments[instrument]) return false;

    if (!m->preview) {
        Dm2BlockLine** b = (Dm2BlockLine**)realloc(m->blocks, ((size_t)m->num_blocks + 2) * sizeof(Dm2BlockLine*));
        if (!b) return false;
        m->blocks = b;
        m->blocks[m->num_blocks] = (Dm2BlockLine*)calloc(16, sizeof(Dm2BlockLine));
        m->blocks[m->num_blocks + 1] = (Dm2BlockLine*)calloc(16, sizeof(Dm2BlockLine));
        if (!m->blocks[m->num_blocks] || !m->blocks[m->num_blocks + 1]) return false;
        m->preview_block = m->num_blocks;
        m->num_blocks += 2;
        // 64 blocks of 16 rows: the note on the first, silence after, so a held key is not cut at one block
        for (int k = 0; k < 64; k++) {
            m->preview_tracks[0][k].block_number = (uint8_t)(m->preview_block + (k == 0 ? 0 : 1));
            m->preview_tracks[1][k].block_number = (uint8_t)(m->preview_block + 1);
        }
        m->preview = true;
    }
    if (m->preview_block + 1 > 255) return false;   // block numbers are bytes

    Dm2BlockLine* line = &m->blocks[m->preview_block][0];
    memset(line, 0, sizeof(Dm2BlockLine));
    line->instrument = (uint8_t)instrument;
    line->note = (uint8_t)note;

    initialize_sound(m);
    for (int i = 0; i < 4; i++) {
        Dm2ChannelInfo* ch = &m->channels[i];
        ch->track = m->preview_tracks[i == 0 ? 0 : 1];
        ch->track_loop_position = 0;
        ch->track_length = 64;
        ch->hold = (i == 0);   // a key is down: the volume table's sustain waits for key-up
    }
    m->preview_done = false;
    return true;
}

void dm2_preview_stop(Dm2Module* m) {
    if (!m) return;
    m->preview_done = true;
    for (int i = 0; i < 4; i++) m->channels[i].active = false;
}

/** Key-up: the sustain waits no more and the instrument's own volume table runs on to its end. */
void dm2_preview_release(Dm2Module* m) {
    if (!m) return;
    for (int i = 0; i < 4; i++) m->channels[i].hold = false;
}

// The grid has one pattern per track position of the longest track; the channels step their rows together.
static const Dm2ChannelInfo* dm2_play_channel(const Dm2Module* m) {
    if (!m || m->preview) return nullptr;
    const Dm2ChannelInfo* longest = &m->channels[0];
    for (int i = 1; i < 4; i++)
        if (m->channels[i].track_length > longest->track_length) longest = &m->channels[i];
    return longest->track_length > 0 && longest->current_track_position >= 0 ? longest : nullptr;
}

int dm2_get_play_pos(const Dm2Module* m) {
    const Dm2ChannelInfo* ch = dm2_play_channel(m);
    return ch ? ch->current_track_position : -1;
}

int dm2_get_play_row(const Dm2Module* m) {
    const Dm2ChannelInfo* ch = dm2_play_channel(m);
    return ch ? (ch->block_position - 1) & 0x0f : -1;   // block_position is already the next row
}
