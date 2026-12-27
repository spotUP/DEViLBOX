// SPDX-License-Identifier: MIT
// Ported from NostalgicPlayer C# implementation by Thomas Neumann (MIT)
// Digital Mugician / Digital Mugician 2 replayer
#include "digmug.h"

#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#ifndef __cplusplus
#ifndef nullptr
#define nullptr ((void*)0)
#endif
#endif

#define SAMPLE_FRAC_BITS 16

///////////////////////////////////////////////////////////////////////////////////////////////////////////////////////
// Enums
///////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

typedef enum DmModuleType {
    DM_TYPE_UNKNOWN = 0,
    DM_TYPE_DIGITAL_MUGICIAN = 1,
    DM_TYPE_DIGITAL_MUGICIAN2 = 2
} DmModuleType;

typedef enum DmEffect {
    DM_EFFECT_NONE = 0,
    DM_EFFECT_PITCH_BEND = 1,
    DM_EFFECT_NO_INSTRUMENT_EFFECT = 2,
    DM_EFFECT_NO_INSTRUMENT_VOLUME = 3,
    DM_EFFECT_NO_INSTRUMENT_EFFECT_AND_VOLUME = 4,
    DM_EFFECT_PATTERN_LENGTH = 5,
    DM_EFFECT_SONG_SPEED = 6,
    DM_EFFECT_FILTER_ON = 7,
    DM_EFFECT_FILTER_OFF = 8,
    DM_EFFECT_SWITCH_FILTER = 9,
    DM_EFFECT_NO_DMA = 10,
    DM_EFFECT_ARPEGGIO = 11,
    DM_EFFECT_NO_WANDER = 12,
    DM_EFFECT_SHUFFLE = 13
} DmEffect;

typedef enum DmInstrumentEffect {
    DM_INST_EFFECT_NONE = 0,
    DM_INST_EFFECT_FILTER = 1,
    DM_INST_EFFECT_MIXING = 2,
    DM_INST_EFFECT_SCR_LEFT = 3,
    DM_INST_EFFECT_SCR_RIGHT = 4,
    DM_INST_EFFECT_UPSAMPLE = 5,
    DM_INST_EFFECT_DOWNSAMPLE = 6,
    DM_INST_EFFECT_NEGATE = 7,
    DM_INST_EFFECT_MAD_MIX1 = 8,
    DM_INST_EFFECT_ADDITION = 9,
    DM_INST_EFFECT_FILTER2 = 10,
    DM_INST_EFFECT_MORPHING = 11,
    DM_INST_EFFECT_MORPH_F = 12,
    DM_INST_EFFECT_FILTER3 = 13,
    DM_INST_EFFECT_POLYGATE = 14,
    DM_INST_EFFECT_COLGATE = 15
} DmInstrumentEffect;

///////////////////////////////////////////////////////////////////////////////////////////////////////////////////////
// Structs
///////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

typedef struct DmSubSong {
    bool loop_song;
    uint8_t loop_position;
    uint8_t song_speed;
    uint8_t number_of_sequences;
    char name[13];
} DmSubSong;

typedef struct DmSequence {
    uint8_t track_number;
    int8_t transpose;
} DmSequence;

typedef struct DmTrackRow {
    uint8_t note;
    uint8_t instrument;
    uint8_t effect;
    uint8_t effect_param;
} DmTrackRow;

typedef struct DmTrack {
    DmTrackRow rows[64];
} DmTrack;

typedef struct DmInstrument {
    uint8_t waveform_number;       // >= 32 -> sample number
    uint16_t loop_length;
    uint8_t finetune;
    uint8_t arpeggio_number;
    uint8_t volume;
    uint8_t volume_speed;
    bool volume_loop;
    uint8_t pitch;
    uint8_t pitch_speed;
    uint8_t pitch_loop;
    uint8_t delay;
    DmInstrumentEffect effect;
    uint8_t effect_speed;
    uint8_t effect_index;
    uint8_t source_wave1;
    uint8_t source_wave2;
    // Editor values the format keeps in tables that instruments share. As the exporter writes them (a flat
    // volume wave, an own arpeggio row), but for this instrument alone.
    bool has_level;
    uint8_t level;                 // 0-63
    uint8_t own_arpeggio;          // 0 = none, else 1 + the arpeggio row it stands for
    uint8_t arpeggio_steps[8];     // repeated over the 32 steps of a row
} DmInstrument;

typedef struct DmSample {
    uint32_t start_offset;
    uint32_t end_offset;
    int32_t loop_start;
    int8_t* sample_data;
} DmSample;

typedef struct DmVoiceInfo {
    uint16_t track;
    int16_t transpose;
    uint16_t last_note;
    uint16_t last_instrument;
    DmEffect last_effect;
    uint16_t last_effect_param;
    uint16_t fine_tune;

    uint16_t note_period;

    uint16_t pitch_bend_end_note;
    uint16_t pitch_bend_end_period;
    int16_t current_pitch_bend_period;

    uint16_t pitch_index;
    uint16_t arpeggio_index;

    uint16_t volume_index;
    uint16_t volume_speed_counter;

    uint8_t instrument_delay;
    uint8_t instrument_effect_speed;
} DmVoiceInfo;

// Channel state for the mixer (maps IChannel calls)
typedef struct DmChannel {
    const int8_t* sample_data;
    uint32_t sample_offset;
    uint32_t sample_length;
    uint32_t loop_start;
    uint32_t loop_length;
    uint16_t volume;          // Amiga volume 0-64
    uint32_t period;
    bool active;
    bool muted;
    bool has_loop;
    // For SetSample (deferred sample change)
    const int8_t* pending_sample_data;
    uint32_t pending_sample_offset;
    uint32_t pending_sample_length;
    bool pending_set;
    // Fractional playback position
    uint64_t position_fp;
} DmChannel;

typedef struct DmModule {
    DmModuleType module_type;
    int number_of_channels;

    uint16_t number_of_tracks;
    uint32_t number_of_instruments;
    uint32_t number_of_waveforms;
    uint32_t number_of_samples;

    // Sub-songs
    int sub_song_count;    // number of playable sub-songs
    int* sub_song_mapping; // maps playable index to real sub-song index
    uint32_t sub_song_sequence_length[8];
    DmSubSong sub_songs[8];

    // Sequences: sub_song_sequences[sub_song][channel * seq_len + position]
    DmSequence* sub_song_sequences[8]; // each is [4 * seq_len]

    DmTrack* tracks;
    uint8_t arpeggios[8][32];

    DmInstrument* instruments;
    int8_t** waveforms;   // each is 128 bytes
    DmSample* samples;

    // Playing state
    uint16_t speed;
    uint16_t current_speed;
    uint16_t last_shown_speed;
    bool new_pattern;
    bool new_row;
    uint16_t current_position;
    uint16_t song_length;
    uint16_t current_row;
    uint16_t pattern_length;

    DmVoiceInfo voice_info[7]; // max 7 channels
    DmChannel channels[7];

    int sub_song_number;
    DmSubSong* current_sub_song;
    DmSequence* current_sequence;    // points into sub_song_sequences
    uint32_t current_sequence_len;   // length of this sequence
    DmSequence* current_sequence2;   // for DMU2 second sub-song
    uint32_t current_sequence2_len;

    uint8_t ch_tab[4];
    int ch_tab_index;

    int16_t* instrument_to_sample_info_mapping;

    bool end_reached;
    // Playhead: the position and row whose notes play_it read last (-1 until a row has played).
    int play_pos;
    int play_row;
    bool has_ended;

    // Mixer
    float sample_rate;

    // Original file data for export
    uint8_t* original_data;
    size_t original_size;    float tick_accumulator;
    float ticks_per_frame;

    // Amiga filter state (low-pass)
    bool amiga_filter;

    // Keyboard preview: the module cut down to one note on voice 0 (dm_preview_note)
    bool preview;
    bool preview_done;
    DmSequence* preview_seq;     // owned: the one-position sequences (voices 0-2 / DMU2 voices 3-6)
    DmSequence* preview_seq2;
} DmModule;

///////////////////////////////////////////////////////////////////////////////////////////////////////////////////////
// Period Table
///////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

#define PERIOD_START_OFFSET 7

static const uint16_t dm_periods[] = {
    4825, 4554, 4299, 4057, 3820, 3615,
    3412,

          3220, 3040, 2869, 2708, 2556, 2412, 2277, 2149, 2029, 1915, 1807,
    1706, 1610, 1520, 1434, 1354, 1278, 1206, 1139, 1075, 1014,  957,  904,
     854,  805,  760,  717,  677,  639,  603,  569,  537,  507,  479,  452,
     426,  403,  380,  359,  338,  319,  302,  285,  269,  254,  239,  226,
     213,  201,  190,  179,  169,  160,  151,  142,  134,  127,

                                        4842, 4571, 4314, 4072, 3843, 3628,
    3424, 3232, 3051, 2879, 2718, 2565, 2421, 2285, 2157, 2036, 1922, 1814,
    1712, 1616, 1525, 1440, 1359, 1283, 1211, 1143, 1079, 1018,  961,  907,
     856,  808,  763,  720,  679,  641,  605,  571,  539,  509,  480,  453,
     428,  404,  381,  360,  340,  321,  303,  286,  270,  254,  240,  227,
     214,  202,  191,  180,  170,  160,  151,  143,  135,  127,

                                        4860, 4587, 4330, 4087, 3857, 3641,
    3437, 3244, 3062, 2890, 2728, 2574, 2430, 2294, 2165, 2043, 1929, 1820,
    1718, 1622, 1531, 1445, 1364, 1287, 1215, 1147, 1082, 1022,  964,  910,
     859,  811,  765,  722,  682,  644,  607,  573,  541,  511,  482,  455,
     430,  405,  383,  361,  341,  322,  304,  287,  271,  255,  241,  228,
     215,  203,  191,  181,  170,  161,  152,  143,  135,  128,

                                        4878, 4604, 4345, 4102, 3871, 3654,
    3449, 3255, 3073, 2900, 2737, 2584, 2439, 2302, 2173, 2051, 1936, 1827,
    1724, 1628, 1536, 1450, 1369, 1292, 1219, 1151, 1086, 1025,  968,  914,
     862,  814,  768,  725,  684,  646,  610,  575,  543,  513,  484,  457,
     431,  407,  384,  363,  342,  323,  305,  288,  272,  256,  242,  228,
     216,  203,  192,  181,  171,  161,  152,  144,  136,  128,

                                        4895, 4620, 4361, 4116, 3885, 3667,
    3461, 3267, 3084, 2911, 2747, 2593, 2448, 2310, 2181, 2058, 1943, 1834,
    1731, 1634, 1542, 1455, 1374, 1297, 1224, 1155, 1090, 1029,  971,  917,
     865,  817,  771,  728,  687,  648,  612,  578,  545,  515,  486,  458,
     433,  408,  385,  364,  343,  324,  306,  289,  273,  257,  243,  229,
     216,  204,  193,  182,  172,  162,  153,  144,  136,  129,

                                        4913, 4637, 4377, 4131, 3899, 3681,
    3474, 3279, 3095, 2921, 2757, 2603, 2456, 2319, 2188, 2066, 1950, 1840,
    1737, 1639, 1547, 1461, 1379, 1301, 1228, 1159, 1094, 1033,  975,  920,
     868,  820,  774,  730,  689,  651,  614,  580,  547,  516,  487,  460,
     434,  410,  387,  365,  345,  325,  307,  290,  274,  258,  244,  230,
     217,  205,  193,  183,  172,  163,  154,  145,  137,  129,

                                        4931, 4654, 4393, 4146, 3913, 3694,
    3486, 3291, 3106, 2932, 2767, 2612, 2465, 2327, 2196, 2073, 1957, 1847,
    1743, 1645, 1553, 1466, 1384, 1306, 1233, 1163, 1098, 1037,  978,  923,
     872,  823,  777,  733,  692,  653,  616,  582,  549,  518,  489,  462,
     436,  411,  388,  366,  346,  326,  308,  291,  275,  259,  245,  231,
     218,  206,  194,  183,  173,  163,  154,  145,  137,  130,

                                        4948, 4671, 4409, 4161, 3928, 3707,
    3499, 3303, 3117, 2942, 2777, 2621, 2474, 2335, 2204, 2081, 1964, 1854,
    1750, 1651, 1559, 1471, 1389, 1311, 1237, 1168, 1102, 1040,  982,  927,
     875,  826,  779,  736,  694,  655,  619,  584,  551,  520,  491,  463,
     437,  413,  390,  368,  347,  328,  309,  292,  276,  260,  245,  232,
     219,  206,  195,  184,  174,  164,  155,  146,  138,  130,

                                        4966, 4688, 4425, 4176, 3942, 3721,
    3512, 3315, 3129, 2953, 2787, 2631, 2483, 2344, 2212, 2088, 1971, 1860,
    1756, 1657, 1564, 1477, 1394, 1315, 1242, 1172, 1106, 1044,  985,  930,
     878,  829,  782,  738,  697,  658,  621,  586,  553,  522,  493,  465,
     439,  414,  391,  369,  348,  329,  310,  293,  277,  261,  246,  233,
     219,  207,  196,  185,  174,  164,  155,  146,  138,  131,

                                        4984, 4705, 4441, 4191, 3956, 3734,
    3524, 3327, 3140, 2964, 2797, 2640, 2492, 2352, 2220, 2096, 1978, 1867,
    1762, 1663, 1570, 1482, 1399, 1320, 1246, 1176, 1110, 1048,  989,  934,
     881,  832,  785,  741,  699,  660,  623,  588,  555,  524,  495,  467,
     441,  416,  392,  370,  350,  330,  312,  294,  278,  262,  247,  233,
     220,  208,  196,  185,  175,  165,  156,  147,  139,  131,

                                        5002, 4722, 4457, 4206, 3970, 3748,
    3537, 3339, 3151, 2974, 2807, 2650, 2501, 2361, 2228, 2103, 1985, 1874,
    1769, 1669, 1576, 1487, 1404, 1325, 1251, 1180, 1114, 1052,  993,  937,
     884,  835,  788,  744,  702,  662,  625,  590,  557,  526,  496,  468,
     442,  417,  394,  372,  351,  331,  313,  295,  279,  263,  248,  234,
     221,  209,  197,  186,  175,  166,  156,  148,  139,  131,

                                        5020, 4739, 4473, 4222, 3985, 3761,
    3550, 3351, 3163, 2985, 2818, 2659, 2510, 2369, 2236, 2111, 1992, 1881,
    1775, 1675, 1581, 1493, 1409, 1330, 1255, 1185, 1118, 1055,  996,  940,
     887,  838,  791,  746,  704,  665,  628,  592,  559,  528,  498,  470,
     444,  419,  395,  373,  352,  332,  314,  296,  280,  264,  249,  235,
     222,  209,  198,  187,  176,  166,  157,  148,  140,  132,

                                        5039, 4756, 4489, 4237, 3999, 3775,
    3563, 3363, 3174, 2996, 2828, 2669, 2519, 2378, 2244, 2118, 2000, 1887,
    1781, 1681, 1587, 1498, 1414, 1335, 1260, 1189, 1122, 1059, 1000,  944,
     891,  841,  794,  749,  707,  667,  630,  594,  561,  530,  500,  472,
     445,  420,  397,  374,  353,  334,  315,  297,  281,  265,  250,  236,
     223,  210,  198,  187,  177,  167,  157,  149,  140,  132,

                                        5057, 4773, 4505, 4252, 4014, 3788,
    3576, 3375, 3186, 3007, 2838, 2679, 2528, 2387, 2253, 2126, 2007, 1894,
    1788, 1688, 1593, 1503, 1419, 1339, 1264, 1193, 1126, 1063, 1003,  947,
     894,  844,  796,  752,  710,  670,  632,  597,  563,  532,  502,  474,
     447,  422,  398,  376,  355,  335,  316,  298,  282,  266,  251,  237,
     223,  211,  199,  188,  177,  167,  158,  149,  141,  133,

                                        5075, 4790, 4521, 4268, 4028, 3802,
    3589, 3387, 3197, 3018, 2848, 2688, 2538, 2395, 2261, 2134, 2014, 1901,
    1794, 1694, 1599, 1509, 1424, 1344, 1269, 1198, 1130, 1067, 1007,  951,
     897,  847,  799,  754,  712,  672,  634,  599,  565,  533,  504,  475,
     449,  423,  400,  377,  356,  336,  317,  299,  283,  267,  252,  238,
     224,  212,  200,  189,  178,  168,  159,  150,  141,  133,

                                        5093, 4808, 4538, 4283, 4043, 3816,
    3602, 3399, 3209, 3029, 2859, 2698, 2547, 2404, 2269, 2142, 2021, 1908,
    1801, 1700, 1604, 1514, 1429, 1349, 1273, 1202, 1134, 1071, 1011,  954,
     900,  850,  802,  757,  715,  675,  637,  601,  567,  535,  505,  477,
     450,  425,  401,  379,  357,  337,  318,  300,  284,  268,  253,  238,
     225,  212,  201,  189,  179,  169,  159,  150,  142,  134

};

static const int DM_PERIODS_COUNT = (int)(sizeof(dm_periods) / sizeof(dm_periods[0]));

///////////////////////////////////////////////////////////////////////////////////////////////////////////////////////
// Big-endian reader helpers
///////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

typedef struct DmReader {
    const uint8_t* data;
    size_t size;
    size_t pos;
    bool overrun;   /* a read or skip went past the end of the data */
} DmReader;

static void reader_init(DmReader* r, const uint8_t* data, size_t size) {
    r->data = data;
    r->size = size;
    r->pos = 0;
    r->overrun = false;
}

/* True when the file ran out: a read (or skip) needed bytes past its end.
 * Being exactly at the end after reading everything is not running out -
 * testing pos >= size refused every module whose data ends with its
 * arpeggio tables, as both Mugician files in the corpus do. */
static bool reader_eof(const DmReader* r) {
    return r->overrun || r->pos > r->size;
}

static void reader_seek(DmReader* r, size_t pos) {
    r->pos = pos;
}

static void reader_skip(DmReader* r, size_t count) {
    r->pos += count;
}

static uint8_t read_u8(DmReader* r) {
    if (r->pos >= r->size) { r->overrun = true; return 0; }
    return r->data[r->pos++];
}

static int8_t read_i8(DmReader* r) {
    return (int8_t)read_u8(r);
}

static uint16_t read_b_u16(DmReader* r) {
    uint8_t hi = read_u8(r);
    uint8_t lo = read_u8(r);
    return (uint16_t)((hi << 8) | lo);
}

static uint32_t read_b_u32(DmReader* r) {
    uint8_t b3 = read_u8(r);
    uint8_t b2 = read_u8(r);
    uint8_t b1 = read_u8(r);
    uint8_t b0 = read_u8(r);
    return ((uint32_t)b3 << 24) | ((uint32_t)b2 << 16) | ((uint32_t)b1 << 8) | (uint32_t)b0;
}

static int32_t read_b_i32(DmReader* r) {
    return (int32_t)read_b_u32(r);
}

static void read_bytes(DmReader* r, uint8_t* dst, size_t count) {
    for (size_t i = 0; i < count; i++)
        dst[i] = read_u8(r);
}

///////////////////////////////////////////////////////////////////////////////////////////////////////////////////////
// GetPeriod — matches C# exactly
///////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

static uint16_t get_period(uint16_t note, int16_t transpose, uint16_t fine_tune) {
    int index = PERIOD_START_OFFSET + (int)note + (int)transpose + (int)fine_tune * 64;
    if (index < 0)
        return 0;
    if (index >= DM_PERIODS_COUNT)
        return 0;
    return dm_periods[index];
}

///////////////////////////////////////////////////////////////////////////////////////////////////////////////////////
// Sequence access helpers
// Sequences are stored as [4 * seq_len], layout: for each position j, channels k=0..3 at [k * seq_len + j]
// C# layout: sequences[k, j] → we store as [j * 4 + k] for cache locality matching C# iteration order
///////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

// Access: sequence[channel, position]
static DmSequence* seq_get(DmSequence* sequences, uint32_t seq_len, int channel, int position) {
    return &sequences[channel * seq_len + position];
}

///////////////////////////////////////////////////////////////////////////////////////////////////////////////////////
// Instrument effect handlers — 1:1 from C#
///////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

static void do_inst_effect_filter(int8_t* waveform_data) {
    for (int i = 0; i < 127; i++)
        waveform_data[i] = (int8_t)((waveform_data[i] + waveform_data[i + 1]) / 2);
}

static void do_inst_effect_mixing(int8_t* waveform_data, DmInstrument* instr, int8_t** waveforms) {
    int8_t* source1_data = waveforms[instr->source_wave1];
    int8_t* source2_data = waveforms[instr->source_wave2];

    int index = instr->effect_index;

    instr->effect_index++;
    instr->effect_index &= 0x7f;

    for (int i = 0; i < (int)instr->loop_length; i++) {
        waveform_data[i] = (int8_t)((source1_data[i] + source2_data[index]) / 2);

        index++;
        index &= 0x7f;
    }
}

static void do_inst_effect_scr_left(int8_t* waveform_data) {
    int8_t first = waveform_data[0];

    for (int i = 0; i < 127; i++)
        waveform_data[i] = waveform_data[i + 1];

    waveform_data[127] = first;
}

static void do_inst_effect_scr_right(int8_t* waveform_data) {
    int8_t last = waveform_data[127];

    for (int i = 126; i >= 0; i--)
        waveform_data[i + 1] = waveform_data[i];

    waveform_data[0] = last;
}

static void do_inst_effect_upsampling(int8_t* waveform_data) {
    int source_index = 0;
    int dest_index = 0;

    for (int i = 0; i < 64; i++) {
        waveform_data[dest_index++] = waveform_data[source_index];
        source_index += 2;
    }

    source_index = 0;

    for (int i = 0; i < 64; i++)
        waveform_data[dest_index++] = waveform_data[source_index++];
}

static void do_inst_effect_downsampling(int8_t* waveform_data) {
    int source_index = 64;
    int dest_index = 128;

    for (int i = 0; i < 64; i++) {
        waveform_data[--dest_index] = waveform_data[--source_index];
        waveform_data[--dest_index] = waveform_data[source_index];
    }
}

static void do_inst_effect_negate(int8_t* waveform_data, DmInstrument* instr) {
    int index = instr->effect_index;
    waveform_data[index] = (int8_t)-waveform_data[index];

    instr->effect_index++;
    if (instr->effect_index >= instr->loop_length)
        instr->effect_index = 0;
}

static void do_inst_effect_mad_mix1(int8_t* waveform_data, DmInstrument* instr, int8_t** waveforms) {
    instr->effect_index++;
    instr->effect_index &= 0x7f;

    int8_t* source2_data = waveforms[instr->source_wave2];

    int8_t increment = source2_data[instr->effect_index];
    int8_t add = 3;

    for (int i = 0; i < (int)instr->loop_length; i++) {
        waveform_data[i] += add;
        add += increment;
    }
}

static void do_inst_effect_addition(int8_t* waveform_data, DmInstrument* instr, int8_t** waveforms) {
    int8_t* source2_data = waveforms[instr->source_wave2];

    for (int i = 0; i < (int)instr->loop_length; i++)
        waveform_data[i] = (int8_t)(source2_data[i] + waveform_data[i]);
}

static void do_inst_effect_filter2(int8_t* waveform_data) {
    for (int i = 0; i < 126; i++)
        waveform_data[i + 1] = (int8_t)((waveform_data[i] * 3 + waveform_data[i + 2]) / 4);
}

static void do_inst_effect_morphing(int8_t* waveform_data, DmInstrument* instr, int8_t** waveforms) {
    int8_t* source1_data = waveforms[instr->source_wave1];
    int8_t* source2_data = waveforms[instr->source_wave2];

    instr->effect_index++;
    instr->effect_index &= 0x7f;

    int mul1, mul2;

    if (instr->effect_index < 64) {
        mul1 = instr->effect_index;
        mul2 = (instr->effect_index ^ 0xff) & 0x3f;
    } else {
        mul1 = 127 - instr->effect_index;
        mul2 = (mul1 ^ 0xff) & 0x3f;
    }

    for (int i = 0; i < (int)instr->loop_length; i++)
        waveform_data[i] = (int8_t)((source1_data[i] * mul1 + source2_data[i] * mul2) / 64);
}

static void do_inst_effect_morph_f(int8_t* waveform_data, DmInstrument* instr, int8_t** waveforms) {
    int8_t* source1_data = waveforms[instr->source_wave1];
    int8_t* source2_data = waveforms[instr->source_wave2];

    instr->effect_index++;
    instr->effect_index &= 0x1f;

    int mul1, mul2;

    if (instr->effect_index < 16) {
        mul1 = instr->effect_index;
        mul2 = (instr->effect_index ^ 0xff) & 0x0f;
    } else {
        mul1 = 31 - instr->effect_index;
        mul2 = (mul1 ^ 0xff) & 0x0f;
    }

    for (int i = 0; i < (int)instr->loop_length; i++)
        waveform_data[i] = (int8_t)((source1_data[i] * mul1 + source2_data[i] * mul2) / 16);
}

static void do_inst_effect_filter3(int8_t* waveform_data) {
    for (int i = 0; i < 126; i++)
        waveform_data[i + 1] = (int8_t)((waveform_data[i] + waveform_data[i + 2]) / 2);
}

static void do_inst_effect_polygate(int8_t* waveform_data, DmInstrument* instr) {
    int index = instr->effect_index;
    waveform_data[index] = (int8_t)-waveform_data[index];

    index = (index + instr->source_wave2) & (instr->loop_length - 1);
    waveform_data[index] = (int8_t)-waveform_data[index];

    instr->effect_index++;
    if (instr->effect_index >= instr->loop_length)
        instr->effect_index = 0;
}

static void do_inst_effect_colgate(int8_t* waveform_data, DmInstrument* instr) {
    do_inst_effect_filter(waveform_data);

    instr->effect_index++;
    if (instr->effect_index == instr->source_wave2) {
        instr->effect_index = 0;
        do_inst_effect_upsampling(waveform_data);
    }
}

///////////////////////////////////////////////////////////////////////////////////////////////////////////////////////
// IChannel mapping — direct channel state mutations
///////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

// PlaySample: retrigger with new sample data
static void channel_play_sample(DmChannel* ch, const int8_t* data, uint32_t start_offset, uint32_t length) {
    ch->sample_data = data;
    ch->sample_offset = start_offset;
    ch->sample_length = start_offset + length;
    ch->active = true;
    ch->position_fp = (uint64_t)start_offset << SAMPLE_FRAC_BITS;
    ch->has_loop = false;
    ch->loop_start = 0;
    ch->loop_length = 0;
    ch->pending_set = false;
}

// SetSample (deferred — no retrigger, used for NoDma effect)
static void channel_set_sample(DmChannel* ch, const int8_t* data, uint32_t start_offset, uint32_t length) {
    ch->pending_sample_data = data;
    ch->pending_sample_offset = start_offset;
    ch->pending_sample_length = length;
    ch->pending_set = true;
}

// SetLoop
static void channel_set_loop(DmChannel* ch, const int8_t* data, uint32_t start_offset, uint32_t length) {
    if (data != nullptr) {
        ch->sample_data = data;
    }
    ch->loop_start = start_offset;
    ch->loop_length = length;
    ch->has_loop = true;
    // Update sample_length to include loop region
    if (ch->sample_length < start_offset + length)
        ch->sample_length = start_offset + length;
}

// SetLoop without changing sample data pointer
static void channel_set_loop_no_data(DmChannel* ch, uint32_t start_offset, uint32_t length) {
    ch->loop_start = start_offset;
    ch->loop_length = length;
    ch->has_loop = true;
    if (ch->sample_length < start_offset + length)
        ch->sample_length = start_offset + length;
}

static void channel_set_amiga_volume(DmChannel* ch, uint16_t vol) {
    if (vol > 64) vol = 64;
    ch->volume = vol;
}

static void channel_set_amiga_period(DmChannel* ch, uint32_t period) {
    ch->period = period;
}

///////////////////////////////////////////////////////////////////////////////////////////////////////////////////////
// ChangeSpeed — matches C#
///////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

static void change_speed(DmModule* m, uint16_t new_speed) {
    if (new_speed != m->last_shown_speed) {
        m->last_shown_speed = new_speed;
        m->current_speed = new_speed;
    }
}

///////////////////////////////////////////////////////////////////////////////////////////////////////////////////////
// InitializeSound — matches C# exactly
///////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

static void initialize_sound(DmModule* m, int song_number) {
    m->sub_song_number = song_number;

    // a module with only empty sequences (a one-instrument preview build) has no playable sub-song;
    // the preview still drives sub-song 0's speed
    int real_sub_song = song_number < m->sub_song_count ? m->sub_song_mapping[song_number] : 0;
    m->current_sub_song = &m->sub_songs[real_sub_song];

    m->speed = m->current_sub_song->song_speed;
    m->current_speed = (uint16_t)(((m->current_sub_song->song_speed & 0x0f) << 4) | (m->current_sub_song->song_speed & 0x0f));
    m->new_pattern = true;
    m->new_row = true;
    m->current_position = 0;
    m->play_pos = -1;
    m->play_row = -1;
    m->song_length = m->current_sub_song->number_of_sequences;
    m->current_row = 0;
    m->pattern_length = 64;

    m->last_shown_speed = m->current_speed;

    memset(m->voice_info, 0, sizeof(m->voice_info));

    m->current_sequence = m->sub_song_sequences[real_sub_song];
    m->current_sequence_len = m->sub_song_sequence_length[real_sub_song];

    if (m->module_type == DM_TYPE_DIGITAL_MUGICIAN2) {
        m->current_sequence2 = m->sub_song_sequences[real_sub_song + 1];
        m->current_sequence2_len = m->sub_song_sequence_length[real_sub_song + 1];
    } else {
        m->current_sequence2 = nullptr;
        m->current_sequence2_len = 0;
    }

    memset(m->ch_tab, 0, sizeof(m->ch_tab));
    m->ch_tab_index = 0;

    m->end_reached = false;
    m->has_ended = false;

    // Reset channels
    for (int i = 0; i < m->number_of_channels; i++) {
        memset(&m->channels[i], 0, sizeof(DmChannel));
        m->channels[i].volume = 0;
    }

    // Compute ticks per frame: Amiga PAL VBL rate = 50 Hz
    m->ticks_per_frame = m->sample_rate / 50.0f;
    m->tick_accumulator = m->ticks_per_frame; // trigger immediately on first render
}

///////////////////////////////////////////////////////////////////////////////////////////////////////////////////////
// PlayNote — matches C# exactly
///////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

static void play_note(DmModule* m, int channel_number) {
    DmVoiceInfo* vi = &m->voice_info[channel_number];
    DmChannel* ch = &m->channels[channel_number];

    if (m->new_pattern) {
        DmSequence* sequence;

        if ((m->module_type == DM_TYPE_DIGITAL_MUGICIAN) || (channel_number < 3))
            sequence = seq_get(m->current_sequence, m->current_sequence_len, channel_number, m->current_position);
        else
            sequence = seq_get(m->current_sequence2, m->current_sequence2_len, channel_number - 3, m->current_position);

        vi->track = sequence->track_number;
        vi->transpose = sequence->transpose;
    }

    if (m->new_row) {
        DmTrack* track = &m->tracks[vi->track];
        DmTrackRow* row = &track->rows[m->current_row];

        if (row->note != 0) {
            if (row->effect != ((int)DM_EFFECT_NO_WANDER + 62)) {
                vi->last_note = row->note;

                if (row->instrument != 0)
                    vi->last_instrument = (uint16_t)(row->instrument - 1);
            }

            vi->last_instrument &= 0x3f;
            vi->last_effect = row->effect < 64 ? DM_EFFECT_PITCH_BEND : (DmEffect)(row->effect - 62);
            vi->last_effect_param = row->effect_param;

            if (vi->last_instrument < m->number_of_instruments) {
                DmInstrument* instr = &m->instruments[vi->last_instrument];
                vi->fine_tune = instr->finetune;

                if (vi->last_effect == DM_EFFECT_NO_WANDER) {
                    vi->pitch_bend_end_note = row->note;
                    vi->pitch_bend_end_period = get_period(vi->pitch_bend_end_note, vi->transpose, vi->fine_tune);
                } else {
                    vi->pitch_bend_end_note = row->effect;

                    if (vi->last_effect == DM_EFFECT_PITCH_BEND)
                        vi->pitch_bend_end_period = get_period(vi->pitch_bend_end_note, vi->transpose, vi->fine_tune);
                }

                if (vi->last_effect == DM_EFFECT_ARPEGGIO)
                    instr->arpeggio_number = (uint8_t)(vi->last_effect_param & 7);

                uint8_t waveform = instr->waveform_number;

                if (vi->last_effect != DM_EFFECT_NO_WANDER) {
                    if (waveform >= 32) {
                        DmSample* sample = &m->samples[waveform - 32];

                        channel_play_sample(ch, sample->sample_data, sample->start_offset, sample->end_offset - sample->start_offset);

                        if (sample->loop_start >= 0)
                            channel_set_loop_no_data(ch, (uint32_t)sample->loop_start, sample->end_offset - (uint32_t)sample->loop_start);
                    } else {
                        int8_t* waveform_data = m->waveforms[waveform];

                        if (vi->last_effect != DM_EFFECT_NO_DMA)
                            channel_play_sample(ch, waveform_data, 0, instr->loop_length);
                        else
                            channel_set_sample(ch, waveform_data, 0, instr->loop_length);

                        channel_set_loop(ch, waveform_data, 0, instr->loop_length);

                        if (m->module_type == DM_TYPE_DIGITAL_MUGICIAN) {
                            if ((instr->effect != DM_INST_EFFECT_NONE) && (vi->last_effect != DM_EFFECT_NO_INSTRUMENT_EFFECT) && (vi->last_effect != DM_EFFECT_NO_INSTRUMENT_EFFECT_AND_VOLUME)) {
                                int8_t* source = m->waveforms[instr->source_wave1];
                                memcpy(waveform_data, source, 128);

                                instr->effect_index = 0;
                                vi->instrument_effect_speed = instr->effect_speed;
                            }
                        }
                    }
                }

                if ((vi->last_effect != DM_EFFECT_NO_INSTRUMENT_VOLUME) && (vi->last_effect != DM_EFFECT_NO_INSTRUMENT_EFFECT_AND_VOLUME) && (vi->last_effect != DM_EFFECT_NO_WANDER)) {
                    vi->volume_speed_counter = 1;
                    vi->volume_index = 0;
                }

                vi->current_pitch_bend_period = 0;
                vi->instrument_delay = instr->delay;
                vi->pitch_index = 0;
                vi->arpeggio_index = 0;
            }
        }
    }

    switch (vi->last_effect) {
        case DM_EFFECT_PATTERN_LENGTH: {
            if ((vi->last_effect_param != 0) && (vi->last_effect_param <= 64))
                m->pattern_length = vi->last_effect_param;
            break;
        }

        case DM_EFFECT_SONG_SPEED: {
            uint8_t parm = (uint8_t)(vi->last_effect_param & 0x0f);
            uint8_t spd = (uint8_t)(((parm << 4) | parm));

            if ((parm != 0) && (parm <= 15))
                change_speed(m, spd);

            break;
        }

        case DM_EFFECT_FILTER_ON: {
            m->amiga_filter = true;
            break;
        }

        case DM_EFFECT_FILTER_OFF: {
            m->amiga_filter = false;
            break;
        }

        case DM_EFFECT_SHUFFLE: {
            vi->last_effect = DM_EFFECT_NONE;

            if (((vi->last_effect_param & 0x0f) != 0) && ((vi->last_effect_param & 0xf0) != 0))
                change_speed(m, vi->last_effect_param);

            break;
        }

        default:
            break;
    }
}

///////////////////////////////////////////////////////////////////////////////////////////////////////////////////////
// DoEffects — matches C# exactly
///////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

static void do_effects(DmModule* m, int channel_number) {
    DmVoiceInfo* vi = &m->voice_info[channel_number];
    DmChannel* ch = &m->channels[channel_number];

    if (vi->last_effect == DM_EFFECT_SWITCH_FILTER)
        m->amiga_filter = !m->amiga_filter;

    if (vi->last_instrument < m->number_of_instruments) {
        DmInstrument* instr = &m->instruments[vi->last_instrument];

        if ((instr->effect != DM_INST_EFFECT_NONE) && (instr->waveform_number < 32)) {
            uint8_t instr_num = (uint8_t)(vi->last_instrument + 1);

            if ((m->ch_tab[0] != instr_num) && (m->ch_tab[1] != instr_num) && (m->ch_tab[2] != instr_num) && (m->ch_tab[3] != instr_num)) {
                m->ch_tab[m->ch_tab_index++] = instr_num;

                if (vi->instrument_effect_speed == 0) {
                    vi->instrument_effect_speed = instr->effect_speed;

                    int8_t* waveform_data = m->waveforms[instr->waveform_number];

                    switch (instr->effect) {
                        case DM_INST_EFFECT_FILTER:
                            do_inst_effect_filter(waveform_data);
                            break;
                        case DM_INST_EFFECT_MIXING:
                            do_inst_effect_mixing(waveform_data, instr, m->waveforms);
                            break;
                        case DM_INST_EFFECT_SCR_LEFT:
                            do_inst_effect_scr_left(waveform_data);
                            break;
                        case DM_INST_EFFECT_SCR_RIGHT:
                            do_inst_effect_scr_right(waveform_data);
                            break;
                        case DM_INST_EFFECT_UPSAMPLE:
                            do_inst_effect_upsampling(waveform_data);
                            break;
                        case DM_INST_EFFECT_DOWNSAMPLE:
                            do_inst_effect_downsampling(waveform_data);
                            break;
                        case DM_INST_EFFECT_NEGATE:
                            do_inst_effect_negate(waveform_data, instr);
                            break;
                        case DM_INST_EFFECT_MAD_MIX1:
                            do_inst_effect_mad_mix1(waveform_data, instr, m->waveforms);
                            break;
                        case DM_INST_EFFECT_ADDITION:
                            do_inst_effect_addition(waveform_data, instr, m->waveforms);
                            break;
                        case DM_INST_EFFECT_FILTER2:
                            do_inst_effect_filter2(waveform_data);
                            break;
                        case DM_INST_EFFECT_MORPHING:
                            do_inst_effect_morphing(waveform_data, instr, m->waveforms);
                            break;
                        case DM_INST_EFFECT_MORPH_F:
                            do_inst_effect_morph_f(waveform_data, instr, m->waveforms);
                            break;
                        case DM_INST_EFFECT_FILTER3:
                            do_inst_effect_filter3(waveform_data);
                            break;
                        case DM_INST_EFFECT_POLYGATE:
                            do_inst_effect_polygate(waveform_data, instr);
                            break;
                        case DM_INST_EFFECT_COLGATE:
                            do_inst_effect_colgate(waveform_data, instr);
                            break;
                        default:
                            break;
                    }
                } else {
                    vi->instrument_effect_speed--;
                }
            }
        }

        if (vi->volume_speed_counter != 0) {
            vi->volume_speed_counter--;

            if (vi->volume_speed_counter == 0) {
                vi->volume_speed_counter = instr->volume_speed;
                vi->volume_index++;
                vi->volume_index &= 0x7f;

                if ((vi->volume_index == 0) && !instr->volume_loop)
                    vi->volume_speed_counter = 0;
                else {
                    // C# code: int volume = -(sbyte)(waveforms[instr.Volume][voiceInfo.VolumeIndex] + 0x81);
                    // volume = (volume & 0xff) / 4;
                    int8_t raw = m->waveforms[instr->volume][vi->volume_index];
                    int volume = -((int8_t)((uint8_t)raw + 0x81));
                    volume = (volume & 0xff) / 4;
                    if (instr->has_level) volume = instr->level;

                    channel_set_amiga_volume(ch, (uint16_t)volume);
                }
            }
        }

        int note = vi->last_note;

        // The Arpeggio track effect can choose another row: that one plays as the song has it.
        bool own_arpeggio = instr->own_arpeggio != 0 && instr->own_arpeggio - 1 == instr->arpeggio_number;
        if (own_arpeggio || instr->arpeggio_number != 0) {
            note += own_arpeggio ? instr->arpeggio_steps[vi->arpeggio_index & 7] : m->arpeggios[instr->arpeggio_number][vi->arpeggio_index];

            vi->arpeggio_index++;
            vi->arpeggio_index &= 0x1f;
        }

        uint16_t period = get_period((uint16_t)note, vi->transpose, vi->fine_tune);
        vi->note_period = period;

        if ((vi->last_effect == DM_EFFECT_NO_WANDER) || (vi->last_effect == DM_EFFECT_PITCH_BEND)) {
            int period_increment = -(int8_t)vi->last_effect_param;

            vi->current_pitch_bend_period = (int16_t)(vi->current_pitch_bend_period + period_increment);
            vi->note_period = (uint16_t)(vi->note_period + vi->current_pitch_bend_period);

            if (vi->last_effect_param != 0) {
                if (period_increment < 0) {
                    if (vi->note_period <= vi->pitch_bend_end_period) {
                        vi->current_pitch_bend_period = (int16_t)(vi->pitch_bend_end_period - period);
                        vi->last_effect_param = 0;
                    }
                } else {
                    if (vi->note_period >= vi->pitch_bend_end_period) {
                        vi->current_pitch_bend_period = (int16_t)(vi->pitch_bend_end_period - period);
                        vi->last_effect_param = 0;
                    }
                }
            }
        }

        if (instr->pitch != 0) {
            if (vi->instrument_delay == 0) {
                int8_t pitch_waveform_data = m->waveforms[instr->pitch][vi->pitch_index];

                vi->pitch_index++;
                vi->pitch_index &= 0x7f;

                if (vi->pitch_index == 0)
                    vi->pitch_index = instr->pitch_loop;

                vi->note_period = (uint16_t)(vi->note_period - pitch_waveform_data);
            } else {
                vi->instrument_delay--;
            }
        }

        channel_set_amiga_period(ch, vi->note_period);
    }
}

///////////////////////////////////////////////////////////////////////////////////////////////////////////////////////
// PlayIt — matches C# exactly
///////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

static void play_it(DmModule* m) {
    if (m->preview_done)
        return;
    m->ch_tab[0] = 0x80;
    m->ch_tab[1] = 0x80;
    m->ch_tab[2] = 0x80;
    m->ch_tab[3] = 0x80;
    m->ch_tab_index = 0;

    if (m->new_row && !m->preview) {
        m->play_pos = (int)m->current_position;
        m->play_row = (int)m->current_row;
    }

    for (int i = 0; i < m->number_of_channels; i++)
        play_note(m, i);

    for (int i = 0; i < m->number_of_channels; i++)
        do_effects(m, i);

    m->new_pattern = false;
    m->new_row = false;

    m->speed--;
    if (m->speed == 0) {
        m->speed = (uint16_t)((m->current_speed) & 0x0f);
        change_speed(m, (uint16_t)(((m->current_speed & 0x0f) << 4) | ((m->current_speed & 0xf0) >> 4)));

        m->new_row = true;

        m->current_row++;
        if ((m->current_row == 64) || (m->current_row == m->pattern_length)) {
            m->current_row = 0;
            m->new_pattern = true;

            m->current_position++;
            if (m->preview && m->current_position == m->song_length) {
                // the one-note song ends with its pattern: it does not restart the note
                m->preview_done = true;
                for (int i = 0; i < m->number_of_channels; i++) m->channels[i].active = false;
                return;
            }
            if (m->current_position == m->song_length) {
                if (m->current_sub_song->loop_song)
                    m->current_position = m->current_sub_song->loop_position;
                else
                    initialize_sound(m, m->sub_song_number);

                m->end_reached = true;
                m->has_ended = true;
            }
        }
    }
}

///////////////////////////////////////////////////////////////////////////////////////////////////////////////////////
// Loading — matches C# Load() exactly
///////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

static bool load_module(DmModule* m, const uint8_t* data, size_t size) {
    DmReader reader;
    reader_init(&reader, data, size);

    // Skip identifier (24 bytes) — already validated
    reader_skip(&reader, 24);

    // Read header
    bool arpeggios_enabled = read_b_u16(&reader) != 0;
    m->number_of_tracks = read_b_u16(&reader);

    for (int i = 0; i < 8; i++)
        m->sub_song_sequence_length[i] = read_b_u32(&reader);

    m->number_of_instruments = read_b_u32(&reader);
    m->number_of_waveforms = read_b_u32(&reader);
    m->number_of_samples = read_b_u32(&reader);
    uint32_t samples_size = read_b_u32(&reader);

    if (reader_eof(&reader))
        return false;

    // Read sub-song information
    for (int i = 0; i < 8; i++) {
        DmSubSong* ss = &m->sub_songs[i];

        ss->loop_song = read_u8(&reader) != 0;
        ss->loop_position = read_u8(&reader);
        ss->song_speed = read_u8(&reader);
        ss->number_of_sequences = read_u8(&reader);

        uint8_t buf[12];
        read_bytes(&reader, buf, 12);
        memcpy(ss->name, buf, 12);
        ss->name[12] = '\0';
    }

    if (reader_eof(&reader))
        return false;

    // Read sequences
    for (int i = 0; i < 8; i++) {
        uint32_t seq_len = m->sub_song_sequence_length[i];
        DmSequence* sequences = (DmSequence*)calloc(4 * seq_len, sizeof(DmSequence));
        if (!sequences && seq_len > 0)
            return false;

        for (uint32_t j = 0; j < seq_len; j++) {
            for (int k = 0; k < 4; k++) {
                DmSequence* seq = &sequences[k * seq_len + j];
                seq->track_number = read_u8(&reader);
                seq->transpose = read_i8(&reader);
            }
        }

        m->sub_song_sequences[i] = sequences;
    }

    if (reader_eof(&reader))
        return false;

    // Read instruments
    m->instruments = (DmInstrument*)calloc(m->number_of_instruments, sizeof(DmInstrument));
    if (!m->instruments && m->number_of_instruments > 0)
        return false;

    m->instrument_to_sample_info_mapping = (int16_t*)calloc(m->number_of_instruments, sizeof(int16_t));
    if (!m->instrument_to_sample_info_mapping && m->number_of_instruments > 0)
        return false;

    // Track which sample waveform numbers have been seen (for dedup like C#)
    // Use a simple linear scan like the C# Dictionary for small counts
    uint32_t* samples_taken_keys = (uint32_t*)calloc(m->number_of_instruments, sizeof(uint32_t));
    int16_t* samples_taken_vals = (int16_t*)calloc(m->number_of_instruments, sizeof(int16_t));
    int samples_taken_count = 0;

    int16_t sample_info_index = 0;

    for (uint32_t i = 0; i < m->number_of_instruments; i++) {
        DmInstrument* inst = &m->instruments[i];

        inst->waveform_number = read_u8(&reader);
        inst->loop_length = (uint16_t)(read_u8(&reader) * 2);
        inst->volume = read_u8(&reader);
        inst->volume_speed = read_u8(&reader);
        inst->arpeggio_number = read_u8(&reader);
        inst->pitch = read_u8(&reader);
        inst->effect_index = read_u8(&reader);
        inst->delay = read_u8(&reader);
        inst->finetune = read_u8(&reader);
        inst->pitch_loop = read_u8(&reader);
        inst->pitch_speed = read_u8(&reader);
        inst->effect = (DmInstrumentEffect)read_u8(&reader);
        inst->source_wave1 = read_u8(&reader);
        inst->source_wave2 = read_u8(&reader);
        inst->effect_speed = read_u8(&reader);
        inst->volume_loop = read_u8(&reader) != 0;

        if (reader_eof(&reader)) {
            free(samples_taken_keys);
            free(samples_taken_vals);
            return false;
        }

        if (inst->waveform_number < 32) {
            m->instrument_to_sample_info_mapping[i] = sample_info_index++;
        } else {
            // Check if this sample waveform number was already seen
            bool found = false;
            for (int s = 0; s < samples_taken_count; s++) {
                if (samples_taken_keys[s] == inst->waveform_number) {
                    m->instrument_to_sample_info_mapping[i] = samples_taken_vals[s];
                    found = true;
                    break;
                }
            }
            if (!found) {
                samples_taken_keys[samples_taken_count] = inst->waveform_number;
                samples_taken_vals[samples_taken_count] = sample_info_index;
                samples_taken_count++;
                m->instrument_to_sample_info_mapping[i] = sample_info_index++;
            }
        }
    }

    free(samples_taken_keys);
    free(samples_taken_vals);

    // Read waveforms
    m->waveforms = (int8_t**)calloc(m->number_of_waveforms, sizeof(int8_t*));
    if (!m->waveforms && m->number_of_waveforms > 0)
        return false;

    for (uint32_t i = 0; i < m->number_of_waveforms; i++) {
        m->waveforms[i] = (int8_t*)calloc(128, sizeof(int8_t));
        if (!m->waveforms[i])
            return false;

        for (int j = 0; j < 128; j++)
            m->waveforms[i][j] = read_i8(&reader);

        if (reader_eof(&reader))
            return false;
    }

    // Read sample information
    m->samples = (DmSample*)calloc(m->number_of_samples, sizeof(DmSample));
    if (!m->samples && m->number_of_samples > 0)
        return false;

    for (uint32_t i = 0; i < m->number_of_samples; i++) {
        DmSample* sample = &m->samples[i];

        sample->start_offset = read_b_u32(&reader);
        sample->end_offset = read_b_u32(&reader);
        sample->loop_start = read_b_i32(&reader);

        if (reader_eof(&reader))
            return false;

        reader_skip(&reader, 20); // skip 20 bytes
    }

    // Read tracks
    m->tracks = (DmTrack*)calloc(m->number_of_tracks, sizeof(DmTrack));
    if (!m->tracks && m->number_of_tracks > 0)
        return false;

    for (uint32_t i = 0; i < m->number_of_tracks; i++) {
        DmTrack* track = &m->tracks[i];

        for (int j = 0; j < 64; j++) {
            DmTrackRow* row = &track->rows[j];

            row->note = read_u8(&reader);
            row->instrument = read_u8(&reader);
            row->effect = read_u8(&reader);
            row->effect_param = read_u8(&reader);
        }

        if (reader_eof(&reader))
            return false;
    }

    // Read sample data and fix-up information
    size_t sample_start_offset = reader.pos;

    for (uint32_t i = 0; i < m->number_of_samples; i++) {
        DmSample* sample = &m->samples[i];

        int length = (int)(sample->end_offset - sample->start_offset);
        if (length <= 0) {
            sample->sample_data = nullptr;
            sample->start_offset = 0;
            sample->end_offset = 0;
            sample->loop_start = -1;
            continue;
        }

        sample->sample_data = (int8_t*)calloc(length, sizeof(int8_t));
        if (!sample->sample_data)
            return false;

        size_t read_pos = sample_start_offset + sample->start_offset;
        if (read_pos + (size_t)length > size)
            return false;

        memcpy(sample->sample_data, data + read_pos, length);

        if (sample->loop_start != 0)
            sample->loop_start = (int32_t)(sample->loop_start - (int32_t)sample->start_offset);
        else
            sample->loop_start = -1;

        sample->start_offset = 0;
        sample->end_offset = (uint32_t)length;
    }

    // Read arpeggios
    memset(m->arpeggios, 0, sizeof(m->arpeggios));

    if (arpeggios_enabled) {
        size_t arp_offset = sample_start_offset + samples_size;
        reader_seek(&reader, arp_offset);

        for (int i = 0; i < 8; i++) {
            for (int j = 0; j < 32; j++)
                m->arpeggios[i][j] = read_u8(&reader);

            if (reader_eof(&reader))
                return false;
        }
    }

    return true;
}

///////////////////////////////////////////////////////////////////////////////////////////////////////////////////////
// InitPlayer — find playable sub-songs (matches C# exactly)
///////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

static bool init_player(DmModule* m) {
    m->number_of_channels = (m->module_type == DM_TYPE_DIGITAL_MUGICIAN) ? 4 : 7;

    int increment = (m->module_type == DM_TYPE_DIGITAL_MUGICIAN) ? 1 : 2;

    // Count playable sub-songs first
    int count = 0;
    for (int i = 0; i < 8; i += increment) {
        if (m->sub_song_sequence_length[i] == m->sub_songs[i].number_of_sequences) {
            DmSequence* sequences = m->sub_song_sequences[i];
            uint32_t seq_len = m->sub_song_sequence_length[i];

            for (uint32_t j = 0; j < seq_len; j++) {
                for (int k = 0; k < 4; k++) {
                    DmSequence* seq = &sequences[k * seq_len + j];
                    if ((seq->track_number != 0) || (seq->transpose != 0)) {
                        count++;
                        goto next_song_count;
                    }
                }
            }
            next_song_count:;
        }
    }

    m->sub_song_count = count;
    m->sub_song_mapping = (int*)calloc(count, sizeof(int));
    if (!m->sub_song_mapping && count > 0)
        return false;

    // Fill mapping
    int idx = 0;
    for (int i = 0; i < 8; i += increment) {
        if (m->sub_song_sequence_length[i] == m->sub_songs[i].number_of_sequences) {
            DmSequence* sequences = m->sub_song_sequences[i];
            uint32_t seq_len = m->sub_song_sequence_length[i];

            for (uint32_t j = 0; j < seq_len; j++) {
                for (int k = 0; k < 4; k++) {
                    DmSequence* seq = &sequences[k * seq_len + j];
                    if ((seq->track_number != 0) || (seq->transpose != 0)) {
                        m->sub_song_mapping[idx++] = i;
                        goto next_song_fill;
                    }
                }
            }
            next_song_fill:;
        }
    }

    return true;
}

///////////////////////////////////////////////////////////////////////////////////////////////////////////////////////
// Mixer — Amiga 4-channel (3546895.0 clock, 0,3=left 1,2=right)
///////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

#define AMIGA_CLOCK 3546895.0

size_t dm_render(DmModule* module, float* interleaved_stereo, size_t frames) {
    if (!module || !interleaved_stereo || frames == 0)
        return 0;

    float* out = interleaved_stereo;
    size_t frames_written = 0;

    for (size_t f = 0; f < frames; f++) {
        // Accumulate ticks
        module->tick_accumulator += 1.0f;

        if (module->tick_accumulator >= module->ticks_per_frame) {
            module->tick_accumulator -= module->ticks_per_frame;
            play_it(module);
        }

        float left = 0.0f;
        float right = 0.0f;

        // Always mix 4 hardware channels (for DMU2, channels 4-6 are mixed into the 4 Amiga channels
        // by NostalgicPlayer's virtual channel system; here we mix all active channels with Amiga panning)
        for (int ch_idx = 0; ch_idx < module->number_of_channels; ch_idx++) {
            DmChannel* c = &module->channels[ch_idx];

            if (!c->active || c->muted || c->period == 0 || c->sample_data == nullptr)
                continue;

            // Handle pending sample change (SetSample / deferred)
            if (c->pending_set) {
                // Check if at end or loop point — apply pending
                uint32_t pos = (uint32_t)(c->position_fp >> SAMPLE_FRAC_BITS);
                if (pos >= c->sample_length || !c->active) {
                    c->sample_data = c->pending_sample_data;
                    c->sample_offset = c->pending_sample_offset;
                    c->sample_length = c->pending_sample_offset + c->pending_sample_length;
                    c->position_fp = (uint64_t)c->pending_sample_offset << SAMPLE_FRAC_BITS;
                    c->pending_set = false;
                    c->active = true;
                }
            }

            // Calculate step from period
            double step = AMIGA_CLOCK / ((double)c->period * (double)module->sample_rate);

            // Get current integer position
            uint32_t pos = (uint32_t)(c->position_fp >> SAMPLE_FRAC_BITS);

            // Read sample
            float sample = 0.0f;
            if (pos < c->sample_length && c->sample_data != nullptr)
                sample = (float)c->sample_data[pos] / 128.0f;

            // Apply volume (0-64 -> 0.0-1.0)
            sample *= (float)c->volume / 64.0f;

            // Panning for DMU1: standard Amiga 0,3=left 1,2=right
            // For DMU2: channels 0,3,4,5,6=left; 1,2=right (matches C# SetPanning)
            if (module->module_type == DM_TYPE_DIGITAL_MUGICIAN) {
                if (ch_idx == 0 || ch_idx == 3)
                    left += sample;
                else
                    right += sample;
            } else {
                // DMU2 panning from C#:
                // ch0=Left, ch1=Right, ch2=Right, ch3=Left, ch4=Left, ch5=Left, ch6=Left
                if (ch_idx == 1 || ch_idx == 2)
                    right += sample;
                else
                    left += sample;
            }

            // Advance position
            c->position_fp += (uint64_t)(step * (double)(1 << SAMPLE_FRAC_BITS));
            uint32_t new_pos = (uint32_t)(c->position_fp >> SAMPLE_FRAC_BITS);

            // Handle loop / end
            if (new_pos >= c->sample_length) {
                if (c->has_loop && c->loop_length > 0) {
                    // Wrap to loop
                    while (new_pos >= c->sample_length) {
                        uint32_t overshoot = new_pos - c->sample_length;
                        new_pos = c->loop_start + overshoot;
                        c->sample_offset = c->loop_start;
                        c->sample_length = c->loop_start + c->loop_length;

                        if (new_pos >= c->sample_length && c->loop_length > 0) {
                            uint32_t loop_offset = (new_pos - c->loop_start) % c->loop_length;
                            new_pos = c->loop_start + loop_offset;
                            break;
                        }
                    }
                    c->position_fp = ((uint64_t)new_pos << SAMPLE_FRAC_BITS) | (c->position_fp & ((1u << SAMPLE_FRAC_BITS) - 1));  // keep the fraction, or each pass plays long
                } else {
                    c->active = false;
                }
            }
        }

        // Scale output
        *out++ = left * 0.5f;
        *out++ = right * 0.5f;
        frames_written++;
    }

    return frames_written;
}

size_t dm_render_multi(DmModule* module, float* ch0, float* ch1, float* ch2, float* ch3, size_t frames) {
    if (!module || frames == 0)
        return 0;

    float* ch_out[4] = { ch0, ch1, ch2, ch3 };
    size_t frames_written = 0;

    for (size_t f = 0; f < frames; f++) {
        // Accumulate ticks
        module->tick_accumulator += 1.0f;

        if (module->tick_accumulator >= module->ticks_per_frame) {
            module->tick_accumulator -= module->ticks_per_frame;
            play_it(module);
        }

        // Always mix 4 hardware channels (for DMU2, channels 4-6 are mixed into the 4 Amiga channels
        // by NostalgicPlayer's virtual channel system; here we mix all active channels with Amiga panning)
        for (int ch_idx = 0; ch_idx < module->number_of_channels; ch_idx++) {
            DmChannel* c = &module->channels[ch_idx];
            float sample = 0.0f;

            // For channels beyond 4, skip per-channel output (DMU2 extra channels)
            if (ch_idx >= 4) {
                // Still need to advance these channels but no separate output buffer
                if (!c->active || c->muted || c->period == 0 || c->sample_data == nullptr)
                    continue;

                // Handle pending sample change
                if (c->pending_set) {
                    uint32_t pos = (uint32_t)(c->position_fp >> SAMPLE_FRAC_BITS);
                    if (pos >= c->sample_length || !c->active) {
                        c->sample_data = c->pending_sample_data;
                        c->sample_offset = c->pending_sample_offset;
                        c->sample_length = c->pending_sample_offset + c->pending_sample_length;
                        c->position_fp = (uint64_t)c->pending_sample_offset << SAMPLE_FRAC_BITS;
                        c->pending_set = false;
                        c->active = true;
                    }
                }

                double step = AMIGA_CLOCK / ((double)c->period * (double)module->sample_rate);
                c->position_fp += (uint64_t)(step * (double)(1 << SAMPLE_FRAC_BITS));
                uint32_t new_pos = (uint32_t)(c->position_fp >> SAMPLE_FRAC_BITS);

                if (new_pos >= c->sample_length) {
                    if (c->has_loop && c->loop_length > 0) {
                        while (new_pos >= c->sample_length) {
                            uint32_t overshoot = new_pos - c->sample_length;
                            new_pos = c->loop_start + overshoot;
                            c->sample_offset = c->loop_start;
                            c->sample_length = c->loop_start + c->loop_length;
                            if (new_pos >= c->sample_length && c->loop_length > 0) {
                                uint32_t loop_offset = (new_pos - c->loop_start) % c->loop_length;
                                new_pos = c->loop_start + loop_offset;
                                break;
                            }
                        }
                        c->position_fp = ((uint64_t)new_pos << SAMPLE_FRAC_BITS) | (c->position_fp & ((1u << SAMPLE_FRAC_BITS) - 1));  // keep the fraction, or each pass plays long
                    } else {
                        c->active = false;
                    }
                }
                continue;
            }

            if (!c->active || c->muted || c->period == 0 || c->sample_data == nullptr) {
                if (ch_out[ch_idx]) ch_out[ch_idx][f] = 0.0f;
                continue;
            }

            // Handle pending sample change (SetSample / deferred)
            if (c->pending_set) {
                uint32_t pos = (uint32_t)(c->position_fp >> SAMPLE_FRAC_BITS);
                if (pos >= c->sample_length || !c->active) {
                    c->sample_data = c->pending_sample_data;
                    c->sample_offset = c->pending_sample_offset;
                    c->sample_length = c->pending_sample_offset + c->pending_sample_length;
                    c->position_fp = (uint64_t)c->pending_sample_offset << SAMPLE_FRAC_BITS;
                    c->pending_set = false;
                    c->active = true;
                }
            }

            // Calculate step from period
            double step = AMIGA_CLOCK / ((double)c->period * (double)module->sample_rate);

            // Get current integer position
            uint32_t pos = (uint32_t)(c->position_fp >> SAMPLE_FRAC_BITS);

            // Read sample
            if (pos < c->sample_length && c->sample_data != nullptr)
                sample = (float)c->sample_data[pos] / 128.0f;

            // Apply volume (0-64 -> 0.0-1.0)
            sample *= (float)c->volume / 64.0f;

            // Write to per-channel buffer (with same 0.5f scaling as stereo render)
            if (ch_out[ch_idx]) ch_out[ch_idx][f] = sample * 0.5f;

            // Advance position
            c->position_fp += (uint64_t)(step * (double)(1 << SAMPLE_FRAC_BITS));
            uint32_t new_pos = (uint32_t)(c->position_fp >> SAMPLE_FRAC_BITS);

            // Handle loop / end
            if (new_pos >= c->sample_length) {
                if (c->has_loop && c->loop_length > 0) {
                    // Wrap to loop
                    while (new_pos >= c->sample_length) {
                        uint32_t overshoot = new_pos - c->sample_length;
                        new_pos = c->loop_start + overshoot;
                        c->sample_offset = c->loop_start;
                        c->sample_length = c->loop_start + c->loop_length;

                        if (new_pos >= c->sample_length && c->loop_length > 0) {
                            uint32_t loop_offset = (new_pos - c->loop_start) % c->loop_length;
                            new_pos = c->loop_start + loop_offset;
                            break;
                        }
                    }
                    c->position_fp = ((uint64_t)new_pos << SAMPLE_FRAC_BITS) | (c->position_fp & ((1u << SAMPLE_FRAC_BITS) - 1));  // keep the fraction, or each pass plays long
                } else {
                    c->active = false;
                }
            }
        }

        frames_written++;
    }

    return frames_written;
}

///////////////////////////////////////////////////////////////////////////////////////////////////////////////////////
// Public API
///////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

DmModule* dm_create(const uint8_t* data, size_t size, float sample_rate) {
    if (!data || size < 204)
        return nullptr;

    // Check identifier
    DmModuleType type = DM_TYPE_UNKNOWN;

    if (size >= 24) {
        if (memcmp(data, " MUGICIAN/SOFTEYES 1990 ", 24) == 0)
            type = DM_TYPE_DIGITAL_MUGICIAN;
        else if (memcmp(data, " MUGICIAN2/SOFTEYES 1990", 24) == 0)
            type = DM_TYPE_DIGITAL_MUGICIAN2;
    }

    if (type == DM_TYPE_UNKNOWN)
        return nullptr;

    DmModule* m = (DmModule*)calloc(1, sizeof(DmModule));
    if (!m) return nullptr;

    m->module_type = type;
    m->sample_rate = sample_rate;

    // Keep original data for export
    m->original_data = (uint8_t*)malloc(size);
    if (m->original_data) { memcpy(m->original_data, data, size); m->original_size = size; }

    if (!load_module(m, data, size)) {
        dm_destroy(m);
        return nullptr;
    }

    if (!init_player(m)) {
        dm_destroy(m);
        return nullptr;
    }

    if (m->sub_song_count > 0)
        initialize_sound(m, 0);

    return m;
}

void dm_destroy(DmModule* module) {
    if (!module) return;

    if (module->sub_song_mapping)
        free(module->sub_song_mapping);

    for (int i = 0; i < 8; i++) {
        if (module->sub_song_sequences[i])
            free(module->sub_song_sequences[i]);
    }

    if (module->tracks)
        free(module->tracks);
    free(module->preview_seq);
    free(module->preview_seq2);

    if (module->instruments)
        free(module->instruments);

    if (module->instrument_to_sample_info_mapping)
        free(module->instrument_to_sample_info_mapping);

    if (module->waveforms) {
        for (uint32_t i = 0; i < module->number_of_waveforms; i++) {
            if (module->waveforms[i])
                free(module->waveforms[i]);
        }
        free(module->waveforms);
    }

    if (module->samples) {
        for (uint32_t i = 0; i < module->number_of_samples; i++) {
            if (module->samples[i].sample_data)
                free(module->samples[i].sample_data);
        }
        free(module->samples);
    }

    if (module->original_data) free(module->original_data);
    free(module);
}

int dm_subsong_count(const DmModule* module) {
    if (!module) return 0;
    return module->sub_song_count;
}

bool dm_select_subsong(DmModule* module, int subsong) {
    if (!module || subsong < 0 || subsong >= module->sub_song_count)
        return false;

    initialize_sound(module, subsong);
    return true;
}

int dm_channel_count(const DmModule* module) {
    if (!module) return 0;
    return module->number_of_channels;
}

void dm_set_channel_mask(DmModule* module, uint32_t mask) {
    if (!module) return;

    for (int i = 0; i < module->number_of_channels; i++)
        module->channels[i].muted = ((mask >> i) & 1) == 0;
}

// Playhead: the sequence position and the row of it that is sounding; -1 before the first row.
int dm_get_play_pos(const DmModule* module) {
    return module ? module->play_pos : -1;
}

int dm_get_play_row(const DmModule* module) {
    return module ? module->play_row : -1;
}

bool dm_has_ended(const DmModule* module) {
    if (!module) return true;
    return module->has_ended;
}

///////////////////////////////////////////////////////////////////////////////////////////////////////////////////////
// Edit API
///////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

int dm_get_instrument_count(const DmModule* module) {
    return module ? (int)module->number_of_instruments : 0;
}

int dm_get_num_tracks(const DmModule* module) {
    return module ? (int)module->number_of_tracks : 0;
}

void dm_get_cell(const DmModule* module, int track_idx, int row,
                 uint8_t* note, uint8_t* instrument, uint8_t* effect, uint8_t* effect_arg) {
    if (!module || track_idx < 0 || track_idx >= (int)module->number_of_tracks ||
        row < 0 || row >= 64 || !module->tracks) {
        if (note) *note = 0; if (instrument) *instrument = 0;
        if (effect) *effect = 0; if (effect_arg) *effect_arg = 0;
        return;
    }
    const DmTrackRow* r = &module->tracks[track_idx].rows[row];
    if (note)       *note       = r->note;
    if (instrument) *instrument = r->instrument;
    if (effect)     *effect     = r->effect;
    if (effect_arg) *effect_arg = r->effect_param;
}

void dm_set_cell(DmModule* module, int track_idx, int row,
                 uint8_t note, uint8_t instrument, uint8_t effect, uint8_t effect_arg) {
    if (!module || track_idx < 0 || track_idx >= (int)module->number_of_tracks ||
        row < 0 || row >= 64 || !module->tracks) return;
    DmTrackRow* r = &module->tracks[track_idx].rows[row];
    r->note        = note;
    r->instrument  = instrument;
    r->effect      = effect;
    r->effect_param = effect_arg;
}

float dm_get_instrument_param(const DmModule* module, int inst, const char* param) {
    if (!module || inst < 0 || inst >= (int)module->number_of_instruments || !param || !module->instruments) return -1.0f;
    const DmInstrument* in = &module->instruments[inst];

    if (strcmp(param, "waveformNumber") == 0)  return (float)in->waveform_number;
    if (strcmp(param, "loopLength") == 0)       return (float)in->loop_length;
    if (strcmp(param, "finetune") == 0)         return (float)in->finetune;
    if (strcmp(param, "arpeggioNumber") == 0)   return (float)in->arpeggio_number;
    if (strcmp(param, "volume") == 0)           return (float)in->volume;
    if (strcmp(param, "volumeSpeed") == 0)      return (float)in->volume_speed;
    if (strcmp(param, "volumeLoop") == 0)       return (float)in->volume_loop;
    if (strcmp(param, "pitch") == 0)            return (float)in->pitch;
    if (strcmp(param, "pitchSpeed") == 0)       return (float)in->pitch_speed;
    if (strcmp(param, "pitchLoop") == 0)        return (float)in->pitch_loop;
    if (strcmp(param, "delay") == 0)            return (float)in->delay;
    if (strcmp(param, "effect") == 0)           return (float)in->effect;
    if (strcmp(param, "effectSpeed") == 0)      return (float)in->effect_speed;
    if (strcmp(param, "effectIndex") == 0)      return (float)in->effect_index;
    if (strcmp(param, "sourceWave1") == 0)      return (float)in->source_wave1;
    if (strcmp(param, "sourceWave2") == 0)      return (float)in->source_wave2;

    return -1.0f;
}

/** The number behind `name` in a table parameter (`name0`, `name1`, ...), -1 when it is not one of `count`. */
static int dm_param_index(const char* param, const char* name, int count) {
    size_t n = strlen(name);
    if (strncmp(param, name, n) != 0 || param[n] < '0' || param[n] > '9') return -1;
    int i = atoi(param + n);
    return i < count ? i : -1;
}

/**
 * The fields of the 16-byte definition, and: `volumeLevel` (a flat volume, -1 = the instrument's own envelope),
 * `ownArpeggio` (1 + the row that `arpStep0`-`7` replace, 0 = the song's rows), `wave5Sample0`-`127` (the bytes of
 * wave 5 of the song, for every instrument that plays it) and `loopStart` (of its sample, -1 = no loop).
 */
void dm_set_instrument_param(DmModule* module, int inst, const char* param, float value) {
    if (!module || inst < 0 || inst >= (int)module->number_of_instruments || !param || !module->instruments) return;
    DmInstrument* in = &module->instruments[inst];
    uint8_t b = (uint8_t)(int)value;
    uint16_t v = (uint16_t)value;
    // A wave number the module does not hold is refused: the replayer reads the wave unchecked.
    bool wave = b < module->number_of_waveforms;

    if (strcmp(param, "waveformNumber") == 0)  { if (b < 32 ? wave : (uint32_t)(b - 32) < module->number_of_samples) in->waveform_number = b; return; }
    if (strcmp(param, "loopLength") == 0)       { in->loop_length = v; return; }
    if (strcmp(param, "finetune") == 0)         { in->finetune = b; return; }
    if (strcmp(param, "arpeggioNumber") == 0)   { in->arpeggio_number = b; return; }
    if (strcmp(param, "volume") == 0)           { if (wave) in->volume = b; return; }
    if (strcmp(param, "volumeSpeed") == 0)      { in->volume_speed = b; return; }
    if (strcmp(param, "volumeLoop") == 0)       { in->volume_loop = (bool)(int)value; return; }
    if (strcmp(param, "pitch") == 0)            { if (wave) in->pitch = b; return; }
    if (strcmp(param, "pitchSpeed") == 0)       { in->pitch_speed = b; return; }
    if (strcmp(param, "pitchLoop") == 0)        { in->pitch_loop = b; return; }
    if (strcmp(param, "delay") == 0)            { in->delay = b; return; }
    if (strcmp(param, "effect") == 0)           { in->effect = (DmInstrumentEffect)(int)value; return; }
    if (strcmp(param, "effectSpeed") == 0)      { in->effect_speed = b; return; }
    if (strcmp(param, "effectIndex") == 0)      { in->effect_index = b & 0x7f; return; }
    if (strcmp(param, "sourceWave1") == 0)      { if (wave) in->source_wave1 = b; return; }
    if (strcmp(param, "sourceWave2") == 0)      { if (wave) in->source_wave2 = b; return; }

    if (strcmp(param, "volumeLevel") == 0)      { in->has_level = value >= 0; in->level = b > 63 ? 63 : b; return; }
    if (strcmp(param, "ownArpeggio") == 0)      { in->own_arpeggio = b; return; }
    if (strcmp(param, "loopStart") == 0) {
        if (in->waveform_number < 32 || (uint32_t)(in->waveform_number - 32) >= module->number_of_samples) return;
        DmSample* sample = &module->samples[in->waveform_number - 32];
        sample->loop_start = value >= 0 && value < (float)sample->end_offset ? (int32_t)value : -1;
        return;
    }
    int i;
    if ((i = dm_param_index(param, "arpStep", 8)) >= 0) { in->arpeggio_steps[i] = b; return; }
    if ((i = dm_param_index(param, "wave", 256)) >= 0) {
        const char* sample = strstr(param, "Sample");
        int j = sample ? dm_param_index(sample, "Sample", 128) : -1;
        if (j >= 0 && (uint32_t)i < module->number_of_waveforms) module->waveforms[i][j] = (int8_t)b;
    }
}

size_t dm_export(const DmModule* module, uint8_t* out, size_t max_size) {
    if (!module || !module->original_data) return 0;
    size_t total = module->original_size;
    if (!out) return total;
    if (max_size < total) return 0;
    memcpy(out, module->original_data, total);
    return total;
}

///////////////////////////////////////////////////////////////////////////////////////////////////////////////////////
// Keyboard preview: one note of one instrument through the replayer's own play_note / do_effects
///////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

/**
 * Cut the module down to one position whose voice 0 plays `note` of the 1-based instrument
 * `instrument` on row 0 (the note byte the replayer looks up: finetune and the instrument's own
 * envelope, arpeggio and effects are the replayer's), the other voices an empty track. The song's
 * sequences are replaced, not the instruments, so the sound is the song's own.
 */
bool dm_preview_note(DmModule* m, int instrument, int note) {
    if (!m || instrument < 1 || (uint32_t)instrument > m->number_of_instruments) return false;

    if (!m->preview) {
        // two extra tracks: [n] the note row, [n+1] empty
        DmTrack* t = (DmTrack*)realloc(m->tracks, ((size_t)m->number_of_tracks + 2) * sizeof(DmTrack));
        if (!t) return false;
        m->tracks = t;
        memset(&m->tracks[m->number_of_tracks], 0, 2 * sizeof(DmTrack));
        m->preview = true;
    }
    uint16_t note_track = m->number_of_tracks, empty_track = (uint16_t)(m->number_of_tracks + 1);
    memset(&m->tracks[note_track], 0, sizeof(DmTrack));
    m->tracks[note_track].rows[0].note = (uint8_t)note;
    m->tracks[note_track].rows[0].instrument = (uint8_t)instrument;

    // 40 positions (the note on the first, silence after: a held key is not cut at one 64 row pattern);
    // sequence layout [channel * seq_len + position]
    const uint32_t PREVIEW_POSITIONS = 40;
    DmSequence* seq = (DmSequence*)calloc(4 * PREVIEW_POSITIONS, sizeof(DmSequence));
    DmSequence* seq2 = (DmSequence*)calloc(4 * PREVIEW_POSITIONS, sizeof(DmSequence));
    if (!seq || !seq2) { free(seq); free(seq2); return false; }
    for (uint32_t k = 0; k < 4 * PREVIEW_POSITIONS; k++) { seq[k].track_number = (uint8_t)empty_track; seq2[k].track_number = (uint8_t)empty_track; }
    seq[0].track_number = (uint8_t)note_track;
    // track numbers are bytes in the file: a module with 254+ tracks has no room for the two extras
    if (note_track > 255 || empty_track > 255) { free(seq); free(seq2); return false; }

    free(m->preview_seq);
    free(m->preview_seq2);
    m->preview_seq = seq;
    m->preview_seq2 = seq2;
    initialize_sound(m, m->sub_song_number);
    // The other voices hold no instrument. Left on the first one they ran its wave effect, which rewrote the
    // wave of every keyed instrument that shares it.
    for (int i = 1; i < (int)(sizeof(m->voice_info) / sizeof(m->voice_info[0])); i++) m->voice_info[i].last_instrument = 0xffff;
    m->current_sequence = seq;
    m->current_sequence_len = PREVIEW_POSITIONS;
    m->current_sequence2 = m->module_type == DM_TYPE_DIGITAL_MUGICIAN2 ? seq2 : nullptr;
    m->current_sequence2_len = PREVIEW_POSITIONS;
    m->song_length = PREVIEW_POSITIONS;
    m->preview_done = false;
    return true;
}

void dm_preview_stop(DmModule* m) {
    if (!m) return;
    m->preview_done = true;
    for (int i = 0; i < m->number_of_channels; i++) m->channels[i].active = false;
}

///////////////////////////////////////////////////////////////////////////////////////////////////////////////////////
// Editor grid: the replayer's own walk of sub-song 0, one grid pattern per song position
///////////////////////////////////////////////////////////////////////////////////////////////////////////////////////
//
// A fresh module steps play_it (no mixing) from the start until the song wraps. At every row the
// replayer reads, each voice's track, transpose and fine tune (after play_note took the row) are what
// the cell plays with, so the grid shows exactly the rows each position plays (the Pattern Length
// effect cuts it) and names each note by the period it plays (periodNotes.ts naming, 428 = C-2).
// Each grid cell is DM_GRID_INTS ints: note, instrument, effTyp, eff, track, note shift
// (transpose + fine_tune * 64, for writing an edited note back).

#define DM_GRID_INTS 6

static const uint16_t dm_amiga_periods[72] = {
    1712, 1616, 1525, 1440, 1357, 1281, 1209, 1141, 1077, 1017, 961, 907,
    856, 808, 762, 720, 678, 640, 604, 570, 538, 508, 480, 453,
    428, 404, 381, 360, 339, 320, 302, 285, 269, 254, 240, 226,
    214, 202, 190, 180, 170, 160, 151, 143, 135, 127, 120, 113,
    107, 101, 95, 90, 85, 80, 75, 71, 67, 63, 60, 56,
    53, 50, 47, 45, 42, 40, 37, 35, 33, 31, 30, 28,
};

// periodToNote: the nearest Amiga period (first on a tie), note = index + 1; 0 for no period
static int dm_period_to_note(int period) {
    if (period <= 0) return 0;
    int best = 0, best_diff = 1 << 30;
    for (int i = 0; i < 72; i++) {
        int d = abs((int)dm_amiga_periods[i] - period);
        if (d < best_diff) { best_diff = d; best = i + 1; }
    }
    return best;
}

// The grid cell of one track row, as the composer typed it: the note is named from the row's note
// byte alone. The voice transpose (out[5]) and the instrument fine tune apply at play time only.
static void dm_grid_cell(const DmModule* m, const DmTrackRow* row, int32_t* out) {
    memset(out, 0, sizeof(int32_t) * 4);
    if (row->note == 0) return;
    int index = PERIOD_START_OFFSET + row->note;
    out[0] = dm_period_to_note(index >= PERIOD_START_OFFSET && index < DM_PERIODS_COUNT ? dm_periods[index] : 0);
    int ins = row->instrument & 0x3f;
    out[1] = (ins >= 1 && (uint32_t)ins <= m->number_of_instruments) ? ins : 0;
    int val1 = row->effect < 64 ? 1 : row->effect - 62;
    int val2 = (int8_t)row->effect_param; // the parameter byte is signed
    int amount = abs(val2) > 255 ? 255 : abs(val2);
    switch (val1) {
        case 1: // pitch bend from the note towards the effect byte's note
            if (val2 != 0 && row->effect != row->note) { out[2] = row->effect > row->note ? 0x01 : 0x02; out[3] = amount; }
            break;
        case 6: if (val2 > 0 && val2 <= 15) { out[2] = 0x0F; out[3] = val2; } break; // song speed
        case 7: out[2] = 0x0E; out[3] = 0x01; break; // LED filter on
        case 8: out[2] = 0x0E; out[3] = 0x00; break; // LED filter off
        case 12: if (val2 != 0) { out[2] = 0x03; out[3] = amount; } break; // note wander: slide, no retrigger
        case 13: if ((val2 & 0x0f) && (val2 >> 4)) { out[2] = 0x0F; out[3] = val2 & 0x0f; } break; // shuffle
        default: break; // 2-4 no envelope restart, 5 pattern length (the grid cuts the pattern), 9-11
    }
}

static struct {
    int channels;
    int restart;
    int order_length;
    int* order;          // grid pattern per song position
    int pattern_count;
    int* pattern_rows;
    int32_t** patterns;  // rows x channels x DM_GRID_INTS
} dm_grid;

void dm_grid_close(void) {
    for (int p = 0; p < dm_grid.pattern_count; p++) free(dm_grid.patterns[p]);
    free(dm_grid.patterns);
    free(dm_grid.pattern_rows);
    free(dm_grid.order);
    memset(&dm_grid, 0, sizeof(dm_grid));
}

int dm_grid_open(const uint8_t* data, size_t size) {
    dm_grid_close();
    DmModule* m = dm_create(data, size, 50.0f);
    if (!m) return 0;
    if (m->sub_song_count <= 0) {
        // Empty song (every sequence track 0, e.g. the new-song template): nothing plays, so give the
        // editor one blank 64-row position on the module's channels instead of refusing the file.
        int nch0 = m->number_of_channels;
        dm_destroy(m);
        dm_grid.channels = nch0;
        dm_grid.restart = 0;
        dm_grid.order = (int*)calloc(1, sizeof(int));
        dm_grid.pattern_rows = (int*)calloc(1, sizeof(int));
        dm_grid.patterns = (int32_t**)calloc(1, sizeof(int32_t*));
        if (!dm_grid.order || !dm_grid.pattern_rows || !dm_grid.patterns) { dm_grid_close(); return 0; }
        dm_grid.patterns[0] = (int32_t*)calloc((size_t)64 * (size_t)nch0 * DM_GRID_INTS, sizeof(int32_t));
        if (!dm_grid.patterns[0]) { dm_grid_close(); return 0; }
        dm_grid.pattern_rows[0] = 64;
        dm_grid.pattern_count = 1;
        dm_grid.order_length = 1;
        return 1;
    }
    int nch = m->number_of_channels;
    int positions = m->song_length;
    dm_grid.channels = nch;
    dm_grid.restart = m->current_sub_song->loop_song && m->current_sub_song->loop_position < positions
        ? m->current_sub_song->loop_position : 0;
    dm_grid.order = (int*)calloc((size_t)(positions > 0 ? positions : 1), sizeof(int));
    dm_grid.pattern_rows = (int*)calloc((size_t)(positions > 0 ? positions : 1), sizeof(int));
    dm_grid.patterns = (int32_t**)calloc((size_t)(positions > 0 ? positions : 1), sizeof(int32_t*));
    const size_t row_ints = (size_t)nch * DM_GRID_INTS;
    int32_t* cur = (int32_t*)calloc(64 * row_ints, sizeof(int32_t));
    int cur_pos = -1, cur_rows = 0;
    if (!dm_grid.order || !dm_grid.pattern_rows || !dm_grid.patterns || !cur) { free(cur); dm_destroy(m); dm_grid_close(); return 0; }

    // Close the position being collected: reuse an equal pattern or keep it as a new one
    #define DM_GRID_FLUSH() do { \
        if (cur_pos >= 0 && cur_pos < positions) { \
            int found = -1; \
            for (int p = 0; p < dm_grid.pattern_count && found < 0; p++) \
                if (dm_grid.pattern_rows[p] == cur_rows && memcmp(dm_grid.patterns[p], cur, (size_t)cur_rows * row_ints * sizeof(int32_t)) == 0) found = p; \
            if (found < 0) { \
                found = dm_grid.pattern_count++; \
                dm_grid.pattern_rows[found] = cur_rows; \
                dm_grid.patterns[found] = (int32_t*)malloc((size_t)cur_rows * row_ints * sizeof(int32_t)); \
                memcpy(dm_grid.patterns[found], cur, (size_t)cur_rows * row_ints * sizeof(int32_t)); \
            } \
            dm_grid.order[cur_pos] = found; \
            if (cur_pos + 1 > dm_grid.order_length) dm_grid.order_length = cur_pos + 1; \
        } \
    } while (0)

    // a song plays at most positions x 64 rows x 255 ticks before it wraps
    for (long tick = 0; tick < (long)(positions + 1) * 64 * 256 && !m->end_reached; tick++) {
        bool row_start = m->new_row;
        int pos = m->current_position, row = m->current_row;
        play_it(m);
        if (!row_start) continue;
        if (pos != cur_pos) { DM_GRID_FLUSH(); cur_pos = pos; cur_rows = 0; }
        if (cur_rows >= 64) continue;
        for (int ch = 0; ch < nch; ch++) {
            const DmVoiceInfo* vi = &m->voice_info[ch];
            int32_t* out = cur + (size_t)cur_rows * row_ints + (size_t)ch * DM_GRID_INTS;
            if (vi->track < m->number_of_tracks) dm_grid_cell(m, &m->tracks[vi->track].rows[row], out);
            else memset(out, 0, sizeof(int32_t) * 4);
            out[4] = vi->track;
            out[5] = vi->transpose; // semitones the voice adds at play time
        }
        cur_rows++;
    }
    DM_GRID_FLUSH();
    #undef DM_GRID_FLUSH
    free(cur);
    dm_destroy(m);
    return dm_grid.order_length > 0;
}

int dm_grid_channels(void) { return dm_grid.channels; }
int dm_grid_restart(void) { return dm_grid.restart; }
int dm_grid_order_length(void) { return dm_grid.order_length; }
int dm_grid_order(int k) { return k >= 0 && k < dm_grid.order_length ? dm_grid.order[k] : 0; }
int dm_grid_pattern_count(void) { return dm_grid.pattern_count; }
int dm_grid_pattern_rows(int p) { return p >= 0 && p < dm_grid.pattern_count ? dm_grid.pattern_rows[p] : 0; }
const int32_t* dm_grid_pattern(int p) { return p >= 0 && p < dm_grid.pattern_count ? dm_grid.patterns[p] : 0; }

// The period-table index voice `ch` plays its last note at (note + transpose + fine_tune * 64, the
// table base excluded) and its instrument (1-based): what the grid's note and instrument name.
int dm_voice_note_index(const DmModule* m, int ch) {
    if (!m || ch < 0 || ch >= m->number_of_channels) return -1;
    const DmVoiceInfo* vi = &m->voice_info[ch];
    return vi->last_note + vi->transpose + vi->fine_tune * 64;
}
int dm_voice_instrument(const DmModule* m, int ch) {
    return m && ch >= 0 && ch < m->number_of_channels ? m->voice_info[ch].last_instrument + 1 : 0;
}
