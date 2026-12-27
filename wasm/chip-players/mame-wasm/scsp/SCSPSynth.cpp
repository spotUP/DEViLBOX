/**
 * SCSPSynth.cpp - Sega Saturn SCSP (YMF292-F) for WebAssembly
 * Based on MAME's SCSP emulator by ElSemi and R. Belmont
 *
 * This is a standalone implementation that provides the core SCSP functionality
 * without the MAME device framework dependencies.
 *
 * The SCSP is a 32-voice sampler with:
 * - PCM playback (8-bit and 16-bit)
 * - FM synthesis capability
 * - ADSR envelope generator
 * - LFO for pitch and amplitude modulation
 * - Built-in DSP for effects
 *
 * License: BSD-3-Clause (MAME license)
 */

#include <utility>
#include <cstdint>
#include <cmath>
#include <cstring>
#include <algorithm>
#include <vector>
#include <unordered_map>

#ifdef __EMSCRIPTEN__
#include <emscripten/bind.h>
#include <emscripten/val.h>
#endif

#ifndef M_PI
#define M_PI 3.14159265358979323846
#endif

// Helper for clamp
template<typename T>
inline T clamp_value(T val, T lo, T hi) {
    return (val < lo) ? lo : (val > hi) ? hi : val;
}

namespace devilbox {

// Type definitions
using u8 = uint8_t;
using u16 = uint16_t;
using u32 = uint32_t;
using u64 = uint64_t;
using s8 = int8_t;
using s16 = int16_t;
using s32 = int32_t;
using s64 = int64_t;

// SCSP Constants
static constexpr int SCSP_SLOTS = 32;
static constexpr size_t SAMPLE_RAM_SIZE = 512 * 1024;  // 512KB sample RAM
static constexpr int SHIFT = 12;
static constexpr int EG_SHIFT = 16;
static constexpr int LFO_SHIFT = 8;
static constexpr int DEFAULT_WAVE_SAMPLES = 256;  // Single-cycle waveform samples
static constexpr int DEFAULT_WAVE_BYTES = DEFAULT_WAVE_SAMPLES * 2;  // 16-bit = 2 bytes

// Envelope times in ms (from MAME)
static const double ARTimes[64] = {
    100000, 100000, 8100.0, 6900.0, 6000.0, 4800.0, 4000.0, 3400.0,
    3000.0, 2400.0, 2000.0, 1700.0, 1500.0, 1200.0, 1000.0, 860.0,
    760.0, 600.0, 500.0, 430.0, 380.0, 300.0, 250.0, 220.0,
    190.0, 150.0, 130.0, 110.0, 95.0, 76.0, 63.0, 55.0,
    47.0, 38.0, 31.0, 27.0, 24.0, 19.0, 15.0, 13.0,
    12.0, 9.4, 7.9, 6.8, 6.0, 4.7, 3.8, 3.4,
    3.0, 2.4, 2.0, 1.8, 1.6, 1.3, 1.1, 0.93,
    0.85, 0.65, 0.53, 0.44, 0.40, 0.35, 0.0, 0.0
};

static const double DRTimes[64] = {
    100000, 100000, 118200.0, 101300.0, 88600.0, 70900.0, 59100.0, 50700.0,
    44300.0, 35500.0, 29600.0, 25300.0, 22200.0, 17700.0, 14800.0, 12700.0,
    11100.0, 8900.0, 7400.0, 6300.0, 5500.0, 4400.0, 3700.0, 3200.0,
    2800.0, 2200.0, 1800.0, 1600.0, 1400.0, 1100.0, 920.0, 790.0,
    690.0, 550.0, 460.0, 390.0, 340.0, 270.0, 230.0, 200.0,
    170.0, 140.0, 110.0, 98.0, 85.0, 68.0, 57.0, 49.0,
    43.0, 34.0, 28.0, 25.0, 22.0, 18.0, 14.0, 12.0,
    11.0, 8.5, 7.1, 6.1, 5.4, 4.3, 3.6, 3.1
};

// Envelope states
enum class EGState { ATTACK, DECAY1, DECAY2, RELEASE };

/**
 * SCSP Slot (Voice) structure
 */
struct SCSPSlot {
    // Sample parameters
    u32 sampleAddr = 0;      // Sample start address in RAM
    u32 loopStart = 0;       // Loop start (LSA), in samples from sampleAddr
    u32 loopEnd = 0;         // Loop end (LEA), in samples from sampleAddr
    bool loop = false;       // Loop enable
    bool pcm8bit = false;    // 8-bit mode (vs 16-bit)

    // Pitch
    int octave = 0;          // Octave (-8 to +7)
    u16 fns = 0;             // Frequency number (10-bit)
    u64 curAddr = 0;         // Position in samples from sampleAddr (16 fraction bits)
    u32 step = 0;            // Samples per output sample (16 fraction bits)

    // Envelope
    EGState egState = EGState::RELEASE;
    s32 egVolume = 0;        // Current envelope volume
    s32 egAR = 0;            // Attack rate
    s32 egD1R = 0;           // Decay 1 rate
    s32 egD2R = 0;           // Decay 2 rate
    s32 egRR = 0;            // Release rate
    s32 egDL = 0;            // Decay level (sustain)
    u8 totalLevel = 0;       // Total level (volume)

    // LFO
    u16 lfoPhase = 0;
    u32 lfoStep = 0;
    u8 lfoFreq = 0;
    u8 lfoPitchDepth = 0;
    u8 lfoAmpDepth = 0;

    // Pan
    u8 pan = 16;             // 0-31, 16 = center

    // State
    bool active = false;
    bool keyOn = false;
    s16 out[2] = {0, 0};     // Last two outputs, newest first (the modulation input)
    u8 mdl = 0;              // Modulation level (MDL) of the slot on itself, 0 = off
    int midiNote = 0;
};

/**
 * SCSP Parameter IDs
 */
enum class SCSPParam {
    MASTER_VOLUME = 0,
    PARAM_COUNT = 1
};

/**
 * SCSP Synthesizer - Standalone implementation
 */
class SCSPSynth {
public:
    static constexpr int MAX_OUTPUT_SAMPLES = 1024;
    static constexpr u32 SCSP_CLOCK = 22579200;  // Saturn SCSP clock

    SCSPSynth()
        : m_sampleRate(44100)
        , m_isInitialized(false)
        , m_masterVolume(1.0f)
        , m_sampleRAM(SAMPLE_RAM_SIZE, 0)
    {
        std::fill(std::begin(m_slots), std::end(m_slots), SCSPSlot());
    }

    void initialize(int sampleRate) {
        m_sampleRate = sampleRate;

        // Initialize envelope tables
        initEnvelopeTables();

        // Initialize LFO tables
        initLFOTables();

        // Initialize pan tables
        initPanTables();

        // Generate default sawtooth waveform at RAM offset 0
        generateDefaultWaveform();

        m_isInitialized = true;
    }

    bool isInitialized() const { return m_isInitialized; }
    int getSampleRate() const { return m_sampleRate; }

    /**
     * Load sample data into SCSP RAM
     * Saturn SCSP uses big-endian 16-bit samples
     */
    void loadSample(uint32_t offset, const uint8_t* data, size_t size) {
        if (offset + size > m_sampleRAM.size()) {
            size = m_sampleRAM.size() - offset;
        }
        std::memcpy(m_sampleRAM.data() + offset, data, size);
    }

    void loadSampleJS(uint32_t offset, uintptr_t dataPtr, size_t size) {
        const uint8_t* data = reinterpret_cast<const uint8_t*>(dataPtr);
        loadSample(offset, data, size);
    }

    /**
     * Configure a slot for playback
     */
    void configureSlot(int slot, uint32_t sampleAddr, uint32_t loopStart,
                       uint32_t loopEnd, bool loop, bool is8bit) {
        if (slot < 0 || slot >= SCSP_SLOTS) return;

        SCSPSlot& s = m_slots[slot];
        s.sampleAddr = sampleAddr;
        s.loopStart = loopStart;
        s.loopEnd = loopEnd;
        s.loop = loop;
        s.pcm8bit = is8bit;
    }

    /** The next note starts this many samples into its sample (pattern effect 9xx). Past the end it starts at the start. */
    void setSampleOffset(int offset) { m_sampleOffset = offset > 0 ? static_cast<uint32_t>(offset) : 0; }

    void noteOn(int midiNote, int velocity) {
        const uint32_t startOffset = std::exchange(m_sampleOffset, 0u);
        if (!m_isInitialized || velocity == 0) {
            noteOff(midiNote);
            return;
        }

        // Find a free slot
        int slot = findFreeSlot();
        if (slot < 0) return;

        SCSPSlot& s = m_slots[slot];

        // Compute playback step from MIDI note frequency.
        // Default waveform is DEFAULT_WAVE_SAMPLES samples per cycle.
        s.midiNote = midiNote;
        computeSlotStep(s);

        // Set envelope based on velocity
        s.totalLevel = 255 - (velocity * 2);
        s.egAR = m_artable[31];  // Fast attack
        s.egD1R = m_drtable[20];
        s.egD2R = m_drtable[10];
        s.egRR = m_drtable[25];
        s.egDL = 16;  // Sustain level

        // Reset playback position
        s.curAddr = startOffset < s.loopEnd ? static_cast<u64>(startOffset) << 16 : 0;
        s.out[0] = s.out[1] = 0;
        s.mdl = 0;

        // Start envelope
        s.egState = EGState::ATTACK;
        s.egVolume = 0;

        s.keyOn = true;
        s.active = true;

        m_noteSlotMap[midiNote] = slot;
    }

    /** The level of the newest voice on this key, as if struck at this velocity, without a new attack. */
    void setNoteVolume(int note, int velocity) {
        const auto it = m_noteSlotMap.find(note);
        if (it != m_noteSlotMap.end()) m_slots[it->second].totalLevel = 255 - std::clamp(velocity, 0, 127) * 2;
    }

    void noteOff(int midiNote) {
        auto it = m_noteSlotMap.find(midiNote);
        if (it == m_noteSlotMap.end()) return;

        int slot = it->second;
        if (slot >= 0 && slot < SCSP_SLOTS) {
            m_slots[slot].keyOn = false;
            m_slots[slot].egState = EGState::RELEASE;
        }
        m_noteSlotMap.erase(it);
    }

    void allNotesOff() {
        for (int i = 0; i < SCSP_SLOTS; i++) {
            m_slots[i].keyOn = false;
            m_slots[i].egState = EGState::RELEASE;
        }
        m_noteSlotMap.clear();
    }

    void setParameter(int paramId, float value) {
        if (!m_isInitialized) return;

        switch (static_cast<SCSPParam>(paramId)) {
            case SCSPParam::MASTER_VOLUME:
                m_masterVolume = clamp_value(value, 0.0f, 1.0f);
                break;
            default:
                break;
        }
    }

    float getParameter(int paramId) const {
        switch (static_cast<SCSPParam>(paramId)) {
            case SCSPParam::MASTER_VOLUME:
                return m_masterVolume;
            default:
                return 0.0f;
        }
    }

    void controlChange(int cc, int value) {
        if (!m_isInitialized) return;

        switch (cc) {
            case 7:  // Volume
                m_masterVolume = value / 127.0f;
                break;
            case 123: // All notes off
                allNotesOff();
                break;
        }
    }

    void pitchBend(int value) {
        m_pitchBend = value; // -8192 to +8192
        for (int i = 0; i < SCSP_SLOTS; i++) {
            if (m_slots[i].active) {
                computeSlotStep(m_slots[i]);
            }
        }
    }

    /**
     * Feedback 0-7 of the held notes: each slot takes its own output as modulation
     * input (MDXSL and MDYSL on itself). 0 is off. 1 to 7 are hardware MDL steps 5 to 11,
     * each twice as deep as the one before. Those steps are for a 1024-sample wave; the built-in wave has
     * 256 samples, so the same depth is two steps lower.
     */
    void setFeedback(int feedback) {
        const int fb = clamp_value(feedback, 0, 7);
        for (SCSPSlot& s : m_slots) {
            if (s.keyOn) s.mdl = fb > 0 ? static_cast<u8>(fb + 2) : 0;
        }
    }

    void programChange(int program) {
        // Could load preset configurations
    }

    void process(float* outputL, float* outputR, int numSamples) {
        if (!outputL || !outputR || numSamples <= 0) return;

        if (numSamples > MAX_OUTPUT_SAMPLES) {
            numSamples = MAX_OUTPUT_SAMPLES;
        }

        if (!m_isInitialized) {
            std::memset(outputL, 0, numSamples * sizeof(float));
            std::memset(outputR, 0, numSamples * sizeof(float));
            return;
        }

        // Clear output buffers
        std::memset(outputL, 0, numSamples * sizeof(float));
        std::memset(outputR, 0, numSamples * sizeof(float));

        // Process each slot
        for (int slot = 0; slot < SCSP_SLOTS; slot++) {
            if (!m_slots[slot].active) continue;
            processSlot(slot, outputL, outputR, numSamples);
        }

        // Apply master volume
        for (int i = 0; i < numSamples; i++) {
            outputL[i] *= m_masterVolume;
            outputR[i] *= m_masterVolume;
        }
    }

    void processJS(uintptr_t outputLPtr, uintptr_t outputRPtr, int numSamples) {
        float* outputL = reinterpret_cast<float*>(outputLPtr);
        float* outputR = reinterpret_cast<float*>(outputRPtr);
        process(outputL, outputR, numSamples);
    }

private:
    uint32_t m_sampleOffset = 0;  // Start of the next note, in samples
    /**
     * Generate a default single-cycle sawtooth waveform at RAM offset 0
     * and configure all 32 slots to use it with looping enabled.
     */
    void generateDefaultWaveform() {
        for (int i = 0; i < DEFAULT_WAVE_SAMPLES; i++) {
            // Sawtooth: linearly from -32768 to +32767
            s16 val = static_cast<s16>(-32768 + (65535 * i / DEFAULT_WAVE_SAMPLES));
            // Store as big-endian 16-bit
            m_sampleRAM[i * 2]     = static_cast<u8>((val >> 8) & 0xFF);
            m_sampleRAM[i * 2 + 1] = static_cast<u8>(val & 0xFF);
        }

        // Configure all 32 slots to use the default waveform
        for (int slot = 0; slot < SCSP_SLOTS; slot++) {
            m_slots[slot].sampleAddr = 0;
            m_slots[slot].loopStart = 0;
            m_slots[slot].loopEnd = DEFAULT_WAVE_SAMPLES;
            m_slots[slot].loop = true;
            m_slots[slot].pcm8bit = false;
        }
    }

    void initEnvelopeTables() {
        for (int i = 0; i < 64; i++) {
            double rate = ARTimes[i];
            if (rate > 0) {
                m_artable[i] = static_cast<int>((0x3FF << EG_SHIFT) / (rate * m_sampleRate / 1000.0));
            } else {
                m_artable[i] = (0x3FF << EG_SHIFT);
            }

            rate = DRTimes[i];
            if (rate > 0) {
                m_drtable[i] = static_cast<int>((0x3FF << EG_SHIFT) / (rate * m_sampleRate / 1000.0));
            } else {
                m_drtable[i] = (0x3FF << EG_SHIFT);
            }
        }
    }

    void initLFOTables() {
        for (int i = 0; i < 256; i++) {
            // Triangle LFO
            int tri = (i < 128) ? (i * 2) : (255 - i) * 2;
            m_lfoTri[i] = tri - 128;

            // Saw LFO
            m_lfoSaw[i] = i - 128;

            // Square LFO
            m_lfoSqr[i] = (i < 128) ? 127 : -128;
        }
    }

    void initPanTables() {
        for (int i = 0; i < 32; i++) {
            // Simple linear pan
            float pan = static_cast<float>(i) / 31.0f;
            m_panL[i] = 1.0f - pan;
            m_panR[i] = pan;
        }
    }

    void computeStep(SCSPSlot& s) {
        // SCSP pitch calculation
        int octave = (s.octave ^ 8) - 8;  // Sign extend
        int fns = s.fns;

        // Base frequency calculation
        double freq = 440.0 * pow(2.0, (octave * 12 + fns / 85.33 - 69) / 12.0);

        // Convert to step (24.8 fixed point)
        s.step = static_cast<u32>(freq / m_sampleRate * 256.0);
    }

    void computeSlotStep(SCSPSlot& s) {
        double bendFactor = pow(2.0, (m_pitchBend / 8192.0) * (2.0 / 12.0));
        double freq = 440.0 * pow(2.0, (s.midiNote - 69.0) / 12.0);
        s.step = static_cast<u32>(std::lround(freq * bendFactor * DEFAULT_WAVE_SAMPLES * 65536.0 / m_sampleRate));
        if (s.step == 0) s.step = 1;
    }

    int findFreeSlot() {
        for (int i = 0; i < SCSP_SLOTS; i++) {
            if (!m_slots[i].active) return i;
        }
        return -1;
    }

    // index counts samples: a 16-bit sample is two bytes, so its address is always even from SA on
    s16 readSample(const SCSPSlot& s, u32 index) const {
        const u32 addr = s.sampleAddr + (s.pcm8bit ? index : index * 2);
        if (s.pcm8bit) {
            // 8-bit sample (signed)
            if (addr < m_sampleRAM.size()) {
                return static_cast<s8>(m_sampleRAM[addr]) << 8;
            }
        } else {
            // 16-bit sample (big-endian)
            if (addr + 1 < m_sampleRAM.size()) {
                return static_cast<s16>(
                    (m_sampleRAM[addr] << 8) | m_sampleRAM[addr + 1]
                );
            }
        }
        return 0;
    }

    int updateEnvelope(SCSPSlot& s) {
        switch (s.egState) {
            case EGState::ATTACK:
                s.egVolume += s.egAR;
                if (s.egVolume >= (0x3FF << EG_SHIFT)) {
                    s.egVolume = 0x3FF << EG_SHIFT;
                    s.egState = EGState::DECAY1;
                }
                break;

            case EGState::DECAY1:
                s.egVolume -= s.egD1R;
                if (s.egVolume <= 0) s.egVolume = 0;
                if ((s.egVolume >> (EG_SHIFT + 5)) <= s.egDL) {
                    s.egState = EGState::DECAY2;
                }
                break;

            case EGState::DECAY2:
                s.egVolume -= s.egD2R;
                if (s.egVolume <= 0) s.egVolume = 0;
                break;

            case EGState::RELEASE:
                s.egVolume -= s.egRR;
                if (s.egVolume <= 0) {
                    s.egVolume = 0;
                    s.active = false;
                }
                break;
        }

        return s.egVolume >> EG_SHIFT;
    }

    // Sample index moved by the slot's own output, as MAME's SCSP does it (average of
    // two outputs, scaled by MDL). The hardware reads past the loop; here the wave
    // repeats, because only one cycle of it is in the RAM.
    u32 modulatedAddress(const SCSPSlot& s, u32 index) const {
        const s32 length = static_cast<s32>(s.loopEnd) - static_cast<s32>(s.loopStart);
        if (length <= 0) return index;
        const s32 samples = (((s.out[0] + s.out[1]) / 2) * 1024) >> (0x1A - s.mdl);
        const s32 start = static_cast<s32>(s.loopStart);
        s32 offset = (static_cast<s32>(index) - start + samples) % length;
        if (offset < 0) offset += length;
        return static_cast<u32>(start + offset);
    }

    void processSlot(int slotIdx, float* outputL, float* outputR, int numSamples) {
        SCSPSlot& s = m_slots[slotIdx];

        float panL = m_panL[s.pan & 0x1F];
        float panR = m_panR[s.pan & 0x1F];

        for (int i = 0; i < numSamples; i++) {
            // The sample at the position and the one after it, which is the loop start at the end of the loop
            u32 index = static_cast<u32>(s.curAddr >> 16);
            u32 next = index + 1;
            if (s.loop && next >= s.loopEnd) next = s.loopStart;
            const int frac = s.curAddr & 0xFFFF;
            if (s.mdl) {
                index = modulatedAddress(s, index);
                next = modulatedAddress(s, next);
            }
            const s32 samp0 = readSample(s, index);
            const s32 samp1 = readSample(s, next);

            // Linear interpolation
            s32 sample = samp0 + static_cast<s32>((static_cast<s64>(samp1 - samp0) * frac) >> 16);

            // Update envelope
            int egVol = updateEnvelope(s);
            if (!s.active) break;

            // Apply envelope and total level
            sample = (sample * egVol) >> 10;
            sample = (sample * (255 - s.totalLevel)) >> 8;
            s.out[1] = s.out[0];
            s.out[0] = static_cast<s16>(sample);

            // Convert to float and add to output
            float fsample = sample / 32768.0f;
            outputL[i] += fsample * panL;
            outputR[i] += fsample * panR;

            // Advance position
            s.curAddr += s.step;

            // Check loop/end
            const u64 end = static_cast<u64>(s.loopEnd) << 16;
            if (s.curAddr >= end) {
                if (s.loop) {
                    // What went past the end is kept, or every cycle would be late and the note flat
                    const u64 start = static_cast<u64>(s.loopStart) << 16;
                    s.curAddr = end > start ? start + (s.curAddr - end) % (end - start) : start;
                } else {
                    s.active = false;
                    break;
                }
            }
        }
    }

    int m_sampleRate;
    bool m_isInitialized;
    float m_masterVolume;
    int m_pitchBend = 0;

    std::vector<u8> m_sampleRAM;
    SCSPSlot m_slots[SCSP_SLOTS];
    std::unordered_map<int, int> m_noteSlotMap;

    // Tables
    int m_artable[64];
    int m_drtable[64];
    int m_lfoTri[256];
    int m_lfoSaw[256];
    int m_lfoSqr[256];
    float m_panL[32];
    float m_panR[32];
};

} // namespace devilbox

// Emscripten bindings
#ifdef __EMSCRIPTEN__
EMSCRIPTEN_BINDINGS(SCSPSynth_bindings) {
    emscripten::class_<devilbox::SCSPSynth>("SCSPSynth")
        .constructor<>()
        .function("initialize", &devilbox::SCSPSynth::initialize)
        .function("isInitialized", &devilbox::SCSPSynth::isInitialized)
        .function("getSampleRate", &devilbox::SCSPSynth::getSampleRate)
        .function("loadSample", &devilbox::SCSPSynth::loadSampleJS)
        .function("configureSlot", &devilbox::SCSPSynth::configureSlot)
        .function("noteOn", &devilbox::SCSPSynth::noteOn)
        .function("setSampleOffset", &devilbox::SCSPSynth::setSampleOffset)
        .function("noteOff", &devilbox::SCSPSynth::noteOff)
        .function("setNoteVolume", &devilbox::SCSPSynth::setNoteVolume)
        .function("allNotesOff", &devilbox::SCSPSynth::allNotesOff)
        .function("setParameter", &devilbox::SCSPSynth::setParameter)
        .function("getParameter", &devilbox::SCSPSynth::getParameter)
        .function("controlChange", &devilbox::SCSPSynth::controlChange)
        .function("pitchBend", &devilbox::SCSPSynth::pitchBend)
        .function("programChange", &devilbox::SCSPSynth::programChange)
        .function("setFeedback", &devilbox::SCSPSynth::setFeedback)
        .function("process", &devilbox::SCSPSynth::processJS);
}
#endif
