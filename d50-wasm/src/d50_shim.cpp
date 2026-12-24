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
constexpr int kKeyModeByte = 384 + 18;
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

struct D50 {
    d5::Patch patch;                    // LFO pointers point into it: never copied or moved
    std::unique_ptr<int16_t[]> pcm;     // decoded ROM space, null until both ROMs are in
    uint8_t bytes[kPatchBytes] = {};
    bool dirty = false;
    bool held[128] = {};
    bool pedalled[128] = {};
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
    std::memset(d->pedalled, 0, sizeof d->pedalled);
    for (int n = 0; n < 128; ++n) {
        if (d->held[n]) d->patch.note_off(n);
        d->held[n] = false;
    }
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
    d->bytes[position] = static_cast<uint8_t>(value);
    d->dirty = true;
}

int d50_get_byte(const D50* d, int position) {
    return position < 0 || position >= kPatchBytes ? 0 : d->bytes[position];
}

/* velocity 1-127 */
void d50_note_on(D50* d, int note, int velocity) {
    if (note < 0 || note > 127) return;
    apply_edits(*d);
    if (d->held[note]) d->patch.note_off(note);   // struck again: the engine frees a key's voices together
    d->pedalled[note] = false;
    d->held[note] = true;
    d->patch.note_on(note, (velocity < 1 ? 1 : velocity > 127 ? 127 : velocity) / 127.0f);
}

void d50_note_off(D50* d, int note) {
    if (note < 0 || note > 127 || !d->held[note]) return;
    if (d->pedal) { d->pedalled[note] = true; return; }
    d->held[note] = false;
    d->patch.note_off(note);
}

void d50_set_sustain(D50* d, int on) {
    d->pedal = on != 0;
    if (on) return;
    for (int n = 0; n < 128; ++n) {
        if (!d->pedalled[n]) continue;
        d->pedalled[n] = d->held[n] = false;
        d->patch.note_off(n);
    }
}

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
