/*
 * DevilSID core: a fork of Furnace's SID3 core (third-party/furnace-master/src/engine/platform/sound/
 * sid3.c/.h, by LTVA for Furnace, https://github.com/tildearrow/furnace), GPL-2.0-or-later like Furnace.
 * Every symbol renamed to a dsid_/DSID_ prefix. Addresses 0x1C0-0x7FF (DevilSID global and extension pages,
 * thoughts/shared/plans/2026-12-15-devilsid.md section 3) are stored in ext_regs and have no effect yet:
 * with them all 0 the core is sample-identical to SID3 (gtultra-wasm/test/devilsid_identity_test.c).
 */
#ifndef DSID_H
#define DSID_H

#ifdef __cplusplus
extern "C" {
#endif

#include <stdint.h>
#include <stdlib.h>
#include <string.h>
#include <stdbool.h>

#define DSID_NUM_CHANNELS 7
#define DSID_NUM_FILTERS 4
#define DSID_REGISTERS_PER_CHANNEL 64
#define DSID_REGISTERS_PER_FILTER 8
#define DSID_NUM_REGISTERS (DSID_NUM_CHANNELS * DSID_REGISTERS_PER_CHANNEL)
#define DSID_MAX_VOL 255

#define DSID_WAVETABLE_LENGTH 256

#define DSID_NUM_WAVEFORM_BITS 5

#define DSID_NUM_UNIQUE_SPECIAL_WAVES 28
#define DSID_NUM_SPECIAL_WAVES (DSID_NUM_UNIQUE_SPECIAL_WAVES * 2 + 2) /* usual and 2x vol clipped + 2x vol clipped tri and saw... */
#define DSID_SPECIAL_WAVE_LENGTH 16384

#define DSID_EXPONENTIAL_LUT_LENGTH ((0xff0000 >> 8) + 1)

#define DSID_ACC_BITS 30
#define DSID_ACC_MASK ((1UL << DSID_ACC_BITS) - 1)

#define DSID_EXT_BASE 0x1C0 /* first address past the 7 SID3 channels */
#define DSID_EXT_END 0x800
#define DSID_EXT_MASTER 0x1C1 /* 0 = behave as SID3 whatever the extension pages hold */
#define DSID_EXT_OUT_DRIVE 0x1C3 /* host output stage */
#define DSID_EXT_DECIMATOR 0x1C4 /* host: 0 = box average */
#define DSID_EXT_VOICE_BASE 0x200 /* 64 registers per voice */
#define DSID_EXT_FILT_TYPE 0x01 /* 01-04 FILT1..4_TYPE, 05-08 DRIVE_IN, 09-0C RES_EXT */
#define DSID_EXT_FILT_DRIVE_IN 0x05
#define DSID_EXT_FILT_RES_EXT 0x09
/* phase 2, 303 hardware (voice page): signed key track 0x40 = 100%, signed env depth in sixteenths of an octave,
   mod envelope times 1 ms..4 s, accent amount (sixteenths of an octave) / decay / smooth (0 = 15 ms) / level */
#define DSID_EXT_KEY_TRACK 0x0D /* 0D-10 FILT1..4 */
#define DSID_EXT_ENV_DEPTH 0x11 /* 11-14 FILT1..4 */
#define DSID_EXT_MENV_A 0x15
#define DSID_EXT_MENV_D 0x16
#define DSID_EXT_MENV_S 0x17
#define DSID_EXT_MENV_R 0x18
#define DSID_EXT_MENV_CURVE 0x19 /* reserved: the envelope is exponential */
#define DSID_EXT_ACCENT_AMOUNT 0x1A
#define DSID_EXT_ACCENT_DECAY 0x1B /* 0 = MENV_D */
#define DSID_EXT_ACCENT_SMOOTH 0x1C
#define DSID_EXT_ACCENT_LEVEL 0x1D
#define DSID_EXT_NOTE_FLAGS 0x1E /* bit0 accent, bit1 slide, bit7 trigger strobe (cleared by the chip) */
#define DSID_EXT_GLIDE_TIME 0x1F
#define DSID_NOTE_ACCENT 0x01
#define DSID_NOTE_SLIDE 0x02
#define DSID_NOTE_TRIGGER 0x80
#define DSID_P303_DIV 32 /* control rate: every 32 clocks */

enum DsidFlags
{
    DSID_CHAN_ENABLE_GATE = 1,
    DSID_CHAN_ENABLE_RING_MOD = 2,
    DSID_CHAN_ENABLE_HARD_SYNC = 4,
    DSID_CHAN_ENABLE_PHASE_MOD = 8,
    DSID_CHAN_PHASE_RESET = 16,
    DSID_CHAN_ENV_RESET = 32,
    DSID_CHAN_NOISE_PHASE_RESET = 64,
    DSID_CHAN_1_BIT_NOISE = 128,
};

enum DsidPhaseInversion
{
    DSID_INV_SIGNAL_RIGHT = 1,
    DSID_INV_SIGNAL_LEFT = 2,
};

enum DsidWaveforms
{
    DSID_WAVE_TRIANGLE = 1,
    DSID_WAVE_SAW = 2,
    DSID_WAVE_PULSE = 4,
    DSID_WAVE_NOISE = 8,
    DSID_WAVE_SPECIAL = 16,
};

enum DsidMixmodes
{
    DSID_MIX_8580 = 0,
    DSID_MIX_AND = 1,
    DSID_MIX_OR = 2,
    DSID_MIX_XOR = 3,
    DSID_MIX_SUM = 4,
};

enum DsidFilterModes
{
    DSID_FILTER_LP = 1,
    DSID_FILTER_HP = 2,
    DSID_FILTER_BP = 4,

    DSID_FILTER_MODES_MASK = 7,

    DSID_FILTER_ENABLE = 8,
    DSID_FILTER_CHANNEL_INPUT = 16, //add channel input to filter input
    DSID_FILTER_OUTPUT = 32, //output sound from this filter to channel output
};

enum DsidRegisters
{
    DSID_REGISTER_FLAGS = 0,

    DSID_REGISTER_ADSR_A = 1,
    DSID_REGISTER_ADSR_D = 2,
    DSID_REGISTER_ADSR_S = 3,
    DSID_REGISTER_ADSR_SR = 4,
    DSID_REGISTER_ADSR_R = 5,

    DSID_REGISTER_WAVEFORM = 6,

    DSID_REGISTER_PW_HIGH = 7,
    DSID_REGISTER_PW_LOW = 8,

    DSID_REGISTER_SPECIAL_WAVE = 9,

    DSID_REGISTER_FREQ_HIGH = 10,
    DSID_REGISTER_FREQ_MID = 11,
    DSID_REGISTER_FREQ_LOW = 12,

    DSID_REGISTER_ADSR_VOL = 13,

    DSID_REGISTER_MIXMODE = 14,

    DSID_REGISTER_RING_MOD_SRC = 15,
    DSID_REGISTER_SYNC_SRC = 16,

    DSID_REGISTER_FILT_BASE = 17,
    DSID_REGISTER_FILT_MODE = 17,
    DSID_REGISTER_FILT_CUTOFF_HIGH = 18,
    DSID_REGISTER_FILT_CUTOFF_LOW = 19,
    DSID_REGISTER_FILT_RESONANCE = 20,
    DSID_REGISTER_FILT_DISTORTION = 21,
    DSID_REGISTER_FILT_CONNECTION = 22,
    DSID_REGISTER_FILT_OUTPUT_VOLUME = 23,

    DSID_REGISTER_AFTER_FILT_1ST_REG = DSID_REGISTER_FILT_BASE + DSID_REGISTERS_PER_FILTER * DSID_NUM_FILTERS,
    DSID_REGISTER_PHASE_MOD_SRC = DSID_REGISTER_AFTER_FILT_1ST_REG,

    DSID_REGISTER_PAN_LEFT = DSID_REGISTER_AFTER_FILT_1ST_REG + 1,
    DSID_REGISTER_PAN_RIGHT = DSID_REGISTER_AFTER_FILT_1ST_REG + 2,

    DSID_REGISTER_NOISE_FREQ_HIGH = DSID_REGISTER_AFTER_FILT_1ST_REG + 3,
    DSID_REGISTER_NOISE_FREQ_MID = DSID_REGISTER_AFTER_FILT_1ST_REG + 4,
    DSID_REGISTER_NOISE_FREQ_LOW = DSID_REGISTER_AFTER_FILT_1ST_REG + 5,

    DSID_REGISTER_NOISE_LFSR_HIGHEST = DSID_REGISTER_AFTER_FILT_1ST_REG + 6,
    DSID_REGISTER_NOISE_LFSR_HIGH = DSID_REGISTER_AFTER_FILT_1ST_REG + 7,
    DSID_REGISTER_NOISE_LFSR_MID = DSID_REGISTER_AFTER_FILT_1ST_REG + 8,
    DSID_REGISTER_NOISE_LFSR_LOW = DSID_REGISTER_AFTER_FILT_1ST_REG + 9,

    DSID_REGISTER_STREAMED_SAMPLE_HIGH = DSID_REGISTER_AFTER_FILT_1ST_REG + 10,
    DSID_REGISTER_STREAMED_SAMPLE_LOW = DSID_REGISTER_AFTER_FILT_1ST_REG + 11,

    DSID_REGISTER_PHASE_INVERSION = DSID_REGISTER_AFTER_FILT_1ST_REG + 12,

    DSID_REGISTER_FEEDBACK = DSID_REGISTER_AFTER_FILT_1ST_REG + 13,
};

typedef struct
{
    int32_t input;
    int32_t output;

    // State of filter.
    float Vhp; // highpass
    float Vbp; // bandpass
    float Vlp; // lowpass

    // Cutoff frequency, resonance.
    float w0, w0_ceil_1;
    float _1024_div_Q;

    double distortion_multiplier; //pre-calculated distortion multiplier for tanh() simple distortion
    double tanh_distortion_multiplier; //pre-calculated tanh(distortion multiplier)

    uint16_t cutoff;
    uint8_t resonance;
    uint8_t distortion_level;

    uint8_t mode;

    uint8_t output_volume;

    //DevilSID extension page (filter type, DRIVE_IN, RES_EXT); all 0 = the SID3 filter above
    uint8_t type, drive_in, res_ext;
    float g, k, drive_gain; //type 1: prewarped cutoff, damping (negative = self-oscillation), input drive
    float ic1, ic2; //type 1 integrator states
    float lad[4]; //types 2, 3: ladder stage integrator states (g and k above are the ladder's prewarped cutoff and feedback)
    float cut_oct; //303 modulation in octaves on top of the cutoff register; 0 = SID3 cutoff
} dsid_filter;

typedef struct
{
    float env; //mod envelope 0..1
    uint8_t stage; //0 idle, 1 attack, 2 decay/sustain, 3 release
    uint8_t prev_gate, active;
    float acc_pulse, acc; //accent pulse and its smoothed (capacitor) value
    double glide_log; //log2 of the gliding frequency
    uint32_t target, out; //frequency the registers asked for, frequency the chip last set
    int32_t gain_add_q; //accent level: output += output * gain_add_q / 256
} dsid_p303;

typedef struct
{
    dsid_filter filt[DSID_NUM_FILTERS];
    uint8_t connection_matrix[DSID_NUM_FILTERS];
} dsid_filters_block;

typedef struct
{
    uint8_t a, d, s, sr, r, vol, state;

    uint32_t envelope_counter;
    uint32_t envelope_speed;
    bool hold_zero;
} dsid_channel_adsr;

typedef struct
{
    uint32_t accumulator;
    uint8_t sync_bit;
    uint32_t frequency;

    uint32_t noise_accumulator;
    uint32_t noise_frequency;

    uint32_t lfsr, lfsr_taps;

    uint8_t waveform;
    uint8_t special_wave;

    uint16_t pw;

    uint8_t mix_mode;

    dsid_channel_adsr adsr;

    uint8_t flags;

    uint8_t ring_mod_src;
    uint8_t hard_sync_src;
    uint8_t phase_mod_source;

    dsid_filters_block filt;
    uint8_t clock_filter;

    uint8_t panning_left, panning_right;

    int32_t output_before_filter;

    uint8_t phase_inv;
    uint32_t feedback;

    int32_t prev_output, prev_output2;
} dsid_channel;

typedef struct
{
    uint32_t accumulator;
    uint8_t sync_bit;
    uint32_t frequency;

    uint16_t streamed_sample;
    uint8_t wavetable[DSID_WAVETABLE_LENGTH];

    uint8_t wave_address;

    dsid_channel_adsr adsr;

    uint8_t flags;
    uint8_t mode;

    uint8_t ring_mod_src;
    uint8_t hard_sync_src;
    uint8_t phase_mod_source;

    dsid_filters_block filt;
    uint8_t clock_filter;

    uint8_t panning_left, panning_right;

    int32_t output_before_filter;

    uint8_t phase_inv;
} dsid_wavetable_chan;

typedef struct
{
    uint16_t special_waves[DSID_NUM_SPECIAL_WAVES][DSID_SPECIAL_WAVE_LENGTH]; //sine wave and OPL3-ish waves + OPZ and YMF825 waves!

    uint16_t env_counter_to_exponential_output[DSID_EXPONENTIAL_LUT_LENGTH];
    uint32_t exponential_output_to_envelope_counter[DSID_EXPONENTIAL_LUT_LENGTH];

    dsid_channel chan[DSID_NUM_CHANNELS - 1];
    dsid_wavetable_chan wave_chan;

    int32_t output_l, output_r;

    int32_t channel_signals_before_ADSR[DSID_NUM_CHANNELS];
    int32_t channel_output[DSID_NUM_CHANNELS];
    int32_t wave_channel_signal_before_ADSR;
    int32_t wave_channel_output;

    //emulation-only helpers
    bool muted[DSID_NUM_CHANNELS];
    uint32_t clock_rate; //in Hz. 1 MHz default

    //DevilSID global page (0x1C0) and extension pages (0x200-0x7FF); reset 0 = exactly SID3. Phase 1 gives meaning to
    //EXT_MASTER, OUT_DRIVE and DECIMATOR (read by the host) and the filter type / DRIVE_IN / RES_EXT registers
    uint8_t ext_regs[DSID_EXT_END - DSID_EXT_BASE];

    //phase 2 303 hardware per voice (wave channel excluded), ticked every DSID_P303_DIV clocks while EXT_MASTER is on
    dsid_p303 p303[DSID_NUM_CHANNELS - 1];
    uint32_t p303_div, p303_lut_clock;
    float p303_k[256], p303_k15; //1 - exp(-dt / time(v)), time(v) = 1 ms * 4000^(v/255)
} DSID;

float dsid_p303_time(uint8_t v); //seconds

DSID* dsid_create();
void dsid_reset(DSID* dsid);
void dsid_write(DSID* dsid, uint16_t address, uint8_t data);
void dsid_clock(DSID* dsid);
void dsid_set_is_muted(DSID* dsid, uint8_t ch, bool mute);
void dsid_set_clock_rate(DSID* dsid, uint32_t clock);
void dsid_free(DSID* dsid);
void dsid_filter_run(dsid_filter* f, float Vi); //filter types 1-3 (type 0, the SID3 filter, runs inline); one step at clock / 2

#ifdef __cplusplus
};
#endif
#endif
