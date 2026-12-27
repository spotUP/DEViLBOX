/*
 * d50_shim.cpp - C interface of the D-50 engine for the worklet (public/d50/D50.worklet.js).
 * Engine: upstream/ (PicoFaceD5, GPL-3.0-or-later). This file: GPL-3.0-or-later.
 *
 * The sound is described by the D-50's own 448-byte patch and nothing else. The engine runs at the machine's
 * 32 kHz (its reverb and chorus lines are laid out for that rate) and is resampled to the output rate here.
 */
#include <cmath>
#include <cstdint>
#include <cstring>
#include <memory>

#include "d5_engine/d5_patch_map.h"

namespace {

constexpr int kPatchBytes = 448;
constexpr int kPatchBlock = 384;
constexpr int kKeyModeByte = kPatchBlock + 18;
constexpr int kHoldModeByte = kPatchBlock + 21;
constexpr int kChaseModeByte = kPatchBlock + 34;              // 0 U-L, 1 U-L-L, 2 U-L-U
constexpr int kChaseLevelByte = kPatchBlock + 35;
constexpr int kChaseTimeByte = kPatchBlock + 36;
constexpr int kSeparateChannelByte = kPatchBlock + 38;        // 0 off, 1..16
constexpr int kChaseSwitchByte = kPatchBlock + 40;
constexpr double kEngineRate = 32000.0;
constexpr uint32_t kChipBytes = 262144;                       // one 256 KB mask ROM
constexpr uint32_t kChipWords = kChipBytes / 2;

/*
 * Key Mode as Roland numbers it (MIDI implementation, and the name table in the firmware ROM: WHOLE DUAL SPLIT SEP
 * WHOL-S DUAL-S SPL-US SPL-LS SEP-S), turned into the numbers patch_from_bytes() reads.
 */
constexpr uint8_t kKeyMode[9] = {0, 1, 2, 7, 3, 4, 5, 6, 8};

/* Windowed-sinc resampler: 16 taps, 128 phases with linear interpolation between them. */
constexpr int kTaps = 16;
constexpr int kPhases = 128;

/*
 * Chase, after the D-50 v1.06 and D-550 v1.02 firmware as documented in mwedmark/fm1-d50 (docs/D50-FIRMWARE.md) and
 * sittner/vhla-synth (docs/firmware.md): every 9.984 ms the clock moves by (104 - time) * 64, a full turn of 65536 is
 * one repeat, and at most 50 keys are waiting for theirs.
 */
constexpr double kChaseTick = 0.009984 * kEngineRate;
constexpr int kChaseTurn = 65536;
constexpr int kChaseKeys = 50;
struct Chase {
    int note = -1;                      // -1: free
    int velocity = 0;                   // of the last note played, 0..127
    int count = 0;                      // repeats played
    int side = -1;                      // the tone the sounding repeat is on
    int phase = 0;
};

struct D50 {
    d5::Patch patch;                    // LFO pointers point into it: never copied or moved
    std::unique_ptr<int16_t[]> pcm;     // decoded ROM space, null until both ROMs are in
    uint8_t bytes[kPatchBytes] = {};
    bool dirty = false;
    bool held[2][128] = {};             // per tone: 0 upper, 1 lower
    bool pedalled[2][128] = {};
    Chase chase[kChaseKeys];
    double chase_tick = 0;
    float tune = 50;
    bool pedal = false;
    float bend = 0, mod_wheel = 0, aftertouch = 0;
    int bend_range = 2;
    double step = 1, pos = 0;
    float sinc[kPhases + 1][kTaps];
    float hist[2][kTaps * 2] = {};      // each sample twice, so a run of kTaps is always contiguous
    int head = 0;
};

d5::PatchSpec spec_of(D50& d) {
    uint8_t p[kPatchBytes];
    std::memcpy(p, d.bytes, kPatchBytes);
    const uint8_t mode = p[kKeyModeByte];
    p[kKeyModeByte] = mode < 9 ? kKeyMode[mode] : 0;
    return d5::patch_from_bytes(p, d.pcm.get());
}

void controllers(D50& d) {
    // 0..100 is a pitch word of 0..339 with 4096 to the octave in the firmware (vhla-synth): 427.5 to 452.6 Hz
    d.patch.set_tune(std::exp2((d.tune - 50) / 100 * 339 / 4096));
    d.patch.set_bend_semis(d.bend * d.bend_range);
    d.patch.set_mod_wheel(d.mod_wheel);
    d.patch.set_aftertouch(d.aftertouch);
}

/* A run of byte edits becomes one engine update, before the next sound. */
void apply_edits(D50& d) {
    if (!d.dirty) return;
    d.dirty = false;
    const d5::PatchSpec spec = spec_of(d);
    d.bend_range = spec.bend_range;
    d.patch.reconfigure(spec);
    controllers(d);
}

int key_mode(const D50& d) { return d.bytes[kKeyModeByte] < 9 ? d.bytes[kKeyModeByte] : 0; }
bool separate(const D50& d) { return key_mode(d) == 3 || key_mode(d) == 8; }
bool chasing(const D50& d) { return d.bytes[kChaseSwitchByte] != 0 && key_mode(d) < 2; }      // Whole and Dual only

/* Hold Mode picks the tones the pedal holds: 0 Upper, 1 Lower, 2 both. Whole and Whole-Solo have one tone to hold. */
bool pedal_holds(const D50& d, int side) {
    const int mode = key_mode(d), hold = d.bytes[kHoldModeByte];
    return mode == 0 || mode == 4 || hold > 1 || hold == side;
}

void release(D50& d, int side, int note) {
    if (!d.held[side][note]) return;
    d.held[side][note] = d.pedalled[side][note] = false;
    d.patch.tone_note_off(side, note);
}

void end_repeat(D50& d, Chase& c) {
    if (c.side >= 0) d.patch.tone_note_off(c.side, c.note + d5::Patch::kRepeatKey);
    c.side = -1;
}

void clear_chase(D50& d) {
    for (Chase& c : d.chase) {
        if (c.note >= 0) end_repeat(d, c);
        c.note = -1;
    }
}

void start_chase(D50& d, int note, int velocity) {
    Chase* slot = nullptr;
    for (Chase& c : d.chase) {
        if (c.note == note) { end_repeat(d, c); slot = &c; break; }      // struck again: its old repeats end
        if (c.note < 0 && !slot) slot = &c;
    }
    if (!slot) return;
    *slot = Chase{};
    slot->note = note;
    slot->velocity = velocity;
}

void chase_tick(D50& d) {
    const int time = d.bytes[kChaseTimeByte] > 100 ? 100 : d.bytes[kChaseTimeByte];
    const int level = d.bytes[kChaseLevelByte] > 100 ? 100 : d.bytes[kChaseLevelByte];
    const int mode = d.bytes[kChaseModeByte], factor = 2 * level + (143 * level >> 8);
    for (Chase& c : d.chase) {
        if (c.note < 0 || (c.phase += (104 - time) * 64) < kChaseTurn) continue;
        c.phase -= kChaseTurn;
        end_repeat(d, c);
        c.velocity = c.velocity * factor >> 8;
        if (c.velocity == 0 || (mode == 0 && c.count > 0)) { c.note = -1; continue; }
        // Whole has the Upper alone; in Dual the first repeat is on the Lower, and U-L-U goes back and forth
        c.side = key_mode(d) == 0 || (mode == 2 && c.count % 2 != 0) ? 0 : 1;
        ++c.count;
        d.patch.tone_note_on(c.side, c.note + d5::Patch::kRepeatKey, c.velocity / 127.0f);
    }
}

void release_keys(D50& d) {
    clear_chase(d);
    for (int side = 0; side < 2; ++side) for (int n = 0; n < 128; ++n) release(d, side, n);
}

void build_sinc(D50& d, double rate) {
    const double cut = rate < kEngineRate ? rate / kEngineRate : 1.0;
    for (int p = 0; p <= kPhases; ++p) {
        double sum = 0;
        for (int t = 0; t < kTaps; ++t) {
            const double x = t - (kTaps / 2 - 1) - static_cast<double>(p) / kPhases;
            const double a = M_PI * x * cut;
            const double w = M_PI * x / (kTaps / 2);
            const double v = std::fabs(x) >= kTaps / 2 ? 0.0
                : (std::fabs(a) < 1e-9 ? 1.0 : std::sin(a) / a) * (0.42 + 0.5 * std::cos(w) + 0.08 * std::cos(2 * w));
            d.sinc[p][t] = static_cast<float>(v);
            sum += v;
        }
        for (int t = 0; t < kTaps; ++t) d.sinc[p][t] = static_cast<float>(d.sinc[p][t] / sum);
    }
}

void engine_sample(D50& d) {
    if ((d.chase_tick += 1) >= kChaseTick) {
        d.chase_tick -= kChaseTick;
        chase_tick(d);
    }
    float l, r;
    d.patch.next_stereo(l, r);
    d.hist[0][d.head] = d.hist[0][d.head + kTaps] = l;
    d.hist[1][d.head] = d.hist[1][d.head + kTaps] = r;
    d.head = (d.head + 1) % kTaps;
}

/*
 * One chip's half of the PCM space. The mask ROM stores a sign and a 15-bit logarithm with its data lines shuffled;
 * the order is the LA32's (Munt, loadPCMROM). Checked on the real ROMs: exchanging any two of the sixteen lines
 * makes the loops of the waves rougher, and so does any other logarithm base.
 */
void decode_chip(const uint8_t* rom, int16_t* out) {
    static constexpr uint8_t kLine[16] = {0, 9, 1, 2, 3, 4, 5, 6, 7, 10, 11, 12, 13, 14, 15, 8};
    for (uint32_t i = 0; i < kChipWords; ++i) {
        const uint32_t raw = static_cast<uint32_t>(rom[2 * i]) << 8 | rom[2 * i + 1];
        uint32_t w = 0;
        for (int b = 0; b < 16; ++b) w = w << 1 | (raw >> (15 - kLine[b]) & 1);
        const float v = std::exp2((static_cast<int>(w & 0x7FFF) - 32767) / 2048.0f) * 32767.0f;
        out[i] = static_cast<int16_t>(std::lrintf(w & 0x8000 ? -v : v));
    }
}

/* 256 KB, alone or in the first half of 512 KB with itself again or zeros after it. */
bool is_chip(const uint8_t* rom, uint32_t n) {
    if (!rom || (n != kChipBytes && n != 2 * kChipBytes)) return false;
    bool blank = true, repeats = true, zeros = true;
    for (uint32_t i = 0; i < kChipBytes; ++i) {
        blank &= rom[i] == rom[0];
        if (n == kChipBytes) continue;
        repeats &= rom[kChipBytes + i] == rom[i];
        zeros &= rom[kChipBytes + i] == 0;
    }
    return !blank && (repeats || zeros);
}

}  // namespace

extern "C" {

D50* d50_create(float sample_rate) {
    D50* d = new D50;
    d->step = kEngineRate / sample_rate;
    build_sinc(*d, sample_rate);
    d->patch.configure(spec_of(*d), static_cast<float>(kEngineRate));
    return d;
}

void d50_destroy(D50* d) { delete d; }

/* The two PCM ROMs: IC30 (PCM A) and IC29 (PCM B). Returns 1, or 0 when the data is not a D-50 PCM chip dump. */
int d50_load_roms(D50* d, const uint8_t* a, uint32_t a_len, const uint8_t* b, uint32_t b_len) {
    if (!is_chip(a, a_len) || !is_chip(b, b_len)) return 0;
    std::unique_ptr<int16_t[]> pcm(new int16_t[d5::kPcmWords]);
    decode_chip(a, pcm.get());
    decode_chip(b, pcm.get() + kChipWords);
    d->patch.silence();                 // a sounding voice may still read the old space
    d->pcm = std::move(pcm);
    d->dirty = true;
    return 1;
}

int d50_has_roms(const D50* d) { return d->pcm != nullptr; }

void d50_all_notes_off(D50* d) {
    d->pedal = false;
    release_keys(*d);
}

/* A whole patch: 448 bytes in the D-50's order. Ends what sounds, as choosing a patch does. */
void d50_load_patch(D50* d, const uint8_t* patch) {
    for (int i = 0; i < kPatchBytes; ++i) d->bytes[i] = patch[i] & 0x7F;
    d50_all_notes_off(d);
    d->dirty = false;
    const d5::PatchSpec spec = spec_of(*d);
    d->bend_range = spec.bend_range;
    d->patch.configure(spec, static_cast<float>(kEngineRate));
    d->patch.silence();
    controllers(*d);
}

/* One byte of the patch. The tone and patch blocks (equalizer, chorus, reverb, balance, volume) change what sounds; the
 * engine reads a partial's bytes when a key starts, so those are heard from the next note on. */
void d50_set_byte(D50* d, int position, int value) {
    if (position < 0 || position >= kPatchBytes) return;
    value = value < 0 ? 0 : value > 127 ? 127 : value;
    if (d->bytes[position] == value) return;
    // A key that sounds belongs to the tones the old mode gave it; the firmware ends its voices too
    if (position == kKeyModeByte || position == kSeparateChannelByte) release_keys(*d);
    if (position == kChaseSwitchByte || position == kChaseModeByte) clear_chase(*d);
    d->bytes[position] = static_cast<uint8_t>(value);
    d->dirty = true;
}

int d50_get_byte(const D50* d, int position) {
    return position < 0 || position >= kPatchBytes ? 0 : d->bytes[position];
}

/*
 * velocity 1-127. channel 1-16, or 0 for none: in the Separate modes the patch's Separate Channel plays the Upper and
 * every other channel the Lower; in the other modes the channel makes no difference.
 */
void d50_note_on(D50* d, int note, int velocity, int channel) {
    if (note < 0 || note > 127) return;
    apply_edits(*d);
    velocity = velocity < 1 ? 1 : velocity > 127 ? 127 : velocity;
    const float v = velocity / 127.0f;
    const int mode = key_mode(*d);
    if (separate(*d)) {
        const int side = channel > 0 && channel == d->bytes[kSeparateChannelByte] ? 0 : 1;
        release(*d, side, note);        // struck again: the engine frees a key's voices together
        d->held[side][note] = true;
        d->patch.tone_note_on(side, note, v);
        return;
    }
    release(*d, 0, note);
    release(*d, 1, note);
    if (chasing(*d)) {
        d->held[0][note] = true;        // the key itself is on the Upper alone, in Dual too
        d->patch.tone_note_on(0, note, v);
        start_chase(*d, note, velocity);
        return;
    }
    const bool split = mode == 2 || mode == 6 || mode == 7;
    const bool upper = !split || note >= 36 + d->bytes[kPatchBlock + 19];
    d->held[0][note] = upper;
    d->held[1][note] = split ? !upper : mode == 1 || mode == 5;
    d->patch.note_on(note, v);
}

void d50_note_off(D50* d, int note, int channel) {
    if (note < 0 || note > 127) return;
    const bool second = channel > 0 && channel == d->bytes[kSeparateChannelByte];
    for (int side = 0; side < 2; ++side) {
        if (!d->held[side][note] || (separate(*d) && second != (side == 0))) continue;
        if (d->pedal && pedal_holds(*d, side)) d->pedalled[side][note] = true;
        else release(*d, side, note);
    }
}

/* Linear gain 0..1 of a sounding key, 1 at every strike: a patch may ignore velocity, so this does not go through it */
void d50_note_level(D50* d, int note, float level) {
    d->patch.set_note_gain(note, level < 0.0f ? 0.0f : level > 1.0f ? 1.0f : level);
}

void d50_set_sustain(D50* d, int on) {
    d->pedal = on != 0;
    if (on) return;
    for (int side = 0; side < 2; ++side) for (int n = 0; n < 128; ++n) if (d->pedalled[side][n]) release(*d, side, n);
}

/* Master Tune, 0..100 with 50 at 440 Hz; sounding notes follow */
void d50_set_tune(D50* d, float v) { d->tune = v < 0 ? 0 : v > 100 ? 100 : v; controllers(*d); }
/* bend -1..1 over the patch's own Bender Range; the wheel and the pressure 0..1 */
void d50_set_bend(D50* d, float v) { d->bend = v; d->patch.set_bend_semis(v * d->bend_range); }
void d50_set_mod_wheel(D50* d, float v) { d->mod_wheel = v; d->patch.set_mod_wheel(v); }
void d50_set_aftertouch(D50* d, float v) { d->aftertouch = v; d->patch.set_aftertouch(v); }

int d50_voices(const D50* d) { return d->patch.voices_sounding(); }

void d50_process(D50* d, float* left, float* right, int frames) {
    apply_edits(*d);
    for (int i = 0; i < frames; ++i) {
        const double at = d->pos * kPhases;
        const int p = static_cast<int>(at);
        const float f = static_cast<float>(at - p);
        const float *a = d->sinc[p], *b = d->sinc[p + 1], *hl = d->hist[0] + d->head, *hr = d->hist[1] + d->head;
        float l = 0, r = 0;
        for (int t = 0; t < kTaps; ++t) {
            const float c = a[t] + f * (b[t] - a[t]);
            l += c * hl[t];
            r += c * hr[t];
        }
        left[i] = l;
        right[i] = r;
        for (d->pos += d->step; d->pos >= 1.0; d->pos -= 1.0) engine_sample(*d);
    }
}

}
