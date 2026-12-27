/**
 * FZSynth.cpp - Casio FZ Series PCM for WebAssembly
 * Based on MAME's fz_pcm emulator by Devin Acker
 *
 * This is a standalone extraction of the Casio FZ-1/FZ-20M PCM engine.
 * The FZ series (1987) was Casio's professional sampling synthesizer,
 * competing with the Fairlight CMI and Ensoniq Mirage.
 *
 * Hardware features:
 * - 8 voices of 16-bit PCM playback
 * - Fractional address stepping (13-bit fraction) for pitch control
 * - Forward and reverse playback
 * - Loop with trace (continuous) and skip (jump to start) modes
 * - Per-voice output enable, interrupt on loop
 * - Two gate arrays (GAA, GAB) for address generation & timing
 *
 * This WASM version adds:
 * - MIDI note-on/off with velocity
 * - Per-voice volume and panning
 * - ROM/sample loading via pointer
 * - Built-in waves, each a sum of at most 48 harmonics as on the FZ-1
 * - Stereo mixdown
 *
 * License: BSD-3-Clause (MAME license)
 */

#include <utility>
#include <cstdint>
#include <cmath>
#include <cstring>
#include <algorithm>

#ifdef __EMSCRIPTEN__
#include <emscripten/bind.h>
#include <emscripten/val.h>
#endif

#ifndef M_PI
#define M_PI 3.14159265358979323846
#endif

namespace devilbox {

// ============================================================================
// Constants (from MAME fz_pcm.h)
// ============================================================================

static constexpr int MAX_VOICES = 8;
static constexpr unsigned ADDR_FRAC_SHIFT = 13;
// Brings the built-in waves to the level of the other chips. The trim outside the chip stays 0: it would also raise saved songs on the loaded sample.
static constexpr float WAVE_GAIN = 8.0f;

// Voice flags (bit positions)
enum VoiceFlag {
    FLAG_PLAY    = 0,
    FLAG_LOOP    = 1,
    FLAG_REVERSE = 3,
    FLAG_OUTPUT  = 4,
    FLAG_INT     = 5,
    FLAG_XFADE   = 6,
};

// Parameter IDs for setParameter
enum FZParam {
    PARAM_VOLUME = 0,
    PARAM_FILTER_CUTOFF = 1,  // placeholder for future filter
    PARAM_ATTACK = 2,
    PARAM_RELEASE = 3,
    PARAM_LOOP_MODE = 4,      // 0=off, 1=forward, 2=reverse
    PARAM_WAVE = 5,           // 0=the loaded sample, 1.. = Wave
};

// ============================================================================
// Built-in waves. The FZ-1 makes its preset waves and its sine synthesis from 48 harmonics.
// The names Sawtooth, Square, Pulse, Double Sine, Saw Pulse and Random are the FZ-1 preset waves; the
// others are harmonic settings. src/components/instruments/curves/fzpcmCurves.ts draws the same formulas.
// ============================================================================

enum Wave { SAMPLE, SINE, TRIANGLE, SAWTOOTH, SQUARE, PULSE, DOUBLE_SINE, SAW_PULSE, RANDOM, ORGAN, SOFT_CLIP, RICH, WAVE_COUNT };

static constexpr int HARMONICS = 48;
// One table for each octave: a note reads the longest one it steps through at one sample per frame or
// less, so no harmonic lies above half the output rate.
static constexpr int ZONE_PERIOD[] = { 256, 128, 64, 32, 16, 8, 4 };
static constexpr int ZONES = 7;

struct Harmonic { double level, turns; };

static double scatter(int n) {
    const double x = std::sin(n * 12.9898) * 43758.5453;
    return x - std::floor(x);
}

static Harmonic harmonic(int wave, int h) {
    const bool odd = h & 1;
    switch (wave) {
        case SINE:        return { h == 1 ? 1.0 : 0.0, 0 };
        case TRIANGLE:    return { odd ? ((h / 2) & 1 ? -1.0 : 1.0) / (h * h) : 0.0, 0 };
        case SQUARE:      return { odd ? 1.0 / h : 0.0, 0 };
        case PULSE:       return { std::sin(M_PI * h / 4) / h, 0.25 };                       // a quarter of the cycle
        case DOUBLE_SINE: return { h <= 2 ? 1.0 : 0.0, 0 };
        case SAW_PULSE:   return odd ? Harmonic{ 2 / (M_PI * h * h), 0.25 } : Harmonic{ 1.0 / h, 0 }; // a saw in half the cycle, then rest
        case RANDOM:      return { h == 1 ? 1.0 : scatter(h), scatter(h + HARMONICS) };
        case ORGAN:       return { h <= 4 ? 1.0 / h : h == 6 || h == 8 ? 0.15 : 0.0, 0 };
        case SOFT_CLIP:   return { odd ? std::pow(0.7, h) / h : 0.0, 0 };                    // a sine through an arctangent
        case RICH:        return { 1 / std::sqrt(h), h * h / (2.0 * HARMONICS) };
        default:          return { 1.0 / h, 0 };                                             // sawtooth
    }
}

// ============================================================================
// Voice structure (extracted from MAME fz_pcm_device::voice_t)
// ============================================================================

struct FZVoice {
    uint16_t flags = 0;

    uint32_t addr_start = 0, addr_end = 0;
    uint32_t loop_start = 0, loop_end = 0;
    uint8_t  loop_start_fine = 0;
    uint32_t loop_len = 0;
    uint8_t  loop_trace = 1;
    uint16_t loop_xfade = 0;

    uint32_t pitch = 0;            // wider than the chip's 16 bits: a loaded sample can step more than 8 samples per frame
    const int16_t* wave = nullptr; // the built-in wave this note plays, null = the loaded sample
    int      zone = 0;             // its table
    uint32_t sample_end = 0;       // length of the loaded sample
    uint32_t addr = 0, addr_frac = 0;
    int16_t  sample = 0, sample_last = 0;

    // WASM additions for MIDI control
    bool     active = false;
    int      midi_note = -1;
    float    velocity = 0.0f;
    float    volume = 1.0f;
    float    pan = 0.5f;       // 0=left, 1=right
    float    env = 0.0f;       // simple envelope
    bool     in_release = false;
    float    attack_rate = 0.01f;
    float    release_rate = 0.002f;

    void reset() {
        flags = 0;
        addr_start = addr_end = 0;
        loop_start = loop_end = 0;
        loop_start_fine = 0;
        loop_len = 0;
        loop_trace = 1;
        loop_xfade = 0;
        pitch = 0;
        addr = addr_frac = 0;
        sample = sample_last = 0;
        active = false;
        midi_note = -1;
        velocity = 0.0f;
        env = 0.0f;
        in_release = false;
    }

    // Extracted from MAME fz_pcm_device::voice_t::update()
    bool update() {
        bool looped = false;

        while (addr_frac >= (1u << ADDR_FRAC_SHIFT)) {
            addr_frac -= (1u << ADDR_FRAC_SHIFT);

            if (!(flags & (1 << FLAG_REVERSE))) {
                if (addr < addr_end) {
                    addr++;
                    if ((flags & (1 << FLAG_LOOP)) && addr >= loop_end) {
                        looped = !!(flags & (1 << FLAG_INT));
                        if (loop_trace) {
                            addr = loop_start + (addr - loop_end);
                            addr_frac += loop_start_fine << (ADDR_FRAC_SHIFT - 8);
                        } else {
                            addr = loop_start;
                            addr_frac = loop_start_fine << (ADDR_FRAC_SHIFT - 8);
                            flags &= ~(1 << FLAG_INT);
                        }
                    }
                } else {
                    flags &= ~(1 << FLAG_PLAY);
                }
            } else if (flags & (1 << FLAG_LOOP)) {
                // Not in the chip, which plays backwards once: Loop = Reverse repeats
                addr = addr > loop_start ? addr - 1 : loop_end - 1;
            } else {
                if (addr > addr_end)
                    addr--;
                else
                    flags &= ~(1 << FLAG_PLAY);
            }
        }
        return looped;
    }
};

// ============================================================================
// FZSynth — Main synthesis class
// ============================================================================

class FZSynth {
public:
    static constexpr int MAX_POLY = MAX_VOICES;

    FZSynth() {
        m_sampleRate = 48000.0; // the two rates below are steps per sample at 48000 Hz, 9 ms and 276 ms
        m_romData = nullptr;
        m_romSize = 0;
        m_globalVolume = 200;
        m_globalAttack = 1.0f / (0.01f * 44100.0f);
        m_globalRelease = 1.0f / (0.3f * 44100.0f);

        for (int i = 0; i < MAX_POLY; i++)
            m_voices[i].reset();
        buildWaves();
    }

    void setSampleRate(int sr) {
        // The envelope steps are per output sample
        const float scale = static_cast<float>(m_sampleRate / sr);
        m_globalAttack *= scale;
        m_globalRelease *= scale;
        m_sampleRate = static_cast<double>(sr);
    }

    int getSampleRate() const {
        return static_cast<int>(m_sampleRate);
    }

    // ── ROM / Sample loading ─────────────────────────────────────────────

    void loadROM(uintptr_t dataPtr, int size) {
        m_romData = reinterpret_cast<const int16_t*>(dataPtr);
        m_romSize = size / 2; // size in bytes → count of int16 samples
    }

    /** `rate` samples per second sound as MIDI note `baseNote`. */
    void loadSample(int voice, uintptr_t dataPtr, int sizeBytes, double rate, int baseNote) {
        if (voice < 0 || voice >= MAX_POLY) return;
        setSamplePitch(rate, baseNote);
        // Load sample data for a specific voice — set up address range
        FZVoice& v = m_voices[voice];
        // Store in the global ROM buffer (voice addresses into it)
        // For simplicity, each voice's sample is loaded as the global ROM
        m_romData = reinterpret_cast<const int16_t*>(dataPtr);
        m_romSize = sizeBytes / 2;
        v.sample_end = m_romSize;
        if (v.wave) return; // the note that sounds is not on the sample
        v.addr_start = 0;
        v.addr_end = m_romSize;
        v.loop_start = 0;
        v.loop_end = m_romSize;
        v.addr = 0;
        v.addr_frac = 0;
        v.sample = v.sample_last = 0;
    }

    void loadSampleAll(uintptr_t dataPtr, int sizeBytes, double rate, int baseNote) {
        setSamplePitch(rate, baseNote);
        m_romData = reinterpret_cast<const int16_t*>(dataPtr);
        m_romSize = sizeBytes / 2;
        for (int i = 0; i < MAX_POLY; i++) {
            FZVoice& v = m_voices[i];
            v.sample_end = m_romSize;
            if (v.wave) continue;
            v.addr_start = 0;
            v.addr_end = m_romSize;
            v.loop_start = 0;
            v.loop_end = m_romSize;
        }
    }

    // ── MIDI control ─────────────────────────────────────────────────────

    /** The next note starts this many samples into its sample (pattern effect 9xx). Past the end it starts at the start. */
    void setSampleOffset(int offset) { m_sampleOffset = offset > 0 ? static_cast<uint32_t>(offset) : 0; }

    void noteOn(int note, int velocity) {
        const uint32_t startOffset = std::exchange(m_sampleOffset, 0u);
        if (velocity == 0) { noteOff(note); return; }

        int vi = findFreeVoice(note);
        FZVoice& v = m_voices[vi];

        v.active = true;
        v.midi_note = note;
        v.velocity = velocity / 127.0f;
        v.in_release = false;
        v.env = 0.0f;
        v.attack_rate = m_globalAttack;
        v.release_rate = m_globalRelease;

        // FZ pitch register: 1 << ADDR_FRAC_SHIFT = one sample per output frame
        v.pitch = samplePitch(note);
        v.wave = nullptr;
        uint32_t end = v.sample_end;
        if (m_wave != SAMPLE) {
            const double hz = 440.0 * std::pow(2.0, (note - 69) / 12.0);
            v.zone = 0;
            while (v.zone < ZONES - 1 && ZONE_PERIOD[v.zone] * hz > m_sampleRate) v.zone++;
            v.wave = m_waves[m_wave][v.zone];
            end = ZONE_PERIOD[v.zone];
            v.pitch = static_cast<uint32_t>(std::round((1 << ADDR_FRAC_SHIFT) * end * hz / m_sampleRate));
        }
        v.addr_start = v.loop_start = 0;
        v.addr_end = v.loop_end = end;

        // Start playback. A built-in wave is one cycle, so it always loops forward
        v.flags = (1 << FLAG_PLAY) | (1 << FLAG_OUTPUT) | (v.wave || !end ? 1 << FLAG_LOOP : loopFlags());
        const uint32_t offset = startOffset < end ? startOffset : 0;
        v.addr = v.flags & (1 << FLAG_REVERSE) ? end - 1 - offset : offset;
        v.addr_frac = 0;
        v.sample = v.sample_last = 0;
    }

    /** The level of the newest voice on this key, as if struck at this velocity, without a new attack. */
    void setNoteVolume(int note, int velocity) {
        for (int i = 0; i < MAX_POLY; i++) {
            if (m_voices[i].active && m_voices[i].midi_note == note) m_voices[i].velocity = std::clamp(velocity, 0, 127) / 127.0f;
        }
    }

    void noteOff(int note) {
        for (int i = 0; i < MAX_POLY; i++) {
            if (m_voices[i].active && m_voices[i].midi_note == note && !m_voices[i].in_release) {
                m_voices[i].in_release = true;
            }
        }
    }

    void allNotesOff() {
        for (int i = 0; i < MAX_POLY; i++) {
            m_voices[i].active = false;
            m_voices[i].flags = 0;
            m_voices[i].env = 0.0f;
        }
    }

    // ── Parameters ───────────────────────────────────────────────────────

    void setParameter(int paramId, double value) {
        switch (paramId) {
            case PARAM_VOLUME:
                m_globalVolume = static_cast<uint8_t>(std::max(0.0, std::min(255.0, value)));
                break;
            case PARAM_FILTER_CUTOFF:
                // Simple lowpass via envelope speed (placeholder — no real filter in FZ hardware)
                break;
            case PARAM_ATTACK: {
                // value is attack time in seconds
                double attackSec = std::max(0.001, value);
                m_globalAttack = static_cast<float>(1.0 / (attackSec * m_sampleRate));
                break;
            }
            case PARAM_RELEASE: {
                // value is release time in seconds
                double releaseSec = std::max(0.001, value);
                m_globalRelease = static_cast<float>(1.0 / (releaseSec * m_sampleRate));
                break;
            }
            case PARAM_LOOP_MODE:
                // 0=off, 1=forward loop, 2=reverse loop, for the loaded sample
                m_loopMode = static_cast<int>(value);
                for (FZVoice& v : m_voices)
                    if (!v.wave) v.flags = (v.flags & ~((1 << FLAG_LOOP) | (1 << FLAG_REVERSE))) | loopFlags();
                break;
            case PARAM_WAVE:
                m_wave = static_cast<int>(std::max(0.0, std::min(WAVE_COUNT - 1.0, value)));
                // A sounding wave changes at once; a change to or from the loaded sample starts with the next note
                if (m_wave != SAMPLE)
                    for (FZVoice& v : m_voices)
                        if (v.wave) v.wave = m_waves[m_wave][v.zone];
                break;
        }
    }

    void controlChange(int cc, int value) {
        switch (cc) {
            case 7:  // Volume
                m_globalVolume = value * 2;
                break;
            case 10: // Pan
                for (int i = 0; i < MAX_POLY; i++)
                    m_voices[i].pan = value / 127.0f;
                break;
        }
    }

    void pitchBend(int value) {
        // value: -8192 to 8191, ±2 semitones
        m_pitchBendFactor = std::pow(2.0, (value / 8192.0) * 2.0 / 12.0);
    }

    void programChange(int program) {
        // Could select sample banks
    }

    void writeRegister(int offset, int value) {
        // Direct register access (for hardware UI)
    }

    // ── Audio rendering ──────────────────────────────────────────────────

    void process(uintptr_t outLPtr, uintptr_t outRPtr, int numSamples) {
        float* outL = reinterpret_cast<float*>(outLPtr);
        float* outR = reinterpret_cast<float*>(outRPtr);

        const float masterVol = m_globalVolume / 255.0f;

        for (int s = 0; s < numSamples; s++) {
            float mixL = 0.0f, mixR = 0.0f;

            for (int i = 0; i < MAX_POLY; i++) {
                FZVoice& v = m_voices[i];
                if (!v.active) continue;

                // Envelope
                if (!v.in_release) {
                    v.env += v.attack_rate;
                    if (v.env > 1.0f) v.env = 1.0f;
                } else {
                    v.env -= v.release_rate;
                    if (v.env <= 0.0f) {
                        v.env = 0.0f;
                        v.active = false;
                        v.flags &= ~(1 << FLAG_PLAY);
                        continue;
                    }
                }

                // Sample playback (from MAME sound_stream_update)
                if (v.flags & (1 << FLAG_PLAY)) {
                    v.addr_frac += static_cast<uint32_t>(v.pitch * m_pitchBendFactor + 0.5);
                    if (v.addr_frac >= (1u << ADDR_FRAC_SHIFT)) {
                        v.sample_last = v.sample;
                        if (v.wave)
                            v.sample = v.addr < v.addr_end ? v.wave[v.addr] : 0;
                        else if (v.addr < static_cast<uint32_t>(m_romSize))
                            v.sample = m_romData[v.addr];
                        else
                            v.sample = 0;
                        v.update();
                    }

                    // Check if playback stopped
                    if (!(v.flags & (1 << FLAG_PLAY))) {
                        v.active = false;
                        continue;
                    }
                }

                // Interpolated output (from MAME)
                float sampleOut = 0.0f;
                if (v.flags & (1 << FLAG_OUTPUT)) {
                    const uint8_t frac = (v.addr_frac >> (ADDR_FRAC_SHIFT - 3)) & 7;
                    int16_t interp = v.sample_last + static_cast<int32_t>(v.sample - v.sample_last) * frac / 8;
                    sampleOut = interp / 32768.0f;
                    if (v.wave) sampleOut *= WAVE_GAIN;
                }

                float gain = v.env * v.velocity * masterVol;
                mixL += sampleOut * gain * (1.0f - v.pan);
                mixR += sampleOut * gain * v.pan;
            }

            outL[s] = mixL;
            outR[s] = mixR;
        }
    }

    uintptr_t getOutL() const { return 0; } // Not used — process writes directly
    uintptr_t getOutR() const { return 0; }

    void getVoiceStatus(uintptr_t outPtr, int maxVoices) {
        int* out = reinterpret_cast<int*>(outPtr);
        int count = std::min(maxVoices, MAX_POLY);
        for (int i = 0; i < count; i++) {
            const FZVoice& v = m_voices[i];
            out[i * 4 + 0] = v.active ? 1 : 0;
            out[i * 4 + 1] = v.midi_note;
            out[i * 4 + 2] = static_cast<int>(v.env * 255);
            out[i * 4 + 3] = v.in_release ? 1 : 0;
        }
    }

private:
    uint32_t m_sampleOffset = 0;  // Start of the next note, in samples
    double   m_sampleRate;
    FZVoice  m_voices[MAX_POLY];
    uint8_t  m_globalVolume;
    float    m_globalAttack;
    float    m_globalRelease;
    double   m_pitchBendFactor = 1.0;

    const int16_t* m_romData;
    int      m_romSize; // in samples (int16 count)
    double   m_romRate = 44100.0; // samples per second that sound as m_romNote
    int      m_romNote = 60;
    int      m_loopMode = 1;

    int      m_wave = SAMPLE;
    int16_t  m_waves[WAVE_COUNT][ZONES][ZONE_PERIOD[0]] = {};

    uint16_t loopFlags() const {
        return m_loopMode == 0 ? 0 : (1 << FLAG_LOOP) | (m_loopMode == 1 ? 0 : 1 << FLAG_REVERSE);
    }

    void setSamplePitch(double rate, int baseNote) {
        m_romRate = rate;
        m_romNote = baseNote;
        for (FZVoice& v : m_voices)
            if (!v.wave) v.pitch = samplePitch(v.midi_note);
    }

    uint32_t samplePitch(int note) const {
        return static_cast<uint32_t>(std::round((1 << ADDR_FRAC_SHIFT) * m_romRate / m_sampleRate * std::pow(2.0, (note - m_romNote) / 12.0)));
    }

    void buildWaves() {
        for (int wave = SINE; wave < WAVE_COUNT; wave++) {
            double scale = 0; // from the longest table, so that every octave has one level
            for (int zone = 0; zone < ZONES; zone++) {
                const int period = ZONE_PERIOD[zone];
                double sum[ZONE_PERIOD[0]] = {};
                for (int h = 1; h <= HARMONICS && h < period / 2; h++) {
                    const Harmonic a = harmonic(wave, h);
                    if (a.level == 0) continue;
                    for (int i = 0; i < period; i++)
                        sum[i] += a.level * std::sin(2 * M_PI * (static_cast<double>(h) * i / period + a.turns));
                }
                if (zone == 0) {
                    double peak = 0, power = 0;
                    for (double s : sum) { peak = std::max(peak, std::fabs(s)); power += s * s; }
                    scale = 32767 * std::min(0.32 / std::sqrt(power / period), 0.95 / peak);
                }
                for (int i = 0; i < period; i++)
                    m_waves[wave][zone][i] = static_cast<int16_t>(std::max(-32767.0, std::min(32767.0, std::round(sum[i] * scale))));
            }
        }
    }

    int findFreeVoice(int midiNote) {
        // Reuse voice already playing this note
        for (int i = 0; i < MAX_POLY; i++)
            if (m_voices[i].midi_note == midiNote) return i;
        // Find free voice
        for (int i = 0; i < MAX_POLY; i++)
            if (!m_voices[i].active) return i;
        // Steal releasing voice with lowest envelope
        int best = 0; float bestEnv = 2.0f;
        for (int i = 0; i < MAX_POLY; i++)
            if (m_voices[i].in_release && m_voices[i].env < bestEnv) { best = i; bestEnv = m_voices[i].env; }
        if (bestEnv < 2.0f) return best;
        return 0;
    }
};

} // namespace devilbox

#ifdef __EMSCRIPTEN__
using namespace devilbox;
EMSCRIPTEN_BINDINGS(FZSynth) {
    emscripten::class_<FZSynth>("FZSynth")
        .constructor<>()
        .function("setSampleRate", &FZSynth::setSampleRate)
        .function("getSampleRate", &FZSynth::getSampleRate)
        .function("noteOn", &FZSynth::noteOn)
        .function("setSampleOffset", &FZSynth::setSampleOffset)
        .function("noteOff", &FZSynth::noteOff)
        .function("setNoteVolume", &FZSynth::setNoteVolume)
        .function("allNotesOff", &FZSynth::allNotesOff)
        .function("setParameter", &FZSynth::setParameter)
        .function("controlChange", &FZSynth::controlChange)
        .function("pitchBend", &FZSynth::pitchBend)
        .function("programChange", &FZSynth::programChange)
        .function("writeRegister", &FZSynth::writeRegister)
        .function("loadROM", &FZSynth::loadROM)
        .function("loadSample", &FZSynth::loadSample)
        .function("loadSampleAll", &FZSynth::loadSampleAll)
        .function("process", &FZSynth::process)
        .function("getVoiceStatus", &FZSynth::getVoiceStatus);
}
#endif
