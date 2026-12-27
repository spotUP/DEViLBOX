/**
 * C352Synth.cpp - Namco C352 PCM Sound Chip for WebAssembly
 * Based on MAME's C352 emulator by R. Belmont and superctr
 *
 * This is a standalone version that extracts the core synthesis algorithms
 * from MAME without the device framework dependencies.
 *
 * The C352 is a 32-voice PCM chip used in many Namco arcade games:
 * - Ridge Racer series
 * - Tekken series
 * - Time Crisis series
 * - Soul Calibur
 * - Ace Combat
 * - And many more System 11/12/22/23 games
 *
 * Features:
 * - 32 independent voices
 * - 8-bit linear PCM and 8-bit mu-law encoding
 * - 4-channel output (Front L/R, Rear L/R)
 * - Per-voice volume with ramping
 * - Phase inversion per channel
 * - Noise generator (LFSR)
 * - Bidirectional looping
 * - Sample interpolation
 *
 * License: BSD-3-Clause (MAME license)
 */

#include <utility>
#include <algorithm>
#include <cstdint>
#include <cmath>
#include <cstring>

#ifdef __EMSCRIPTEN__
#include <emscripten/bind.h>
#include <emscripten/val.h>
#endif

template<typename T>
inline T clamp_value(T val, T lo, T hi) {
    return (val < lo) ? lo : (val > hi) ? hi : val;
}

namespace devilbox {

// Voice flags from MAME
static constexpr uint16_t C352_FLG_BUSY     = 0x8000;  // Channel is busy
static constexpr uint16_t C352_FLG_KEYON    = 0x4000;  // Key on
static constexpr uint16_t C352_FLG_KEYOFF   = 0x2000;  // Key off
static constexpr uint16_t C352_FLG_LOOPTRG  = 0x1000;  // Loop trigger
static constexpr uint16_t C352_FLG_LOOPHIST = 0x0800;  // Loop history
static constexpr uint16_t C352_FLG_FM       = 0x0400;  // Frequency modulation
static constexpr uint16_t C352_FLG_PHASERL  = 0x0200;  // Rear left phase invert
static constexpr uint16_t C352_FLG_PHASEFL  = 0x0100;  // Front left phase invert
static constexpr uint16_t C352_FLG_PHASEFR  = 0x0080;  // Front/rear right phase invert
static constexpr uint16_t C352_FLG_LDIR     = 0x0040;  // Loop direction
static constexpr uint16_t C352_FLG_LINK     = 0x0020;  // Long format sample
static constexpr uint16_t C352_FLG_NOISE    = 0x0010;  // Play noise
static constexpr uint16_t C352_FLG_MULAW    = 0x0008;  // Mu-law encoding
static constexpr uint16_t C352_FLG_FILTER   = 0x0004;  // Disable filter/interpolation
static constexpr uint16_t C352_FLG_REVLOOP  = 0x0003;  // Loop backwards
static constexpr uint16_t C352_FLG_LOOP     = 0x0002;  // Loop forward
static constexpr uint16_t C352_FLG_REVERSE  = 0x0001;  // Play backwards

static constexpr int MAX_ROM_SIZE = 0x1000000;  // 16MB max ROM

/**
 * C352 Voice structure
 */
struct C352Voice {
    uint32_t pos;           // Current position (bank << 16 | offset)
    uint32_t counter;       // Phase counter

    int16_t sample;         // Current sample
    int16_t last_sample;    // Previous sample (for interpolation)

    uint16_t vol_f;         // Front volume (L << 8 | R)
    uint16_t vol_r;         // Rear volume (L << 8 | R)
    uint8_t curr_vol[4];    // Current ramped volumes [FL, FR, RL, RR]

    uint16_t freq;          // Frequency/pitch
    uint16_t flags;         // Control flags

    uint16_t wave_bank;     // Sample bank
    uint16_t wave_start;    // Sample start offset
    uint16_t wave_end;      // Sample end offset
    uint16_t wave_loop;     // Loop point offset

    bool default_wave;      // Plays the built-in wave, not the ROM
    int16_t note;           // MIDI note of the last noteOn, -1 for none
    uint32_t age;           // Note count at that noteOn: the newest has the largest
};

/**
 * C352 Parameter IDs
 */
enum class C352Param {
    MASTER_VOLUME = 0,

    PARAM_COUNT = 1
};

/**
 * C352 PCM Sound Chip - Standalone implementation
 */
class C352Synth {
public:
    static constexpr int MAX_OUTPUT_SAMPLES = 1024;
    static constexpr int NUM_VOICES = 32;

    C352Synth()
        : m_sample_rate(48000)
        , m_isInitialized(false)
        , m_master_volume(1.0f)
        , m_random(0x1234)
        , m_rom_size(0)
    {
        std::memset(m_voices, 0, sizeof(m_voices));
        std::memset(m_rom, 0, sizeof(m_rom));
    }

    void initialize(int sampleRate) {
        m_sample_rate = sampleRate;

        // Generate mu-law table (from MAME)
        int j = 0;
        for (int i = 0; i < 128; i++) {
            m_mulawtab[i] = j << 5;
            if (i < 16)
                j += 1;
            else if (i < 24)
                j += 2;
            else if (i < 48)
                j += 4;
            else if (i < 100)
                j += 8;
            else
                j += 16;
        }
        for (int i = 0; i < 128; i++) {
            m_mulawtab[i + 128] = (~m_mulawtab[i]) & 0xffe0;
        }

        // Reset all voices
        std::memset(m_voices, 0, sizeof(m_voices));
        setDefaultVoices();
        m_random = 0x1234;

        m_isInitialized = true;
    }

    /**
     * Load sample ROM data
     */
    void loadROM(uint32_t offset, const uint8_t* data, uint32_t size) {
        if (offset + size > MAX_ROM_SIZE) {
            size = MAX_ROM_SIZE - offset;
        }
        std::memcpy(&m_rom[offset], data, size);
        if (offset + size > m_rom_size) {
            m_rom_size = offset + size;
        }
    }

    /**
     * JavaScript wrapper for loadROM (takes pointer as uintptr_t)
     */
    void loadROMJS(uint32_t offset, uintptr_t dataPtr, uint32_t size) {
        const uint8_t* data = reinterpret_cast<const uint8_t*>(dataPtr);
        loadROM(offset, data, size);
    }

    /**
     * Point every voice at one cycle of a sawtooth. The wave lies outside the ROM, so a loaded ROM stays whole.
     */
    void setDefaultVoices() {
        for (int i = 0; i < WAVE_SIZE; i++) {
            m_wave[i] = static_cast<uint8_t>((i * 2 - (WAVE_SIZE - 1)) * 8);
        }

        for (int v = 0; v < NUM_VOICES; v++) {
            C352Voice* voice = &m_voices[v];
            voice->default_wave = true;
            voice->note = -1;
            voice->wave_end = WAVE_SIZE - 1; // The last sample, played before the loop
            voice->flags = C352_FLG_LOOP;
        }
    }

    /**
     * Configure a voice for sample playback
     */
    void configureVoice(int voice, uint16_t bank, uint16_t start, uint16_t end,
                       uint16_t loop, uint16_t freq, uint16_t flags) {
        if (voice < 0 || voice >= NUM_VOICES) return;

        C352Voice* v = &m_voices[voice];
        v->wave_bank = bank;
        v->wave_start = start;
        v->wave_end = end;
        v->wave_loop = loop;
        v->freq = freq;
        v->flags = flags;
        v->default_wave = false;
    }

    /**
     * Set voice volumes
     * @param vol_f Front volume (left << 8 | right)
     * @param vol_r Rear volume (left << 8 | right)
     */
    void setVoiceVolume(int voice, uint16_t vol_f, uint16_t vol_r) {
        if (voice < 0 || voice >= NUM_VOICES) return;
        m_voices[voice].vol_f = vol_f;
        m_voices[voice].vol_r = vol_r;
    }

    /**
     * Key on a voice
     */
    void keyOn(int voice) {
        if (voice < 0 || voice >= NUM_VOICES) return;

        C352Voice* v = &m_voices[voice];

        v->pos = (v->wave_bank << 16) | v->wave_start;
        v->sample = 0;
        v->last_sample = 0;
        v->counter = 0xffff;

        v->flags |= C352_FLG_BUSY;
        // LDIR too: a two-way loop leaves it set when its last note ended on the way back
        v->flags &= ~(C352_FLG_KEYON | C352_FLG_LOOPHIST | C352_FLG_LDIR);

        // Initialize volumes to target values instead of 0 (skip slow ramp for testing)
        v->curr_vol[0] = v->vol_f >> 8;   // Front Left
        v->curr_vol[1] = v->vol_f & 0xff; // Front Right
        v->curr_vol[2] = v->vol_r >> 8;   // Rear Left
        v->curr_vol[3] = v->vol_r & 0xff; // Rear Right
    }

    /**
     * Key off a voice
     */
    void keyOff(int voice) {
        if (voice < 0 || voice >= NUM_VOICES) return;

        m_voices[voice].flags &= ~(C352_FLG_BUSY | C352_FLG_KEYOFF);
        m_voices[voice].counter = 0xffff;
    }

    // One cycle of the default wave. The chip reads at most one sample per output sample, so a short cycle is needed.
    // shortcut: notes stop rising at sample rate / 16 (3000 Hz at 48 kHz), use a shorter wave for higher ones
    static constexpr int WAVE_SIZE = 16;

    /** The next note starts this many samples into its sample (pattern effect 9xx). Past the end it starts at the start. */
    void setSampleOffset(int offset) { m_sampleOffset = offset > 0 ? static_cast<uint32_t>(offset) : 0; }

    void noteOn(int note, int velocity) {
        const uint32_t startOffset = std::exchange(m_sampleOffset, 0u);
        if (!m_isInitialized || velocity == 0) return;

        // Find free voice
        for (int i = 0; i < NUM_VOICES; i++) {
            if (!(m_voices[i].flags & C352_FLG_BUSY)) {
                C352Voice* v = &m_voices[i];

                // 0x10000 is one sample per output sample, and one cycle is WAVE_SIZE samples
                double hz = 440.0 * std::pow(2.0, (note - 69) / 12.0);
                v->freq = static_cast<uint16_t>(std::min(65535.0, std::round(hz * WAVE_SIZE / m_sample_rate * 65536.0)));

                setVelocity(v, velocity);
                v->note = note;
                v->age = ++m_noteCount;
                keyOn(i);
                // The position runs to an exact match with wave_end, so it has to start inside the wave
                const bool reverse = (v->flags & C352_FLG_REVLOOP) == C352_FLG_REVERSE;  // a two-way loop starts forward
                const uint32_t length = (reverse ? v->wave_start - v->wave_end : v->wave_end - v->wave_start) & 0xffff;
                if (startOffset < length) v->pos += reverse ? 0u - startOffset : startOffset;
                return;
            }
        }
    }

    /** The level of the newest voice on this key, as if struck at this velocity, without a new attack. The chip ramps to it. */
    void setNoteVolume(int note, int velocity) {
        C352Voice* newest = nullptr;
        for (C352Voice& v : m_voices) {
            if ((v.flags & C352_FLG_BUSY) && v.note == note && (!newest || v.age > newest->age)) newest = &v;
        }
        if (newest) setVelocity(newest, clamp_value(velocity, 0, 127));
    }

    void noteOff(int note) {
        if (!m_isInitialized) return;

        for (int i = 0; i < NUM_VOICES; i++) {
            if ((m_voices[i].flags & C352_FLG_BUSY) && m_voices[i].note == note) {
                keyOff(i);
            }
        }
    }

    /** Starts the wave of every held voice again, as a key on written to a busy voice does. */
    void phaseReset() {
        for (int i = 0; i < NUM_VOICES; i++) {
            if (m_voices[i].flags & C352_FLG_BUSY) keyOn(i);
        }
    }

    void allNotesOff() {
        for (int i = 0; i < NUM_VOICES; i++) {
            m_voices[i].flags &= ~C352_FLG_BUSY;
        }
    }

    void setParameter(int paramId, float value) {
        auto param = static_cast<C352Param>(paramId);
        switch (param) {
            case C352Param::MASTER_VOLUME:
                m_master_volume = clamp_value(value, 0.0f, 2.0f);
                break;
            default:
                break;
        }
    }

    void process(float* outputL, float* outputR, int numSamples) {
        if (!m_isInitialized) {
            std::memset(outputL, 0, numSamples * sizeof(float));
            std::memset(outputR, 0, numSamples * sizeof(float));
            return;
        }

        for (int i = 0; i < numSamples; i++) {
            int32_t out[4] = { 0, 0, 0, 0 };

            // Process all 32 voices
            for (int j = 0; j < NUM_VOICES; j++) {
                C352Voice& v = m_voices[j];
                int16_t s = 0;

                if (v.flags & C352_FLG_BUSY) {
                    int32_t next_counter = v.counter + std::min<int32_t>(0xffff, std::lround(v.freq * m_bend));

                    // Fetch new sample when counter overflows
                    if (next_counter & 0x10000) {
                        fetchSample(v);
                    }

                    // Ramp volumes at specific intervals
                    if ((next_counter ^ v.counter) & 0x18000) {
                        rampVolume(v, 0, v.vol_f >> 8);
                        rampVolume(v, 1, v.vol_f & 0xff);
                        rampVolume(v, 2, v.vol_r >> 8);
                        rampVolume(v, 3, v.vol_r & 0xff);
                    }

                    v.counter = next_counter & 0xffff;
                    s = v.sample;

                    // Interpolate samples (if filter not disabled)
                    if ((v.flags & C352_FLG_FILTER) == 0) {
                        s = v.last_sample + ((v.counter * (v.sample - v.last_sample)) >> 16);
                    }
                }

                // Mix with phase inversion
                // Front Left
                out[0] += (((v.flags & C352_FLG_PHASEFL) ? -s : s) * v.curr_vol[0]) >> 8;
                // Front Right
                out[1] += (((v.flags & C352_FLG_PHASEFR) ? -s : s) * v.curr_vol[1]) >> 8;
                // Rear Left
                out[2] += (((v.flags & C352_FLG_PHASERL) ? -s : s) * v.curr_vol[2]) >> 8;
                // Rear Right
                out[3] += (((v.flags & C352_FLG_PHASEFR) ? -s : s) * v.curr_vol[3]) >> 8;
            }

            // Output as stereo (mix front and rear)
            // Scale down by 3 (MAME uses >> 3) and normalize
            float scale = m_master_volume / 32768.0f / 8.0f;
            outputL[i] = clamp_value((out[0] + out[2]) * scale, -1.0f, 1.0f);
            outputR[i] = clamp_value((out[1] + out[3]) * scale, -1.0f, 1.0f);
        }
    }

    // JavaScript wrapper for process() - converts uintptr_t to float pointers
    void processJS(uintptr_t outputLPtr, uintptr_t outputRPtr, int numSamples) {
        float* outputL = reinterpret_cast<float*>(outputLPtr);
        float* outputR = reinterpret_cast<float*>(outputRPtr);
        process(outputL, outputR, numSamples);
    }

    bool isInitialized() const { return m_isInitialized; }

    // Bends every sounding voice, in semitones
    void pitchBend(float semitones) {
        m_bend = std::pow(2.0, semitones / 12.0);
    }

private:
    static void setVelocity(C352Voice* v, int velocity) {
        const uint8_t vol = static_cast<uint8_t>((velocity / 127.0f) * 255);
        v->vol_f = v->vol_r = (vol << 8) | vol;  // L/R equal
    }

    uint32_t m_noteCount = 0;
    uint32_t m_sampleOffset = 0;  // Start of the next note, in samples
    double m_bend = 1.0;
    int m_sample_rate;
    bool m_isInitialized;
    float m_master_volume;

    C352Voice m_voices[NUM_VOICES];

    // Mu-law decoding table
    int16_t m_mulawtab[256];

    // Noise generator state
    uint16_t m_random;

    // Sample ROM
    uint8_t m_rom[MAX_ROM_SIZE];
    uint32_t m_rom_size;
    uint8_t m_wave[WAVE_SIZE];

    uint8_t readROM(uint32_t addr) const {
        if (addr < m_rom_size) {
            return m_rom[addr];
        }
        return 0;
    }

    void fetchSample(C352Voice& v) {
        v.last_sample = v.sample;

        if (v.flags & C352_FLG_NOISE) {
            // LFSR noise generator
            m_random = (m_random >> 1) ^ ((-(m_random & 1)) & 0xfff6);
            v.sample = m_random;
        } else {
            // The default wave is silent until a ROM is loaded
            int8_t s = static_cast<int8_t>(v.default_wave ? (m_rom_size ? m_wave[v.pos % WAVE_SIZE] : 0) : readROM(v.pos));

            if (v.flags & C352_FLG_MULAW) {
                v.sample = m_mulawtab[s & 0xff];
            } else {
                v.sample = s << 8;
            }

            uint16_t pos = v.pos & 0xffff;

            // Handle looping
            if ((v.flags & C352_FLG_LOOP) && (v.flags & C352_FLG_REVERSE)) {
                // Bidirectional loop
                if ((v.flags & C352_FLG_LDIR) && pos == v.wave_loop) {
                    v.flags &= ~C352_FLG_LDIR;
                } else if (!(v.flags & C352_FLG_LDIR) && pos == v.wave_end) {
                    v.flags |= C352_FLG_LDIR;
                }
                v.pos += (v.flags & C352_FLG_LDIR) ? -1 : 1;
            } else if (pos == v.wave_end) {
                // End of sample
                if ((v.flags & C352_FLG_LINK) && (v.flags & C352_FLG_LOOP)) {
                    v.pos = (v.wave_start << 16) | v.wave_loop;
                    v.flags |= C352_FLG_LOOPHIST;
                } else if (v.flags & C352_FLG_LOOP) {
                    v.pos = (v.pos & 0xff0000) | v.wave_loop;
                    v.flags |= C352_FLG_LOOPHIST;
                } else {
                    v.flags |= C352_FLG_KEYOFF;
                    v.flags &= ~C352_FLG_BUSY;
                    v.sample = 0;
                }
            } else {
                v.pos += (v.flags & C352_FLG_REVERSE) ? -1 : 1;
            }
        }
    }

    void rampVolume(C352Voice& v, int ch, uint8_t target) {
        int16_t delta = v.curr_vol[ch] - target;
        if (delta != 0) {
            v.curr_vol[ch] += (delta > 0) ? -1 : 1;
        }
    }
};

} // namespace devilbox

// ============================================================================
// Emscripten Bindings
// ============================================================================

#ifdef __EMSCRIPTEN__

using namespace devilbox;

EMSCRIPTEN_BINDINGS(c352_synth) {
    emscripten::class_<C352Synth>("C352Synth")
        .constructor<>()
        .function("initialize", &C352Synth::initialize)
        .function("loadROM", &C352Synth::loadROMJS)
        .function("configureVoice", &C352Synth::configureVoice)
        .function("setVoiceVolume", &C352Synth::setVoiceVolume)
        .function("keyOn", &C352Synth::keyOn)
        .function("keyOff", &C352Synth::keyOff)
        .function("noteOn", &C352Synth::noteOn)
        .function("setNoteVolume", &C352Synth::setNoteVolume)
        .function("setSampleOffset", &C352Synth::setSampleOffset)
        .function("pitchBend", &C352Synth::pitchBend)
        .function("noteOff", &C352Synth::noteOff)
        .function("allNotesOff", &C352Synth::allNotesOff)
        .function("phaseReset", &C352Synth::phaseReset)
        .function("setParameter", &C352Synth::setParameter)
        .function("process", &C352Synth::processJS)
        .function("isInitialized", &C352Synth::isInitialized);
}

#endif
